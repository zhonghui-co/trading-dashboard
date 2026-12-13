const {test} = require("node:test");
const assert = require("node:assert/strict");
const {yearStart, replayStart, prepend} = require("../ui/terminal-history.js");

const days = ["2022-12-30", "2023-02-27", "2023-02-28", "2023-03-01", "2024-02-29"];
test("rolling year handles leap day and uses the first available session", () => {
  assert.equal(yearStart(days, "2024-02-29"), 2);
  assert.equal(yearStart(days, "2023-02-27"), 0);
  assert.equal(yearStart([...days, "2025-03-02"], "2025-02-28"), 4);
});
test("replay includes pin, interval and full viewport without looking ahead", () => {
  for (const key of ["historyStart", "start", "pin", "cursor"]) {
    assert.equal(replayStart(days, days[4], {[key]:days[1]}, 2), days[1]);
  }
  assert.equal(replayStart(days, days[4], {viewEnd:days[2]}, 3), days[0]);
  assert.equal(replayStart(days, days[4], {pin:"2026-03-01"}, 2), days[2]);
});

function data(part) {
  const series = {volume:part, chips:part, volumeWhite:part, chipsWhite:part};
  return {
    day:days[4], feed:"native", version:"r", days:part,
    sectors:[{id:"a", ...series}, {id:"b", ...series}],
    market:{...series, regimes:{volume:part, chips:part}, marks:{volume:[part[0]], chips:[]}},
  };
}
test("each earlier session is joined once and sectors are matched by id", () => {
  const current = data(days.slice(2)), older = data(days.slice(0,2));
  older.sectors.reverse()[0].volume = [null, 8];
  assert.equal(prepend(current,older,days), 2);
  assert.deepEqual(current.market.regimes.chips, days);
  assert.deepEqual(current.market.marks.volume, [days[0],days[2]]);
  assert.deepEqual(current.sectors[0].volume, days);
  assert.deepEqual(current.sectors[1].volume, [null,8,...days.slice(2)]);
  assert.throws(() => prepend(current,older,days));
  assert.deepEqual(current.days, days);
});
test("stale or partial responses leave the entire chart unchanged", () => {
  for (const breakPage of [
    p => p.level = "L1", p => p.version = "stale", p => p.days = [days[1],days[1]], p => p.sectors[1].id = "a",
    p => p.market.regimes.volume = [], p => p.sectors[1].chipsWhite = null
  ]) {
    const current = data(days.slice(2)), older = data(days.slice(0,2));
    breakPage(older);
    assert.throws(() => prepend(current,older,days));
    assert.deepEqual(current, data(days.slice(2)));
  }
});
