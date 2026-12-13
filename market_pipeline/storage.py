"""A generation has its own two databases, benchmark cache and chart tree."""
import contextlib
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile

CN = dt.timezone(dt.timedelta(hours=8))
VERSION = re.compile(r"[0-9]{8}-[a-f0-9]{8}")
PART = re.compile(r"(?:ALL|L[123]|catalog|scanner|s[0-9]+)\.js")
DATABASES = {
    "market": "universe stock sector member bar turnover candles series meta availability quote_coverage",
    "stocks": "instrument quote metric checkpoint state shares issue daily_sync schedule info",
    "benchmarks": "price checked",
    "reviews": "candidates",
}


def home():
    path = Path(__file__).resolve().parents[1] / ".local" / "market"
    return Path(os.environ.get("TRADING_MARKET_HOME") or path).expanduser().resolve()


def now():
    return dt.datetime.now(CN).replace(microsecond=0)


def iso(day):
    return dt.datetime.strptime(day, "%Y%m%d").date().isoformat()


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf8") as f:
        json.dump(data, f, ensure_ascii=False, sort_keys=True)
        f.flush()
        os.fsync(f.fileno())
    os.replace(f.name, path)
    _sync_dir(path.parent)


def _sync_dir(directory):
    fd = os.open(directory, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


@contextlib.contextmanager
def writer():
    home().mkdir(mode=0o700, parents=True, exist_ok=True)
    with (home() / "writer.lock").open("a") as stream:
        fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for data in iter(lambda: f.read(1024 * 1024), b""):
            h.update(data)
    return h.hexdigest()


def version_at(root):
    raw = (root / "data/current.js").read_text(encoding="utf8")
    match = re.fullmatch(r'window\.TRelease="([0-9]{8}-[0-9a-f]{8})";\s*', raw)
    if not match:
        raise ValueError("无法识别行情发布标识")
    return match.group(1)


def _load(pointer):
    rev = pointer["version"]
    if not VERSION.fullmatch(rev):
        return None
    root = home() / "releases" / rev
    manifest = root / "manifest.json"
    required = [manifest, root / "data/current.js", root / "data/releases" / rev / "catalog.js",
                root / "state/tushare/market.sqlite", root / "state/tushare/stocks.sqlite"]
    if not all(p.is_file() and p.resolve() == p for p in required):
        return None
    if digest(manifest) != pointer["sha256"] or version_at(root) != rev:
        return None
    data = json.loads(manifest.read_text(encoding="utf8"))
    if data["version"] != rev or data["archiveDay"] != iso(rev[:8]):
        return None
    return root, data


def active():
    for name in ("current.json", "previous.json"):
        try:
            pointer = json.loads((home() / name).read_text(encoding="utf8"))
            release = _load(pointer)
            if release:
                return (*release, name == "previous.json")
        except (OSError, ValueError, TypeError, KeyError, RuntimeError):
            continue
    return None, {}, False


def release_root(version):
    """Resolve only generations reachable by authenticated parent links.

    A complete but orphaned directory can remain after a power loss between
    renaming the stage and switching current.json. Never serve it by name.
    """
    if not isinstance(version, str) or not VERSION.fullmatch(version):
        return None
    root, manifest, _ = active()
    seen = set()
    while root and root.name not in seen:
        if root.name == version:
            return root
        seen.add(root.name)
        try:
            parent = _load(dict(version=manifest["parent"], sha256=manifest["parentSha256"]))
            if not parent:
                break
            root, manifest = parent
        except (OSError, ValueError, TypeError, KeyError, RuntimeError):
            break
    return None


def current_root():
    return active()[0]


def activate(stage, manifest):
    rev = version_at(stage)
    if rev != manifest["version"] or manifest.get("archiveDay") != iso(rev[:8]):
        raise ValueError("行情清单与版本不符")
    previous, _, fallback = active()
    # A writer may have been interrupted while computing a candidate. Never
    # relabel an older database as a child of a different current release.
    parent = stage / "parent.json"
    if fallback or (previous is None and (home()/"current.json").exists()):
        raise ValueError("发布指针异常，保持上次可用版本")
    if ((previous and manifest.get("parent", previous.name) != previous.name)
            or (parent.exists() and (not previous or json.loads(parent.read_text()) != previous.name))):
        raise ValueError("行情候选库父版本已变化，保留当前行情")
    destination = home() / "releases" / rev
    destination.parent.mkdir(exist_ok=True)
    if previous:
        manifest = dict(manifest, parent=previous.name, parentSha256=digest(previous / "manifest.json"))
    else:
        manifest = {k: v for k, v in manifest.items() if k not in {"parent", "parentSha256"}}
    atomic(stage / "manifest.json", manifest)
    if destination.exists():
        raise ValueError("已保留同名发布版，不覆盖旧数据")
    stage.rename(destination)
    # Persist the directory move before either pointer can refer to the new tree.
    _sync_dir(destination.parent)
    _sync_dir(stage.parent)
    if previous:
        atomic(home() / "previous.json", {"version": previous.name, "sha256": digest(previous / "manifest.json")})
    atomic(home() / "current.json", {"version": rev, "sha256": digest(destination / "manifest.json")})
    return destination


def readonly(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=10)


def metadata(market, stocks, rev):
    meta = {k: json.loads(v) for k, v in market.execute(
        "SELECT key,value FROM meta WHERE key IN ('published_version','history_epoch','master_digest','dirty_from','snapshot_dirty')")}
    info = dict(stocks.execute("SELECT key,value FROM info"))
    if (meta.get("published_version") != rev or meta.get("dirty_from") or meta.get("snapshot_dirty")
            or not meta.get("history_epoch") or meta["history_epoch"] != info.get("calculation_epoch")
            or not meta.get("master_digest") or meta["master_digest"] != info.get("master_digest")
            or stocks.execute("SELECT 1 FROM state WHERE dirty LIMIT 1").fetchone()
            or any(db.execute("SELECT max(day) FROM " + table).fetchone()[0] != rev[:8]
                   for db, table in ((market, 'availability'), (stocks, 'daily_sync'), (market, 'series')))):
        raise ValueError("双库批次、名录、计算状态或发布日不一致")
    return meta["history_epoch"]


def validate_assets(folder):
    hashes = json.loads((folder / "checksums.json").read_text(encoding="ascii"))
    if not {"catalog.js", "ALL.js", "L1.js", "L2.js", "L3.js", "scanner.js"}.issubset(hashes):
        raise ValueError("缺图表索引或层级分片")
    names = {p.name for p in folder.glob("*.js")}
    if set(hashes) != names or not all(PART.fullmatch(n) and not (folder / n).is_symlink()
                                        and digest(folder / n) == h for n,h in hashes.items()):
        raise ValueError("图表分片清单与校验摘要不符")
    return {"count": len(hashes), "sha256": digest(folder / "checksums.json")}
