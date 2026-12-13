"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../ui/charts.js");
const {draw, stockGap, stockWindow, indexAt, gapText, step} = globalThis.TradeCharts;

function surface() {
  const rects = [];
  const ctx = {
    setTransform(){}, clearRect(){}, setLineDash(){}, beginPath(){}, stroke(){},
    moveTo(){}, lineTo(){}, fillText(){},
    fillRect(x,y,w,h) { rects.push({x,y,w,h,color:this.fillStyle}); },
    measureText: s => ({width:s.length*8}),
  };
  return {
    getContext:()=>ctx, getBoundingClientRect:()=>({width:562,height:240,left:0}),
    removeAttribute(){}, classList:{contains:()=>false},
    guides:()=>rects.filter(r=>r.color==="#94a3b8" && r.h===1.6),
    rects
  };
}

test("对比补位只使用前收，上市前、末端、整日缺数据与真实一字 K 不画灰线", () => {
  const flat = [8,8,8,8,99];
  const bars = [null,flat,null,null,[12,14,11,13,20],null];
  const days = bars.map((_,i)=>"2026-01-0"+(i+1));
  const market = days.map(()=>flat);
  const original = JSON.stringify(bars);
  assert.deepEqual(stockGap(bars,2,market),{before:1,after:4,price:8});
  for (const i of [0,1,4,5]) assert.equal(stockGap(bars,i,market),null);
  assert.match(gapText(bars,days,4),/此前缺 2 日/);
  market[3] = null;
  assert.equal(stockGap(bars,3,market),null);
  const c = surface();
  draw(c,{kind:"stock",stock:{bars},days,market,cursor:2});
  assert.match(c.title,/无日线.*01-02 收盘 8\.00/);
  const guides = c.guides();
  assert.equal(guides.length,1);
  assert.equal(guides[0].x + guides[0].w / 2,5 + 2.5 * (500/6));
  const flatBody = c.rects.find(r=>r.h===1.2);
  assert.ok(Math.abs(guides[0].y + .8 - flatBody.y) < 1e-6);
  assert.equal(JSON.stringify(bars),original);
  const compact=surface();
  draw(compact,{kind:"stock",stock:{bars},days,compact:true,market,cursor:4});
  assert.equal(compact.guides().length,0);
  assert.match(compact.title,/此前缺 2 日/);
  assert.equal(JSON.stringify(bars),original);
});

test("单图按有效日线拾取和移动，保持市场日历索引，不影响其他图", () => {
  const c = surface();
  const bars = Array.from({length:22},(_,i)=>i<3 || i===8 || i===9 ? null : [1,2,1,2]);
  assert.equal(stockWindow(bars,0,1),null);
  assert.equal(stockWindow(bars,8,9),null);
  assert.equal(stockWindow(bars,3,14).count,10);
  assert.equal(indexAt(c,{clientX:279},3,14,bars),10);
  assert.equal(indexAt(c,{clientX:279},3,14),9);
  let recorded;
  const move=(...v)=>{recorded=v;};
  const view={first:3,last:14,span:12,total:22,compactBars:bars};
  step(view,move,7,1);
  assert.deepEqual(recorded,[12,15,10]);
  step({...view,compactBars:null},move,7,1);
  assert.deepEqual(recorded,[12,15,8]);
});

test("压紧单图平移按真实 K 线计数，250 根跨缺日或不足 10 根均不改变根数", () => {
  const bars = Array.from({length:400},(_,i)=>i === 98 ? null : [1,2,1,2]);
  for (const [first,last] of [[40,290],[93,99],[97,97]]) {
    const before = stockWindow(bars,first,last);
    const view = {first,last,span:Math.min(250,last-first+1),total:bars.length,compactBars:bars};
    let next;
    step(view,(width,end)=>{next = stockWindow(bars,end-width+1,end);},last,1);
    assert.equal(next.count,before.count);
    assert.equal(next.end,before.end+1);
  }
});
