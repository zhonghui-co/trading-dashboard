"""Close-to-close price performance for both levels of the review ranking."""
import contextlib
import math
import sqlite3
import time

from . import store
from .sync import ProviderError

MARKET="000300.SH"
FIELDS="ts_code,trade_date,close"

@contextlib.contextmanager
def cache():
    store.STATE.mkdir(parents=True,exist_ok=True)
    with contextlib.closing(sqlite3.connect(store.STATE/"benchmarks.sqlite",timeout=10)) as c:
        c.executescript("""
        create table if not exists price(day text,code text,close real not null,primary key(day,code));
        create table if not exists checked(api text,day text,seen real,primary key(api,day));
        """)
        yield c

def save_prices(api,days,rows):
    prices={}
    for row in rows:
        code,day=row["ts_code"],row["trade_date"]
        if day not in days or (code!=MARKET if api=="index_daily" else not code.endswith(".SI")):
            raise ValueError("指数代码或日期与请求不符")
        close=row.get("close")
        if isinstance(close,(int,float)) and math.isfinite(close) and close>0:
            if (day,code) in prices:
                raise ValueError("官方指数返回冲突收盘价："+day+" "+code)
            prices[day,code]=close
    with cache() as c,c:
        c.executemany("insert or replace into price values(?,?,?)",[(d,s,v) for (d,s),v in prices.items()])
        c.executemany("insert or replace into checked values(?,?,?)",[(api,d,time.time()) for d in days])


def benchmark_gaps(days,sectors):
    required={MARKET,*sectors}
    missing={d:set(required) for d in days}
    path=store.STATE/"benchmarks.sqlite"
    if path.is_file():
        with contextlib.closing(sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True)) as db:
            if db.execute("select 1 from sqlite_master where type='table' and name='price'").fetchone():
                for d,code,close in db.execute("select day,code,close from price where day in ("+",".join("?" for _ in days)+")",days):
                    if isinstance(close,(int,float)) and math.isfinite(close) and close>0:
                        missing[d].discard(code)
    return {d:sorted(codes) for d,codes in missing.items() if codes}


def complete_benchmarks(days,sectors,provider):
    """Synchronously fill the official report benchmarks, even after a partial API reply."""
    missing=benchmark_gaps(days,sectors)
    errors=[]
    market_days=[d for d,codes in missing.items() if MARKET in codes]
    for day in market_days:
        try:
            rows=provider.fetch("index_daily",FIELDS,ts_code=MARKET,start_date=day,end_date=day)
            save_prices("index_daily",{day},rows)
        except (ProviderError,ValueError) as exc:
            errors.append(str(exc))
            break
    for day in reversed(missing):
        codes=missing[day]
        if not set(codes).intersection(sectors):continue
        try:
            rows=provider.fetch("sw_daily",FIELDS,trade_date=day)
            save_prices("sw_daily",{day},rows)
        except (ProviderError,ValueError) as exc:
            errors.append(str(exc))
            break
    return benchmark_gaps(days,sectors),errors
