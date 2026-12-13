"""Compare a trader-selected period. Sector activity and constituent returns never share a benchmark."""
import math

from app import terminal_data
from app.terminal_history import UNCLASSIFIED

BANDS = {
    "lead": "同涨领先", "follow": "同涨未领先", "counter": "逆势上行", "resist": "回落较少",
    "lag": "同跌未领先", "opposite": "逆势下行", "flat": "行业持平",
    "rise": "市场平 · 行业涨", "fall": "市场平 · 行业跌",
}
FILTERS = {"ahead": "跑赢行业等权", "trend": "白线高于黄线", "rising": "个股区间上涨",
           "both": "前后两段均强", "signal": "B1 / B2 / 首砖 / 单针"}


def number(value):
    return type(value) in (int, float) and math.isfinite(value)


def classify(market, industry):
    if not number(market) or not number(industry):
        return None
    if industry == 0:
        return "flat"
    if market == 0:
        return "rise" if industry > 0 else "fall"
    if market > 0:
        return "opposite" if industry < 0 else "lead" if industry > market else "follow"
    return "counter" if industry > 0 else "resist" if industry > market else "lag"


def movement(bars, a, b):
    if not bars[a] or not bars[b]:
        return None
    lo, hi = bars[a][3], bars[b][3]
    if not (number(lo) and lo > 0 and number(hi) and hi > 0):
        return None
    return round(100 * (hi/lo-1), 6)


def _difference(a, b):
    return round(a-b, 6) if number(a) and number(b) else None


def compare(snap, window, mode, pivot=None, *, universe="exST"):
    """A valid price on both endpoints is required. Keep pre-filter sector ranks including ties."""
    if universe not in ("exST", "legacy"):
        raise ValueError("区间候选范围无效。")
    level = snap.get("level", "L2")
    if level != window.get("level", "L2"):
        raise ValueError("行业和区间的层级不一致，请重新比较。")
    start, end, dates = window["start"], window["end"], snap["days"]
    if (mode not in ("volume","chips") or start not in dates or end not in dates or not start < end <= snap["day"]
            or window["day"] != snap["day"] or snap["version"] != window["version"] or snap["partial"]):
        raise ValueError("请选择有个股归档的复盘日和至少两个有效交易日。")
    a, b = dates.index(start), dates.index(end)
    market = movement(snap["market"][mode], a, b)
    if market is None:
        raise ValueError("全 A 在所选区间缺少可比活跃市值。")
    parts = []
    if pivot:
        if pivot not in dates or not start < pivot < end:
            raise ValueError("分界日须是统计区间内的中间交易日。")
        p = dates.index(pivot)
        for i, j in ((a, p), (p, b)):
            daily = terminal_data.interval(snap["day"], dates[i], dates[j], feed=snap["feed"], level=level)
            if daily["version"] != snap["version"]:
                raise ValueError("行情版本已变更，请重新比较。")
            current = movement(snap["market"][mode], i, j)
            if current is None:
                raise ValueError("分界日的全 A 活跃市值不完整。")
            parts.append((i, j, current, daily))
    result = dict(day=snap["day"], version=snap["version"], feed=snap["feed"], level=level, mode=mode, start=start,
                  end=end, pivot=pivot or None, market=market, legs=[m for _, _, m, _ in parts],
                  sectors=[], missingSectors=0, unclassified=0, missingPrice=0, universe=universe, riskExcluded=0)
    for sector in snap["sectors"]:
        sid = sector["id"]
        if sid == UNCLASSIFIED:
            result["unclassified"] += len(sector["stocks"])
            continue
        gain = movement(sector[mode], a, b)
        if gain is None:
            result["missingSectors"] += 1
            continue
        label = classify(market, gain)
        reference = window["sectors"].get(sid)
        legs = [movement(sector[mode], i, j) for i, j, _, _ in parts]
        prices = [d["sectors"].get(sid) for _, _, _, d in parts]
        both = bool(parts) and all(number(x) and x > y for x, y in zip(legs, result["legs"]))
        row = dict(id=sid, name=sector["name"], gain=gain, band=label, label=BANDS[label],
                   advantage=_difference(gain, market), benchmark=reference, both=both,
                   valid=window["coverage"].get(sid, {}).get("valid", 0),
                   up=window["advancing"].get(sid), legs=legs, prices=prices, stocks=[])
        values = window["stocks"]
        ordered = sorted([x for x in sector["stocks"] if number(values.get(x["code"]))],
                         key=lambda x: (-values[x["code"]], x["code"]))
        result["missingPrice"] += len(sector["stocks"])-len(ordered)
        previous = rank = None
        for index, stock in enumerate(ordered, 1):
            code = stock["code"]
            value = values[code]
            if previous != value:
                rank = index
                previous = value
            # Preserve all comparable constituents in the benchmark and original rank.
            if universe == "exST" and stock.get("riskName"):
                result["riskExcluded"] += 1
                continue
            returns = [d["stocks"].get(code) for _, _, _, d in parts]
            white, yellow = stock.get("white"), stock.get("yellow")
            ahead = _difference(value, reference)
            flags = dict(ahead=number(ahead) and ahead>0, rising=value>0,
                         both=both and all(number(v) and number(r) and v>r for v,r in zip(returns,prices)),
                         trend=number(white) and number(yellow) and white>yellow,
                         signal=bool(set(stock.get("signals", [])) & {"B1","B2","首砖","单针"}))
            row["stocks"].append(dict(code=code, stock=value, rank=rank, excess=ahead, legs=returns,
                                      flags=[key for key, present in flags.items() if present]))
        result["sectors"].append(row)
    return result


