"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../ui/charts.js");
const { draw, reading, wheel, drag, zoom } = globalThis.TradeCharts;

function canvas(width = 612, height = 260) {
  const texts = [], rectangles = [], strokes = [], labels = [], lines = [];
  function finite(...coordinates) {
    assert.ok(coordinates.every(Number.isFinite), coordinates.join(","));
  }
  const ctx = {
    setTransform() {}, clearRect() {}, setLineDash() {}, stroke() { strokes.push(this.strokeStyle); }, beginPath() {},
    moveTo(x,y) { finite(x,y); this.start = [x,y]; },
    lineTo(x,y) { finite(x,y); lines.push([this.strokeStyle,...this.start,x,y]); this.start = [x,y]; },
    fillText(label, ...coords) { finite(...coords); texts.push(label); labels.push([label, ...coords]); },
    fillRect(...coords) { finite(...coords); rectangles.push([this.fillStyle, ...coords]); },
    measureText(text) { return { width: text.length * 9 }; },
  };
  return {
    texts, rectangles, strokes, labels, lines,
    getBoundingClientRect: () => ({ width, height, left: 0 }),
    classList: { contains: () => false },
    getContext: () => ctx,
    removeAttribute() {},
    addEventListener(name, fn) { this[name] = fn; }
  };
}

const days = ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"];
const data = {
  bars: [[8,11,7,10,100,9,8], null, [9,13,9,12,40,10,9], [11,13,9,10,25,11,9]],
  short: [20, null, 19.5, 20.01], long: [69.9999, null, 70, 85],
  brick: [8, null, 12, 10], prevBrick: [9, null, 8, 12], redRun: [0, null, 1, 0],
  flags: [256, null, 280, 0], bbi: [null, null, 10, 11],
  ma10: [8, null, 11, 12], ma20: [7, null, 9, 8], ma40: [null, null, 9, 9],
  ma60: [null, null, null, null],
};

test("单针区分副图与选股阈值，砖值方向和首砖各自可见，BBI 与黄线独立", () => {
  assert.match(reading(data, 0, "needle"), /＜70 仅副图/);
  assert.match(reading(data, 2, "needle"), /双达标/);
  assert.doesNotMatch(reading(data, 3, "needle"), /达标|副图/);
  assert.match(reading(data, 2, "brick"), /红1·首砖/);
  assert.match(reading(data, 3, "brick"), /绿砖/);
  assert.match(reading(data, 2, "volume", "zx"), /BBI 10\.00 \+20\.00%.*量 40.*白 10\.00 黄 9\.00/);
  assert.match(reading(data, 0, "kdj", "zx"), /BBI —/);
  assert.equal(reading(data, 1, "brick"), "—");
  assert.doesNotMatch(reading(data, 2, "volume", "ma"), /黄|BBI/);
});

test("主图叠加按光标读数，缺失保持空白，五种副图有限坐标", () => {
  for (const indicator of ["volume", "kdj", "macd", "needle", "brick"]) {
    const frame = canvas();
    draw(frame, {kind: "stock", days, cursor: 2, stock: data, indicator, mainLine: "ma"});
    assert.ok(frame.texts.includes("MA10 11.00"));
    assert.ok(frame.texts.includes("MA60 —"));
    if (indicator === "needle") assert.ok(frame.texts.includes("选 ≥70"));
    if (indicator === "brick") assert.ok(frame.texts.includes("红1·首砖"));
  }
});

test("全屏个股五种副图按选择顺序排列，各读同一根 K，日期和十字线只画一次", () => {
  const stock = {...data, k:[40,null,41,42], d:[38,null,39,40], j:[44,null,45,46],
    dif:[0,null,.253,.274], dea:[0,null,.211,.202], hist:[0,null,.084,.144]};
  const indicators = ["needle","kdj","volume","brick","macd","volume","wrong"];
  const titles = ["单针","KDJ","成交量","红砖","MACD"];
  for (const [width,height] of [[640,480],[710,600]]) {
    const frame = canvas(width,height);
    draw(frame,{kind:"stock",days,stock,indicators,cursor:2,compact:true,mainLine:"ma"});
    const heads = frame.labels.filter(([text])=>titles.includes(text));
    assert.deepEqual(heads.map(([text])=>text),titles);
    assert.ok(heads[0][2] > height * .4);
    for (let i=1; i<heads.length; i++) assert.ok(heads[i][2] - heads[i-1][2] >= 40);
    for (const text of ["短 19.5 长 70.0 双达标","J 45.00","量 40 手","砖值 12.00 红1·首砖","柱 0.084"]) {
      assert.ok(frame.texts.includes(text),text);
    }
    const cross = frame.lines.filter(([color])=>color==="#b8c9d6");
    const mid = 5+(width-62)/2;
    assert.deepEqual(cross,[["#b8c9d6",mid,27,mid,height-18]]);
    assert.equal(frame.texts.filter(text=>text==="01-03").length,1);
  }
});

