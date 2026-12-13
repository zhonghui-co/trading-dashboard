"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../ui/charts.js");
const { draw, reading, wheel, timeline } = globalThis.TradeCharts;

function canvas(width = 612, height = 260) {
  const texts = [], rectangles = [];
  function finite(...coordinates) {
    assert.ok(coordinates.every(Number.isFinite), coordinates.join(","));
  }
  const ctx = {
    setTransform() {}, clearRect() {}, setLineDash() {}, stroke() {}, beginPath() {},
    moveTo: finite, lineTo: finite,
    fillText(label, ...coords) { finite(...coords); texts.push(label); },
    fillRect(...coords) { finite(...coords); rectangles.push([this.fillStyle, ...coords]); },
    measureText(text) { return { width: text.length * 9 }; },
  };
  return {
    texts, rectangles,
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
  assert.match(reading(data, 2, "bbi"), /BBI 10\.00 \+20\.00%.*黄 9\.00/);
  assert.equal(reading(data, 1, "brick"), "—");
  assert.doesNotMatch(reading(data, 2, "bbi", "ma"), /黄/);
});

test("主图叠加按光标读数，缺失保持空白，六种副图有限坐标", () => {
  for (const indicator of ["volume", "kdj", "macd", "needle", "brick", "bbi"]) {
    const frame = canvas();
    draw(frame, {kind: "stock", days, cursor: 2, stock: data, indicator, mainLine: "ma"});
    assert.ok(frame.texts.includes("MA10 11.00"));
    assert.ok(frame.texts.includes("MA60 —"));
    if (indicator === "bbi") assert.ok(frame.texts.includes("线上"));
    if (indicator === "needle") assert.ok(frame.texts.includes("选 ≥70"));
    if (indicator === "brick") assert.ok(frame.texts.includes("红1·首砖"));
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

test("拖动时间轴、拉左边界、双击还原及键盘操作", () => {
  const slots = Array.from({length: 250}, (_, i) => String(i));
  const host = {
    firstElementChild: {style: {}}, setAttribute(name, value) {this[name] = value;},
    setPointerCapture() {}, hasPointerCapture: () => true, getBoundingClientRect: () => ({left: 0, width: 250}),
  };
  const moves = [];
  timeline(host, slots, 150, 249, (...args) => moves.push(args));
  assert.equal(host.firstElementChild.style.width, "40%");
  assert.equal(host.firstElementChild.style.left, "60%");
  host.onpointerdown({button: 0, clientX: 160, target: {dataset: {}}});
  host.onpointermove({clientX: 70});
  assert.deepEqual(moves.pop(), [100, 159]);
  host.onpointerdown({button: 0, clientX: 150, target: {dataset: {edge: "left"}}});
  host.onpointermove({clientX: 40});
  assert.deepEqual(moves.pop(), [210, 249]);
  host.onkeydown({key: "Home", preventDefault() {}, stopPropagation() {}});
  assert.deepEqual(moves.pop(), [100, 99]);
  host.ondblclick();
  assert.deepEqual(moves.pop(), [100, 249]);
});
