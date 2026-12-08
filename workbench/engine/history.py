"""Read-only schema projections shared by charts and CSV exports."""
from .store import STATE

HDB=STATE/"stocks.sqlite"
PARAM_VERSION="个人日线-1.0"
QFQ_COLUMNS=tuple(zip(("o","h","l","c"),("qfq_open","qfq_high","qfq_low","qfq_close")))
PRICE_PARAMS=("ma5","ma10","ma20","ma60","ema12","ema26","dif","dea","hist","white","yellow")
QFQ_SELECT=", ".join(f"""case when a.factor>0 then
    case when q.factor>0 then q.{k}*(1.0*q.factor/a.factor) end
    when a.c>0 and a.ac>0 and q.ac>0 then q.a{k}*(1.0*a.c/a.ac) end as {name}"""
    for k,name in QFQ_COLUMNS)

def info(c,k,default=None):
    r=c.execute("select value from info where key=?",(k,)).fetchone()
    return r[0] if r else default


def summary(c):
    fields=c.execute("""select count(*),sum(coalesce(calculated,0)),sum(n),sum(absolute),sum(legacy),sum(metrics),min(first_day),max(last_day),sum(dirty) from state""").fetchone()
    result=dict(zip(("securities","calculated","bars","absoluteFactors","legacyAdjusted","metrics","first","last","dirty"),fields),verifiedThrough=info(c,"provider_run"),verifiedMaster=info(c,"master_verified"),version=PARAM_VERSION)
    if c.execute("select 1 from sqlite_master where name='archive_field_check'").fetchone():
        totals=c.execute("select coalesce(sum(previous),0),coalesce(sum(amounts),0) from archive_field_check").fetchone()
        result["recoveredArchiveFields"]=dict(zip(("preClose","amount"),totals))
    return result
