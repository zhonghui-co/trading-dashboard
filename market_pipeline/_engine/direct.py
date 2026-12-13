"""Build the entire portable dataset exclusively from TuShare, checkpointed by trading day."""
import calendar
import concurrent.futures
from functools import lru_cache
import datetime as dt
import math

from . import history
from . import history_ranges
from . import security_codes
from . import stock_names
from .store import day_cn, meta, put
from .sync import ProviderError, refresh_members

SOURCE = "TuShare"
FIRST_DAY = "19901219"
FIELDS = {
    "daily":"ts_code,trade_date,open,high,low,close,pre_close,vol,amount",
    "adj_factor":"ts_code,trade_date,adj_factor",
    "daily_basic":"ts_code,trade_date,total_mv,free_share,turnover_rate_f",
    "moneyflow":"ts_code,trade_date,buy_lg_amount,sell_lg_amount,buy_elg_amount,sell_elg_amount",
    "stk_limit":"ts_code,trade_date,up_limit,down_limit",
}

def get_day(provider, day):
    return next(history_ranges.fetch_days(provider,[day],FIELDS))[1]

def valid_price(q):
    values = [q.get(k) for k in ("open","high","low","close")]
    return (all(type(v) in (float,int) and math.isfinite(v) and v>0 for v in values)
            and q["high"] >= max(values) and q["low"] <= min(values) and type(q.get("vol")) in (int,float)
            and math.isfinite(q["vol"]) and q["vol"] >= 0)

def suspension_lookup(provider, floor=""):
    @lru_cache(maxsize=2)
    def month(year,number):
        prefix=f"{year:04}{number:02}"
        rows=provider.fetch("suspend_d","ts_code,trade_date,suspend_type,suspend_timing",
            start_date=max("20000103",floor,prefix+"01"),end_date=prefix+str(calendar.monthrange(year,number)[1]),suspend_type="S")
        by_day={}
        for row in rows:
            if row["suspend_type"]=="S" and not (row.get("suspend_timing") or "").strip():
                by_day.setdefault(row["trade_date"],set()).add(security_codes.canonical(row["ts_code"]))
        return by_day
    return lambda day:month(int(day[:4]),int(day[4:6])).get(day,set())

