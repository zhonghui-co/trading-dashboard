(() => {
  "use strict";
  if (["#research", "#cases", "#review"].includes(location.hash)) {
    location.replace("/desk" + location.search + location.hash);
    return;
  }
  const $ = (id) => document.getElementById(id),
    all = (q) => [...document.querySelectorAll(q)];
  const board = window.QuoteBoard;
  const chartHistory = window.TerminalHistory,
    charts = window.TradeCharts,
    pool = window.ResearchPool;
  const params = new URLSearchParams(location.search);
  // Existing dated chart, legacy replay and card links must still open their original target.
  if (!location.search && !location.hash) history.replaceState(null,"","/#overview");
  const startOverview = location.hash === "#overview";
  const overview = window.MarketOverview;
  // A shared link from the v6-only desk included its exact start/end pair.
  // Keep that market basis on old links. New links always specify their feed.
  const legacyWindow = !startOverview && !params.has("feed") && params.has("start") && params.has("end") && params.get("day") >= "2010-01-04";
  const feed = params.get("feed") === "v6" || legacyWindow ? "v6" : "native";
  const feedName = (id) => id === "native" ? "历史行情" : "旧版回放 · v6";
  function changeFeed(to, target) {
    const q = new URLSearchParams(location.search);
    q.set("feed", to);
    if (to === "native" && target?.level === "L1") q.set("level","L1");
    else q.delete("level");
    for (const key of ["scan", "segBand", "segPivot", "segFlags", "segScope", "segSort", "segUniverse", "historyStart"]) q.delete(key);
    q.delete("legacyLast");
    q.delete("compactCount");
    q.delete("b3");
    if (target) {
      if (!target.viewEnd && Number.isInteger(target.last)) q.set("legacyLast", target.last);
      if (target.signals === false) q.set("signals", "0");
      else q.delete("signals");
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
  const percent = board.share;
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
    pickedDay = null,
    pin = null,
    from = 0,
    to = 0,
    period = 5;
  let indicator = "volume",
    structure = true,
    signals = params.get("signals") !== "0",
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
  let groupL1 = ["asc", "desc"].includes(params.get("l1")),
    l1Ascending = params.get("l1") !== "desc";
  const levelNow = () => snap?.level || (feed === "native" && (params.get("level") === "L1" || (startOverview && !params.has("level"))) ? "L1" : "L2");
  const levelLabel = () => levelNow() === "L1" ? "一级" : "二级";
  const grouped = () => groupL1 && levelNow() === "L2";
  const byParent = new Intl.Collator("zh-CN-u-co-pinyin");
  const patternNames = { b1: "B1", b2: "B2", needle: "单针", brick: "首砖" };
  const rateColumns = {ratio:"b1", b2Rate:"b2", needleRate:"needle", brickRate:"brick"};
  let activePattern = "B1";
  const tabState = Object.fromEntries(
    Object.entries({ sector: "gain", flow: "mf", trend: "trendPct", b1: "b1", width: "breadth" }).map(([key, order]) => [
      key,
      { order, asc: false, q: "", y: 0 },
    ]),
  );
  const configs = {
    sector: {
      gain: "区间活跃涨幅",
      trendPct: "白线高于黄线占比",
      level: "活跃市值",
      d1: "当日活跃涨幅",
      d5: "5日涨幅",
      d20: "20日涨幅",
      excess: "区间超全 A",
      n: "N 结构",
      price: "等权股价涨幅",
      name: "名称",
    },
    flow: { mf: "大单净额", mf5: "5日净额", active: "量能日增", inflow: "净流入家数", share: "净额占比", contrib: "贡献 · 行业净额 / 全 A 量能日增量", name: "名称" },
    trend: { trendPct: "白线高于黄线占比", trend: "白线高于黄线家数", trend5: "5日变化（点）", trend20: "20日变化（点）", trendMove: "占比日变动（点）", gain: "活跃涨幅", name: "名称" },
    b1: { b1: "B1 家数", b2: "B2 家数", needle: "单针家数", brick: "首砖家数",
      ratio: "B1 命中率", b2Rate:"B2 命中率", needleRate:"单针命中率", brickRate:"首砖命中率", members:"成分总数", b1Share: "占全市 B1 比例", gain: "活跃涨幅", name: "名称" },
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
    cap: "总市值",
    code: "代码",
    name: "名称",
  };
  // Sorted values appear alongside the usual quote columns.
  const extraMetrics = {
    flow: ["净额亿", x => cell(x.flow,2,"",true,"","flow")],
    flow5: ["5日亿", x => cell(x.flow5,2,"",true,"","flow5")],
    j: ["J", x => cell(x.j,1,"",false,"","j")],
    volumeRatio: ["量峰比", x => cell(x.volumeRatio,2,"",false,"","volumeRatio")],
    cap: ["市值亿", x => '<span data-reading="cap" title="'+e(board.capText(x.cap))+'">'+
      (finite(x.cap) ? e(board.capText(x.cap).replace(" 亿","")) : "—") + '</span>'],
    code: ["代码", x => '<span data-reading="code" title="'+e(x.code)+'">'+e(x.code.split(".")[0])+'</span>'],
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
  const capName = "总市值≥100亿";
  const capPass = x => finite(x.cap) && x.cap >= 100;
  let capOnly=false;
  const liveFilters = () => capOnly ? [...filters,capName] : filters;
  const mainFilters = Object.keys(conditions);
  Object.assign(conditions, drills);
  let filters = [],
    stockOrder = "ret",
    stockAsc = false,
    autoCohort = false;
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
  function cardURL(id, sourceBook, sourceDay, level) {
    const q = new URLSearchParams({book:sourceBook, day:sourceDay, feed, case:id});
    if (level === "L1") q.set("level","L1");
    return "/desk?" + q + "#cases";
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
          const url = cardURL(c.id,book,day,levelNow());
          return `<a href="${e(url)}">${e(c.day)}　${e(state + price)}　查看卡片 →</a>`;
        })
        .join(""),
    );
  }
  // The header addresses a candle. The replay cutoff changes only by explicit action.
  function showLocation(d) {
    $("locateDay").value = d;
    $("locateDay").title = "定位 K 线 · 复盘截止 " + day;
    $("prev").disabled = !d || d <= calendar.days[0];
    $("next").disabled = !d || d >= day;
  }
  async function locateCandle(d) {
    if (busy || !calendar.days.includes(d)) return;
    if (!snap) return goDay(d);
    if (d > day) {
      notify("当前复盘只含 " + day + " 及以前的行情。要查看后续，请先在日历设为复盘日。");
      return;
    }
    if (overview.showingStocks()) {
      if (overview.locate(d)) showLocation(d);
      else notify("总览中该日没有可定位的个股日 K。可到行情补充更早的历史。");
      return;
    }
    const source = snap;
    const current = charts.stockWindow(soloBars(), first, last);
    const count = current?.count || last - first + 1;
    const leftDate = calendar.days[Math.max(0,calendar.days.indexOf(d)-Math.floor(count/2))];
    if (snap.days[0] > leftDate) {
      if (!await loadYear(leftDate) || snap !== source) return;
    }
    const i = snap.days.indexOf(d);
    if (i < 0) return;
    // A solo stock skips suspensions. Reproject the displayed *real* bars onto the shared calendar.
    const solo = soloBars();
    const scale = current && charts.stockWindow(solo,0,today());
    let anchor = i;
    let width = count, stop = i + Math.floor((count-1)/2);
    if (scale) {
      const {dates,pos} = scale;
      if (pos[i] < 0) {
        charts.refreshGrid();
        notify("该股在选定日期还没有日 K。可恢复三图查看当日市场和行业。");
        return;
      }
      const end = clip(pos[i]+Math.floor((count-1)/2),count-1,dates.length-1);
      stop = dates[end];
      width = stop - dates[end-count+1] + 1;
      if (!solo[i]) {
        anchor = dates[pos[i]];
        notify(d+" 无个股日 K，已定位到此前最近报价 "+snap.days[anchor]);
      }
    }
    cursor = anchor;
    setViewport(width, stop);
    pickedDay = cursor;
    showLocation(snap.days[cursor]);
    if (charts.gridActive()) return charts.refreshGrid();
    const canvas = all(".plot canvas").find(c => c.offsetWidth);
    canvas?.focus({preventScroll:true});
  }
  function stepLocation(delta) {
    if (busy || !snap) return;
    const i = calendar.days.indexOf($("locateDay").value);
    const dates = overview.showingStocks() ? null : soloBars();
    let j = i + delta;
    if (dates) {
      const offset = calendar.days.indexOf(snap.days[0]);
      while (j >= offset && j <= offset+today() && !dates[j-offset]) j+=delta;
    }
    if (j >= 0 && calendar.days[j] <= day) locateCandle(calendar.days[j]);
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
    if (["snapshot","history","interval","strength","flows","trends"].includes(route))
      url.searchParams.set("level", query.level || levelNow());
    if (release && !body) url.searchParams.set("release", release);
    const response = await fetch(
      url,
      body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {},
    );
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "本机数据暂不可读");
    return data;
  }
  function sorted(rows, order, asc, read = item => item[order]) {
    return [...rows].sort((x, y) => {
      const a = read(x),
        b = read(y);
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
    return {day,book,code,sid,mode,feed,level:levelNow(),start:start(),end:end(),days:snap.days,
      version:snap.version,verified:snap.verified,partial:snap.partial,byCode,notify};
  }
  function scanList() {
    return shortlist && snap && scanner.scopeKey(scanContext())===shortlist.key ? shortlist : null;
  }
  let viewportTimer;
  function sync() {
    clearTimeout(viewportTimer);
    const q = new URLSearchParams({ feed, day, book, mode, sector: sid, start: start(), end: end() });
    if (code) q.set("code", code);
    if (levelNow() === "L1") q.set("level","L1");
    if (grouped()) q.set("l1", l1Ascending ? "asc" : "desc");
    if (scope===scanScope && scanList()) {
      const pick=shortlist.evidence;
      q.set("segBand",pick.band);
      q.set("segFlags",pick.flags.join(","));
      q.set("segScope",pick.cross?"all":"sector");
      q.set("segSort",pick.sort);
      if(pick.universe==="legacy") q.set("segUniverse","legacy");
      if(pick.pivot) q.set("segPivot",pick.pivot);
    }
    if (visibleLayers.size < layers.length) q.set("charts", [...visibleLayers].join(","));
    if (snap.days[0] < calendar.days[chartHistory.yearStart(calendar.days,day)]) q.set("historyStart", snap.days[0]);
    q.set("span", span);
    if (soloStock() && last - first + 1 !== span) {
      const count = charts.stockWindow(soloBars(),first,last)?.count;
      if (count) q.set("compactCount", count);
    }
    if (last !== today()) q.set("viewEnd", snap.days[last]);
    if ($("mainLine").value === "ma") q.set("mainLine", "ma");
    if (indicator !== "volume") q.set("indicator", indicator);
    if (soloStock() && soloStudies.length) q.set("studies",soloStudies.join(","));
    if (!signals) q.set("signals", "0");
    if (calendar.version) q.set("release", calendar.version);
    if (period) q.set("period", period);
    if (pin !== null) q.set("pin", snap.days[pin]);
    if (location.hash==="#overview") q.set("level",levelNow());
    history.replaceState(null, "", "/?" + q + (["#pool","#watchlist","#overview"].includes(location.hash) ? location.hash : ""));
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
  // Only scroll the list, never the page or the neighbouring chart.
  function revealMember() {
    const list = $("members");
    const row = list.querySelector('[aria-selected="true"]');
    if (!row || !list.clientHeight) return;
    const rect = row.getBoundingClientRect();
    const top = list.querySelector(".memberhead").getBoundingClientRect().bottom;
    const bottom = list.getBoundingClientRect().top + list.clientHeight;
    if (rect.top < top) list.scrollTop += Math.floor(rect.top - top);
    else if (rect.bottom > bottom) list.scrollTop += Math.ceil(rect.bottom - bottom);
  }
  function focusList(id) {
    const el = $(id);
    el.focus({ preventScroll: true });
    if (id === "members") revealMember();
    else el.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }
  // Publish the chart snapshot and price benchmark together. A superseded
  // response must not repaint a newer day, even on rapid calendar navigation.
  async function goDay(next, target = {}, restoringNote = false) {
    if (!calendar.days.includes(next)) {
      notify("该日没有交易归档");
      return;
    }
    const level = feed === "native" ? (target.level || (restoringNote ? "L2" : levelNow())) : "L2";
    const switching = snap && level !== levelNow();
    const token = ++epoch;
    clearTimeout(viewportTimer);
    ++intervalSeq;
    resetGrid();
    busy = true;
    $("desk").inert = true;
    $("day").value = next;
    notify("读取 " + next + " 收盘归档…", 0);
    const oldPin = snap?.days[pin],
      previous = day;
    let data, stats, local, a, b;
    const size = Number.isInteger(+target.span) && +target.span >= 10 && +target.span <= 250 ? +target.span : span;
    try {
      const days = calendar.days,
        idx = days.indexOf(next);
      a = target.start || (!period && snap && end() <= next ? start() : days[Math.max(0, idx - (period || 5))]);
      b = target.end || (!period && snap && end() <= next ? end() : next);
      if (!days.includes(a) || !days.includes(b) || a > b || b > next) {
        a = days[Math.max(0, idx - 5)];
        b = next;
        period = 5;
      }
      [data, stats, local] = await Promise.all([
        api("snapshot", {day: next, level, length: idx - chartHistory.yearStart(days, next) + 1}),
        api("interval", { day: next, level, start: a, end: b }),
        workspace.load(book,next),
      ]);
      // Notes from before viewEnd stored a zero-based index into a 250-session window.
      if (!target.viewEnd && Number.isInteger(target.last) && target.last >= 0 && target.last < Math.min(250, idx + 1))
        target = {...target, viewEnd:days[Math.max(0, idx - 249) + target.last]};
      if ((data.level || "L2") !== level || (stats.level || "L2") !== level)
        throw Error("行业层级与请求不符，已保留原图。");
      const earliest = chartHistory.replayStart(days, next, {
        ...target, start:a, pin:Object.hasOwn(target, "pin") ? target.pin : oldPin,
      }, size);
      while (token === epoch && data.days[0] > earliest) {
        const page = await earlierPage(data);
        if (token !== epoch) return;
        chartHistory.prepend(data, page, days);
      }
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
        if (snap) historyControls();
        notify(err.message, 0);
      }
      return;
    }
    if (restoringNote) {
      capOnly = false;
      // Old notes may only have a code and two dates. Never replace working
      // chart state with missing values, or change it on a failed request.
      mode = target.mode === "chips" ? "chips" : "volume";
      period = 0;
      filters = [];
      scope = "";
      autoCohort = false;
      tab = "sector";
      ordinary = null;
      tabState.sector.q = "";
      $("search").value = $("stockSearch").value = "";
    }
    if (switching) {
      // Clear filters tied to the previous industry universe only after the
      // target day, level and earlier pages have been checked successfully.
      scope = "";
      shortlist = ordinary = null;
      compare = false;
      peer = "";
      for (const config of Object.values(tabState)) { config.q = ""; config.y = 0; }
      $("search").value = $("stockSearch").value = "";
      filters = cohort(tab) ? [cohort(tab)] : [];
      autoCohort = !!filters.length;
    }
    // Level changes only replace the industry series. Reuse the selected
    // stock when its price basis and entire calendar are exactly the same.
    const sameView = switching && !restoringNote && previous === next;
    const retained = sameView && target.code === code && snap.version && snap.version === data.version &&
      snap.days.length === data.days.length && snap.days.every((d,i) => d === data.days[i])
      ? bars.get(code) : null;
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
    span = Math.min(size, Math.max(10, snap.days.length));
    last = snap.days.includes(target.viewEnd) ? snap.days.indexOf(target.viewEnd) : today();
    // The same stock can occupy more sessions than its visible candle count.
    if (!retained) first = Math.max(0, last - span + 1);
    cursor = snap.days.includes(target.cursor) ? clip(snap.days.indexOf(target.cursor), first, last) : last;
    const ref = snap.days.indexOf(Object.hasOwn(target, "pin") ? target.pin : oldPin);
    pin = ref >= 0 ? ref : null;
    bars = new Map();
    queries = new Map();
    chartError = "";
    if (target.indicator === "bbi") {
      // Old cards and links selected BBI in a separate price pane, sometimes with MA.
      $("mainLine").value = "zx";
      indicator = "volume";
    } else {
      if (["ma","zx"].includes(target.mainLine)) $("mainLine").value = target.mainLine;
      if (all("[data-indicator]").some(b => b.dataset.indicator === target.indicator)) indicator = target.indicator;
    }
    if (restoringNote) signals = target.signals !== false;
    sectors = new Map(snap.sectors.map((x) => [x.id, x]));
    byCode = new Map();
    for (const s of snap.sectors)
      for (const x of s.stocks) {
        x.sectorId = s.id;
        byCode.set(x.code, x);
      }
    if (retained && byCode.has(code)) {
      applySignals(retained, byCode.get(code), today());
      bars.set(code, retained);
    }
    showLocation(sameView ? target.locatedDay : snap.days[cursor]);
    $("book").value = book;
    historyControls();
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
      autoCohort = false;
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
      autoCohort = true;
    }
    recomputeMembers(wanted);
    // An explicit historical record can still show the actual stock outside
    // today's tradable list. Never replace its evidence with a neighbour.
    if (byCode.get(target.code)?.riskName) {
      code = target.code;
      sid = byCode.get(code).sectorId;
    }
    if (sectorOnly) {
      selection = "sector";
      if (!sectors.has(target.sectorId)) notify("找不到指定行业，已打开当日行业榜。",0);
      else if (restoringNote) code = "";
    }
    if (target.code && !byCode.has(target.code)) {
      code = "";
      notify("当日没有该股可核对的报价。");
    }
    renderDesk(true, code === target.code ? Number(target.compactCount) : null);
    if (sameView && target.clickedDay === snap.days[cursor]) pickedDay = cursor;
    pool.refresh();
    if (target.code && code === target.code) focusList("members");
    if ((sectorOnly || target.code && code === target.code) && innerWidth >= 1000)
      $("sectorList").querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    return true;
  }
  function historyControls() {
    const earliest = snap.days[0], atStart = earliest === calendar.days[0];
    $("loadYear").disabled = atStart;
    set("loadYear", atStart ? "已到最早" : "向前加载一年");
    $("loadYear").title = "已加载 " + earliest + " 至 " + day + "，共 " + snap.days.length +
      " 个交易日。向右拖动查看更早走势，Home 到最早，End 回到最新。";
    set("loadedSince", "起于 " + earliest);
    const choices = snap.days.map(d => option(d, d)).join("");
    html("start", choices);
    html("end", choices);
    $("start").value = start();
    $("end").value = end();
  }

  function earlierPage(snapshot) {
    return api("history", {day:snapshot.day, level:snapshot.level, before:snapshot.days[0], version:snapshot.version || ""});
  }

  async function loadYear(through) {
    if (busy || !snap || snap.days[0] === calendar.days[0]) return;
    const token = epoch, snapshot = snap;
    let selected = code;
    let since = calendar.days[chartHistory.yearStart(calendar.days, snap.days[0])];
    while (through && since > through) {
      const earlier = calendar.days[chartHistory.yearStart(calendar.days,since)];
      if (earlier >= since) break;
      since = earlier;
    }
    $("loadYear").disabled = true;
    set("loadYear", "加载中…");
    notify("");
    busy = true;
    $("desk").inert = true;
    try {
      // Ask for the selected security on the same adjustment basis *before*
      // publishing an earlier year. A failed request leaves all plots intact.
      const readStock = async symbol => symbol
        ? (await api("charts", {day, since, version:snapshot.version, codes:symbol}))[symbol]
        : null;
      // Build a private chain of years. Never publish a half-loaded position.
      const history = {...snapshot, sectors:snapshot.sectors.map(s => ({...s})),
        market:{...snapshot.market, regimes:{...snapshot.market.regimes}, marks:{...snapshot.market.marks}}};
      const extend = async () => {
        while (history.days[0] > since && token === epoch) {
          const page = await earlierPage(history);
          chartHistory.prepend(history,page,calendar.days);
        }
      };
      const result = await Promise.all([extend(), readStock(selected)]);
      let chart = result[1];
      // A previously started interval calculation can change the selected stock
      // through the active filters, even while the chart pane is inert.
      while (epoch === token && snap === snapshot && code !== selected) {
        selected = code;
        chart = await readStock(selected);
      }
      if (epoch !== token || snap !== snapshot) return;
      if (selected && (!chart || chart.bars.length !== history.days.length))
        throw Error("个股与行情日历不一致，已保留原图。");
      const count = history.days.length - snapshot.days.length;
      snapshot.days = history.days;
      Object.assign(snapshot.market,history.market);
      // Keep each sector's identity and any live calculations that finished during loading.
      snapshot.sectors.forEach((row,i) => {
        for (const k of ["volume","chips","volumeWhite","chipsWhite"]) row[k] = history.sectors[i][k];
      });
      first += count;
      last += count;
      from += count;
      to += count;
      cursor += count;
      if (pin !== null) pin += count;
      if (pickedDay !== null) pickedDay += count;
      bars = new Map();
      queries = new Map();
      if (selected) {
        applySignals(chart, byCode.get(selected), today());
        bars.set(selected, chart);
      }
      chartError = "";
      for (const row of snap.sectors) {
        row.daily = null;
        row.loading = row.netError = false;
      }
      // Manual expansion may reveal more N pivots. Locating a candle must
      // never re-rank the user's table, even when the chart loads older data.
      if (!through) {
        const scrollTop = $("sectorList").scrollTop;
        calcSectors();
        industryTable();
        $("sectorList").scrollTop = scrollTop;
      }
      requestNet();
      sync();
      paint();
      // No full-width toast over the toolbar. Repeated loads stay one click away.
      $("loadYear").animate([{backgroundColor:"#226589"}, {backgroundColor:"transparent"}], 600);
      return true;
    } catch (error) {
      if (token === epoch) notify(error.message);
    } finally {
      if (token === epoch) {
        busy = false;
        $("desk").inert = false;
        historyControls();
      }
    }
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
      if ((data.level || "L2") !== levelNow() || version !== data.version) throw Error("归档已更新，请重载本日。");
      notify("");
      interval = data;
      from = snap.days.indexOf(data.start);
      to = snap.days.indexOf(data.end);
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
        ratio: percent(s.signalCounts.B1, s.signalValid?.B1 ?? s.b1Valid),
        b2Rate: percent(s.signalCounts.B2,s.signalValid?.B2),
        needleRate: percent(s.signalCounts["单针"],s.signalValid?.["单针"]),
        brickRate: percent(s.signalCounts["首砖"],s.signalValid?.["首砖"]),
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
  function industryValue(s, order) {
    const pattern = tab === "b1" && patternNames[order];
    return pattern ? s.signalCounts[pattern] : s[order];
  }
  function orderIndustries() {
    const { q, order, asc } = tabState[tab];
    const term = lower(q);
    sectorRows = sorted(snap.sectors.filter(s => match(s,q) || lower(s.l1 || "").includes(term)),
      order, asc, s => industryValue(s, order));
    // A stable second sort keeps the current ranking within each parent.
    if (grouped()) sectorRows.sort((a,b) => {
      if (!a.l1 || !b.l1) return Number(!a.l1) - Number(!b.l1);
      return byParent.compare(a.l1,b.l1) * (l1Ascending ? 1 : -1);
    });
  }
  function changeLevel(level, sectorId) {
    if (!snap || busy || feed !== "native" || level === levelNow()) return;
    // An empty signal cohort has no selected stock. Use a dated member to
    // keep the same branch of the classification when switching levels.
    const anchor = code || sector().stocks.find(x => x.canObserve)?.code;
    // Crossing the chart on the way to a level button moves the hover
    // cursor. Only an explicit location or clicked candle survives a switch.
    const locatedDay = $("locateDay").value, clickedDay = snap.days[pickedDay];
    return goDay(day, {
      level, sectorId, code: sectorId ? undefined : anchor,
      start:start(), end:end(), historyStart:snap.days[0], viewEnd:snap.days[last],
      locatedDay, clickedDay, cursor:clickedDay || locatedDay, pin:snap.days[pin], span,
    });
  }
  function changeGrouping(reverse = false) {
    resetGrid();
    selection = "sector";
    if (reverse) l1Ascending = !l1Ascending;
    else groupL1 = !groupL1;
    for (const config of Object.values(tabState)) config.y = 0;
    orderIndustries();
    industryTable();
    $("sectorList").scrollTop = 0;
    sync();
  }
  function legacyList() {
    return scope === scanScope && scanList()?.evidence.universe === "legacy";
  }
  function universe() {
    if(scope===scanScope) {
      const list=scanList();
      if(list) return list.codes.map(k=>byCode.get(k)).filter(Boolean);
      scope="";
    }
    if (!scope) return sector().stocks.filter(x => !x.riskName);
    if (scope === "@cards:holding" || scope === "@cards:planned" || scope === "@cards:watching") {
      return [...new Set(activeCards.filter((c) => c.status === scope.slice(7)).map((c) => c.code))]
        .map((c) => byCode.get(c))
        .filter(Boolean);
    }
    const group = pool.groups().find((g) => "group:" + g.id === scope);
    if (!group) {
      scope = "";
      return sector().stocks.filter(x => !x.riskName);
    }
    const codes = new Set(group.codes);
    for (const id of group.sectorIds) for (const x of sectors.get(id)?.stocks || []) codes.add(x.code);
    return [...codes].map((c) => byCode.get(c)).filter(x => x && !x.riskName);
  }
  function selectionSteps() {
    const steps = filters.map(label => ({label, test: conditions[label]}));
    const query = $("stockSearch").value;
    if (query) steps.push({label:"搜索匹配", search:true, test:x => match(x,query)});
    if (capOnly) steps.push({label:"市值达标", cap:true, test:capPass});
    return steps;
  }
  function recomputeMembers(wanted, choose = true) {
    // Old card replays are one-way. Leaving the replay must not make
    // an unlabelled legacy universe available in the normal scope menu.
    if (shortlist?.evidence.universe === "legacy" && !legacyList()) shortlist = null;
    const steps = selectionSteps();
    stockRows = sorted(
      universe().filter(x => steps.every(step => step.test(x))),
      stockOrder,
      stockAsc,
    );
    if (!choose) return;
    const next = stockRows.find((x) => x.code === wanted) || stockRows[0];
    code = next?.code || "";
    if (next && scope) sid = next.sectorId;
  }
  const cohort = (id) => id === "b1" ? activePattern : id === "trend" ? "白>黄" : null;
  function toggleCohort() {
    const required = cohort(tab);
    if (required && !filters.includes(required)) {
      filters.push(required);
      autoCohort = true;
    } else if (!required && autoCohort) {
      filters = filters.filter(k => !["白>黄",activePattern].includes(k));
      autoCohort = false;
    }
  }

  const shortHead = {d1:"日活跃",gain:"段活跃",price:"等权价",trendPct:"白>黄",mf:"大单净",
    mf5:"5日净",active:"量能增",breadth:"日上涨",periodUp:"段上涨",top:"前三占比"};
  function header(label, order, kind, title) {
    const selected = kind === "sector" ? tabState[tab] : { order: stockOrder, asc: stockAsc };
    const active = selected.order === order;
    const name=kind==="sector" && shortHead[order]
      ? '<span class="long-head">'+label+'</span><span class="short-head">'+shortHead[order]+'</span>' : label;
    return `<button title="${e(title || label)}" class="${active ? "sorted" : ""}" data-${kind}-sort="${order}">${name}${
      active ? (selected.asc ? "↑" : "↓") : ""
    }</button>`;
  }
  function cell(v, d = 2, unit = "", signed = true, title = "", key = "") {
    const content = finite(v) ? (signed ? sign(v, d) : fmt(v, d)) + unit : "—";
    return `<span data-reading="${key}" class="${signed ? tone(v) : ""} ${content.length > 6 ? "wide" : ""}" title="${e(title || content)}">${content}</span>`;
  }
  const ratio = (n, d) => (d > 0 ? n + "/" + d : "—");
  const label = (s, mark = "") => `<span class="${s.name.length > 5 || (mark && s.name.length === 5) ? "wide" : ""}">${e(s.name)}${mark}</span>`;
  const stripHelp = {
    trend: "近 20 日白线高于黄线家数 / 双线可判定家数",
    up: "近五日当日上涨家数 / 涨跌可判定家数",
    flow: "近五日大单净额（亿元），按每天在籍成分汇总，各行独立缩放",
  };
  const stripHint = kind => stripHelp[kind] + "，左早右晚" +
    (kind === "flow" ? "" : "。纵轴 0～100%，每天按当日成分计算");
  function strip(s, kind) {
    if (kind === "trend") {
      const line=s.trendSeries ? board.spark(s.trendSeries) : snap.trendError ? "—" : "…";
      return '<span class="day-strip spark" data-trend-preview title="'+e(stripHint(kind))+'">'+line+'</span>';
    }
    const flow = kind === "flow";
    const data = s.recent || [];
    const readings = data.map(d => flow ? d.flow : percent(d[kind], kind === "trend" ? d.trendValid : d.valid));
    const limit = flow ? Math.max(.01, ...readings.filter(finite).map(Math.abs)) : 100;
    const title = data.map((d,i) => d.day + "　" + (flow ?
      sign(d.flow) + " 亿，覆盖 " + ratio(d.flowCount, d.quoted) :
      ratio(d[kind], kind === "trend" ? d.trendValid : d.valid) + " 家　" + fmt(readings[i],1) + "%")).join("\n");
    return '<span class="day-strip" title="' + e(stripHint(kind) + "\n" + (title || "无逐日记录")) + '">' +
      readings.map(v => '<i class="' + (finite(v) ? (flow ? tone(v) : "series") : "gap") +
      '" style="height:' + (finite(v) ? (flow ? Math.max(2, Math.round(14 * Math.abs(v)/limit)) : 14 * v/limit) : 1) + 'px"></i>').join("") + '</span>';
  }
  // The longer series is loaded only on demand. Avoid republishing an earlier day or level.
  async function loadTrends(source) {
    if (source.trendStatus) return;
    source.trendStatus="loading";
    try {
      const result=await api("trends",{day:source.day,version:source.version || "",level:source.level});
      board.parseTrends(result,source,feed);
      source.trendStatus="ready";
    } catch (err) {
      source.trendStatus="failed";
      source.trendError=err.message;
    }
    if (snap!==source) return;
    if (pool.isOverview()) overview.refresh();
    if (tab!=="trend") return;
    const y=$("sectorList").scrollTop;
    orderIndustries();
    industryTable();
    $("sectorList").scrollTop=y;
  }
  let trendWindow="trend20";
  function industryTable() {
    const { order, asc, q } = tabState[tab];
    all("[data-tab][role=tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === tab));
    html("sort", options(configs[tab]));
    $("sort").value = order;
    $("search").value = q;
    set("reverse", asc ? "↑" : "↓");
    const local = !snap.versions.flow;
    if (tab==="trend") loadTrends(snap);
    const readCtx={day,prev:snap.days.at(-2)||"无前日",start:start(),end:end(),today:today(),from,to,
      mode,modeLabel:modeName(),legacy:!local,interval};
    const help=board.help({...readCtx,mode:modeName()});
    $("trendPeriod").hidden=tab!=="trend";
    $("trendPeriod").textContent=trendWindow==="trend5"?"5日 ⇄":"20日 ⇄";
    $("sectorList").dataset.window=trendWindow;
    const extra = {level:"活跃亿",d5:"5日%",d20:"20日%",excess:"超额点",n:"结构"};
    const lastFlow = ["contrib","share"].includes(order) ? order : local ? "inflow" : "share";
    const cols = {
      sector: [
        extra[order] ? [extra[order], order] : ["当日活跃", "d1"],
        ["区间活跃", "gain"], ["等权股价", "price"], ["白>黄占比", "trendPct"],
      ],
      flow: [
        ["大单净额", "mf"], ["5日净额", "mf5"], ["量能日增", "active"],
        [lastFlow === "inflow" ? "流入家" : lastFlow === "share" ? "占比%" : "贡献%", lastFlow],
        ...(local ? [["近五日", "strip"]] : []),
      ],
      trend: [["白>黄", "trend"], ["占比", "trendPct"], ["5日差", "trend5"], ["20日差", "trend20"], ["近20日", "strip"]],
      b1: [["成分", "members"], ...Object.entries(patternNames).map(([key,name]) => [name,key])],
      width: [["当日上涨", "breadth"], ["区间上涨", "periodUp"], ["前三净入占比", "top"], ["5日上涨", "strip"]],
    }[tab];
    const stripKind = {trend:"trend", width:"up", flow:"flow"}[tab];
    const rateColumn = tab === "b1" && rateColumns[order];
    const b1Title = "B1 命中家数，分母见下方具备 B1 判断条件的家数。点击排序";
    const groupL1 = grouped();
    for (const button of all("[data-industry-level]")) {
      press(button, button.dataset.industryLevel === levelNow());
      button.disabled = feed !== "native";
      if (button.disabled) button.title = "旧版回放使用二级行业，请返回本机行情后切换";
    }
    $("sort").setAttribute("aria-label", "申万" + levelLabel() + "行业排序");
    $("groupL1").hidden = levelNow() === "L1";
    press($("groupL1"),groupL1);
    $("groupL1").title = groupL1 ? "取消申万一级归类，恢复二级全榜" : "按申万一级行业归类，组内沿用当前排序";
    $("sectorList").classList.toggle("grouped",groupL1);
    const parentHead = groupL1
      ? `<button data-parent-sort title="按申万一级行业名称反向排列，组内顺序不变">一级${l1Ascending ? "↑" : "↓"}</button>`
      : "<span>#</span>";
    let source = `<div class="listhead">${parentHead}${header(groupL1 ? "二级" : "行业", "name", "sector")}${cols
      .map(([l, k]) => k === "strip"
        ? `<span title="${e(stripHint(stripKind))}">${l}</span>`
        : k === rateColumn ? header(l+"率",order,"sector",l+" 命中家数 / 可判家数。点击反向排序，下拉框可切回家数")
        : header(l, k, "sector", k === "b1" ? b1Title : help[k] || configs[tab][k]))
      .join("")}</div>`;
    for (const [i, s] of sectorRows.entries()) {
      const parent = s.l1 || "待核";
      const boundary = groupL1 && (!i || sectorRows[i-1].l1 !== s.l1);
      const firstCell = groupL1 ? e(parent) : (finite(industryValue(s, order)) || order === "name" ? i + 1 : "—");
      source += `<button tabindex="-1" class="listrow${boundary ? " parent-start" : ""}" data-sector="${e(s.id)}" aria-selected="${s.id === sid}" title="${e(
        "申万一级 " + (levelNow() === "L1" ? "" : parent + " · ") + s.name + " · " + s.id + " · " + s.shape.detail,
      )}"><span>${firstCell}</span>${label(s)}`;
      for (const [, k] of cols) {
        if (k === "strip") {
          source += strip(s, stripKind);
        } else if (k === "members") {
          source += cell(s.members,0,"",false,help.members,k);
        } else if (tab === "b1") {
          const pattern = patternNames[k], count = s.signalCounts[pattern];
          if (count == null) source += '<span class="missing" title="缺少可判断的' + pattern + '数据">—</span>';
          else {
            const valid=s.signalValid?.[pattern];
            const caption = day+" · "+s.name+"　成分 "+s.members+" 家，"+
              ratio(count,valid)+" 家命中/可判　"+fmt(percent(count,valid))+"%";
            source += '<span data-pattern="' + pattern + '" class="' + (count ? "hot" : "zero") + (k === rateColumn ? " rate" : "") +
              '" title="' + pattern + ' · ' + caption + '，点击查看对应名单">' +
              (k === rateColumn ? fmt(s[order]) + "%" : count) + '</span>';
          }
        } else if (["breadth","periodUp","trend","inflow"].includes(k)) {
          const [v, total, drill] = {
            breadth: [s.up, s.valid, "当日涨"],
            periodUp: [interval.advancing?.[s.id], interval.coverage[s.id]?.valid, "区间涨"],
            trend: [s.trend, s.trendValid, "白>黄"],
            inflow: [s.inflow, s.flowCount, "净流入"],
          }[k];
          const hint = help[k]+" · "+ratio(v,total)+" 家，"+fmt(percent(v,total))+"%";
          const drillAttr = total && finite(v) ? ' data-drill="' + drill + '" title="' + hint + '，点击查看符合条件的非 ST 股票"' : "";
          source += '<span' + drillAttr + '>' + ratio(v,total) + '</span>';
        } else if (k === "n") source += color(s.n, e(s.shape.label));
        else {
          const title=board.explain(s,k,readCtx);
          const unit=["d1","gain","d5","d20","price","top","trendPct","share","contrib"].includes(k) ? "%" : "";
          if (k==="top" && !finite(s.top) && !s.flowIncomplete && s.flowCount>0)
            source+='<span class="dim" title="'+e(title)+'">无净入</span>';
          else source+=cell(s[k],k==="level"?0:2,unit,!["top","level","trendPct"].includes(k),title,k);
        }
      }
      source += "</button>";
    }
    $("sectorList").dataset.tab = tab;
    $("sectorList").dataset.rate = rateColumn || "";
    $("sectorList").classList.toggle("with-strip", tab==="flow" && local);
    html("sectorList", source + (sectorRows.length ? "" : empty("未找到行业，按 Esc 清空搜索。")));
    const unassigned = sectors.has("UNCLASSIFIED");
    const count = sectorRows.filter(s => s.id !== "UNCLASSIFIED").length;
    set("listCount", tab==="flow" ? "单位 亿元" : count + " / " + (snap.sectors.length - Number(unassigned)) + " 行业" + (unassigned ? " + 待核" : ""));
    $("sectorGrid").disabled = !sectorRows.length;
    sectorFoot();
  }
  function sectorFoot() {
    const s = sector(),
      i = sectorRows.indexOf(s);
    const prefix = i < 0 ? '已选在筛选外 <button data-clear="sector">显示</button>'
      : grouped() ? e(s.l1 || "待核") + " / " + e(s.name)
      : `${e(s.name)} ${tab==="flow" && s.flowIncomplete ? "待核" : "#"+(i+1)}`;
    const detail =
      tab === "flow"
        ? "净额 " + sign(s.mf) + " 亿 · 5日 " + sign(s.mf5) + " 亿"
        : tab === "b1"
          ? "成分 "+(s.members??"—")+" · 可选 "+s.stocks.filter(x=>!x.riskName).length+" · "+activePattern+" "+
            (s.signalCounts[activePattern] == null ? "暂不可判" : ratio(s.signalCounts[activePattern],s.signalValid?.[activePattern])+
              " · "+fmt(percent(s.signalCounts[activePattern],s.signalValid?.[activePattern]))+"%")
          : tab === "trend" ? "白>黄 " + ratio(s.trend, s.trendValid) + (snap.trendError ?
            '　趋势未载入<button id="retryTrends" title="'+e(snap.trendError)+'">重试</button>' :
            snap.trendStatus==="loading"?"　读取 20 日趋势…":"　5日 "+sign(s.trend5)+" · 20日 "+sign(s.trend20)+" 点")
          : tab === "width" ? "当日涨 " + ratio(s.up,s.valid) + " · 正流入前三 " + (finite(s.top)?fmt(s.top)+"%":s.flowIncomplete||!s.flowCount?"—":"无净入")
          : `区间${modeName()} ${color(s.gain)}　超全 A ${color(s.excess, sign(s.excess) + " 点")}`;
    let display = detail;
    if (tab === "b1") {
      const rate = patternNames[rateColumns[tabState.b1.order]];
      const watching = filters.filter(k => Object.values(patternNames).includes(k)).join("+");
      const sortHint = rate ? "按"+rate+"率排 · " : "";
      if (!watching) display = sortHint+"未限定定式";
      else if (sortHint || watching!==activePattern) {
        display = sortHint+"正看 "+watching;
        if (watching===activePattern) display += " "+ratio(s.signalCounts[activePattern],s.signalValid?.[activePattern]);
      }
    }
    html("listFoot", prefix + "　" + display);
    $("listFoot").title=$("listFoot").textContent+(display===detail?"":" · "+detail)+(tab==="b1" && activePattern==="B1" ? " · 占全市 B1 "+(finite(s.b1Share)?fmt(s.b1Share)+"%":"—"):"");
    const marked = $("sectorList").querySelector(".active-pattern");
    if (marked) marked.classList.remove("active-pattern");
    if (tab === "b1" && filters.includes(activePattern))
      $("sectorList").querySelector('[aria-selected=true] [data-pattern="' + activePattern + '"]')?.classList.add("active-pattern");
    $("listFoot").hidden=tab==="flow" && i>=0;
    $("flowRead").hidden = tab !== "flow";
    set(
      "flowRead",
      snap.versions.flow
        ? "v6-flow 原榜 · 净额与量能增量均为亿元"
        : `${s.name} · 大单日覆盖 ${ratio(s.flowCount,s.stocks.length)} · 5日 ${ratio(s.flow5Count,s.stocks.length)}`,
    );
    if (!snap.flow.length) set("flowRead", "本日无资金归档");
    if (snap.flowSummary?.offsetting && !s.flowIncomplete)
      set("flowRead", snap.versions.flow ? "v6 原榜 · 正负抵消，净额占比易失真" :
        `日 ${ratio(s.flowCount,s.stocks.length)} · 5日 ${ratio(s.flow5Count,s.stocks.length)} · 正负抵消，占比易失真`);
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
    if (tab==="flow") $("flowRead").title += " · "+$("listFoot").textContent;
  }
  function badges(x) {
    const values = x.signals.filter(v => Object.values(patternNames).includes(v));
    if (conditions["白>黄"](x)) values.push("白>黄");
    if (!values.length) return "";
    const details = values.map(v => v === "白>黄"
      ? "趋势 · 白线高于黄线（白线 " + fmt(x.white) + "，黄线 " + fmt(x.yellow) + "）"
      : "定式 · " + v + "　" + charts.patternRule(v) + (v === "B1" ? "（当日 J " + fmt(x.j) + "）" : ""));
    const title = [day + " · " + x.name, ...details].join("\n");
    const tags = values.map(v => '<b class="' + (v === "白>黄" ? "state" : "pattern") + '">' + e(v) + '</b>');
    const dense = values.length > 2 && values.includes("单针") && values.includes("首砖");
    return '<span class="member-tags' + (dense ? ' dense' : '') + '" title="' + e(title) + '">' + tags.join("") + '</span>';
  }
  function memberTable() {
    const s = sector(),
      base = universe();
    $("capOnly").checked=capOnly;
    $("capOnly").disabled=legacyList();
    const missingCap=base.filter(x=>!finite(x.cap)).length;
    $("capLabel").title=legacyList() ? "旧卡原名单仅供回看，退出后可筛选" :
      day+" 个股总市值 ≥100 亿元，缺市值 "+missingCap+" 家，勾选后排除。行业统计不变。";
    html(
      "scope",
      option("", levelLabel() + "成分股") +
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
    const groupName = scope ? $("scope").selectedOptions[0].textContent : s.name;
    const labelText = [groupName, filters.join("+")].filter(Boolean).join(" · ");
    html("memberTitle", "<span>" + e(labelText) + '</span><span id="memberPosition"></span>');
    $("memberTitle").title = labelText + " · 名单位置 / 当前筛选 " + stockRows.length + " 只 · 可列 " + base.length + " 只" +
      (scope ? "" : " · 全行业已排除风险警示 " + (s.stocks.length-base.length) + " 只。行业统计保留原口径。");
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
            `<button title="${e(key === "缩量" ? "复盘日成交量低于上一交易日，量/昨量＜1。缺少可比较成交量时不入选。与量峰比分开计算" : key === "领先" ? "区间股价涨幅超过行业等权均值" : key === "单针" ? "选股用长端≥70，副图从60开始标记" : key + " · 单项数量，多选取交集")}" data-filter="${e(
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
      s.id==="UNCLASSIFIED" ? "当日申万" + levelLabel() + "归属待核 · 不计算行业排名与超额" : scope
        ? `跨行业 · 超额按每只股票所属行业计算`
        : `涨 ${ratio(s.up, s.valid)}　B1 ${ratio(s.b1, s.b1Valid)}　等权 ${color(s.price)}（${peers}）`,
    );
    if(scope===scanScope && scanList()) {
      const proof=shortlist.evidence;
      set("breadth", legacyList() ? "旧卡原名单（可能含 ST）· 请重新挖掘后建卡" : (proof.cross?"跨行业":"同行成分")+" · "+(proof.pivot?"分界 "+proof.pivot+" · ":"")+"原行业名次 · 点区间挖掘调整");
    }
    const drill = filters.find(k => k in drills);
    const pattern=filters.find(k=>Object.values(patternNames).includes(k));
    let drillSummary="";
    if (drill && !scope) {
      const present=s.stocks.filter(drills[drill]).length;
      const allowed=base.filter(drills[drill]).length;
      const total=drill==="区间涨" ? interval.advancing?.[s.id] : present;
      drillSummary=finite(total)
        ? drill+" "+total+" · 可列 "+allowed+" · 风险警示 "+(present-allowed)+
          (drill==="区间涨" ? " · 无报价 "+(total-present) : "")
        : drill+" 暂不可判";
      set("breadth",drillSummary);
    } else if (!scope && pattern && filters.length===1 && tab==="b1") {
      const count=s.signalCounts[pattern], valid=s.signalValid?.[pattern];
      set("breadth",pattern+" "+(count==null?"暂不可判":ratio(count,valid)+" · 命中率 "+fmt(percent(count,valid))+"%"));
    }
    const searching = !!lower($("stockSearch").value);
    const whiteOnly = !scope && filters.length === 1 && filters[0] === "白>黄" && !searching;
    if (!scope && !drill && filters.includes("白>黄")) {
      const valid = finite(s.trend) && s.trendValid > 0;
      const allowed = base.filter(conditions["白>黄"]).length;
      const risk = s.stocks.filter(x => x.riskName && conditions["白>黄"](x)).length;
      drillSummary = !valid ? "白>黄 暂不可判"
        : "白>黄 " + s.trend + " · 风险警示 " + risk + " · 可选 " + allowed;
      if (whiteOnly && capOnly) drillSummary += " · 百亿 " + stockRows.length;
      if (!whiteOnly && !capOnly) drillSummary += " · 交集 " + stockRows.length;
      set("breadth",drillSummary);
    }
    if (capOnly) {
      const steps=selectionSteps().filter(step => !step.cap);
      const preCap=base.filter(x=>steps.every(step => step.test(x)));
      const missing=preCap.filter(x=>!finite(x.cap)).length;
      const basis = searching ? (filters.length ? "搜索交集" : "搜索匹配") :
        filters.length===1 ? filters[0] : filters.length ? "条件交集" : "筛选前";
      const text=basis+" "+preCap.length+" 家 · 市值达标 "+stockRows.length+" 家"+
        (missing?" · 缺市值 "+missing+" 家":"");
      if (!whiteOnly) set("breadth",text);
      $("breadth").title=[drillSummary,text,$("capLabel").title].filter(Boolean).join(" · ");
    } else $("breadth").title=$("breadth").textContent;
    if (drill) $("breadth").insertAdjacentHTML("afterbegin",'<button data-filter="'+drill+'" title="取消'+drill+'筛选">×</button> ');
    const cols = [
      ["名称", "name"],
      ["收盘", "close"],
      ["当日%", "changePct"],
      ["区间%", "ret"],
      ["超额", "excess"],
    ];
    const extra = extraMetrics[stockOrder];
    if (extra) cols.push([extra[0],stockOrder]);
    $("members").classList.toggle("show-metric",!!extra);
    const originalRank = sid !== "UNCLASSIFIED" || !!scope;
    const rankTitle = "所在行业的原区间涨幅名次。当前名单位置见标题";
    const rankHead = originalRank ? header("原名次","industryRank","stock",rankTitle) : "<span>#</span>";
    const head = `<div class="memberhead">${rankHead}${cols
      .map(([l, k]) => header(l, k, "stock", stockSorts[k] + (k === "excess" ? "（百分点）" :
        ["flow","flow5","cap"].includes(k) ? "（亿元）" : "")))
      .join("")}</div>`;
    const rows = stockRows.map((x, i) => {
      const hint = [
        x.code,
        x.name,
        sectors.get(x.sectorId).name,
        ...x.signals,
        ...(conditions["白>黄"](x)?["白>黄"]:[]),
        "总市值 "+board.capText(x.cap),
        "大单净额 " + sign(x.flow) + " 亿",
        "5日净额 " + sign(x.flow5) + " 亿",
        "J " + fmt(x.j, 1),
        "量/前20峰 " + fmt(x.volumeRatio),
      ].join(" · ");
      return `<button tabindex="-1" class="member" data-stock="${e(x.code)}" aria-selected="${x.code === code}" title="${e(
        hint,
      )}"><span title="行业区间排名 ${x.industryRank || "—"} · 列表位置 ${i+1}">${originalRank ? x.industryRank || "—" : i+1}</span>${label(x, badges(x))}${cell(
        x.close,
        2,
        "",
        false,
      )}${cell(x.changePct)}${cell(x.ret)}${cell(x.excess)}${extra ? extra[1](x) : ""}</button>`;
    });
    html(
      "members",
      head +
        (rows.join("") ||
          empty(
            snap.partial
              ? "本日仅有聚合归档。"
              : !base.length
                ? "无可列标的，请检查复盘日报价与风险警示。"
                : board.emptySelection(base,selectionSteps()),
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
    // Keep the full-industry totals. Risk names cannot be navigation shortcuts.
    const base = positive.slice(0, 3).concat(negative.slice(0, 3)).filter(x => !x.riskName);
    box.innerHTML =
      '<div><div class="flow-summary"><b>' +
      e(s.name) +
      ' · 资金分布</b><span title="全行业统计，明细不列风险警示股">净流入 ' +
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
    const outside = x && idx < 0 && x.canObserve && !legacyList();
    set("makeCase", outside ? "给" + x.name + "建卡" : "建交易卡");
    $("makeCase").classList.toggle("named-case", !!outside);
    set("memberPosition", " · " + (idx < 0 ? stockRows.length + " 家" : (idx + 1) + "/" + stockRows.length));
    if (snap.partial) {
      html(
        "memberFoot",
        "行业归档 · 个股缺失 " +
          (calendar.latestQuoted ? "<button data-backday>回到 " + calendar.latestQuoted + "</button>" : ""),
      );
      return;
    }
    if (x?.riskName && idx < 0) {
      set("memberFoot", x.name + " · 仅查历史，普通选股已排除风险警示股");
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
        .slice(0, 3)
        .filter(v => !v.riskName);
    const led = leaders.map((v) => v.name + " " + sign(v.flow) + " 亿").join(" · ");
    const text = `正流入前三 ${
      finite(s.top3InflowShare) ? fmt(s.top3InflowShare, 1) + "%" : "—"
    }　`;
    const trigger = scope || !s.flowCount ? text : '<button id="flowToggle">' + text.trim() + "</button> ";
    html("memberFoot", trigger + leaders.map((v) => `<button data-leader="${e(v.code)}">${e(v.name)}</button>`).join(""));
    $("memberFoot").title = "全行业正流入前三占比，风险警示股不列快捷入口。" + led;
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
    $("track").disabled = !x;
    for (const id of ["makeCase", "noteToCase"]) {
      $(id).disabled = !x?.canObserve || legacyList();
      $(id).title = legacyList() ? "旧卡按原名单回放，请重新挖掘后建卡。" : x && !x.canObserve ? "证券简称待核对或处于风险警示范围，当前交易卡不接受该证券。" : "";
    }
    if (x && !x.canObserve) set("quoteDay", day + " · 风险警示或简称待核对，仅看行情");
    const starred = x && pool.isStarred();
    $("star").disabled = !x?.canObserve;
    $("star").title = !x ? "请先选择有报价的个股" : !x.canObserve ? "风险警示或简称待核对，不能新增自选" : starred ? "已在自选池" : "加入自选池，保留当前行情";
    set("star", starred ? "★ 已自选" : "☆ 自选");
    press($("star"), !!starred);
    attachedCards();
  }
  function renderDesk(top = false, compactCount) {
    industryTable();
    memberTable();
    renderActive(compactCount);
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
    const days = snap.days;
    s.loading = true;
    try {
      const data = await api("flows", {day, sector:s.id, since:days[0], version:snap.version || ""});
      if (snap.days !== days) return;
      if ((data.level || "L2") !== levelNow() || data.version !== snap.version || data.days.join() !== days.join()) throw Error("资金与图表日期不一致。");
      s.daily = data;
    } catch (err) {
      if (snap.days === days) {
        s.netError = true;
        if (s === sector()) notify(err.message);
      }
    } finally {
      if (snap.days === days) {
        s.loading = false;
        if (s === sector()) paint();
      }
    }
  }
  function renderActive(compactCount) {
    pickedDay = null;
    if (last - first + 1 > span && (charts.stockWindow(soloBars(), first, last)?.count ?? Infinity) > 250)
      fitSharedWindow();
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
    set("sectorKind", levelLabel());
    set("sectorName", s.name);
    $("sectorName").title = "申万" + levelLabel() + " · " + s.name + " " + s.id;
    set("stockName", stock()?.name || "无匹配");
    $("stockName").title = stock()?.name || "";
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
    studyButtons();
    markRow("sectorList", "data-sector", sid);
    markRow("members", "data-stock", code);
    sectorFoot();
    memberFoot();
    quote();
    sync();
    chartError = "";
    paint();
    if (code && !bars.has(code)) {
      const selected = code, token = epoch, axisDays = snap.days, right = last, left = first;
      loadCharts([code])
        .then(() => {
          if (token !== epoch || code !== selected || axisDays !== snap.days) return;
          // Restore a compact URL only with verified bars and an untouched viewport.
          if (Number.isInteger(compactCount) && compactCount > 0 && compactCount <= 250 && first === left && last === right) {
            const axis = charts.stockWindow(soloBars(),0,last);
            if (axis && axis.count >= compactCount) {
              first = axis.dates[axis.end - compactCount + 1];
              cursor = clip(cursor,first,last);
              sync();
            }
          }
          paint();
        })
        .catch((err) => {
          if (token === epoch && code === selected) {
            chartError = err.message;
            paint();
          }
        });
    }
  }

  function applySignals(chart, member, index) {
    if (chart?.flags?.[index] == null || !member) return;
    const bits = { B1: 2, B2: 64, 首砖: 8, 单针: 16, DD: 128 };
    chart.signalReady = member.signalReady;
    chart.flags[index] = member.signals.reduce((m, name) => m | (bits[name] || 0), 0);
  }
  // All charts in this cache share one market calendar and one adjustment day.
  async function loadCharts(codes) {
    const cache = bars,
      pending = queries;
    const missing = codes.filter((c) => !cache.has(c) && !pending.has(c));
    if (missing.length) {
      const days = snap.days, quotes = byCode;
      const request = api("charts", {day, since:days[0], version:snap.version, codes:missing.join(",")})
        .then((data) => {
          for (const c of missing) {
            const chart = data[c],
              member = quotes.get(c);
            if (chart && chart.bars.length !== days.length) throw Error("个股日线与市场日历不一致。");
            applySignals(chart, member, days.length - 1);
            cache.set(c, chart || null);
          }
          for (const id of cache.keys()) {
            if (cache.size <= clip(Math.floor(40000 / days.length), 16, 160)) break;
            if (id !== code && !missing.includes(id)) cache.delete(id);
          }
        })
        .finally(() => missing.forEach((c) => pending.delete(c)));
      for (const c of missing) pending.set(c, request);
    }
    await Promise.all(codes.map((c) => pending.get(c)));
    return Object.fromEntries(codes.map((c) => [c, cache.get(c)]));
  }
  const soloStock = () => visibleLayers.size === 1 && visibleLayers.has("stock");
  const studies = all("[data-indicator]").map(b=>b.dataset.indicator);
  let soloStudies = [...new Set((params.get("studies") || "").split(",").filter(k=>studies.includes(k)))];
  const currentStudies = () => soloStock() && soloStudies.length ? soloStudies : [indicator];
  function studyButtons() {
    const active = currentStudies();
    for (const button of all("[data-indicator]")) {
      press(button, active.includes(button.dataset.indicator));
    }
    $("studyMode").hidden = !soloStock();
  }
  function soloBars() {
    // A grid always uses the common calendar, even over a maximized stock.
    return soloStock() && !charts.gridActive() ? bars.get(code)?.bars : null;
  }
  const chartView = () => snap && !busy && ({first,last,span,total:snap.days.length,days:snap.days,compactBars:soloBars()});
  const moveView = (size,stop,anchor) => { cursor = anchor; setViewport(size,stop); };
  let shiftedFrom;
  function chartRead(k, kind, lines, info) {
    const i = cursor,
      bar = k?.[i],
      date = snap.days[i];
    if (!bar) {
      if (kind === "stock" && !soloBars()) {
        if (code && !bars.has(code)) return date + "　读取中…";
        const text = charts.gapText(k,snap.days,i,gapMarket());
        if (text) return date + "　" + text;
      }
      return date + "　无当日记录";
    }
    const [o, h, l, c, v, w, y] = bar;
    const r = delta(k, i - 1, i);
    const base = `${date}　开 ${fmt(o)}　高 ${fmt(h)}　低 ${fmt(l)}　收 ${color(r, fmt(c))}　${color(r)}`;
    if (kind !== "stock") return base + "　白 " + fmt(lines?.[i]) + " 亿";
    const annotation = shiftedFrom ? shiftedFrom.day.slice(5) + " 无日线，移至 " :
      (soloBars() && charts.gapText(k,snap.days,i) || "");
    const study = charts.reading(info, i, currentStudies()[0], $("mainLine").value);
    return (annotation ? annotation + "　" : "") + base.replaceAll("　", " ") +
      '<span class="stock-study">' + e(study.replaceAll("　"," ")) + '</span>';
  }
  // Do not draw a carried price for a whole missing market day. Some
  // historical replays contain only the aggregate for specific sessions.
  let marketMask;
  function gapMarket() {
    const volume = snap.market.volume;
    if (!calendar.partialDays?.length) return volume;
    if (marketMask?.source !== volume) {
      const partial = new Set(calendar.partialDays);
      marketMask = {source:volume, bars:volume.map((b,i) => partial.has(snap.days[i]) ? null : b)};
    }
    return marketMask.bars;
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
      const solo = soloBars();
      const gap = charts.stockGap(solo,cursor);
      // When a zoomed window begins inside a suspension, seek the real
      // close to its left rather than snapping the cursor to a later quote.
      if (gap && gap.before < first) {
        last -= first - gap.before;
        first = gap.before;
        clearTimeout(viewportTimer);
        viewportTimer = setTimeout(sync,100);
      }
      const axis = charts.stockWindow(solo,first,last);
      if (shiftedFrom && (shiftedFrom.bars !== solo || shiftedFrom.to !== cursor)) shiftedFrom = null;
      if (axis && !solo[cursor]) {
        const to = gap ? gap.before : axis.dates[axis.start];
        shiftedFrom = {day:snap.days[cursor],bars:solo,to};
        pickedDay = null;
        cursor = to;
      }
      const shared = { days: snap.days, first, last, cursor, pin, from, to, asOf: cursor, showStructure: structure,
        regimes, marks:market.marks[mode] };
      $("chartPanel").classList.toggle("viewing-history",cursor !== today());
      $("quoteDay").classList.toggle("show-asof",cursor !== today());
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
      if (visibleLayers.has("market")) charts.draw($("marketCanvas"), { ...shared, kind: "market", bars: arrays(), white: marketLine });
      if (visibleLayers.has("sector")) charts.draw($("sectorCanvas"), {
        ...shared,
        kind: "sector",
        flow: showNet ? s.daily?.flow : undefined,
        bars: s[mode],
        white: sectorLine,
        peer: compare ? ref?.[mode] : null,
        compareBase: from,
        events: pool.events({ sectorId: sid }),
      });
      if (x && visibleLayers.has("stock"))
        charts.draw($("stockCanvas"), {
          ...shared,
          kind: "stock",
          stock: x,
          compact: !!solo, market: gapMarket(),
          mainLine: $("mainLine").value,
          indicator, indicators:soloStock() ? currentStudies() : undefined,
          showSignals: signals,
          events: pool.events({ code, sectorId: sid }),
        });
      else if (!x)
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
      const jump = pickedDay ?? cursor;
      $("cursorDay").disabled = jump === today();
      set("cursorDay", jump === today() ? "光标日" : "转 " + snap.days[jump].slice(5));
      $("cursorDay").title = "切换复盘日到 " + snap.days[jump] + "。单击 K 线选日，图上按 Enter 可直接转到十字线日";
      const left = axis ? axis.dates[axis.start] : first, right = axis ? axis.dates[axis.end] : last;
      set("viewRange", snap.days[left].slice(5) + " — " + snap.days[right].slice(5));
      set(
        "range",
        `${snap.partial ? "仅聚合" : "本机归档"}　${snap.days[left]} → ${snap.days[right]} · ${solo ? axis?.count || 0 : last - first + 1} 根　光标 ${
          snap.days[cursor]
        }`,
      );
      set("pin", pin === null ? "钉住 P" : "取消 " + snap.days[pin].slice(5));
      press($("pin"), pin !== null);
      $("fromRef").disabled = pin === null;
      $("loadYear").classList.toggle("at-edge", first === 0 && snap.days[0] !== calendar.days[0]);
    });
  }
  function setViewport(size, stop) {
    pickedDay = null;
    const width = Math.min(size,snap.days.length);
    span = clip(width,10,250);
    last = clip(stop, width - 1, today());
    first = last - width + 1;
    cursor = clip(cursor, first, last);
    showLocation(snap.days[cursor]);
    // Continuous dragging must not flood browser history writes.
    clearTimeout(viewportTimer);
    viewportTimer = setTimeout(sync, 100);
    paint();
  }
  function pinCursor() {
    pin = pin === null || pin !== cursor ? cursor : null;
    paint();
    sync();
  }
  // Card evidence and notes reopen on the shared calendar (10–250 sessions).
  // Include the cursor even when a solo window straddles a long suspension.
  const evidenceEnd = () => snap.days[Math.min(last,cursor + span - 1)];
  function fitSharedWindow() {
    if (last - first + 1 <= span) return;
    last = Math.min(last, cursor + span - 1);
    first = last - span + 1;
  }
  function openGrid(kind, state = {}) {
    selection = kind;
    const stocks = kind === "stock",
      items = stocks
        ? stockRows
        : sectorRows.map((s) => ({ id: s.id, name: s.name, bars: s[mode], white: s[mode + "White"] }));
    if (!items.length) {
      notify("当前筛选没有可对照的证券。");
      return;
    }
    fitSharedWindow();
    charts.grid($("gridHost"), {
      kind,
      mainLine: $("mainLine").value,
      days: snap.days,
      regimes:snap.market.regimes[mode], marks:snap.market.marks[mode],
      items,
      first,
      last,
      cursor,
      pin,
      from,
      to,
      activeId: state.activeId ?? (stocks ? code : sid),
      size: state.size,
      reopen: previous => openGrid(kind, previous),
      showStructure: structure,
      context:
        (stocks
          ? (scope ? $("scope").selectedOptions[0].textContent : sector().name) + " · 前复权"
          : modeName() + " · 亿元") +
        " · " +
        start() +
        " → " +
        end() + " · 全 A " + modeName() + " ▲多 ▼空",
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
    toggleCohort();
    recomputeMembers(memory?.code);
    memberTable();
    $("members").scrollTop = memory?.scroll || 0;
    renderActive();
    revealMember();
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
  function locate({ sectorId, code: value, group, level }) {
    if (busy || !snap) return;
    if (!value && sectorId && level && level !== levelNow()) {
      if (feed !== "native") return notify("旧版回放无法切换一级，请返回本机行情。");
      return changeLevel(level,sectorId);
    }
    if (value && !byCode.has(value)) {
      notify("当日没有该股报价。");
      return;
    }
    resetGrid();
    if (value && cohort(tab) && !conditions[cohort(tab)](byCode.get(value))) setTab("sector");
    if (value) {
      capOnly = false;
      scope = group ? "group:" + group : "";
      filters = [];
      autoCohort = false;
      $("stockSearch").value = "";
      sid = byCode.get(value).sectorId;
      recomputeMembers(value);
      memberTable();
      chooseStock(value);
    } else chooseSector(sectorId);
  }
  function filterMembers() {
    resetGrid();
    if (legacyList()) {
      scope = "";
      notify("已退出旧卡原名单，按本行业普通成分筛选。");
    }
    selection = "stock";
    recomputeMembers(code);
    memberTable();
    $("members").scrollTop = 0;
    renderActive();
    revealMember();
  }
  function changeSort(kind, order, direction) {
    resetGrid();
    selection = kind;
    if (kind === "sector") {
      const config = tabState[tab];
      if (tab==="trend" && ["trend5","trend20"].includes(order)) trendWindow=order;
      config.asc = direction ?? (config.order === order ? !config.asc : order === "name");
      config.order = order;
      orderIndustries();
      industryTable();
      $("sectorList").scrollTop = 0;
    } else {
      stockAsc = direction ?? (stockOrder === order ? !stockAsc : ["name", "code", "industryRank"].includes(order));
      stockOrder = order;
      recomputeMembers(code, false);
      memberTable();
      if (stockRows.includes(stock())) revealMember();
      else $("members").scrollTop = 0;
    }
  }
  // Starting a signal review should show the complete eligible cohort even if a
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
      autoCohort = true;
      scope = "";
      $("stockSearch").value = "";
    } else if (cohort(tab) && ordinary) {
      saved = ordinary;
      ordinary = null;
      autoCohort = false;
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
    toggleCohort();
    recomputeMembers(code);
    renderDesk();
    $("members").scrollTop = saved?.sid === sid ? saved.y : 0;
    revealMember();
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
          visible || (asStock && current >= 0) ? current + step : Math.ceil(list.scrollTop / (list.children[1]?.offsetHeight || 22)),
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
  // All layouts share the same viewport, pin and statistics. Canvas size is
  // recalculated by the existing plot observer when a layer becomes visible.
  const layers = ["market", "sector", "stock"];
  const requestedLayers = (params.get("charts") || "").split(",");
  const visibleLayers = new Set(layers.filter(name => requestedLayers.includes(name)));
  function showLayers(names) {
    visibleLayers.clear();
    for (const name of names.length ? names : layers) visibleLayers.add(name);
    const count = visibleLayers.size;
    if (snap && !soloStock()) fitSharedWindow();
    $("chartPanel").dataset.rows = count;
    $("restoreCharts").disabled = count === layers.length;
    for (const button of all("[data-layer]")) {
      const name = button.dataset.layer, shown = visibleLayers.has(name);
      $(name + "Canvas").closest(".chartunit").hidden = !shown;
      button.disabled = shown && count === 1;
      button.title = button.disabled ? "至少保留一张图" : (shown ? "隐藏" : "显示") + button.textContent + "图";
      press(button, shown);
    }
    studyButtons();
    if (snap) {
      sync();
      paint();
    }
  }
  function wireDesk() {
    showLayers([...visibleLayers]);
    $("restoreCharts").onclick = () => showLayers(layers);
    $("chartLayers").onclick = (event) => {
      const name = event.target.dataset.layer;
      if (!name) return;
      showLayers(layers.filter(k => k === name ? !visibleLayers.has(k) : visibleLayers.has(k)));
    };
    $("cursorDay").onclick = () => {
      const jump = pickedDay ?? cursor;
      if (snap && !busy && jump !== today()) goDay(snap.days[jump]);
    };
    $("loadYear").onclick = () => loadYear();
    $("splitView").onclick = openSplit;
    $("pivot").onchange = showSplit;
    $("pinPivot").onclick = () => {
      pin = cursor = snap.days.indexOf($("pivot").value);
      $("splitDialog").close();
      setViewport(span, cursor < first || cursor > last ? Math.min(today(), cursor + Math.floor(span/2)) : last);
      focusList(selection === "sector" ? "sectorList" : "members");
    };
    $("prev").onclick = () => stepLocation(-1);
    $("next").onclick = () => stepLocation(1);
    $("exitReplay").hidden = feed !== "v6";
    $("exitReplay").onclick = (event) => {
      event.preventDefault();
      changeFeed("native", { day, book, code, sectorId: sid, mode });
    };
    let bookSeq=0;
    $("book").onchange = async () => {
      resetGrid();
      book = $("book").value;
      const seq=++bookSeq;
      ordinary = null;
      readCards();
      scope = "";
      filters = [];
      autoCohort = false;
      $("stockSearch").value = "";
      toggleCohort();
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
    // Shift+Tab can enter a sortable header before the list itself.
    $("members").addEventListener("focusin", ev => {
      selection = "stock";
      if (ev.target === $("members")) revealMember();
    });
    $("sectorList").addEventListener("focusin", () => { selection = "sector"; });
    board.mountPreview($("sectorList"),id=>sectors.get(id),e);
    $("trendPeriod").onclick = () => {
      trendWindow=trendWindow==="trend5"?"trend20":"trend5";
      if (["trend5","trend20"].includes(tabState.trend.order))
        changeSort("sector",trendWindow,tabState.trend.asc);
      else industryTable();
    };
    $("groupL1").onclick = () => changeGrouping();
    $("sort").onchange = (ev) => changeSort("sector", ev.target.value);
    $("reverse").onclick = () => changeSort("sector", tabState[tab].order);
    html("stockSort", options(stockSorts));
    $("stockSort").onchange = (ev) => changeSort("stock", ev.target.value);
    $("stockReverse").onclick = () => changeSort("stock", stockOrder);
    $("capOnly").onchange = () => {
      capOnly=$("capOnly").checked;
      filterMembers();
      focusList("members");
    };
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
        shortlist=list;scope=scanScope;capOnly=false;
        filters=[];autoCohort=false;ordinary=null;selection="stock";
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
          snapshot: snap, length:snap.days.length, groupL1, l1Ascending, sid, code, tab, mode, pin, cursor, span, first, last, from, to, period, interval,
          stockOrder, stockAsc, filters: [...filters], capOnly, scope, shortlist, activePattern, autoCohort, ordinary: structuredClone(ordinary),
          peer, compare, selection, tabs: structuredClone(tabState), search: $("stockSearch").value,
          membersY: $("members").scrollTop, sectorsY: $("sectorList").scrollTop,
        };
        const filtered = scope || capOnly || filters.length || $("stockSearch").value || tabState[tab].q;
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
      pool.close();
      ++intervalSeq;
      resetGrid();
      ({sid, code, tab, mode, groupL1, l1Ascending, pin, cursor, span, first, last, from, to, period, interval,
        stockOrder, stockAsc, filters, capOnly, scope, shortlist, activePattern, autoCohort, ordinary, peer, compare, selection} = returnToList);
      const added = snap.days.length - returnToList.length;
      first += added;
      last += added;
      from += added;
      to += added;
      cursor += added;
      if (pin !== null) pin += added;
      Object.assign(tabState, returnToList.tabs);
      $("stockSearch").value = returnToList.search;
      calcSectors();
      recomputeMembers(code);
      renderDesk();
      $("members").scrollTop = returnToList.membersY;
      revealMember();
      $("sectorList").scrollTop = returnToList.sectorsY;
      $(selection === "stock" ? "members" : "sectorList").focus({preventScroll: true});
      discardReturn();
    };
    $("desk").onclick = (ev) => {
      const b = ev.target.closest("button");
      if (!b) return;
      const d = b.dataset;
      if (b.id==="retryTrends") { snap.trendStatus=null; snap.trendError=null; industryTable(); return; }
      if (d.industryLevel) return changeLevel(d.industryLevel);
      if (d.tab) setTab(d.tab);
      if (d.parentSort !== undefined) changeGrouping(true);
      if (d.sectorSort) changeSort("sector", d.sectorSort);
      if (d.stockSort) changeSort("stock", d.stockSort);
      if (d.sector) {
        const pattern = ev.target.closest("[data-pattern]")?.dataset.pattern;
        if (pattern) {
          activePattern = pattern;
          filters = [pattern];
          autoCohort = true;
          $("stockSearch").value = "";
        }
        chooseSector(d.sector, !pattern);
        if (pattern) {
          // A count opens a stock list. Keep the industry name as the keyboard entry for sector browsing.
          if (stockRows.length) selection = "stock";
          focusList(stockRows.length ? "members" : "sectorList");
        }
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
        autoCohort = false;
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
        if (soloStock()) {
          const active = currentStudies();
          if (active.includes(d.indicator) && active.length === 1) return;
          soloStudies = active.includes(d.indicator)
            ? active.filter(key => key !== d.indicator) : [...active,d.indicator];
        } else {
          indicator = d.indicator;
          soloStudies = [];
        }
        studyButtons();
        sync();
        paint();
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
          shiftedFrom = null;
          cursor = charts.indexAt(canvas, ev, first, last, soloBars());
          paint();
        }
      };
      canvas.addEventListener("pointermove", point);
      // Crossing another chart on the way up to the toolbar still moves
      // the shared crosshair. Keep the clicked date on the jump button.
      canvas.addEventListener("click", (event) => {
        if (!snap || busy) return;
        point(event);
        pickedDay = cursor;
      });
      canvas.addEventListener("pointerdown", () => canvas.focus({preventScroll:true}));
      canvas.title = "拖动或左右平移，上下键或滚轮缩放。双击放大或恢复三图，Enter 设为复盘日。底色随全 A ▲多 ▼空";
      canvas.addEventListener("dblclick", () => {
        if (!snap || busy) return;
        pickedDay = null;
        showLayers(visibleLayers.size === 1 ? layers : [canvas.id.replace("Canvas", "")]);
      });
      charts.drag(canvas, chartView, moveView);
      charts.wheel(canvas, chartView, moveView);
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
        pool.isOpen() ||
        charts.gridActive() ||
        document.querySelector("dialog[open]") ||
        ev.target.closest("input,select,textarea,[contenteditable=true]")
      )
        return;
      const k = ev.key.toLowerCase();
      if (k === "enter" && ev.target.matches(".plot canvas")) {
        if (cursor !== today()) goDay(snap.days[cursor]);
      }
      else if (k === "arrowdown" || k === "arrowup") {
        const direction = k === "arrowdown" ? 1 : -1;
        if (ev.target.matches(".plot canvas")) charts.zoom(chartView(),moveView,cursor,direction);
        else moveRow(direction);
      }
      else if (k === "arrowleft" || k === "arrowright") {
        const step = k === "arrowright" ? 1 : -1;
        charts.step(chartView(),moveView,cursor,step);
      } else if (k === "home" || k === "end") {
        const axis = charts.stockWindow(soloBars(),0,today());
        cursor = k === "home" ? axis?.dates[0] ?? 0 : today();
        setViewport(span, k === "home" ? cursor + span - 1 : cursor);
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
    if (legacyList()) {
      notify("旧卡按原名单回放，请重新挖掘后建卡。");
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
          feed, level:levelNow(),
          sectorId: sid,
          mode,
          start: start(),
          end: end(),
          pin: snap.days[pin] || null,
          cursor: snap.days[cursor],
          viewEnd: evidenceEnd(),
          mainLine: $("mainLine").value, indicator, span, signals,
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
    $("thesis").value = drafts.get(book + day + code) || thesis || "";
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
      location.assign(cardURL(token.caseId,token.book,token.day,token.data.terminal.level));
    } catch (error) {
      button.disabled = false;
      set("caseError", error.message);
    }
  }
  function showPresets() {
    set("criteria", (liveFilters().join(" + ") || "全部") + " · " + stockSorts[stockOrder] + (stockAsc ? " ↑" : " ↓"));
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
      const target={...n, level:n.level || "L2", mode:n.mode==="chips"?"chips":"volume", pin:n.pin||null};
      if (source!==feed || (n.release && n.release!==calendar.version)) return changeFeed(source,target);
      if (await goDay(n.day, target, true) && (!n.code || code===n.code)) {
        const defaults=!n.mode || !n.span ? "旧观察缺少完整图窗参数，已按可用设置回看。 " : "";
        notify(defaults+n.reason);
      }
    };
  }
  function openNotes() {
    // The quote desk may still be on a different stock under the overview.
    if (overview.showingStocks()) {
      const row = overview.selected();
      if (!row) return notify("请先在总览中选择一只股票。");
      openOverviewChart({sectorId:row.sid,code:row.code,filters:[],order:"ret",asc:false});
      if (code!==row.code) return notify("请在行情核对选中的股票。");
    }
    observation = {
      release: calendar.version,
      day,
      feed, level:levelNow(),
      viewEnd:evidenceEnd(),
      mainLine: $("mainLine").value, indicator, signals,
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
  function openOverviewChart(target) {
    if (busy || !snap || !sectors.has(target.sectorId)) return;
    scope = "";
    ordinary = shortlist = null;
    autoCohort = false;
    tab = "sector";
    $("search").value = $("stockSearch").value = tabState.sector.q = "";
    sid = target.sectorId;
    filters = target.filters.filter(k => Object.hasOwn(conditions,k));
    capOnly = target.filters.includes("cap");
    stockOrder = Object.hasOwn(stockSorts,target.order) ? target.order : "ret";
    stockAsc = target.asc;
    selection = target.code ? "stock" : "sector";
    compare = false;
    orderIndustries();
    recomputeMembers(target.code);
    pool.close();
    showLayers(target.market ? ["market"] : layers);
    renderDesk(true);
    focusList(target.code ? "members" : "sectorList");
  }
  function wireResearch() {
    overview.init({
      context: () => ({snap, interval, mode, sid, code, busy, feed, period}),
      sorted, badges, escape:e, fmt, pct, sign, tone,
      loadCharts(codes) {
        // A screened stock must have a real close on the review date.
        // A partial success must not make every retry reuse the missing bar.
        for (const c of codes) if (!bars.get(c)?.bars?.at(-1)) bars.delete(c);
        return loadCharts(codes);
      },
      candidates: source => api("candidates", {day:source.day,version:source.version,level:source.level}),
      loadTrends, changeLevel, openChart:openOverviewChart,
      setPeriod: n => setRange(Math.max(0,today()-n),today(),n),
      range: (a,b) => setRange(snap.days.indexOf(a),snap.days.indexOf(b)),
      changeMode: next => {
        mode = next;
        calcSectors();
        recomputeMembers(code);
        renderDesk();
        overview.refresh();
      },
    });
    pool.init({
      renderOverview:overview.refresh,
      getContext: context,
      sync, resetGrid, loadCharts,
      locate(target) {
        // An explicit 看 K must reveal its target even if it was toggled off.
        const layer = target.code ? "stock" : "sector";
        if (!visibleLayers.has(layer)) showLayers(layers.filter(k => visibleLayers.has(k) || k === layer));
        locate(target);
      },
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
    $("research").onclick = (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (snap && !busy) pool.open(scope.startsWith("group:") ? scope.slice(6) : undefined);
    };
    $("overviewLink").onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (!busy) { pool.openOverview(); if (snap) sync(); }
    };
    $("watchlistLink").onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (snap && !busy) pool.openWatchlist();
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
      storeSave("filters", { name, filters:liveFilters(), order: stockOrder, asc: stockAsc }, () => {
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
      capOnly = p.filters.includes(capName);
      filters = p.filters.filter((k) => Object.hasOwn(conditions, k));
      autoCohort = false;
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
    if (startOverview) pool.openOverview();
    calendar = await api("calendar");
    calendar.latestQuoted ||= calendar.latestFull;
    if (!calendar.days.length) {
      $("locateDay").disabled = $("prev").disabled = $("next").disabled = true;
      $("locateDay").value = "暂无行情";
      notify("本机暂无可回放行情，请查看顶栏数据状态。可用 python3 -m market_pipeline import 指定旧行情目录。", 0);
      return;
    }
    const picker = chartHistory.calendarPicker({
      calendar, goDay:locateCandle, setReplayDay:d => goDay(d),
      current:() => busy ? null : $("locateDay").value || day, asOf:() => day,
    });
    $("quality").onclick = picker.open;
    const requested = params.get("day");
    const selected = requested ? calendar.days.filter((d) => d <= requested).at(-1) :
      (startOverview && calendar.latestFull) || calendar.latestQuoted || calendar.latest;
    if (!selected || (requested && !/^\d{4}-\d{2}-\d{2}$/.test(requested))) {
      $("day").value = $("locateDay").value = "";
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
      compactCount: params.get("compactCount"),
      mainLine: params.get("mainLine"), indicator: params.get("indicator"),
      cursor: params.get("cursor"),
      viewEnd: params.get("viewEnd"),
      historyStart: params.get("historyStart"),
      last: params.has("legacyLast") ? Number(params.get("legacyLast")) : null,
    });
    if (snap && requested===selected && (params.has("segBand") || params.get("scan")==="1")
        && start()===params.get("start") && end()===params.get("end")) {
      const flags=params.has("segFlags") ? params.get("segFlags").split(",").filter(Boolean) : ["ahead"];
      await scanner.open({band:params.get("segBand")||"all",flags,sort:params.get("segSort"),
        cross:params.get("segScope")==="all",pivot:params.get("segPivot"),universe:params.get("segUniverse")}, params.get("scan")!=="1");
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
