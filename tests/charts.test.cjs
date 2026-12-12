"use strict";

// node --test tests/charts.test.cjs — pure local calculations, no server or quotes DB.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { trend } = require("../workbench/assets/domain.js");
require("../ui/charts.js");
const { structure, indexAt } = globalThis.TradeCharts;
const bars = closes => closes.map(v => v == null ? null : [v, v + 1, v - 1, v]);
const rising = [10,11,12,16,12,11,10,8,11,12,13,18,15,14,13,10,13,14,15,25,24,23,22];

test("极值日与确认日各自保留，右侧少一日仍待定", () => {
  const series = bars(rising);
  assert.equal(structure(series, 17).ready, false);
  const confirmed = structure(series, 18);
  assert.equal(confirmed.dir, 1);
  assert.equal(confirmed.turn, 18);
  assert.deepEqual(confirmed.points.map(p => [p.index, p.confirmed, p.type]),
    [[3, 6, "H"], [7, 10, "L"], [11, 14, "H"], [15, 18, "L"]]);
  assert.equal(structure(series).points.length, 5);
  assert.deepEqual(structure(series, 18), structure(series.slice(0, 19)));
  assert.equal(structure(series, 17).points.length, 3);
});

test("两高两低同向才定 N，反向与持平都不延用上升判断", () => {
  assert.equal(structure(bars(rising.map(v => 30 - v)), 18).dir, -1);
  for (const nextLow of [7, 8]) {
    const closes = [...rising];
    closes[15] = nextLow;
    const result = structure(bars(closes), 18);
    assert.equal(result.ready, true);
    assert.equal(result.dir, 0);
  }
});

test("缺失和相同收盘不能产生严格分形，日内影线不参与", () => {
  for (const closes of [[], [2,3,4,9,8,null,7], [2,3,4,9,9,8,7]]) {
    assert.deepEqual(structure(bars(closes)).points, []);
  }
  const series = bars([2,3,4,9,8,7,6]);
  series[2][1] = 1000;
  series[4][2] = 0;
  assert.deepEqual(structure(series).points, [{index: 3, confirmed: 6, type: "H", value: 9}]);
});

test("连续同型只有新的更极端点在确认后可替换前点", () => {
  const series = bars([2,3,4,9,5,5,5,10,5,5,5,8,5,5,5]);
  assert.equal(structure(series, 9).points[0].value, 9);
  assert.deepEqual(structure(series, 10).points, [{index: 7, confirmed: 10, type: "H", value: 10}]);
  assert.deepEqual(structure(series).points, structure(series, 10).points);
});

test("含缺日、同值与不同波长的序列逐日对齐原专业图表引擎", () => {
  for (let seed = 1; seed <= 36; seed++) {
    const closes = Array.from({length: 250}, (_, i) =>
      (seed + i) % 37 === 0 ? null : 100 + Math.floor(Math.sin(i / seed) * 20) + i % 13);
    const series = bars(closes);
    const expected = trend(closes.map(v => [v]), 0);
    for (let t = 0; t < closes.length; t++) {
      const actual = structure(series, t), reference = expected[t];
      assert.equal(actual.dir, reference.n);
      assert.equal(actual.turn, reference.turn);
      assert.deepEqual(actual.points.slice(-4), reference.swings.map(({type, v, pos, confirmed}) =>
        ({type, value: v, index: pos, confirmed})));
    }
  }
});

test("十字线按市场日历定位，缩放后两端保留边界 K", () => {
  for (const [mini, width] of [[true,340], [false,680]]) {
    const canvas = {
      getBoundingClientRect: () => ({left: 80, width}),
      classList: {contains: name => name === "tc-mini" && mini}
    };
    const first = 29, last = 73;
    const step = (width - 5 - (mini ? 43 : 57)) / (last - first + 1);
    const at = clientX => indexAt(canvas, {clientX}, first, last);
    assert.equal(at(80), first);
    assert.equal(at(80 + width), last);
    for (let i = first; i <= last; i++) assert.equal(at(85 + (i - first + .5) * step), i);
  }
});
