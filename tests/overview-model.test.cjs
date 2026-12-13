const test = require("node:test");
const assert = require("node:assert/strict");
const {build, screen} = require("../ui/overview-model.js");

const dates = ["2026-11-30", "2026-12-04", "2026-12-07"];
const interval = {start:dates[0], end:dates[2]};
const bar = close => [close, close, close, close];
function sample(values, gains) {
  return {
    day: dates[2], days: dates, market: {volume:values.map(bar)},
    sectors: gains.map((gain,i) => ({
      id:"S"+i, gain, price:-1.2, trend5:3.08, stocks:[],
    })),
  };
}

test("按活跃市值排序和分组，股价等权、缺失、持平保留各自含义", () => {
  const snap = sample([100,98,90], [null, -10, -2, 0, 9, -23, 12]);
  snap.sectors.push({id:"UNCLASSIFIED", gain:99, stocks:[]});
  const {market,rows,bands} = build(snap, interval, "volume");
  assert.equal(market.close,90);
  assert.equal(market.d1.toFixed(2),"-8.16");
  assert.equal(market.gain.toFixed(2),"-10.00");
  assert.deepEqual(rows.map(s => s.gain),[12,9,0,-2,-10,-23,null]);
  assert.deepEqual(rows.map(s => s.band),["counter","counter","flat","resist","lag","lag","missing"]);
  assert.deepEqual(Object.fromEntries(bands.map(b => [b.id,b.count])),
    {all:7,counter:2,flat:1,resist:1,lag:2,missing:1});
  assert.equal(rows[0].price,-1.2);
  assert.equal(rows[0].trend5,3.08);
  assert.equal(snap.sectors[0].gain,null);
  assert.equal(snap.sectors[6].band,undefined);
});

test("统计截止日与复盘日独立，活筹、市场涨、市场持平和缺端点分开计算", () => {
  const snap = sample([100,100,90], [11,10,4,0,-1]);
  const earlier = {start:dates[0], end:dates[1]};
  snap.market.chips = [100,110,88].map(bar);
  const active = build(snap, earlier, "chips");
  assert.equal(active.market.close,88);
  assert.equal(active.market.d1.toFixed(2),"-20.00");
  assert.equal(active.market.gain.toFixed(2),"10.00");
  assert.deepEqual(active.rows.map(s => s.band),["lead","follow","follow","flat","opposite"]);
  assert.deepEqual(build(snap,earlier,"volume").rows.map(s => s.band),["rise","rise","rise","flat","fall"]);
  snap.market.chips[1] = null;
  const missing = build(snap, earlier, "chips");
  assert.deepEqual(missing.market,{close:88,d1:null,gain:null});
  assert.deepEqual(missing.bands.map(b => b.id),["all","missing"]);
});

test("剔除风险警示后，市值、定式、双线和超额取交集，按原区间涨幅排序", () => {
  const snap = sample([100,97,93], [-11.18]);
  const common = {signals:["B1"],signalReady:["B1","单针"],white:5,yellow:4,cap:100,excess:1};
  snap.sectors[0].stocks = [
    {...common,code:"A",ret:-4,industryRank:3,signals:["B1","单针"]},
    {...common,code:"B",ret:2,industryRank:2,cap:99.9999},
    {...common,code:"C",ret:4,industryRank:1,riskName:true},
    {...common,code:"D",ret:-5,industryRank:4,excess:0,white:4},
    {...common,code:"E",ret:null,excess:null,cap:null},
  ];
  const [row] = build(snap, interval, "volume").rows;
  assert.deepEqual(row.eligible.map(x => x.code),["B","A","D","E"]);
  const {stocks,counts,missing} = screen(row,["cap","B1","领先","白>黄","单针"]);
  assert.deepEqual(stocks.map(x => [x.code,x.industryRank]),[["A",3]]);
  assert.deepEqual(counts,{B1:4,B2:0,"单针":1,"首砖":0,"白>黄":3,"领先":2,cap:2});
  assert.equal(missing.cap,0);
  assert.equal(screen(row,["B1","cap"]).stocks.length,2);
  assert.equal(screen(row,["B1"]).stocks.length,4);
  assert.equal(snap.sectors[0].stocks[0].code,"A");
});

test("每个条件的缺项只计入通过其余已选条件的股票，预热不足区别于已判未命中", () => {
  const eligible = [
    {signals:[],signalReady:[],cap:101,white:null,yellow:4},
    {signals:[],signalReady:["B1"],cap:105},
    {signals:["B1"],signalReady:["B1"],cap:null,white:5,yellow:4},
    {signals:["B1"],signalReady:["B1"],cap:105,white:5,yellow:null},
    {signals:null,signalReady:null,cap:null},
  ];
  const all = screen({eligible});
  assert.equal(all.missing.B1,2);
  assert.equal(all.missing.cap,2);
  assert.equal(all.valid.cap,3);
  assert.equal(all.valid["领先"],0);
  assert.equal(all.valid["白>黄"],1);
  assert.equal(all.valid.B1,3);
  const selected = screen({eligible},["B1","cap"]);
  assert.equal(selected.stocks.length,1);
  assert.equal(selected.missing.B1,1);
  assert.equal(selected.missing.cap,1);
  assert.equal(selected.missing["白>黄"],1);
  assert.equal(selected.missing["领先"],1);
  assert.deepEqual(selected.counts,all.counts);
  assert.deepEqual(selected.unknown,[]);
  assert.equal(selected.before.cap,2);
  const noCap=screen({eligible:eligible.slice(0,3)},["B1","cap"]);
  assert.equal(noCap.stocks.length,0);
  assert.deepEqual(noCap.unknown,["cap"]);
  assert.equal(noCap.before.cap,1);
});
