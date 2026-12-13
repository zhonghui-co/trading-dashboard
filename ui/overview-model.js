// Share the terminal's dated sector and stock calculations. Sorting and
// screening a copy keeps the underlying charts and original ranks untouched.
(function (root) {
  "use strict";
  const finite = Number.isFinite;
  const names = {
    all: "全部", counter: "逆势上行", resist: "回落较少", lead: "同涨领先",
    follow: "同涨未领先", rise: "市场平 · 行业涨", flat: "行业持平",
    lag: "未跑赢全 A", opposite: "逆势下行", fall: "市场平 · 行业跌", missing: "缺少数据",
  };

  // Match the six-decimal comparisons in app/strength.py, including ties.
  function classify(market, sector) {
    if (!finite(market) || !finite(sector)) return "missing";
    const m = Number(market.toFixed(6)), s = Number(sector.toFixed(6));
    if (s === 0) return "flat";
    if (m === 0) return s > 0 ? "rise" : "fall";
    if (m > 0) return s < 0 ? "opposite" : s > m ? "lead" : "follow";
    return s > 0 ? "counter" : s > m ? "resist" : "lag";
  }

  const descending = (field, key) => (a, b) => {
    const x = a[field], y = b[field];
    const order = finite(x) && finite(y) ? y - x : Number(finite(y)) - Number(finite(x));
    return order || a[key].localeCompare(b[key]);
  };
  function build(snap, interval, mode) {
    const bars = snap.market[mode];
    const today = snap.days.indexOf(snap.day);
    const close = i => {
      const value = bars?.[i]?.[3];
      return finite(value) && value > 0 ? value : null;
    };
    const change = (a, b) => {
      const start = close(a), end = close(b);
      return a <= b && b <= today && start && end ? 100 * (end / start - 1) : null;
    };
    const market = {
      close: close(today),
      d1: change(today - 1, today),
      gain: change(snap.days.indexOf(interval.start), snap.days.indexOf(interval.end)),
    };
    const counts = {all: 0};
    const rows = [];
    for (const s of snap.sectors) {
      if (s.id === "UNCLASSIFIED") continue;
      const band = classify(market.gain, s.gain);
      const eligible = s.stocks.filter(x => !x.riskName).sort(descending("ret", "code"));
      rows.push({...s, band, eligible});
      counts[band] = (counts[band] || 0) + 1;
      counts.all++;
    }
    const bands = Object.keys(names).filter(id => id === "all" || counts[id])
      .map(id => ({id, name: names[id], count: counts[id]}));
    return {market, rows: rows.sort(descending("gain", "id")), bands};
  }

  const patterns = ["B1", "B2", "单针", "首砖"];
  const keys = [...patterns, "白>黄", "领先", "cap"];
  const zeros = () => Object.fromEntries(keys.map(key => [key, 0]));
  // A missing input or a signal still warming up is distinct from a miss.
  function readings(x) {
    const result = {
      "白>黄": finite(x.white) && finite(x.yellow) ? x.white > x.yellow : null,
      "领先": finite(x.excess) ? x.excess > 0 : null,
      cap: finite(x.cap) ? x.cap >= 100 : null,
    };
    for (const key of patterns) {
      result[key] = x.signals?.includes(key) ? true :
        x.signals && x.signalReady?.includes(key) ? false : null;
    }
    return result;
  }

  function screen(row, filters = []) {
    const selected = new Set(filters);
    const stocks = [], counts = zeros(), missing = zeros(), valid = zeros(), before = zeros();
    for (const x of row.eligible) {
      const test = readings(x);
      let excluded = 0;
      for (const key of selected) if (test[key] !== true) excluded++;
      if (!excluded) stocks.push(x);
      for (const key of keys) {
        if (test[key] !== null) valid[key]++;
        if (test[key] === true) counts[key]++;
        // A conditional count is meaningful only where every other filter passed.
        if (excluded === Number(selected.has(key) && test[key] !== true)) {
          before[key]++;
          if (test[key] === null) missing[key]++;
        }
      }
    }
    const unknown=filters.filter(k=>!valid[k] || (before[k]>0 && missing[k]===before[k]));
    return {stocks, counts, missing, valid, before, unknown};
  }

  const api = {build, screen};
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.OverviewModel = api;
})(globalThis);
