"""Point-in-time data for the standalone dual-list review, without any account access."""

from decimal import Decimal
from math import isfinite
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import market_pipeline
from app import market_access, terminal_data as td
from workbench.engine import store


DAY = "2026-12-11"
BASE = "2026-12-04"
RELEASE = "20261211-3edaf725"
PATTERNS = ("B1", "B2", "单针", "首砖")
MODES = ("volume", "chips")
SERIES = ("volume", "volumeWhite", "chips", "chipsWhite")
STOCK_FIELDS = ("code", "name", "close", "changePct", "cap", "j", "prevVolumeRatio", "volumeRatio")


def _observable(stock):
    return stock and stock["canObserve"] and not stock["riskName"]


def _read(day, level, days):
    evidence = market_access.verified_session(day)
    if not evidence:
        raise ValueError(f"{day} 无已发布核验凭证")
    snap = td.snapshot(day, length=len(days), feed="native", level=level)
    coverage = snap["quoteCoverage"]
    if (snap["day"] != day or snap["level"] != level or snap["days"] != days
            or snap["partial"] or snap["version"] != RELEASE
            or any(snap["versions"][k] != RELEASE for k in (*MODES, "stocks"))
            or coverage["status"] != "verified" or coverage["missing"]
            or coverage["quoted"] != evidence["quotes"] or coverage["expected"] != evidence["listed"]
            or coverage["suspended"] != evidence["suspended"]
            or coverage["quoted"] + coverage["suspended"] != coverage["expected"]
            or evidence["factors"] != coverage["quoted"] or evidence["flows"] != coverage["quoted"]
            or not evidence["benchmarks"] or evidence["benchmarks"] != evidence["benchmarkTarget"]):
        raise ValueError(f"{day} {level} 发布版、日期或覆盖不一致")
    if any(len(snap["market"][k]) != len(days) for k in SERIES):
        raise ValueError(f"{day} 全 A 序列错位")
    for mode in MODES:
        if (len(snap["market"]["regimes"][mode]) != len(days)
                or any(mark["day"] not in days for mark in snap["market"]["marks"][mode])):
            raise ValueError(f"{day} 全 A 多空日期异常")
    seen, pool, sectors = set(), {}, []
    for group in snap["sectors"]:
        count = 0
        for x in group["stocks"]:
            key = x["code"]
            if key in seen:
                raise ValueError(f"{day} {level} 行业重复归属 {key}")
            seen.add(key)
            if _observable(x):
                pool[key] = dict(x, sid=group["id"], sector=group["name"])
                count += 1
        if any(len(group[k]) != len(days) for k in SERIES):
            raise ValueError(f"{day} {group['id']} 行业序列错位")
        sectors.append(dict({k: group[k] for k in ("id", "name", *SERIES)}, level=level,
                            eligible=count, members=group["members"]))
    if len(seen) != coverage["quoted"]:
        raise ValueError(f"{day} {level} 可核报价数与行业成分不一致")
    return snap, pool, sectors


def _change(before, after):
    """Match chart adjustment and compare raw products before formatting.

    Both factors are required when today's chart uses factors. With an
    archived adjusted-price chart, compare both archived values instead.
    """
    if not before or not after:
        return None
    close0, factor0, archive0 = before
    close1, factor1, archive1 = after

    def valid(v):
        return v is not None and isfinite(v) and v > 0

    if not (valid(close0) and valid(close1)):
        return None
    if valid(factor1):
        if not valid(factor0):
            return None
        p0 = Decimal(str(close0)) * Decimal(str(factor0))
        p1 = Decimal(str(close1)) * Decimal(str(factor1))
    elif valid(archive0) and valid(archive1):
        p0, p1 = Decimal(str(archive0)), Decimal(str(archive1))
    else:
        return None
    return float(100 * (p1 - p0) / p0)


def _rates(current, dates):
    """Keep the terminal endpoint coverage but not its six-digit rounding."""
    after = td._prices(RELEASE, DAY)
    rates = {}
    for day in dates:
        interval = td.interval(DAY, day, DAY, feed="native", level="L1")
        if (interval["version"], interval["day"], interval["start"], interval["end"]) != (
                RELEASE, DAY, day, DAY):
            raise ValueError("收益区间与快照不一致")
        before = td._prices(RELEASE, day)
        values = {}
        for code in current:
            reported = interval["stocks"].get(code)
            if reported is None:
                continue
            change = _change(before.get(code), after.get(code))
            if change is not None:
                if abs(change - reported) > 0.000001:
                    raise ValueError(f"{day} {code} 复权价格与行情页不符")
                values[code] = change
        rates[day] = values
    return rates


