"""Daily cross-sectional ranks of sector five-session active-capital excess returns."""
import math
from functools import lru_cache

from app.opportunity import _compact, _iso, current
from workbench.engine import pi_window, review

COLUMNS = {"volume": "a", "chips": "b"}
LOOKBACK = 5
DISPLAY = 10


def _growth(series, window):
    samples = [series.get(day) for day in window]
    if any(value is None or not math.isfinite(value) or value <= 0 for value in samples):
        return None
    return 100 * (samples[-1] / samples[0] - 1)


def _empty(day, mode):
    return dict(day=day, mode=mode, days=[], counts=[], rows=[], message="所选日期没有已发布的交易日行情。")


@lru_cache(maxsize=12)
def _panel(version, day, mode):
    column = COLUMNS[mode]
    with review.reader() as db:
        db.execute("BEGIN")
        # Include five warm-up sessions before the first visible column.
        calendar = list(reversed(db.execute(f"""
            SELECT day, {column} FROM series
            WHERE id='ALL' AND day BETWEEN ? AND ? ORDER BY day DESC LIMIT ?
            """, (pi_window.floor() or "", day, DISPLAY + LOOKBACK)).fetchall()))
        if not calendar or calendar[-1][0] != day:
            return _empty(_iso(day), mode)
        days = [entry[0] for entry in calendar]
        market = dict(calendar)
        names = dict(db.execute("SELECT id,name FROM sector WHERE level='L2' ORDER BY id"))
        sectors = {sid: {} for sid in names}
        rows = db.execute(f"""SELECT s.id, v.day, v.{column} FROM sector s JOIN series v ON v.id=s.id
                             WHERE s.level='L2' AND v.day BETWEEN ? AND ?""", (days[0], day))
        for sid, observation, close in rows:
            sectors[sid][observation] = close

    visible = days[-DISPLAY:]
    trajectories = {sid: dict(id=sid, name=name, ranks=[], excess=[]) for sid, name in names.items()}
    counts = []
    for idx in range(len(days) - len(visible), len(days)):
        excess, ranks = {}, {}
        if idx >= LOOKBACK:
            window = days[idx-LOOKBACK:idx+1]
            market_growth = _growth(market, window)
            if market_growth is not None:
                for sid, history in sectors.items():
                    growth = _growth(history, window)
                    if growth is not None:
                        excess[sid] = round(growth - market_growth, 6)
                ordered = sorted(excess, key=excess.get, reverse=True)
                previous, rank = None, 0
                for position, sid in enumerate(ordered, 1):
                    if excess[sid] != previous:
                        rank, previous = position, excess[sid]
                    ranks[sid] = rank
        counts.append(len(ranks))
        for sid, row in trajectories.items():
            row["excess"].append(excess.get(sid))
            row["ranks"].append(ranks.get(sid))

    for row in trajectories.values():
        ranks = row["ranks"]
        row["rank"] = ranks[-1]
        prior = ranks[-1-LOOKBACK] if len(ranks) > LOOKBACK else None
        row["gain5"] = prior - ranks[-1] if prior is not None and ranks[-1] is not None else None
    ordered_rows = sorted(trajectories.values(), key=lambda row: (row["rank"] or math.inf, row["id"]))
    return dict(day=_iso(day), mode=mode, days=[_iso(d) for d in visible], counts=counts, rows=ordered_rows,
                message="" if counts[-1] else "截至所选日期缺少计算五日超额所需的连续收盘。")


def panel(day, mode="volume"):
    if mode not in COLUMNS:
        raise ValueError("行业轮动口径须为 volume 或 chips。")
    compact = _compact(day)
    version = current()
    if not version or compact > version[:8]:
        return _empty(day, mode)
    return _panel(version, compact, mode)
