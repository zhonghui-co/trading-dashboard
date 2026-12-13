const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync} = require("node:child_process");
const {join} = require("node:path");
const {check} = require("../ui/overview-quality.js");

function inputs() {
  const version = "20261211-3edaf725", day = "2026-12-11", start = "2026-11-30";
  const row = {day, listed:3, quotes:2, suspended:1, flows:2, factors:2, benchmarks:32, benchmarkTarget:32};
  const job = {stage:"ready", running:false, targetDay:day, verifiedDay:day, verifiedFrom:"2026-12-03",
    version, sessions:[{...row}]};
  const volume = [[2,3,1,2],[2,4,2,3]];
  const stocks = [{code:"A",close:10,flow:0}, {code:"B",close:12,flow:1}];
  const snap = {day, days:[start,day], version, versions:{stocks:version,volume:version},
    feed:"native", level:"L1", verified:true, partial:false, verifiedSession:row,
    market:{volume}, quoteCoverage:{expected:3,quoted:2,suspended:1,status:"verified",missing:0},
    flowSummary:{flowCount:2}, sectors:[{id:"S", members:3, volume, stocks, flowCount:2}]};
  const interval = {day, start, end:day, version, level:"L1",
    stocks:{A:3,B:null,C:null}, sectors:{S:3}, coverage:{S:{valid:1,members:3}}};
  return [job,snap,interval];
}

test("复盘日核验与可比区间分开，历史缺价不当作当日缺报",()=>{
  const [job,snap,interval] = inputs();
  const state = check(job,snap,interval);
  assert.ok(state.ok);
  assert.deepEqual(state.checks.map(x => x.value),["2/3","1","2/2","2/2","32/32","1/1"]);
  assert.ok(check(job,snap,{...interval,stocks:{A:null,B:null,C:null},sectors:{S:null},
    coverage:{S:{valid:0,members:3}}}).ok);
  assert.equal(check(job,snap,{...interval,end:"2026-12-14"}).ok,false);
  assert.equal(check(job,snap,{...interval,level:"L2"}).ok,false);
  assert.equal(check(job,snap,{...interval,version:"other"}).ok,false);
  assert.equal(check(job,{...snap,feed:"v6"},interval).ok,false);
  assert.equal(check(job,{...snap,verified:false},interval).ok,false);
  assert.equal(check({...job,stage:"offline"},snap,interval).ok,false);
  assert.equal(check({...job,stage:"fetching",running:true},snap,interval).ok,false);
});

test("候选数据独立于前一已发布日，旧版复盘只认随快照发布的明细",()=>{
  const [job,snap,interval] = inputs();
  const pending = {...job,targetDay:"2026-12-14",stage:"blocked",
    sessions:[{...snap.verifiedSession,benchmarks:31}]};
  const state = check(pending,snap,interval);
  assert.ok(state.ok);
  assert.match(state.headline,/2026-12-11/);
  assert.match(state.detail,/2026-12-14.*待核/);
  assert.equal(state.checks.find(v=>v.label==="基准").value,"32/32");
  const missing = {...snap,verifiedSession:null};
  assert.equal(check(pending,missing,interval).ok,false);
  assert.equal(check(job,missing,interval).ok,true);
  const later = {...job,version:"new",verifiedDay:"2026-12-14",targetDay:"2026-12-14"};
  assert.equal(check(later,missing,interval).ok,false);
  assert.equal(check(later,snap,interval).ok,true);
  assert.equal(check({...job,version:"new"},snap,interval).ok,false);
});

test("缺官方基准、复权、资金、停牌或行业证据均关闭相应复盘日的总览",()=>{
  for (const change of [
    ([j])=>{j.sessions[0].benchmarks=31;},
    ([j,s])=>{s.verifiedSession.benchmarks=j.sessions[0].benchmarks=31;},
    ([j,s])=>{s.verifiedSession.factors=j.sessions[0].factors=1;},
    ([j,s])=>{s.verifiedSession.flows=j.sessions[0].flows=1;},
    ([,s])=>{s.quoteCoverage.suspended=0;},
    ([,s])=>{s.quoteCoverage.missing=1;},
    ([,s])=>{s.flowSummary.flowCount=1;},
    ([,s])=>{s.sectors[0].stocks[0].close=null;},
    ([,s])=>{s.sectors[0].stocks[0].flow=null;},
    ([,s])=>{s.market.volume[1]=null;},
    ([,s])=>{s.sectors[0].volume=[];},
    ([,s])=>{s.sectors[0].stocks[1].code="A";},
    ([,,i])=>{delete i.stocks.A;},
    ([,,i])=>{delete i.coverage.S;},
  ]) {
    const values = inputs();
    change(values);
    assert.equal(check(...values).ok,false,String(change));
  }
});

test("固定发布版复验 12 月 7 日一级和 11 日二级，量能与活筹均通过", t=>{
  const data = execFileSync("python3",["-B","-c",`
import json
from app import terminal_api, market_access
from market_pipeline import release_root
from workbench.engine import store
root = release_root("20261211-3edaf725")
if not root:
    print("[]")
    raise SystemExit
with store.pin_release(root):
    job = dict(market_access.bounds(), stage="ready", version=root.name, running=False)
    job.update(targetDay=job["verifiedDay"], sessions=market_access.release_info(root)["verifiedSessions"])
    cases = []
    for day, level in (("2026-12-07","L1"), ("2026-12-11","L2")):
        args = dict(day=[day],feed=["native"],start=["2026-11-30"],end=[day],length=["15"],level=[level])
        cases.append([job,terminal_api.get("/terminal/api/snapshot",args),terminal_api.get("/terminal/api/interval",args)])
    print(json.dumps(cases,ensure_ascii=False))
  `],{cwd:join(__dirname,".."),maxBuffer:16*1024*1024,encoding:"utf8"});
  const cases = JSON.parse(data);
  if (!cases.length) return t.skip("本机未安装 20261211-3edaf725");
  for (const [job,snap,interval] of cases) {
    assert.equal(snap.verifiedSession.day,snap.day);
    for (const mode of ["volume","chips"]) {
      const state = check(job,snap,interval,mode);
      assert.ok(state.ok,JSON.stringify(state));
      assert.equal(state.checks[0].value,snap.level==="L1" ? "5221/5224" : "5220/5224");
      assert.equal(state.checks.at(-1).value,snap.level==="L1" ? "31/31" : "131/131");
    }
  }
});
