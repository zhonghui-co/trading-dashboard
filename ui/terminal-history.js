// Keep chart windows on the published calendar. A market year is a calendar
// interval, not a fixed count of sessions.
(() => {
  "use strict";
  const modes = ["volume", "chips"];
  const fields = modes.flatMap(k => [k, k + "White"]);
  function yearStart(days, day) {
    const md = day.slice(5);
    const lower = (Number(day.slice(0, 4)) - 1) + "-" + (md === "02-29" ? "02-28" : md);
    return days.findIndex(d => d >= lower);
  }

  function replayStart(days, day, target, span) {
    const latest = days.indexOf(day);
    let earliest = yearStart(days, day);
    for (const value of [target.historyStart, target.start, target.pin, target.cursor]) {
      const i = days.indexOf(value);
      if (i >= 0 && i <= latest) earliest = Math.min(earliest, i);
    }
    const right = days.indexOf(target.viewEnd);
    if (right >= 0 && right <= latest) earliest = Math.min(earliest, Math.max(0, right - span + 1));
    return days[earliest];
  }

  // Preflight the entire response before mutating a live snapshot. A failed
  // fetch must never shift just one of the charts or consume a year.
  function prepend(snapshot, page, calendar) {
    const before = snapshot.days[0];
    const expected = calendar.slice(yearStart(calendar, before), calendar.indexOf(before));
    const n = expected.length;
    const ok = (array, length) => Array.isArray(array) && array.length === length;
    if (page?.day !== snapshot.day || page.feed !== snapshot.feed || page.version !== snapshot.version ||
        (page.level || "L2") !== (snapshot.level || "L2") ||
        !n || !ok(page.days, n) || page.days.some((d,i) => d !== expected[i]) ||
        !ok(page.sectors,snapshot.sectors.length)) {
      throw Error("历史版本或交易日不一致，已保留原图。");
    }
    const earlier = new Map(page.sectors.map(s => [s.id, s]));
    const pairs = [[snapshot.market, page.market], ...snapshot.sectors.map(s => [s,earlier.get(s.id)])];
    if (pairs.some(([,source]) => fields.some(k => !ok(source?.[k], n))) ||
        modes.some(k => !ok(page.market.regimes?.[k], n) || !Array.isArray(page.market.marks?.[k]))) {
      throw Error("历史图表序列不完整，已保留原图。");
    }
    for (const [dest, source] of pairs) {
      for (const key of fields) dest[key] = source[key].concat(dest[key]);
    }
    for (const mode of modes) {
      for (const key of ["regimes", "marks"]) {
        snapshot.market[key][mode] = page.market[key][mode].concat(snapshot.market[key][mode]);
      }
    }
    snapshot.days = page.days.concat(snapshot.days);
    return n;
  }

  function calendarPicker({calendar, goDay, current, asOf, setReplayDay}) {
    const $ = id => document.getElementById(id);
    const dialog = $("dateDialog"), trigger = $("locateDay"), input = $("jump");
    const message = $("jumpMessage"), grid = $("dateDays");
    const {days, latest, latestQuoted} = calendar;
    const available = new Set(days), partial = new Set(calendar.partialDays);
    const monthOf = d => Number(d.slice(0,4)) * 12 + Number(d.slice(5,7)) - 1;
    const start = monthOf(days[0]), end = monthOf(latest);
    const arrows = dialog.querySelectorAll("[data-month]");
    let month;
    function render(index) {
      month = Math.min(end, Math.max(start, index));
      const year = Math.floor(month / 12), m = month % 12;
      const stamp = year + "-" + String(m + 1).padStart(2, "0");
      $("dateMonth").textContent = year + " 年 " + (m + 1) + " 月";
      for (const arrow of arrows) {
        const step = Number(arrow.dataset.month);
        arrow.disabled = Math.abs(step) === 12
          ? year === Math.floor((step < 0 ? start : end) / 12)
          : month === (step < 0 ? start : end);
      }
      const count = new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
      const offset = (new Date(Date.UTC(year, m, 1)).getUTCDay() + 6) % 7;
      const selected = current();
      const cells = [];
      for (let n = 1; n <= count; n++) {
        const d = stamp + "-" + String(n).padStart(2, "0");
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = n;
        b.dataset.date = d;
        b.disabled = !available.has(d);
        if (n === 1) b.style.gridColumnStart = offset + 1;
        if (selected === d) b.setAttribute("aria-current", "date");
        if (partial.has(d)) b.className = "aggregate";
        b.title = d + (b.disabled ? " · 休市或未发布" : partial.has(d) ? " · 仅聚合" : "");
        b.setAttribute("aria-label", b.title);
        cells.push(b);
      }
      grid.replaceChildren(...cells);
      $("dateLegend").querySelector("span").hidden = !grid.querySelector(".aggregate");
    }
    function choose(raw, replay = false) {
      const d = raw.trim().replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        message.textContent = "请输入 YYYYMMDD 或 YYYY-MM-DD";
        input.select();
        return;
      }
      if (!available.has(d)) {
        const previous = days.findLast(v => v < d);
        message.textContent = "无该日归档。" + (previous ? "上一个交易日为 " + previous : "");
        input.select();
        return;
      }
      const cutoff = asOf();
      if (!replay && (!cutoff || d > cutoff)) {
        input.value = d;
        render(monthOf(d));
        message.textContent = cutoff ? "超过复盘截止日，请先点「设为复盘日」。" : "请先设为复盘日。";
        $("setReplayDay").focus();
        return;
      }
      dialog.close();
      if (replay) setReplayDay(d);
      else goDay(d);
    }
    function open() {
      const selected = current();
      if (selected === null || dialog.open) return;
      const cutoff = asOf();
      input.value = selected || cutoff || latestQuoted || latest;
      message.textContent = "";
      $("dateAsOf").textContent = cutoff ? "复盘截止 " + cutoff + "　定位不切换榜单" : "选择日期后请设为复盘日";
      render(monthOf(input.value));
      dialog.showModal();
      input.select();
    }
    trigger.dataset.latest = latest;
    trigger.disabled = false;
    trigger.onclick = open;
    $("dateSource").textContent = calendar.feed === "native" ? "历史行情" : "旧版回放 · v6";
    $("dateScope").textContent = days[0] + " 至 " + latest + " · " + days.length + " 个交易日";
    $("firstDate").title = days[0];
    $("firstDate").onclick = () => choose(days[0]);
    $("lastDate").title = latest;
    $("lastDate").onclick = () => choose(latest);
    $("fullDate").hidden = !latestQuoted || latestQuoted === latest;
    $("fullDate").title = latestQuoted || "";
    $("fullDate").onclick = () => choose(latestQuoted);
    input.oninput = () => { message.textContent = ""; };
    $("dateForm").onsubmit = ev => {
      ev.preventDefault();
      choose(input.value);
    };
    $("setReplayDay").onclick = () => choose(input.value, true);
    for (const arrow of arrows) arrow.onclick = () => render(month + Number(arrow.dataset.month));
    grid.onclick = ev => {
      if (ev.target.dataset.date) choose(ev.target.dataset.date);
    };
    return {open};
  }
  const api = {yearStart, replayStart, prepend, calendarPicker};
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.TerminalHistory = api;
})();
