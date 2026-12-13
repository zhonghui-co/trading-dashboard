"""Cross-check historical trading sessions and suspension evidence without filling missing quotes."""
import argparse
from bisect import bisect_left
import calendar
from collections import Counter, defaultdict
from contextlib import closing
import csv
import datetime as dt
import gzip
import itertools
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time

from ._engine.security_codes import canonical
from .storage import active, atomic, digest, home, iso, readonly


def observations(folder, key, provider, api, fields, **params):
    from .issuer import save_blob
    name = api + "-" + key
    path = folder / (name + ".json.gz")
    if not path.is_file():
        if provider is None:
            raise ValueError("找不到 " + name + " 的归档")
        values = provider.fetch(api, fields, **params)
        save_blob(folder, name, json.dumps(values).encode())
        time.sleep(.35)
    return json.loads(gzip.decompress(path.read_bytes()))


def load_sources(through, provider=None):
    root = home() / "sources" / ("life-" + through)
    opened, received, halt = set(), set(), defaultdict(set)
    for year in range(1990, int(through[:4])+1):
        lo, hi = max("19901219", str(year)+"0101"), min(through, str(year)+"1231")
        records = observations(root, str(year), provider, "trade_cal", "exchange,cal_date,is_open",
                               exchange="SSE", start_date=lo, end_date=hi)
        for row in records:
            day = row["cal_date"]
            if (row["exchange"] != "SSE" or day in received or not lo <= day <= hi
                    or str(row["is_open"]) not in ("0", "1")):
                raise ValueError("交易日历日期、来源或开市字段异常")
            received.add(day)
            if int(row["is_open"]):
                opened.add(day)
    if len(received) != (dt.date.fromisoformat(iso(through))-dt.date(1990,12,19)).days+1:
        raise ValueError("交易日历存在断档")
    for year in range(2000, int(through[:4])+1):
        for month in range(1, 13):
            m = f"{year:04d}{month:02d}"
            lo = max("20000103", m+"01")
            hi = min(through, m+str(calendar.monthrange(year, month)[1]))
            if lo > hi:
                continue
            records = observations(root, m, provider, "suspend_d", "ts_code,trade_date,suspend_type,suspend_timing",
                                   start_date=lo, end_date=hi, suspend_type="S")
            for row in records:
                day = row["trade_date"]
                if row["suspend_type"] != "S" or not lo <= day <= hi:
                    raise ValueError("停牌日期或类型异常")
                # Never classify an intraday halt or non-trading day as a full-day suspension.
                if day in opened and not (row.get("suspend_timing") or "").strip():
                    halt[canonical(row["ts_code"])].add(day)
    return sorted(opened), halt