def check_coverage(stocks,day,codes,suspensions,stock_quote=None,restore=None):
    expected={code for code, in stocks.execute("""select code from instrument
        where listed<=? and (nullif(delisted,'') is null or delisted>?)""",(day,day))}
    absent=expected-set(codes)
    suspended=absent & suspensions(day) if absent and day>="20000103" and suspensions else set()
    missing=absent-suspended
    status="pending" if missing else "verified"
    broad=len(missing)>max(24,len(expected)//10)
    if missing and codes and stock_quote and (not broad or day<"20000103"):
        # Before the suspension archive, a whole exchange can lack daily bars.
        # Check a known quote first, then query EVERY missing security separately.
        # Transport failures propagate and never count as negative observations.
        symbols=sorted(missing)
        def account(code,row):
            if row is None:
                absent_at_source.add(code)
            elif restore is not None:
                restore[code]={**row,"ts_code":code}
        absent_at_source=set()
        if broad:
            controls={code[-3:]:code for code in sorted(codes)}
            if any(stock_quote(code,day) is None for code in controls.values()):
                return day,len(expected),len(codes),len(suspended),len(missing),"pending",", ".join(symbols[:8])
            with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                for code,row in zip(symbols,pool.map(stock_quote,symbols,[day]*len(symbols))):
                    account(code,row)
        else:
            for code in symbols:account(code,stock_quote(code,day))
        missing-=set(restore or {})
        if not missing:status="verified"
        elif missing==absent_at_source:status="limited"
    unexpected=set(codes)-expected
    if expected and unexpected:
        # A later relisting date can postdate archived trading under the same ticker.
        prior_listing=all(stocks.execute("""select 1 from instrument i where code=? and listed>?
             and exists(select 1 from quote q where q.code=i.code and q.day<=?)""",(c,day,day)).fetchone()
                          for c in unexpected)
        status="limited" if (not missing and prior_listing) or not history.info(stocks,"master_verified") else "pending"
        return day,len(expected),len(codes)+len(restore or {}),len(suspended),len(missing),status,"名录外 "+", ".join(sorted(unexpected)[:8])
    if not expected or (not stock_quote and missing and not broad and day<"20000103"):status="limited"
    return day,len(expected),len(codes)+len(restore or {}),len(suspended),len(missing),status,", ".join(sorted(missing)[:8])

class CoverageGap(ProviderError):
    pass

def record_coverage(market,row):
    market.execute("insert or replace into quote_coverage values(?,?,?,?,?,?,?,?)",(*row,day_cn().date().isoformat()))

def save_day(market, stocks, day, tables, suspensions=None, stock_quote=None):
    bars, quotes, rates = [], [], []
    raw = tables["daily"]
    restored={}
    audit=check_coverage(stocks,day,raw,suspensions,stock_quote,restored)
    raw={**raw,**restored} if restored else raw
    if audit[5]=="pending":
        with market:record_coverage(market,audit)
        raise CoverageGap(day+" 名录外报价或在籍证券缺日线："+audit[6]+"；保留原行情并重试。")
    if not raw or (audit[5]=="limited" and day >= "20100101" and len(raw)<1000):
        raise ProviderError(day+" 全市场日线为空或明显不全，该日将重试。")
    basics=tables["daily_basic"]
    if day>="20100101" and basics and len(raw.keys() & basics.keys()) < .97 * len(basics):
        raise ProviderError(day+" 日线与每日指标的交易证券覆盖不匹配，保留断点。")
    old_bars={r[0]:r[1:] for r in market.execute(
        "select code,o,h,l,c,vol,factor,prev,cap,free,flow,up,down from bar where day=?", (day,))}
    old_rates=dict(market.execute("select b.code,t.rate from bar b join turnover t using(code,day) where b.day=?",(day,))) if old_bars else {}
    if any(code not in raw for code in old_bars):
        raise ProviderError(day+" 返回的证券集合比已保存日线少，保留旧数据。")
    for code, q in raw.items():
        if not valid_price(q):
            raise ProviderError(day+" "+code+" 日线范围异常。")
        basic = tables["daily_basic"].get(code,{})
        factor = tables["adj_factor"].get(code,{}).get("adj_factor")
        if factor is not None and (type(factor) not in (int,float) or not math.isfinite(factor) or factor<=0):
            raise ProviderError(day+" "+code+" 复权因子无效。")
        flow = tables["moneyflow"].get(code,{})
        amounts = [flow.get(k) for k in ("buy_lg_amount","sell_lg_amount","buy_elg_amount","sell_elg_amount")]
        net = (amounts[0]-amounts[1]+amounts[2]-amounts[3])/10000 if None not in amounts else None
        lim = tables["stk_limit"].get(code,{})
        cap = basic.get("total_mv")
        cap = cap/10000 if cap is not None else None
        price = (code,day,q["open"],q["high"],q["low"],q["close"],q["vol"])
        bars.append((*price,factor,q.get("pre_close"),cap,basic.get("free_share"),net,lim.get("up_limit"),lim.get("down_limit")))
        quotes.append((*price,q.get("amount"),q.get("pre_close"),factor,cap,SOURCE))
        if basic.get("turnover_rate_f") is not None:
            rates.append((code,day,basic["turnover_rate_f"]))
    flags = [(q[0],) for q in quotes]
    # Market availability is the final checkpoint. Replaying a partial pair of commits is idempotent.
    with stocks:
        stocks.executemany("insert or ignore into instrument(code,name,status) values(?,?,'待名录')",[(c,c) for c, in flags])
        # Mark only quotes whose canonical OHLC, factor or auxiliary inputs changed.
        old_quotes=dict((r[0],tuple(r[1:])) for r in stocks.execute("""
            select code,o,h,l,c,vol,amount,prev,factor,cap from quote where day=?""",(day,)))
        changed=[]
        for q in quotes:
            code=q[0];old=old_quotes.get(code)
            current=q[2:-1]
            if old is None or any(v!=old[i] for i,v in enumerate(current) if v is not None):
                changed.append((code,))
        stocks.executemany("""insert into state(code,dirty) values(?,1) on conflict(code) do update set dirty=1""",changed)
        stocks.executemany("""insert into quote(code,day,o,h,l,c,vol,amount,prev,factor,cap,source)
            values(?,?,?,?,?,?,?,?,?,?,?,?) on conflict(code,day) do update set
            o=excluded.o,h=excluded.h,l=excluded.l,c=excluded.c,vol=excluded.vol,amount=coalesce(excluded.amount,quote.amount),
            prev=coalesce(excluded.prev,quote.prev),factor=coalesce(excluded.factor,quote.factor),cap=coalesce(excluded.cap,quote.cap),source=excluded.source""",quotes)
        saved_factors=sum(q[9] is not None or (q[0] in old_quotes and old_quotes[q[0]][7] is not None) for q in quotes)
        stocks.execute("insert or replace into daily_sync values(?,?,?,?)",(day,len(raw),saved_factors,day_cn().isoformat()))
        stocks.execute("insert or ignore into schedule values(?)",(day,))
    with market:
        record_coverage(market,audit)
        market.executemany("insert or ignore into universe values(?)",flags)
        market.executemany("insert or ignore into stock values(?,?)",[(c,c) for c, in flags])
        market.executemany("""insert into bar values(?,?,?,?,?,?,?,?,?,?,?,?,?,?) on conflict(code,day) do update set
            o=excluded.o,h=excluded.h,l=excluded.l,c=excluded.c,vol=excluded.vol,factor=coalesce(excluded.factor,bar.factor),
            prev=coalesce(excluded.prev,bar.prev),cap=coalesce(excluded.cap,bar.cap),free=coalesce(excluded.free,bar.free),
            flow=coalesce(excluded.flow,bar.flow),up=coalesce(excluded.up,bar.up),down=coalesce(excluded.down,bar.down)""",bars)
        market.executemany("insert or replace into turnover values(?,?,?)",rates)
        nflow = market.execute("select count(flow) from bar where day=?", (day,)).fetchone()[0]
        status = "已返回" if nflow==len(raw) else ("接口起始日前" if day<"20100101" else "资金待更新")
        market.execute("insert or replace into availability values(?,?,?)",(day,SOURCE+" 盘后",status))
        revised = bool(changed) or any(
            r[0] not in old_bars or any(v!=old for v,old in zip(r[2:],old_bars[r[0]]) if v is not None)
            for r in bars)
        # Late moneyflow or price limits affect the published review, but do not
        # change the price/volume/float inputs of either market index.
        affects_series=any(r[0] not in old_bars or any(r[i+2] is not None and r[i+2]!=old_bars[r[0]][i]
                           for i in (0,1,2,3,4,8)) for r in bars)
        if affects_series or any(old_rates.get(code)!=rate for code,_,rate in rates):
            put(market,"dirty_from",min(meta(market,"dirty_from") or day,day))
        elif revised:put(market,"snapshot_dirty",True)

def trading_days(provider, start, end):
    days = set()
    def calendar(year):
        lo,hi=max(start,str(year)+"0101"),min(end,str(year)+"1231")
        rows=provider.fetch("trade_cal","cal_date,is_open",exchange="SSE",start_date=lo,end_date=hi)
        if not rows:raise ProviderError("没有收到交易日历 "+lo+"~"+hi)
        first=dt.datetime.strptime(lo,"%Y%m%d").date()
        last=dt.datetime.strptime(hi,"%Y%m%d").date()
        expected={(first+dt.timedelta(days=i)).strftime("%Y%m%d") for i in range((last-first).days+1)}
        flags={r.get("cal_date"):str(r.get("is_open")) for r in rows}
        if len(flags)!=len(rows) or set(flags)!=expected or not set(flags.values())<={"0","1"}:
            raise ProviderError("交易日历漏日、重复或状态无效："+lo+"~"+hi)
        return {day for day,flag in flags.items() if flag=="1"}
    years=range(int(start[:4]),int(end[:4])+1)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for part in pool.map(calendar,years):days.update(part)
    return sorted(days)

def reference(market, stocks, provider, end, *, force_roster=False, recheck=False):
    checked=day_cn().strftime("%Y%m%d")
    session=history.info(stocks,"master_session","")
    if force_roster or history.info(stocks,"master_verified")!=checked or session<end:
        history.master(stocks,provider,max(end,session))
    roster_changed=history.info(stocks,"master_digest")!=meta(market,"master_digest")
    with market:
        market.executemany("insert or replace into stock values(?,?)",stocks.execute("select code,name from instrument"))
        digest=history.info(stocks,"master_digest")
        if digest!=meta(market,"master_digest"):
            put(market,"master_digest",digest)
            put(market,"members_session",None)
            put(market,"snapshot_dirty",True)
        put(market,"source",SOURCE)
    names_fresh=stock_names.refresh(market,provider,checked,end,force=recheck)
    if (recheck or roster_changed or meta(market,"members_asof") != checked or (meta(market,"members_session") or "") < end
            or meta(market,"l2_checked") is None):
        print("从 TuShare 更新申万三级分类与历史成员…",flush=True)
        with market:
            refresh_members(market,provider,checked,session=end)
    return names_fresh
