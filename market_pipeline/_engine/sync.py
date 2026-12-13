"""End-of-day TuShare ingestion, local market database only."""
import collections
import concurrent.futures
import json
import os
import time
import urllib.error
import urllib.request
from .security_codes import canonical
from .store import ashare, meta, put


class ProviderError(Exception): pass
class TransientProviderError(ProviderError): pass
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None

class Provider:
    def __init__(self):
        from ..storage import home
        key=home()/"tushare.key"
        self.token=os.environ.get("TUSHARE_TOKEN") or (key.read_text().strip() if key.is_file() else "")
        if not self.token: raise ProviderError("请配置独立行情密钥。")
        self.client=urllib.request.build_opener(NoRedirect)
    def fetch(self,api,fields,**params):
        rows=[]
        page_size = 5500 if api in ("daily","daily_basic","moneyflow","stk_limit","adj_factor") else 1500
        offset=0
        seen_pages=set()
        while offset<200000:
            req=urllib.request.Request("https://api.tushare.pro",data=json.dumps({"api_name":api,"token":self.token,"params":dict(params,offset=offset,limit=page_size),"fields":fields}).encode(),headers={"Content-Type":"application/json"})
            for attempt in range(3):
                try:
                    with self.client.open(req,timeout=20) as response: env=json.load(response)
                    if env.get("code")!=0:
                        if any(s in str(env.get("msg")) for s in ("频率","分钟","每秒")):
                            if attempt==2:raise TransientProviderError(api+" 请求受限，将在稍后续传。")
                            time.sleep(25)
                            continue
                        if "权限" in str(env.get("msg")) or str(env.get("code"))=="40203":
                            raise ProviderError(f"{api} 接口权限不足（TuShare {env.get('code')}）。")
                        raise ProviderError(api+" 未获有效响应，请检查积分、权限与请求频率。")
                    data=env.get("data")
                    if not isinstance(data,dict) or not isinstance(data.get("fields"),list) or not isinstance(data.get("items"),list):
                        raise TransientProviderError(api+" 返回的数据结构不完整，稍后重试。")
                    fields_out=data["fields"]
                    if set(fields_out)!=set(fields.split(",")) or len(set(fields_out))!=len(fields_out):
                        raise TransientProviderError(api+" 返回字段与请求不一致。")
                    if any(not isinstance(row,list) or len(row)!=len(fields_out) for row in data["items"]):
                        raise TransientProviderError(api+" 返回了不完整的数据行，稍后重试。")
                    part=[dict(zip(fields_out,row)) for row in data["items"]]
                    break
                except (OSError,ValueError) as exc:
                    if attempt==2: raise TransientProviderError(api+" 网络连接失败，请检查本机到 TuShare 的连接。") from None
                    time.sleep(2+attempt)
            more=data.get("has_more") in (True,1,"1")
            if not part:
                if more:raise TransientProviderError(api+" 返回空分页且仍标记有后续数据。")
                return rows
            page=tuple(tuple(row) for row in data["items"])
            if page in seen_pages:raise ProviderError(api+" 分页未生效，已停止发布。")
            seen_pages.add(page)
            rows+=part
            if len(part)<page_size and not more:return rows
            offset+=len(part)
        raise ProviderError(api+" 返回超出安全分页上限。")

