"use strict";
const $ = (id) => document.getElementById(id);
const all = (q) => Array.from(document.querySelectorAll(q));
const D = window.REVIEW_DATA;
if (!D || !D.cases) {
  $("desk").hidden = true;
  $("loadError").hidden = false;
  $("loadError").textContent =
    "未读取历史样本。请把本页与同目录的 review-data.js 一起打开。";
} else {
  run();
}
function run() {
  const dates = D.days,
    modes = { volume: "量能", chips: "活筹" };
  const s = {
    day: dates[0],
    id: "",
    code: "",
    peer: "",
    mode: "volume",
    span: 45,
    compare: false,
    tab: "sector",
    noteTab: "edit",
    pin: null,
    from: null,
    hover: null,
    sort: "size",
    stockSort: "change",
    stockDesc: true,
    stockSearch: "",
    desc: true,
    search: "",
    focus: "stock",
  };
  const C = () => D.cases[s.day],
    sectors = () => C().sectors,
    sec = () => sectors().find((x) => x.id === s.id),
    stock = () => sec()?.stocks?.find((x) => x.code === s.code),
    peer = () => sectors().find((x) => x.id === s.peer);
  const fmt = (n, p = 2) =>
    typeof n === "number" && Number.isFinite(n)
      ? n.toLocaleString("zh-CN", {
          minimumFractionDigits: p,
          maximumFractionDigits: p,
        })
      : "—";
  const sign = (n, p = 2) =>
    typeof n === "number" && Number.isFinite(n)
      ? (n > 0 ? "+" : "") + fmt(n, p)
      : "—";
  const pct = (n) => (n == null ? "—" : sign(n) + "%");
  const clean = (v) =>
    String(v ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const tone = (v) => (v > 0 ? "up" : v < 0 ? "down" : "");
  const opt = (value, label) =>
    '<option value="' + clean(value) + '">' + clean(label) + "</option>";
  const end = () => C().days.findLastIndex((d) => d <= s.day);
  const start = () =>
    s.from && C().days.includes(s.from)
      ? C().days.indexOf(s.from)
      : Math.max(0, end() - s.span + 1);
  const sampleIndex = () =>
    Math.max(
      start(),
      Math.min(end(), C().days.indexOf(s.hover || s.pin || s.day)),
    );
  const key = "zhixing.reading-design.observations.v1";
  let records = [];
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    if (Array.isArray(raw))
      records = raw.filter(
        (r) => r && typeof r.day === "string" && typeof r.reason === "string",
      );
  } catch {}
  const drafts = new Map();
  const getTarget = () =>
    s.focus === "market"
      ? { label: "全 A 活跃市值", type: "market" }
      : s.focus === "stock" && stock()
        ? { label: stock().name, type: "stock" }
        : { label: sec()?.name ?? "行业", type: "sector" };
  const draftKey = () =>
    [
      s.day,
      getTarget().type,
      s.id,
      getTarget().type === "stock" ? s.code : "",
    ].join("|");
  function stash() {
    drafts.set(draftKey(), {
      reason: $("reason").value,
      inv: $("invalid").value,
      out: $("outcome").value,
    });
  }
  function fillDraft() {
    let x = drafts.get(draftKey());
    $("reason").value = x?.reason || "";
    $("invalid").value = x?.inv || "";
    $("outcome").value = x?.out || "继续等";
    $("message").textContent = "";
  }
  function target(t) {
    if (s.focus !== t) {
      stash();
      s.focus = t;
      fillDraft();
    }
    showNotes();
  }
  function changeDay(day, follow = false) {
    if (!D.cases[day]) return;
    if (s.id) stash();
    s.day = day;
    const items = sectors();
    if (!items.some((a) => a.id === s.id))
      s.id = (items.find((a) => a.name === "半导体") || items[0])?.id;
    const active = sec();
    if (s.stockSearch) clearStockSearch();
    if (!follow) s.hover = null;
    if (!C().days.includes(s.pin) || s.pin > s.day) s.pin = null;
    if (!C().days.includes(s.from) || s.from > s.day) s.from = null;
    if (!active?.stocks?.some((a) => a.code === s.code))
      s.code = initialStock()?.code || "";
    if (!stock() && s.focus === "stock") s.focus = "sector";
    if (!peer() || s.peer === s.id)
      s.peer =
        (
          items.find((a) => a.name === "小金属" && a.id !== s.id) ||
          items.find((a) => a.id !== s.id)
        )?.id || "";
    fillDraft();
    render();
    revealRow("sector", s.id);
    revealRow("stock", s.code);
  }
  function chooseSector(id) {
    const selected = sectors().find((a) => a.id === id);
    if (!selected) return;
    const same = id === s.id;
    if (same && s.tab !== "b1") {
      target("sector");
      return;
    }
    stash();
    clearStockSearch();
    const previous = s.id;
    s.id = id;
    $("members").scrollTop = 0;
    const pick = initialStock();
    s.code = pick?.code || "";
    if (s.peer === id && !same) s.peer = previous;
    s.focus =
      s.tab === "b1" && pick?.signals?.includes("B1") ? "stock" : "sector";
    fillDraft();
    render();
  }
  function chooseStock(code) {
    if (!sec()?.stocks?.some((a) => a.code === code)) return;
    stash();
    const previous = s.code;
    s.code = code;
    s.focus = "stock";
    fillDraft();
    rowById("stock", previous)?.setAttribute("aria-selected", "false");
    rowById("stock", code)?.setAttribute("aria-selected", "true");
    renderSecurity();
    showNotes();
    drawAll();
  }
  const sortOpts = {
    sector: [
      ["size", "活跃市值"],
      ["excess", "相对全 A 超额"],
      ["window", "区间变化"],
      ["breadth", "上涨家数占比"],
    ],
    flow: [
      ["mf", "当日大单净额"],
      ["mf_5d", "五日大单净额"],
      ["active", "活跃增量"],
      ["mf_share", "大单净额占比"],
      ["active_share", "活跃增量占比"],
      ["contrib", "贡献比例"],
    ],
    b1: [
      ["ratio", "B1 命中比例"],
      ["b1", "B1 命中家数"],
      ["breadth", "上涨家数占比"],
    ],
  };
  const numeric = (value, text) =>
    '<span class="' + tone(value) + '">' + clean(text) + "</span>";
  const rate = (current, previous) =>
    valid(current) && valid(previous) && previous > 0
      ? 100 * (current / previous - 1)
      : null;
  const byKey = (key, desc, id) => (a, b) => {
    const av = a[key],
      bv = b[key];
    if (av == null && bv != null) return 1;
    if (bv == null && av != null) return -1;
    const cmp =
      typeof av === "string"
        ? av.localeCompare(bv || "", "zh-CN")
        : (av ?? 0) - (bv ?? 0);
    return cmp * (desc ? -1 : 1) || String(a[id]).localeCompare(String(b[id]));
  };
  const matches = (x, query) =>
    !query ||
    x.name.includes(query) ||
    String(x.code || x.id)
      .toLowerCase()
      .includes(query.toLowerCase());
  function setTab(t) {
    s.tab = t;
    s.sort = sortOpts[t][0][0];
    s.desc = true;
    s.search = "";
    $("search").value = "";
    $("sectorList").scrollTop = 0;
    renderList();
  }
  function changeSectorSort(key) {
    if (!sortOpts[s.tab].some(([value]) => value === key)) return;
    s.desc = key === s.sort ? !s.desc : true;
    s.sort = key;
    $("sectorList").scrollTop = 0;
    renderList();
    revealRow("sector", s.id);
  }
  function sortable(label, key, kind, title) {
    if (!key) return "<span>" + clean(label) + "</span>";
    const current = kind === "sector" ? s.sort : s.stockSort;
    const desc = kind === "sector" ? s.desc : s.stockDesc;
    const mark = key === current ? (desc ? "↓" : "↑") : "";
    return (
      '<button type="button" data-' +
      kind +
      '-sort="' +
      key +
      '" title="' +
      clean(title || label) +
      '" aria-label="按' +
      clean(title || label) +
      '排序" class="column-sort' +
      (mark ? " sorted" : "") +
      '">' +
      clean(label) +
      mark +
      "</button>"
    );
  }
  function renderList() {
    const cur = s.tab,
      group = $("sectorList");
    all("[data-tab]").forEach((b) =>
      b.setAttribute("aria-selected", cur === b.dataset.tab),
    );
    $("sort").innerHTML = sortOpts[cur].map((pair) => opt(...pair)).join("");
    $("sort").value = s.sort;
    $("reverse").textContent = s.desc ? "↓" : "↑";
    const first = start(),
      last = end();
    const market = C().market[s.mode];
    const benchmark = rate(market[last]?.[3], market[first]?.[3]);
    let rows, cols, cells, footer;
    if (cur === "sector") {
      rows = sectors().map((x) => {
        const bars = x[s.mode],
          close = bars[last]?.[3],
          change = rate(close, bars[first]?.[3]);
        return {
          ...x,
          size: close,
          window: change,
          excess:
            change != null && benchmark != null ? change - benchmark : null,
          breadth: x.valid && x.up != null ? (100 * x.up) / x.valid : null,
        };
      });
      const showBreadth = s.sort === "breadth";
      cols = [
        [
          showBreadth ? "上涨/有效" : "活跃亿",
          showBreadth ? "breadth" : "size",
          showBreadth ? "上涨家数占比" : "截止日活跃市值（亿元）",
        ],
        ["区间%", "window", "区间活跃市值变化（%）"],
        ["超额pp", "excess", "相对全 A 区间超额（百分点）"],
      ];
      cells = (x) => [
        showBreadth
          ? "<span>" +
            (x.valid != null ? x.up + "/" + x.valid : "—") +
            "</span>"
          : "<span>" + fmt(x.size) + "</span>",
        numeric(x.window, sign(x.window)),
        numeric(x.excess, sign(x.excess)),
      ];
      footer =
        modes[s.mode] +
        " · " +
        C().days[first].slice(5) +
        "—" +
        C().days[last].slice(5) +
        " · 全 A " +
        pct(benchmark) +
        " · 超额单位为百分点";
    } else if (cur === "flow") {
      rows = C().flow || [];
      const extra = ["mf_share", "active_share", "contrib"].includes(s.sort);
      cols = [
        ["当日净额", "mf", "当日大单净额（亿元）"],
        ["五日净额", "mf_5d", "五日大单净额（亿元）"],
        extra
          ? [sortOpts.flow.find(([key]) => key === s.sort)[1], s.sort, "百分比"]
          : ["活跃增量", "active", "量能口径活跃市值增量（亿元）"],
      ];
      cells = (x) => [
        numeric(x.mf, sign(x.mf)),
        numeric(x.mf_5d, sign(x.mf_5d)),
        extra
          ? numeric(x[s.sort], pct(x[s.sort]))
          : numeric(x.active, sign(x.active)),
      ];
      footer = extra
        ? "净额占比分母为全市场大单净额。活跃占比与贡献比分母为全市场量能活跃增量。"
        : "亿元 · 当日及近五日大单净额 · 活跃增量取量能口径";
    } else {
      rows = sectors()
        .filter((x) => x.b1 != null && x.b1Valid != null)
        .map((x) => ({
          ...x,
          den: x.b1Valid,
          breadth: x.valid && x.up != null ? (100 * x.up) / x.valid : null,
          ratio: x.b1Valid ? (100 * x.b1) / x.b1Valid : null,
        }));
      cols = [
        ["命中/有效", "b1", "B1 命中家数"],
        ["上涨/有效", "breadth", "上涨家数占比"],
        ["占比%", "ratio", "行业内命中比例"],
      ];
      cells = (x) => [
        "<span>" + x.b1 + "/" + x.den + "</span>",
        "<span>" +
          (x.valid != null && x.up != null ? x.up + "/" + x.valid : "—") +
          "</span>",
        "<span>" + (x.ratio == null ? "—" : fmt(x.ratio, 1) + "%") + "</span>",
      ];
      footer = "B1 初筛按可计算成分为分母，点击行业定位实际命中个股。";
    }
    const total = rows.length;
    const ordered = [...rows]
      .sort(byKey(s.sort, s.desc, "id"))
      .map((x, i) => ({ x, rank: i + 1 }))
      .filter(({ x }) => matches(x, s.search));
    const header =
      '<div class="listhead"><span>序</span><span>申万二级</span>' +
      cols
        .map(([label, key, help]) => sortable(label, key, "sector", help))
        .join("") +
      "</div>";
    group.innerHTML = ordered.length
      ? header +
        ordered
          .map(
            ({ x, rank }) =>
              '<button type="button" class="listrow" data-sector="' +
              clean(x.id) +
              '" aria-selected="' +
              (s.id === x.id) +
              '" title="' +
              clean(x.name + " " + x.id) +
              '"><span class="rank">' +
              rank +
              '</span><span class="row-name">' +
              clean(x.name) +
              "</span>" +
              cells(x).join("") +
              "</button>",
          )
          .join("")
      : '<div class="empty">' +
        (total
          ? "没有匹配行业。"
          : cur === "flow"
            ? "此日缺少 v6-flow 发布榜。12 月 8 日有完整归档。"
            : "此日缺少个股数据，无法计算 B1 分布。") +
        "</div>";
    $("filters").hidden = !total;
    $("listCount").textContent = total
      ? (s.search ? ordered.length + " / " + total : total) + " 行业"
      : "无当期数据";
    $("listFoot").textContent = footer;
    const flow = cur === "flow" && (C().flow || []).find((x) => x.id === s.id);
    $("flowRead").hidden = !flow;
    if (flow)
      $("flowRead").textContent =
        flow.name +
        " · 单日 " +
        sign(flow.mf) +
        "　五日 " +
        sign(flow.mf_5d) +
        "　活跃 " +
        sign(flow.active) +
        " 亿";
  }
  function prevClose(bars, i) {
    for (let j = i - 1; j >= 0; j--) if (valid(bars[j]?.[3])) return bars[j][3];
    return null;
  }
  function stockReturn(x, i) {
    if (i === end() && Object.hasOwn(x, "changePct")) return x.changePct;
    return rate(x.bars[i]?.[3], prevClose(x.bars, i));
  }
  function clearStockSearch() {
    s.stockSearch = "";
    if ($("stockSearch")) $("stockSearch").value = "";
  }
  function stockRows() {
    const i = end();
    return (sec()?.stocks || [])
      .filter((x) => matches(x, s.stockSearch))
      .map((x) => ({ ...x, close: x.bars[i]?.[3], change: stockReturn(x, i) }))
      .sort(byKey(s.stockSort, s.stockDesc, "code"));
  }
  // Keep newly listed constituents in the ranking. Start the first chart on a security
  // with the entire visible interval; a manual row selection always takes precedence.
  function initialStock() {
    const rows = stockRows(),
      hits =
        s.tab === "b1" ? rows.filter((x) => x.signals?.includes("B1")) : [];
    const candidates = hits.length ? hits : rows;
    return (
      candidates.find((x) =>
        x.bars
          .slice(start(), end() + 1)
          .every((k) => k && valid(k[5]) && valid(k[6])),
      ) ||
      candidates.find((x) => valid(x.close)) ||
      candidates[0]
    );
  }
  function members() {
    const a = sec(),
      items = stockRows(),
      count = a?.stocks?.length || 0;
    $("breadth").textContent =
      a?.valid != null
        ? "上涨 " + a.up + " / " + a.valid + " 家有效"
        : "广度 —";
    if ($("memberTitle")) $("memberTitle").textContent = a?.name || "—";
    const header = [
      ["代码", "code"],
      ["简称", "name"],
      ["收盘", "close"],
      ["涨跌%", "change"],
      ["J", "j"],
    ]
      .map(([l, k]) => sortable(l, k, "stock"))
      .join("");
    const body = items
      .map((x) => {
        const b1 = x.signals?.includes("B1");
        return (
          '<button type="button" class="member" data-stock="' +
          clean(x.code) +
          '" aria-selected="' +
          (s.code === x.code) +
          '" title="' +
          clean(x.name + " " + x.code + (b1 ? " · B1 初筛" : "")) +
          '"><span class="code">' +
          clean(x.code.split(".")[0]) +
          '</span><span class="row-name">' +
          clean(x.name) +
          (b1 ? '<i class="tag">B1</i>' : "") +
          "</span><span>" +
          fmt(x.close) +
          "</span>" +
          numeric(x.change, sign(x.change)) +
          "<span>" +
          fmt(x.j, 1) +
          "</span></button>"
        );
      })
      .join("");
    $("members").innerHTML = body
      ? '<div class="memberhead">' + header + "</div>" + body
      : '<div class="empty">' +
        (count
          ? "没有匹配的个股。"
          : s.day === "2026-12-08"
            ? "此日仅有市场、行业与资金榜。"
            : "当前行业缺少成分行情。") +
        "</div>";
    if ($("stockSearch")) $("stockSearch").disabled = !count;
    $("memberFoot").title =
      "初次进入行业时，优先按当前排序找到覆盖可见区间、每日均有白线和黄线的股票，B1 入口优先命中；可手动选择任一标的。";
    $("memberFoot").textContent = count
      ? (s.stockSearch ? items.length + " / " : "") +
        count +
        (a.fullQuotes ? " 只有效报价" : " 只行情样本") +
        " · " +
        "初选优先完整 K 线"
      : "没有当期成分报价";
  }
  function paintTape() {
    if (!$("marketTape")) return;
    const c = C(),
      i = end(),
      m = c.market[s.mode],
      close = m[i]?.[3],
      change = rate(close, m[i - 1]?.[3]);
    const entries = [
      ["全 A " + modes[s.mode], fmt(close) + " 亿", ""],
      ["日变", pct(change), tone(change)],
    ];
    for (const [mode, label] of Object.entries(modes)) {
      const regime = c.market.regime?.[mode];
      entries.push([
        label,
        regime
          ? "转" + regime + " " + (c.market.since?.[mode]?.slice(5) || "")
          : "—",
        regime === "多" ? "up" : regime === "空" ? "down" : "",
      ]);
    }
    $("marketTape").innerHTML = entries
      .map(
        ([k, v, cl]) =>
          "<span>" +
          clean(k) +
          ' <b class="' +
          cl +
          '">' +
          clean(v) +
          "</b></span>",
      )
      .join("");
  }
  function quote() {
    if (!$("quoteGrid")) return;
    const st = stock(),
      i = sampleIndex(),
      d = C().days[i],
      bar = st?.bars[i],
      chg = st ? stockReturn(st, i) : null;
    if ($("quoteName")) $("quoteName").textContent = st?.name || "个股行情";
    if ($("quoteCode")) $("quoteCode").textContent = st?.code || "";
    if ($("quoteDay")) $("quoteDay").textContent = d;
    if ($("quoteLast")) $("quoteLast").textContent = fmt(bar?.[3]);
    if ($("quoteChange")) {
      $("quoteChange").textContent = pct(chg);
      $("quoteChange").className = tone(chg);
    }
    const previous = st
      ? i === end() && Object.hasOwn(st, "previousClose")
        ? st.previousClose
        : prevClose(st.bars, i)
      : null;
    const fields = [
      ["今开", fmt(bar?.[0])],
      ["最高", fmt(bar?.[1])],
      ["最低", fmt(bar?.[2])],
      ["昨收", fmt(previous)],
      ["成交量(手)", fmt(bar?.[4], 0)],
      ["白线", fmt(bar?.[5])],
      ["黄线", fmt(bar?.[6])],
      ["J", i === end() ? fmt(st?.j, 1) : "—"],
    ];
    $("quoteGrid").innerHTML = fields
      .map(
        ([k, v]) =>
          "<div><span>" + clean(k) + "</span><b>" + clean(v) + "</b></div>",
      )
      .join("");
  }
  function showNotes() {
    all("[data-note]").forEach((b) =>
      b.setAttribute("aria-selected", s.noteTab === b.dataset.note),
    );
    $("noteForm").hidden = s.noteTab !== "edit";
    $("history").hidden = s.noteTab !== "history";
    const saved = records.find(
      (r) =>
        r.at === s.recalled &&
        r.day === s.day &&
        r.id === s.id &&
        r.type === getTarget().type &&
        (r.type !== "stock" || r.code === s.code),
    );
    $("restored").hidden = !saved;
    if (saved)
      $("restored").textContent =
        "当时判断 · " +
        saved.out +
        "　" +
        saved.reason +
        (saved.inv ? "\n失效条件　" + saved.inv : "");
    const valid = records
      .filter((r) => r.day <= s.day)
      .sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);
    $("history").innerHTML = valid.length
      ? valid
          .map(
            (r) =>
              '<article class="noteitem"><button class="sm-btn" data-restore="' +
              clean(r.at) +
              '">还原图窗</button><small>' +
              clean(r.day) +
              " · " +
              clean(r.out) +
              "</small><h3>" +
              clean(r.label) +
              "</h3><p>" +
              clean(r.reason) +
              "</p>" +
              (r.inv
                ? '<p class="sub">失效条件　' + clean(r.inv) + "</p>"
                : "") +
              "</article>",
          )
          .join("")
      : '<div class="empty">截至这一天，还没有保存的判断。</div>';
    $("noteTarget").textContent = getTarget().label;
  }
  function renderSecurity() {
    $("stockName").textContent = stock()?.name || "个股价格";
    $("stockCode").textContent = stock()?.code || "";
    $("stockLegend").hidden = !stock();
    $("stockCanvas").hidden = !stock();
    $("stockRead").hidden = !stock();
    $("stockEmpty").classList.toggle("on", !stock());
    if (!stock())
      $("stockEmpty").innerHTML =
        s.day === "2026-12-08"
          ? '本日仅发布市场、行业和资金榜。<button class="sm-btn" data-backday>查看 12 月 7 日完整收盘</button>'
          : '本行业当前没有可核的个股行情样本。<button class="sm-btn" data-sample>打开半导体成分</button>';
  }
  function render() {
    $("day").value = s.day;
    const i = dates.indexOf(s.day);
    $("prev").disabled = i <= 0;
    $("next").disabled = i >= dates.length - 1;
    $("refDay").innerHTML =
      opt("", "选择参照日") +
      C()
        .days.filter((d) => d <= s.day)
        .map((d) => opt(d, d))
        .join("");
    $("range").textContent =
      C().days[start()] +
      " 至 " +
      C().days[end()] +
      "　·　" +
      (end() - start() + 1) +
      " 个交易日";
    all("[data-mode]").forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.mode === s.mode),
    );
    all("[data-span]").forEach((b) =>
      b.setAttribute("aria-pressed", !s.from && +b.dataset.span === s.span),
    );
    $("regime").textContent =
      modes[s.mode] + " · " + (C().market.regime?.[s.mode] || "未定");
    $("sectorName").textContent = sec()?.name || "—";
    $("compare").setAttribute("aria-pressed", String(s.compare));
    $("peer").hidden = !s.compare;
    $("peer").innerHTML = sectors()
      .filter((x) => x.id !== s.id)
      .map((a) => opt(a.id, a.name))
      .join("");
    $("peer").value = s.peer || "";
    $("sectorLegend").innerHTML = s.compare
      ? '<span style="--c:#69c9df">' +
        clean(sec()?.name) +
        '</span><span style="--c:#e6bd6c">' +
        clean(peer()?.name) +
        "</span>"
      : "";
    renderSecurity();
    $("sourceInfo").textContent =
      typeof C().source === "string"
        ? C().source
        : "市场与行业来自 v6 年度归档。个股来自本机收盘行情。";
    $("sourceInfo").textContent +=
      " " + (D.meta?.sample || "") + " " + (D.meta?.scope || "");
    paintTape();
    renderList();
    members();
    showNotes();
    drawAll();
  }
  const hi = "#ff7078",
    lo = "#43cda1",
    ink = "#98a7b8",
    gline = "#28323e",
    blue = "#c9d6e7",
    gold = "#e6bd6c";
  function valid(v) {
    return typeof v === "number" && Number.isFinite(v);
  }
  function readBar(k, unit) {
    return k
      ? "开 " +
          fmt(k[0]) +
          "　高 " +
          fmt(k[1]) +
          "　低 " +
          fmt(k[2]) +
          "　收 " +
          fmt(k[3]) +
          " " +
          unit
      : "无当日数据";
  }
  function normBase(a, b) {
    for (let i = start(); i <= end(); i++) {
      if (a[i]?.[3] > 0 && b[i]?.[3] > 0) return i;
    }
    return -1;
  }
  function reads() {
    const c = C(),
      a = sec(),
      b = peer(),
      st = stock(),
      i = sampleIndex(),
      day = c.days[i],
      mode = s.mode;
    const r = c.market.regime?.[mode],
      since = c.market.since?.[mode];
    $("regime").textContent =
      modes[mode] +
      " · " +
      (r || "未定") +
      (since ? "　" + since.slice(5) + " 起" : "");
    $("marketRead").textContent =
      day + "　" + readBar(c.market[mode]?.[i], "亿");
    if (s.compare && b) {
      let d = normBase(a[mode], b[mode]),
        ar = a[mode]?.[i],
        br = b[mode]?.[i];
      $("sectorRead").textContent =
        day +
        "　" +
        a.name +
        " " +
        fmt(d >= 0 && ar ? (ar[3] / a[mode][d][3]) * 100 : null) +
        "　" +
        b.name +
        " " +
        fmt(d >= 0 && br ? (br[3] / b[mode][d][3]) * 100 : null) +
        (d >= 0 ? "　" + c.days[d].slice(5) + " 收盘 = 100" : "　无共同基准");
    } else
      $("sectorRead").textContent = day + "　" + readBar(a?.[mode]?.[i], "亿");
    if (st) {
      const k = st.bars[i];
      $("stockRead").textContent =
        day +
        "　" +
        readBar(k, "元") +
        (k ? "　量 " + fmt(k[4], 0) + " 手" : "");
    }
    $("refInfo").textContent = s.pin
      ? "参照 " + s.pin + (C().days.indexOf(s.pin) < start() ? " · 窗外" : "")
      : "读数 " + day;
    $("pin").textContent = s.pin ? "取消参照" : "固定参照";
    $("pin").setAttribute("aria-pressed", String(!!s.pin));
    $("refDay").value = s.pin || "";
    $("fromRef").disabled = !s.from && (!s.pin || s.pin >= s.day);
    $("fromRef").textContent = s.from ? "恢复常规窗口" : "从参照日比较";
  }
  function drawCanvas(id, type) {
    const cv = $(id);
    if (cv.hidden) return;
    const rect = cv.getBoundingClientRect(),
      w = rect.width,
      h = rect.height;
    if (w < 80 || h < 50) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (
      cv.width !== Math.round(w * ratio) ||
      cv.height !== Math.round(h * ratio)
    ) {
      cv.width = Math.round(w * ratio);
      cv.height = Math.round(h * ratio);
    }
    const g = cv.getContext("2d");
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    g.font = '10px "SFMono-Regular", Consolas, monospace';
    g.textBaseline = "middle";
    const c = C(),
      a = sec(),
      st = stock(),
      isStock = type === "stock",
      compare = type === "sector" && s.compare && peer(),
      isMkt = type === "market";
    const raw =
        (isStock ? st.bars : isMkt ? c.market[s.mode] : a?.[s.mode]) || [],
      first = start(),
      last = end(),
      n = last - first + 1,
      x0 = 5,
      x1 = w - 57,
      xgap = (x1 - x0) / n,
      px = (i) => x0 + (i - first + 0.5) * xgap;
    const top = 13,
      ticksY = h - 15,
      volumeHeight = isStock ? Math.max(28, h * 0.18) : 0,
      priceBot = h - 23 - volumeHeight;
    const sl = raw.slice(first, last + 1),
      values = [],
      sets = [];
    let paired = null,
      base = -1;
    if (compare) {
      paired = peer()[s.mode];
      base = normBase(raw, paired);
      if (base >= 0)
        for (const [arr, color] of [
          [raw, "#69c9df"],
          [paired, "#e6bd6c"],
        ]) {
          const pts = arr.map((k, i) =>
            i < base || !k ? null : (100 * k[3]) / arr[base][3],
          );
          sets.push([pts, color]);
          values.push(...pts.slice(first, last + 1).filter(valid));
        }
    } else {
      for (const k of sl) if (k) values.push(k[1], k[2]);
      if (isStock) {
        for (const [j, color] of [
          [5, blue],
          [6, gold],
        ]) {
          const pts = raw.map((k) => k?.[j]);
          sets.push([pts, color]);
          values.push(...pts.slice(first, last + 1).filter(valid));
        }
      } else {
        const pts = (isMkt ? c.market : a)?.[s.mode + "White"];
        if (pts) {
          sets.push([pts, "#8b9bac"]);
          values.push(...pts.slice(first, last + 1).filter(valid));
        }
      }
    }
    let min = Math.min(...values),
      max = Math.max(...values);
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      g.fillStyle = ink;
      g.textAlign = "center";
      g.fillText("该区间暂无可绘数据", w / 2, h / 2);
      return;
    }
    const pad = Math.max(
      (max - min) * 0.1,
      max === min ? Math.abs(min) * 0.04 : 0,
      0.0001,
    );
    min -= pad;
    max += pad;
    const py = (v) => top + ((max - v) / (max - min)) * (priceBot - top);
    const stroke = (x, y, x2, y2, color, lw = 1, dash = []) => {
      g.strokeStyle = color;
      g.lineWidth = lw;
      g.setLineDash(dash);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x2, y2);
      g.stroke();
      g.setLineDash([]);
    };
    if (isMkt) {
      const regimes = c.market.regimes?.[s.mode] || [];
      for (let i = first; i <= last; i++) {
        const t = regimes[i];
        if (!t) continue;
        g.fillStyle = t === "多" ? "#ff70780e" : "#43cda10d";
        g.fillRect(px(i) - xgap / 2, top, xgap + 0.2, priceBot - top);
      }
    }
    const glines = isStock && h > 230 ? 5 : 3;
    for (let j = 0; j < glines; j++) {
      const yy = top + ((priceBot - top) * j) / (glines - 1);
      stroke(x0, yy, x1, yy, gline, 1, [2, 3]);
      g.fillStyle = ink;
      g.textAlign = "left";
      const value = max - ((max - min) * j) / (glines - 1);
      g.fillText(fmt(value, Math.abs(value) > 1000 ? 0 : 2), x1 + 5, yy);
    }
    const intervals = Math.min(n, w < 470 ? 3 : 5);
    for (let j = 0; j < intervals; j++) {
      const idx =
        first + Math.round(((n - 1) * j) / Math.max(1, intervals - 1));
      const x = px(idx);
      stroke(x, top, x, ticksY - 4, "#25303a", 1, [2, 4]);
      g.fillStyle = ink;
      g.textAlign = j === 0 ? "left" : j === intervals - 1 ? "right" : "center";
      g.fillText(c.days[idx].slice(5), x, ticksY + 6);
    }
    if (!compare) {
      const body = Math.max(2, Math.min(16, xgap * 0.7));
      for (let i = first; i <= last; i++) {
        const k = raw[i];
        if (!k) continue;
        const x = px(i),
          color = k[3] >= k[0] ? hi : lo;
        stroke(x, py(k[1]), x, py(k[2]), color, 1);
        g.fillStyle = color;
        g.fillRect(
          x - body / 2,
          Math.min(py(k[0]), py(k[3])),
          body,
          Math.max(1.3, Math.abs(py(k[0]) - py(k[3]))),
        );
      }
    }
    for (const [pts, color] of sets) {
      g.beginPath();
      g.lineWidth = compare ? 1.9 : 1.35;
      g.strokeStyle = color;
      let prev = false;
      for (let i = first; i <= last; i++) {
        const v = pts[i];
        if (!valid(v)) {
          prev = false;
          continue;
        }
        if (prev) g.lineTo(px(i), py(v));
        else g.moveTo(px(i), py(v));
        prev = true;
      }
      g.stroke();
    }
    if (isMkt) {
      const regimes = c.market.regimes?.[s.mode] || [];
      for (let i = Math.max(first, 1); i <= last; i++) {
        const r = regimes[i];
        if (!r || !regimes[i - 1] || r === regimes[i - 1]) continue;
        const x = px(i),
          clr = r === "多" ? "#ff9098" : "#43cda1";
        stroke(x, top + 9, x, priceBot, clr, 0.9, [2, 3]);
        g.fillStyle = clr;
        const lx = Math.min(x1 - 18, Math.max(x0 + 19, x));
        g.textAlign = "center";
        g.fillText("转" + r, lx, 7);
      }
    }
    if (isStock) {
      const vbot = ticksY - 4,
        vtop = priceBot + 7,
        maxv = Math.max(1, ...sl.map((k) => k?.[4] || 0));
      stroke(x0, vtop, x1, vtop, gline);
      for (let i = first; i <= last; i++) {
        const k = raw[i];
        if (!k || !valid(k[4])) continue;
        const hh = ((vbot - vtop) * k[4]) / maxv,
          bw = Math.max(2, Math.min(16, xgap * 0.7));
        g.fillStyle = k[3] >= k[0] ? "#d26670" : "#38a984";
        g.fillRect(px(i) - bw / 2, vbot - hh, bw, hh);
      }
      g.textAlign = "left";
      g.fillStyle = ink;
      g.fillText("量 / 手", x1 + 5, vtop + 6);
    }
    const pi = c.days.indexOf(s.pin);
    if (pi >= first && pi <= last)
      stroke(px(pi), top, px(pi), ticksY - 4, "#e6bd6c", 1.6, [4, 3]);
    const ci = sampleIndex(),
      x = px(ci);
    if (s.hover) stroke(x, top, x, ticksY - 4, "#bcc8d3", 1, [3, 2]);
  }
  function drawAll() {
    reads();
    quote();
    drawCanvas("marketCanvas", "market");
    drawCanvas("sectorCanvas", "sector");
    drawCanvas("stockCanvas", "stock");
  }
  let frame = 0;
  function scheduleDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      drawAll();
    });
  }
  function indexAt(cv, e) {
    const box = cv.getBoundingClientRect(),
      n = end() - start() + 1;
    return (
      start() +
      Math.min(
        n - 1,
        Math.max(
          0,
          Math.floor(
            ((e.clientX - box.left - 5) / Math.max(1, box.width - 62)) * n,
          ),
        ),
      )
    );
  }
  for (const [id, t] of [
    ["marketCanvas", "market"],
    ["sectorCanvas", "sector"],
    ["stockCanvas", "stock"],
  ]) {
    const cv = $(id);
    cv.addEventListener("pointermove", (e) => {
      let d = C().days[indexAt(cv, e)];
      if (s.hover !== d) {
        s.hover = d;
        scheduleDraw();
      }
    });
    cv.addEventListener("click", (e) => {
      const d = C().days[indexAt(cv, e)];
      s.hover = d;
      s.pin = s.pin === d ? null : d;
      target(t);
      drawAll();
    });
  }
  function switchNotes(t) {
    s.noteTab = t;
    showNotes();
  }
  function restore(at) {
    const r = records.find((n) => String(n.at) === String(at));
    if (!r || !D.cases[r.day]) return;
    stash();
    s.id = r.id;
    s.code = r.code;
    s.day = r.day;
    s.mode = r.mode;
    s.span = r.span;
    s.compare = r.compare;
    s.peer = r.peer;
    s.pin = r.pin;
    s.from = r.from || null;
    s.hover = r.pin;
    s.focus = r.type;
    s.noteTab = "edit";
    s.recalled = r.at;
    s.tab = r.tab || "sector";
    s.sort = sortOpts[s.tab].some((a) => a[0] === r.sort)
      ? r.sort
      : sortOpts[s.tab][0][0];
    s.stockSort = ["code", "name", "close", "change", "j"].includes(r.stockSort)
      ? r.stockSort
      : "change";
    s.stockDesc = r.stockDesc !== false;
    s.stockSearch = r.stockSearch || "";
    if ($("stockSearch")) $("stockSearch").value = s.stockSearch;
    s.search = r.search || "";
    $("search").value = s.search;
    s.desc = r.desc !== false;
    fillDraft();
    render();
    $("message").textContent = "已还原 " + r.day + " 的图窗和参照。";
  }
  $("noteForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const reason = $("reason").value.trim(),
      inv = $("invalid").value.trim();
    if (!reason) {
      $("message").textContent = "请先写下判断或等待条件。";
      $("reason").focus();
      return;
    }
    const t = getTarget(),
      rec = {
        at: Date.now(),
        day: s.day,
        id: s.id,
        code: s.code,
        type: t.type,
        label: t.label,
        span: s.span,
        mode: s.mode,
        compare: s.compare,
        peer: s.peer,
        pin: s.pin || C().days[sampleIndex()],
        from: s.from,
        tab: s.tab,
        sort: s.sort,
        search: s.search,
        stockSort: s.stockSort,
        stockDesc: s.stockDesc,
        stockSearch: s.stockSearch,
        desc: s.desc,
        reason,
        inv,
        out: $("outcome").value,
      };
    const next = [...records, rec];
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      $("message").textContent = "浏览器未能保存本地记录，请保留文本再试。";
      return;
    }
    records = next;
    drafts.delete(draftKey());
    $("reason").value = "";
    $("invalid").value = "";
    $("message").textContent = "已保存，可在「观察记录」还原图窗。";
    showNotes();
  });
  $("pin").addEventListener("click", () => {
    s.pin = s.pin ? null : C().days[sampleIndex()];
    drawAll();
  });
  $("refDay").addEventListener("change", () => {
    s.pin = $("refDay").value || null;
    s.hover = s.pin;
    if (s.pin && C().days.indexOf(s.pin) < start()) {
      s.from = null;
      s.span = 45;
    }
    render();
  });
  $("fromRef").addEventListener("click", () => {
    if (s.from) s.from = null;
    else if (s.pin && s.pin < s.day) {
      s.from = s.pin;
      s.compare = true;
    }
    render();
  });
  $("search").addEventListener("input", () => {
    s.search = $("search").value.trim();
    renderList();
  });
  if ($("stockSearch"))
    $("stockSearch").addEventListener("input", () => {
      s.stockSearch = $("stockSearch").value.trim();
      members();
    });
  $("sort").addEventListener("change", () => {
    s.sort = $("sort").value;
    s.desc = true;
    $("sectorList").scrollTop = 0;
    renderList();
    revealRow("sector", s.id);
  });
  $("reverse").addEventListener("click", () => {
    s.desc = !s.desc;
    renderList();
    revealRow("sector", s.id);
  });
  $("compare").addEventListener("click", () => {
    s.compare = !s.compare;
    render();
  });
  $("peer").addEventListener("change", () => {
    s.peer = $("peer").value;
    render();
  });
  $("day").innerHTML = dates.map((d) => opt(d, d)).join("");
  $("day").addEventListener("change", () => changeDay($("day").value));
  $("prev").addEventListener("click", () =>
    changeDay(dates[dates.indexOf(s.day) - 1]),
  );
  $("next").addEventListener("click", () =>
    changeDay(dates[dates.indexOf(s.day) + 1]),
  );
  const rowById = (kind, id) =>
    document.querySelector(
      "[data-" + kind + '="' + CSS.escape(id || "") + '"]',
    );
  function revealRow(kind, id, focus = false) {
    const row = rowById(kind, id);
    if (!row) return;
    const pane = $(kind === "stock" ? "members" : "sectorList");
    const r = row.getBoundingClientRect(),
      box = pane.getBoundingClientRect();
    const top =
      box.top +
      (pane.querySelector(".listhead,.memberhead")?.offsetHeight || 0);
    if (r.top < top) pane.scrollTop += r.top - top;
    else if (r.bottom > box.bottom) pane.scrollTop += r.bottom - box.bottom;
    if (focus) row.focus({ preventScroll: true });
  }
  function navigateRow(kind, id) {
    if (kind === "sector") {
      chooseSector(id);
      revealRow("stock", s.code);
    } else chooseStock(id);
    revealRow(kind, id, true);
  }
  function toggleDialog(open) {
    const dialog = $("noteDialog");
    if (!dialog) return;
    if (open && !dialog.open) {
      if (document.querySelector("dialog[open]")) return;
      dialog.showModal();
      if (s.noteTab === "edit") $("reason").focus();
    } else if (!open && dialog.open) dialog.close();
  }
  document.addEventListener("terminal:locate", (e) => {
    const { day, sectorId, code } = e.detail || {};
    const selected = sectors().find((x) => x.id === sectorId);
    if (
      day !== s.day ||
      !selected ||
      (code && !selected.stocks?.some((x) => x.code === code))
    )
      return;
    s.search = "";
    $("search").value = "";
    clearStockSearch();
    if (
      (s.tab === "flow" && !C().flow?.some((x) => x.id === sectorId)) ||
      (s.tab === "b1" && selected.b1 == null)
    )
      setTab("sector");
    chooseSector(sectorId);
    if (code) chooseStock(code);
    else target("sector");
    render();
    revealRow("sector", sectorId, !code);
    if (code) revealRow("stock", code, true);
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-mode")) {
      s.mode = b.dataset.mode;
      render();
    } else if (b.hasAttribute("data-span")) {
      s.span = +b.dataset.span;
      s.from = null;
      if (C().days.indexOf(s.hover) < start()) s.hover = null;
      render();
    } else if (b.hasAttribute("data-tab")) setTab(b.dataset.tab);
    else if (b.hasAttribute("data-sector-sort")) {
      changeSectorSort(b.dataset.sectorSort);
      document
        .querySelector('[data-sector-sort="' + b.dataset.sectorSort + '"]')
        ?.focus({ preventScroll: true });
    } else if (b.hasAttribute("data-stock-sort")) {
      const k = b.dataset.stockSort;
      s.stockDesc =
        k === s.stockSort ? !s.stockDesc : !["code", "name"].includes(k);
      s.stockSort = k;
      $("members").scrollTop = 0;
      members();
      revealRow("stock", s.code);
      document
        .querySelector('[data-stock-sort="' + k + '"]')
        ?.focus({ preventScroll: true });
    } else if (b.hasAttribute("data-sector"))
      navigateRow("sector", b.dataset.sector);
    else if (b.hasAttribute("data-stock"))
      navigateRow("stock", b.dataset.stock);
    else if (b.hasAttribute("data-sample")) {
      const a = sectors().find((x) => x.stocks?.length && x.name === "半导体");
      if (a) navigateRow("sector", a.id);
    } else if (b.hasAttribute("data-backday")) changeDay("2026-12-07");
    else if (b.hasAttribute("data-note")) switchNotes(b.dataset.note);
    else if (b.hasAttribute("data-restore")) {
      restore(b.dataset.restore);
      revealRow("sector", s.id);
      revealRow("stock", s.code);
    } else if (b.id === "openNotes" || b.hasAttribute("data-open-notes"))
      toggleDialog(true);
    else if (b.id === "closeNotes" || b.hasAttribute("data-close-notes"))
      toggleDialog(false);
  });
  document.addEventListener("keydown", (e) => {
    if (
      e.defaultPrevented ||
      e.isComposing ||
      e.keyCode === 229 ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.shiftKey ||
      document.querySelector("dialog[open]")
    )
      return;
    const el = e.target;
    const isSearch = el.id === "search" || el.id === "stockSearch";
    const table =
      el.closest("#members,[data-stock-sort]") || el.id === "stockSearch"
        ? "stock"
        : el.closest("#sectorList") || el.id === "search"
          ? "sector"
          : null;
    const input = el.closest('input,textarea,select,[contenteditable="true"]');
    if (isSearch && e.key === "Escape") {
      el.value = "";
      el.dispatchEvent(new Event("input"));
      el.blur();
      return;
    }
    if (isSearch && ["ArrowDown", "Enter"].includes(e.key)) {
      const row = document.querySelector(
        table === "stock" ? "[data-stock]" : "[data-sector]",
      );
      if (row) {
        e.preventDefault();
        navigateRow(table, row.dataset[table]);
      }
      return;
    }
    if (input) return;
    if (e.key === "/") {
      e.preventDefault();
      const dest =
        table === "stock" && !$("stockSearch")?.disabled
          ? $("stockSearch")
          : $("search");
      if (dest && !dest.closest("[hidden]")) {
        dest.focus();
        dest.select();
      }
      return;
    }
    if (e.key.toLowerCase() === "n") {
      e.preventDefault();
      switchNotes("edit");
      toggleDialog(true);
      return;
    }
    if (e.key === "Escape" && $("source").open) {
      $("source").open = false;
      return;
    }
    if (
      el.closest("button,summary") &&
      !el.closest("[data-stock],[data-sector]")
    )
      return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const delta = e.key === "ArrowLeft" ? -1 : 1;
      s.hover =
        C().days[Math.max(start(), Math.min(end(), sampleIndex() + delta))];
      drawAll();
      return;
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const which = table || "stock",
        attr = "data-" + which;
      const rows = Array.from(document.querySelectorAll("[" + attr + "]"));
      if (!rows.length) return;
      e.preventDefault();
      const at = rows.findIndex(
        (r) => r.getAttribute(attr) === (which === "stock" ? s.code : s.id),
      );
      const next = Math.max(
        0,
        Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)),
      );
      navigateRow(which, rows[next].getAttribute(attr));
    }
  });
  const size = new ResizeObserver(scheduleDraw);
  size.observe($("marketCanvas"));
  size.observe($("sectorCanvas"));
  size.observe($("stockCanvas"));
  changeDay(s.day);
}
