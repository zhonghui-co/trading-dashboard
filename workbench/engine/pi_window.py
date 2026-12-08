import calendar
import datetime as dt
from . import store

YEARS = 8
def enabled():
    return (store.ROOT / "state" / "pi-installation").is_file()


def floor(now=None):
    if not enabled():
        return None
    return rolling_floor(now)


def session_date(now, pi):
    cutoff = (16, 30) if pi else (18, 0)
    return now.date() - dt.timedelta(days=(now.hour, now.minute) < cutoff)


def rolling_floor(now=None):
    now = now or store.day_cn()
    day = session_date(now,True)
    year = day.year - YEARS
    return day.replace(year=year, day=min(day.day, calendar.monthrange(year, day.month)[1])).strftime("%Y%m%d")
