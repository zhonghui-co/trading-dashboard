"use strict";
const byId = id => document.getElementById(id);
const form = byId("review-form");
const dayInput = byId("day");
const labels = {hypothesis:"供需变化", flow:"资金证据", action:"当日行动", risk:"跟随与认错", harvest:"部分止盈", exit:"离场依据", review:"执行回看"};
let day = "", version = 0, dirty = false, reading = false, saving = false;
let coverage = {}, marketHistory = {}, sessions = [], rules = [], references = [], evidence = "";

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function anchor(text, url) {
  const node = el("a", text);
  node.href = url;
  return node;
}
async function request(url, options) {
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(body.error || "读取失败"), {status:response.status});
  return body;
}
function locked(value) {
  for (const field of form.elements) field.disabled = value;
  byId("quote").disabled = value || !evidence;
}
function renderRoutes() {
  const compact = day.replaceAll("-", "");
  const routes = [
    ["市场与行业复盘", "工作台快照截至 " + (coverage.workbench || "待接入"), "market"],
    ["定式选股", "回看 B1、B2、砖型图与日 K", "scan"],
    ["预案与持仓", "认错位、仓位、成交与执行偏差", "book"],
    ["研究与组合回放", "比较策略样本与资金约束", "study"],
    ["v6 与 v6-flow 看板", "v6 至 " + (coverage.v6Latest || "待读取") + " · 资金榜 " + (coverage.flowLatest || "待读取"), null]
  ];
  byId("routes").replaceChildren(...routes.map(([title, help, tab]) => {
    const url = tab ? "/workbench/?tab=" + tab + "&day=" + compact : "/legacy/index.html?day=" + compact;
    const a = anchor("", url);
    a.className = "route";
    a.append(el("strong",title + " ↗"),el("small",help));
    return a;
  }));
  const format = n => Number.isFinite(n) ? n.toLocaleString("zh-CN",{maximumFractionDigits:2}) : "缺数";
  const evidenceLines = [];
  for (const [key, title] of [["volume","量能"],["chips","活筹"]]) {
    const row = marketHistory[key]?.[compact];
    if (row) {
      const flag = row[2] === "bull" ? "多" : row[2] === "bear" ? "空" : row[2];
      evidenceLines.push("v6 " + title + " · 收盘 " + format(row[0]) + " 亿，较前日 " + format(row[1]) + " 亿" +
        (flag && row[3] ? "。最近区间标记 " + flag + "（" + row[3] + "）" : ""));
    }
  }
  const first = window.v6Archive?.flowLeaders?.[compact];
  if (first) {
    evidenceLines.push("v6-flow · 已收录二级行业中当日大单及特大单净额最高为" + first.name + "（" + format(first.mf) + " 亿）。");
  }
  evidence = evidenceLines.length ? day + "\n" + evidenceLines.join("\n") : "";
  byId("evidence").textContent = evidence || "此日暂无可引用的 v6 归档读数。";
  byId("quote").disabled = reading || saving || !evidence || byId("save").disabled;
}
function renderHistory(rows) {
  const box = byId("history");
  box.replaceChildren();
  if (!rows.length) box.append(el("p","该日尚无保存记录。"));
  for (const row of rows) {
    const panel = el("details", undefined, "saved");
    panel.append(el("summary","第 " + row.version + " 版 · " + new Date(row.saved).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"}) + "（上海）"));
    for (const [k,title] of Object.entries(labels)) {
      if (row.fields[k]) panel.append(el("p", title + "　" + row.fields[k]));
    }
    box.append(panel);
  }
}
async function savedDays() {
  const dates = await request("/desk/days");
  byId("saved-days").replaceChildren(new Option("选择历史记录",""), ...dates.map(d => new Option(d,d)));
}
async function openDay(next) {
  if (!next || saving || (dirty && !window.confirm("当前有未保存的修改，放弃修改并切换日期？"))) {
    dayInput.value = day;
    byId("saved-days").value = "";
    return;
  }
  day = next;
  dayInput.value = day;
  dirty = false;
  reading = true;
  locked(true);
  form.reset();
  byId("version").textContent = "";
  byId("history").replaceChildren();
  byId("status").textContent = "读取中…";
  renderRoutes();
  try {
    const {history} = await request("/desk/journal?day=" + next);
    if (day !== next) return;
    version = history[0]?.version || 0;
    if (version) for (const k of Object.keys(labels)) form.elements[k].value = history[0].fields[k];
    renderHistory(history);
    byId("version").textContent = version ? "第 " + version + " 版" : "新记录";
    byId("status").textContent = "";
    reading = false;
    locked(false);
  } catch (error) {
    if (day === next) byId("status").textContent = error.message + "。重新选择日期可重试。";
  }
}
form.addEventListener("input", () => { dirty = true; });
dayInput.onchange = () => openDay(dayInput.value);
byId("saved-days").onchange = e => { if (e.target.value) openDay(e.target.value); };
byId("quote").onclick = () => {
  const field = form.elements.flow;
  if (evidence && !field.value.includes(evidence)) {
    field.value = [field.value.trim(), evidence].filter(Boolean).join("\n");
    dirty = true;
  }
  field.focus();
};
window.addEventListener("beforeunload", e => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
form.onsubmit = async e => {
  e.preventDefault();
  if (saving || reading) return;
  const fields = Object.fromEntries(Object.keys(labels).map(k => [k,form.elements[k].value]));
  saving = true;
  locked(true);
  dayInput.disabled = byId("saved-days").disabled = true;
  try {
    const endpoint = "/desk/journal?day=" + day;
    const row = await request(endpoint, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({version, fields})});
    version = row.version;
    dirty = false;
    byId("version").textContent = "第 " + version + " 版";
    byId("status").textContent = "已保存";
    const [historyResponse] = await Promise.all([request(endpoint),savedDays()]);
    renderHistory(historyResponse.history);
  } catch (error) {
    byId("status").textContent = error.message;
    if (error.status === 409) {
      const remote = await request("/desk/journal?day=" + day);
      renderHistory(remote.history);
      byId("history").parentElement.open = true;
      if (window.confirm("已保留当前草稿。载入最新版本号，并允许将此草稿另存为下一版？")) version = remote.history[0].version;
    }
  } finally {
    saving = false;
    locked(false);
    dayInput.disabled = byId("saved-days").disabled = false;
  }
};
function sourceLink(text, path) {
  return anchor(text, "/desk/source?path=" + encodeURIComponent(path));
}
function sessionLinks(s) {
  const links = el("div",undefined,"links");
  if (s.note) links.append(sourceLink("去水笔记",s.note));
  s.transcripts.forEach((path,i) => links.append(sourceLink("逐字稿 " + (i+1),path)));
  return links;
}
function renderLibrary() {
  const query = byId("query").value.toLowerCase().trim(), view = byId("view").value;
  const items = view === "rules" ? rules : view === "sessions" ? sessions : references;
  const matches = items.filter(item => JSON.stringify(item).toLowerCase().includes(query));
  byId("counts").textContent = "共 " + matches.length + " 条";
  const rows = matches.map(item => {
    if (view === "references") {
      const p = el("p"); p.append(sourceLink(item.title,item.path)); return p;
    }
    const details = el("details",undefined,"item");
    if (view === "rules") {
      details.append(el("summary",item.stage + " · " + item.title), el("p",item.summary),el("p",item.check),
        el("p",item.kind + " · " + item.locator,"meta"));
      for (const id of item.sources) {
        const s = sessions.find(s => s.id === id);
        if (s) details.append(el("p",s.date + " " + s.title,"meta"),sessionLinks(s));
      }
    } else {
      details.append(el("summary",item.date + "　" + item.title),el("p",item.summary || item.coverage),
        el("p",item.coverage,"meta"),sessionLinks(item));
    }
    return details;
  });
  byId("results").replaceChildren(...rows);
}
byId("query").oninput = byId("view").onchange = renderLibrary;
const chinaDate = new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const selectedDay = new URLSearchParams(location.search).get("day");
openDay(/^\d{4}-\d{2}-\d{2}$/.test(selectedDay) ? selectedDay : chinaDate);
savedDays().catch(e => byId("status").textContent = e.message);
Promise.all([request("/knowledge/rules.json"),request("/knowledge/sources.json")]).then(([r,s]) => {
  rules = r.rules; sessions = s.sessions; references = s.references; renderLibrary();
}).catch(e => byId("counts").textContent = e.message);
request("/desk/coverage").then(data => {coverage = data; renderRoutes();}).catch(() => {});
request("/legacy/market-history.json").then(data => {marketHistory = data; renderRoutes();}).catch(() => {});
