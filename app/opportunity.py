"""Dated research views of the published market archive. All database access is read-only."""
from collections import defaultdict
from contextlib import closing
from datetime import date
from functools import lru_cache
import re

from workbench.engine import history_access, pi_window, review, stock_names, store
from workbench.engine.security_codes import lookup
from workbench.service import current

LEVEL_NAMES = {"L1": "申万一级", "L2": "申万二级"}
SOURCES = {key: "本机 TuShare 归档 · 量能 EMA10 / 活筹 EMA30 · " + label for key, label in LEVEL_NAMES.items()}
SOURCE = SOURCES["L2"]
SIGNALS = {"B1": 2, "B2": 64, "首砖": 8, "单针": 16, "DD": 128}
ENTRY = set(SIGNALS) - {"DD"}


def _compact(day):
    if not isinstance(day, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
        raise ValueError("复盘日需要 YYYY-MM-DD。")
    return date.fromisoformat(day).strftime("%Y%m%d")


def _iso(day):
    return f"{day[:4]}-{day[4:6]}-{day[6:]}" if day else None


def _change(value, previous):
    if value is None or previous is None or previous <= 0:
        return None, None
    return round(value - previous, 6), round(100 * (value / previous - 1), 6)


@lru_cache(maxsize=3)
def _calendar(version):
    if not version:
        return ()
    with review.reader() as db:
        rows = db.execute("SELECT day FROM series WHERE id='ALL' AND day BETWEEN ? AND ? ORDER BY day",
                          (pi_window.floor() or "", version[:8]))
        return tuple(_iso(d) for d, in rows)


def calendar():
    days = _calendar(current())
    return {"days": list(days), "latest": days[-1] if days else None}


def _context(day):
    compact = _compact(day)
    version = current()
    return (version, compact) if day in _calendar(version) else (None, compact)


def _regime(rows, column, high, low):
    value = prev = last_return = change = rate = since = None
    state = "待确认"
    for row in rows:
        close = row[column]
        change, rate = _change(close, value)
        if close is None:
            state, since = "待确认", None
        if rate is not None:
            # Evaluate strict thresholds on the unrounded return, as the publisher does.
            move = (close / value - 1) * 100
            combined = move + (last_return or 0)
            new = "多头" if max(move, combined) > high else "空头" if min(move, combined) < low else state
            if new != state:
                state, since = new, _iso(row[0])
            last_return = move
        else:
            last_return = None
        prev, value = value, close
    return dict(close=value, previous=prev, change=change, changePct=rate, regime=state, since=since)


def _window(values, whole):
    """Indices correspond to market sessions; a missing sector day never shifts the baseline."""
    result = dict(close=values[-1])
    for n in (1, 5, 20):
        local = _change(values[-1], values[-n - 1])[1] if len(values) > n else None
        benchmark = _change(whole[-1], whole[-n - 1])[1] if len(whole) > n else None
        result[f"pct{n}"] = local
        result[f"excess{n}"] = round(local - benchmark, 6) if None not in (local, benchmark) else None
    up = beat = valid = paired = 0
    for i in range(max(1, len(values) - 5), len(values)):
        local = _change(values[i], values[i-1])[1]
        market = _change(whole[i], whole[i-1])[1]
        if local is not None:
            valid += 1
            up += int(local > 0)
            if market is not None:
                paired += 1
                beat += int(local > market)
    result.update(upDays5=up, beatDays5=beat, validDays5=valid, pairedDays5=paired)
    return result


def _share(numerator, denominator):
    return round(100 * numerator / denominator, 4) if denominator else None


def _past_breadth(db, day, level):
    if not day:
        return {}
    sql = """SELECT m.sector, sum(CASE WHEN b.c>b.prev THEN 1 ELSE 0 END), count(*)
             FROM (SELECT DISTINCT m.code,m.sector FROM member m JOIN sector s ON s.id=m.sector
                   WHERE s.level=? AND m.begin<=? AND m.end>?) m
             JOIN bar b ON b.code=m.code AND b.day=?
             LEFT JOIN prices.instrument i ON i.code=m.code
             WHERE coalesce(i.listed,'')<? AND coalesce(nullif(i.delisted,''),'99999999')>?
               AND b.c>0 AND b.prev>0 GROUP BY m.sector"""
    return {sector: _share(up, valid) for sector, up, valid in db.execute(sql, (level, day, day, day, day, day))}


def _price_return(close, factor, archived, base):
    if not base:
        return None
    first, first_factor, first_archive = base
    if factor and factor > 0 and first_factor and first_factor > 0 and first and first > 0:
        return _change(close * factor, first * first_factor)[1]
    if archived and archived > 0 and first_archive and first_archive > 0:
        return _change(archived, first_archive)[1]
    return None


def _counter():
    return dict(members=0, valid=0, up=0, quotes=0, flow=None, flowCount=0)


def _count(counter, close, previous, flow):
    counter["members"] += 1
    if close is not None and close > 0:
        counter["quotes"] += 1
        if previous is not None and previous > 0:
            counter["valid"] += 1
            counter["up"] += int(close > previous)
    if flow is not None:
        counter["flow"] = (counter["flow"] or 0) + flow
        counter["flowCount"] += 1


@lru_cache(maxsize=8)
def _snapshot(version, day, level="L2"):
    with review.reader() as db:
        db.execute("BEGIN")
        timeline = db.execute("SELECT day,a,b FROM series WHERE id='ALL' AND day BETWEEN ? AND ? ORDER BY day",
                              (pi_window.floor() or "", day)).fetchall()
        if not timeline or timeline[-1][0] != day:
            raise ValueError("所选交易日尚无市场归档。")
        recent = timeline[-21:]
        dates = [point[0] for point in recent]
        base5 = dates[-6] if len(dates) >= 6 else None
        volume, chips = _regime(timeline, 1, 6.5, -4.5), _regime(timeline, 2, 5.4, -2.6)
        indices = [[point[i] for point in recent] for i in (1, 2)]
        for series, values in zip((volume, chips), indices):
            series.update(_window(values, values))
        market = dict(volume=volume, chips=chips, **_counter(),
                      history=[dict(day=_iso(d), volume=a, chips=b) for d, a, b in recent[-20:]])
        sectors = {}
        sector_days = defaultdict(dict)
        sql = """SELECT s.id,s.name,t.day,t.a,t.b FROM sector s LEFT JOIN series t
                 ON t.id=s.id AND t.day BETWEEN ? AND ? WHERE s.level=?"""
        for sid, name, d, a, b in db.execute(sql, (dates[0], day, level)):
            sector_days[(sid, name)][d] = (a, b)
        for (sid, name), series in sector_days.items():
            aligned = [series.get(d, (None, None)) for d in dates]
            active, chip = aligned[-1]
            previous_a, previous_b = aligned[-2] if len(aligned) > 1 else (None, None)
            a_stats, b_stats = (_window([point[i] for point in aligned], indices[i]) for i in (0, 1))
            sectors[sid] = dict(id=sid, name=name, active=active, activeChange=_change(active, previous_a)[0],
                                activePct=a_stats["pct1"], chipsChange=_change(chip, previous_b)[0],
                                volume=a_stats, chips=b_stats, **_counter())
        earlier_breadth = _past_breadth(db, base5, level)
        initial = {}
        if base5:
            initial = {code: (close, factor, archive) for code, close, factor, archive in
                       db.execute("SELECT code,c,factor,ac FROM prices.quote WHERE day=?", (base5,))}
        positive_flows = defaultdict(list)
        membership = defaultdict(set)
        for code, sid in db.execute("""SELECT m.code,m.sector FROM member m JOIN sector s ON s.id=m.sector
                                       WHERE s.level=? AND m.begin<=? AND m.end>?""", (level, day, day)):
            membership[code].add(sid)
        # Listing dates and historical names determine the eligible pool as of this close.
        name_history = store.meta(db, "security_names", {})
        verified = db.execute("SELECT value FROM prices.info WHERE key='master_verified'").fetchone()
        rows = db.execute("""SELECT s.code,coalesce(i.name,s.name),i.listed,b.c,b.prev,b.flow,
                                    m.flags,m.j,m.volume_ratio,m.basis,q.factor,q.ac,m.white,m.yellow
                             FROM stock s LEFT JOIN prices.instrument i ON i.code=s.code
                             LEFT JOIN bar b ON b.code=s.code AND b.day=?
                             LEFT JOIN prices.metric m ON m.code=s.code AND m.day=?
                             LEFT JOIN prices.quote q ON q.code=s.code AND q.day=?
                             WHERE (i.listed IS NULL OR i.listed<=?)
                             AND (nullif(i.delisted,'') IS NULL OR i.delisted>?)""", (day, day, day, day, day))
        stocks = {}
        for code, latest_name, listed, close, prev, flow, flags, j, ratio, basis, factor, archive_close, white, yellow in rows:
            if listed == day:
                prev = None
            # A quoted instrument with unknown listing date still has a daily observation.
            if not listed and close is None:
                continue
            _count(market, close, prev, flow)
            ids = membership.get(code, set())
            # Only a name already in effect may become a historical eligibility fact.
            name = stock_names.effective_name(code, None, day, name_history)
            if not name and verified and day == verified[0]:
                name = latest_name
            for sid in ids:
                if flow is not None and flow > 0:
                    positive_flows[sid].append({"code":code, "name":name or code, "flow":flow})
                _count(sectors[sid], close, prev, flow)
            if not close or close <= 0:
                continue
            if not name or stock_names.risk_name(name):
                continue
            anchor_basis = "因子" if factor and factor > 0 else "归档"
            compatible = basis == anchor_basis and (anchor_basis == "因子" or bool(archive_close and archive_close > 0))
            sid = next(iter(ids)) if len(ids) == 1 else None
            labels = [key for key, bit in SIGNALS.items() if compatible and flags is not None and flags & bit]
            scale = None
            if compatible:
                scale = 1 / factor if basis == "因子" else close / archive_close
            white_px = white * scale if scale is not None and white is not None else None
            yellow_px = yellow * scale if scale is not None and yellow is not None else None
            stocks[code] = dict(code=code, name=name, sectorId=sid, sectorName=sectors[sid]["name"] if sid else None,
                                close=close, changePct=_change(close, prev)[1], j=j if compatible else None,
                                volumeRatio=ratio if compatible else None, signals=labels, flow=flow,
                                return5=_price_return(close, factor, archive_close, initial.get(code)),
                                distWhitePct=_change(close, white_px)[1], distYellowPct=_change(close, yellow_px)[1])
        origin = db.execute("SELECT source FROM availability WHERE day=?", (day,)).fetchone()
        for group in [market, *sectors.values()]:
            if group["flow"] is not None:
                group["flow"] = round(group["flow"], 6)
            group["breadthPct"] = _share(group["up"], group["valid"])
            group["flowCoveragePct"] = _share(group["flowCount"], group["members"])
        for sid, sector in sectors.items():
            before = earlier_breadth.get(sid)
            sector["breadthChange5"] = (round(sector["breadthPct"] - before, 4)
                                        if None not in (before, sector["breadthPct"]) else None)
            positive = sorted(positive_flows[sid], key=lambda item: (-item["flow"], item["code"]))
            sector["positiveFlowCount"] = len(positive) if sector["flowCount"] else None
            sector["topInflow"] = positive[:3]
            sector["top3InflowShare"] = _share(sum(x["flow"] for x in positive[:3]), sum(x["flow"] for x in positive))
        directions = sorted((s for s in sectors.values() if s["members"] or s["active"] is not None),
                            key=lambda s: (s["activeChange"] is None, -(s["activeChange"] or 0), s["id"]))
        return {"day": _iso(day), "available": True, "source": SOURCES[level], "version": version,
                "origin": origin[0] if origin else None, "market": market, "sectors": directions, "message": ""}, stocks


def board(day):
    version, key = _context(day)
    if not version:
        return dict(day=day, available=False, source=SOURCE, market=None, sectors=[], message="所选日期没有已发布的交易日行情。")
    return _snapshot(version, key, "L2")[0]


def universe(day):
    """Complete eligible stock rows in this close, for cross-industry research."""
    version, key = _context(day)
    return tuple(_snapshot(version, key, "L2")[1].values()) if version else ()


def candidates(day, sector="", query="", signal="", limit=60, sort="code"):
    orders = {"code": None, "momentum": "return5", "volume": "volumeRatio", "flow": "flow"}
    if sort not in orders:
        raise ValueError("未知排序。")
    if signal and signal not in {"全部", *SIGNALS}:
        raise ValueError("未知定式。")
    if sector and not re.fullmatch(r"[0-9]{6}\.SI", sector):
        raise ValueError("行业代码无效。")
    if type(limit) is not int or not 1 <= limit <= 500:
        raise ValueError("每次可读取 1 至 500 只候选。")
    version, key = _context(day)
    if not version:
        return dict(day=day, available=False, rows=[], total=0, source=SOURCE)
    stocks = _snapshot(version, key, "L2")[1].values()
    needle = query.strip().upper()
    lookup_code = lookup(needle) if needle else None
    result = []
    for row in stocks:
        if sector and row["sectorId"] != sector:
            continue
        if needle and needle not in row["code"] and needle not in row["name"].upper() and row["code"] != lookup_code:
            continue
        if signal and signal != "全部" and signal not in row["signals"]:
            continue
        if not needle and not signal and ENTRY.isdisjoint(row["signals"]):
            continue
        result.append(row)
    order = orders[sort]
    if order:
        direction = 1 if sort == "volume" else -1
        result.sort(key=lambda row: (row[order] is None, direction * (row[order] or 0), row["code"]))
    else:
        result.sort(key=lambda row: row["code"])
    return dict(day=day, available=True, source=SOURCE, total=len(result), rows=result[:limit])


def _stock(day, code, level="L2"):
    if level not in ("L1", "L2"):
        raise ValueError("行业层级须为申万一级或二级。")
    version, key = _context(day)
    if not version:
        raise ValueError("所选日期没有已发布的交易日行情。")
    context, stocks = _snapshot(version, key, level)
    if not isinstance(code, str):
        raise ValueError("证券代码无效。")
    row = stocks.get(lookup(code.upper()))
    if row is None:
        raise ValueError("该证券在复盘日没有符合范围的行情。")
    return context, row


def _activity_values(records, days):
    """Replay the publisher's two per-stock active-value weights in observation order."""
    by_day = {}
    include = set(days)
    ema_vol = ema_turn = None
    warm_turn = 0.0
    count = 0
    for day, price, vol, free, rate in records:
        volume_value = chips_value = None
        if vol is not None:
            ema_vol = vol if ema_vol is None else ema_vol + (vol - ema_vol) * 2 / 11
            if price is not None:
                volume_value = ema_vol * price / 1000000
            if free and free > 0:
                turn = min(1.0, max(0.0, (rate if rate is not None else vol / free) / 100))
                count += 1
                if count <= 30:
                    warm_turn += turn
                    if count == 30:
                        ema_turn = warm_turn / 30
                else:
                    ema_turn += (turn - ema_turn) * 2 / 31
                if ema_turn is not None and price is not None:
                    chips_value = ema_turn * free * price / 10000
        if day in include:
            by_day[day] = (volume_value, chips_value)
    return [by_day.get(day, (None, None)) for day in days]


@lru_cache(maxsize=64)
def _stock_activity(version, day, code, sector, level="L2"):
    with review.reader() as db:
        db.execute("BEGIN")
        floor = pi_window.floor() or ""
        days = [d for d, in db.execute("""SELECT day FROM series WHERE id='ALL'
                                          AND day BETWEEN ? AND ? ORDER BY day DESC LIMIT 21""",
                                       (floor, day))][::-1]
        if not days:
            raise ValueError("缺少市场交易日序列。")
        refs = dict((d, (a, b)) for d, a, b in db.execute(
            "SELECT day,a,b FROM series WHERE id=? AND day BETWEEN ? AND ?", (sector, days[0], day)))
        records = db.execute("""SELECT b.day,b.c,b.vol,b.free,t.rate FROM bar b LEFT JOIN turnover t
                                ON t.code=b.code AND t.day=b.day
                                WHERE b.code=? AND b.day<=? ORDER BY b.day""", (code, day))
        active = _activity_values(records, days)
    result = {"benchmark": "所选日所属" + LEVEL_NAMES[level] + "行业", "sectorId": sector}
    for i, key in enumerate(("volume","chips")):
        reference = [refs.get(d, (None, None))[i] for d in days]
        result[key] = _window([row[i] for row in active], reference)
    result["history"] = [{"day":_iso(d), "volume":a, "chips":b}
                         for d, (a, b) in zip(days[-20:], active[-20:])]
    return result


def detail(day, code, *, level="L2"):
    context, stock = _stock(day, code, level)
    with closing(history_access.read_db()) as db:
        db.execute("BEGIN")
        chart = history_access.prices(db, stock["code"], _compact(day), limit=60)
    bars = []
    for bar in chart["rows"]:
        bars.append({**{field: bar[field] for field in ("o", "h", "l", "c", "vol", "white", "yellow", "j")},
                     "day": _iso(bar["day"])})
    activity = _stock_activity(context["version"], _compact(day), stock["code"], stock["sectorId"], level)
    if current() != context["version"]:
        raise ValueError("行情发布版本已切换，请重新读取该交易日。")
    return dict(day=day, stock=stock, bars=bars, activity=activity, version=context["version"], source=context["source"],
                priceBasis="前复权 · 截至所选日期，成交量单位为手")


def freeze(day, code, *, level="L2"):
    context, stock = _stock(day, code, level)
    sector = next((s for s in context["sectors"] if s["id"] == stock["sectorId"]), None)
    chart = detail(day, code, level=level)
    if context["version"] != chart["version"]:
        raise ValueError("冻结时行情版本已变化，请重新打开个股证据。")
    bar = chart["bars"][-1] if chart["bars"] and chart["bars"][-1]["day"] == day else None
    return dict(day=day, level=level, source=context["source"], version=context["version"],
                market=context["market"], sector=sector,
                stock={**stock, "bar": bar, "activity": chart["activity"]}, priceBasis=chart["priceBasis"])
