"""Audit the complete candidate interval including at least seven trading sessions."""
from collections import Counter
from itertools import chain
import math

from . import chart_history
from . import calculation_audit
from . import review
from . import store
from .sync import ProviderError
from .security_codes import canonical


def revised_factor_days(days,provider):
    """Recheck the source, including positive factors that were subsequently corrected."""
    changed=set()
    with review.reader() as db:
        for d in days:
            local=dict(db.execute("select code,factor from bar where day=?",(d,)))
            if not local:continue
            rows=provider.fetch("adj_factor","ts_code,trade_date,adj_factor",trade_date=d)
            factors={}
            for row in rows:
                code=canonical(row.get("ts_code"))
                if code not in local:continue
                f=row.get("adj_factor")
                if (row.get("trade_date")!=d or not isinstance(f,(int,float)) or not math.isfinite(f)
                        or f<=0 or code in factors):
                    raise ProviderError(d+" "+code+" 官方复权因子无效。")
                factors[code]=f
            missing=local.keys()-factors.keys()
            if missing:raise ProviderError(f"{d} 官方复权因子漏返 {len(missing)} 只："+", ".join(sorted(missing)[:8]))
            if factors!=local:changed.add(d)
    return changed


def optional_indicators(db, code, day, values):
    """An immature moving average or a zero-range oscillator is legitimately undefined."""
    periods = {"ma5":5, "ma10":10, "ma20":20, "ma60":60, "yellow":114,
               "short":3, "long":21, "brick":4, "volume_ratio":2}
    absent = [name for name,value in zip(periods,values) if value is None]
    if not absent:
        return [], []
    window = []
    for high,low,close,factor,vol in db.execute(
            "select h,l,c,factor,vol from prices.quote where code=? and day<=? order by day desc limit 114",(code,day)):
        if not factor or None in (high,low,close,vol):
            break
        window.append((high*factor,low*factor,close*factor,vol))
    broken, expected = [], []
    for name in absent:
        n = periods[name]
        valid = len(window)>=n
        series = window[:n]
        if name in ("short","long","brick") and series:
            high = 0 if name=="brick" else 2
            valid = (name!="long" or len(series)>=n) and max(x[high] for x in series)>min(x[1] for x in series)
        if name=="volume_ratio":
            valid = any(row[3]>0 for row in window[1:21])
        (broken if valid else expected).append(name)
    return broken, expected


