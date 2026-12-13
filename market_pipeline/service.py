"""Lightweight status endpoint and single-flight scheduler for a dashboard process."""
import datetime as dt
import json
from pathlib import Path
import subprocess
import sys
import threading

from .coverage import status_rows
from .storage import active, atomic, home, now, writer

_lock = threading.Lock()
_scheduler = None
_wake = threading.Event()


def status():
    root, manifest, fallback = active()
    verified = manifest.get("verifiedDay")
    message = "等待启动核验" if root else "暂无历史行情，请先导入"
    state = dict(stage="blocked" if root else "empty", targetDay=None, archiveDay=manifest.get("archiveDay"),
                 verifiedDay=verified, verifiedFrom=manifest.get("verifiedFrom"), version=root.name if root else None,
                 message=message, details=manifest.get("details", []), checkedAt=None, nextCheck=None,
                 running=False, done=None, total=None, unit=None, publishedAt=manifest.get("publishedAt"))
    try:
        job = json.loads((home() / "job.json").read_text(encoding="utf8"))
        if job.get("running"):
            try:
                with writer():
                    job.update(stage="failed", running=False, message="上次核验中断，等待重新检查")
            except BlockingIOError:
                pass
        if job.get("stage") == "ready" and (not verified or job.get("version") != state["version"]):
            job = {}
        for key in ("stage", "targetDay", "message", "checkedAt", "nextCheck", "running", "done", "total", "unit"):
            if key in job:
                state[key] = job[key]
        state["details"] = list(job.get("details", [])) + state["details"]
    except (OSError, ValueError, TypeError, AttributeError):
        pass
    state["sessions"] = [] if fallback else status_rows(state["version"], state["targetDay"], state["running"])
    if not fallback and state["stage"] == "ready" and verified and verified == state["targetDay"]:
        state["sessions"] = manifest.get("verifiedSessions", [])
    if fallback:
        state.update(stage="failed", message="当前行情指针异常，已退回上一版")
    return state


def record(stage, message, *, delay=None, **data):
    stamp = now()
    next_check = (stamp + dt.timedelta(seconds=delay)).isoformat() if delay else None
    atomic(home() / "job.json", dict(stage=stage, running=stage in {"checking", "fetching"}, message=message,
            checkedAt=stamp.isoformat(), nextCheck=next_check, **data))


def _launch(recheck=False):
    # Keep computation and all mutable engine paths out of the HTTP server.
    project = Path(__file__).resolve().parents[1]
    command = [sys.executable, "-B", "-m", "market_pipeline", "update"]
    if recheck:
        command.append("--recheck")
    code = subprocess.call(command,
                           cwd=project, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL)
    if code and status()["stage"] in {"checking", "fetching"}:
        with writer():
            record("failed", "核验进程中断，保留原版", delay=60)


def _next_delay(stamp):
    try:
        seconds = (dt.datetime.fromisoformat(stamp) - now()).total_seconds()
    except (TypeError, ValueError, OverflowError):
        return 60
    return max(30, min(3600, seconds))


def _loop():
    while True:
        recheck = _wake.is_set()
        _wake.clear()
        try:
            _launch(recheck)
        except (OSError, ValueError):
            pass
        stamp = status().get("nextCheck")
        _wake.wait(_next_delay(stamp))


def start():
    global _scheduler
    with _lock:
        if _scheduler is None or not _scheduler.is_alive():
            _scheduler = threading.Thread(target=_loop, daemon=True, name="market-scheduler")
            _scheduler.start()
    return status()


def retry():
    with _lock:
        if _scheduler is not None and _scheduler.is_alive():
            state = status()
            if not state["running"]:
                _wake.set()
            return state
    return start()
