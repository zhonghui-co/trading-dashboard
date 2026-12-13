"""Read the trending-trade desktop release directly. No v6 candles are merged here."""
from functools import lru_cache

from app.opportunity import _calendar, _iso
from workbench.engine import review

MODES = ("volume", "chips")
UNCLASSIFIED = "UNCLASSIFIED"


@lru_cache(maxsize=2)
def sessions(version):
    return tuple(d.replace("-", "") for d in _calendar(version))


@lru_cache(maxsize=4)
def sector_names(version, level="L2"):
    with review.reader() as db:
        return dict(db.execute("SELECT id,name FROM sector WHERE level=? ORDER BY id", (level,)))


def coverage(db, date):
    row = db.execute("""SELECT expected,quoted,suspended,missing,status FROM quote_coverage
                        WHERE day=?""", (date,)).fetchone()
    if not row:
        return None
    return dict(zip(("expected", "quoted", "suspended", "missing", "status"), row))


def _smooth(value, ema, white):
    """Two successive EMA10 passes, matching engine/chart_history.py in trending-trade."""
    if value is None:
        return ema, white
    ema = value if ema is None else ema + (value - ema) * 2 / 11
    return ema, ema if white is None else white + (ema - white) * 2 / 11


@lru_cache(maxsize=4)
def _seeds(version, level):
    # Only retain state immediately BEFORE a year. A later reading can never
    # contribute to an earlier white line, even when replaying a short window.
    result = {}
    with review.reader() as db:
        for sid in ("ALL", *sector_names(version, level)):
            ea = wa = eb = wb = None
            year = None
            for d, a, b in db.execute("""SELECT day,a,b FROM series WHERE id=? AND day<=?
                                         ORDER BY day""", (sid, version[:8])):
                if d[:4] != year:
                    year = d[:4]
                    result[sid, year] = ea, wa, eb, wb
                ea, wa = _smooth(a, ea, wa)
                eb, wb = _smooth(b, eb, wb)
    return result


@lru_cache(maxsize=8)
def _year(version, year, level):
    start, end = year + "0101", min(version[:8], year + "1231")
    seeds = _seeds(version, level)
    result = {}
    with review.reader() as db:
        for sid in ("ALL", *sector_names(version, level)):
            if (sid, year) not in seeds:
                continue
            ea, wa, eb, wb = seeds[sid, year]
            rows = db.execute("""SELECT s.day,s.a,s.b,c.ao,c.ah,c.al,c.bo,c.bh,c.bl
                FROM series s LEFT JOIN candles c USING(id,day)
                WHERE s.id=? AND s.day BETWEEN ? AND ? ORDER BY s.day""", (sid, start, end))
            dest = result[sid] = {}
            for d, a, b, ao, ah, al, bo, bh, bl in rows:
                ea, wa = _smooth(a, ea, wa)
                eb, wb = _smooth(b, eb, wb)
                vol = [ao, ah, al, a] if None not in (ao, ah, al, a) else None
                chips = [bo, bh, bl, b] if None not in (bo, bh, bl, b) else None
                dest[d] = vol, chips, wa if vol else None, wb if chips else None
    return result


@lru_cache(maxsize=2)
def _regimes(version):
    """Prefix-only one/two-session thresholds from the published chart engine."""
    out = {mode: {} for mode in MODES}
    with review.reader() as db:
        rows = db.execute("SELECT day,a,b FROM series WHERE id='ALL' AND day<=? ORDER BY day",
                          (version[:8],)).fetchall()
    for mode, col, high, low in (("volume", 1, 6.5, -4.5), ("chips", 2, 5.4, -2.6)):
        previous = last_return = state = since = None
        for row in rows:
            d, value = row[0], row[col]
            ret = (value / previous - 1) * 100 if value is not None and previous else None
            if ret is not None:
                two = ret + (last_return or 0)
                direction = "多" if max(ret, two) > high else "空" if min(ret, two) < low else state
                if direction != state:
                    state, since = direction, _iso(d)
            out[mode][d] = (state, since) if value is not None else (None, None)
            previous, last_return = value, ret
    return out


def activity(version, dates, market, sectors, level="L2"):
    years = {year: _year(version, year, level) for year in {d[:4] for d in dates}}
    empty = (None,) * 4
    for sid, obj in [("ALL", market), *sectors.items()]:
        rows = [years[d[:4]].get(sid, {}).get(d, empty) for d in dates]
        for i, mode in enumerate(MODES):
            obj[mode] = [r[i] for r in rows]
            obj[mode + "White"] = [r[i+2] for r in rows]
    for mode, states in _regimes(version).items():
        market["regimes"][mode] = [states[d][0] for d in dates]
        market["regime"][mode], market["since"][mode] = states[dates[-1]]
        market["marks"][mode] = [dict(day=_iso(d), type=states[d][0]) for d in dates
                                 if states[d][1] == _iso(d)]
    return dict(volume=version, chips=version)
