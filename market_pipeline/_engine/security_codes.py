"""Exchange-confirmed code changes. Aggregates count one economic security per day."""
import math

VERSION = "SZ-code-change-3"
# 深交所上市公司公告 2025-028 (2025-02-15). Same shareholders and share count.
CHANGES = {
    "000022.SZ": ("001872.SZ", "20181226", "深赤湾A"),
    "000043.SZ": ("001914.SZ", "20191216", "中航善达"),
    "300114.SZ": ("302132.SZ", "20250217", "中航电测"),
}
SOURCE = "https://disc.static.szse.cn/disc/disk03/finalpage/2025-02-15/cedb693a-f5ee-4463-9682-ea33d406b569.PDF"


def canonical(code):
    return CHANGES[code][0] if code in CHANGES else code


def lookup(term):
    for former,(current,_,former_name) in CHANGES.items():
        if term.upper() in (former,former[:6]) or term==former_name:
            return current
    return term


def combine(a,b,context):
    if a is None:return b
    if b is None or a==b:return a
    if isinstance(a,(float,int)) and isinstance(b,(float,int)) and math.isclose(a,b,rel_tol=1e-9,abs_tol=1e-8):
        return a
    raise ValueError(context+" 新旧证券代码返回的同一字段不一致。")


def normalize(records,day,api):
    for former,(code,effective,_) in CHANGES.items():
        old=records.get(former)
        if old is None:continue
        if day>=effective:raise ValueError(former+" 在变更生效后返回了旧代码，请核对。")
        if api=="moneyflow":
            # Restated aliases can use different trade-size classifications. Keep the
            # complete observation for the ticker actually traded on that day.
            records[code]={**old,"ts_code":code}
            del records[former]
            continue
        new=records.get(code,{})
        result={k:combine(new.get(k),v,api+" "+day+" "+k) for k,v in old.items() if k!="ts_code"}
        records[code]={**new,**result,"ts_code":code}
        del records[former]
    return records
