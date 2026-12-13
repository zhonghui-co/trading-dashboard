"use strict";
const $ = id => document.getElementById(id);
const archive = window.v6Archive;
const dayArg = new URLSearchParams(location.search).get("day");
function validDay(value) {
  if (!/^(?:[0-9]{8}|[0-9]{4}-[0-9]{2}-[0-9]{2})$/.test(value)) return false;
  const digits = value.replaceAll("-", "");
  const iso = digits.slice(0,4) + "-" + digits.slice(4,6) + "-" + digits.slice(6,8);
  const parsed = new Date(iso + "T00:00:00Z");
  return digits.slice(0,4) !== "0000" && Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0,10) === iso;
}
const cutoff = dayArg === null ? "99991231" : dayArg.replaceAll("-", "");
const validCutoff = dayArg === null || validDay(dayArg);
const showDay = d => d ? [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8)].join("-") : "—";
const format = (v, digits = 2) => typeof v === "number" && Number.isFinite(v)
  ? v.toLocaleString("zh-CN", {minimumFractionDigits: digits, maximumFractionDigits: digits}) : "—";
const sign = v => (v > 0 ? "+" : "") + format(v);
const caches = new Map();
const listeners = new Map();
let current = null;
let sequence = 0;
let flowSequence = 0;

function options(select, pairs, prefer) {
  select.replaceChildren(...pairs.map(([value, label]) => new Option(label, value)));
  if (pairs.some(([value]) => value === prefer)) select.value = prefer;
}

window.onArchiveYear = async (key, encoded) => {
  const target = listeners.get(key);
  if (!target) return;
  try {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const decoded = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    target.resolve(await new Response(decoded).json());
  } catch (error) {
    target.reject(error);
  }
};

function loadYear(key) {
  if (caches.has(key)) return caches.get(key);
  if (listeners.has(key)) return listeners.get(key).promise;
  const promise = new Promise((resolve, reject) => {
    listeners.set(key, {resolve, reject});
    const el = document.createElement("script");
    el.src = "data/" + key + ".js";
    el.onerror = () => { el.remove(); reject(new Error("本年份归档包缺失或读取失败")); };
    el.onload = () => el.remove();
    document.head.append(el);
  }).then(data => {
    caches.set(key, data);
    if (caches.size > 2) caches.delete(caches.keys().next().value);
    return data;
  }).finally(() => listeners.delete(key));
  listeners.get(key).promise = promise;
  return promise;
}

function sectorOptions(prefer) {
  const meta = archive.modes[$("mode").value].sectors;
  const entries = Object.entries(meta).filter(([,v]) => v[1] === $("level").value)
    .sort((a,b) => a[1][0].localeCompare(b[1][0], "zh"));
  options($("sector"), entries.map(([k,v]) => [k, v[0] + " · " + k]), prefer);
}

function yearOptions(prefer) {
  const mode = archive.modes[$("mode").value];
  const available = validCutoff && cutoff >= mode.firstDay
    ? Object.keys(mode.years).filter(y => y <= cutoff.slice(0,4)).sort().reverse() : [];
  options($("year"), available.map(y => [y,y]), prefer);
}

async function refreshYear(preferredDate) {
  const id = ++sequence;
  current = null;
  $("flow-body").hidden = $("evidence").hidden = true;
  $("flow-date").textContent = "";
  $("day").replaceChildren();
  const year = $("year").value;
  if (!year) {
    $("status").textContent = validCutoff ? "截至所选日期没有此口径的历史记录。" : "截止日期格式无效。";
    return;
  }
  $("status").textContent = "正在读取本地年度归档…";
  try {
    const model = archive.modes[$("mode").value];
    const data = await loadYear(model.years[year]);
    if (id !== sequence) return;
    const available = data.dates.filter(d => d <= cutoff).reverse();
    if (!available.length) {
      const previous = [...$("year").options].map(o => o.value).find(y => y < year);
      if (previous) {
        $("year").value = previous;
        return refreshYear(preferredDate);
      }
      $("status").textContent = "截至所选日期没有此口径的历史记录。";
      return;
    }
    current = data;
    options($("day"), available.map(d => [d,showDay(d)]), preferredDate);
    $("status").textContent = "";
    renderDay();
  } catch (err) {
    if (id === sequence) $("status").textContent = "读取失败。请确认年度数据包存在，并使用支持 gzip 解压的现代浏览器。" + err.message;
  }
}

