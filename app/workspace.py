"""Local append-only research, saved screens and observations, isolated by book."""
import hashlib
import json
import re
import sqlite3
from collections import Counter
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from app.journal import check_day

DEFAULT_DB = Path(__file__).resolve().parents[1] / ".local" / "workspace.sqlite3"
_ID = re.compile(r"[a-zA-Z0-9_-]{1,120}")
# Old saved screen definitions had no business date and never contained quotes.
_UNDATED = "0001-01-01"


class Conflict(Exception):
    """An outdated browser may never replace another writer's changes."""


def _scope(book, day):
    if book not in ("practice", "personal"):
        raise ValueError("研究账本无效。")
    check_day(day)


def _text(value, limit=4000):
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit


def _code(value):
    if not isinstance(value, str) or not _ID.fullmatch(value):
        raise ValueError("研究记录编号无效。")
    return value


def _encode(data):
    return json.dumps(data, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def _connect(path):
    path.parent.mkdir(exist_ok=True, parents=True)
    conn = sqlite3.connect(path, timeout=5)
    conn.executescript("""
      CREATE TABLE IF NOT EXISTS workspace (
        seq INTEGER PRIMARY KEY, book TEXT NOT NULL, day TEXT NOT NULL,
        kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL,
        UNIQUE(book,id)
      );
      CREATE INDEX IF NOT EXISTS workspace_scope ON workspace(book, day, seq);
    """)
    return conn


def _version(conn, book):
    return conn.execute("SELECT coalesce(max(seq),0) FROM workspace WHERE book=?", (book,)).fetchone()[0]


def _snapshot(conn, book, day):
    result = dict(book=book, day=day, version=_version(conn, book), entries=[], notes=[], filters=[])
    removed = set()
    for kind, key, body in conn.execute(
            "SELECT kind,id,body FROM workspace WHERE book=? AND day<=? ORDER BY day DESC, seq DESC",
            (book, day)):
        item = json.loads(body)
        if kind == "remove":
            removed.add(item["target"])
        elif kind != "filters" or key not in removed:
            result[kind].append(dict(item, id=key))
    # The JS pool folds member revisions in chronological order.
    result["entries"].reverse()
    return result


def read(book, path=DEFAULT_DB, *, day):
    _scope(book, day)
    path = Path(path)
    if not path.exists():
        return dict(book=book, day=day, version=0, entries=[], notes=[], filters=[])
    with closing(_connect(path)) as conn:
        conn.execute("BEGIN")
        return _snapshot(conn, book, day)


def _validate(kind, item, day):
    if not isinstance(item, dict) or "book" in item:
        raise ValueError("研究记录格式有误。")
    if kind == "entries":
        if item.get("day") != day or item.get("kind") not in ("group", "member", "event"):
            raise ValueError("请核对研究记录的业务日与类别。")
        if not _text(item.get("group"), 120) or type(item.get("saved")) is not int:
            raise ValueError("研究组合名称或保存时间有误。")
        if item["kind"] != "group" and not (_text(item.get("code"), 30) or _text(item.get("sectorId"), 80)):
            raise ValueError("请选择研究标的。")
        if item.get("published") and check_day(item["published"]) > day:
            raise ValueError("发布日期不能晚于记录日。")
        if item.get("source") and not item.get("published"):
            raise ValueError("请补充来源的发布日期。")
        if item["kind"] == "event" and not (_text(item.get("source")) and _text(item.get("note"))):
            raise ValueError("请补充研究事件和来源。")
    elif kind == "notes":
        if item.get("day") != day or not _text(item.get("reason")):
            raise ValueError("请核对观察依据与业务日。")
        for field in ("start", "end", "cursor", "pin", "viewEnd"):
            if item.get(field) and check_day(item[field]) > day:
                raise ValueError("图上证据不得晚于记录日。")
    elif kind == "filters":
        conditions = item.get("filters")
        if not _text(item.get("name"), 120) or not isinstance(conditions, list) or not all(
                _text(value, 120) for value in conditions):
            raise ValueError("筛选条件有误。")
    elif kind == "remove":
        _code(item.get("target"))
    else:
        raise ValueError("不支持此类研究记录。")


def _append(conn, book, day, kind, key, item):
    _code(key)
    _validate(kind, item, day)
    body = _encode(item)
    old = conn.execute("SELECT day,kind,body FROM workspace WHERE book=? AND id=?", (book, key)).fetchone()
    if old:
        if old != (day, kind, body):
            raise Conflict("同一编号已有不同记录，原记录未更改。")
        return
    if kind in ("filters", "remove"):
        current = _snapshot(conn, book, day)["filters"]
        if kind == "remove" and not any(row["id"] == item["target"] for row in current):
            raise Conflict("筛选组合已变动，请重新载入。")
        if kind == "filters" and any(row["name"] == item["name"] for row in current):
            raise Conflict("该日已有同名筛选组合，请更换名称。")
    conn.execute("INSERT INTO workspace(book,day,kind,id,body,created) VALUES(?,?,?,?,?,?)",
                 (book, day, kind, key, body, datetime.now(timezone.utc).isoformat()))


def _migrate(conn, book, records):
    """One transaction. Re-reading the same browser backup cannot resurrect a removed filter."""
    if not isinstance(records, dict) or set(records) != {"entries", "notes", "filters"}:
        raise ValueError("旧版浏览器数据格式无效。")
    counts = Counter()
    for kind in ("filters", "notes", "entries"):
        if not isinstance(records[kind], list):
            raise ValueError("旧版记录列表有误。")
        # Legacy notes and presets were prepended. Preserve even identical consecutive notes.
        for item in reversed(records[kind]):
            if not isinstance(item, dict):
                raise ValueError("旧版记录有误。")
            day = _UNDATED if kind == "filters" else check_day(item.get("day"))
            if kind == "entries":
                key = _code(item.get("id"))
            else:
                digest = hashlib.sha256(_encode([kind, item]).encode()).hexdigest()
                counts[digest] += 1
                key = f"legacy-{digest}-{counts[digest]}"
            _append(conn, book, day, kind, key, item)


def write(payload, path=DEFAULT_DB):
    if not isinstance(payload, dict):
        raise ValueError("研究记录格式有误。")
    book, day, kind = (payload.get(k) for k in ("book", "day", "kind"))
    _scope(book, day)
    item = payload.get("record")
    with closing(_connect(Path(path))) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        if kind == "import":
            _migrate(conn, book, item)
        else:
            version = payload.get("version")
            if type(version) is not int or version < 0:
                raise ValueError("研究记录缺少版本。")
            key = _code(payload.get("id"))
            if kind == "entries" and (not isinstance(item, dict) or item.get("id") != key):
                raise ValueError("研究编号不匹配。")
            if version != _version(conn, book) and not conn.execute(
                    "SELECT 1 FROM workspace WHERE book=? AND id=?", (book, key)).fetchone():
                raise Conflict("另一窗口已更新研究记录。请先复制输入，再重新载入核对。")
            _append(conn, book, day, kind, key, item)
        return _snapshot(conn, book, day)