test("缺日不借用前后读数，缺指标保留副图标题，多图缩略窗仍按单项选择", () => {
  const indicators = ["volume","kdj","brick"];
  const options = {kind:"stock",days,stock:data,indicators,cursor:1,indicator:"needle"};
  const frame = canvas(620,510);
  draw(frame,options);
  assert.ok(frame.texts.includes("KDJ") && frame.texts.includes("该区间缺指标"));
  assert.ok(frame.texts.filter(text=>text==="—").length >= 2);
  assert.ok(!frame.texts.some(text=>text.includes("绿砖")));
  const mini = canvas();
  draw(mini,{...options,mini:true});
  assert.ok(mini.texts.includes("选 ≥70"));
  assert.ok(!mini.texts.includes("量 / 手"));
  const none = canvas();
  draw(none,{...options,indicators:[]});
  assert.ok(!none.texts.includes("选 ≥70"));
});

test("黄白线与 BBI 共用价格轴，副图独立切换，BBI 超出最高价仍可见", () => {
  for (const indicator of ["volume","macd","needle"]) {
    const frame = canvas();
    const stock = {...data, bbi:[null,null,98,100]};
    draw(frame, {kind:"stock", stock, days, cursor:2, indicator, mainLine:"zx"});
    for (const color of ["#f8fafc","#facc15","#c4b5fd"]) assert.ok(frame.strokes.includes(color));
    assert.ok(frame.texts.some(t=>Number(t)>100));
    assert.ok(!frame.texts.includes("MA10 11.00"));
  }
});

test("四条定式按日亮起，DD 风险独立，同日多项、首砖与分母缺失", () => {
  const stock = {...data, flags:[256,null,2|64|8|16|128,0], signalReady:["B1","B2"]};
  const render = cursor => {
    const frame = canvas();
    draw(frame, {kind:"stock", stock, days, cursor, showSignals:true});
    return frame;
  };
  const multi = render(2);
  for (const name of ["B1","B2","单针","首砖"]) assert.ok(multi.texts.includes(name+" ◆"));
  assert.match(multi.title,/归档原始信号/);
  assert.match(multi.title,/B1·B2·单针·首砖.*风险 DD/);
  assert.match(multi.title,/DD 风险/);
  assert.match(multi.title,/短端≤20/);
  assert.ok(render(0).texts.includes("单针 ·"),"仅副图单针没有选股标记");
  const latest = render(3);
  assert.match(latest.title,/复盘日选股口径/);
  assert.ok(latest.texts.includes("B1 ·"));
  assert.ok(latest.texts.includes("首砖 —"));
  assert.ok(render(1).texts.includes("B2 —"));
});

test("停用 B3 后旧图参数不再推断 B2 次日的信号，其他定式开关正常", () => {
  const stock = {bars:[[10,12,9,12,40,10,9],[12,13,12,13,40,12,9]], flags:[64,0]};
  for (const showSignals of [true,false]) {
    for (const cursor of [0,1]) {
      const frame = canvas();
      draw(frame, {kind:"stock", stock, days:days.slice(0,2), cursor, showSignals, showB3:true});
      assert.doesNotMatch(frame.texts.join(" ") + frame.title, /B3/);
      assert.equal(frame.texts.includes("B2 ◆"),showSignals && cursor===0);
    }
  }
});

test("行业净额看选中日，确认为零和缺口分开", () => {
  for (const [cursor, value] of [[0, "—"], [1, "0.00"], [2, "-8.29"], [3, "+3.48"]]) {
    const frame = canvas(514, 121);
    draw(frame, {kind: "sector", days, cursor, bars: data.bars, flow: [null, 0, -8.29, 3.48]});
    assert.ok(frame.texts.includes("净额 / 亿"));
    assert.ok(frame.texts.includes(value));
  }
});

