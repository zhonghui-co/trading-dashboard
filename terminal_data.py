"""Point-in-time terminal views. v6 activity and constituent price returns stay separate."""
from collections import defaultdict
from functools import lru_cache
import re

import archive_research as archive
from opportunity import SIGNALS, _calendar, _change, _compact, _iso, _price_return, _share
from workbench.engine import review, stock_names, store
from workbench.engine.history import QFQ_SELECT
from workbench.engine.security_codes import canonical
from workbench.service import current

MAX_LENGTH = 1000
MAX_CODES = 50
FLOW_BASIS = " · 净额占比除以全 A 大单及特大单净额，活跃占比与贡献分别用行业量能日增量、行业资金净额除以全 A 量能日增量"
LOCAL_FLOW = "本机 TuShare · 当日在籍成分大单及特大单净额，亿元 · 五日限连续五个交易日有数据的成分" + FLOW_BASIS
ORIGINAL_FLOW = "v6-flow 原榜 · 亿元 · 五日累计沿用原值，逐日覆盖未单列" + FLOW_BASIS
BASIS = "复盘日在籍成分，区间两端均有可比复权收盘价的股票等权平均，单位 %"


def _index():
    return archive._read("archive.js"), archive._read("market-history.json")


def _sessions(history):
    return sorted(set(history["volume"]) | set(history["chips"]))


def calendar():
    days = [_iso(d) for d in _sessions(archive._read("market-history.json"))]
    local = set(_calendar(current()))
    return dict(days=days, latest=days[-1] if days else None,
                latestFull=next((d for d in reversed(days) if d in local), None),
                partialDays=[d for d in days if d not in local])


def _window(day, length, minimum=1):
    if type(length) is not int or not 1 <= length <= MAX_LENGTH:
        raise ValueError(f"日线长度需为 1 至 {MAX_LENGTH} 的整数。")
    date = _compact(day)
    index, history = _index()
    dates = _sessions(history)
    if date not in dates:
        raise ValueError("所选日期没有 v6 交易日归档。")
    stop = dates.index(date) + 1
    version = current()
    return (index, history, dates[max(0, stop-max(length, minimum)):stop],
            version if day in _calendar(version) else None)


def _check(version):
    if version and version != current():
        raise ValueError("行情发布版本已切换，请重新读取该交易日。")


def _sectors(index):
    return {sid: name for mode in archive.MODES
            for sid, (name, layer) in index["modes"][mode]["sectors"].items() if layer == "L2"}


@lru_cache(maxsize=6)
def _year(key, ids):
    # Drop unrelated levels and right-looking fractals from the verified v6 pack.
    pack = archive._pack(key)
    data = {sid: pack["sectors"][sid] for sid in ids if sid in pack["sectors"]}
    data["ALL"] = pack["market"]
    return {d: i for i, d in enumerate(pack["dates"])}, data


def _activity(index, history, dates, market, sectors):
    versions = {}
    years = sorted({d[:4] for d in dates})
    for mode in archive.MODES:
        keys = index["modes"][mode]["years"]
        versions[mode] = keys.get(dates[-1][:4])
        for item in [market, *sectors.values()]:
            item[mode] = [None] * len(dates)
            item[mode+"White"] = [None] * len(dates)
        for year in years:
            if year not in keys:
                continue
            slots, data = _year(keys[year], tuple(sectors))
            offsets = [(i, slots[d]) for i, d in enumerate(dates) if d in slots]
            for sid, rows in data.items():
                item = market if sid == "ALL" else sectors[sid]
                candles, white = item[mode], item[mode+"White"]
                for i, j in offsets:
                    row = rows[j]
                    if row and None not in row[:4]:
                        candles[i] = row[:4]
                        white[i] = row[4]
        regimes, marks = [], []
        for d in dates:
            obs = history[mode].get(d)
            since = obs[3] if obs and obs[3] and obs[3] <= d else None
            mark = obs[2] if since else None
            regimes.append(mark)
            if mark and since == d:
                marks.append(dict(day=_iso(d), type=mark))
        market["regimes"][mode] = regimes
        market["regime"][mode] = regimes[-1]
        market["since"][mode] = _iso(since) if mark else None
        market["marks"][mode] = marks
    return versions