def inspect(db, day, days=None):
    local = [d for d, in db.execute("select day from prices.schedule where day<=? order by day desc limit ?",(day,len(days) if days else 7))][::-1]
    days = days or local
    if len(days)<7 or days[-1]!=day or days != local:
        raise ValueError("晚报比较窗口缺少交易日历或当日行情。")
    sectors = {code for code, in db.execute("select id from sector where level='L1'")}
    second=dict(db.execute("select id,name from sector where level='L2'"))
    checked_l2=set(store.meta(db,"l2_checked",[]))
    members_asof=store.meta(db,"members_asof","")
    raw_days, metric_codes, trend_days, member_days = set(), set(), set(), set()
    result = {}
    for d in days:
        gaps = Counter()
        if d not in local:gaps["交易日历"]=1
        coverage = db.execute("select status,quoted,missing,expected-suspended from quote_coverage where day=?",(d,)).fetchone()
        total, raw = db.execute("""select count(*),count(case when
            min(o,h,l,c,factor,free,cap)<=0 or o is null or h is null or l is null or c is null
            or factor is null or cap is null or free is null or vol is null or prev is null or prev<=0
            or h<max(c,o) or l>min(c,o) or vol<0
            or flow is null or up is null or down is null then 1 end) from bar where day=?""",(d,)).fetchone()
        if coverage!=("verified",total,0,total) or not total:
            gaps["证券覆盖"]=1
        expected=db.execute("""select count(*) from prices.instrument where listed<=?
            and (nullif(delisted,'') is null or delisted>?)""",(d,d)).fetchone()[0]
        if db.execute("select expected from quote_coverage where day=?",(d,)).fetchone()!=(expected,):
            gaps["在籍名录覆盖"]=1
        if raw:gaps["市场日线字段"]=raw
        mismatches = db.execute("""select count(*) from bar b left join prices.quote q using(code,day)
            where b.day=? and (q.code is null or q.factor is not b.factor or q.c is not b.c
            or q.o is not b.o or q.h is not b.h or q.l is not b.l or q.vol is not b.vol
            or q.amount is null or q.amount<0 or q.prev is not b.prev or q.cap is not b.cap)""",(d,)).fetchone()[0]
        extra = db.execute("""select count(*) from prices.quote q left join bar b using(code,day)
            where q.day=? and b.code is null""",(d,)).fetchone()[0]
        if mismatches or extra:gaps["两库逐股日线"]=mismatches+extra
        if gaps:raw_days.add(d)
        candles={row[0]:row[1:] for row in db.execute("""select s.id,s.a,s.b,c.ao,c.ah,c.al,c.bo,c.bh,c.bl
                   from series s join candles c using(id,day) where s.day=?""",(d,))}
        def valid_ohlc(close,opening,high,low):
            return (all(v is not None and math.isfinite(v) for v in (close,opening,high,low))
                    and 0<low<=min(opening,close) and max(opening,close)<=high)
        valid_series=set()
        warming=set()
        for code,(a,b,ao,ah,al,bo,bh,bl) in candles.items():
            if not valid_ohlc(a,ao,ah,al):continue
            if valid_ohlc(b,bo,bh,bl):
                valid_series.add(code)
            elif code!="ALL" and all(v is None for v in (b,bo,bh,bl)):
                mature=db.execute("""select 1 from member m join bar q on q.code=m.code and q.day=?
                    where m.sector=? and m.begin<=q.day and m.end>q.day and q.free>0 and exists
                    (select 1 from bar p where p.code=m.code and p.day<=q.day and p.free>0 and p.vol is not null
                     limit 1 offset 29) limit 1""",(d,code)).fetchone()
                if not mature:
                    valid_series.add(code)
                    warming.add(code)
        missing_series = (sectors|{"ALL"})-valid_series
        if missing_series:
            gaps["市场及行业量能活筹K线"]=len(missing_series)
            trend_days.add(d)
        counts={level:0 for level in ("L1","L2","L3")}
        represented=set()
        for code,level,ids in db.execute("""select b.code,s.level,group_concat(distinct s.id)
                from bar b join member m on m.code=b.code and m.begin<=b.day and m.end>b.day
                join sector s on s.id=m.sector where b.day=? group by b.code,s.level""",(d,)):
            if level in counts:
                items=ids.split(",")
                represented.update(items)
                if len(items)==1:counts[level]+=1
        for level,count in counts.items():
            if not count or count!=total:
                gaps["申万归属 "+level]=total-count or 1
                member_days.add(d)
        absent=represented-candles.keys()
        if absent:
            gaps["有成分行情的行业缺K线"]=len(absent)
            trend_days.add(d)
        invalid=represented & (candles.keys()-valid_series)
        if invalid:
            gaps["行业K线字段异常"]=len(invalid)
            trend_days.add(d)
        # A missing sector can disappear from both the sum and its denominator.
        roster={r[0] for r in db.execute("""select distinct m.sector from member m
             join prices.instrument i on i.code=m.code where m.begin<=? and m.end>?
             and i.listed<=? and (nullif(i.delisted,'') is null or i.delisted>?)""",(d,)*4)}
        l2={}
        for code,name in second.items():
            if code not in represented:
                if code in roster:
                    state="在籍成分当日均无报价"
                elif code in checked_l2 and d<=members_asof:
                    state="已核实无沪深A股成分"
                else:
                    state="成分待核实"
                    gaps[state]+=1
                    member_days.add(d)
                if code in candles:
                    state="无成分报价却有行业K线"
                    gaps[state]+=1
                    trend_days.add(d)
            elif code not in valid_series:
                state="行业K线待补"
            elif code in warming:
                state="活筹不足30个有效交易日"
            else:
                continue
            l2[code]={"name":name,"status":state}
        totals=db.execute("""select t.level,sum(s.a),sum(s.b),sum(c.ao),sum(c.ah),sum(c.al),
                 sum(c.bo),sum(c.bh),sum(c.bl) from sector t join series s on t.id=s.id
                 join candles c using(id,day) where s.day=? group by t.level""",(d,))
        for level,*sums in totals:
            market=candles.get("ALL")
            if market and any(a is None or b is None or not math.isclose(a,b,rel_tol=1e-8,abs_tol=1e-4)
                              for a,b in zip(sums,market)):
                gaps["行业K线合计与全市场不符 "+level]=1
                trend_days.add(d)
        natural = Counter()
        off_roster=db.execute("""select count(*) from bar b left join prices.instrument i using(code)
            left join stock s using(code) where b.day=? and (i.listed is null or i.listed>b.day
            or nullif(i.delisted,'')<=b.day or i.status not in ('L','D','P') or s.name is not i.name)""",(d,)).fetchone()[0]
        if off_roster:
            gaps["证券生命周期或名称"]=off_roster
            raw_days.add(d)
        rows = db.execute("""select q.code,k.basis,k.j,k.white,k.flags,k.k,k.d,k.dif,k.dea,k.hist,k.ema12,k.ema26,
                st.dirty,k.ma5,k.ma10,k.ma20,k.ma60,k.yellow,k.short,k.long,k.brick,k.volume_ratio
            from prices.quote q left join prices.metric k using(code,day) left join prices.state st using(code)
            where q.day=?""",(d,))
        for code,basis,*fields in rows:
            core,dirty,optional = fields[:10],fields[10],fields[11:]
            if basis!="因子" or dirty!=0 or None in core:
                gaps["复权指标记录"]+=1
                metric_codes.add(code)
                continue
            broken, expected = optional_indicators(db,code,d,optional)
            if broken:
                gaps.update(broken)
                metric_codes.add(code)
            natural.update(expected)
        result[d]=dict(quotes=total,gaps=dict(gaps),undefined=dict(natural),level2Exceptions=l2)
    for d,stocks in calculation_audit.recent(db,days).items():
        result[d]["gaps"]["指标数值不符"]=len(stocks)
        result[d]["calculationErrors"]=stocks
        metric_codes.update(stocks)
    return days,sectors,result,raw_days,metric_codes,trend_days,member_days


def comparison_dates(day, sessions):
    """The dashboard also compares official prices from each active bull regime's start."""
    starts = set(sessions)
    with review.reader() as db:
        rows = list(db.execute("select day,a,b from series where id='ALL' and day<=? order by day",(day,)))
    if rows:
        for col in (1,2):
            _, state = next(chart_history.trend_seeds(chain(rows,[None]),{len(rows)},col))
            if state["bull"] and state["mark"] is not None:
                starts.add(rows[state["mark"]][0])
    return sorted(starts)
