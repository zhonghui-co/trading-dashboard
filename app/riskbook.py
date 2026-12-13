"""Portfolio review at the selected close, in raw yuan and shares."""
import sqlite3
from collections import defaultdict
from contextlib import closing
from pathlib import Path

from workbench.engine import store
from workbench.service import current


def quote_context(db, code, start, end, required_days=()):
    """Read only the case's price interval. Missing factors mean the basis is unknown."""
    if db is None:
        return None, False
    args = (code, start.replace("-", ""), end.replace("-", ""))
    row = db.execute("""SELECT day, c FROM quote WHERE code=? AND day BETWEEN ? AND ?
                     AND c>0 ORDER BY day DESC LIMIT 1""", args).fetchone()
    counts = db.execute("""SELECT count(*), count(nullif(factor,0)), min(factor), max(factor)
                        FROM quote WHERE code=? AND day BETWEEN ? AND ?""", args).fetchone()
    consistent = counts[0] > 0 and counts[0] == counts[1] and counts[2] == counts[3] and counts[2] > 0
    if consistent and required_days:
        # A later quote cannot prove the price basis of an absent execution day.
        # Read a bounded interval so long-lived positions need no unbounded IN() list.
        required = {day.replace("-", "") for day in required_days}
        for (day,) in db.execute("SELECT day FROM quote WHERE code=? AND day BETWEEN ? AND ? AND c>0", args):
            required.discard(day)
            if not required:
                break
        consistent = not required
    return row, consistent


def groups():
    return defaultdict(lambda: {"count": 0, "netPnl": 0.0, "positive": 0})


def group_result(group):
    return [{"label": label, **values, "netPnl": round(values["netPnl"], 2)}
            for label, values in sorted(group.items())]


def build(snapshot, price_db=None, through=None):
    release = current()
    if through is None and release:
        through = f"{release[:4]}-{release[4:6]}-{release[6:8]}"
    prices = Path(price_db or store.STATE / "stocks.sqlite")
    try:
        conn = sqlite3.connect(prices.resolve().as_uri()+"?mode=ro", uri=True) if prices.is_file() else None
    except sqlite3.Error:
        conn = None
    if conn is None:
        return _review(snapshot, None, through)
    with closing(conn) as db:
        return _review(snapshot, db, through)


def _review(snapshot, db, through):
    day = snapshot["day"]
    by_discipline, by_setup = groups(), groups()
    holdings = []
    pending_basis = 0
    realized = 0.0
    for case in snapshot["cases"]:
        fills = [event for event in case["events"] if event["type"] in {"buy", "sell"}]
        if not fills:
            continue
        plan = case["plan"]
        position = case["position"]
        qty = position["qty"]
        end = day if qty else fills[-1]["day"]
        plan_day = next(e["day"] for e in case["events"] if e["type"] == "plan")
        try:
            quote, basis = quote_context(
                db, case["code"], plan_day, min(end, through), [event["day"] for event in fills]
            ) if through else (None, False)
            if not through or end > through:
                basis = False
        except sqlite3.Error:
            quote, basis = None, False
        pending_basis += int(not basis)
        case["basisCheck"] = "可比" if basis else "公司行为或行情口径待核对"
        if basis:
            realized += position["realizedPnl"]
        if not qty:
            # A cancelled observation has no executions. A closed trade can be
            # attributed to its setup immediately and to discipline after review.
            if basis:
                net = position["realizedPnl"]
                dimensions = [(by_setup, plan.get("setup") or "自主观察")]
                if case.get("review"):
                    dimensions.append((by_discipline, case["review"]["discipline"]))
                for group, key in dimensions:
                    item = group[key]
                    item["count"] += 1
                    item["netPnl"] += net
                    item["positive"] += int(net > 0)
            continue
        price_day = f"{quote[0][:4]}-{quote[0][4:6]}-{quote[0][6:8]}" if quote else None
        close = quote[1] if quote else None
        comparable = basis and price_day == day
        value = round(close*qty, 2) if comparable else None
        cost = position["remainingCost"]
        stop = plan["stop"]
        if not quote:
            check = "缺少行情"
        elif price_day != day:
            check = "当日缺收盘，最近行情 " + price_day
        elif not basis:
            check = "除权、因子或成交日行情待核算"
        elif close <= stop:
            check = "收盘触及或低于计划止损价"
        else:
            check = "核对放飞与离场条件"
        holdings.append(dict(id=case["id"], code=case["code"], name=case["name"],
            qty=qty, sellableQty=position["sellableQty"], stop=stop, close=close,
            priceDay=price_day, marketValue=value, openRisk=round(max(0,cost-qty*stop),2) if comparable else None,
            unrealizedPnl=round(value-cost,2) if comparable else None, check=check))
    marked = [item for item in holdings if item["marketValue"] is not None]
    def subtotal(field):
        return round(sum(item[field] for item in marked), 2) if marked or not holdings else None
    return dict(holdings=holdings, marketValue=subtotal("marketValue"),
                openRisk=subtotal("openRisk"), unrealizedPnl=subtotal("unrealizedPnl"),
                marked=len(marked), totalHoldings=len(holdings), pendingBasis=pending_basis,
                verifiedRealizedPnl=round(realized, 2),
                bySetup=group_result(by_setup), byDiscipline=group_result(by_discipline))
