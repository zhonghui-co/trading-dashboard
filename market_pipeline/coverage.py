"""Only committed, aggregate candidate counts can enter the read-only status API."""
from contextlib import ExitStack, closing
from functools import lru_cache
import datetime as dt
import json
import math
import sqlite3

from .storage import atomic, home, iso

COUNTS = ("listed", "quotes", "suspended", "factors", "flows", "benchmarks", "benchmarkTarget")


def _row(row):
    day = dt.date.fromisoformat(row["day"]).isoformat()
    values = {name: row[name] for name in COUNTS}
    if any(type(v) is not int or v < 0 for v in values.values()):
        raise ValueError("无效的当日实收数")
    if (not values["listed"] or values["quotes"] + values["suspended"] != values["listed"]
            or max(values["flows"], values["factors"]) > values["quotes"]
            or not values["benchmarkTarget"] or values["benchmarks"] > values["benchmarkTarget"]):
        raise ValueError("候选记录的分母不符")
    return dict(day=day, **values)


def _rows(payload, target):
    # Whitelist fields even if a future format stores additional diagnostic information.
    if payload.get("target") != target:
        return []
    rows = [_row(row) for row in payload["sessions"]]
    days = [row["day"] for row in rows]
    if days != sorted(set(days)) or (days and days[-1] > target):
        return []
    return rows


def held(marker, days):
    """An invalid or interrupted checkpoint can only trigger a full re-fetch."""
    try:
        payload = json.loads(marker.read_text(encoding="utf8"))
        if isinstance(payload, list):  # first-generation marker written after all days
            return payload == days
        dates = list(map(iso, days))
        return (payload.get("waiting") is True and
                [row["day"] for row in _rows(payload, dates[-1])] == dates)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False


def official_counts(db, sectors, days):
    expected = {"000300.SH", *sectors}
    result = {}
    for day in days:
        observed = {code for code, value in db.execute("SELECT code,close FROM price WHERE day=?", (day,))
                    if code in expected and type(value) in (int, float) and math.isfinite(value) and value > 0}
        result[day] = (len(observed), len(expected))
    return result


def session(market, stocks, day, benchmark):
    # Both tables are small keyed commit records. Never scan bar, quote or metric on a status poll.
    row = market.execute("""SELECT expected,quoted,suspended,missing,status,flow_status
        FROM quote_coverage JOIN availability USING(day) WHERE day=?""", (day,)).fetchone()
    saved = stocks.execute("SELECT quotes,factors FROM daily_sync WHERE day=?", (day,)).fetchone()
    if (not row or not saved or saved[0] != row[1] or row[3:] != (0, "verified", "已返回")
            or saved[1] != row[1]):
        raise ValueError("日线、资金、因子入库记录不符")
    # direct.save_day emits 已返回 only when count(flow) equals the complete quote count.
    return _row(dict(day=iso(day), listed=row[0], quotes=row[1], suspended=row[2], factors=saved[1],
                     flows=row[1], benchmarks=benchmark[0], benchmarkTarget=benchmark[1]))


def save(marker, target, rows, waiting=False):
    atomic(marker, {"target": iso(target), "sessions": rows, "waiting": waiting})


@lru_cache(maxsize=4)
def _legacy(paths, days, signature):
    """Upgrade the initial, days-only checkpoint in memory. Never open a live WAL."""
    with ExitStack() as stack:
        market, stocks, index = [stack.enter_context(closing(sqlite3.connect(
            path.as_uri()+"?mode=ro&immutable=1", uri=True))) for path in paths]
        sectors = {code for code, in market.execute("SELECT id FROM sector WHERE level='L1'")}
        if not sectors:
            return []
        counts = official_counts(index, sectors, days)
        return [session(market, stocks, day, counts[day]) for day in days]


def _stamp(paths):
    signature = []
    for path in paths:
        if path.resolve() != path:
            raise ValueError("非候选路径")
        for suffix in ("-wal", "-journal"):
            extra = path.with_name(path.name + suffix)
            if extra.exists() and extra.stat().st_size:
                raise ValueError("旧候选库正在写入")
        stat = path.stat()
        signature.append((stat.st_ino, stat.st_size, stat.st_mtime_ns))
    return tuple(signature)


def status_rows(version, target, running):
    """A version/date mismatch or a missing file never invents a zero or blocks replay."""
    if not version or not target:
        return []
    stage = home() / "staging" / ("next-" + version)
    marker = stage / "observations.json"
    parent = stage / "parent.json"
    try:
        if not marker.is_file() or marker.resolve() != marker or parent.resolve() != parent:
            return []
        if json.loads(parent.read_text(encoding="utf8")) != version:
            return []
        payload = json.loads(marker.read_text(encoding="utf8"))
        if isinstance(payload, list):
            if running or not payload or payload != sorted(set(payload)) or iso(payload[-1]) != target:
                return []
            paths = tuple(stage / "state/tushare" / (name+".sqlite") for name in ("market", "stocks", "benchmarks"))
            stamp = _stamp(paths)
            rows = _legacy(paths, tuple(payload), stamp)
            if stamp != _stamp(paths):
                return []
        else:
            rows = _rows(payload, target)
        return [dict(row) for row in reversed(rows)]
    except (OSError, ValueError, TypeError, KeyError, AttributeError, sqlite3.Error):
        return []