@lru_cache(maxsize=6)
def _members(version, date):
    """Today's constituents, including suspended names and separately flagged ST issues."""
    with review.reader() as db:
        db.execute("BEGIN")
        history = store.meta(db, "security_names", {})
        verified = db.execute("SELECT value FROM prices.info WHERE key='master_verified'").fetchone()
        rows = db.execute("""
            SELECT DISTINCT m.sector,s.code,i.listed,coalesce(i.name,s.name),parent.name
            FROM member m JOIN sector l ON l.id=m.sector AND l.level='L2'
            LEFT JOIN sector parent ON parent.id=l.parent
            JOIN stock s ON s.code=m.code LEFT JOIN prices.instrument i ON i.code=m.code
            WHERE m.begin<=? AND m.end>? AND (i.listed IS NULL OR i.listed<=?)
            AND (nullif(i.delisted,'') IS NULL OR i.delisted>?) ORDER BY s.code""", (date,)*4)
        groups = defaultdict(dict)
        for sid, code, listed, latest, parent in rows:
            name = stock_names.effective_name(code, None, date, history)
            if not name and verified and verified[0] == date:
                name = latest
            groups[sid][code] = (name, listed, parent)
    return dict(groups)


def _line(value, scale):
    # Match the existing price-history publication (six decimals), then its chart precision.
    return round(round(value * scale, 6), 5) if scale and value is not None else None


def _screen(row, name, listed, date):
    (code, close, prev, flow, factor, archived, basis, white, yellow, j,
     ratio, flags, warm, flow5, prev_ratio) = row
    if listed == date or not prev or prev < 0:
        prev = None
    scale = None
    if factor and factor > 0:
        if basis == "因子":
            scale = 1 / factor
    elif archived and archived > 0 and basis == "归档":
        scale = close / archived
    eligible = bool(name and not stock_names.risk_name(name) and scale is not None)
    b1_valid = eligible and warm == 10 and j is not None and flags is not None
    signals = [key for key, bit in SIGNALS.items() if eligible and (flags or 0) & bit
               and (key != "B1" or b1_valid)]
    return dict(code=code, name=name or code, close=close, previousClose=prev,
                canObserve=bool(name and not stock_names.risk_name(name)),
                changePct=_change(close, prev)[1], signals=signals, b1Valid=b1_valid,
                j=round(j, 5) if scale and j is not None else None,
                white=_line(white, scale), yellow=_line(yellow, scale),
                volumeRatio=ratio if scale else None, prevVolumeRatio=prev_ratio if listed != date else None,
                flow=flow, flow5=flow5)


@lru_cache(maxsize=5)
def _constituents(version, date):
    # Aggregate from the same daily bar and metric records used by opportunity.py.
    groups = _members(version, date)
    with review.reader() as db:
        db.execute("BEGIN")
        sessions = db.execute("""SELECT day FROM series WHERE id='ALL' AND day<=?
                                 ORDER BY day DESC LIMIT 5""", (date,)).fetchall()
        start = sessions[-1][0] if len(sessions) == 5 else None
        previous = sessions[1][0] if len(sessions) >= 2 else None
        rows = db.execute("""
            SELECT b.code,b.c,b.prev,b.flow,b.factor,
                   CASE WHEN coalesce(b.factor,0)<=0 THEN
                       (SELECT q.ac FROM prices.quote q WHERE q.code=b.code AND q.day=b.day)
                   END,m.basis,m.white,m.yellow,m.j,
                   m.volume_ratio,m.flags,
                   (SELECT count(*) FROM (
                       SELECT basis,white,yellow FROM prices.metric
                       WHERE code=b.code AND day<=b.day ORDER BY day DESC LIMIT 10
                    ) x WHERE x.basis=m.basis AND x.white IS NOT NULL AND x.yellow IS NOT NULL),
                   (SELECT sum(f.flow) FROM bar f WHERE f.code=b.code
                    AND f.day BETWEEN ? AND b.day HAVING count(f.flow)=5),
                   (SELECT 1.0*b.vol/p.vol FROM bar p
                    WHERE p.code=b.code AND p.day=? AND p.vol>0 AND b.vol>0)
            FROM bar b
            LEFT JOIN prices.metric m ON m.code=b.code AND m.day=b.day
            WHERE b.day=? AND b.c>0""", (start, previous, date))
        by_code = {r[0]: r for r in rows}
    result = {}
    for sid, members in groups.items():
        stocks = [_screen(by_code[code], name, listed, date)
                  for code, (name, listed, _) in members.items() if code in by_code]
        valid = [s["changePct"] for s in stocks if s["changePct"] is not None]
        flows = [s["flow"] for s in stocks if s["flow"] is not None]
        five = [s["flow5"] for s in stocks if s["flow5"] is not None]
        positive = sorted((f for f in flows if f > 0), reverse=True)
        result[sid] = dict(stocks=stocks, members=len(members), valid=len(valid),
                           up=sum(p > 0 for p in valid), b1=sum("B1" in s["signals"] for s in stocks),
                           b1Valid=sum(s["b1Valid"] for s in stocks), flowCount=len(flows),
                           flow=round(sum(flows), 6) if flows else None, flow5Count=len(five),
                           flow5=round(sum(five), 6) if five else None,
                           top3InflowShare=_share(sum(positive[:3]), sum(positive)),
                           l1=next(iter(members.values()))[2])
    flows = [r[3] for r in by_code.values() if r[3] is not None]
    total = round(sum(flows), 6) if flows and len(flows) == len(by_code) else None
    return result, dict(date=date, all_mf=total, flowCount=len(flows), quotes=len(by_code))


