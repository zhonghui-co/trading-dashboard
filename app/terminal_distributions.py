"""Dated industry membership for the distribution strips and the net-flow pane."""
from collections import defaultdict
from functools import lru_cache
from workbench.engine import review
from app.opportunity import _iso


# Retain both levels' 21-session windows during day-by-day review. A cache
# shorter than the window would evict every entry on the next forward scan.
@lru_cache(maxsize=64)
def distributions(version, date, level="L2"):
    # One row per stock and active sector at this level. A changed membership affects
    # today's totals only. Do not backfill earlier dates with today's industry.
    rows = defaultdict(list)
    with review.reader() as db:
        sql = """
            SELECT DISTINCT m.sector,b.code,b.c,b.prev,b.flow,i.listed,
                    t.white,t.yellow,t.basis,b.factor
            FROM bar b JOIN member m ON m.code=b.code AND m.begin<=b.day AND b.day<m.end
            JOIN sector s ON s.id=m.sector AND s.level=?
            LEFT JOIN prices.instrument i ON i.code=b.code
            LEFT JOIN prices.metric t ON t.code=b.code AND t.day=b.day
            WHERE b.day=? AND b.c>0 AND (i.listed IS NULL OR i.listed<=b.day)
            AND (nullif(i.delisted,'') IS NULL OR i.delisted>b.day)
        """
        for sid, code, c, prev, flow, listed, w, y, basis, factor in db.execute(sql, (level, date)):
            scale = None
            if factor and factor > 0 and basis == "因子":
                scale = 1 / factor
            elif basis == "归档" and not (factor and factor > 0):
                q = db.execute("SELECT ac FROM prices.quote WHERE code=? AND day=?", (code,date)).fetchone()
                if q and q[0] and q[0] > 0:
                    scale = c / q[0]
            strength = None
            if scale and w is not None and y is not None:
                strength = round(round(w*scale,6),5) > round(round(y*scale,6),5)
            rows[sid].append((c > prev if prev and prev > 0 and listed != date else None, strength, flow))
    result = {}
    for sid, data in rows.items():
        change, trend, amounts = zip(*data)
        flows = [f for f in amounts if f is not None]
        result[sid] = dict(day=_iso(date), up=sum(x is True for x in change),
                           valid=sum(x is not None for x in change),
                           trend=sum(x is True for x in trend), trendValid=sum(x is not None for x in trend),
                           flow=round(sum(flows), 6) if len(flows)==len(data) else None,
                           inflow=sum(x>0 for x in flows), flowCount=len(flows), quoted=len(data))
    return result


@lru_cache(maxsize=48)
def sector_history(version, dates, sid):
    with review.reader() as db:
        data = {d: (round(net,6) if quoted == count else None, count, quoted)
                for d, net, count, quoted in db.execute("""
            SELECT day,sum(flow),count(flow),count(*) FROM (
                SELECT DISTINCT b.day,b.code,b.flow
                FROM member m JOIN bar b ON b.code=m.code
                  AND b.day>=m.begin AND b.day<m.end
                LEFT JOIN prices.instrument i ON i.code=b.code
                WHERE m.sector=? AND b.day BETWEEN ? AND ? AND b.c>0
                  AND (i.listed IS NULL OR i.listed<=b.day)
                  AND (nullif(i.delisted,'') IS NULL OR i.delisted>b.day)
            ) GROUP BY day""", (sid, dates[0], dates[-1]))}
    return [data.get(d, (None,0,0)) for d in dates]