def scan(day, start, end, mode, feed, pivot, *, universe="exST", level="L2"):
    snap = terminal_data.snapshot(day, feed=feed, level=level, comparison=(start, end, pivot or None))
    window = terminal_data.interval(day, start, end, feed=feed, level=level)
    return compare(snap, window, mode, pivot, universe=universe)


def freeze(snap, window, mode, sid, code, settings):
    """Recompute evidence from the selected version, never accept client returns or classifications."""
    if not isinstance(settings, dict):
        raise ValueError("区间挖掘条件格式不符。")
    if settings.get("universe", "exST") != "exST":
        raise ValueError("旧卡名单只供回放，请重新挖掘后建卡。")
    if settings.get("level", snap.get("level", "L2")) != snap.get("level", "L2"):
        raise ValueError("区间挖掘的行业层级已经改变，请重新选择。")
    band = settings.get("band", "all")
    flags = settings.get("flags", [])
    pivot = settings.get("pivot")
    sort = settings.get("sort", "excess")
    if (not isinstance(flags, list) or not all(isinstance(x,str) and x in FILTERS for x in flags)
            or len(flags) != len(set(flags)) or not isinstance(band,str) or band not in {"all", *BANDS}
            or sort not in ("excess", "stock", "rank", "flow")
            or pivot is not None and not isinstance(pivot,str) or type(settings.get("cross", False)) is not bool):
        raise ValueError("请重新核对区间挖掘条件。")
    view = compare(snap, window, mode, pivot)
    sector = next((s for s in view["sectors"] if s["id"] == sid), None)
    if not sector or band not in ("all", sector["band"]):
        raise ValueError("该行业未命中所选区间条件。")
    stock = next((x for x in sector["stocks"] if x["code"] == code), None)
    if not stock or not set(flags).issubset(stock["flags"]):
        raise ValueError("该股未命中所选区间条件。")
    conditions = [FILTERS[x] for x in flags]
    cross = settings.get("cross") is True
    groups = [row for row in view["sectors"] if band in ("all", row["band"])] if cross else [sector]
    eligible = [item for row in groups for item in row["stocks"]]
    matched = sum(set(flags).issubset(item["flags"]) for item in eligible)
    return dict(start=view["start"], end=view["end"], pivot=view["pivot"], mode=mode, level=view["level"],
                label=sector["label"], market=view["market"], sector=sector["gain"],
                benchmark=sector["benchmark"], stock=stock["stock"], rank=stock["rank"],
                conditions=conditions, band=band, flags=flags, cross=cross, sort=sort, matched=matched,
                eligible=len(eligible), universe=view["universe"], sectorLegs=sector["legs"],
                marketLegs=view["legs"], stockLegs=stock["legs"], benchmarkLegs=sector["prices"])
