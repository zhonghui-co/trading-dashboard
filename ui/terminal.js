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
  const feedName = (id) => id === "native" ? "原生历史" : "v6";
  function changeFeed(to, target) {
    const q = new URLSearchParams(location.search);
    q.set("feed", to);
    for (const key of ["scan", "segBand", "segPivot", "segFlags", "segScope", "segSort"]) q.delete(key);
    if (target) {
      for (const key of ["day", "code", "start", "end", "pin", "mode", "span", "sectorId", "cursor", "viewEnd", "mainLine", "indicator", "release"]) {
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
  const match = (v, q) => !q || lower(v.name + " " + (v.id || v.code) + " " + (v.historicalCode || "")).includes(lower(q));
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
  let span = 100,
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
    Object.entries({ sector: "gain", flow: "mf", trend: "trendPct", b1: "ratio", width: "breadth" }).map(([key, order]) => [
      key,
      { order, asc: false, q: "", y: 0 },
    ]),
  );
  const configs = {
    sector: {
      gain: "区间活跃涨幅",
      trendPct: "白线高于黄线占比",
      level: "活跃市值",
      d1: "当日涨幅",
      d5: "5日涨幅",
      d20: "20日涨幅",
      excess: "区间超全 A",
      n: "N 结构",
      price: "等权股价涨幅",
      name: "名称",
    },
    flow: { mf: "当日净额", mf5: "5日净额", active: "量能日增量", inflow: "净流入家数", share: "净额占比", contrib: "贡献 · 行业净额 / 全 A 量能日增量", name: "名称" },
    trend: { trendPct: "白线高于黄线占比", trend: "白线高于黄线家数", trendMove: "占比日变动（点）", gain: "活跃涨幅", name: "名称" },
    b1: { ratio: "行业 B1 命中率", b1: "命中家数", b1Share: "占市场 B1 比例", gain: "活跃涨幅", name: "名称" },
    width: { breadth: "当日上涨比例", periodUp: "区间股价上涨比例", top: "正流入前三集中度", price: "等权股价涨幅", name: "名称" },
  };
  const stockSorts = {
    ret: "区间涨幅",
    industryRank: "行业内名次",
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
    "白>黄": (x) => finite(x.white) && finite(x.yellow) && x.white > x.yellow,
    领先: (x) => finite(x.excess) && x.excess > 0,
    B1: (x) => x.signals.includes("B1"),
    B2: (x) => x.signals.includes("B2"),
    首砖: (x) => x.signals.includes("首砖"),
    单针: (x) => x.signals.includes("单针"),
    缩量: (x) => finite(x.prevVolumeRatio) && x.prevVolumeRatio < 1,
  };
  const drills = {
    当日涨: x => x.changePct > 0,
    区间涨: x => x.ret > 0,
    净流入: x => x.flow > 0,
  };
  const mainFilters = Object.keys(conditions);
  Object.assign(conditions, drills);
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
    if (snap?.partial) return;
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
    set("fullDate", "个股最新 · " + (calendar.latestQuoted || "无"));
    $("fullDate").disabled = !calendar.latestQuoted;
    set("lastDate", calendar.latest===calendar.latestQuoted ? "回到首日 · "+calendar.days[0] : "行业最新 · "+calendar.latest);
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
  const key = () => [book, sid, scope, cohort(tab) || "normal"].join("|");
  function notify(message, delay = 3600) {
    clearTimeout(notification);
    set("loadError", message);
    $("loadError").hidden = !message;
    if (delay && message) notification = setTimeout(() => notify(""), delay);
  }
  async function api(route, query = {}, body) {
    const url = new URL(route.startsWith("/") ? route : "/terminal/api/" + route, location.href);
    const release = params.get("release") || calendar?.version;
    url.search = new URLSearchParams(route.startsWith("/") ? query : { feed, ...query });
    if (release && !body) url.searchParams.set("release", release);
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
  const workspace = window.TradingWorkspace;
  const storeRead = kind => workspace.records(book, day, kind);
  function storeSave(kind, record, done) {
    const notes=kind==="notes", area=notes?"message":"criteria";
    const dialog=$(notes?"noteDialog":"presetDialog");
    set(area,"正在保存到本机…");
    workspace.write(book,day,kind,record,done,message=>{
      if (dialog.open) set(area,message);
      else notify(message,0);
    });
  }
  const scanner = window.StrengthScan;
  const scanScope = "@interval";
  let shortlist=null;
  function scanContext() {
    if(!snap) return null;
    return {day,book,code,sid,mode,feed,start:start(),end:end(),days:snap.days,
      version:snap.version,verified:snap.verified,partial:snap.partial,byCode,notify};
  }
  function scanList() {
    return shortlist && snap && scanner.scopeKey(scanContext())===shortlist.key ? shortlist : null;
  }
  function sync() {
    const q = new URLSearchParams({ feed, day, book, mode, sector: sid, start: start(), end: end() });
    if (code) q.set("code", code);
    if (scope===scanScope && scanList()) {
      const pick=shortlist.evidence;
      q.set("segBand",pick.band);
      q.set("segFlags",pick.flags.join(","));
      q.set("segScope",pick.cross?"all":"sector");
      q.set("segSort",pick.sort);
      if(pick.pivot) q.set("segPivot",pick.pivot);
    }
    q.set("span", span);
    if (last !== today()) q.set("viewEnd", snap.days[last]);
    if ($("mainLine").value === "ma") q.set("mainLine", "ma");
    if (indicator !== "volume") q.set("indicator", indicator);
    if (calendar.version) q.set("release", calendar.version);
    if (period) q.set("period", period);
    if (pin !== null) q.set("pin", snap.days[pin]);
    history.replaceState(null, "", "/?" + q);
    all("a[data-view]").forEach((a) => (a.href = "/desk?" + q + "#" + a.dataset.view));
  }
  const context = () => ({ day, book, snapshot: snap, sectorId: sid, code, start: start(), end: end(), interval });
  window.terminalSearch = {
    current: (d) => (!busy && day === d ? snap : null),
    refreshCards: () => { if (!busy && snap) readCards(); },
  };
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
  async function goDay(next, target = {}, restoringNote = false) {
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
    let data, stats, local, a, b;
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
      [data, stats, local] = await Promise.all([
        api("snapshot", { day: next, length: 250 }),
        api("interval", { day: next, start: a, end: b }),
        workspace.load(book,next),
      ]);
      while (token===epoch && local.book!==book) local=await workspace.load(book,next);
      if (token !== epoch) return;
      if (data.version !== stats.version) throw Error("归档已更新，请重载本日。");
      if (restoringNote && !target.code && !data.sectors.some(s=>s.id===target.sectorId))
        throw Error("该行业在观察日没有可核对的归档，已保留原文。");
    } catch (err) {
      if (token === epoch) {
        busy = false;
        $("desk").inert = !snap;
        $("day").value = previous || next;
        notify(err.message, 0);
      }
      return;
    }
    if (restoringNote) {
      // Old notes may only have a code and two dates. Never replace working
      // chart state with missing values, or change it on a failed request.
      mode = target.mode === "chips" ? "chips" : "volume";
      period = 0;
      filters = [];
      scope = "";
      autoB1 = false;
      tab = "sector";
      ordinary = null;
      tabState.sector.q = "";
      $("search").value = $("stockSearch").value = "";
      if (!target.viewEnd && Number.isInteger(target.last)) target.viewEnd = data.days[target.last];
    }
    snap = data;
    document.body.classList.toggle("partial", snap.partial);
    interval = stats;
    day = next;
    workspace.install(local);
    busy = false;
    $("desk").inert = false;
    notify(local.warning || "",0);
    from = snap.days.indexOf(a);
    to = snap.days.indexOf(b);
    if (Number.isInteger(+target.span) && +target.span >= 10 && +target.span <= 250) span = +target.span;
    last = snap.days.includes(target.viewEnd) ? snap.days.indexOf(target.viewEnd) : today();
    first = Math.max(0, last - span + 1);
    cursor = snap.days.includes(target.cursor) ? clip(snap.days.indexOf(target.cursor), first, last) : last;
    const ref = snap.days.indexOf(Object.hasOwn(target, "pin") ? target.pin : oldPin);
    pin = ref >= 0 ? ref : null;
    bars = new Map();
    queries = new Map();
    chartError = "";
    if (["ma","zx"].includes(target.mainLine)) $("mainLine").value = target.mainLine;
    if (all("[data-indicator]").some(b => b.dataset.indicator === target.indicator)) indicator = target.indicator;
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
    $("day").title = "个股最近归档 " + (calendar.latestQuoted || "无") + " · 行业 " + calendar.latest;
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
    set("sourceInfo", day + (snap.verified ? " · 已核验 · " : " · 历史回放，未完整核验 · ") + snap.source + "。" + qText + snap.flowSource + "。" + (interval.basis || ""));
    calcSectors();
    if (code) previousStock = code;
    const linked = target.code && [...byCode.values()].find(x=>x.historicalCode===target.code);
    if (linked) target = {...target, code: linked.code};
    const sectorOnly = target.sectorId && !target.code;
    const wanted = target.code || (sectorOnly ? "" : code || previousStock);
    if (data.partial && cohort(tab)) {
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
    if (!scope && cohort(tab) && !filters.length) {
      filters = [cohort(tab)];
      autoB1 = true;
    }
    recomputeMembers(wanted);
    if (sectorOnly) {
      selection = "sector";
      if (!sectors.has(target.sectorId)) notify("找不到指定行业，已打开当日行业榜。",0);
      else if (restoringNote) code = "";
    }
    if (target.code && !byCode.has(target.code)) {
      code = "";
      notify("当日没有该股可核对的报价。");
    }
    renderDesk(true);
    pool.refresh();
    if (target.code && code === target.code) focusList("members");
    if ((sectorOnly || target.code && code === target.code) && innerWidth >= 1000)
      $("sectorList").querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    return true;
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
        mf: s.flowIncomplete ? null : f?.mf,
        mf5: s.flowIncomplete ? null : f?.mf_5d,
        active: f?.active,
        share: s.flowIncomplete ? null : f?.mf_share,
        contrib: s.flowIncomplete ? null : f?.contrib,
        ratio: percent(s.b1, s.b1Valid),
        b1Share: percent(s.b1, snap.market.b1Total),
        trendPct: percent(s.trend, s.trendValid),
        trendMove: diff(percent(s.trend, s.trendValid), percent(s.recent?.at(-2)?.trend, s.recent?.at(-2)?.trendValid)),
        periodUp: percent(interval.advancing?.[s.id], interval.coverage[s.id]?.valid),
        breadth: percent(s.up, s.valid),
        top: s.flowIncomplete ? null : s.top3InflowShare,
      });
    }
    for (const s of snap.sectors)
      {
        const counts = new Map();
        for (const x of s.stocks) {
          x.ret = interval.stocks[x.code];
          x.excess = diff(x.ret, s.price);
          if (finite(x.ret)) counts.set(x.ret, (counts.get(x.ret) || 0) + 1);
        }
        const ranks = new Map();
        let rank = 1;
        for (const r of [...counts.keys()].sort((a,b) => b-a)) {
          ranks.set(r, rank);
          rank += counts.get(r);
        }
        for (const x of s.stocks) x.industryRank = s.id !== "UNCLASSIFIED" ? ranks.get(x.ret) : null;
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
    if(scope===scanScope) {
      const list=scanList();
      if(list) return list.codes.map(k=>byCode.get(k)).filter(Boolean);
      scope="";
    }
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
  const cohort = (id) => id === "b1" ? "B1" : id === "trend" ? "白>黄" : null;
  function toggleB1() {
    const required = cohort(tab);
    if (required && !filters.includes(required)) {
      filters.push(required);
      autoB1 = true;
    } else if (!required && autoB1) {
      filters = filters.filter(k => !["白>黄","B1"].includes(k));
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
  function strip(s, kind) {
    const flow = kind === "flow";
    const data = s.recent || [];
    const readings = data.map(d => flow ? d.flow : percent(d[kind], kind === "trend" ? d.trendValid : d.valid));
    const limit = Math.max(.01, ...readings.filter(finite).map(Math.abs));
    const title = data.map((d,i) => d.day + "　" + (flow ?
      sign(d.flow) + " 亿，覆盖 " + ratio(d.flowCount, d.quoted) :
      ratio(d[kind], kind === "trend" ? d.trendValid : d.valid) + " 家　" + fmt(readings[i],1) + "%")).join("\n");
    return '<span class="day-strip" title="' + e(title || "无逐日记录") + '">' +
      readings.map(v => '<i class="' + (finite(v) ? (flow ? tone(v) : "series") : "gap") +
      '" style="height:' + (finite(v) ? Math.max(2, Math.round(14 * Math.abs(v)/limit)) : 1) + 'px"></i>').join("") + '</span>';
  }
  function industryTable() {
    const { order, asc, q } = tabState[tab];
    all("[data-tab][role=tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === tab));
    html("sort", options(configs[tab]));
    $("sort").value = order;
    $("search").value = q;
    set("reverse", asc ? "↑" : "↓");
    const local = !snap.versions.flow;
    const extra = {level:"活跃亿",d5:"5日%",d20:"20日%",excess:"超额点",n:"结构"};
    const lastFlow = ["contrib","share"].includes(order) ? order : local ? "inflow" : "share";
    const cols = {
      sector: [
        extra[order] ? [extra[order], order] : ["当日%", "d1"],
        ["活跃%", "gain"], ["股价%", "price"], ["白>黄%", "trendPct"],
      ],
      flow: [
        ["净额亿", "mf"], ["5日亿", "mf5"], ["量增亿", "active"],
        [lastFlow === "inflow" ? "流入家" : lastFlow === "share" ? "占比%" : "贡献%", lastFlow],
        ...(local ? [["近五日", "strip"]] : []),
      ],
      trend: [["白>黄", "trend"], ["占比%", "trendPct"], ["日变点", "trendMove"], ["近五日", "strip"]],
      b1: [["B1/有效", "b1"], ["行业%", "ratio"], ["占全市%", "b1Share"], ["活跃%", "gain"]],
      width: [["当日涨", "breadth"], ["区间涨", "periodUp"], ["前三%", "top"], ["近五日", "strip"]],
    }[tab];
    let source = `<div class="listhead"><span>#</span>${header("行业", "name", "sector")}${cols
      .map(([l, k]) => (k === "strip" ? "<span title=从左到右，按交易日排列，悬停看明细>近五日</span>" : header(l, k, "sector", configs[tab][k])))
      .join("")}</div>`;
    for (const [i, s] of sectorRows.entries()) {
      source += `<button tabindex="-1" class="listrow" data-sector="${e(s.id)}" aria-selected="${s.id === sid}" title="${e(
        s.name + " · " + s.id + " · " + s.shape.detail,
      )}"><span>${finite(s[order]) || order === "name" ? i + 1 : "—"}</span>${label(s)}`;
      for (const [, k] of cols) {
        if (k === "strip") {
          source += strip(s, {trend:"trend", width:"up", flow:"flow"}[tab]);
        } else if (["breadth","periodUp","b1","trend","inflow"].includes(k)) {
          const [v, total, drill] = {
            breadth: [s.up, s.valid, "当日涨"],
            periodUp: [interval.advancing?.[s.id], interval.coverage[s.id]?.valid, "区间涨"],
            b1: [s.b1, s.b1Valid, "B1"],
            trend: [s.trend, s.trendValid, "白>黄"],
            inflow: [s.inflow, s.flowCount, "净流入"],
          }[k];
          const drillAttr = total && finite(v) ? ' data-drill="' + drill + '" title="仅列出' + drill + '的公司，' + ratio(v,total) + ' 家"' : "";
          source += '<span' + drillAttr + ' class="' + (k === "b1" && v ? "hot" : "") + '">' + ratio(v,total) + '</span>';
        } else if (k === "n") source += color(s.n, e(s.shape.label));
        else
          source += cell(
            s[k],
            ["ratio", "top", "trendPct", "b1Share"].includes(k) ? 1 : k === "level" ? 0 : 2,
            "",
            !["ratio", "top", "level", "trendPct", "b1Share"].includes(k),
          );
      }
      source += "</button>";
    }
    $("sectorList").dataset.tab = tab;
    $("sectorList").classList.toggle("with-strip", tab==="flow" && local);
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
    const prefix = i < 0 ? '已选在筛选外 <button data-clear="sector">显示</button>' : `${e(s.name)} ${tab==="flow" && s.flowIncomplete ? "待核" : "#"+(i+1)}`;
    const detail =
      tab === "flow"
        ? "净额 " + sign(s.mf) + " 亿 · 5日 " + sign(s.mf5) + " 亿"
        : tab === "b1"
          ? "行业 B1 " + ratio(s.b1, s.b1Valid) + " · 全市 B1 " + ratio(s.b1, snap.market.b1Total)
          : tab === "trend" ? "白>黄 " + ratio(s.trend, s.trendValid) + " · 前日 " + ratio(s.recent?.at(-2)?.trend, s.recent?.at(-2)?.trendValid)
          : tab === "width" ? "当日涨 " + ratio(s.up,s.valid) + " · 正流入前三 " + fmt(s.top,1) + "%"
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
    if (snap.flowSummary?.offsetting && !s.flowIncomplete)
      set("flowRead", snap.versions.flow ? "v6 原榜 · 正负抵消，净额占比易失真" :
        `日 ${ratio(s.flowCount,s.members)} · 5日 ${ratio(s.flow5Count,s.members)} · 正负抵消，占比易失真`);
    if (s.flowIncomplete) set("flowRead", (s.flowCount ? "资金缺报" : "无资金记录") + " · 覆盖 " + ratio(s.flowCount,s.stocks.length) + " 只 · 缺失不补零");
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
      (scanList()?option(scanScope,"区间候选"):"") +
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
      ...mainFilters.map(k => [k, base.filter(conditions[k]).length]),
    ];
    html(
      "signalFilters",
      controls
        .map(
          ([key, count]) =>
            `<button title="${e(key === "缩量" ? "成交量低于前一交易日" : key === "领先" ? "区间股价涨幅超过行业等权均值" : key === "单针" ? "选股用长端≥70，副图从60开始标记" : key + " · 单项数量，多选取交集")}" data-filter="${e(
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
    if(scope===scanScope && scanList()) {
      const proof=shortlist.evidence;
      set("breadth", (proof.cross?"跨行业":"同行成分")+" · "+(proof.pivot?"分界 "+proof.pivot+" · ":"")+"原行业名次 · 点区间挖掘调整");
    }
    const drill = filters.find(k => k in drills);
    if (drill === "区间涨" && !scope) {
      const total = interval.advancing?.[s.id];
      const present = base.filter(drills.区间涨).length;
      if (total > present) set("breadth", `区间涨 ${total} · 报价 ${present} · ${total-present} 只复盘日无报价`);
    }
    if (drill) $("breadth").insertAdjacentHTML("afterbegin", '<button data-filter="' + drill + '">' + drill + ' ×</button> ');
    const cols = [
      ["名称", "name"],
      ["收盘", "close"],
      ["当日%", "changePct"],
      ["区间%", "ret"],
      ["超额", "excess"],
      [{ j: "J", flow: "净亿", flow5: "5日亿", volumeRatio: "峰比" }[extra], extra],
    ];
    const originalRank = (!!filters.length || !!$("stockSearch").value || !!scope) && sid !== "UNCLASSIFIED";
    const head = `<div class="memberhead"><span title="筛选后显示所属行业内的原区间涨幅名次">${originalRank ? "名" : "#"}</span>${cols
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
      )}"><span title="行业区间排名 ${x.industryRank || "—"} · 列表位置 ${i+1}">${originalRank ? x.industryRank || "—" : i+1}</span>${label(x, badge ? '<small class="mark">' + badge + "</small>" : "")}${cell(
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
    const key = [s.id, day, book, start(), end()].join("|");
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
          (calendar.latestQuoted ? "<button data-backday>回到 " + calendar.latestQuoted + "</button>" : ""),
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
    set("quoteCode", x?.historicalCode || code);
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
  let showNet = false;
  async function requestNet() {
    const s = sector();
    const available = s.id !== "UNCLASSIFIED" && (snap.version || snap.versions.flow);
    $("sectorFlows").disabled = !available;
    press($("sectorFlows"), !!available && showNet);
    if (!available || !showNet || s.daily || s.loading || s.netError) return;
    s.loading = true;
    try {
      const data = await api("flows", { day, sector: s.id, length: 250, version: snap.version || "" });
      if (s === sectors.get(s.id) && data.version === snap.version && data.days.join() === snap.days.join())
        s.daily = data;
    } catch (err) {
      s.netError = true;
      if (s === sector()) notify(err.message);
    } finally {
      s.loading = false;
      if (s === sector()) paint();
    }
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
      `<span>全 A · ${modeName()}<b>${fmt(v)} 亿</b></span>${color(diff)}<span title="收盘阶段开始日 ${e(market.since[mode] || '待核')}">收<b class="${
        r === "多" ? "up" : "down"
      }">${r || "—"}</b></span>`,
    );
    set("sectorName", s.name);
    set("stockName", stock()?.name || "无匹配");
    set("stockCode", stock()?.historicalCode || code);
    $("start").value = start();
    $("end").value = end();
    if ($("peer").dataset.sector !== sid + day) {
      html(
        "peer",
        snap.sectors
          .filter((v) => v.id !== sid)
          .map((v) => option(v.id, v.name))
          .join(""),
      );
      $("peer").dataset.sector = sid + day;
    }
    $("peer").value = peer;
    $("peer").hidden = !compare;
    all("[data-mode]").forEach((b) => press(b, b.dataset.mode === mode));
    all("[data-period]").forEach((b) => press(b, +b.dataset.period === period));
    requestNet();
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
    return base + "　" + charts.reading(info, i, indicator, $("mainLine").value);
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
      html("regime", cursor === today() && innerWidth >= 1250 && market.since[mode]
        ? "自 " + e(market.since[mode])
        : `${cursor === today() ? "收盘" : "十字线"} <b class="${phase}">${r || "未定"}</b>`);
      html("marketGain", "区间 " + color(delta(arrays(), from, to)));
      const swing = charts.structure(s[mode], cursor);
      const peerGain = compare && ref ? "　" + e(ref.name) + " " + color(ref.gain) : "";
      html("sectorLegend", color(swing.dir, e(swing.label)) + "　区间 " + color(s.gain) + peerGain);
      $("sectorLegend").title = swing.detail;
      const sectorLine = s[mode + "White"],
        marketLine = market[mode + "White"];
      html("marketRead", chartRead(arrays(), "market", marketLine));
      const f = s.daily?.flow?.[cursor], count = s.daily?.counts?.[cursor];
      const netLabel = !showNet ? "" : s.netError ? "　净额读取失败" : !s.daily ? "　读取净额…" :
        "　净 " + color(f, sign(f)) + " 亿" + (count?.[1] ? " " + ratio(...count) : "");
      html("sectorRead", chartRead(s[mode], "sector", sectorLine) + netLabel);
      html("stockRead", chartRead(x?.bars, "stock", null, x));
      $("stockCanvas").hidden = !x;
      $("stockEmpty").classList.toggle("on", !x);
      $("chartPanel").classList.toggle("compact", !code);
      charts.draw($("marketCanvas"), { ...shared, kind: "market", bars: arrays(), white: marketLine, regimes });
      charts.draw($("sectorCanvas"), {
        ...shared,
        kind: "sector",
        flow: showNet ? s.daily?.flow : undefined,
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
          mainLine: $("mainLine").value,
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
      charts.timeline($("timeline"), snap.days, first, last, setViewport);
    });
  }
  function setViewport(size, stop) {
    span = size;
    last = clip(stop, Math.min(size - 1, today()), today());
    first = Math.max(0, last - size + 1);
    cursor = clip(cursor, first, last);
    sync();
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
      mainLine: $("mainLine").value,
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
    if (!scope && !cohort(tab)) histories.set(key(), { code, q: $("stockSearch").value, scroll: $("members").scrollTop });
    sid = id;
    scope = "";
    const memory = histories.get(key());
    $("stockSearch").value = memory?.q || "";
    filters = filters.filter(k => !Object.hasOwn(drills,k));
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
    if (value && cohort(tab) && !conditions[cohort(tab)](byCode.get(value))) setTab("sector");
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
    if (snap.partial && cohort(next)) { notify("当天没有个股归档，无法统计分布"); return; }
    resetGrid();
    tabState[tab].y = $("sectorList").scrollTop;
    let saved = null;
    if (cohort(next)) {
      if (!cohort(tab) || !ordinary) ordinary = {
        code,
        sid,
        scope,
        q: $("stockSearch").value,
        filters: [...filters],
        order: stockOrder,
        asc: stockAsc,
        y: $("members").scrollTop,
      };
      filters = [cohort(next)];
      autoB1 = true;
      scope = "";
      $("stockSearch").value = "";
    } else if (cohort(tab) && ordinary) {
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
  // A manually selected common pivot keeps the comparison causal. No inferred
  // low or retrospective turning point is used to rank an earlier session.
  let splitSeq = 0;
  async function showSplit() {
    const seq = ++splitSeq, at = snap.days.indexOf($("pivot").value);
    const selected = sector(), second = compare ? sectors.get(peer) : null;
    $("pinPivot").disabled = at <= from || at >= to;
    if ($("pinPivot").disabled) {
      set("splitRows", "选择中间一个交易日作为分界，也可以先把十字线放到该日。");
      return;
    }
    const spans = [[from,at], [at,to], [from,to]];
    const row = (label, values, counts = []) =>
      "<tr><th>" + e(label) + "</th>" + values.map((v,i) =>
        "<td>" + color(v) + (counts[i] ? " <small>(" + counts[i] + ")</small>" : "") + "</td>").join("") + "</tr>";
    const movement = bars => spans.map(([a,b]) => delta(bars,a,b));
    const market = movement(arrays());
    const sectorsToShow = [selected,second].filter(Boolean);
    const heading = label => "<tr><th>" + label + "</th><th>前段</th><th>后段</th><th>全段</th></tr>";
    let rows = heading(modeName() + "活跃市值") + row("全 A",market);
    for (const item of sectorsToShow) rows += row(item.name,movement(item[mode]));
    html("splitRows", "<table>" + rows + "</table>");
    if (!snap.version) return;
    try {
      const stats = await Promise.all(spans.slice(0,2).map(([a,b]) => api("interval",
        {day, start:snap.days[a], end:snap.days[b], version:snap.version})));
      if (seq !== splitSeq || !$("splitDialog").open) return;
      stats.push(interval);
      rows += heading("股价");
      for (const item of sectorsToShow) rows += row(item.name + " · 等权",
        stats.map(v => v.sectors[item.id]), stats.map(v => v.coverage[item.id]?.valid));
      if (code) rows += row(stock().name, stats.map(v => v.stocks[code]));
      html("splitRows", "<table>" + rows + "</table>");
    } catch (err) {
      if (seq === splitSeq) set("splitRows", err.message);
    }
  }
  function openSplit() {
    if (to - from < 2) return notify("统计区间至少需要三个交易日，才能选择分界日。");
    const candidate = cursor > from && cursor < to ? cursor : pin;
    set("splitBasis", feedName(feed) + " · " + day);
    set("splitStart", start());
    set("splitEnd", end());
    html("pivot", option("", "选择分界日") + snap.days.slice(from+1,to).map(d=>option(d,d)).join(""));
    if (candidate > from && candidate < to) $("pivot").value = snap.days[candidate];
    $("splitDialog").showModal();
    showSplit();
  }
  function wireDesk() {
    $("splitView").onclick = openSplit;
    $("pivot").onchange = showSplit;
    $("pinPivot").onclick = () => {
      pin = cursor = snap.days.indexOf($("pivot").value);
      $("splitDialog").close();
      setViewport(span, cursor < first || cursor > last ? Math.min(today(), cursor + Math.floor(span/2)) : last);
      focusList(selection === "sector" ? "sectorList" : "members");
    };
    $("dateJump").onclick = jumpDialog;
    $("dateForm").onsubmit = (ev) => {
      ev.preventDefault();
      jumpDate($("jump").value);
    };
    $("fullDate").onclick = () => jumpDate(calendar.latestQuoted);
    $("lastDate").onclick = () => jumpDate(calendar.latest===calendar.latestQuoted ? calendar.days[0] : calendar.latest);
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
    let bookSeq=0;
    $("book").onchange = async () => {
      resetGrid();
      book = $("book").value;
      const seq=++bookSeq;
      ordinary = null;
      readCards();
      scope = "";
      filters = [];
      autoB1 = false;
      $("stockSearch").value = "";
      toggleB1();
      filterMembers();
      pool.refresh();
      if (!day || busy) return;
      const local=await workspace.load(book,day);
      if (seq!==bookSeq || local.day!==day || busy) return;
      workspace.install(local);
      filterMembers();
      pool.refresh();
      if (local.warning) notify(local.warning,0);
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
    // Global lookup can leave the current filtered universe. Preserve the original
    // reading and scroll positions until an explicit return, day or book change.
    let returnToList;
    const discardReturn = () => {
      returnToList = null;
      $("backList").hidden = true;
    };
    scanner.init({
      api, current:scanContext,
      apply(list,wanted) {
        if(!snap || busy || list.key!==scanner.scopeKey(scanContext()) || !byCode.has(wanted))return;
        discardReturn();resetGrid();
        if(tab!=="sector")setTab("sector");
        shortlist=list;scope=scanScope;
        filters=[];autoB1=false;ordinary=null;selection="stock";
        tabState.sector.q="";$("search").value=$("stockSearch").value="";
        stockOrder=({stock:"ret",rank:"industryRank",flow:"flow",excess:"excess"})[list.sort]||"excess";
        stockAsc=stockOrder==="industryRank";
        orderIndustries();recomputeMembers(wanted);
        renderDesk(true);
        $("sectorList").querySelector("[aria-selected=true]")?.scrollIntoView({block:"nearest"});
        focusList("members");
      }
    });
    $("findStrength").onclick=()=>{ if(!busy && snap) scanner.open(scanList()?.evidence); };
    $("book").addEventListener("change", discardReturn);
    new MutationObserver(() => {
      if (returnToList && returnToList.snapshot !== snap) discardReturn();
    }).observe($("desk"), { attributeFilter: ["inert"] });
    document.addEventListener("terminal:locate", ({detail}) => {
      if (busy || !snap || detail.day !== day || !sectors.has(detail.sectorId)) return;
      if (detail.code && stockRows.some(row => row.code === detail.code)
          && sectorRows.some(row => row.id === detail.sectorId)) {
        chooseStock(detail.code);
        return;
      }
      if (!returnToList) {
        returnToList = {
          snapshot: snap, sid, code, tab, mode, pin, cursor, span, first, last, from, to, period, interval,
          stockOrder, stockAsc, filters: [...filters], scope, autoB1, ordinary: structuredClone(ordinary),
          peer, compare, selection, tabs: structuredClone(tabState), search: $("stockSearch").value,
          membersY: $("members").scrollTop, sectorsY: $("sectorList").scrollTop,
        };
        const filtered = scope || filters.length || $("stockSearch").value || tabState[tab].q;
        $("backList").textContent = (filtered ? "筛选外 · " : "") + "↩ 返回原列表";
        $("backList").hidden = false;
      }
      locate(detail);
      if (tabState[tab].q && !sectorRows.some(row => row.id === sid)) {
        tabState[tab].q = "";
        orderIndustries();
        industryTable();
      }
      $("sectorList").querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    });
    $("backList").onclick = () => {
      if (busy || !returnToList || returnToList.snapshot !== snap) return;
      ++intervalSeq;
      resetGrid();
      ({sid, code, tab, mode, pin, cursor, span, first, last, from, to, period, interval,
        stockOrder, stockAsc, filters, scope, autoB1, ordinary, peer, compare, selection} = returnToList);
      Object.assign(tabState, returnToList.tabs);
      $("stockSearch").value = returnToList.search;
      calcSectors();
      recomputeMembers(code);
      renderDesk();
      $("members").scrollTop = returnToList.membersY;
      $("sectorList").scrollTop = returnToList.sectorsY;
      $(selection === "stock" ? "members" : "sectorList").focus({preventScroll: true});
      discardReturn();
    };
    $("desk").onclick = (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const d = b.dataset;
      if (d.tab) setTab(d.tab);
      if (d.sectorSort) changeSort("sector", d.sectorSort);
      if (d.stockSort) changeSort("stock", d.stockSort);
      if (d.sector) {
        chooseSector(d.sector);
        const drill = ev.target.closest("[data-drill]")?.dataset.drill;
        if (drill) {
          scope = "";
          filters = [drill];
          $("stockSearch").value = "";
          filterMembers();
          focusList("members");
        }
      }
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
      if (d.backday !== undefined) goDay(calendar.latestQuoted);
      if (d.mode) {
        resetGrid();
        mode = d.mode;
        calcSectors();
        recomputeMembers(code);
        renderDesk();
        $("sectorList").scrollTop = 0;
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
    $("mainLine").onchange = () => { sync(); paint(); };
    $("sectorFlows").onclick = () => {
      showNet = !showNet;
      sector().netError = false;
      requestNet();
      paint();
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
      charts.wheel(canvas,
        () => snap && !busy && ({ first, last, span, total: snap.days.length }),
        (size, stop, anchor) => { cursor = anchor; setViewport(size, stop); });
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
          mainLine: $("mainLine").value, indicator, span,
        },
      },
    };
    if(scope===scanScope && scanList() && shortlist.codes.includes(code)) {
      caseToken.data.terminal.segment=shortlist.evidence;
    }
    set("caseName", x.name + " · " + code + " · " + day);
    set("caseBook", bookName());
    set(
      "caseContext",
      `${start()} → ${end()}　全 A ${modeName()} ${pct(delta(arrays(), from, to))}　${sector().name} ${pct(
        sector().gain,
      )}　股价 ${pct(x.ret)}　行业内 ${ranking("ret")}　超额 ${sign(x.excess)} 点`,
    );
    if(caseToken.data.terminal.segment) $("caseContext").textContent += "　含区间挖掘依据";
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
      if (!n.code && !n.sectorId) return notify("旧观察未记录标的，已保留原文。");
      const source=n.feed==="native"?"native":"v6";
      const target={...n, mode:n.mode==="chips"?"chips":"volume", pin:n.pin||null};
      if (source!==feed || (n.release && n.release!==calendar.version)) return changeFeed(source,target);
      if (await goDay(n.day, target, true) && (!n.code || code===n.code)) {
        const defaults=!n.mode || !n.span ? "旧观察缺少完整图窗参数，已按可用设置回看。 " : "";
        notify(defaults+n.reason);
      }
    };
  }
  function openNotes() {
    observation = {
      release: calendar.version,
      day,
      feed,
      viewEnd:snap.days[last],
      mainLine: $("mainLine").value, indicator,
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
      storeSave("filters", { name, filters, order: stockOrder, asc: stockAsc }, () => {
        if ($("presetName").value.trim()===name) $("presetName").value = "";
        if ($("presetDialog").open) showPresets();
      });
    };
    $("savedFilters").onclick = (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const saved = storeRead("filters");
      if (b.dataset.remove !== undefined) {
        storeSave("remove", {target:saved[b.dataset.remove].id}, () => {
          if ($("presetDialog").open) showPresets();
        });
        return;
      }
      const p = saved[b.dataset.apply];
      filters = p.filters.filter((k) => Object.hasOwn(conditions, k));
      autoB1 = false;
      stockOrder = Object.hasOwn(stockSorts,p.order) ? p.order : "ret";
      stockAsc = p.asc===true;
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
      const draft = observation;
      storeSave("notes", { ...observation, ...fields }, () => {
        if (draft!==observation || !$("noteDialog").open) return;
        if (JSON.stringify(noteFields()) !== JSON.stringify(fields)) {
          set("message","已保存上次提交的观察。当前修改尚未保存。");
          return;
        }
        $("noteForm").reset();
        set("message","");
        switchNotes(true);
      });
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
    calendar.latestQuoted ||= calendar.latestFull;
    if (!calendar.days.length) {
      $("dateJump").disabled = $("prev").disabled = $("next").disabled = true;
      $("day").innerHTML = option("", "暂无行情");
      notify("本机暂无可回放行情，请查看顶栏数据状态。可用 python3 -m market_pipeline import 指定旧行情目录。", 0);
      return;
    }
    const partial = new Set(calendar.partialDays);
    html(
      "day",
      [...calendar.days]
        .reverse()
        .map((d) => option(d, d + (partial.has(d) ? " · 聚合" : "")))
        .join(""),
    );
    const requested = params.get("day");
    const selected = requested ? calendar.days.filter((d) => d <= requested).at(-1) : calendar.latestQuoted || calendar.latest;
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
      mainLine: params.get("mainLine"), indicator: params.get("indicator"),
      cursor: params.get("cursor"),
      viewEnd: params.get("viewEnd"),
    });
    if (snap && requested===selected && (params.has("segBand") || params.get("scan")==="1")
        && start()===params.get("start") && end()===params.get("end")) {
      const flags=params.has("segFlags") ? params.get("segFlags").split(",").filter(Boolean) : ["ahead"];
      await scanner.open({band:params.get("segBand")||"all",flags,sort:params.get("segSort"),
        cross:params.get("segScope")==="all",pivot:params.get("segPivot")}, params.get("scan")!=="1");
    }
    if (requested && requested !== selected) notify("指定日期无可用数据，已打开 " + selected);
    if (snap?.version && params.get("release") && params.get("release") !== snap.version)
      notify("原卡行情版本与当前版本不同。原始证据仍保留在交易卡中。", 0);
  }
  boot().catch((error) => {
    console.error(error);
    notify(error.message, 0);
  });
})();
