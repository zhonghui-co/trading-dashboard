"""Reconcile persisted daily indicators with the underlying factor-adjusted prices."""
import math

from . import rules


def agrees(actual, expected):
    if actual is None or expected is None:
        return actual is expected
    return math.isfinite(actual) and math.isclose(actual,expected,rel_tol=1e-8,abs_tol=1e-7)


def recent(db,days):
    """Check rolling windows and recurrences per stock, including trading through ex-dates."""
    failures={}
    dates=set(days)
    for code, in db.execute("select distinct code from prices.quote where day between ? and ?",(days[0],days[-1])):
        rows=list(db.execute("""select q.day,q.h*q.factor,q.l*q.factor,q.c*q.factor,q.vol,
              m.ema12,m.ema26,m.dea,m.k,m.d,m.dif,m.hist,m.j,m.ma5,m.ma10,m.ma20,m.ma60,
              m.yellow,m.short,m.long,m.volume_ratio,m.white,m.brick,m.flags,q.c,q.prev,q.cap
            from prices.quote q left join prices.metric m using(code,day)
            where q.code=? and q.day<=? order by q.day desc limit ?""",(code,days[-1],240+len(days))))[::-1]
        closes=[]; highs=[]; lows=[]; volumes=[]
        prior=None;ema=white=v2=v4=v5=None
        trend=[]; flags=[]; bricks=[]; last_j=last_y=None
        for day,h,l,c,vol,*fields in rows:
            if None in (h,l,c,vol):
                closes.clear();highs.clear();lows.clear();volumes.clear();prior=None
                ema=white=v2=v4=v5=last_j=last_y=None
                trend.clear();flags.clear();bricks.clear()
                continue
            values=fields[:-3]
            raw,prev,cap=fields[-3:]
            closes.append(c); highs.append(h); lows.append(l); volumes.append(vol)
            ema=c if ema is None else ema+(c-ema)*2/11
            white=ema if white is None else white+(ema-white)*2/11
            lo,hi=min(lows[-4:]),max(highs[-4:])
            brick=None
            if hi>lo:
                r4=100*(c-lo)/(hi-lo)
                v2=10-r4 if v2 is None else (3*v2+10-r4)/4
                v4=r4 if v4 is None else (5*v4+r4)/6
                v5=v4 if v5 is None else (5*v5+v4)/6
                brick=max(0,v5-v2-4)
            trend.append(values[12] is not None and values[16] is not None and values[16]>values[12])
            if day in dates and (prior is None or None not in prior):
                e12,e26,dea,k,d=prior if prior is not None else (c,c,0.,50.,50.)
                e12+=(c-e12)*2/13
                e26+=(c-e26)*2/27
                dif=e12-e26
                dea+=(dif-dea)*2/10
                def position(lo,hi):
                    return 100*(c-lo)/(hi-lo) if hi>lo else None
                rsv=position(min(lows[-9:]),max(highs[-9:]))
                k=(2*k+(50 if rsv is None else rsv))/3
                d=(2*d+k)/3
                def ma(n):
                    return sum(closes[-n:])/n if len(closes)>=n else None
                yellow=sum(ma(n) for n in (14,28,57,114))/4 if len(closes)>=114 else None
                peak=max(volumes[-21:-1],default=0)
                short=position(min(lows[-3:]),max(closes[-3:]))
                long=position(min(lows[-21:]),max(closes[-21:])) if len(closes)>=21 else None
                j=3*k-2*d
                signal=rules.b1_flags(j,trend[-10:],c,yellow,cap) | rules.needles(short,long)
                change=rules.pct(raw,prev)
                if (any((f or 0)&rules.WIDE for f in flags[-10:]) and change is not None and
                        last_j is not None and last_j<j<55 and 3<=change<=5 and vol>volumes[-2]):
                    signal|=rules.B2
                if (len(bricks)>=2 and rules.first_brick(brick,bricks[-1],bricks[-2]) and
                        yellow is not None and last_y is not None and c>yellow and closes[-2]>last_y and
                        white>yellow and c<white*1.02 and raw<50):
                    signal|=rules.BRICK
                if len(lows)>1 and c<lows[-2]:signal|=rules.DD
                expected=(e12,e26,dea,k,d,dif,2*(dif-dea),3*k-2*d,
                          ma(5),ma(10),ma(20),ma(60),yellow,short,long,vol/peak if peak else None,white,brick,signal)
                fields=("ema12","ema26","dea","k","d","dif","hist","j","ma5","ma10","ma20","ma60",
                        "yellow","short","long","volume_ratio","white","brick","flags")
                bad=[name for name,a,b in zip(fields,values,expected) if not agrees(a,b)]
                if bad:failures.setdefault(day,{})[code]=bad
            prior=values[:5]
            last_j,last_y=values[7],values[12]
            flags.append(values[-1])
            bricks.append(brick)
    return failures