def _select(current, subgroups, signals_by_day, rates):
    """A stock can qualify on multiple dates, but has only one row in each list."""
    if current.keys() != subgroups.keys():
        raise ValueError("当日两级申万可观察范围不一致")
    dates = sorted(d for d in signals_by_day if BASE <= d < DAY)
    daily = {d: dict(prior=0, up=0, flat=0, down=0, missing=0) for d in dates}
    stats = dict(baseDay=BASE, signalDays=dates, eligible=0, today=0, prior=0,
                 watch=0, both=0, comparable=0, daily=daily, missing=0)
    rows = []
    for code, x in sorted(current.items()):
        if not _observable(x):
            continue
        stats["eligible"] += 1
        reasons, returns = {}, {}
        for d in [DAY, *reversed(dates)]:
            source = current if d == DAY else signals_by_day[d]
            stock = source.get(code)
            if not _observable(stock):
                continue
            hits = [s for s in PATTERNS if s in stock["signals"]]
            if not hits:
                continue
            reasons[d] = hits
            if d != DAY:
                change = rates[d].get(code)
                returns[d] = change
                daily[d]["prior"] += 1
                label = "missing" if change is None else "up" if change > 0 else "down" if change < 0 else "flat"
                daily[d][label] += 1
        today = DAY in reasons
        watch = any(v is not None and v > 0 for v in returns.values())
        stats["today"] += today
        stats["prior"] += bool(returns)
        stats["watch"] += watch
        stats["both"] += today and watch
        stats["missing"] += any(v is None for v in returns.values())
        stats["comparable"] += any(v is not None for v in returns.values())
        if today or watch:
            sub = subgroups[code]
            rows.append(dict({k: x[k] for k in STOCK_FIELDS},
                             sid=x["sid"], sector=x["sector"], subid=sub["sid"], sub=sub["sector"],
                             reasons=reasons, today=today, watch=watch, ret=rates[BASE].get(code),
                             returns=returns))
    stats["total"] = len(rows)
    return rows, stats


def _attach_charts(rows, days, current):
    for i in range(0, len(rows), td.MAX_CODES):
        batch = rows[i:i + td.MAX_CODES]
        charts = td.charts(DAY, [r["code"] for r in batch], feed="native", since=days[0])
        for row in batch:
            code = row["code"]
            chart = charts.get(code)
            if (not chart or not chart["bars"][-1]
                    or any(len(v) != len(days) for v in chart.values() if isinstance(v, list))):
                raise ValueError(f"{code} 个股行情与图窗错位")
            # Match terminal.applySignals without mutating chart objects in the archive cache.
            stock = current[code]
            flags = list(chart["flags"])
            if flags[-1] is not None:
                flags[-1] = sum(td.SIGNALS.get(k, 0) for k in set(stock["signals"]))
            row["chart"] = dict(chart, flags=flags, signalReady=stock["signalReady"])


def build():
    """Use the published calendar and the terminal's own adjusted interval endpoint."""
    archive = market_pipeline.release_root(RELEASE)
    if not archive:
        raise FileNotFoundError(f"缺少固定样本 {RELEASE}")
    with store.pin_release(archive):
        days = [d for d in td.calendar("native")["days"] if "2025-12-11" <= d <= DAY]
        if (days != sorted(set(days)) or days[-6:] !=
                [BASE, "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", DAY]):
            raise ValueError("归档交易日与五日比较区间不一致")
        snap, current, sectors = _read(DAY, "L1", days)
        _, subgroups, children = _read(DAY, "L2", days)
        previous = {}
        for i in range(len(days) - 6, len(days) - 1):
            previous[days[i]] = _read(days[i], "L1", days[i - 5:i + 1])[1]
        rows, stats = _select(current, subgroups, previous, _rates(current, previous))
        _attach_charts(rows, days, current)
        return dict(day=DAY, version=RELEASE, days=days, market=snap["market"],
                    sectors=sectors + children, rows=rows, quality=snap["quoteCoverage"], stats=stats)