function chart(canvas, rows) {
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(260, Math.floor(rect.width)), h = 150;
  const scale = window.devicePixelRatio || 1;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const good = rows.filter(Boolean);
  if (!good.length) return;
  const min = Math.min(...good.map(r => Math.min(r[2], r[4] > 0 ? r[4] : r[2])));
  const max = Math.max(...good.map(r => Math.max(r[1], r[4] || 0)));
  const left = 6, top = 12, bottom = h - 12, right = w - 8;
  const step = (right - left) / rows.length;
  const y = value => bottom - (value - min) / (max - min || 1) * (bottom - top);
  const palette = getComputedStyle(canvas);
  const color = key => palette.getPropertyValue("--"+key).trim();
  ctx.strokeStyle = color("grid");
  for (let i = 0; i <= 3; i++) {
    const py = top + i * (bottom - top) / 3;
    ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(right, py); ctx.stroke();
  }
  rows.forEach((r,i) => {
    if (!r) return;
    const x = left + (i + 0.5) * step;
    ctx.fillStyle = ctx.strokeStyle = r[3] >= r[0] ? color("candle-up") : color("candle-down");
    ctx.beginPath(); ctx.moveTo(x,y(r[1])); ctx.lineTo(x,y(r[2])); ctx.stroke();
    const width = Math.max(1, step * .65);
    ctx.fillRect(x - width/2, Math.min(y(r[0]),y(r[3])), width, Math.max(1,Math.abs(y(r[3])-y(r[0]))));
  });
  ctx.strokeStyle = color("white"); ctx.lineWidth = 1.5; ctx.beginPath();
  let connected = false;
  rows.forEach((r,i) => {
    if (!r || !(r[4] > 0)) { connected = false; return; }
    const x = left + (i + .5) * step;
    if (connected) ctx.lineTo(x,y(r[4])); else ctx.moveTo(x,y(r[4]));
    connected = true;
  });
  ctx.stroke();
}

function instrument(prefix, rows, i, from) {
  const row = rows[i];
  $(prefix+"-value").textContent = row ? format(row[3]) + " 亿元" : "当日无可用日线";
  const labels = {"-1":"N 型下跌", "0":"横盘", "1":"N 型上涨"};
  const publishedDay = archive.modes[$("mode").value].lastDay;
  const structure = $("day").value === publishedDay
    ? "　归档结构 " + (labels[row?.[6]] || "缺失") : "";
  $(prefix+"-metrics").textContent = row
    ? "开 " + format(row[0]) + "　高 " + format(row[1]) + "　低 " + format(row[2]) +
      "　白线 " + format(row[4]) + "　三日斜率 " + sign(row[5]) + "%" + structure
    : "";
  chart($(prefix+"-chart"), rows.slice(from,i+1));
}

function renderDay() {
  if (!current) return;
  const d = $("day").value, i = current.dates.indexOf(d);
  if (i < 0 || d > cutoff) return;
  const from = Math.max(0, i - 89);
  $("evidence").hidden = false;
  const code = $("sector").value;
  $("sector-title").textContent = archive.modes[$("mode").value].sectors[code]?.[0] || "所选行业";
  let anchor = current.priorAnchor;
  for (let n = 0; n <= i; n++) if (current.marks[n]) anchor = [current.dates[n],current.marks[n]];
  $("regime").textContent = showDay(d) + " 收盘　" + (anchor ? "最近转" + anchor[1] + "于 " + showDay(anchor[0]) : "此前无转向标记");
  instrument("all", current.market, i, from);
  instrument("sec", current.sectors[code] || [], i, from);
  $("chart-caption").textContent = showDay(current.dates[from]) + " 至 " + showDay(d) + " · 本年最近 " +
    (i - from + 1) + " 个归档交易日。红为收涨或平收，绿为收跌，白色曲线为趋势白线。";
  renderFlow(d);
}