test("以鼠标所在 K 缩放，横向平移约束在日历内", () => {
  const frame = canvas(562), moves = [];
  const view = { first: 120, last: 219, span: 100, total: 250 };
  wheel(frame, () => view, (...args) => moves.push(args));
  const send = (x, y, extra = {}) => frame.wheel({ deltaX: x, deltaY: y, deltaMode: 0, clientX: 257,
    timeStamp: 123.2, preventDefault() {}, ...extra });
  send(0, 60);
  assert.deepEqual(moves.pop(), [120, 229, 170]);
  send(0, -30);
  assert.equal(moves.length, 0);
  send(0, -30);
  assert.deepEqual(moves.pop(), [83, 211, 170]);
  send(0, -60, {shiftKey: true});
  assert.deepEqual(moves.pop(), [100, 213, 164]);
  send(400, 0);
  assert.deepEqual(moves.pop(), [100, 249, 200]);
  send(0, 60, {ctrlKey: true});
  assert.equal(moves.length, 0);
});

test("键盘和滚轮缩放都锚定光标，缩放按 1.2 倍累积，保留 10 和 250 根边界", () => {
  const view = {first:120,last:219,span:100,total:300};
  const frame = canvas(562), moves = [];
  const move = (...args)=>moves.push(args);
  wheel(frame,()=>view,move);
  const send = deltaY=>frame.wheel({deltaX:0,deltaY,clientX:257,timeStamp:100,preventDefault(){}});
  send(-44);
  assert.equal(moves.length,0);
  send(-1);
  zoom(view,move,170,-1);
  assert.deepEqual(moves.splice(0),[[83,211,170],[83,211,170]]);
  zoom(view,move,170,1);
  assert.deepEqual(moves.pop(),[120,229,170]);
  send(90);
  assert.deepEqual(moves.pop(),[144,241,170]);
  zoom({...view,first:210,span:10},move,215,-1);
  assert.deepEqual(moves.pop(),[10,219,215]);
  zoom({...view,first:0,last:249,span:250},move,80,1);
  assert.deepEqual(moves.pop(),[250,249,80]);
});

test("压紧缺日后以有效 K 数缩放，滚轮和键盘返回相同的日历锚点", () => {
  const compactBars = Array.from({length:200},(_,i)=>i>=50 && i<=52 ? null : [1,2,1,2]);
  const view = {first:10,last:112,span:103,total:200,compactBars};
  const frame = canvas(562), moves = [];
  const move = (...args)=>moves.push(args);
  wheel(frame,()=>view,move);
  frame.wheel({deltaX:0,deltaY:-45,clientX:257,timeStamp:100,preventDefault(){}});
  zoom(view,move,63,-1);
  zoom(view,move,63,1);
  assert.deepEqual(moves,[[86,104,63],[86,104,63],[123,122,63]]);
});

function dragFixture() {
  const frame = canvas(562); // 500 chart pixels for 100 candles.
  const moves = [], classes = new Set();
  let captured;
  frame.classList = {contains: key => classes.has(key), add: key => classes.add(key), remove: key => classes.delete(key)};
  frame.setPointerCapture = id => { captured = id; };
  frame.hasPointerCapture = id => id === captured;
  frame.releasePointerCapture = () => { captured = undefined; };
  const view = {first: 120, last: 219, span: 100, total: 250, days: []};
  drag(frame, () => view, (size, end, anchor) => {
    moves.push([size, end, anchor]);
    Object.assign(view, {first: end - size + 1, last: end, span: size});
  });
  function send(type, x, options) {
    let stopped = false;
    frame[type]({pointerId: 1, button: 0, buttons: 1, detail: 1, clientX: x,
      stopImmediatePropagation() {stopped = true;}, ...options});
    return stopped;
  }
  return {frame, moves, send, view};
}

