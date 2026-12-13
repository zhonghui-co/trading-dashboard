"""Local read-only market endpoints and reproducible evidence for a trading card."""
from math import isfinite

from app import lifecycle
from app import market_access
from app import terminal_data, strength, overview_candidates
from app.terminal_history import UNCLASSIFIED


def get(path, args):
    def arg(name, default=""):
        return args.get(name, [default])[0]

    day, feed, level = arg("day"), arg("feed", "v6"), arg("level", "L2")
    if path == "/terminal/api/calendar":
        result = terminal_data.calendar(feed)
        blocked = market_access.first_blocked_day()
        if blocked:
            result["days"] = [d for d in result["days"] if d < blocked]
            result["partialDays"] = [d for d in result["partialDays"] if d < blocked]
            result["latest"] = result["days"][-1] if result["days"] else None
            if result["latestFull"] and result["latestFull"] >= blocked:
                partial = set(result["partialDays"])
                result["latestFull"] = next((d for d in reversed(result["days"]) if d not in partial), None)
        result.update(market_access.bounds())
        result["version"] = terminal_data.current()
        result["latestQuoted"] = result["latestFull"]
        if feed == "native":
            result["latestFull"] = result["verifiedDay"] if result["verifiedDay"] in result["days"] else None
        return result
    if arg("version") and arg("version") != terminal_data.current():
        raise ValueError("行情版本已切换，请重新载入复盘日。")
    if path == "/terminal/api/candidates":
        return overview_candidates.scan(day, feed, level)
    if path == "/terminal/api/history":
        return terminal_data.history(day, arg("before"), feed=feed, level=level)
    if path == "/terminal/api/trends":
        return terminal_data.trends(day, feed=feed, level=level)
    if path == "/terminal/api/strength":
        return strength.scan(day, arg("start"), arg("end"), arg("mode","volume"), feed, arg("pivot"),
                             universe=arg("universe", "exST"), level=level)
    if path == "/terminal/api/interval":
        return terminal_data.interval(day, arg("start"), arg("end"), feed=feed, level=level)
    length = int(arg("length", "120"))
    if path == "/terminal/api/snapshot":
        return dict(terminal_data.snapshot(day, length=length, feed=feed, level=level),
                    verified=feed == "native" and market_access.verified(day),
                    verifiedSession=market_access.verified_session(day) if feed == "native" else None)
    if path == "/terminal/api/flows":
        return terminal_data.daily_flows(day, arg("sector"), length=length, feed=feed,
                                         since=arg("since", None), level=level)
    if path == "/terminal/api/charts":
        charts = terminal_data.charts(day, arg("codes").split(","), length=length, feed=feed, since=arg("since", None))
        if arg("version") and arg("version") != terminal_data.current():
            raise ValueError("证券归档已更新，请重新载入复盘日。")
        return charts
    raise KeyError(path)


def freeze(day, code, request, expected_version=None):
    """Keep only server-computed readings. Rankings use the same end-of-day universe as the lists."""
    if not isinstance(request, dict) or not all(isinstance(request.get(k), str) for k in ("start","end","mode","sectorId")):
        raise ValueError("请重新选择行业和比较区间。")
    start, end, mode = (request[k] for k in ("start","end","mode"))
    if mode not in {"volume","chips"} or not start <= end <= day:
        raise ValueError("统计口径或截止日期无效。")
    feed, level = request.get("feed", "v6"), request.get("level", "L2")
    segment = request.get("segment")
    pivot = segment.get("pivot") if isinstance(segment, dict) else None
    snap = terminal_data.snapshot(day, feed=feed, level=level, comparison=(start, end, pivot))
    sector = next((s for s in snap["sectors"] if s["id"] == request["sectorId"]), None)
    stock = sector and next((s for s in sector["stocks"] if s["code"] == code), None)
    if not stock:
        raise ValueError("所选个股不在该行业当日可核对的名单中。")
    if stock.get("riskName"):
        raise ValueError("复盘日为 ST 或 *ST，不能新建交易卡。")
    pin, cursor, view_end = request.get("pin"), request.get("cursor", day), request.get("viewEnd", day)
    span = request.get("span", 45)
    sessions = snap.get("sessions", snap["days"])
    if (type(span) is not int or not 10 <= span <= 250
            or any(d not in sessions for d in (start, end, cursor, view_end))
            or pin is not None and pin not in sessions):
        raise ValueError("图窗或钉点超出本次复盘范围。")
    right = sessions.index(view_end)
    if not sessions[max(0, right - span + 1)] <= cursor <= view_end:
        raise ValueError("请将光标移回当前图窗。")
    window = terminal_data.interval(day, start, end, feed=feed, level=level)
    if snap["version"] != window["version"] or expected_version and snap["version"] != expected_version:
        raise lifecycle.Conflict("行情版本已更新，请重新核对读盘证据。")
    a, b = (snap["days"].index(d) for d in (start, end))

    def change(bars):
        if bars[a] and bars[b] and bars[a][3] and bars[b][3]:
            return round((bars[b][3] / bars[a][3] - 1) * 100, 4)
        return None

    def number(x):
        return isinstance(x, (int,float)) and isfinite(x)

    change_pct = window["stocks"].get(code)
    benchmark = window["sectors"].get(sector["id"])
    universe = [window["stocks"].get(s["code"]) for s in sector["stocks"]]
    if sector["id"] == UNCLASSIFIED:
        universe = []
    rank = 1 + sum(number(x) and x > change_pct for x in universe) if universe and number(change_pct) else None
    extra = {}
    if "segment" in request:
        extra["segment"] = strength.freeze(snap, window, mode, sector["id"], code, request["segment"])
    return dict(start=start, end=end, mode=mode, feed=feed, level=level, sector=sector["name"], sectorId=sector["id"],
                marketActivity=change(snap["market"][mode]), sectorActivity=change(sector[mode]),
                performance=change_pct, benchmark=benchmark,
                excess=round(change_pct-benchmark,4) if number(change_pct) and number(benchmark) else None,
                rank=rank, valid=sum(map(number, universe)), coverage=window["coverage"].get(sector["id"]),
                source=snap.get("source"), versions=snap.get("versions"), pin=pin, cursor=cursor,
                viewEnd=view_end, span=span, archiveVersion=snap["version"],
                verified=feed == "native" and market_access.verified(day),
                mainLine="ma" if request.get("mainLine") == "ma" and request.get("indicator") != "bbi" else "zx",
                indicator=request.get("indicator") if request.get("indicator") in ("kdj","macd","needle","brick") else "volume",
                signals=request.get("signals") is not False,
                regime=snap["market"]["regime"][mode],
                breadth=dict(up=sector["up"], valid=sector["valid"]),
                b1=dict(hits=sector["b1"], valid=sector["b1Valid"]), **extra)