async function renderFlow(d) {
  const request = ++flowSequence;
  const days = Object.keys(archive.flowDays || {}).sort().reverse();
  const date = days.find(day => day <= d) || (d >= archive.flow.date ? archive.flow.date : null);
  $("flow-body").hidden = true;
  if (!date) {
    $("flow-date").textContent = "截至 " + showDay(d) + "，本地未收录可见的二级资金榜。";
    return;
  }
  let flow;
  try {
    flow = date === archive.flow.date ? archive.flow : await loadYear(archive.flowDays[date]);
  } catch {
    if (request === flowSequence) $("flow-date").textContent = "所选日期的资金归档包读取失败。";
    return;
  }
  if (request !== flowSequence || !current || $("day").value !== d) return;
  $("flow-body").hidden = false;
  $("flow-date").textContent = "归档交易日 " + showDay(flow.date) + "　比较基日 " + showDay(flow.prev);
  const kpis = [["全市场净流入",flow.all_mf],["已映射到二级行业",flow.l2_sum_mf],
    ["未映射净流入",flow.unmatched_mf],["全市场活跃增量",flow.all_active]];
  $("flow-kpis").replaceChildren(...kpis.map(([label,value]) => {
    const div = document.createElement("div"), b = document.createElement("b");
    b.className = value>0 ? "up" : value<0 ? "down" : "";
    div.textContent = label; b.textContent = sign(value) + " 亿"; div.append(b); return div;
  }));
  const term = $("query").value.trim().toLowerCase(), sort = $("sort").value;
  const direction = $("direction").value === "asc" ? 1 : -1;
  const filtered = flow.items.filter(r => [r.code,r.name,r.l1].join(" ").toLowerCase().includes(term))
    .sort((a,b) => Number(a[sort] == null) - Number(b[sort] == null) ||
      direction * ((a[sort] ?? 0) - (b[sort] ?? 0)) || a.code.localeCompare(b.code));
  $("count").textContent = "显示 " + filtered.length + " / " + flow.items.length + " 个二级行业";
  $("rows").replaceChildren(...filtered.map(row => {
    const tr = document.createElement("tr"), button = document.createElement("button");
    button.textContent = row.name;
    button.title = "查看此行业在资金榜交易日的活跃市值";
    button.onclick = async () => {
      $("mode").value = "volume";
      yearOptions(flow.date.slice(0,4)); $("level").value = "L2"; sectorOptions(row.code);
      await refreshYear(flow.date); $("market").scrollIntoView();
    };
    tr.insertCell().append(button); tr.insertCell().textContent = row.l1;
    for (const k of ["mf","mf_5d","active","mf_share","active_share","contrib"]) {
      const suffix = ["mf_share","active_share","contrib"].includes(k) && row[k] != null ? "%" : "";
      const cell = tr.insertCell();
      cell.textContent = sign(row[k]) + suffix;
      cell.className = row[k]>0 ? "up" : row[k]<0 ? "down" : "";
    }
    return tr;
  }));
}

if (!archive || archive.schema !== 1) {
  $("status").textContent = "本地行情索引缺失或版本不匹配。请从交接目录重新导入。";
} else {
  $("mode").onchange = () => {
    const d = $("day").value;
    yearOptions($("year").value); sectorOptions($("sector").value); refreshYear(d);
  };
  $("year").onchange = () => refreshYear();
  $("day").onchange = renderDay;
  $("level").onchange = () => { sectorOptions(); renderDay(); };
  $("sector").onchange = renderDay;
  for (const id of ["query","sort","direction"]) $(id).oninput = () => {
    if (current) renderFlow($("day").value);
  };
  let timer;
  window.addEventListener("resize", () => {
    clearTimeout(timer); timer = setTimeout(renderDay, 100);
  });
  yearOptions(); sectorOptions(); refreshYear();
}
