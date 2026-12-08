"""Build a portable, read-only view of OpenClaw's published v6 market aggregates."""
import argparse
import base64
from datetime import datetime
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import re
import tempfile

HERE = Path(__file__).resolve().parent
DEFAULT_SOURCE = HERE.parent.parent / "mimo-handoff" / "daily-signal-main"
MODES = {"volume": "v5test-data", "chips": "v4-data"}


def compact(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        name = f.name
        try:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
            os.fchmod(f.fileno(), 0o644)
        except BaseException:
            os.unlink(name)
            raise
    os.replace(name, path)


def read(path, fingerprints):
    raw = path.read_bytes()
    fingerprints[str(path.parent.name + "/" + path.name)] = hashlib.sha256(raw).hexdigest()
    return json.loads(raw)


def date(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{8}", value):
        raise ValueError(f"无效日期 {value!r}")
    datetime.strptime(value, "%Y%m%d")
    return value


def series(source, count):
    fields = ("k", "white", "slope", "state")
    if any(len(source[field]) != count for field in fields):
        raise ValueError("日线与日期不齐")
    rows = []
    for k, white, slope, state in zip(*(source[f] for f in fields)):
        if not k or not all(isinstance(x, (int, float)) and math.isfinite(x) and x > 0 for x in k):
            rows.append(None)
            continue
        if len(k) != 4 or state not in (-1, 0, 1, None):
            raise ValueError("未知 OHLC 或结构标签")
        rows.append([*k, white, slope, state])
    return rows


def write_pack(folder, prefix, payload):
    blob = gzip.compress(compact(payload).encode(), compresslevel=5, mtime=0)
    key = f"{prefix}-{hashlib.sha256(blob).hexdigest()[:16]}"
    path = folder / (key + ".js")
    encoded = b'window.onArchiveYear("' + key.encode() + b'","' + base64.b64encode(blob) + b'");\n'
    if not path.exists() or path.read_bytes() != encoded:
        atomic(path, encoded)
    return key


def build(source, output):
    data_dir = output / "data"
    data_dir.mkdir(exist_ok=True, parents=True)
    fingerprints, modes, market_history = {}, {}, {}
    for mode, dirname in MODES.items():
        folder = source / dirname
        index = read(folder / "index.json", fingerprints)
        sectors = {code: [row["name"], row["level"]] for code, row in index["sectors"].items()}
        if not all(re.fullmatch(r"\d{6}\.SI", code) and level in ("L1", "L2", "L3")
                   for code, (_, level) in sectors.items()):
            raise ValueError("未知行业代码或层级")
        years, first_day, last_day, anchor = {}, "", "", None
        previous_close = None
        market_history[mode] = {}
        for year in sorted(index["years"]):
            if not re.fullmatch(r"[0-9]{4}", year):
                raise ValueError("无效年份")
            archive = read(folder / (year + ".json"), fingerprints)
            days = [date(d) for d in archive["dates"]]
            if (not days or days != sorted(set(days)) or days[0] <= last_day
                    or any(d[:4] != year for d in days)):
                raise ValueError(f"{dirname}/{year} 日期顺序异常")
            first_day = first_day or days[0]
            last_day = days[-1]
            market = archive["allA"]
            marks = {}
            for mark in market["marks"]:
                i, kind = mark["i"], mark["t"]
                if type(i) != int or not 0 <= i < len(days) or kind not in ("多", "空"):
                    raise ValueError("转向标记越界")
                marks[i] = kind
            packed = {"dates": days, "priorAnchor": anchor, "marks": marks,
                      "market": series(market, len(days)), "sectors": {}}
            for code, values in archive["sectors"].items():
                if code in sectors:
                    packed["sectors"][code] = series(values, len(days))
            for i, (day, bar) in enumerate(zip(days, packed["market"])):
                if i in marks:
                    anchor = [day, marks[i]]
                close = bar[3] if bar else None
                change = round(close - previous_close, 2) if None not in (close, previous_close) else None
                market_history[mode][day] = [close, change, anchor[1] if anchor else None,
                                             anchor[0] if anchor else None]
                previous_close = close
            years[year] = write_pack(data_dir, f"{mode}-{year}", packed)
        modes[mode] = {"years": years, "sectors": sectors, "firstDay": first_day, "lastDay": last_day}
    flow = read(source / "v6-flow-data.json", fingerprints)
    keys = ("date", "prev", "all_active", "all_mf", "l2_sum_mf", "unmatched_mf")
    selected = {k: flow[k] for k in keys}
    if date(selected["date"]) <= date(selected["prev"]):
        raise ValueError("资金榜日期异常")
    fields = ("code", "name", "l1", "mf", "mf_5d", "active", "mf_share", "active_share", "contrib")
    selected["items"] = [{k: r[k] for k in fields} for r in flow["items"]]
    if len({r["code"] for r in selected["items"]}) != len(selected["items"]):
        raise ValueError("资金榜行业重复")
    # Each completed day remains available after a later handoff is imported.
    flow_days = {}
    old = {}
    previous = output / "archive.js"
    if previous.exists():
        old = json.loads(previous.read_text(encoding="utf-8").removeprefix("window.v6Archive=").rstrip(";\n"))
        flow_days.update(old.get("flowDays", {}))
    flow_days[selected["date"]] = write_pack(data_dir, "flow-" + selected["date"], selected)
    # The journal can quote the leader on its exact publication day without loading a year pack.
    leaders = dict(old.get("flowLeaders", {}))
    snapshots = [old["flow"], selected] if old else [selected]
    for snapshot in snapshots:
        ranked = [row for row in snapshot["items"] if type(row["mf"]) in (float, int) and math.isfinite(row["mf"])]
        leader = max(ranked, key=lambda row: row["mf"]) if ranked else None
        leaders[snapshot["date"]] = {k: leader[k] for k in ("code", "name", "mf")} if leader else None
    if old and old["flow"]["date"] > selected["date"]:
        prior = old["flow"]
        flow_days.setdefault(prior["date"], write_pack(data_dir, "flow-" + prior["date"], prior))
        selected = prior
    payload = {"schema": 1, "modes": modes, "flow": selected, "flowDays": flow_days, "flowLeaders": leaders, "sha256": fingerprints}
    coverage = {"v6Earliest": modes["volume"]["firstDay"], "v6Latest": modes["volume"]["lastDay"],
                "chipsEarliest": modes["chips"]["firstDay"], "chipsLatest": modes["chips"]["lastDay"],
                "flowLatest": selected["date"]}
    coverage = {k: datetime.strptime(v, "%Y%m%d").date().isoformat() for k, v in coverage.items()}
    atomic(output / "market-history.json", (compact(market_history) + "\n").encode())
    atomic(output / "coverage.json", (compact(coverage) + "\n").encode())
    atomic(output / "archive.js", ("window.v6Archive=" + compact(payload) + ";\n").encode())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=HERE)
    args = parser.parse_args()
    build(args.source, args.output)
    print(f"已生成 {args.output}/index.html 使用的离线行情文件")
