"""Causal overlays for the stock chart, in the same adjustment as its daily bars."""
from collections import deque
from math import fsum, isfinite

from workbench.engine.history import QFQ_SELECT
from workbench.engine.moving_averages import PERIODS

BBI = (3, 6, 12, 24)
STORED = ("short", "long", "brick")
FIELDS = (*STORED, "prevBrick", "redRun", "bbi", *("ma" + str(n) for n in PERIODS))


def _quotes(db, code, dates):
    # Old archives may lack these optional metrics. Their absence must never turn
    # into a zero reading or change the ability to view an existing price bar.
    columns = {r[1] for r in db.execute("PRAGMA prices.table_info(metric)")}
    metrics = ", ".join("m." + f if f in columns else "NULL" for f in STORED)
    rows = db.execute(f"""
        SELECT q.day, q.factor, a.factor, {QFQ_SELECT}, m.basis, {metrics}
        FROM prices.quote q JOIN prices.quote a ON a.code=q.code AND a.day=?
        LEFT JOIN prices.metric m ON m.code=q.code AND m.day=q.day
        WHERE q.code=? AND q.day<=? ORDER BY q.day DESC""", (dates[-1], code, dates[-1]))
    # Warm MA60 on effective stock sessions. Read further only if an unbroken
    # sequence of rising bricks crosses this boundary. No later quote is read.
    out, prior, newer = [], 0, None
    for row in rows:
        out.append(row)
        if row[0] < dates[0]:
            prior += 1
            if prior >= max(PERIODS) - 1 and (row[-1] is None or newer is None or row[-1] >= newer):
                break
            newer = row[-1]
    return reversed(out)


def studies(db, code, dates):
    """Return one slot per market session. A suspension leaves its slot empty."""
    result = {field: [None] * len(dates) for field in FIELDS}
    if not dates:
        return result
    slots = {day: i for i, day in enumerate(dates)}
    closes = deque(maxlen=max(PERIODS))
    previous, run = None, 0
    for day, factor, anchor, o, h, low, c, basis, short, long, brick in _quotes(db, code, dates):
        method = "因子" if anchor and anchor > 0 else "归档"
        matching = bool(factor and factor > 0) == (method == "因子")
        if not matching or not all(v is not None and v > 0 and isfinite(v) for v in (o, h, low, c)):
            closes.clear()
            previous, run = None, 0
            continue
        closes.append(c)
        if basis != method:
            short = long = brick = None
        run = run + 1 if previous is not None and brick is not None and brick > previous else 0
        if day in slots:
            i = slots[day]
            for key, value in zip(STORED, (short, long, brick)):
                # Preserve precision for strict brick comparisons and 20/60/70 boundaries.
                result[key][i] = value
            if brick is not None and previous is not None:
                result["prevBrick"][i] = previous
                result["redRun"][i] = run
            prices = list(closes)
            for n in PERIODS:
                if len(prices) >= n:
                    result["ma" + str(n)][i] = round(fsum(prices[-n:]) / n, 6)
            if len(prices) >= max(BBI):
                result["bbi"][i] = round(fsum(fsum(prices[-n:]) / n for n in BBI) / len(BBI), 6)
        previous = brick
    return result