def _delta(series):
    pair = series[-2:]
    return round(pair[1][3] - pair[0][3], 2) if len(pair) == 2 and all(pair) else None


def _flows(date, key, sectors, market, summary):
    if key:
        pack = archive._pack(key)
        if pack["date"] != date:
            raise ValueError("资金榜日期与复盘日不一致。")
        rows = [dict(row, id=row["code"], rank=rank) for rank, row in enumerate(pack["items"], 1)]
        for row in rows:
            if row["id"] in sectors:
                sectors[row["id"]].update(flow=row["mf"], flow5=row["mf_5d"], l1=row["l1"])
        summary = {k: v for k, v in pack.items() if k != "items"}
        return rows, summary, ORIGINAL_FLOW
    if summary is None:
        return [], None, "当日无资金档"
    rows = []
    market_delta = _delta(market["volume"])
    amount = summary["all_mf"]
    for sid, item in sectors.items():
        if item["flow"] is None:
            continue
        delta = _delta(item["volume"])
        rows.append(dict(id=sid, code=sid, name=item["name"], l1=item["l1"], mf=item["flow"],
                         mf_5d=item["flow5"], active=delta, mf_share=_share(item["flow"], amount),
                         active_share=_share(delta, market_delta) if delta is not None else None,
                         contrib=_share(item["flow"], market_delta) if amount is not None else None,
                         flowCount=item["flowCount"], flow5Count=item["flow5Count"]))
    rows.sort(key=lambda r: (-r["mf"], r["id"]))
    for rank, row in enumerate(rows, 1):
        row["rank"] = rank
    return rows, dict(summary, all_active=market_delta), LOCAL_FLOW


def snapshot(day, length=120):
    # The flow board always needs a prior close, even for a one-candle view.
    index, history, dates, version = _window(day, length, minimum=2)
    date = dates[-1]
    market = dict(regimes={}, regime={}, since={}, marks={})
    members, totals = _constituents(version, date) if version else ({}, None)
    sectors = {}
    for sid, name in _sectors(index).items():
        item = dict(id=sid, name=name, stocks=[], fullQuotes=bool(version), l1=None,
                    up=None, valid=None, members=None, b1=None, b1Valid=None, flow=None,
                    flowCount=None, flow5=None, flow5Count=None, top3InflowShare=None)
        item.update(members.get(sid, {}))
        sectors[sid] = item
    versions = _activity(index, history, dates, market, sectors)
    flow_key = index["flowDays"].get(date)
    versions.update(stocks=version, flow=flow_key)
    flow, summary, flow_source = _flows(date, flow_key, sectors, market, totals)
    if summary is not None:
        # v6-flow warns when opposite flows nearly cancel in the denominator.
        gross = round(sum(abs(row["mf"]) for row in flow), 6)
        amount = summary["all_mf"]
        summary.update(gross_mf=gross, n_in_mf=sum(row["mf"] > 0 for row in flow),
                       n_out_mf=sum(row["mf"] < 0 for row in flow),
                       offsetting=amount is not None and abs(amount) < .3 * gross)
        if summary["offsetting"]:
            flow_source += " · 市场流入与流出接近抵消，净额占比易失真"
        if amount is None:
            flow_source += " · 资金覆盖不全，全市场净额及相关比值留空"
    if len(dates) > length:
        dates = dates[-length:]
        for mode in archive.MODES:
            market["regimes"][mode] = market["regimes"][mode][-length:]
            market["marks"][mode] = [m for m in market["marks"][mode] if m["day"] == day]
            for item in [market, *sectors.values()]:
                item[mode] = item[mode][-length:]
                item[mode+"White"] = item[mode+"White"][-length:]
    source = "v6 聚合归档" + (" · v6-flow 原榜" if flow_key else "")
    source += " · 本机个股 " + version if version else " · 当日无个股归档"
    _check(version)
    return dict(day=day, days=list(map(_iso, dates)), market=market, sectors=list(sectors.values()),
                flow=flow, flowSummary=summary, flowSource=flow_source, source=source,
                versions=versions, version=version, partial=not version)


