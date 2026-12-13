// A research entry is an as-of annotation, independent of the trading ledger.
// Additions, revisions and removals all create versions. No future versions are
// read into a replay, even when an older publication date was supplied.
(() => {
  "use strict";
  const DEFAULT_GROUP = "自选";
  const PREFIX = "trading-dashboard.research.v1.";
  const esc = x => String(x ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
  const valid = Number.isFinite;
  const fmt = x => valid(x) ? x.toFixed(2) : "—";
  const signed = x => valid(x) ? (x > 0 ? "+" : "") + fmt(x) : "—";
  const tone = x => x > 0 ? "up" : x < 0 ? "down" : "";
  const number = x => `<span class="${tone(x)}">${signed(x)}</span>`;
  const disabled = x => x ? " disabled" : "";
  const option = (value, selected) => `<option${selected === value ? " selected" : ""}>${esc(value)}</option>`;
  const pair = (a,b) => valid(a) && valid(b) ? a + "/" + b : "—";
  const keyOf = m => m.code || m.sectorId;
  const mean = xs => xs.length ? xs.reduce((a,b) => a+b, 0) / xs.length : null;
  const isoDay = day => /^\d{4}-\d\d-\d\d$/.test(day);
  let api, panel, editor, toast, toastTimer, draft;
  let desk, pageTitle, watch, watchView;
  const overview = document.getElementById("overview");
  const isOverview = () => !!overview && !overview.hidden;
  const isWatchlist = () => !!watch && !watch.hidden;
  const currentPage = () => isOverview() ? "overview" : isWatchlist() ? "watchlist" : panel && !panel.hidden ? "pool" : "";
  const isOpen = () => !!currentPage();
  let group = DEFAULT_GROUP, selected = "", industry = "", mode = "全部", focusBook;
  let cached, readError = false;
  const context = () => api.getContext();
  const bookLabel = c => ["personal", "real", "个人"].includes(c.book) ? "个人" : "练习";
  const prefix = c => PREFIX + encodeURIComponent(c.book) + ".";
  function notice(message) {
    const area = isOpen() && !isOverview() ? (isWatchlist() ? watch : panel).querySelector("[data-rp-message]") : toast;
    if (!area) return;
    clearTimeout(toastTimer);
    area.textContent = message;
    toastTimer = setTimeout(() => { area.textContent = ""; }, 3800);
  }

  // The isolated file:// course fixture can open this component without a server.
  const workspace=window.TradingWorkspace;
  const standalone=location.protocol==="file:" && !workspace;
  function journal(c) {
    const version=workspace?.version(c.book,c.day);
    if (cached?.day === c.day && cached.book === c.book && cached.version===version) return cached;
    readError = false;
    const entries = [], groups = new Map([[DEFAULT_GROUP, new Map()]]);
    try {
      if (standalone) {
        const root = prefix(c);
        for (let i=0; i<localStorage.length; i++) {
          const key=localStorage.key(i);
          if (key?.startsWith(root)) {
            const item=JSON.parse(localStorage.getItem(key));
            if (isoDay(item?.day) && item.day<=c.day && (!item.published || item.published<=item.day)) entries.push(item);
          }
        }
      } else {
        for(const row of workspace.records(c.book,c.day,"entries")) entries.push(row);
        readError=version===undefined;
      }
    } catch { readError = true; }
    entries.sort((a,b) => a.day.localeCompare(b.day) || a.saved - b.saved);
    for (const e of entries) {
      if (!groups.has(e.group)) groups.set(e.group, new Map());
      if (e.kind === "member") groups.get(e.group).set(keyOf(e), e);
    }
    cached = { day: c.day, book: c.book, version, entries, groups };
    return cached;
  }

  function append(c, data, done) {
    const last = journal(c).entries.at(-1);
    const saved = Math.max(Date.now(), (last?.saved || 0) + 1);
    const id = saved + "-" + Math.random().toString(36).slice(2);
    const record = { ...data, day: c.day, saved, id };
    const form=editor.open ? editor.querySelector("form") : null;
    const finish=()=>{
      if (form) form.inert=false;
      cached=null;
      if (context().book===c.book && context().day===c.day) done();
    };
    const fail=message=>{
      if (form) form.inert=false;
      if (form && editor.open && form.isConnected) form.querySelector("output").textContent = message;
      else notice(message);
    };
    if (!standalone) {
      const sent=workspace.write(c.book,c.day,"entries",record,finish,fail);
      if (sent) {
        if (form) {
          form.querySelector("output").textContent="正在保存到本机…";
          form.inert=true;
        }
        else notice("正在保存研究记录…");
      }
      return sent;
    }
    try { localStorage.setItem(prefix(c)+id,JSON.stringify(record)); }
    catch { fail("未保存，请检查浏览器站点存储权限。"); return false; }
    finish();
    return true;
  }

  function chooseGroup(c, id) {
    const next = journal(c).groups.has(id) ? id : DEFAULT_GROUP;
    if (next !== group || c.book !== focusBook) {
      group = next;
      focusBook = c.book;
      selected = industry = "";
      mode = "全部";
    }
  }
  function activeMembers(list) {
    return Array.from(list.values()).filter(m => !m.archived);
  }
  function groups() {
    return Array.from(journal(context()).groups, ([name, list]) => {
      const active = activeMembers(list);
      return { id:name, name, codes:active.filter(m => m.code).map(m => m.code),
        sectorIds:active.filter(m => !m.code).map(m => m.sectorId) };
    });
  }
  function events(target = context()) {
    const c = context(), days = c.snapshot?.days || [];
    return journal(c).entries
      .filter(e => e.kind === "event" && (target.code ? e.code === target.code :
        !e.code && e.sectorId === target.sectorId))
      .map(e => {
        const day = e.published >= days[0] && days.find(d => d >= e.published && d <= c.day);
        return { day:day || e.published,
          text:`${e.group} · ${e.status} · ${e.note}（${e.source}，${e.published} 发布，${e.day} 记录）` };
      })
      .sort((a,b) => a.day.localeCompare(b.day));
  }

  // A stock may have moved to a different industry since it was added.
  const indices = new WeakMap();
  function index(snapshot) {
    if (!indices.has(snapshot)) {
      const sectors = new Map(), stocks = new Map();
      for (const sector of snapshot.sectors || []) {
        sectors.set(sector.id, sector);
        for (const stock of sector.stocks || []) stocks.set(stock.code, { sector, stock });
      }
      indices.set(snapshot, { sectors, stocks });
    }
    return indices.get(snapshot);
  }
  function resolve(c, m) {
    const { sectors, stocks } = index(c.snapshot);
    return stocks.get(m.code) || { sector:sectors.get(m.sectorId) };
  }
  function identity(c, m) {
    const { sector, stock } = resolve(c, m);
    return { sectorId:sector?.id ?? m.sectorId, code:m.code || "",
      level:sector ? c.snapshot.level || "L2" : m.level || "L2",
      name:(m.code ? stock?.name : sector?.name) || m.name || keyOf(m),
      sectorName:sector?.name || m.sectorName || m.sectorId };
  }
  function quote(stock) {
    if (!stock) return null;
    const bar = stock.bars?.at(-1);
    const close = stock.close ?? bar?.[3], white = stock.white ?? bar?.[5], yellow = stock.yellow ?? bar?.[6];
    const side = line => valid(close) && valid(line) ? Math.sign(close-line) : null;
    return { close, white, yellow, w:side(white), y:side(yellow), flow:stock.flow, signals:stock.signals || [] };
  }
  function changes(m, q) {
    if (!m.baseline || !q) return [];
    const b = m.baseline, delta = [], side = x => x > 0 ? "上" : x < 0 ? "下" : "重合";
    for (const [k,line] of [["w","白线"],["y","黄线"]]) {
      if (valid(q[k]) && valid(b[k]) && q[k] !== b[k])
        delta.push(line + side(b[k]) + "→" + side(q[k]));
    }
    if (valid(q.flow) && valid(b.flow) && q.flow * b.flow < 0) delta.push(q.flow > 0 ? "大单转正" : "大单转负");
    for (const sig of q.signals) if (!b.signals?.includes(sig)) delta.push("新增" + sig);
    for (const sig of b.signals || []) if (!q.signals.includes(sig)) delta.push("失去" + sig);
    return delta;
  }
  function chartTarget(c, m) {
    const { sector, stock } = resolve(c, m);
    // Industry-only records made before level switching always referred to L2.
    // Stocks, on the other hand, belong to their as-of industry on this screen.
    if (!m.code && !sector && m.sectorId && (m.level || "L2") !== (c.snapshot.level || "L2"))
      return {sectorId:m.sectorId, level:m.level || "L2", code:""};
    if (!sector || (m.code && !valid(quote(stock)?.close))) return null;
    return { sectorId:sector.id, code:m.code || "" };
  }
  function jump(c, m, asCase = false) {
    const target = chartTarget(c, m);
    if (!target) return notice("截止日没有对应行情。");
    close();
    if (!asCase) return api.locate({ ...target, group });
    const thesis = [m.thesis, m.wait && "等待 " + m.wait, m.invalid && "证伪 " + m.invalid]
      .filter(Boolean).join("。");
    Promise.resolve(api.createCase({ ...target, thesis })).catch(() => notice("未能打开交易卡。"));
  }
  function step(delta, id) {
    const c = context();
    chooseGroup(c, id ?? (focusBook === c.book ? group : DEFAULT_GROUP));
    const members = activeMembers(journal(c).groups.get(group));
    const codes = new Map(members.filter(m => m.code && chartTarget(c,m)).map(m => [m.code,m]));
    for (const m of members) {
      if (m.code) continue;
      const { sector } = resolve(c,m);
      for (const s of sector?.stocks || []) {
        if (!codes.has(s.code) && valid(quote(s)?.close))
          codes.set(s.code,{ code:s.code, sectorId:sector.id, name:s.name });
      }
    }
    const list = Array.from(codes.values());
    if (!list.length) { notice(group + " · 此日没有可翻阅的个股报价"); return false; }
    const index = list.findIndex(m => m.code === c.code);
    const pos = index < 0 ? (delta > 0 ? 0 : list.length - 1) : (index + delta + list.length) % list.length;
    selected = list[pos].code;
    jump(c, list[pos]);
    notice(`${group} · ${pos+1}/${list.length}  ${list[pos].name}`);
    return true;
  }
  function isStarred() {
    const c = context();
    const m = journal(c).groups.get(DEFAULT_GROUP).get(c.code);
    return !!m && !m.archived;
  }
  function watchlistIssue(c, target) {
    if (!target.code || !chartTarget(c,target)) return "请先选择有报价的个股";
    const { stock } = resolve(c,target);
    return stock?.riskName || stock?.canObserve === false ? "风险警示或简称待核对，暂不可加入自选。" : "";
  }
  function setStar(code, active, onStored) {
    const c = context(), m = journal(c).groups.get(DEFAULT_GROUP).get(code);
    const target = m || {code};
    const { stock } = resolve(c,target);
    const issue = active && watchlistIssue(c,target);
    if (issue) { notice(issue); return false; }
    if (active === !!(m && !m.archived)) {
      notice(active ? m.name + " 已在自选" : "已移出自选"); return true;
    }
    const data = { ...m, ...identity(c,target), kind:"member", group:DEFAULT_GROUP,
      archived:!active, baseline:active ? quote(stock) : m.baseline };
    return append(c,data,()=>{
      chooseGroup(c, DEFAULT_GROUP);
      selected = code;
      onStored?.();
      refresh();
      api.onChange?.();
      notice(data.name + (active ? " 已加入自选" : " 已移出自选，可在「已移出」恢复"));
    });
  }
  function star() { return setStar(context().code, true); }

  function endpoints(c) {
    const days = c.snapshot.days;
    const end = c.end || c.day, start = c.start || days[0];
    const a = days.indexOf(start), b = days.indexOf(end);
    function change(obj, key) {
      if (a < 0 || b < a || end > c.day) return null;
      const first = obj?.[key]?.[a]?.[3], last = obj?.[key]?.[b]?.[3];
      return valid(first) && first > 0 && valid(last) ? (last / first - 1) * 100 : null;
    }
    const market = c.snapshot.market;
    const relative = (s, key) => {
      const sectorMove = change(s,key), marketMove = change(market,key);
      return valid(sectorMove) && valid(marketMove) ? sectorMove - marketMove : null;
    };
    return { start,end,relative,change };
  }
  // Compare distinct industries only. Each has one vote, regardless of how many
  // of its stocks appear in a group. Missing endpoint pairs never count as zero.
  function directions(c, range, members) {
    const sectors = new Map(), confirmed = new Set();
    for (const m of members) {
      const { stock, sector } = resolve(c,m);
      // With no current stock data, its last recorded sector remains a research
      // reference. Do not infer that the stock is still a constituent.
      if (!sector) continue;
      sectors.set(sector.id,sector);
      if (!m.code || stock) confirmed.add(sector.id);
    }
    const rows = Array.from(sectors.values(), s => ({
      s, prior:!confirmed.has(s.id), volume:range.relative(s,"volume"), chips:range.relative(s,"chips"),
      flow:s.flow ?? c.snapshot.flow?.find(x => x.id === s.id)?.mf,
    }));
    const average = k => {
      const xs = rows.map(r => r[k]).filter(valid);
      return `<td title="有效行业 ${xs.length}/${rows.length}">${number(mean(xs))}<small> ${xs.length}/${rows.length}</small></td>`;
    };
    const flow = rows.filter(r => valid(r.flow));
    const breadth = rows.filter(r => valid(r.s.up) && valid(r.s.valid));
    const sum = k => breadth.reduce((n,r) => n + r.s[k],0);
    return { rows, summary:average("volume") + average("chips") +
      `<td title="广度覆盖 ${breadth.length}/${rows.length} 行业">${breadth.length ? pair(sum("up"), sum("valid")) : "—"}</td>
       <td title="有大单净额的行业数 / 关联行业数">${pair(flow.length, rows.length)}</td>` };
  }

  function directionsTable(c, range, all) {
    let rows = "", industries = [];
    for (const [name,list] of all) {
      const active = activeMembers(list);
      const result = directions(c, range, active);
      if (name === group) industries = result.rows;
      const stocks = active.filter(m => m.code);
      const quoted = stocks.filter(m => chartTarget(c,m));
      rows += `<tr data-group="${esc(name)}" aria-selected="${name === group}">
        <td title="${esc(name)}">${esc(name)}</td><td>${pair(quoted.length,stocks.length)}</td>${result.summary}</tr>`;
    }
    const sectors = industries.map(({s,prior,volume,chips,flow}) =>
      `<tr data-industry="${esc(s.id)}" aria-selected="${industry === s.id}">
        <td title="${esc(s.name)} · ${esc(s.id)}">${esc(s.name)}${prior ? "<small> 原行业</small>" : ""}</td>
        <td>${number(volume)}</td><td>${number(chips)}</td><td>${pair(s.up,s.valid)}</td>
        <td>${number(flow)}</td><td>${pair(s.flowCount,s.members)}</td>
        <td><button data-chart-sector="${esc(s.id)}">看 K</button></td></tr>`
    ).join("");
    return `<section class="rp-pane">
      <div class="rp-bar"><strong>组合对比</strong><span>关联行业等权 · 超额旁为有效行业比</span></div>
      <div class="rp-scroll" data-scroll="groups"><table>
        <thead><tr><th>组合</th><th>报价/个股</th><th>量能超额</th><th>活筹超额</th><th>上涨/有效</th><th>资金覆盖</th></tr></thead>
        <tbody>${rows}</tbody></table></div></section>
      <section class="rp-pane">
      <div class="rp-bar"><strong>关联行业</strong><span>点行筛成员 · 大单单位为亿元${industries.some(r=>r.prior) ? " · 缺报价时沿用原行业" : ""}</span>
        ${industry ? '<button data-rp="reset-filter">清除筛选</button>' : ""}</div>
      <div class="rp-scroll" data-scroll="industries"><table>
        <thead><tr><th>行业</th><th>量能超额</th><th>活筹超额</th><th>上涨/有效</th><th>大单净额</th><th>资金/在籍</th><th>定位</th></tr></thead>
        <tbody>${sectors}</tbody></table>${sectors ? "" : '<p class="rp-hint">本组尚无当日可查的行业。加入股票或行业后在此对照。</p>'}</div></section>`;
  }

  function memberRows(c, list) {
    const events = journal(c).entries.filter(e => e.group === group && e.kind === "event");
    const followed = new Set(events.map(e => e.follows));
    const pending = new Set(events.filter(e => !followed.has(e.id) &&
      ["待核实","有进展"].includes(e.status)).map(keyOf));
    return Array.from(list.values()).map(m => {
      const { sector,stock } = resolve(c,m);
      const q = quote(stock), delta = changes(m, q);
      return { m, sector, stock, q, delta, pending:pending.has(keyOf(m)) };
    }).filter(({m,sector,delta,pending}) => (mode === "已移出" ? m.archived : !m.archived) &&
      (!industry || industry === sector?.id) && (mode !== "有变化" || delta.length) &&
      (mode !== "事件待核" || pending));
  }

  function queue(c, rows) {
    const body = rows.map(({m, sector, stock, q, delta, pending}) => {
      const current = identity(c,m), target = chartTarget(c,m);
      const perf = c.interval?.stocks?.[m.code];
      const note = [pending && "事件待核", delta.join(" · "), m.wait].filter(Boolean).join(" · ") || "—";
      return `<tr data-member="${esc(keyOf(m))}" aria-selected="${selected === keyOf(m)}">
        <td title="${esc(current.name)} ${esc(keyOf(m))}"><b>${esc(current.name)}</b>
          <small>${m.code ? esc(m.code.split(".")[0]) : "行业"}</small></td>
        <td title="${esc(current.sectorName)}">${esc(current.sectorName)}${m.code && !stock ? "（原）" : ""}</td>
        <td title="${esc(m.role)}">${esc(m.role || "—")}</td>
        ${target?.level ? `<td colspan="3" class="rp-gap">切至申万${target.level === "L1" ? "一级" : "二级"}看图</td>` :
          !target ? '<td colspan="3" class="rp-gap">当日未收录报价</td>' :
          `<td>${fmt(q?.close)}</td><td>${number(stock?.changePct)}</td>
           <td>${number(perf)}</td>`}
        <td>${number(m.code ? q?.flow : sector?.flow ?? c.snapshot.flow?.find(x => x.id === sector?.id)?.mf)}</td>
        <td class="${delta.length || pending ? "rp-change" : ""}" title="${esc(note)}">${esc(note)}</td>
        <td><button data-rp="chart"${disabled(!target)}>看 K</button></td></tr>`;
    }).join("");
    return `<section class="rp-pane">
      <div class="rp-bar"><strong title="${esc(group)}">${esc(group)}</strong><span>${rows.length} 项</span>
      ${["全部","有变化","事件待核","已移出"].map(t => `<button data-mode="${t}" aria-pressed="${t===mode}">${t}</button>`).join("")}
      <span class="rp-push">↑ ↓ 选股 · Enter 看 K</span></div>
      <div class="rp-scroll" data-scroll="queue"><table class="rp-queue">
        <thead><tr><th>名称 / 代码</th><th>行业</th><th>环节</th><th>收盘</th><th>日涨%</th><th>区涨%</th><th>大单亿</th><th>变化 / 等待</th><th>定位</th></tr></thead>
        <tbody>${body}</tbody></table>${body ? "" : `<p class="rp-hint">${mode === "全部" && !industry ?
          "点击上方「加个股」或「加行业」建立观察队列。不同申万行业可以放入同一组。" :
          "当前筛选无匹配记录。"}</p>`}</div>
      <div class="rp-foot">变化比较上次观察与截止日的白黄线位置、定式和大单方向。区涨取比较区间，日涨和大单取截止日。</div>
    </section>`;
  }
  function track(c, row) {
    if (!row) return `<section class="rp-pane"><div class="rp-bar"><strong>研究记录</strong></div>
        <p class="rp-hint">选中成员可填写等待与证伪条件，追踪公告、订单与验证结果。</p></section>`;
    const { m, q, delta } = row, key = keyOf(m);
    const name = identity(c,m).name;
    const entries = journal(c).entries.filter(e => e.group === group && keyOf(e) === key).reverse();
    const fields = e => [["依据",e.thesis],["等待",e.wait],["证伪",e.invalid]]
      .filter(([,v]) => v).map(([k,v]) => `<p><span>${k}</span>${esc(v)}</p>`).join("");
    const source = e => {
      if (!e.source) return "";
      const label = esc(e.source);
      const link = /^https?:\/\/\S+$/i.test(e.source) ?
        `<a href="${label}" rel="noopener noreferrer" target="_blank">${label}</a>` : label;
      return `<div class="rp-source">${link} · ${esc(e.published || e.day)} 发布</div>`;
    };
    const byId = new Map(entries.map(e => [e.id,e]));
    const items = entries.map(e => {
      const event = e.kind === "event";
      const previous = byId.get(e.follows);
      const title = event ? e.status : e.archived ? "移出" : "观察";
      return `<div class="rp-record">
        <div><time title="本机保存 ${esc(new Date(e.saved).toLocaleString())}">${esc(e.day)}</time>
        <b>${esc(title)}</b> ${event ?
          `<button data-follow="${esc(e.id)}">跟进</button>` :
          `${esc(e.role || "")} ${e.baseline ? "· 收盘 " + fmt(e.baseline.close) : ""}`}</div>
        ${previous ? `<div class="rp-source">跟进 ${esc(previous.day)} · ${esc(String(previous.note).slice(0,42))}</div>` : ""}
        ${event ? `<p>${esc(e.note)}</p>` : e === m || e.archived ? "" : fields(e)}
        ${e === m ? "" : source(e)}
      </div>`;
    }).join("");
    const restricted = resolve(c,m).stock?.canObserve === false;
    const position = q => q ? `收 ${fmt(q.close)}　白 ${fmt(q.white)}　黄 ${fmt(q.yellow)}` : "无报价";
    return `<section class="rp-pane">
      <div class="rp-bar"><strong title="${esc(name)}">${esc(name)}</strong>
        <button data-rp="edit">${m.archived ? "恢复观察" : "改观察"}</button>
        <button data-rp="event">记事件</button>
        <button data-rp="case"${disabled(restricted || !m.code || !chartTarget(c,m) || m.archived)}>转交易卡</button>
        ${m.archived ? "" : '<button class="rp-push" data-rp="archive">移出</button>'}</div>
      <div class="rp-scroll rp-details" data-scroll="details">
        ${restricted ? '<p class="rp-gap">风险警示或证券简称待核对，可保留研究，不能建立交易卡。</p>' : ""}
        ${m.code ? `<div class="rp-reference">
          ${m.day !== c.day ? `<div>${esc(m.day)}　${position(m.baseline)}</div>` : ""}
          <div>${esc(c.day)}　${position(q)}</div>
          ${delta.length ? `<div class="rp-change">${esc(delta.join(" · "))}</div>` : ""}
        </div>` : ""}
        ${fields(m) || '<p class="rp-hint">尚未填写研究依据或等待条件。</p>'}${source(m)}
        <h3>观察与事件　<small>按记录日倒序</small></h3>${items}
      </div>
    </section>`;
  }

  function render(keep = false) {
    const c = context();
    chooseGroup(c, focusBook === c.book ? group : DEFAULT_GROUP);
    if (industry && !index(c.snapshot).sectors.has(industry)) industry = "";
    const { groups } = journal(c);
    const range = endpoints(c), rows = memberRows(c,groups.get(group));
    const row = rows.find(r => keyOf(r.m) === selected) || rows[0];
    selected = row ? keyOf(row.m) : "";
    const scroll = new Map(Array.from(panel.querySelectorAll("[data-scroll]"),
      el => [el.dataset.scroll, [el.scrollLeft,el.scrollTop]]));
    panel.innerHTML = `<div class="rp-header">
        <button data-rp="close" title="返回行情（Esc）">← 回行情</button>
        <h2>研究池</h2><b>${bookLabel(c)} · ${esc(c.day)}</b>
        <span>区间 ${esc(range.start)} — ${esc(range.end)}</span>
        <button class="rp-push" data-rp="group">新建组合</button>
        <button data-rp="sector"${disabled(!c.sectorId)}>＋ 加行业 ${esc(resolve(c,{sectorId:c.sectorId}).sector?.name)}</button>
        <button class="rp-primary" data-rp="stock"${disabled(!c.code || !chartTarget(c,c))}>＋ 加个股 ${esc(resolve(c,c).stock?.name)}</button></div>
      <div class="rp-top">${directionsTable(c,range,groups)}</div>
      <div class="rp-bottom">${queue(c,rows)}${track(c,row)}</div>
      <div class="rp-footer"><span>${standalone ? "本浏览器" : "本机研究库"} · ${bookLabel(c)}记录</span>
        <span>来源为终端收盘快照。超额为同行情口径的行业活跃市值涨幅减全 A 涨幅，单位为百分点。广度、资金按截止日去重行业统计。</span>
        <output data-rp-message>${readError ? "部分本地记录读取失败" : ""}</output></div>`;
    panel.querySelectorAll("[data-scroll]").forEach(el => {
      if (scroll.has(el.dataset.scroll) && (keep || ["groups","industries"].includes(el.dataset.scroll))) {
        el.scroll(...scroll.get(el.dataset.scroll));
      }
    });
    const list = panel.querySelector('[data-scroll="queue"]');
    list.tabIndex = -1;
    if (!keep || document.activeElement === document.body || document.activeElement.id === "research")
      list.focus({preventScroll:true});
    const active = panel.querySelector('[data-member][aria-selected=true]');
    if (active) {
      const outer = active.closest(".rp-scroll");
      if (active.offsetTop - outer.scrollTop < active.offsetHeight || active.offsetTop + active.offsetHeight > outer.scrollTop + outer.clientHeight)
        outer.scrollTop = active.offsetTop - outer.clientHeight/2;
    }
  }

  function edit(kind, member, previous) {
    const c = context(), lists = journal(c).groups;
    const isMember = kind === "member", isEvent = kind === "event";
    const m = member || {};
    draft = { kind, m, previous, group, book:c.book, day:c.day };
    const title = isMember ? "加入观察" : isEvent ? previous ? "跟进事件" : "记录事件" : "新建研究组合";
    const groupInput = '<label>组合名称<input name="newGroup" placeholder="如 算力 · 光互联" maxlength="32"></label>';
    const fields = isMember ? `
      <label>研究组合<select name="group">
        ${Array.from(lists.keys(), name => option(name,group)).join("")}
        <option value="">＋ 新建组合…</option>
      </select></label>
      <div hidden>${groupInput}</div>
      <label>产业环节<input name="role" maxlength="50" placeholder="如 上游材料、设备、下游需求"></label>
      <label>业务依据<textarea name="thesis" rows="2" maxlength="600" placeholder="为什么把它放进这条产业链？"></textarea></label>
      <label>等待条件<input name="wait" maxlength="250" placeholder="下一次复核要看什么？"></label>
      <label>证伪条件<input name="invalid" maxlength="250" placeholder="什么情况会推翻这个判断？"></label>` : isEvent ? `
      ${previous ? `<p class="rp-previous">${esc(previous.day)} · ${esc(previous.note)}</p>` : ""}
      <label>验证状态<select name="status">${["待核实","有进展","已验证","已证伪"].map(v=>option(v)).join("")}</select></label>
      <label>事件内容<textarea name="note" rows="4" maxlength="600" required placeholder="记录新增事实、对判断的影响与下次复核点"></textarea></label>` : groupInput;
    editor.innerHTML = `<form autocomplete="off">
      <div class="rp-header"><h2>${title}</h2><b>${esc(m.name)}</b>
        <span class="rp-push">${bookLabel(c)} · ${esc(c.day)}</span></div>
      <div class="rp-fields">${fields}
        ${isMember || isEvent ? `<label>来源<input name="source" maxlength="400" ${isEvent ? "required" : ""}
          placeholder="公告标题、原文链接或个人观察"></label>
        <label>发布日期<input name="published" type="date" max="${esc(c.day)}"
          ${isEvent ? "required" : ""} value="${esc(c.day)}"></label>` : ""}
      </div>
      <div class="rp-footer"><output></output><button type="button" class="rp-push" data-cancel>取消</button>
        <button type="submit" class="rp-primary">保存</button></div></form>`;
    const form = editor.querySelector("form"), fieldsByName = form.elements;
    if (!isEvent) fieldsByName.newGroup.required = !isMember;
    if (isMember) {
      const populate = () => {
        const name = fieldsByName.group.value;
        const existing = lists.get(name)?.get(keyOf(m));
        fieldsByName.newGroup.parentElement.parentElement.hidden = !!name;
        fieldsByName.newGroup.required = !name;
        for (const k of ["role","thesis","wait","invalid","source","published"])
          fieldsByName[k].value = existing?.[k] || (k === "published" ? c.day : "");
        form.querySelector("h2").textContent = existing ? existing.archived ? "恢复观察" : "更新观察" : "加入观察";
        if (!name) fieldsByName.newGroup.focus();
      };
      fieldsByName.group.addEventListener("change", populate);
      populate();
    }
    editor.showModal();
    (fieldsByName.note || fieldsByName.role || fieldsByName.newGroup).focus();
  }

  function save(event) {
    event.preventDefault();
    const form = event.target;
    const c = context(), { kind, m, day, book, previous } = draft;
    const fail = text => { form.querySelector("output").textContent = text; };
    if (c.day !== day || c.book !== book) return fail("账本或截止日已更改，请重新打开。");
    const fields = Object.fromEntries(Array.from(new FormData(form), ([k,v]) => [k,v.trim()]));
    const name = kind === "event" ? draft.group : fields.group || fields.newGroup;
    if (!name) return fail("请填写组合名称。");
    if ((kind === "group" || kind === "member" && !fields.group) && journal(c).groups.has(name))
      return fail("组合名称已存在。");
    if (fields.published && (!isoDay(fields.published) || fields.published > day))
      return fail("发布日期不能晚于截止日。");
    if (kind === "event" && (!fields.source || !fields.note || !fields.published))
      return fail("请填写事件、来源和发布日期。");
    if (kind === "member" && fields.source && !fields.published)
      return fail("请填写来源的发布日期。");
    // Editing historical research is allowed. Adding or restoring a stock
    // in 自选 must satisfy the same as-of rule as the star button.
    if (kind === "member" && name === DEFAULT_GROUP && m.code) {
      const old = journal(c).groups.get(name).get(m.code);
      const issue = (!old || old.archived) && watchlistIssue(c,m);
      if (issue) return fail(issue);
    }
    const entry = { kind, group:name };
    if (kind !== "group") Object.assign(entry, identity(c,m), { source:fields.source, published:fields.published });
    if (kind === "member") {
      Object.assign(entry, { role:fields.role, thesis:fields.thesis, wait:fields.wait, invalid:fields.invalid,
        baseline:quote(resolve(c,m).stock) });
    }
    if (kind === "event") Object.assign(entry, { note:fields.note, status:fields.status, follows:previous?.id });
    const original=draft;
    append(c,entry,()=>{
      if (original===draft) {
        editor.close();
        chooseGroup(c,name);
        selected = keyOf(m) || "";
        if (kind !== "event") { industry = ""; mode = "全部"; }
      }
      refresh();
      api.onChange?.();
      notice(name + " · 已保存");
    });
  }

  function add(type = "stock") {
    const c = context();
    chooseGroup(c, focusBook === c.book ? group : DEFAULT_GROUP);
    const target = { sectorId:c.sectorId, code:type === "stock" ? c.code : "" };
    if (!chartTarget(c,target) || (type === "stock" && !target.code)) return notice("请先定位有行情的标的。");
    edit("member",identity(c,target));
  }
  // Keep the current quotes and research on the same date and book. Changing
  // pages only replaces the main area, so chart selections and drafts survive.
  function showPage(page) {
    const previous = currentPage();
    if (page) api.resetGrid?.();
    if (previous === "watchlist" && page !== previous) watchView.suspend();
    if (overview) overview.hidden = page !== "overview";
    panel.hidden = page !== "pool";
    if (watch) watch.hidden = page !== "watchlist";
    if (desk) {
      desk.hidden = !!page;
      panel.inert = desk.inert;
      if (watch) watch.inert = desk.inert;
    }
    const links = document.querySelector(".mobile-jump");
    if (links) links.hidden = !!page;
    const nav = {"":"home", overview:"overviewLink", pool:"research", watchlist:"watchlistLink"};
    document.getElementById(nav[previous])?.removeAttribute("aria-current");
    document.getElementById(nav[page])?.setAttribute("aria-current","page");
    document.title = (page === "overview" ? "盘面总览 · " : page === "watchlist" ? "自选池 · " : page === "pool" ? "研究池 · " : "") + pageTitle;
    const hash = page ? "#" + page : "";
    if (!standalone && location.hash !== hash && (page || ["#pool","#watchlist","#overview"].includes(location.hash))) {
      history.pushState(null, "", location.pathname + location.search + hash);
    }
    if (!page) document.getElementById(nav[previous])?.focus({ preventScroll: true });
    if (scrollY) window.scrollTo(0,0);
  }
  function open(id) {
    if (currentPage() === "pool" && (!id || id === group)) return;
    const c = context();
    chooseGroup(c, id ?? (focusBook === c.book ? group : DEFAULT_GROUP));
    industry = "";
    mode = "全部";
    selected = c.code || c.sectorId;
    showPage("pool");
    render();
  }
  function openOverview() {
    if (!overview) return;
    if (!isOverview()) showPage("overview");
    api.renderOverview?.();
  }
  function openWatchlist() {
    if (!watchView || isWatchlist()) return;
    showPage("watchlist");
    renderWatchlist(true);
  }
  function renderWatchlist(focus) {
    const c = context();
    const entries = journal(c).entries.filter(m => m.kind === "member" && m.group === DEFAULT_GROUP && m.code);
    watchView.render(c, entries, readError || workspace?.status()?.state === "error", focus);
  }
  function close() {
    if (isOpen()) showPage("");
  }
  const targetPage = () => overview && location.hash === "#overview" ? "overview" : location.hash === "#pool" ? "pool" :
    watchView && location.hash === "#watchlist" ? "watchlist" : "";
  function route() {
    const page = targetPage();
    if (desk?.inert || page === currentPage()) return;
    if (!page) close();
    else if (page === "overview") openOverview();
    else if (page === "watchlist") openWatchlist();
    else if (!panel.hasChildNodes()) open();
    else {
      showPage("pool");
      render(true);
    }
    // A previous fragment may carry stale day, book or symbol parameters.
    api.sync?.();
  }
  function refresh() {
    const c = context();
    if (editor.open && (draft.day !== c.day || draft.book !== c.book)) editor.close();
    if (!standalone && targetPage() !== currentPage()) route();
    else if (isOverview()) openOverview();
    else if (isWatchlist()) renderWatchlist(false);
    else if (isOpen()) render(true);
  }

  function handlePanel(event) {
    const c = context(), target = event.target;
    const control = target.closest("button"), row = target.closest("tr");
    const key = row?.dataset.member || selected, log = journal(c);
    const member = log.groups.get(group)?.get(key);
    if (row?.dataset.group) {
      chooseGroup(c,row.dataset.group);
      industry = "";
      mode = "全部";
    } else if (control?.dataset.chartSector) {
      return jump(c,{ sectorId:control.dataset.chartSector });
    } else if (row?.dataset.industry) {
      industry = industry === row.dataset.industry ? "" : row.dataset.industry;
      mode = "全部";
    } else if (control?.dataset.mode) mode = control.dataset.mode;
    else if (control?.dataset.follow && member) {
      const source = log.entries.find(e => e.id === control.dataset.follow);
      return edit("event",member,source);
    } else {
      selected = key;
      switch (control?.dataset.rp) {
        case "close": return close();
        case "group": return edit("group");
        case "sector": case "stock": return add(control.dataset.rp);
        case "reset-filter": industry = ""; break;
        case "chart": return jump(c,member);
        case "case": return jump(c,member,true);
        case "edit": return edit("member",member);
        case "event": return edit("event",member);
        case "archive":
          return append(c,{...member, archived:true, baseline:quote(resolve(c,member).stock)},()=>{
            api.onChange?.();
            refresh();
            notice("已移出，可从「已移出」恢复。");
          });
        default: if (!row?.dataset.member) return;
      }
    }
    render(!!row?.dataset.member);
  }

  function keyboard(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (!["ArrowDown","ArrowUp","Enter","Escape"].includes(event.key)) return;
    event.stopPropagation();
    if (event.key === "Escape") return close();
    const c = context();
    if (event.key === "Enter" && !event.target.closest("button,a")) {
      const member = journal(c).groups.get(group)?.get(selected);
      if (member) jump(c, member);
    }
    if (!["ArrowDown","ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    const rows = memberRows(c,journal(c).groups.get(group));
    if (!rows.length) return;
    const i = rows.findIndex(r => keyOf(r.m) === selected);
    selected = keyOf(rows[(i + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length].m);
    render(true);
  }
  function init(options) {
    api = options;
    if (panel) return refresh();
    desk = document.getElementById("desk");
    pageTitle = document.title;
    panel = document.createElement("main");
    panel.id = "researchPool";
    panel.hidden = true;
    panel.setAttribute("aria-label","研究池");
    editor = document.createElement("dialog");
    editor.id = "researchEditor";
    editor.setAttribute("aria-label","编辑研究记录");
    toast = document.createElement("div");
    toast.id = "researchNotice";
    toast.setAttribute("role","status");
    document.body.insertBefore(panel,desk);
    document.body.append(editor,toast);
    watch = document.getElementById("watchlist");
    if (watch) watchView = window.TradingWatchlist.mount(watch, {
      close, setStar, esc, fmt, signed, tone, bookLabel, loadCharts:api.loadCharts,
      lookup: (c,code) => index(c.snapshot).stocks.get(code),
      locate(code) {
        const target = chartTarget(context(), {code});
        if (!target) return notice("截止日没有对应行情。");
        close();
        api.locate(target);
      },
    });
    if (!standalone) {
      // Back/forward after a chart or symbol change may change the query
      // string too. Those same-document entries do not always fire hashchange.
      window.addEventListener("popstate",route);
      window.addEventListener("hashchange",route);
    }
    if (desk) {
      // During a date switch the old snapshot must not accept new records.
      const lock = () => {
        panel.inert = desk.inert;
        if (watch) watch.inert = desk.inert;
      };
      lock();
      new MutationObserver(lock).observe(desk,{ attributeFilter:["inert"] });
    }
    panel.addEventListener("click",handlePanel);
    panel.addEventListener("keydown",keyboard);
    editor.addEventListener("click", e => { if (e.target.closest("[data-cancel]")) editor.close(); });
    editor.addEventListener("submit",save);
    editor.addEventListener("cancel", e => { if (editor.querySelector("form")?.inert) e.preventDefault(); });
    editor.addEventListener("keydown", e => e.stopPropagation());
    if (standalone) window.addEventListener("storage", e => {
      if (!e.key || e.key.startsWith(PREFIX)) {
        cached = null;
        if (!editor.open) refresh();
        api.onChange?.();
      }
    });
  }
  window.ResearchPool = { init, open, openOverview, openWatchlist, close, isOpen, isOverview, isWatchlist,
    add, star, isStarred, step, events, refresh, groups };
})();
