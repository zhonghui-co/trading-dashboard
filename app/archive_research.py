"""Research the archived v6 market and sector close when a stock-level snapshot is unavailable."""
import base64
import gzip
import hashlib
import json
import re
from bisect import bisect_right
from functools import lru_cache
from pathlib import Path

from app.opportunity import _change, _compact, _iso, _window

ROOT = Path(__file__).resolve().parents[1] / "legacy"
MODES = ("volume", "chips")
SOURCE = "v6 年度归档 · 旧版量能与活筹 · 申万二级"
PARTIAL = "当日仅有市场和行业聚合归档。个股、上涨广度及成分资金覆盖需切回完整交易日。"


@lru_cache(maxsize=4)
def _json_file(path, inode, modified):
    raw = path.read_bytes()
    if path.suffix == ".js":
        prefix = b"window.v6Archive="
        if not raw.startswith(prefix):
            raise ValueError("v6 归档索引格式无效。")
        raw = raw[len(prefix):].strip().removesuffix(b";")
    return json.loads(raw)


def _read(name):
    path = ROOT / name
    stat = path.stat()
    return _json_file(path, stat.st_ino, stat.st_mtime_ns)


def days():
    try:
        history = _read("market-history.json")
    except FileNotFoundError:
        return []
    return [_iso(d) for d in sorted(set(history["volume"]) | set(history["chips"]))]


def latest():
    dates = days()
    return dates[-1] if dates else None


def _pack(key):
    if not re.fullmatch(r"(?:(?:volume|chips)-\d{4}|flow-\d{8})-[0-9a-f]{16}", key):
        raise ValueError("无效 v6 分片编号。")
    raw = (ROOT / "data" / (key + ".js")).read_bytes().strip()
    prefix = f'window.onArchiveYear("{key}","'.encode()
    if not raw.startswith(prefix) or not raw.endswith(b'");'):
        raise ValueError("v6 分片格式无效。")
    binary = base64.b64decode(raw[len(prefix):-3], validate=True)
    if hashlib.sha256(binary).hexdigest()[:16] != key.rsplit("-", 1)[1]:
        raise ValueError("v6 分片校验未通过。")
    return json.loads(gzip.decompress(binary))


@lru_cache(maxsize=6)
def _closes(root, key, sectors):
    # Retain closes only, keeping the Python cache smaller than the complete OHLC files.
    pack = _pack(key)
    return {sid: tuple(row[3] if row else None for row in pack["sectors"][sid])
            for sid in sectors if sid in pack["sectors"]}, {d: i for i, d in enumerate(pack["dates"])}


def _series(meta, dates, names):
    values = {sid: [None] * len(dates) for sid in names}
    for year in sorted({d[:4] for d in dates}):
        key = meta["years"].get(year)
        if not key:
            continue
        sectors, slots = _closes(ROOT, key, tuple(sorted(names)))
        for pos, day in enumerate(dates):
            ix = slots.get(day)
            if ix is not None:
                for sid, rows in sectors.items():
                    values[sid][pos] = rows[ix]
    return values


def board(day):
    compact = _compact(day)
    history = _read("market-history.json")
    sessions = sorted(set(history["volume"]) | set(history["chips"]))
    stop = bisect_right(sessions, compact)
    if not stop or sessions[stop - 1] != compact:
        return dict(day=day, available=False, partial=True, source=SOURCE, sectors=[], market=None,
                    message="所选日没有 v6 市场归档。")
    dates = sessions[max(0, stop - 21):stop]
    index = _read("archive.js")
    names = {sid: name for mode in MODES for sid, (name, level) in index["modes"][mode]["sectors"].items()
             if level == "L2"}
    missing_counts = dict(members=None, up=None, valid=None, quotes=None, flowCount=None,
                          breadthPct=None, flowCoveragePct=None)
    market = {**missing_counts, "flow": None}
    sectors = {sid: dict(id=sid, name=name, **missing_counts, flow=None, breadthChange5=None,
                         topInflow=[], positiveFlowCount=None, top3InflowShare=None) for sid, name in names.items()}
    benchmark = {}
    for mode in MODES:
        tape = history[mode]
        series = [tape[d][0] if d in tape else None for d in dates]
        benchmark[mode] = series
        market[mode] = _window(series, series)
        last = tape.get(compact)
        previous = series[-2] if len(series) > 1 else None
        change, pct = _change(series[-1], previous)
        mark = last[2] if last and last[3] and last[3] <= compact else None
        market[mode].update(previous=previous, change=change, changePct=pct,
                            regime={"多":"多头","空":"空头"}.get(mark, "待确认"), since=_iso(last[3]) if mark else None)
        sector_data = _series(index["modes"][mode], dates, names)
        for sid, values in sector_data.items():
            item = sectors[sid]
            stats = _window(values, series)
            item[mode] = stats
            delta, _ = _change(values[-1], values[-2] if len(values) > 1 else None)
            if mode == "volume":
                item.update(active=stats["close"], activeChange=delta, activePct=stats["pct1"])
            else:
                item["chipsChange"] = delta
    market["history"] = [dict(day=_iso(d), volume=volume, chips=chips) for d, volume, chips in
                         zip(dates[-20:], benchmark["volume"][-20:], benchmark["chips"][-20:])]
    flow_key = index["flowDays"].get(compact)
    if flow_key:
        flow = _pack(flow_key)
        if flow["date"] != compact:
            raise ValueError("资金榜发布日与所选交易日不匹配。")
        market["flow"] = flow["all_mf"]
        for row in flow["items"]:
            if row["code"] in sectors:
                sectors[row["code"]]["flow"] = row["mf"]
    visible = [s for s in sectors.values()
               if s["active"] is not None or s["chips"]["close"] is not None or s["flow"] is not None]
    visible.sort(key=lambda s: (s["activeChange"] is None, -(s["activeChange"] or 0), s["id"]))
    keys = [index["modes"][mode]["years"].get(yr, "") for mode in MODES for yr in sorted({d[:4] for d in dates})]
    revision = hashlib.sha256(",".join([*keys, flow_key or ""]).encode()).hexdigest()[:12]
    return dict(day=day, available=True, partial=True, market=market, sectors=visible,
                source=SOURCE, origin="OpenClaw 旧看板发布归档", version="v6-" + revision, message=PARTIAL)
