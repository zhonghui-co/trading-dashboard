(() => {
  "use strict";
  if (["#research", "#cases", "#review"].includes(location.hash)) {
    location.replace("/desk" + location.search + location.hash);
    return;
  }
  const $ = (id) => document.getElementById(id),
    all = (q) => [...document.querySelectorAll(q)];
  const charts = window.TradeCharts,
    pool = window.ResearchPool;
  const params = new URLSearchParams(location.search);
  // A shared link from the v6-only desk included its exact start/end pair.
  // Keep that market basis on old links. New links always specify their feed.
  const legacyWindow = !params.has("feed") && params.has("start") && params.has("end") && params.get("day") >= "2010-01-04";
  let feed = params.get("feed") === "v6" || legacyWindow ? "v6" : "native";
  const feedName = (id) => id === "native" ? "trending-trade" : "v6";
  function changeFeed(to, target) {
    const q = new URLSearchParams(location.search);
    q.set("feed", to);
    if (target) {
      for (const key of ["day", "code", "start", "end", "pin", "mode", "span", "sectorId", "cursor", "viewEnd"]) {
        const name = key === "sectorId" ? "sector" : key;
        if (target[key]) q.set(name, target[key]);
        else q.delete(name);
      }
      q.delete("period");
    }
    location.assign("/?" + q);
  }
  const finite = Number.isFinite;
  const fmt = (value, digits = 2) => (finite(value) ? value.toFixed(digits) : "—");
  const sign = (v, digits = 2) => (v > 0 ? "+" : "") + fmt(v, digits);
  const pct = (v, digits = 2) => (finite(v) ? sign(v, digits) + "%" : "—");
  const tone = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
  const color = (v, text = pct(v)) => `<span class="${tone(v)}">${text}</span>`;
  const e = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const set = (id, str) => ($(id).textContent = str);
  const html = (id, str) => ($(id).innerHTML = str);
  const clip = (n, a, b) => Math.min(Math.max(n, a), b);
  const percent = (n, d) => (finite(n) && d > 0 ? (100 * n) / d : null);
  const diff = (x, y) => (finite(x) && finite(y) ? x - y : null);
  const delta = (bars, a, b) => (bars?.[a]?.[3] > 0 && finite(bars[b]?.[3]) ? 100 * (bars[b][3] / bars[a][3] - 1) : null);
  const option = (k, v) => `<option value="${e(k)}">${e(v)}</option>`;
  const options = (map) =>
    Object.entries(map)
      .map(([k, v]) => option(k, v))
      .join("");
  const press = (node, b) => node.setAttribute("aria-pressed", String(b));
  const lower = (s) => s.toLowerCase().trim().replaceAll(".", "");
  const match = (v, q) => !q || lower(v.name + " " + (v.id || v.code)).includes(lower(q));
  const modeName = () => (mode === "chips" ? "活筹" : "量能");
  const arrays = () => snap.market[mode];
  const sector = () => sectors.get(sid),
    stock = () => byCode.get(code);
  const today = () => snap.days.length - 1;
  const start = () => snap.days[from],
    end = () => snap.days[to];

  const bookName = () => (book === "personal" ? "个人账本" : "练习账本");
  const empty = (message) => `<div class="empty">${e(message)}</div>`;
  let calendar,
    snap,
    interval,
    day = "",
    book = params.get("book") === "personal" ? "personal" : "practice";
  let mode = params.get("mode") === "chips" ? "chips" : "volume",
    tab = "sector",
    sid = "",
    code = "",
    scope = "";
  let span = 45,
    first = 0,
    last = 0,
    cursor = 0,
    pin = null,
    from = 0,
    to = 0,
    period = 5;
  let indicator = "volume",
    structure = true,
    signals = false,
    peer = "",
    compare = false;
  let sectors,
    byCode,
    sectorRows = [],
    stockRows = [],
    bars = new Map(),
    queries = new Map(),
    chartError = "";
  let selection = "stock",
    busy = false,
    epoch = 0,
    intervalSeq = 0,
    drawRequest,
    notification;
  const tabState = Object.fromEntries(
    Object.entries({ sector: "gain", flow: "mf", b1: "ratio", width: "breadth" }).map(([key, order]) => [
      key,
      { order, asc: false, q: "", y: 0 },
    ]),
  );
  const configs = {
    sector: {
      gain: "区间涨幅",
      level: "活跃市值",
      d1: "当日涨幅",
      d5: "5日涨幅",
      d20: "20日涨幅",
      excess: "区间超全 A",
      n: "N 结构",
      price: "等权股价涨幅",
      name: "名称",
    },
    flow: { mf: "当日净额", mf5: "5日净额", active: "量能日增量", share: "净额占比", contrib: "贡献", name: "名称" },
    b1: { ratio: "B1 占比", b1: "命中家数", breadth: "上涨比例", gain: "区间涨幅", name: "名称" },
    width: { breadth: "上涨比例", top: "前三集中度", flow: "大单净额", price: "等权股价涨幅", name: "名称" },
  };
  const stockSorts = {
    ret: "区间涨幅",
    excess: "行业超额",
    changePct: "当日涨幅",
    flow: "大单净额",
    flow5: "5日净额",
    j: "J 值",
    volumeRatio: "量/前20峰",
    close: "收盘价",
    code: "代码",
    name: "名称",
  };
  const conditions = {
    B1: (x) => x.signals.includes("B1"),
    B2: (x) => x.signals.includes("B2"),
    首砖: (x) => x.signals.includes("首砖"),
    单针: (x) => x.signals.includes("单针"),
    "白>黄": (x) => finite(x.white) && finite(x.yellow) && x.white > x.yellow,
    缩量: (x) => finite(x.prevVolumeRatio) && x.prevVolumeRatio < 1,
  };
  let filters = [],
    stockOrder = "ret",
    stockAsc = false,
    autoB1 = false;
  const histories = new Map();
  let activeCards = [],
    cardQuery = 0,
    previousStock = "",
    ordinary = null;
  async function readCards() {
    const ticket = ++cardQuery;
    activeCards = [];
    try {
      const cards = await api("/trade/active", { book, day });
      if (ticket !== cardQuery) return;
      activeCards = cards;
      if (scope.startsWith("@cards:")) filterMembers();
      else {
        memberTable();
        attachedCards();
      }
    } catch {
      if (ticket === cardQuery) notify("交易卡暂不可读，行情仍可浏览。");
    }
  }
  function attachedCards() {
    const items = activeCards.filter((c) => c.code === code);
    $("attachedCases").hidden = !items.length;
    html(
      "attachedCases",
      items
        .map((c) => {
          const state = c.status === "holding" ? "持仓 " + c.qty + " 股" : c.status === "planned" ? "有预案" : "观察中";
          const price = c.pending ? " · 价格待核对" : c.stop ? " · 原止损 " + fmt(c.stop) : "";
          const url = new URLSearchParams({ book, day, feed, case: c.id });
          return `<a href="/desk?${e(url)}#cases">${e(c.day)}　${e(state + price)}　查看卡片 →</a>`;
        })
        .join(""),
    );
  }
  function jumpDialog() {
    if (!snap || busy) return;
    $("jump").min = calendar.days[0];
    $("jump").max = calendar.latest;
    $("jump").value = day;
    $("dateDialog").showModal();
    set("jumpMessage", "");
    set("dateScope", feedName(feed)+" · "+calendar.days[0]+" 至 "+calendar.latest+" · "+calendar.days.length+" 个交易日");
    set("fullDate", "个股最新 · " + (calendar.latestFull || "无"));
    $("fullDate").disabled = !calendar.latestFull;
    set("lastDate", calendar.latest===calendar.latestFull ? "回到首日 · "+calendar.days[0] : "行业最新 · "+calendar.latest);
  }
  function jumpDate(d) {
    if (!calendar.days.includes(d)) {
      const previous = calendar.days.filter((v) => v < d).at(-1);
      set("jumpMessage", "无该日归档。" + (previous ? "上一个交易日为 " + previous : ""));
      return;
    }
    $("dateDialog").close();
    goDay(d);
  }
  const key = () => [book, sid, scope, tab === "b1" ? "b1" : "normal"].join("|");
  function notify(message, delay = 3600) {
    clearTimeout(notification);
    set("loadError", message);
    $("loadError").hidden = !message;
    if (delay && message) notification = setTimeout(() => notify(""), delay);
  }
  async function api(route, query = {}, body) {
    const url = new URL(route.startsWith("/") ? route : "/terminal/api/" + route, location.href);
    url.search = new URLSearchParams(route.startsWith("/") ? query : { feed, ...query });
    const response = await fetch(
      url,
      body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {},
    );
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "本机数据暂不可读");
    return data;
  }
  function sorted(rows, order, asc) {
    return [...rows].sort((x, y) => {
      const a = x[order],
        b = y[order];
      if (a == null || b == null) return Number(a == null) - Number(b == null);
      const value = typeof a === "string" ? a.localeCompare(b, "zh-CN") : a - b;
      return (asc ? value : -value) || (x.code || x.id).localeCompare(y.code || y.id);
    });
  }
  function storeRead(k) {
    try {
      const data = JSON.parse(localStorage.getItem("zhixing.terminal." + book + "." + k) || "[]");
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }
  function storeSave(k, data) {
    try {
      localStorage.setItem("zhixing.terminal." + book + "." + k, JSON.stringify(data));
      return true;
    } catch {
      notify("浏览器无法保存，内容已留在表单中。");
      return false;
    }
  }
  function sync() {
    const q = new URLSearchParams({ feed, day, book, mode, sector: sid, start: start(), end: end() });
    if (code) q.set("code", code);
    if (period) q.set("period", period);
    if (pin !== null) q.set("pin", snap.days[pin]);
    history.replaceState(null, "", "/?" + q);
    all("a[data-view]").forEach((a) => (a.href = "/desk?" + new URLSearchParams({ day, book, feed }) + "#" + a.dataset.view));
  }
  const context = () => ({ day, book, snapshot: snap, sectorId: sid, code, start: start(), end: end(), interval });
  window.terminalSearch = { current: (d) => (!busy && day === d ? snap : null) };
  function resetGrid() {
    charts.clearGrid($("gridHost"));
    $("gridHost").hidden = true;
  }
  function focusList(id) {
    const el = $(id);
    el.focus({ preventScroll: true });
    el.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }
  // Publish the chart snapshot and price benchmark together. A superseded
  // response must not repaint a newer day, even on rapid calendar navigation.
  async function goDay(next, target = {}) {
    if (!calendar.days.includes(next)) {
      notify("该日没有交易归档");
      return;
    }
    const token = ++epoch;
    ++intervalSeq;
    resetGrid();
    busy = true;
    $("desk").inert = true;
    $("day").value = next;
    notify("读取 " + next + " 收盘归档…", 0);
    const oldPin = snap?.days[pin],
      previous = day;
    let data, stats, a, b;
    try {
      const days = calendar.days,
        idx = days.indexOf(next);
      a = target.start || (!period && snap && end() <= next ? start() : days[Math.max(0, idx - (period || 5))]);
      b = target.end || (!period && snap && end() <= next ? end() : next);
      if (!days.includes(a) || !days.includes(b) || a > b || b > next || idx - days.indexOf(a) >= 250) {
        a = days[Math.max(0, idx - 5)];
        b = next;
        period = 5;
      }
      [data, stats] = await Promise.all([
        api("snapshot", { day: next, length: 250 }),
        api("interval", { day: next, start: a, end: b }),
      ]);
      if (token !== epoch) return;
      if (data.version !== stats.version) throw Error("归档已更新，请重载本日。");
    } catch (err) {
      if (token === epoch) {
        busy = false;
        $("desk").inert = !snap;
        $("day").value = previous || next;
        notify(err.message, 0);
      }
      return;
    }
    snap = data;
    document.body.classList.toggle("partial", snap.partial);
    interval = stats;
    day = next;
    busy = false;
    $("desk").inert = false;
    notify("");
    from = snap.days.indexOf(a);
    to = snap.days.indexOf(b);
    if ([20, 45, 120, 250].includes(+target.span)) span = +target.span;
    last = snap.days.includes(target.viewEnd) ? snap.days.indexOf(target.viewEnd) : today();
    first = Math.max(0, last - span + 1);
    cursor = snap.days.includes(target.cursor) ? clip(snap.days.indexOf(target.cursor), first, last) : last;
    const ref = snap.days.indexOf(Object.hasOwn(target, "pin") ? target.pin : oldPin);
    pin = ref >= 0 ? ref : null;
    bars = new Map();
    queries = new Map();
    chartError = "";
    sectors = new Map(snap.sectors.map((x) => [x.id, x]));
    byCode = new Map();
    for (const s of snap.sectors)
      for (const x of s.stocks) {
        x.sectorId = s.id;
        byCode.set(x.code, x);
      }
    $("prev").disabled = next === calendar.days[0];
    $("next").disabled = next === calendar.latest;
    $("book").value = book;
    const choices = snap.days.map((d) => option(d, d)).join("");
    html("start", choices);
    html("end", choices);
    $("day").title = "个股最近归档 " + (calendar.latestFull || "无") + " · 行业 " + calendar.latest;
    const qc = snap.quoteCoverage;
    const funds = snap.flowSummary;
    const qText = qc ? ("在籍 " + qc.expected + " · 有报价 " + qc.quoted + " · 停牌 " + qc.suspended +
        " · 未核实 " + qc.missing + " · 有资金记录 " + (funds?.flowCount ?? 0) + " 只。") :
      snap.partial ? "本日没有已发布个股档。":"个股取自 trending-trade，行业范围沿用 v6。";
    set("dateQuality", day + "　" + qText);
    $("quality").hidden = !qc;
    if (qc) {
      const limited = qc.status !== "verified" || funds?.flowCount < qc.quoted;
      $("quality").classList.toggle("warn", limited);
      $("quality").title = qText;
      set("quality", qc.status !== "verified" ? "待核 "+qc.missing+" 只" : "报价 "+qc.quoted);
    }
    set("sourceInfo", day + " · " + snap.source + "。" + qText + snap.flowSource + "。" + (interval.basis || ""));
    calcSectors();
    if (code) previousStock = code;
    const wanted = target.code || code || previousStock;
    if (data.partial && tab === "b1") {
      tab = "sector";
      filters = [];
      autoB1 = false;
      ordinary = null;
    }
    readCards();
    sid =
      byCode.get(wanted)?.sectorId ||
      [target.sectorId, sid].find((x) => sectors.has(x)) ||
      sectorRows.find((s) => s.stocks.length && s[mode][today()])?.id ||
      sectorRows.find((s) => s.stocks.length)?.id ||
      sectorRows[0]?.id ||
      snap.sectors[0].id;
    if (!scope && tab === "b1" && !filters.length) {
      filters = ["B1"];
      autoB1 = true;
    }
    recomputeMembers(wanted);
    if (target.code && !byCode.has(target.code)) {
      code = "";
      notify("当日没有该股可核对的报价。");
    }
    renderDesk(true);
    pool.refresh();
    if (target.code && code === target.code) focusList("members");
    if (target.code && code === target.code && innerWidth >= 1000)
      $("sectorList").querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }
  async function setRange(i, j, quick = 0) {
    if (i < 0 || j > today() || i > j) {
      $("start").value = start();
      $("end").value = end();
      notify("统计起日须早于或等于止日");
      return;
    }
    const seq = ++intervalSeq,
      version = snap.version;
    resetGrid();
    $("start").value = start();
    $("end").value = end();
    notify("重新计算可比股价…", 0);
    try {
      const data = await api("interval", { day, start: snap.days[i], end: snap.days[j] });
      if (seq !== intervalSeq) return;
      if (version !== data.version) throw Error("归档已更新，请重载本日。");
      notify("");
      interval = data;
      from = i;
      to = j;
      period = quick;
      calcSectors();
      recomputeMembers(code);
      renderDesk(true);
      pool.refresh();
    } catch (err) {
      if (seq === intervalSeq) notify(err.message);
    }
  }
  // Market and industry activity have different units from constituent prices.
  // The chart viewport and crosshair never participate in this calculation.
  function calcSectors() {
    const marketGain = delta(arrays(), from, to),
      flows = new Map(snap.flow.map((v) => [v.id, v]));
    for (const s of snap.sectors) {
      const k = s[mode],
        f = flows.get(s.id),
        n = charts.structure(k, today()),
        gain = delta(k, from, to);
      Object.assign(s, {
        gain,
        level: k[today()]?.[3],
        excess: diff(gain, marketGain),
        price: interval.sectors[s.id],
        d1: delta(k, today() - 1, today()),
        d5: delta(k, today() - 5, today()),
        d20: delta(k, today() - 20, today()),
        n: n.ready ? n.dir : null,
        shape: n,
        mf: f?.mf,
        mf5: f?.mf_5d,
        active: f?.active,
        share: f?.mf_share,
        contrib: f?.contrib,
        ratio: percent(s.b1, s.b1Valid),
        breadth: percent(s.up, s.valid),
        top: s.top3InflowShare,
      });
    }
    for (const s of snap.sectors)
      for (const x of s.stocks) {
        x.ret = interval.stocks[x.code];
        x.excess = diff(x.ret, s.price);
      }
    orderIndustries();
  }
  function orderIndustries() {
    const { q, order, asc } = tabState[tab];
    sectorRows = sorted(
      snap.sectors.filter((s) => match(s, q)),
      order,
      asc,
    );
  }
  function universe() {
    if (!scope) return sector().stocks;
    if (scope === "@cards:holding" || scope === "@cards:planned" || scope === "@cards:watching") {
      return [...new Set(activeCards.filter((c) => c.status === scope.slice(7)).map((c) => c.code))]
        .map((c) => byCode.get(c))
        .filter(Boolean);
    }
    const group = pool.groups().find((g) => "group:" + g.id === scope);
    if (!group) {
      scope = "";
      return sector().stocks;
    }
    const codes = new Set(group.codes);
    for (const id of group.sectorIds) for (const x of sectors.get(id)?.stocks || []) codes.add(x.code);
    return [...codes].map((c) => byCode.get(c)).filter(Boolean);
  }
  function recomputeMembers(wanted, choose = true) {
    stockRows = sorted(
      universe().filter((x) => filters.every((f) => conditions[f](x)) && match(x, $("stockSearch").value)),
      stockOrder,
      stockAsc,
    );
    if (!choose) return;
    const next = stockRows.find((x) => x.code === wanted) || stockRows[0];
    code = next?.code || "";
    if (next && scope) sid = next.sectorId;
  }
  function toggleB1() {
    if (tab === "b1" && !filters.includes("B1")) {
      filters.push("B1");
      autoB1 = true;
    } else if (tab !== "b1" && autoB1) {
      filters = filters.filter((k) => k !== "B1");
      autoB1 = false;
    }
  }

  function header(label, order, kind, title) {
    const selected = kind === "sector" ? tabState[tab] : { order: stockOrder, asc: stockAsc };
    const active = selected.order === order;
    return `<button title="${e(title || label)}" class="${active ? "sorted" : ""}" data-${kind}-sort="${order}">${label}${
      active ? (selected.asc ? "↑" : "↓") : ""
    }</button>`;
  }
  function cell(v, d = 2, unit = "", signed = true) {
    const content = finite(v) ? (signed ? sign(v, d) : fmt(v, d)) + unit : "—";
    return `<span class="${signed ? tone(v) : ""} ${content.length > 6 ? "wide" : ""}" title="${e(
      content,
    )}">${content}</span>`;
  }
  const ratio = (n, d) => (d > 0 ? n + "/" + d : "—");
  const label = (s, mark = "") => `<span class="${s.name.length > 5 ? "wide" : ""}">${e(s.name)}${mark}</span>`;
  function industryTable() {
    const { order, asc, q } = tabState[tab];
    all("[data-tab][role=tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === tab));
    html("sort", options(configs[tab]));
    $("sort").value = order;
    $("search").value = q;
    set("reverse", asc ? "↑" : "↓");
    const local = !snap.versions.flow;
    const fourth = order === "contrib" ? "contrib" : order === "share" ? "share" : local ? "flows" : "share";
    const extra = ["price", "excess", "level"].includes(order) ? order : "gain";
    const cols = {
      sector: [
        ["当日%", "d1"],
        extra === "gain" && to === today() && to - from === 5 ? ["活跃亿", "level"] : ["5日%", "d5"],
        extra === "gain" && to === today() && to - from === 20 ? ["活跃亿", "level"] : ["20日%", "d20"],
        [extra === "price" ? "股价%" : extra === "excess" ? "超额" : extra === "level" ? "活跃亿" : "区间%", extra],
        ["结构", "n"],
      ],
      flow: [
        ["净额亿", "mf"],
        ["5日亿", "mf5"],
        ["量增亿", "active"],
        [fourth === "flows" ? "覆盖" : fourth === "share" ? "占比%" : "贡献%", fourth],
      ],
      b1: [
        ["B1/有效", "b1"],
        ["占比%", "ratio"],
        ["涨/有效", "breadth"],
        ["区间%", "gain"],
      ],
      width: [
        ["涨/有效", "breadth"],
        ["前三%", "top"],
        ["净额亿", "flow"],
        ["股价%", "price"],
      ],
    }[tab];
    let source = `<div class="listhead"><span>#</span>${header("行业", "name", "sector")}${cols
      .map(([l, k]) => (k === "flows" ? "<span>覆盖</span>" : header(l, k, "sector", configs[tab][k])))
      .join("")}</div>`;
    for (const [i, s] of sectorRows.entries()) {
      source += `<button tabindex="-1" class="listrow" data-sector="${e(s.id)}" aria-selected="${s.id === sid}" title="${e(
        s.name + " · " + s.id + " · " + s.shape.detail,
      )}"><span>${i + 1}</span>${label(s)}`;
      for (const [, k] of cols) {
        if (k === "breadth" || k === "b1" || k === "flows") {
          const value =
            k === "breadth" ? ratio(s.up, s.valid) : k === "b1" ? ratio(s.b1, s.b1Valid) : ratio(s.flowCount, s.members);
          source += `<span class="${k === "b1" && s.b1 ? "hot" : ""}">${value}</span>`;
        } else if (k === "n") source += color(s.n, e(s.shape.label));
        else
          source += cell(
            s[k],
            ["ratio", "top"].includes(k) ? 1 : k === "level" ? 0 : 2,
            "",
            !["ratio", "top", "level"].includes(k),
          );
      }
      source += "</button>";
    }
    $("sectorList").dataset.tab = tab;
    html("sectorList", source + (sectorRows.length ? "" : empty("未找到行业，按 Esc 清空搜索。")));
    const unassigned = sectors.has("UNCLASSIFIED");
    const count = sectorRows.filter(s => s.id !== "UNCLASSIFIED").length;
    set("listCount", count + " / " + (snap.sectors.length - Number(unassigned)) + " 行业" + (unassigned ? " + 待核" : ""));
    $("sectorGrid").disabled = !sectorRows.length;
    sectorFoot();
  }
  function sectorFoot() {
    const s = sector(),
      i = sectorRows.indexOf(s);
    const prefix = i < 0 ? '已选在筛选外 <button data-clear="sector">显示</button>' : `${e(s.name)} #${i + 1}`;
    const detail =
      tab === "flow"
        ? "净额 " + sign(s.mf) + " 亿 · 5日 " + sign(s.mf5) + " 亿"
        : tab === "b1"
          ? "B1 " + ratio(s.b1, s.b1Valid) + " · 涨 " + ratio(s.up, s.valid)
          : `区间${modeName()} ${color(s.gain)}　超全 A ${color(s.excess, sign(s.excess) + " 点")}`;
    html("listFoot", prefix + "　" + detail);
    $("flowRead").hidden = tab !== "flow";
    set(
      "flowRead",
      snap.versions.flow
        ? "v6-flow 原榜 · 净额与量能增量均为亿元"
        : `本机大单及特大单 · 日覆盖 ${ratio(s.flowCount, s.members)} · 5日 ${ratio(s.flow5Count, s.members)}`,
    );
    if (!snap.flow.length) set("flowRead", "本日无资金归档");
    if (snap.flowSummary?.offsetting)
      set("flowRead", `正负抵消 · 全 A 净额 ${sign(snap.flowSummary.all_mf)} 亿 · 占比易失真　${s.l1 || ""}`);
    if (snap.flowSummary)
      $("flowRead").title =
        snap.flowSource +
        " · 全 A 净额 " +
        sign(snap.flowSummary.all_mf) +
        " 亿 · 行业净额绝对值之和 " +
        fmt(snap.flowSummary.gross_mf) +
        " 亿 · " +
        (s.l1 || "");
    else $("flowRead").title = snap.flowSource;
  }
  function memberTable() {
    const s = sector(),
      base = universe(),
      extra = ["flow", "flow5", "j", "volumeRatio"].includes(stockOrder) ? stockOrder : "j";
    html(
      "scope",
      option("", "行业成分") +
        pool
          .groups()
          .map((g) => option("group:" + g.id, "组合 · " + g.name))
          .join("") +
        Object.entries({ holding: "持仓", planned: "已做预案", watching: "观察卡" })
          .map(([state, title]) =>
            option("@cards:" + state, title + " · " + activeCards.filter((c) => c.status === state).length),
          )
          .join(""),
    );
    $("scope").value = scope;
    set(
      "memberTitle",
      (scope ? $("scope").selectedOptions[0].textContent : s.name) + " · " + stockRows.length + "/" + base.length,
    );
    $("stockSort").value = stockOrder;
    set("stockReverse", stockAsc ? "↑" : "↓");
    const controls = [
      ["全部", base.length],
      ...Object.entries(conditions).map(([k, check]) => [k, base.filter(check).length]),
    ];
    html(
      "signalFilters",
      controls
        .map(
          ([key, count]) =>
            `<button title="${e(key === "缩量" ? "成交量低于前一交易日" : key + " · 多选取交集")}" data-filter="${e(
              key,
            )}" aria-pressed="${key === "全部" ? !filters.length : filters.includes(key)}">${e(
              key,
            )}<small>${count}</small></button>`,
        )
        .join(""),
    );
    const coverage = interval.coverage[s.id],
      peers = coverage ? ratio(coverage.valid, coverage.members) : "—";
    html(
      "breadth",
      s.id==="UNCLASSIFIED" ? "当日申万二级归属待核 · 不计算行业排名与超额" : scope
        ? `跨行业 · 超额按每只股票所属行业计算`
        : `涨 ${ratio(s.up, s.valid)}　B1 ${ratio(s.b1, s.b1Valid)}　等权股价 ${color(s.price)}（${peers}）`,
    );
    const cols = [
      ["名称", "name"],
      ["收盘", "close"],
      ["当日%", "changePct"],
      ["区间%", "ret"],
      ["超额", "excess"],
      [{ j: "J", flow: "净亿", flow5: "5日亿", volumeRatio: "峰比" }[extra], extra],
    ];
    const head = `<div class="memberhead"><span>#</span>${cols
      .map(([l, k]) => header(l, k, "stock", stockSorts[k] + (k === "excess" ? "（百分点）" : "")))
      .join("")}</div>`;
    const rows = stockRows.map((x, i) => {
      const badge = x.signals.find((v) => v === "B1" || v === "B2");
      const hint = [
        x.code,
        x.name,
        sectors.get(x.sectorId).name,
        ...x.signals,
        "大单 " + sign(x.flow) + " 亿",
        "J " + fmt(x.j, 1),
      ].join(" · ");
      return `<button tabindex="-1" class="member" data-stock="${e(x.code)}" aria-selected="${x.code === code}" title="${e(
        hint,
      )}"><span>${i + 1}</span>${label(x, badge ? '<small class="mark">' + badge + "</small>" : "")}${cell(
        x.close,
        2,
        "",
        false,
      )}${cell(x.changePct)}${cell(x.ret)}${cell(x.excess)}${cell(
        x[extra],
        extra === "j" ? 0 : 2,
        "",
        extra.startsWith("flow"),
      )}</button>`;
    });
    html(
      "members",
      head +
        (rows.join("") ||
          empty(
            snap.partial
              ? "本日仅有聚合归档。"
              : scope && !base.length
                ? "组合在该日没有可核对的报价。"
                : "当前条件无匹配。可点「全部」清除。",
          )),
    );
    $("stockGrid").disabled = !rows.length;
    memberFoot();
  }

  let fundsExpanded = null;
  function sizeFunds() {
    const box = $("companyFlows");
    if (!snap || !sector() || !box) return;
    const room = $("members").clientHeight + box.offsetHeight;
    const need = 23 + stockRows.length * ($("members").querySelector(".member")?.offsetHeight || 22);
    const available = !scope && !snap.partial && sector().flowCount > 0;
    const full = 42 + 22 * box.querySelectorAll("button").length;
    const show = available && (fundsExpanded ?? (innerWidth >= 1000 && stockRows.length && room >= need + full + 4));
    box.hidden = !show;
    const toggle = $("flowToggle");
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(!!show));
      toggle.title = show ? "收起全行业资金明细" : "查看全行业资金明细";
    }
  }
  function companyFlows(s) {
    const box = $("companyFlows");
    const key = [s.id, day, book].join("|");
    if (box.dataset.key === key) {
      sizeFunds();
      return;
    }
    box.dataset.key = key;
    fundsExpanded = null;
    const flows = s.stocks.filter((x) => finite(x.flow)).sort((a, b) => b.flow - a.flow);
    const positive = flows.filter((x) => x.flow > 0),
      negative = flows.filter((x) => x.flow < 0).reverse();
    const line = (x) =>
      '<button data-leader="' +
      e(x.code) +
      '" title="定位到行业全部成分 · ' +
      e(x.code) +
      '">' +
      label(x) +
      cell(x.flow) +
      cell(x.flow5) +
      cell(x.changePct) +
      cell(x.ret) +
      "</button>";
    const columns =
      '<div class="flow-head"><span>全行业 · 亿元</span><span>当日净</span><span>5日净</span><span>当日%</span><span>区间%</span></div>';
    const base = positive.slice(0, 3).concat(negative.slice(0, 3));
    box.innerHTML =
      '<div><div class="flow-summary"><b>' +
      e(s.name) +
      " · 资金分布</b><span>净流入 " +
      positive.length +
      "　净流出 " +
      negative.length +
      "　覆盖 " +
      ratio(flows.length, s.members) +
      "</span></div>" +
      columns +
      base.map(line).join("") +
      "</div>";
    sizeFunds();
  }

  function memberFoot() {
    companyFlows(sector());
    const x = stock(),
      idx = stockRows.indexOf(x);
    if (snap.partial) {
      html(
        "memberFoot",
        "行业归档 · 个股缺失 " +
          (calendar.latestFull ? "<button data-backday>回到 " + calendar.latestFull + "</button>" : ""),
      );
      return;
    }
    if (x && idx < 0) {
      html("memberFoot", "当前图在筛选外　" + e(x.name) + '<button data-clear="stock">显示</button>');
      return;
    }
    const s = sector(),
      leaders = s.stocks
        .filter((v) => v.flow > 0)
        .sort((a, b) => b.flow - a.flow)
        .slice(0, 3);
    const led = leaders.map((v) => v.name + " " + sign(v.flow) + " 亿").join(" · ");
    const text = `${x ? "#" + (idx + 1) : "—"}　正流入前三 ${
      finite(s.top3InflowShare) ? fmt(s.top3InflowShare, 1) + "%" : "—"
    }　`;
    const trigger = scope || !s.flowCount ? text : '<button id="flowToggle">' + text.trim() + "</button> ";
    html("memberFoot", trigger + leaders.map((v) => `<button data-leader="${e(v.code)}">${e(v.name)}</button>`).join(""));
    $("memberFoot").title = led;
    sizeFunds();
  }
  function ranking(field) {
    const x = stock();
    if (!x || !finite(x[field]) || sid==="UNCLASSIFIED") return "—";
    const valid = sector().stocks.filter((v) => finite(v[field]));
    return ratio(1 + valid.filter((v) => v[field] > x[field]).length, valid.length);
  }
  function quote() {
    const x = stock();
    set("quoteName", x?.name || "未选个股");
    set("quoteCode", code);
    set("quoteLast", fmt(x?.close));
    html("quoteChange", x ? color(x.changePct) : "");
    set(
      "quoteDay",
      day +
        " 收盘 · " +
        (x
          ? sector().name + " · " + (x.signals.join(" / ") || "无定式") + " · 量/昨量 " + fmt(x.prevVolumeRatio)
          : "无可用报价"),
    );
    const cells = [
      ["区间 / 名次", x ? pct(x.ret) + "  " + ranking("ret") : "—"],
      ["当日名次", ranking("changePct")],
      ["超额 / 点", sign(x?.excess)],
      ["大单 / 亿", sign(x?.flow)],
      ["白 / 黄", fmt(x?.white) + " / " + fmt(x?.yellow)],
      ["J / 量峰比", fmt(x?.j, 1) + " / " + fmt(x?.volumeRatio)],
    ];
    html("quoteGrid", cells.map(([label, v]) => `<div><span>${label}</span><b>${v}</b></div>`).join(""));
    for (const id of ["star", "track"]) $(id).disabled = !x;
    for (const id of ["makeCase", "noteToCase"]) {
      $(id).disabled = !x?.canObserve;
      $(id).title = x && !x.canObserve ? "证券简称待核对或处于风险警示范围，当前交易卡不接受该证券。" : "";
    }
    if (x && !x.canObserve) set("quoteDay", day + " · 风险警示或简称待核对，仅看行情");
    const starred = x && pool.isStarred();
    set("star", starred ? "★ 已自选" : "☆ 自选");
    press($("star"), !!starred);
    attachedCards();
  }
  function renderDesk(top = false) {
    industryTable();
    memberTable();
    renderActive();
    if (top) {
      $("sectorList").scrollTop = 0;
      $("members").scrollTop = 0;
    }
  }
  function markRow(id, attr, value) {
    const list = $(id);
    list.querySelector("[aria-selected=true]")?.setAttribute("aria-selected", "false");
    list.querySelector("[" + attr + '="' + CSS.escape(value) + '"]')?.setAttribute("aria-selected", "true");
  }
  function renderActive() {
    const s = sector(),
      market = snap.market;
    if (peer === sid || !sectors.has(peer)) peer = snap.sectors.find((v) => v.id !== sid)?.id || "";
    const diff = delta(arrays(), today() - 1, today());
    const v = arrays()[today()]?.[3],
      r = market.regime[mode];
    html(
      "marketTape",
      `<span>全 A · ${modeName()}<b>${fmt(v)} 亿</b></span>${color(diff)}<span>收盘 <b class="${
        r === "多" ? "up" : "down"
      }">${r || "—"}</b>　${market.since[mode] || ""}</span>`,
    );
    set("sectorName", s.name);
    set("stockName", stock()?.name || "无匹配");
    set("stockCode", code);
    $("start").value = start();
    $("end").value = end();
    if ($("peer").dataset.sector !== sid) {
      html(
        "peer",
        snap.sectors
          .filter((v) => v.id !== sid)
          .map((v) => option(v.id, v.name))
          .join(""),
      );
      $("peer").dataset.sector = sid;
    }
    $("peer").value = peer;
    $("peer").hidden = !compare;
    all("[data-mode]").forEach((b) => press(b, b.dataset.mode === mode));
    all("[data-period]").forEach((b) => press(b, +b.dataset.period === period));
    press($("compare"), compare);
    press($("structure"), structure);
    press($("signals"), signals);
    all("[data-indicator]").forEach((b) => press(b, b.dataset.indicator === indicator));
    markRow("sectorList", "data-sector", sid);
    markRow("members", "data-stock", code);
    sectorFoot();
    memberFoot();
    quote();
    sync();
    chartError = "";
    paint();
    if (code && !bars.has(code)) {
      const selected = code,
        token = epoch;
      loadCharts([code])
        .then(() => {
          if (token === epoch && code === selected) paint();
        })
        .catch((err) => {
          if (token === epoch && code === selected) {
            chartError = err.message;
            paint();
          }
        });
    }
  }

  // All charts in this cache share one market calendar and one adjustment day.
  async function loadCharts(codes) {
    const cache = bars,
      pending = queries;
    const missing = codes.filter((c) => !cache.has(c) && !pending.has(c));
    if (missing.length) {
      const snapshot = snap,
        quotes = byCode;
      const request = api("charts", { day, length: 250, version: snap.version, codes: missing.join(",") })
        .then((data) => {
          for (const c of missing) {
            const chart = data[c],
              member = quotes.get(c);
            if (chart?.flags && member) {
              const bits = { B1: 2, B2: 64, 首砖: 8, 单针: 16, DD: 128 };
              chart.flags[snapshot.days.length - 1] = member.signals.reduce((m, name) => m | (bits[name] || 0), 0);
            }
            cache.set(c, chart || null);
          }
          for (const id of cache.keys()) {
            if (cache.size <= 160) break;
            if (id !== code && !missing.includes(id)) cache.delete(id);
          }
        })
        .finally(() => missing.forEach((c) => pending.delete(c)));
      for (const c of missing) pending.set(c, request);
    }
    await Promise.all(codes.map((c) => pending.get(c)));
    return Object.fromEntries(codes.map((c) => [c, cache.get(c)]));
  }
  function chartRead(k, kind, lines, info) {
    const i = cursor,
      bar = k?.[i],
      date = snap.days[i];
    if (!bar) return date + "　" + (kind === "stock" && code && !bars.has(code) ? "读取中…" : "无当日记录");
    const [o, h, l, c, v, w, y] = bar;
    const r = delta(k, i - 1, i);
    const base = `${date}　开 ${fmt(o)}　高 ${fmt(h)}　低 ${fmt(l)}　收 ${color(r, fmt(c))}　${color(r)}`;
    if (kind !== "stock") return base + "　白 " + fmt(lines?.[i]) + " 亿";
    const studies =
      indicator === "volume"
        ? `量 ${fmt(v, 0)} 手`
        : indicator === "kdj"
          ? ["k", "d", "j"].map((key) => key.toUpperCase() + " " + fmt(info[key]?.[i], 1)).join(" ")
          : ["dif", "dea", "hist"].map((key) => key.toUpperCase() + " " + fmt(info[key]?.[i], 2)).join(" ");
    return base + "　" + studies + "　白 " + fmt(w) + " 黄 " + fmt(y);
  }
  function paint() {
    cancelAnimationFrame(drawRequest);
    drawRequest = requestAnimationFrame(() => {
      if (!snap) return;
      const s = sector(),
        market = snap.market,
        x = bars.get(code),
        ref = sectors.get(peer),
        regimes = market.regimes[mode];
      const shared = { days: snap.days, first, last, cursor, pin, from, to, asOf: cursor, showStructure: structure };
      const r = regimes[cursor],
        phase = r === "多" ? "up" : r === "空" ? "down" : "";
      html("regime", `${cursor === today() ? "收盘" : "十字线"} <b class="${phase}">${r || "未定"}</b>`);
      html("marketGain", "区间 " + color(delta(arrays(), from, to)));
      const swing = charts.structure(s[mode], cursor);
      const peerGain = compare && ref ? "　" + e(ref.name) + " " + color(ref.gain) : "";
      html("sectorLegend", color(swing.dir, e(swing.label)) + "　区间 " + color(s.gain) + peerGain);
      $("sectorLegend").title = swing.detail;
      const sectorLine = s[mode + "White"],
        marketLine = market[mode + "White"];
      html("marketRead", chartRead(arrays(), "market", marketLine));
      html("sectorRead", chartRead(s[mode], "sector", sectorLine));
      html("stockRead", chartRead(x?.bars, "stock", null, x));
      $("stockCanvas").hidden = !x;
      $("stockEmpty").classList.toggle("on", !x);
      $("chartPanel").classList.toggle("compact", !code);
      charts.draw($("marketCanvas"), { ...shared, kind: "market", bars: arrays(), white: marketLine, regimes });
      charts.draw($("sectorCanvas"), {
        ...shared,
        kind: "sector",
        bars: s[mode],
        white: sectorLine,
        peer: compare ? ref?.[mode] : null,
        compareBase: from,
        events: pool.events({ sectorId: sid }),
      });
      if (x)
        charts.draw($("stockCanvas"), {
          ...shared,
          kind: "stock",
          stock: x,
          indicator,
          showSignals: signals,
          events: pool.events({ code, sectorId: sid }),
        });
      else
        set(
          "stockEmpty",
          chartError ||
            (snap.partial
              ? day + " 缺少个股数据，当前只显示市场和行业。"
              : !code
                ? "没有匹配的个股。"
                : bars.has(code)
                  ? "未归档该股 K 线"
                  : "读取个股日线…"),
        );
      set("viewRange", snap.days[first].slice(5) + " — " + snap.days[last].slice(5));
      set(
        "range",
        `${snap.partial ? "仅聚合" : "本机归档"}　${snap.days[first]} → ${snap.days[last]} · ${last - first + 1} 根　光标 ${
          snap.days[cursor]
        }`,
      );
      set("pin", pin === null ? "钉住 P" : "取消 " + snap.days[pin].slice(5));
      press($("pin"), pin !== null);
      $("fromRef").disabled = pin === null;
      all("[data-span]").forEach((b) => press(b, +b.dataset.span === span));
    });
  }
  function setViewport(size, stop) {
    span = size;
    last = clip(stop, Math.min(size - 1, today()), today());
    first = Math.max(0, last - size + 1);
    cursor = clip(cursor, first, last);
    paint();
  }
  function pinCursor() {
    pin = pin === null || pin !== cursor ? cursor : null;
    paint();
    sync();
  }
  function openGrid(kind) {
    selection = kind;
    const stocks = kind === "stock",
      items = stocks
        ? stockRows
        : sectorRows.map((s) => ({ id: s.id, name: s.name, bars: s[mode], white: s[mode + "White"] }));
    if (!items.length) {
      notify("当前筛选没有可对照的证券。");
      return;
    }
    charts.grid($("gridHost"), {
      kind,
      days: snap.days,
      items,
      first,
      last,
      cursor,
      pin,
      from,
      to,
      activeId: stocks ? code : sid,
      showStructure: structure,
      context:
        (stocks
          ? (scope ? $("scope").selectedOptions[0].textContent : sector().name) + " · 前复权"
          : modeName() + " · 亿元") +
        " · " +
        start() +
        " → " +
        end(),
      load: loadCharts,
      open: (item) => {
        if (stocks) chooseStock(item.code);
        else chooseSector(item.id);
      },
      hover: (i) => {
        cursor = i;
        paint();
      },
      close: () => {
        renderActive();
        focusList(stocks ? "members" : "sectorList");
      },
    });
  }
  function chooseSector(id, focus = true) {
    if (!sectors.has(id)) return;
    selection = "sector";
    if (!scope && tab !== "b1") histories.set(key(), { code, q: $("stockSearch").value, scroll: $("members").scrollTop });
    sid = id;
    scope = "";
    const memory = histories.get(key());
    $("stockSearch").value = memory?.q || "";
    toggleB1();
    recomputeMembers(memory?.code);
    memberTable();
    $("members").scrollTop = memory?.scroll || 0;
    renderActive();
    if (focus) focusList("sectorList");
  }
  function chooseStock(value, focus = true) {
    const next = byCode.get(value);
    if (!next) return;
    selection = "stock";
    sid = next.sectorId;
    code = value;
    renderActive();
    if (focus) focusList("members");
  }
  function locate({ sectorId, code: value, group }) {
    if (busy || !snap) return;
    if (value && !byCode.has(value)) {
      notify("当日没有该股报价。");
      return;
    }
    resetGrid();
    if (value && tab === "b1" && !byCode.get(value).signals.includes("B1")) setTab("sector");
    if (value) {
      scope = group ? "group:" + group : "";
      filters = [];
      autoB1 = false;
      $("stockSearch").value = "";
      sid = byCode.get(value).sectorId;
      recomputeMembers(value);
      memberTable();
      chooseStock(value);
    } else chooseSector(sectorId);
  }
  function filterMembers() {
    resetGrid();
    selection = "stock";
    recomputeMembers(code);
    memberTable();
    $("members").scrollTop = 0;
    renderActive();
  }
  function changeSort(kind, order, direction) {
    resetGrid();
    selection = kind;
    if (kind === "sector") {
      const config = tabState[tab];
      config.asc = direction ?? (config.order === order ? !config.asc : order === "name");
      config.order = order;
      orderIndustries();
      industryTable();
      $("sectorList").scrollTop = 0;
    } else {
      stockAsc = direction ?? (stockOrder === order ? !stockAsc : ["name", "code"].includes(order));
      stockOrder = order;
      recomputeMembers(code, false);
      memberTable();
      $("members").scrollTop = 0;
    }
  }
  // Starting a B1 review should show the complete eligible cohort even if a
  // code lookup or a different set of filters was active in the other lists.
  function setTab(next) {
    if (next === tab) return;
    resetGrid();
    tabState[tab].y = $("sectorList").scrollTop;
    let saved = null;
    if (next === "b1") {
      ordinary = {
        code,
        sid,
        scope,
        q: $("stockSearch").value,
        filters: [...filters],
        order: stockOrder,
        asc: stockAsc,
        y: $("members").scrollTop,
      };
      filters = ["B1"];
      autoB1 = true;
      scope = "";
      $("stockSearch").value = "";
    } else if (tab === "b1" && ordinary) {
      saved = ordinary;
      ordinary = null;
      autoB1 = false;
      filters = saved.filters;
      stockOrder = saved.order;
      stockAsc = saved.asc;
      if (saved.sid === sid) {
        $("stockSearch").value = saved.q;
        scope = saved.scope;
        code = saved.code;
      } else $("stockSearch").value = "";
    }
    tab = next;
    selection = "sector";
    orderIndustries();
    toggleB1();
    recomputeMembers(code);
    renderDesk();
    $("members").scrollTop = saved?.sid === sid ? saved.y : 0;
    $("sectorList").scrollTop = tabState[tab].y;
  }
  function moveRow(step) {
    const asStock = selection === "stock",
      rows = asStock ? stockRows : sectorRows;
    if (!rows.length) return;
    const list = $(asStock ? "members" : "sectorList"),
      active = list.querySelector("[aria-selected=true]");
    const box = list.getBoundingClientRect(),
      pos = active?.getBoundingClientRect();
    const visible = pos && pos.bottom <= box.bottom + 1 && pos.top >= box.top + 21;
    const current = rows.indexOf(asStock ? stock() : sector());
    const row =
      rows[
        clip(
          visible ? current + step : Math.ceil(list.scrollTop / (list.children[1]?.offsetHeight || 22)),
          0,
          rows.length - 1,
        )
      ];
    if (asStock) chooseStock(row.code);
    else chooseSector(row.id);
  }
  function wireDesk() {
    $("dateJump").onclick = jumpDialog;
    $("dateForm").onsubmit = (ev) => {
      ev.preventDefault();
      jumpDate($("jump").value);
    };
    $("fullDate").onclick = () => jumpDate(calendar.latestFull);
    $("lastDate").onclick = () => jumpDate(calendar.latest===calendar.latestFull ? calendar.days[0] : calendar.latest);
    $("quality").onclick = jumpDialog;
    $("feed").value = feed;
    $("feed").onchange = async () => {
      const dest = $("feed").value;
      try {
        const target = await api("calendar", {feed:dest});
        if (!target.days.length || (day && day < target.days[0])) {
          $("feed").value = feed;
          notify(target.days.length ? feedName(dest)+" 从 "+target.days[0]+" 才有归档，当前日期保持不变。" : "该来源没有可用归档。");
          return;
        }
        changeFeed(dest);
      } catch(err) { $("feed").value=feed; notify(err.message); }
    };
    $("day").onchange = () => goDay($("day").value);
    $("prev").onclick = () => goDay(calendar.days[calendar.days.indexOf($("day").value) - 1]);
    $("next").onclick = () => goDay(calendar.days[calendar.days.indexOf($("day").value) + 1]);
    $("book").onchange = () => {
      resetGrid();
      book = $("book").value;
      ordinary = null;
      readCards();
      scope = "";
      filters = [];
      autoB1 = false;
      $("stockSearch").value = "";
      toggleB1();
      filterMembers();
      pool.refresh();
    };
    $("sectorGrid").onclick = () => openGrid("sector");
    $("stockGrid").onclick = () => openGrid("stock");
    $("sort").onchange = (ev) => changeSort("sector", ev.target.value);
    $("reverse").onclick = () => changeSort("sector", tabState[tab].order);
    html("stockSort", options(stockSorts));
    $("stockSort").onchange = (ev) => changeSort("stock", ev.target.value);
    $("stockReverse").onclick = () => changeSort("stock", stockOrder);
    $("scope").onchange = () => {
      scope = $("scope").value;
      $("stockSearch").value = "";
      filterMembers();
    };
    $("search").oninput = () => {
      tabState[tab].q = $("search").value;
      orderIndustries();
      industryTable();
      $("sectorList").scrollTop = 0;
    };
    $("stockSearch").oninput = () => {
      recomputeMembers(code, false);
      memberTable();
      $("members").scrollTop = 0;
    };
    for (const id of ["search", "stockSearch"]) {
      $(id).onkeydown = (ev) => {
        if (ev.isComposing) return;
        const isSector = id === "search";
        if (ev.key === "Escape") {
          $(id).value = "";
          $(id).oninput();
          focusList(isSector ? "sectorList" : "members");
        }
        if (["Enter", "ArrowDown"].includes(ev.key)) {
          ev.preventDefault();
          if (isSector && sectorRows.length) chooseSector(sectorRows[0].id);
          else if (!isSector && stockRows.length) chooseStock(stockRows[0].code);
        }
      };
    }
    document.addEventListener("terminal:locate", (ev) => locate(ev.detail));
    $("desk").onclick = (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const d = b.dataset;
      if (d.tab) setTab(d.tab);
      if (d.sectorSort) changeSort("sector", d.sectorSort);
      if (d.stockSort) changeSort("stock", d.stockSort);
      if (d.sector) chooseSector(d.sector);
      if (d.stock) chooseStock(d.stock);
      if (b.id === "flowToggle") {
        fundsExpanded = $("companyFlows").hidden;
        sizeFunds();
      }
      if (d.leader) locate({ code: d.leader });
      if (d.filter) {
        autoB1 = false;
        if (d.filter === "全部") {
          filters = [];
          $("stockSearch").value = "";
        } else if (filters.includes(d.filter)) filters = filters.filter((f) => f !== d.filter);
        else filters.push(d.filter);
        filterMembers();
      }
      if (d.clear === "sector") {
        $("search").value = "";
        $("search").oninput();
        focusList("sectorList");
      }
      if (d.clear === "stock") locate({ code });
      if (d.backday !== undefined) goDay(calendar.latestFull);
      if (d.mode) {
        resetGrid();
        mode = d.mode;
        calcSectors();
        industryTable();
        renderActive();
        $("sectorList").scrollTop = 0;
      }
      if (d.span) {
        resetGrid();
        setViewport(+d.span, today());
      }
      if (d.indicator) {
        indicator = d.indicator;
        renderActive();
      }
      if (d.period) setRange(Math.max(0, today() - Number(d.period)), today(), +d.period);
    };
    $("start").onchange = () => setRange($("start").selectedIndex, to);
    $("end").onchange = () => setRange(from, $("end").selectedIndex);
    $("pin").onclick = () => {
      if (pin !== null) {
        pin = null;
        paint();
        sync();
      } else pinCursor();
    };
    $("fromRef").onclick = () => setRange(Math.min(pin, cursor), Math.max(pin, cursor));
    $("structure").onclick = () => {
      structure = !structure;
      renderActive();
    };
    $("signals").onclick = () => {
      signals = !signals;
      renderActive();
    };
    $("compare").onclick = () => {
      compare = !compare;
      renderActive();
    };
    $("peer").onchange = () => {
      peer = $("peer").value;
      paint();
    };
    for (const canvas of all(".plot canvas")) {
      const point = (ev) => {
        if (snap && !busy) {
          cursor = charts.indexAt(canvas, ev, first, last);
          paint();
        }
      };
      canvas.addEventListener("pointermove", point);
      canvas.addEventListener("click", point);
      canvas.addEventListener("dblclick", (ev) => {
        point(ev);
        goDay(snap.days[cursor]);
      });
      let lastScroll = 0;
      canvas.addEventListener(
        "wheel",
        (ev) => {
          if (!snap || ev.ctrlKey) return;
          ev.preventDefault();
          if (ev.timeStamp - lastScroll < 90) return;
          lastScroll = ev.timeStamp;
          const levels = [20, 45, 120, 250],
            step = Math.sign(ev.deltaY || ev.deltaX);
          if (ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY))
            setViewport(span, last + step * Math.max(1, Math.floor(span / 10)));
          else {
            const size = levels[clip(levels.indexOf(span) + step, 0, levels.length - 1)];
            setViewport(size, cursor + Math.round(((last - cursor) * size) / span));
          }
        },
        { passive: false },
      );
    }
    new ResizeObserver(sizeFunds).observe($("members"));
    const resize = new ResizeObserver(paint);
    for (const plot of all(".plot")) resize.observe(plot);
    document.addEventListener("keydown", (ev) => {
      if (
        busy ||
        !snap ||
        ev.defaultPrevented ||
        ev.isComposing ||
        ev.altKey ||
        ev.ctrlKey ||
        ev.metaKey ||
        charts.gridActive() ||
        document.querySelector("dialog[open]") ||
        ev.target.closest("input,select,textarea,[contenteditable=true]")
      )
        return;
      const k = ev.key.toLowerCase();
      if (k === "arrowdown" || k === "arrowup") moveRow(k === "arrowdown" ? 1 : -1);
      else if (k === "arrowleft" || k === "arrowright") {
        cursor = clip(cursor + (k === "arrowright" ? 1 : -1), 0, today());
        if (cursor < first || cursor > last) setViewport(span, cursor < first ? cursor + span - 1 : cursor);
        paint();
      } else if (k === "/") $(selection === "sector" ? "search" : "stockSearch").select();
      else if (k === "g") openGrid(selection);
      else if (k === "p") pinCursor();
      else if (k === "n") openNotes();
      else return;
      ev.preventDefault();
    });
  }

  let caseToken, observation;
  const drafts = new Map();
  function openCase({ code: target, thesis = "" } = {}) {
    if (target && code !== target) locate({ code: target });
    const x = stock();
    if (!x || (target && code !== target)) {
      notify("当天没有可用于建卡的报价。");
      return;
    }
    if (!x.canObserve) {
      notify("证券简称待核对或处于风险警示范围，当前交易卡不接受该证券。");
      return;
    }
    caseToken = {
      type: "observe",
      book,
      day,
      requestId: crypto.randomUUID(),
      caseId: crypto.randomUUID(),
      version: 0,
      data: {
        sourceVersion: snap.version,
        code,
        terminal: {
          feed,
          sectorId: sid,
          mode,
          start: start(),
          end: end(),
          pin: snap.days[pin] || null,
          cursor: snap.days[cursor],
          viewEnd: snap.days[last],
          span,
        },
      },
    };
    set("caseName", x.name + " · " + code + " · " + day);
    set("caseBook", bookName());
    set(
      "caseContext",
      `${start()} → ${end()}　全 A ${modeName()} ${pct(delta(arrays(), from, to))}　${sector().name} ${pct(
        sector().gain,
      )}　股价 ${pct(x.ret)}　行业内 ${ranking("ret")}　超额 ${sign(x.excess)} 点`,
    );
    set("caseError", "");
    $("thesis").value = thesis || drafts.get(book + day + code) || "";
    $("caseDialog").showModal();
    $("thesis").focus();
  }
  async function saveCase(ev) {
    ev.preventDefault();
    const form = $("caseForm"),
      button = form.querySelector(".primary"),
      token = caseToken;
    if (button.disabled) return;
    const thesis = $("thesis").value.trim();
    if (!thesis) {
      set("caseError", "请先写下观察依据。");
      return;
    }
    if (token.data.thesis && token.data.thesis !== thesis) token.requestId = crypto.randomUUID();
    token.data.thesis = thesis;
    button.disabled = true;
    set("caseError", "正在以本机归档核对证据…");
    try {
      await api("/trade/cases", {}, token);
      location.assign("/desk?" + new URLSearchParams({ day: token.day, book: token.book, feed, case: token.caseId }) + "#cases");
    } catch (error) {
      button.disabled = false;
      set("caseError", error.message);
    }
  }
  function showPresets() {
    set("criteria", (filters.join(" + ") || "全部") + " · " + stockSorts[stockOrder] + (stockAsc ? " ↑" : " ↓"));
    const saved = storeRead("filters");
    html(
      "savedFilters",
      saved
        .map(
          (p, i) =>
            `<div><button type="button" data-apply="${i}">${e(p.name)} · ${e(
              p.filters.join(" + ") || "全部",
            )}</button><button type="button" data-remove="${i}">移除</button></div>`,
        )
        .join(""),
    );
    if (!$("presetDialog").open) $("presetDialog").showModal();
  }
  function switchNotes(list) {
    $("noteForm").hidden = list;
    $("history").hidden = !list;
    all("[data-note]").forEach((b) => b.setAttribute("aria-selected", (b.dataset.note === "history") === list));
    const notes = storeRead("notes").filter((n) => n.day <= day);
    html(
      "history",
      notes
        .map(
          (n, i) => `<div class="noteitem">
 <button data-restore="${i}">回到图上</button><small>${e(n.day)}　${e(n.outcome)}</small><h3>${e(n.name)}</h3><p>${e(
   n.reason,
 )}</p><p>${e(n.invalid)}</p>
 <small>${feedName(n.feed)} · ${e(n.start)} → ${e(n.end)} · ${n.mode === "chips" ? "活筹" : "量能"}</small></div>`,
        )
        .join("") || empty("截至当日暂无观察记录"),
    );
    $("history").onclick = async (ev) => {
      const index = ev.target.closest("[data-restore]")?.dataset.restore;
      if (index == null) return;
      const n = notes[index];
      $("noteDialog").close();
      if ((n.feed || "v6") !== feed) return changeFeed(n.feed || "v6", n);
      mode = n.mode;
      period = 0;
      filters = [];
      scope = "";
      autoB1 = false;
      tab = "sector";
      ordinary = null;
      $("stockSearch").value = "";
      span = n.span;
      sid = n.sectorId;
      code = n.code;
      await goDay(n.day, n);
      if (day === n.day) {
        cursor = clip(snap.days.indexOf(n.cursor), 0, today());
        setViewport(span, n.last);
        notify(n.reason);
      }
    };
  }
  function openNotes() {
    observation = {
      day,
      feed,
      viewEnd:snap.days[last],
      sectorId: sid,
      code,
      name: sector().name + " " + (stock()?.name || ""),
      mode,
      span,
      pin: snap.days[pin],
      cursor: snap.days[cursor],
      start: start(),
      end: end(),
      last,
    };
    set("noteTarget", bookName() + " · " + day + " " + observation.name);
    $("noteForm").reset();
    set("message", "");
    switchNotes(false);
    const draft = drafts.get("note" + book + day + sid + code);
    if (draft) for (const [field, value] of Object.entries(draft)) $(field).value = value;
    $("noteDialog").showModal();
    $("reason").focus();
  }
  function wireResearch() {
    pool.init({
      getContext: context,
      locate,
      createCase: openCase,
      onChange: () => {
        if (!snap || busy) return;
        recomputeMembers(code, !!scope);
        memberTable();
        renderActive();
      },
    });
    $("addSector").onclick = () => pool.add("sector");
    $("track").onclick = () => pool.add("stock");
    $("research").onclick = () => {
      if (snap && !busy) pool.open(scope.startsWith("group:") ? scope.slice(6) : undefined);
    };
    $("star").onclick = () => pool.star();
    $("makeCase").onclick = () => openCase();
    $("caseForm").onsubmit = saveCase;
    $("caseDialog").onclose = () => drafts.set(book + day + code, $("thesis").value);
    $("caseDialog").oncancel = (ev) => {
      if ($("caseForm").querySelector(".primary").disabled) ev.preventDefault();
    };
    all("[data-close]").forEach(
      (b) =>
        (b.onclick = () => {
          if (!b.closest("dialog").querySelector(".primary:disabled")) b.closest("dialog").close();
        }),
    );
    $("presets").onclick = showPresets;
    $("presetForm").onsubmit = (ev) => {
      ev.preventDefault();
      const name = $("presetName").value.trim();
      if (!name) return;
      const saved = storeRead("filters");
      if (saved.some((v) => v.name === name)) {
        set("criteria", "此名称已保存，请换一个名称。");
        return;
      }
      if (storeSave("filters", [{ name, filters, order: stockOrder, asc: stockAsc }, ...saved])) {
        $("presetName").value = "";
        showPresets();
      }
    };
    $("savedFilters").onclick = (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const saved = storeRead("filters");
      if (b.dataset.remove !== undefined) {
        saved.splice(+b.dataset.remove, 1);
        storeSave("filters", saved);
        showPresets();
        return;
      }
      const p = saved[b.dataset.apply];
      filters = p.filters.filter((k) => Object.hasOwn(conditions, k));
      autoB1 = false;
      stockOrder = p.order;
      stockAsc = p.asc;
      $("stockSearch").value = "";
      $("presetDialog").close();
      filterMembers();
      focusList("members");
    };
    $("openNotes").onclick = () => {
      if (snap && !busy) openNotes();
    };
    $("closeNotes").onclick = () => $("noteDialog").close();
    const noteFields = () => ({
      reason: $("reason").value.trim(),
      invalid: $("invalid").value.trim(),
      outcome: $("outcome").value,
    });
    $("noteDialog").onclose = () => drafts.set("note" + book + day + observation.sectorId + observation.code, noteFields());
    all("[data-note]").forEach((b) => (b.onclick = () => switchNotes(b.dataset.note === "history")));
    $("noteForm").onsubmit = (ev) => {
      ev.preventDefault();
      const fields = noteFields();
      if (!fields.reason) {
        set("message", "请先写下观察依据。");
        return;
      }
      if (storeSave("notes", [{ ...observation, ...fields }, ...storeRead("notes")])) {
        $("noteForm").reset();
        switchNotes(true);
      }
    };
    $("noteToCase").onclick = () => {
      const { reason, invalid } = noteFields();
      $("noteDialog").close();
      openCase({ thesis: [reason, invalid ? "失效条件：" + invalid : ""].filter(Boolean).join("\n") });
    };
  }
  async function boot() {
    $("desk").inert = true;
    wireResearch();
    wireDesk();
    calendar = await api("calendar");
    if (!calendar.days.length && feed==="native") {
      feed="v6";
      $("feed").value=feed;
      calendar=await api("calendar");
      notify("未找到原生历史库，当前仅有 v6 归档。");
    }
    if (!calendar.days.length) throw Error("尚未找到本机行情归档。");
    const partial = new Set(calendar.partialDays);
    html(
      "day",
      [...calendar.days]
        .reverse()
        .map((d) => option(d, d + (partial.has(d) ? " · 聚合" : "")))
        .join(""),
    );
    const requested = params.get("day");
    if(requested && !params.has("feed") && requested > calendar.latest && feed==="native"){
      const legacy=await api("calendar",{feed:"v6"});
      if(legacy.days.includes(requested))return changeFeed("v6");
    }
    const selected = requested ? calendar.days.filter((d) => d <= requested).at(-1) : calendar.latestFull || calendar.latest;
    if (!selected || (requested && !/^\d{4}-\d{2}-\d{2}$/.test(requested))) {
      $("day").selectedIndex = -1;
      notify("指定日期无可回放的历史。请从右上角选择归档日期。", 0);
      return;
    }
    if (params.has("start")) period = [5, 20, 60].includes(+params.get("period")) ? +params.get("period") : 0;
    await goDay(selected, {
      sectorId: params.get("sector"),
      code: params.get("code"),
      start: params.get("start"),
      end: params.get("end"),
      pin: params.get("pin"),
      span: params.get("span"),
      cursor: params.get("cursor"),
      viewEnd: params.get("viewEnd"),
    });
    if (requested && requested !== selected) notify("该日没有归档，已打开 " + selected);
  }
  boot().catch((error) => {
    console.error(error);
    notify(error.message, 0);
  });
})();
