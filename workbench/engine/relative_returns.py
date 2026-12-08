"""Offline benchmark and industry returns for an as-of interval."""
import contextlib
import sqlite3
import math
from functools import lru_cache
from . import review, store

MARKET="000300.SH"

def index_closes(start,end):
    path=store.STATE/"benchmarks.sqlite"
    by_day={start:{},end:{}}
    if path.is_file():
        with contextlib.closing(sqlite3.connect(path.resolve().as_uri()+"?mode=ro", uri=True)) as db:
            if db.execute("select 1 from sqlite_master where name='price' and type='table'").fetchone():
                for day in by_day:
                    by_day[day]={code:value for code,value in db.execute("select code,close from price where day=?",(day,))
                                 if isinstance(value,(int,float)) and math.isfinite(value) and value>0}
    return by_day

@lru_cache(maxsize=24)
def local_returns(version,start,end):
    # version keys the cache to the immutable published calendar and its underlying bars.
    with review.reader() as c:
        count,lo,hi=c.execute("select count(*),min(day),max(day) from series where id='ALL' and day between ? and ?",(start,end)).fetchone()
        if count<2 or lo!=start or hi!=end:raise ValueError("本地缺少区间端点日线")
        stocks={code:100*(last/first-1) for code,first,last in c.execute("""
            select a.code,a.c*a.factor,b.c*b.factor from prices.quote a join prices.quote b on b.code=a.code and b.day=?
            where a.day=? and a.c>0 and b.c>0 and a.factor>0 and b.factor>0""",(end,start))}
        rows=c.execute("""
            select sector,day,avg(ratio) from (
                select distinct m.sector,b.day,b.code,b.c/b.prev as ratio
                from bar b indexed by bar_day cross join member m
                where b.day>? and b.day<=? and b.c>0 and b.prev>0
                and not exists(select 1 from prices.instrument i where i.code=b.code and i.listed=b.day
                    and not exists(select 1 from prices.quote q where q.code=b.code and q.day<b.day))
                and m.code=b.code and m.begin<=b.day and m.end>b.day)
            group by sector,day order by sector,day""",(start,end))
        chain={}
        for sector,day,ratio in rows:
            size,value=chain.get(sector,(0,1.))
            chain[sector]=(size+1,value*ratio)
        equal={s:100*(v-1) for s,(n,v) in chain.items() if n==count-1}
        return stocks,equal

def rankings(version,start,end):
    stocks,equal=local_returns(version,start,end)
    prices=index_closes(start,end)
    first,last=prices[start],prices[end]
    official={k:100*(last[k]/v-1) for k,v in first.items() if k in last}
    market=official.pop(MARKET,None)
    sectors={k:[v,"等权"] for k,v in equal.items()}
    sectors.update({k:[v,"申万"] for k,v in official.items()})
    return dict(start=start,day=end,market=market,sectors=sectors,stocks=stocks,pending=False,errors=[])
