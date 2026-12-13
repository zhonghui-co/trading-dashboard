"""Full-life individual-share archive, separate from compact dashboard snapshots.

Absolute provider factors and legacy adjusted prices are different data products.
A missing absolute factor can never silently become a factor of one.
"""
import bisect
import contextlib
import hashlib
import json
import sqlite3
from pathlib import Path

from .security_codes import canonical
from .store import ROOT,ashare,day_cn
from .sync import ProviderError
from .rules import indicator_rows

from . import job_progress
import fcntl

HDB=ROOT/"state"/"tushare"/"stocks.sqlite"
PARAM_VERSION="个人日线-1.0"
DDL="""
CREATE TABLE IF NOT EXISTS instrument(code TEXT PRIMARY KEY,name TEXT,listed TEXT,delisted TEXT,status TEXT);
CREATE TABLE IF NOT EXISTS quote(code TEXT,day TEXT,o REAL,h REAL,l REAL,c REAL,vol REAL,amount REAL,prev REAL,
 factor REAL,ao REAL,ah REAL,al REAL,ac REAL,cap REAL,source TEXT,PRIMARY KEY(code,day)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS quote_day ON quote(day);
CREATE TABLE IF NOT EXISTS metric(code TEXT,day TEXT,basis TEXT,ma5 REAL,ma10 REAL,ma20 REAL,ma60 REAL,
 ema12 REAL,ema26 REAL,dif REAL,dea REAL,hist REAL,k REAL,d REAL,j REAL,white REAL,yellow REAL,brick REAL,
 short REAL,long REAL,volume_ratio REAL,flags INTEGER,PRIMARY KEY(code,day)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS metric_day ON metric(day);
CREATE TABLE IF NOT EXISTS checkpoint(code TEXT,lo TEXT,hi TEXT,quotes INTEGER,missing_factors INTEGER,checked TEXT,
 PRIMARY KEY(code,lo,hi)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS state(code TEXT PRIMARY KEY,imported INTEGER DEFAULT 0,dirty INTEGER DEFAULT 1,
 calculated INTEGER DEFAULT 0,version TEXT,first_day TEXT,last_day TEXT,n INTEGER,absolute INTEGER,legacy INTEGER,metrics INTEGER);
CREATE TABLE IF NOT EXISTS shares(code TEXT,day TEXT,total REAL,PRIMARY KEY(code,day)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS issue(code TEXT,lo TEXT,hi TEXT,reason TEXT,retry_after TEXT,PRIMARY KEY(code,lo,hi)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS daily_sync(day TEXT PRIMARY KEY,quotes INTEGER,factors INTEGER,updated TEXT);
CREATE TABLE IF NOT EXISTS schedule(day TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS info(key TEXT PRIMARY KEY,value TEXT);
"""
# q is the trading day, a is the anchor quote. Never mix archival and factor
# series within a window. Use the same projections for SQL readers and exports.
QFQ_COLUMNS=tuple(zip(("o","h","l","c"),("qfq_open","qfq_high","qfq_low","qfq_close")))
PRICE_PARAMS=("ma5","ma10","ma20","ma60","ema12","ema26","dif","dea","hist","white","yellow")
QFQ_SELECT=", ".join(f"""case when a.factor>0 then
    case when q.factor>0 then q.{k}*(1.0*q.factor/a.factor) end
    when a.c>0 and a.ac>0 and q.ac>0 then q.a{k}*(1.0*a.c/a.ac) end as {name}"""
    for k,name in QFQ_COLUMNS)
