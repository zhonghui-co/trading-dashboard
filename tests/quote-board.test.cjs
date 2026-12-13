const test = require("node:test");
const assert = require("node:assert/strict");
const board = require("../ui/quote-board.js");

test("20 个交易日变化读取第 21 个日期，不把缺数、零或不同层级拼在一起",()=>{
  const days=Array.from({length:21},(_,i)=>String(i));
  const series=days.map(day=>({day,trend:+day,trendValid:40}));
  const snap={day:"20",days,level:"L1",version:"a",sectors:[{id:"A"}]};
  const result={day:"20",days,level:"L1",feed:"native",version:"a",sectors:{A:series}};
  for (const patch of [{feed:"v6"},{level:"L2"},{version:"b"},{day:"19"},{days:days.slice(0,-1)}])
    assert.throws(()=>board.parseTrends({...result,...patch},snap,"native"));
  board.parseTrends(result,snap,"native");
  assert.equal(snap.sectors[0].trend5,12.5);
  assert.equal(snap.sectors[0].trend20,50);
  assert.equal(board.movement(series.slice(1),20),null);
  series[15].trendValid=0;
  assert.equal(board.movement(series,5),null);
  assert.equal(board.share(0,45),0);
  assert.equal(board.share(0,0),null);
  assert.equal((board.spark(series).match(/M/g)||[]).length,2);
});
test("没有正净入与缺失资金记录分别解释，净额为负时可有正净入前三",()=>{
  const s={stocks:[{flow:-9},{flow:0}],top:null};
  assert.match(board.explain(s,"top",{}),/无正净流入/);
  s.flowIncomplete=true;
  assert.match(board.explain(s,"top",{}),/缺报/);
  s.flowIncomplete=false;
  s.stocks.push({flow:1});
  s.top=100;
  assert.match(board.explain(s,"top",{}),/100.00%/);
});

test("个股市值接近下限时，悬停读数与未舍入的筛选结果一致",()=>{
  assert.equal(board.capText(99.9999),"<100.00 亿");
  assert.equal(board.capText(100),"100.00 亿");
  assert.equal(board.capText(null),"待核");
});

const b1 = {label:"B1", test:x => x.b1};
const leading = {label:"领先", test:x => x.lead};
const cap = {label:"市值达标", cap:true, test:x => Number.isFinite(x.cap) && x.cap >= 100};
const search = {label:"搜索匹配", search:true, test:x => x.found};

test("交集为零时，建议必须在其他全部条件下确实能恢复股票",()=>{
  const rows = [{b1:true,cap:100}, {b1:true,cap:null}, {lead:true,cap:160}];
  const advice = board.emptySelection(rows,[b1,leading,cap]);
  assert.match(advice, /B1 2 家 → 其中领先 0 家.*保留百亿.*移除「领先」可看 1 家/);
  assert.doesNotMatch(advice, /取消「≥100亿」/);
  assert.match(board.emptySelection(rows,[b1,search,cap]), /清空搜索可看 1 家/);
  assert.match(board.emptySelection(rows,[b1,leading,search,cap]), /仅取消一个条件仍无匹配/);
});

test("只有市值筛空时分别列出低于下限和缺值，按未舍入数据判断",()=>{
  const rows = [{b1:true,cap:99.9999}, {b1:true,cap:null}, {cap:120}];
  assert.match(board.emptySelection(rows,[b1,cap]), /低于百亿 1 家.*缺市值 1 家.*取消「≥100亿」可看 2 家/);
  const missing = board.emptySelection([rows[1]],[cap]);
  assert.match(missing,/缺市值 1 家/);
  assert.doesNotMatch(missing,/低于百亿/);
});
