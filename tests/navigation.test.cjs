const test = require("node:test");
const assert = require("node:assert/strict");
const { indexDay, search } = require("../ui/terminal-search.js");
const { availability } = require("../ui/navigation.js");

function entries() {
  return indexDay({sectors: [
    {id: "A", name: "IT服务Ⅱ", stocks: [{code: "000158.SZ", name: "常山北明"}]},
    {id: "B", name: "银行", stocks: [
      {code: "601988.SH", name: "中国银行"},
      {code: "601881.SH", name: "中国银河"},
      {code: "600900.SH", name: "长江电力"},
      {code: "600901.SH", name: "长江电力甲"},
      {code: "999999.SZ", name: "*ST厦门", riskName:true},
      {code: "999998.SZ", name: "重庆百货"},
    ]},
  ]});
}

test("定位按当日简称、首字母、交易所及纯代码检索", () => {
  const all = entries();
  for (const query of ["常山北明", "ＣＳＢＭ", "csbm", "000158", "SZ000158", "000158.SZ"]) {
    assert.equal(search(all, query)[0].code, "000158.SZ");
  }
  assert.equal(search(all, "ITFW")[0].sector.id, "A");
  assert.deepEqual(search(all, "zgyh").map(item => item.name), ["中国银河", "中国银行"]);
  assert.deepEqual(search(all, "cjdl").map(item => item.name), ["长江电力", "长江电力甲"]);
  for (const q of ["", "xm", "ST", "厦门", "99999"]) {
    assert.ok(!search(all, q, "B").some(item => item.stock?.riskName));
  }
  for (const q of ["999999", "999999.SZ", "SZ999999"]) {
    assert.equal(search(all, q)[0].name, "*ST厦门");
  }
  assert.equal(search(all, "cqbh")[0].name, "重庆百货");
  assert.equal(search(all, "不存在").length, 0);
  assert.deepEqual(search(all, "", "A").map(item => item.name), ["IT服务Ⅱ", "常山北明"]);
  const old = indexDay({sectors: [{id: "A", name: "原行业", stocks: [{code: "000158.SZ", name: "旧简称"}]}]});
  assert.equal(search(old, "CSBM").length, 0);
  assert.equal(search(old, "jjc")[0].code, "000158.SZ");
});

test("缺少任何一项、正在核验、更新失败或仅有旧归档，都不能切至目标日", () => {
  const snap = { day: "2026-12-04", verified: false };
  const targetDay = "2026-12-07";
  for (const stage of ["empty", "checking", "fetching", "failed", "blocked", "offline", "ready"]) {
    const info = availability({ stage, targetDay, done: 6, total: 6, verifiedDay: snap.day }, snap);
    assert.equal(info.headline, "⚠ 12-07 数据未齐");
    assert.equal(info.canSwitch, false);
    assert.equal(info.provenance, "旧档回放 · 未核验");
  }
  const waiting = availability({ stage: "fetching", running: true, targetDay, done: 4916, total: 5221 }, snap);
  assert.match(waiting.detail, /4,916\/5,221/);
  assert.equal(availability({ stage: "checking", running: true, total: 5221 }, snap).count, "");
  assert.equal(availability({ stage: "blocked", targetDay }, { day: "2025-12-04" }).headline, "⚠ 2026-12-07 数据未齐");
});

test("切换要求目标日已发布且核验通过，保留复盘窗口日期", () => {
  const job = { stage: "ready", targetDay: "2026-12-07", verifiedDay: "2026-12-07", version: "current" };
  const snap = { day: "2026-12-04", verified: true };
  assert.equal(availability(job, snap).canSwitch, true);
  assert.equal(snap.day, "2026-12-04");
  assert.equal(availability({ ...job, running: true }, snap).canSwitch, false);
  assert.equal(availability(job, { ...snap, day: job.targetDay, version: "prior" }).canSwitch, true);
  assert.equal(availability(job, { ...snap, day: job.targetDay, version: "current" }).canSwitch, false);
});