@lru_cache(maxsize=160)
def _chart(version, dates, code):
    # Exact anchor prevents silently substituting a prior session on a suspension.
    with review.reader() as db:
        rows = db.execute(f"""
            SELECT q.day,q.vol,{QFQ_SELECT},a.factor,a.c,a.ac,m.basis,m.white,m.yellow,
                   m.k,m.d,m.j,m.dif,m.dea,m.hist,m.flags
            FROM prices.quote q JOIN prices.quote a ON a.code=q.code AND a.day=?
            LEFT JOIN prices.metric m ON m.code=q.code AND m.day=q.day
            WHERE q.code=? AND q.day BETWEEN ? AND ?""", (dates[-1], code, dates[0], dates[-1]))
        data = {row[0]: row[1:] for row in rows}
    if dates[-1] not in data:
        return None
    fields = ("bars", "k", "d", "j", "dif", "dea", "hist", "flags")
    chart = {field: [None] * len(dates) for field in fields}
    for i, day in enumerate(dates):
        if day not in data:
            continue
        vol, o, h, l, c, factor, price, ac, basis, white, yellow, *params = data[day]
        if None in (o, h, l, c):
            continue
        if factor and factor > 0:
            scale = 1 / factor if basis == "因子" else None
        else:
            scale = price / ac if basis == "归档" and ac and ac > 0 else None
        lines = [_line(white, scale), _line(yellow, scale)]
        chart["bars"][i] = [round(x, 5) for x in (o, h, l, c)] + [vol, *lines]
        if scale:
            for field, val in zip(fields[1:], params):
                if val is not None:
                    chart[field][i] = round(val * scale, 6) if field in ("dif", "dea", "hist") else round(val, 5)
    return chart


def charts(day, codes, length=120):
    if isinstance(codes, str):
        codes = [codes]
    if not isinstance(codes, (list, tuple)) or not 1 <= len(codes) <= MAX_CODES:
        raise ValueError(f"每次请选择 1 至 {MAX_CODES} 只股票。")
    if any(not isinstance(c, str) or not re.fullmatch(r"[0-9]{6}\.(SH|SZ|BJ)", c.upper()) for c in codes):
        raise ValueError("证券代码无效。")
    _, _, dates, version = _window(day, length)
    if not version:
        return {}
    result = {}
    for code in dict.fromkeys(canonical(c.upper()) for c in codes):
        chart = _chart(version, tuple(dates), code)
        if chart is not None:
            result[code] = chart
    _check(version)
    return result


@lru_cache(maxsize=12)
def _prices(version, day):
    with review.reader() as db:
        return {code: (c, factor, archived) for code, c, factor, archived in db.execute(
            "SELECT code,c,factor,ac FROM prices.quote WHERE day=? AND c>0", (_compact(day),))}


def interval(day, start, end):
    index, history, _, version = _window(day, 1)
    sessions = _sessions(history)
    first = _compact(start)
    if first not in sessions or _compact(end) not in sessions or not start <= end <= day:
        raise ValueError("比较区间须为不晚于复盘日的交易日，起日不能晚于止日。")
    result = dict(day=day, start=start, end=end, basis=BASIS, version=version,
                  stocks={}, sectors={}, coverage={})
    if not version:
        return result
    groups = _members(version, _compact(day))
    before, after = _prices(version, start), _prices(version, end)
    for sid in _sectors(index):
        members = groups.get(sid, {})
        values = []
        for code, (_, listed, _) in members.items():
            change = None
            if code in after and (not listed or listed <= first):
                change = _price_return(*after[code], before.get(code))
            result["stocks"][code] = change
            if change is not None:
                values.append(change)
        result["sectors"][sid] = round(sum(values) / len(values), 6) if values else None
        result["coverage"][sid] = dict(valid=len(values), members=len(members))
    _check(version)
    return result