ADJUSTED_VIEW=f"""CREATE VIEW adjusted_daily AS
    with prices as (select q.code,q.day,q.vol,q.amount,q.cap,q.source,q.factor,
        q.c as raw_close,q.prev as raw_pre_close,a.day as anchor_day,a.factor as anchor_factor,
        case when a.factor>0 then case when q.factor>0 and m.basis='因子' then 1.0/a.factor end
             when a.c>0 and a.ac>0 and q.ac>0 and m.basis='归档' then 1.0*a.c/a.ac end as metric_scale,
        {", ".join("m."+k for k in PRICE_PARAMS)},
        {QFQ_SELECT}
        from quote q join quote a on a.code=q.code and a.day=(
            select last.day from quote last where last.code=q.code order by last.day desc limit 1)
        left join metric m on m.code=q.code and m.day=q.day)
    select code,day,vol,amount,cap,source,factor,raw_close,raw_pre_close,anchor_day,anchor_factor,
        qfq_open,qfq_high,qfq_low,qfq_close,qfq_open as o,qfq_high as h,qfq_low as l,qfq_close as c,
        raw_pre_close*(qfq_close/nullif(raw_close,0)) as pre_close,
        {", ".join(k+"*metric_scale as "+k for k in PRICE_PARAMS)}
    from prices"""

def db(path=None):
    path=Path(path or HDB);path.parent.mkdir(parents=True,exist_ok=True)
    c=sqlite3.connect(path.resolve().as_uri(),uri=True,timeout=40);c.execute("pragma journal_mode=WAL");c.execute("pragma synchronous=NORMAL")
    c.executescript(DDL)
    existing=c.execute("select sql from sqlite_master where type='view' and name='adjusted_daily'").fetchone()
    if not existing or existing[0]!=ADJUSTED_VIEW:
        with c:
            c.execute("begin immediate")
            c.execute("drop view if exists adjusted_daily")
            c.execute(ADJUSTED_VIEW)
    return c

@contextlib.contextmanager
def writer(path=None):
    path=Path(path or HDB);path.parent.mkdir(parents=True,exist_ok=True)
    with path.with_suffix(".lock").open("a") as f:
        try:fcntl.flock(f,fcntl.LOCK_EX|fcntl.LOCK_NB)
        except BlockingIOError:raise RuntimeError("已有个股数据任务运行。") from None
        c=db(path)
        try:yield c
        finally:c.close()

def info(c,k,default=None):
    r=c.execute("select value from info where key=?",(k,)).fetchone()
    return r[0] if r else default

def setinfo(c,k,v):c.execute("insert or replace into info values(?,?)",(k,str(v)))

def master(c,p,session=None):
    rows=[]
    for status in ("L","D","P"):
        group=p.fetch("stock_basic","ts_code,name,list_date,delist_date,list_status",exchange="",list_status=status)
        if status=="L" and len(group)<3000:raise ProviderError("股票名录返回不足，未确认覆盖。")
        if status=="D" and not group:raise ProviderError("退市名录为空，无法确认全生命周期。")
        if any(r.get("list_status")!=status for r in group):
            raise ProviderError("证券名录的上市状态与请求不符。")
        rows+=group
    first={}
    for r in rows:
        if r.get("list_date"):
            code=canonical(r["ts_code"])
            first[code]=min(first.get(code,r["list_date"]),r["list_date"])
    directory={}
    for r in rows:
        code=r["ts_code"]
        if not ashare(code) or canonical(code)!=code:continue
        listed,delisted=first.get(code),r.get("delist_date") or None
        if (code in directory or not r.get("name") or not listed or
                (r["list_status"]=="D" and not delisted) or (delisted and delisted<listed)):
            raise ProviderError("证券生命周期资料不完整或重复："+code)
        directory[code]=(code,r["name"],listed,delisted,r["list_status"])
    known={code for code, in c.execute("select code from instrument where status in ('L','D','P')")}
    missing=known-directory.keys()
    if missing:
        raise ProviderError("证券名录漏返已知证券，保留上次名录："+", ".join(sorted(missing)[:8]))
    records=sorted(directory.values())
    with c:
        c.executemany("insert or replace into instrument values(?,?,?,?,?)",records)
        c.executemany("insert or ignore into state(code) values(?)",[(r[0],) for r in records])
        setinfo(c,"master_digest",hashlib.sha256(json.dumps(records,ensure_ascii=False).encode()).hexdigest())
        setinfo(c,"master_session",session or day_cn().strftime("%Y%m%d"))
        setinfo(c,"master_verified",day_cn().strftime("%Y%m%d"))