test("按住 K 线向右拖看更早交易日，累积不足一根的位移，触边后可立即反向", () => {
  const {send, frame, moves} = dragFixture();
  send("pointerdown", 257);
  assert.equal(frame.hasPointerCapture(1), true);
  assert.equal(send("pointermove", 310), true);
  assert.deepEqual(moves.pop(), [100,209,170]);
  assert.equal(frame.classList.contains("tc-dragging"), true);
  send("pointermove", 312);
  assert.deepEqual(moves.pop(), [100,208,170]);
  send("pointermove", 1200);
  assert.deepEqual(moves.pop(), [100,99,99]);
  send("pointermove", 1195);
  assert.deepEqual(moves.pop(), [100,100,100]);
  send("pointermove", -100);
  assert.deepEqual(moves.pop(), [100,249,150]);
  send("pointermove", -95);
  assert.deepEqual(moves.pop(), [100,248,149]);
  send("pointerup", -95);
  assert.equal(frame.hasPointerCapture(1), false);
  assert.equal(frame.classList.contains("tc-dragging"), false);
  assert.equal(send("click", -95), true);
  assert.equal(send("dblclick", -95), true);
  assert.equal(send("pointermove", 230), false);
  assert.equal(moves.length, 0);
});

test("小幅抖动仍可点选、双击，右键和其他指针不平移", () => {
  const {send, frame, moves} = dragFixture();
  send("pointerdown", 200, {button: 2});
  assert.equal(frame.hasPointerCapture(1), false);
  send("pointerdown", 200);
  send("pointermove", 255, {pointerId: 2});
  assert.equal(send("pointermove", 203), false);
  send("pointerup", 203);
  assert.equal(send("click", 203), false);
  assert.equal(send("dblclick", 203), false);
  assert.equal(moves.length, 0);
});

test("取消拖动、失去捕获、松开鼠标或加载新年度后，旧拖动不能移动新图窗", () => {
  const pending = dragFixture();
  pending.send("pointerdown", 255);
  pending.view.days = [];
  pending.send("pointerup", 255);
  assert.equal(pending.send("click", 255), true);
  for (const cancel of ["pointercancel", "lostpointercapture", "released", "year"]) {
    const {send, frame, moves, view} = dragFixture();
    send("pointerdown", 255);
    send("pointermove", 305);
    if (cancel === "year") view.days = [];
    else if (cancel === "released") send("pointermove", 335, {buttons: 0});
    else send(cancel, 335);
    send("pointermove", 355);
    assert.equal(moves.length, 1);
    assert.equal(frame.hasPointerCapture(1), false);
    send("pointerdown", 257);
    send("pointerup", 257);
    assert.equal(send("click", 257), false);
  }
});

test("全 A 背景和转向标记按归档日同步，压紧缺 K 不把空日挪到前根", () => {
  const regimes = ["多","空","空","多"];
  const marks = [{day:days[1],type:"空"}, {day:days[3],type:"多"}];
  const drawMarket = (opts) => {
    const target=canvas();
    draw(target,{days, bars:data.bars, regimes, marks, showStructure:false, ...opts});
    return target;
  };
  for (const opts of [{kind:"market"}, {kind:"sector"}, {kind:"stock",stock:data},
     {kind:"sector",peer:data.bars,compareBase:0}, {kind:"sector",mini:true}]) {
    const rendered=drawMarket(opts);
    assert.equal(rendered.texts.filter(t=>t==="▲").length,1,"窗口第一根不得因多头底色自动补转多");
    assert.equal(rendered.texts.filter(t=>t==="▼").length,1);
    assert.ok(rendered.rectangles.some(r=>r[0]==="#ff64641b"));
    assert.ok(rendered.rectangles.some(r=>r[0]==="#18d4951a"));
    if(opts.mini) assert.ok(!rendered.texts.includes("多"));
  }
  for (const opts of [{compact:true}, {mini:true}]) {
    const rendered=drawMarket({kind:"stock",stock:data,...opts});
    assert.ok(rendered.texts.includes("▲"));
    assert.ok(!rendered.texts.includes("▼"));
    const fills=rendered.rectangles.filter(r=>["#ff64641b","#18d4951a"].includes(r[0]));
    assert.equal(fills.length,3);
    assert.ok(Math.abs(fills[0][3]-fills[1][3])<0.1);
  }
  const unknown=drawMarket({kind:"sector",regimes:[null,null,null,null]});
  assert.ok(!unknown.texts.some(t=>["▲","▼"].includes(t)));
});
