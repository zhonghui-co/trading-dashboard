"""Point-in-time signal lists for the overview, built from one pinned publication."""
from decimal import Decimal
from functools import lru_cache
from math import isfinite

from app import market_access, terminal_data as td, terminal_history
from app.opportunity import _compact, _iso
from workbench.engine import review


_LOOKBACK = 5
_FIELDS = ("code", "name", "close", "changePct", "cap", "j", "prevVolumeRatio", "volumeRatio")


def _positive(value):
    return value is not None and isfinite(value) and value > 0


def _change(before, after):
    """Compare unrounded prices on the chart's basis. Never mix the two bases."""
    if not before or not after:
        return None
    c0, f0, a0 = before
    c1, f1, a1 = after
    if not (_positive(c0) and _positive(c1)):
        return None
    if _positive(f1):
        if not _positive(f0):
            return None
        start = Decimal(str(c0)) * Decimal(str(f0))
        end = Decimal(str(c1)) * Decimal(str(f1))
    elif _positive(a0) and _positive(a1):
        start, end = Decimal(str(a0)), Decimal(str(a1))
    else:
        return None
    return float((end - start) * 100 / start)


def _verified_count(db, day):
    # Use the pinned archive's own evidence, never today's update status.
    row = market_access.verified_session(day)
    if not row:
        return None
    coverage = terminal_history.coverage(db, _compact(day))
    count = row.get("quotes")
    if (not coverage or coverage["status"] != "verified" or coverage["missing"] != 0
            or type(count) is not int or count < 1 or coverage["quoted"] != count
            or coverage["expected"] != row.get("listed") or coverage["suspended"] != row.get("suspended")
            or coverage["suspended"] is None or coverage["expected"] != count + coverage["suspended"]
            or row.get("factors") != count or row.get("flows") != count
            or not row.get("benchmarks") or row["benchmarks"] != row.get("benchmarkTarget")):
        return None
    return count


def _pool(version, day, level, expected):
    # Rely on the terminal's dated name checks, B1 eligibility and published flags.
    groups, totals = td._constituents(version, _compact(day), True, level)
    seen, pool = set(), {}
    for sid, group in groups.items():
        for stock in group["stocks"]:
            code = stock["code"]
            if code in seen:
                return None
            seen.add(code)
            if stock["canObserve"] and not stock["riskName"]:
                pool[code] = (stock, sid)
    if len(seen) != expected or totals["quotes"] != expected:
        return None
    return pool


def _hits(stock):
    return [k for k in td.DISTRIBUTION_SIGNALS if k in stock["signals"]]


@lru_cache(maxsize=16)
def _past_hits(version, day, level, expected):
    # Keep only signal-bearing rows across the six-session window. The normal
    # constituent cache is deliberately smaller and may evict the review day.
    pool = _pool(version, day, level, expected)
    if pool is None:
        return None
    return {code: hits for code, (stock, _) in pool.items() if (hits := _hits(stock))}


def _select(day, current, labels, history, prices):
    dates = sorted(history, reverse=True)
    stats = dict(signalDays=dates[::-1], eligible=len(current), today=0, prior=0,
                 watch=0, both=0, missing=0)
    rows = []
    for code, (stock, sid) in sorted(current.items()):
        hits = _hits(stock)
        reasons = {day: hits} if hits else {}
        returns = {}
        for date in dates:
            if code not in history[date]:
                continue
            reasons[date] = history[date][code]
            returns[date] = _change(prices[date].get(code), prices[day].get(code))
        today = bool(hits)
        watch = any(change is not None and change > 0 for change in returns.values())
        stats["today"] += today
        stats["prior"] += bool(returns)
        stats["watch"] += watch
        stats["both"] += today and watch
        stats["missing"] += None in returns.values()
        if today or watch:
            rows.append(dict({k: stock[k] for k in _FIELDS}, sid=sid, sector=labels[sid],
                             reasons=reasons, returns=returns, today=today, watch=watch))
    stats["total"] = len(rows)
    return rows, stats


def scan(day, feed, level):
    if feed != "native":
        raise ValueError("总览候选仅支持本机已核验行情。")
    td._check_level(feed, level)
    _, _, dates, version = td._through(day, feed)
    previous = [_iso(d) for d in dates[-_LOOKBACK - 1:-1]]
    with review.reader() as db:
        expected = {d: _verified_count(db, d) for d in [day, *previous]}
    if not expected[day]:
        raise ValueError("复盘日行情核验不完整，暂不展示候选。")
    current = _pool(version, day, level, expected[day])
    labels = dict(terminal_history.sector_names(version, level))
    labels[terminal_history.UNCLASSIFIED] = "行业待核"
    if current is None or any(sid not in labels for _, sid in current.values()):
        raise ValueError("复盘日行业归属和可核报价不一致，暂不展示候选。")
    history = {}
    for date in previous:
        if expected[date]:
            hits = _past_hits(version, date, level, expected[date])
            if hits is not None:
                history[date] = hits
    prices = {d: td._prices(version, d) for d in [day, *history]}
    rows, stats = _select(day, current, labels, history, prices)
    warnings = []
    if len(history) < _LOOKBACK:
        warnings.append(f"前 {_LOOKBACK} 个交易日仅 {len(history)} 日核验齐全，待确认与合并仅含已核验记录。")
    if stats["missing"]:
        warnings.append(f"有 {stats['missing']} 只个股缺少可比价格，缺失的信号不判上涨。")
    td._check(version)
    return dict(day=day, version=version, feed=feed, level=level, stats=stats, rows=rows,
                historyComplete=not warnings, notice="".join(warnings))