def indicators(records):
    """Compute on a continuous price basis. Price-like results remain in that basis."""
    close=[];high=[];low=[];sums=[0.]*4;k=d=50.;e12=e26=dea=None
    def rule_input():
        for day,o,h,l,cl,vol,prev,cap,raw_close in records:
            f=cl/raw_close
            yield (day,o/f,h/f,l/f,raw_close,vol,f,prev,cap,None,None,None,None)
    rule_rows=rule_input()
    for r,vals in zip(records,indicator_rows(rule_rows)):
        day,o,h,l,cl,vol,prev,cap,raw_close=r;flag,j,w,y,short,long,brick,vr=vals
        scale=cl/raw_close
        w=w*scale if w is not None else None
        y=y*scale if y is not None else None
        close.append(cl);high.append(h);low.append(l);ma=[]
        for ix,n in enumerate((5,10,20,60)):
            sums[ix]+=cl-(close[-n-1] if len(close)>n else 0);ma.append(sums[ix]/n if len(close)>=n else None)
        e12=cl if e12 is None else e12+(cl-e12)*2/13
        e26=cl if e26 is None else e26+(cl-e26)*2/27
        dif=e12-e26;dea=dif if dea is None else dea+(dif-dea)*2/10
        hh=max(high[-9:]);ll=min(low[-9:]);rsv=100*(cl-ll)/(hh-ll) if hh>ll else 50
        k=(k*2+rsv)/3;d=(d*2+k)/3
        yield (day,*ma,e12,e26,dif,dea,2*(dif-dea),k,d,j,w,y,brick,short,long,vr,flag)


def calculated_rows(c,code):
    input_rows=list(c.execute("select day,o,h,l,c,vol,prev,cap,factor,ao,ah,al,ac from quote where code=? order by day",(code,)))
    snapshots=list(c.execute("select day,total from shares where code=? order by day",(code,)))
    share_days=[r[0] for r in snapshots]
    stored=[];legacy=absolute=0;group=[];basis=None
    def emit():
        if group:
            stored.extend((code,row[0],basis,*row[1:]) for row in indicators(group))
    for day,o,h,l,cl,vol,prev,cap,f,ao,ah,al,ac in input_rows:
        if f and f>0:
            method="因子";ohlc=[v*f for v in (o,h,l,cl)];absolute+=1
        elif all(v is not None and v>0 for v in (ao,ah,al,ac)):
            method="归档";ohlc=[ao,ah,al,ac];legacy+=1
        else:
            method=None;ohlc=[]
        if method!=basis:
            emit();group=[];basis=method
        if method:
            if cap is None:
                i=bisect.bisect_right(share_days,day)-1
                if i>=0:cap=snapshots[i][1]*cl/10000
            if prev is None and group and ohlc[3]>0:
                prev=group[-1][4]*cl/ohlc[3]
            group.append((day,*ohlc,vol,prev,cap,cl))
    emit()
    return stored,input_rows,absolute,legacy

def calculate_stock(c,code):
    stored,input_rows,absolute,legacy=calculated_rows(c,code)
    with c:
        c.execute("delete from metric where code=?",(code,))
        c.executemany("insert into metric values("+",".join(["?"]*22)+")",stored)
        c.execute("""update state set dirty=0,calculated=1,version=?,first_day=?,last_day=?,n=?,absolute=?,legacy=?,metrics=? where code=?""",(PARAM_VERSION,input_rows[0][0] if input_rows else None,input_rows[-1][0] if input_rows else None,len(input_rows),absolute,legacy,len(stored),code))

        setinfo(c,"calculation_epoch",day_cn().isoformat())

def calculate(c,only=None):
    todo=[r[0] for r in c.execute("select code from state where dirty=1 or version is null or version<>? order by code",(PARAM_VERSION,)) if not only or r[0]==only]
    for i,code in enumerate(todo):
        if i%25==0:job_progress.report("计算个股复权与指标",completed=i,expected=len(todo),unit="只")
        calculate_stock(c,code)
        if i%500==0:print("复权及参数",i+1,"/",len(todo),flush=True)
    if todo:
        with c:setinfo(c,"calculation_epoch",day_cn().isoformat())
