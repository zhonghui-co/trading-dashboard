"""Trading-day evidence from the two project-owned databases, without later bars in candidate selection."""
import contextlib
import json
import sqlite3
from . import store
from .store import meta
from . import stock_names

@contextlib.contextmanager
def reader():
    state=store.STATE
    c=sqlite3.connect((state/"market.sqlite").resolve().as_uri()+"?mode=ro",uri=True,timeout=20)
    try:
        c.execute("attach database ? as prices",((state/"stocks.sqlite").resolve().as_uri()+"?mode=ro",))
        yield c
    finally:c.close()

def eligible_stocks(c,day):
    """Dated selection universe shared by reports, archived reviews and search."""
    verified=c.execute("select value from prices.info where key='master_verified'").fetchone()
    names=meta(c,"security_names",{})
    result={}
    for code,name,listed,delisted in c.execute("""select s.code,coalesce(i.name,s.name),i.listed,i.delisted
            from stock s left join prices.instrument i using(code)
            where (i.listed is null or i.listed<=?) and (nullif(i.delisted,'') is null or i.delisted>?)""",(day,day)):
        name=stock_names.effective_name(code,name if verified and day==verified[0] else code,day,names)
        if not stock_names.risk_name(name):
            result[code]=dict(code=code,name=name,listed=listed,delisted=None)
    return result

def transitions(c,col):
    previous=prev_ret=bull=bear_start=None
    up,down=(6.5,-4.5) if col==0 else (5.4,-2.6)
    result={}
    for day,a,b in c.execute("select day,a,b from series where id='ALL' order by day"):
        v=(a,b)[col]
        ret=(v/previous-1)*100 if v and previous else None
        if ret is not None:
            combined=ret+(prev_ret or 0)
            if max(ret,combined)>up and bull is not True:
                result[day]=bear_start if bull is False else None
                bull=True
            elif min(ret,combined)<down and bull is not False:
                bull=False;bear_start=day
        prev_ret,previous=ret,v
    return result

def turn(c,day,col,asof,anchors=None):
    if anchors is None:anchors=transitions(c,col)
    if day not in anchors or not anchors[day]:return {"day":day,"rows":[],"message":"缺少已确认的上一段空头，无法回放。"}
    start=anchors[day]
    window=[d for d, in c.execute("select day from series where id='ALL' and day<? order by day desc limit 5",(day,))]
    if len(window)<5:return {"day":day,"rows":[],"message":"缺少前五日记录。"}
    sessions=c.execute("select count(*) from series where id='ALL' and day>=? and day<?",(start,day)).fetchone()[0]
    # Require coverage on every bear-market session. A suspension or missing line keeps the stock out.
    rows=c.execute("""with survivors as (
          select code from prices.metric where day>=? and day<? group by code
          having count(case when white>yellow then 1 end)=?)
        select v.code,s.name,m.sector,k.name,
          (select max(x.day) from prices.metric x where x.code=v.code and x.day>=? and x.day<? and (x.flags&2)!=0)
        from survivors v join prices.metric t on t.code=v.code and t.day=? and t.white>t.yellow
        join stock s on s.code=v.code
        left join member m on m.code=v.code and m.begin<=? and m.end>? and m.sector in (select id from sector where level='L2')
        left join sector k on k.id=m.sector order by v.code""",(start,day,sessions,window[-1],day,day,day,day)).fetchall()
    after=[d for d, in c.execute("select day from series where id='ALL' and day>? and day<=? order by day limit 3",(day,asof))]
    return {"day":day,"start":start,"sessions":sessions,"rows":[list(row) for row in rows],"window":window[-1],"check":after[-1] if len(after)==3 else None}

def follow(c, rows, day, check):
    if not check:return {}
    result={}
    for code in {r[0] for r in rows}:
        prices=c.execute("select day,c*factor from prices.quote where code=? and day in (?,?) and factor>0 order by day",(code,day,check)).fetchall()
        if len(prices)==2:result[code]=round((prices[1][1]/prices[0][1]-1)*100,2)
    return result