def refresh_members(c,p,end,session=None,check_l2=()):
    sectors=[]
    for lvl in ("L1","L2","L3"):
        rows=p.fetch("index_classify","index_code,industry_name,level,industry_code,parent_code",level=lvl,src="SW2021")
        if not rows or any(r.get("level")!=lvl for r in rows): raise ProviderError("申万行业分类缺失或层级不符："+lvl)
        sectors+=rows
    parents={s["industry_code"]:s["index_code"] for s in sectors}
    levels={s["index_code"]:s["level"] for s in sectors}
    if len(levels)!=len(sectors):raise ProviderError("申万分类返回了重复的行业代码。")
    prior = set(c.execute("select id,level from sector"))
    if prior - set(levels.items()):
        raise ProviderError("申万分类漏返历史行业代码，保留原核对清单。")
    members=set()
    def fetch_group(task):
        field,sector,kind=task
        rows=p.fetch("index_member_all","ts_code,l1_code,l2_code,l3_code,in_date,out_date",
                     **{field:sector,"is_new":kind})
        group=set()
        for r in rows:
            if r.get(field)!=sector:raise ProviderError("行业成分响应与查询代码不符："+sector)
            if not ashare(r["ts_code"]):continue
            begin,end_date=r.get("in_date"),r.get("out_date") or "99999999"
            if not begin or begin>end_date:raise ProviderError("行业成分生效日期无效："+sector+" "+r["ts_code"])
            for level in ("L1","L2","L3"):
                code=r.get(level.lower()+"_code")
                if levels.get(code)!=level:raise ProviderError("申万行业归属缺失："+r["ts_code"]+" "+level)
                group.add((canonical(r["ts_code"]),code,begin,end_date))
        return group
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as workers:
        tasks=[("l1_code",s,kind) for s,lvl in levels.items() if lvl=="L1" for kind in ("Y","N")]
        for group in workers.map(fetch_group,tasks):members.update(group)
        day=session or end
        active_codes={code for code,_,a,b in members if a<=day<b}
        active_sectors={s for _,s,a,b in members if a<=day<b}
        retry={s for s,lvl in levels.items() if lvl=="L2" and s not in active_sectors}
        for code,s in c.execute("""select distinct m.code,m.sector from member m join sector t on t.id=m.sector
                where t.level='L2' and m.begin<=? and m.end>?""",(day,day)):
            if code not in active_codes and s in levels:retry.add(s)
        targeted=sorted(retry|set(check_l2))
        tasks=[("l2_code",s,kind) for s in targeted for kind in ("Y","N")]
        for group in workers.map(fetch_group,tasks):members.update(group)
    if len({r[0] for r in members})<3500: raise ProviderError("行业成员覆盖不足，已保留原件。")
    c.executemany("insert or replace into sector values(?,?,?,?)",[(s["index_code"],s["industry_name"],s["level"],parents.get(s["parent_code"])) for s in sectors])
    c.executemany("insert or ignore into universe values(?)",[(r[0],) for r in members])
    previous=set(c.execute("select code,sector,begin,end from member"))
    changed_dates=[begin for _,_,begin,_ in members.symmetric_difference(previous)]
    bounds=c.execute("select min(day),max(day) from availability").fetchone()
    if bounds[0] and changed_dates and min(changed_dates)<=bounds[1]:
        first=max(bounds[0],min(changed_dates))
        put(c,"dirty_from",min(first,meta(c,"dirty_from") or first))
    c.execute("delete from member")
    c.executemany("insert or replace into member values(?,?,?,?)",sorted(members))
    if (sorted(targeted)!=meta(c,"l2_checked") or
            (session or end)!=meta(c,"members_session") or members!=previous):
        put(c,"snapshot_dirty",True)
    put(c,"l2_checked",targeted)
    put(c,"members_session",session or end)
    put(c,"members_asof",end)

def aggregates(c,start):
    """Replay EMAs in date order, buffering at most one day's sector totals."""
    from itertools import groupby
    c.execute("delete from series where day>=?",(start,))
    c.execute("delete from candles where day>=?",(start,))
    membership=collections.defaultdict(list)
    for code,sector,begin,end in c.execute("select * from member where end>?",(start,)):
        membership[code].append((sector,begin,end))
    ema={}
    daily=c.execute("""select b.day,b.code,b.o,b.h,b.l,b.c,b.vol,b.free,t.rate
        from bar b left join turnover t using(code,day) order by b.day,b.code""")
    for day,rows in groupby(daily,lambda r:r[0]):
        boxes=collections.defaultdict(lambda:[0.,0.,0.,0.,0.,0.,0.,0.,0])
        for _,code,o,h,l,price,vol,free,rate in rows:
            ev,er,n,warm=ema.get(code,(vol,None,0,0.0))
            ev+=(vol-ev)*2/11
            has_turnover=free is not None and free>0 and vol is not None
            if has_turnover:
                tr=min(1,max(0,(rate if rate is not None else vol/free)/100))
                n+=1
                if n<=30:
                    warm+=tr
                    if n==30:er=warm/30
                else:er+=(tr-er)*2/31
            ema[code]=(ev,er,n,warm)
            if day<start:continue
            aw=ev/1000000
            bw=er*free/10000 if has_turnover and er is not None else None
            for sector in {s for s,begin,end in membership[code] if begin<=day<end}|{"ALL"}:
                box=boxes[sector]
                for j,px in enumerate((price,o,h,l)):box[j]+=aw*px
                if bw is not None:
                    for j,px in enumerate((price,o,h,l)):box[4+j]+=bw*px
                    box[8]+=1
        if boxes:
            c.executemany("insert into series values(?,?,?,?)",
                ((s,day,round(v[0],8),round(v[4],8) if v[8] else None) for s,v in boxes.items()))
            c.executemany("insert into candles values(?,?,?,?,?,?,?,?)",
                ((s,day,*(round(x,8) for x in v[1:4]),*(round(x,8) if v[8] else None for x in v[5:8])) for s,v in boxes.items()))