def compare(folder, days, halt, output):
    """Stream ticker by ticker, including delisted securities and pre-listing discrepancies."""
    def connect(name):
        p = (folder/(name+".sqlite")).resolve()
        return closing(sqlite3.connect(p.as_uri()+"?mode=ro",uri=True))
    output.mkdir(parents=True, exist_ok=True, mode=0o700)
    quotecount, absent, confirmed, outside, conflicts = (Counter() for _ in range(5))
    with connect("market") as market, connect("stocks") as stocks:
        if [r[0] for r in stocks.execute("SELECT day FROM schedule ORDER BY day")] != days:
            raise ValueError("交易日与原价库不一致")
        coverage = {r[0]:r[1:] for r in market.execute("""SELECT day,expected,quoted,suspended,missing,status,flow_status
                    FROM quote_coverage INNER JOIN availability USING(day) ORDER BY day""")}
        if list(coverage) != days:
            raise ValueError("市场库日期断档")
        factors = {d:(n,f) for d,n,f in stocks.execute("SELECT day,quotes,factors FROM daily_sync")}
        instruments = dict((code,(a,b)) for code,a,b in stocks.execute("SELECT code,listed,delisted FROM instrument"))
        groups = stocks.execute("SELECT code,day FROM quote ORDER BY code,day")
        with (output/"security-days.csv").open("w", encoding="utf-8-sig", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(["code", "trade_date", "status"])
            def account(code, observed):
                begin, end = instruments.pop(code, (None,None))
                eligible = set(days[bisect_left(days,begin):bisect_left(days,end) if end else len(days)]) if begin else set()
                quotecount.update(observed)
                missing = eligible - observed
                stopped = halt.get(code,set()) & missing
                both = halt.get(code,set()) & observed & eligible
                conflicts.update(both)
                missing -= stopped
                anomalies = observed - eligible
                confirmed.update(stopped)
                absent.update(missing)
                outside.update(anomalies)
                for subset, flag in ((missing, "unresolved"), (stopped, "full_day_suspension"),
                                     (anomalies, "outside_listing"), (both, "quote_and_suspension")):
                    writer.writerows((code,d,flag) for d in sorted(subset))
            for code, rows in itertools.groupby(groups, key=lambda r:r[0]):
                account(code, {row[1] for row in rows})
            for code in sorted(instruments):
                account(code, set())
        total = Counter()
        with (output/"sessions.csv").open("w",encoding="utf-8-sig",newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(["trade_date","listed","quoted","confirmed_suspension","unresolved",
                             "outside_listing","factor_missing","flow_status","archive_coverage","audit_matches",
                             "quote_and_suspension"])
            for day in days:
                listed, n, held, gaps, status, flow_status = coverage[day]
                if n != quotecount[day] or factors[day][0] != n:
                    raise ValueError("报价条数不符 "+day)
                ok = (n-outside[day]+confirmed[day]+absent[day]==listed and confirmed[day]==held and gaps==absent[day])
                missing_factor = n - factors[day][1]
                writer.writerow([day,listed,n,confirmed[day],absent[day],outside[day],
                                 missing_factor,flow_status,status,int(ok),conflicts[day]])
                total.update(dict(quotes=n,suspensions=confirmed[day],unresolved=absent[day],
                                  outside_listing=outside[day],missing_factors=missing_factor,
                                  coverage_discrepancies=int(not ok),quote_and_suspension=conflicts[day]))
    return dict(total, first=days[0], last=days[-1], trading_days=len(days),
                last_halt_conflict=max(conflicts,default=None),
                last_unresolved=max(absent,default=None), last_missing_factor=max(
                    (d for d,(n,f) in factors.items() if n!=f),default=None))


def inventory(folder, days, output):
    """Report missing inputs per session from the two stored series, independently of flags."""
    fields = ("o","h","l","c","vol","prev","factor","cap","free","flow","up","down")
    def counts(db, table, columns):
        sql = "SELECT day,count(*)," + ",".join("count(*)-count("+c+")" for c in columns)
        return {day: rest for day, *rest in db.execute(sql+" FROM "+table+" GROUP BY day")}
    with closing(readonly(folder/"market.sqlite")) as market, closing(readonly(folder/"stocks.sqlite")) as stocks:
        bars = counts(market, "bar", fields)
        prices = counts(stocks, "quote", fields[:8]+("amount",))
        sectors = {r[0] for r in market.execute("SELECT id FROM sector WHERE level='L1'")}
    if sorted(bars) != days or sorted(prices) != days:
        raise ValueError("市场日线或原价日历不匹配")
    totals = Counter()
    last = {}
    fields += ("amount",)
    with (output/"missing-fields.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["trade_date","quoted",*fields])
        for day in days:
            if bars[day][:9] != prices[day][:9]:
                raise ValueError("市场日线与原价字段计数不符 "+day)
            writer.writerow([day,*bars[day],prices[day][-1]])
            for name, n in zip(fields, bars[day][1:]+prices[day][-1:]):
                # The CSV shows all nulls. Summaries count gaps only during provider coverage.
                if (name == "flow" and day < "20100104") or (name in ("up","down") and day < "20070104"):
                    continue
                totals[name] += n
                if n:
                    last[name] = day
    symbols = sectors | {"000300.SH"}
    known = defaultdict(set)
    with closing(readonly(folder/"benchmarks.sqlite")) as index:
        for day, symbol in index.execute("SELECT day,code FROM price WHERE close>0"):
            if symbol in symbols:
                known[symbol].add(day)
    first = {s:min(known[s],default=None) for s in sorted(symbols)}
    with (output/"missing-benchmarks.csv").open("w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["trade_date","code"])
        gaps = Counter()
        for day in days:
            for s, start in first.items():
                if (start is None or day >= start) and day not in known[s]:
                    writer.writerow([day,s])
                    gaps[day] += 1
    return dict(nullsInRange=dict(totals),lastNull=last,benchmarkStarts=first,
                benchmarkGaps=sum(gaps.values()),benchmarkGapDays=len(gaps),lastBenchmarkGap=max(gaps,default=None))


REPORTS = ("security-days.csv","sessions.csv","missing-fields.csv","missing-benchmarks.csv")


def audit(base, through, output, provider=None):
    days, halt = load_sources(through,provider)
    results = compare(base/"state/tushare", days, halt, output)
    results.update(inventory(base/"state/tushare",days,output))
    results["version"] = base.name
    results["files"] = {name:digest(output/name) for name in REPORTS}
    atomic(output/"summary.json",results)
    return results


def main():
    args = argparse.ArgumentParser(description="核对交易日、停牌、在籍区间及复权记录")
    args.add_argument("--offline",action="store_true",help="只用本机已下载的日历与停牌原件")
    offline = args.parse_args().offline
    root, manifest, fallback = active()
    if not root or fallback:
        raise ValueError("缺少可用发布版")
    provider = None
    if not offline:
        os.environ["TRADING_MARKET_STAGE"] = str(home()/"sources"/"download")
        from ._engine.sync import Provider
        provider = Provider()
    target = manifest["archiveDay"].replace("-","")
    out = home() / "audits" / root.name
    out.mkdir(mode=0o700,parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as tmp:
        work = Path(tmp)
        results = audit(root,target,work,provider)
        for name in (*REPORTS,"summary.json"):
            os.replace(work/name,out/name)
    print(json.dumps(results,ensure_ascii=False))


if __name__ == "__main__":
    main()