def capture(db,c,day,col,anchors):
    start=anchors.get(day)
    # Share-history repairs preserve the original frozen B1 candidate evidence.
    key=("白黄线全段-B1课程-v1/SZ-code-change-2",day,col,start or "")
    row=db is not None and db.execute("select body from candidates where rule=? and day=? and col=? and start=?",key).fetchone()
    if row:return json.loads(row[0])
    data=turn(c,day,col,day,anchors)
    (first,)=c.execute("select min(day) from series where id='ALL' and day<?",(start or day,)).fetchone()
    data["dataStart"]=first
    data["source"]="TuShare"
    data["frozen"]=False
    return data

def frozen_turn(day,col,asof,version):
    path=store.STATE/"reviews.sqlite"
    with contextlib.ExitStack() as stack:
        c=stack.enter_context(reader())
        db=None
        if path.is_file():
            db=stack.enter_context(contextlib.closing(sqlite3.connect(path.resolve().as_uri()+"?mode=ro",uri=True)))
            if not db.execute("select 1 from sqlite_master where name='candidates'").fetchone():db=None
        data=capture(db,c,day,col,transitions(c,col))
        after=c.execute("select day from series where id='ALL' and day>? and day<=? order by day limit 3",(day,asof)).fetchall()
        data["check"]=after[-1][0] if len(after)==3 else None
        roster=eligible_stocks(c,day)
        data["rows"]=[[r[0],roster[r[0]]["name"],*r[2:]] for r in data["rows"] if r[0] in roster]
        data["follow"]=follow(c,data["rows"],day,data["check"])
        return data

def breadth(c,sector,day):
    dates=c.execute("select day from series where id='ALL' and day<=? order by day desc limit 6",(day,)).fetchall()
    def group(d):
        roster=eligible_stocks(c,d)
        rows=c.execute("""select m.code,s.name,b.c,case when i.listed=b.day and not exists(select 1 from prices.quote q where q.code=b.code and q.day<b.day) then null else b.prev end,k.white,k.yellow,b.flow,b.cap from
            (select distinct code from member where sector=? and begin<=? and end>?) m join stock s using(code)
            left join bar b on b.code=m.code and b.day=?
            left join prices.instrument i on i.code=m.code
            left join prices.metric k on k.code=m.code and k.day=? order by m.code""",(sector,d,d,d,d)).fetchall()
        return [(r[0],roster[r[0]]["name"],*r[2:]) for r in rows if r[0] in roster]
    def counts(rows):
        lines=[r for r in rows if r[4] is not None and r[5] is not None]
        return {"total":len(rows),"valid":len(lines),"above":sum(r[4]>r[5] for r in lines),
                "daily":sum(bool(r[3] and r[2]) for r in rows),"up":sum(bool(r[2] and r[3] and r[2]>r[3]) for r in rows),
                "flow":sum(r[6] is not None for r in rows)}
    rows=group(day)
    return {"today":counts(rows),"before":counts(group(dates[-1][0])) if len(dates)==6 else None,
            "members":[[r[0],r[1],r[4]>r[5] if None not in r[4:6] else None,r[7]] for r in rows]}

def evidence(c,sector,day):
    source=c.execute("select source from availability where day=?",(day,)).fetchone()
    if sector=="ALL":
        total,quoted,flows=c.execute("select count(*),count(c),count(flow) from bar where day=?",(day,)).fetchone()
        return {"source":source[0] if source else None,"members":None,"quotes":quoted,"flow":flows}
    total,quoted,flows=c.execute("""select count(*),count(b.c),count(b.flow) from
        (select distinct code from member where sector=? and begin<=? and end>?) m
        left join bar b on b.code=m.code and b.day=?""",(sector,day,day,day)).fetchone()
    return {"source":source[0] if source else None,"members":total,"quotes":quoted,"flow":flows}
