"""Dated, append-only review notes. Each save checks the version the editor opened."""
import json
import re
import sqlite3
from contextlib import closing
from datetime import date, datetime, timezone
from pathlib import Path

DEFAULT_DB = Path(__file__).resolve().parents[1] / ".local" / "journal.sqlite3"
FIELDS = ("hypothesis", "flow", "action", "risk", "harvest", "exit", "review")
ACTIONS = {"观察", "等待确认", "准备预案", "管理持仓", "不参与"}


def check_day(day):
    if not isinstance(day, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
        raise ValueError("请选择有效的复盘日期。")
    date.fromisoformat(day)
    return day


def connect(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path, timeout=5)
    db.execute("""CREATE TABLE IF NOT EXISTS notes
        (day TEXT, version INTEGER, saved TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY (day, version))""")
    return db


def entry(row):
    return dict(day=row[0], version=row[1], saved=row[2], fields=json.loads(row[3]))


def list_days(path=DEFAULT_DB):
    with closing(connect(path)) as db:
        return [row[0] for row in db.execute("SELECT DISTINCT day FROM notes ORDER BY day DESC")]


def history(day, path=DEFAULT_DB):
    check_day(day)
    with closing(connect(path)) as db:
        rows = db.execute("SELECT day, version, saved, body FROM notes WHERE day=? ORDER BY version DESC", (day,))
        return [entry(row) for row in rows]


class Conflict(Exception):
    pass


def save(day, payload, path=DEFAULT_DB):
    check_day(day)
    if not isinstance(payload, dict):
        raise ValueError("记录格式有误。")
    version, fields = payload.get("version"), payload.get("fields")
    if type(version) is not int or version < 0 or not isinstance(fields, dict) or set(fields) != set(FIELDS):
        raise ValueError("记录字段或版本有误。")
    if any(not isinstance(value, str) or len(value) > 5000 for value in fields.values()):
        raise ValueError("每栏最多 5000 字。")
    fields = {key: fields[key].strip() for key in FIELDS}
    if fields["action"] not in ACTIONS or not any(value for key, value in fields.items() if key != "action"):
        raise ValueError("请选择行动，并至少写下一条依据。")
    saved = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with closing(connect(path)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        current = db.execute("SELECT coalesce(max(version), 0) FROM notes WHERE day=?", (day,)).fetchone()[0]
        if current != version:
            raise Conflict("同一天已有新版本。请保留草稿，对照最新记录后再保存。")
        db.execute("INSERT INTO notes VALUES (?, ?, ?, ?)", (day, version+1, saved, json.dumps(fields, ensure_ascii=False)))
    return dict(day=day, version=version+1, saved=saved, fields=fields)
