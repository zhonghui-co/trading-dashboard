"use strict";

const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const {test} = require("node:test");
const {runInNewContext} = require("node:vm");
require("../ui/charts.js");
const source = readFileSync(join(__dirname,"../ui/stock-chart.js"),"utf8");

function fixture() {
  const events = new EventTarget(), canvas = new EventTarget();
  let frame = null, blocked = false, visible = true, disconnected = false;
  const reads = [], labels = [], fills = [];
  const context = {
    setTransform(){}, clearRect(){labels.length = fills.length = 0;},
    setLineDash(){}, beginPath(){}, moveTo(){}, lineTo(){}, stroke(){},
    measureText:s=>({width:s.length*6}),
    fillText:s=>labels.push(s),
    fillRect(){fills.push(this.fillStyle);},
  };
  Object.assign(canvas,{
    getContext:()=>context, getBoundingClientRect:()=>({width:720,height:560,left:0}),
    getClientRects:()=>visible?[{}]:[], closest:()=>null, classList:{contains:()=>false, remove(){}},
    removeAttribute(){}, setAttribute(){}, focus(){}
  });
  events.querySelector=()=>blocked?{}:null;
  const window = {TradeCharts:globalThis.TradeCharts};
  runInNewContext(source, {
    window, document:events, AbortController,
    ResizeObserver:class {observe(){} disconnect(){disconnected=true;}},
    requestAnimationFrame:fn=>{frame=fn;return 1;},cancelAnimationFrame:()=>{frame=null;}
  });
  const days = Array.from({length:120},(_,i)=>new Date(Date.UTC(2026,0,i+1)).toISOString().slice(0,10));
  const market = {regimes:{volume:days.map(()=>"多"),chips:days.map(()=>"空")},marks:{volume:[],chips:[]}};
  const chart = window.createStockChart(canvas,{days,market,mode:"chips"},r=>reads.push(r));
  const bars = days.map((d,i)=>[10,12,9,i%2?11:10,1000+i,10,10]);
  const row = {name:"样本",chart:{bars}};
  for (const key of ["k","d","j","dif","dea","hist","brick","prevBrick","short","long"])
    row.chart[key]=days.map((_,i)=>i/10);
  function flush() {
    const fn=frame;frame=null;
    if (fn) fn();
    return reads.at(-1);
  }
  function left() {
    const event = Object.assign(new Event("keydown",{cancelable:true}),{key:"ArrowLeft"});
    events.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return {chart,days,row,flush,reads,labels,fills,left,canvas,
    block:v=>{blocked=v;},show:v=>{visible=v;},disconnected:()=>disconnected};
}

test("总览默认三副图，各读数取当前光标，切换多选可保留单针和红砖",()=>{
  const {chart,days,row,flush,labels,fills}=fixture();
  chart.update(row);
  assert.equal(flush().count,100);
  for(const value of ["成交量","量 1119 手","KDJ","K 11.90","MACD","DIF 11.900","柱 11.900"])
    assert.ok(labels.includes(value),value);
  assert.ok(fills.includes("#18d4951a"));
  assert.ok(chart.locate(days[100]));
  assert.equal(flush().day,days[100]);
  for(const value of ["量 1100 手","K 10.00","DIF 10.000"]) assert.ok(labels.includes(value),value);
  chart.setStudies(["needle","needle","brick"]);
  flush();
  assert.equal(labels.filter(v=>v==="单针").length,1);
  assert.ok(labels.includes("红砖"));
  assert.ok(labels.some(v=>v.startsWith("砖值 10.00")));
  assert.ok(!labels.includes("MACD"));
  chart.destroy();
});

test("总览真实 K 线不压入停牌线，异步空图、上市首日及错位数据均不残留上只的读数",()=>{
  const {chart,days,row,flush,labels,left}=fixture();
  row.chart.bars[118]=null;
  chart.update(row);
  assert.equal(flush().count,100);
  assert.equal(chart.locate(days[118]),false);
  assert.ok(left());
  assert.equal(flush().last,days[117]);
  chart.update(null);
  assert.equal(flush().bar,null);
  assert.ok(!labels.includes("KDJ"));
  chart.update({name:"错位",chart:{bars:row.chart.bars.slice(1)}});
  assert.equal(flush().count,0);
  chart.update({name:"只有一根",chart:{bars:days.map((_,i)=>i===119?row.chart.bars[i]:null)}});
  assert.equal(flush().count,1);
  assert.equal(flush().changePct,null);
  assert.ok(labels.includes("该区间缺指标"));
  chart.update(row);
  assert.equal(flush().last,days[117]);
  assert.equal(flush().count,100);
  chart.destroy();
});

test("总览隐藏、打开对话框和卸载后均不接管左右键及行情画布",()=>{
  const {chart,row,flush,reads,left,block,show,canvas,disconnected}=fixture();
  chart.update(row);
  flush();
  show(false);
  assert.ok(!left());
  show(true);
  block(true);
  assert.ok(!left());
  block(false);
  assert.ok(left());
  chart.destroy();
  assert.ok(disconnected());
  assert.ok(!left());
  const wheel = Object.assign(new Event("wheel",{cancelable:true}),{deltaY:-50,deltaX:0,clientX:60});
  canvas.dispatchEvent(wheel);
  assert.ok(!wheel.defaultPrevented);
  flush();
  assert.equal(reads.length,1);
});
