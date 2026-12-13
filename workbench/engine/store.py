"""Resolve one immutable local release for the entire lifetime of an HTTP request."""
import datetime as dt
import json
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path

_PINNED = ContextVar("market_release", default=None)
# Never fall through to an adjacent checkout or a candidate database.
_EMPTY = Path(__file__).resolve().parents[2] / ".local" / "no-release"


def release_root():
    from market_pipeline import current_root
    return current_root() or _EMPTY


def __getattr__(name):
    # Preserve store.ROOT/STATE/DB for the original engine without caching any
    # paths in module globals when the pointer switches.
    suffix = {"ROOT": (), "STATE": ("state", "tushare"), "DB": ("state", "tushare", "market.sqlite")}
    if name not in suffix:
        raise AttributeError(name)
    return (_PINNED.get() or release_root()).joinpath(*suffix[name])


@contextmanager
def pin_release(root=None):
    token = _PINNED.set(root or _PINNED.get() or release_root())
    try:
        yield
    finally:
        _PINNED.reset(token)


def meta(c,key,default=None):
    r=c.execute("SELECT value FROM meta WHERE key=?",(key,)).fetchone()
    return json.loads(r[0]) if r else default

def day_cn():
    return dt.datetime.now(dt.timezone(dt.timedelta(hours=8)))
