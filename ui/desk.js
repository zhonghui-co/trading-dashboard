"use strict";

const $ = id => document.getElementById(id);
const deskPalette = Object.fromEntries(["candle-up","candle-down","white","yellow","cyan","grid","dim","muted"]
  .map(key => [key, getComputedStyle(document.documentElement).getPropertyValue("--"+key).trim()]));
const params = new URLSearchParams(location.search);
const feed = params.get("feed") === "v6" ? "v6" : "native";
const viewNames = {
  research:["机会研究","先看市场，再从行业找到值得回到图上核对的标的。"],
  cases:["交易卡","从观察依据、预案到每一笔实际成交，按同一条时间线跟进。"],
  review:["复盘归因","把交易结果与当时写下的依据、风险和执行纪律对照。"]
};
const stages = {watching:"观察中", planned:"等待触发", holding:"持仓中", closed:"已退出", cancelled:"已放弃", reviewed:"已复盘"};
const eventNames = {observe:"建立观察",plan:"冻结预案",buy:"买入成交",sell:"卖出成交",cancel:"放弃机会",review:"完成复盘"};
const state = {
  day:"", days:[], fullDays:[], latest:"", partial:"", book:params.get("book") === "personal" ? "personal" : "practice",
  view:"research", market:null, pool:null, security:null, sector:"", code:"",
  caseId:params.get("case") || "", cards:[], risk:{}, summary:{}, action:"", busy:false,
  marketError:"", poolError:"", stockError:"", caseError:"", loadingCases:false
};
const seq = {market:0,pool:0,stock:0,cases:0};
const drafts = new Map();
const retryTokens = new Map();
let searchTimer;

function escapeHTML(x) {
  return String(x ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
const e = escapeHTML;
const finite = n => typeof n === "number" && Number.isFinite(n);
const num = (n, digits = 2) => finite(n) ? n.toLocaleString("zh-CN",{minimumFractionDigits:digits,maximumFractionDigits:digits}) : "—";
const signed = (n, digits = 2) => finite(n) ? (n>0 ? "+" : "") + num(n,digits) : "—";
const percent = n => finite(n) ? signed(n)+"%" : "—";
const tone = n => finite(n) ? n>0 ? "red" : n<0 ? "green" : "" : "";
const chips = values => (values || []).map(s => '<span class="chip">'+e(s)+'</span>').join(" ");
const empty = message => '<p class="empty">'+e(message)+'</p>';
const tint = (n, text) => '<span class="'+tone(n)+'">'+e(text)+'</span>';
const change = n => tint(n,percent(n));
const stat = (name,value,style="") => '<div><span>'+e(name)+'</span><b class="'+style+'">' +e(value)+'</b></div>';
const metric = (name,value,unit,caption,style="") => '<div class="metric"><span>'+e(name)+'</span><b class="'+style+'">' +e(value)+'<em>'+e(unit)+'</em></b><small>'+e(caption)+'</small></div>';
const rowMarkup = (label, markup) => '<dt>'+e(label)+'</dt><dd>'+markup+'</dd>';
const rec = (label,value) => rowMarkup(label,e(value ?? "—"));
// Replacing a list during a selection must not send the reader back to row one.
function keepVisible(container, previousTop) {
  const list=container.querySelector(".series-list");
  if (!list) return;
  list.scrollTop=previousTop;
  const selected=list.querySelector(".selected");
  if (!selected || !list.clientHeight) return;
  const row=selected.getBoundingClientRect(), box=list.getBoundingClientRect();
  if (row.top < box.top) list.scrollTop += row.top-box.top;
  else if (row.bottom > box.bottom) list.scrollTop += row.bottom-box.bottom;
}
const stageChip = stage => '<span class="chip" data-stage="'+e(stage)+'">'+e(stages[stage])+'</span>';
const details = (title,body,opened=false) => '<details class="details"'+(opened?' open':'')+'><summary>'+e(title)+'</summary>'+body+'</details>';
const linkDay = () => state.day.replaceAll("-","");
const currentCard = () => state.cards.find(card => card.id === state.caseId);
const draftKey = (kind,id="") => [state.book,state.day,kind,id].join("|");
const dayInChina = () => new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
function notify(msg) {
  $("notice").textContent = msg;
  $("notice").hidden = !msg;
}
async function api(path, query={}, body) {
  const endpoint = new URL(path,location.origin);
  for (const [k,v] of Object.entries(query)) if (v) endpoint.searchParams.set(k,v);
  const release = params.get("release") || state.version;
  if (release && !body) endpoint.searchParams.set("release",release);
  const response = await fetch(endpoint,body ? {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)} : {});
  let result;
  try { result = await response.json(); }
  catch (_) { throw Error("服务未返回数据，请重新打开本机交易台。"); }
  if (!response.ok) throw Object.assign(Error(result.error || result.message || "资料读取失败。"),{status:response.status});
  return result;
}
function syncURL() {
  const url = new URL(location.href);
  if (state.day) url.searchParams.set("day",state.day);
  url.searchParams.set("book",state.book);
  if (state.view === "cases" && state.caseId) url.searchParams.set("case",state.caseId);
  else url.searchParams.delete("case");
  url.hash = state.view;
  const back = new URLSearchParams(params);
  back.delete("case");
  for (const [key,value] of Object.entries({day:state.day,book:state.book,feed,code:currentCard()?.code || state.code || ""})) back.set(key,value);
  $("back-terminal").href="/?"+back;
  history.replaceState(null,"",url);
}
function showView(view) {
  if(view!==state.view) notify("");
  state.view = Object.hasOwn(viewNames,view) ? view : "research";
  for (const key of Object.keys(viewNames)) {
    $(key+"-view").hidden = key !== state.view;
    const nav = document.querySelector('nav [data-view="'+key+'"]');
    if (state.view === key) nav.setAttribute("aria-current","page");
    else nav.removeAttribute("aria-current");
  }
  [$("view-title").textContent,$("view-desc").textContent] = viewNames[state.view];
  if (state.view === "research") {
    ensureResearch();
    if(state.security) drawStockChart();
    drawMarketHistory();
  }
  if (state.view === "cases") renderCases();
  if (state.view === "review") renderReview();
  syncURL();
}
function remember(form) {
  if (!form?.dataset.draft) return;
  const data = {};
  for (const [key,value] of new FormData(form)) data[key] = value;
  drafts.set(form.dataset.draft,data);
}
function restore(form) {
  if (!form) return;
  const draft = drafts.get(form.dataset.draft);
  if (draft) for (const [key,value] of Object.entries(draft)) {
    if (form.elements.namedItem(key)) form.elements.namedItem(key).value = value;
  }
}
function onDay(day) {
  if (!day || state.busy) return;
  notify("");
  state.day = day;state.action="";state.poolLimit=100;state.chartDay=null;state.marketIndex=null;
  state.screen = null;
  const fromLink = day === params.get("day") && !state.hasOpened;
  state.hasOpened = true;
  state.sector = fromLink ? params.get("sector") || "" : "";
  state.code = fromLink ? params.get("code") || "" : "";
  if (state.code) { $("search").value = state.code; $("signal").value = "全部"; }
  else if (state.linkedSearch && $("search").value === state.linkedSearch) $("search").value = "";
  state.linkedSearch=state.code;
  state.market = state.pool = state.security = null;
  state.marketError = state.poolError = state.stockError = "";
  ++seq.market; ++seq.pool; ++seq.stock;
  clearTimeout(searchTimer);
  $("asof").value = day;showCoverage();
  $("prev-day").disabled = !state.days.some(d => d < day);
  $("next-day").disabled = !state.days.some(d => d > day);
  renderMarket(); renderPool(); renderStock();
  syncURL();
  state.researchDay="";
  ensureResearch();
  fetchCases();
}
function ensureResearch() {
  // Advancing a paper trade only needs its dated ledger and its own quote.
  if(state.view!=="research" || !state.day || state.researchDay===state.day)return;
  state.researchDay=state.day;
  window.dispatchEvent(new CustomEvent("desk-day",{detail:{day:state.day}}));
  if(!$("rotation").hidden)fetchRotation();
  fetchMarket();
}
async function fetchMarket() {
  const request = ++seq.market;
  try {
    const data = await api("/trade/market",{day:state.day,feed});
    if (request !== seq.market) return;
    state.market = data; renderMarket();
    if (data.available && !data.partial && feed!=="v6") await fetchPool();
    else {state.pool={rows:[],total:0};renderPool();renderStock();}
  } catch (err) {
    if (request !== seq.market) return;
    state.marketError = err.message; renderMarket(); renderPool(); renderStock();
  }
}
function renderMarket() {
  const data = state.market, market = data?.market;showCoverage();
  if (!data?.available || !market) {
    $("market-summary").innerHTML = '<div class="metric" style="grid-column:1/-1"><span>市场环境</span><strong>'+
      e(state.marketError || data?.message || "正在读取归档收盘…")+'</strong></div>';
    $("sectors").innerHTML = empty(data || state.marketError ? "此日缺少行业证据，可切换到已归档的交易日。" : "读取行业中…");
  } else {
    const marketMetric = (label, value) => {
      const regime = value?.regime ? value.regime + (value.since ? " · 确认于 "+value.since : "") : "区间尚待确认";
      return '<div class="metric"><span>'+e(label)+'</span><b>'+num(value?.close)+'<em>亿</em></b>'+
        '<small>当日 '+change(value?.changePct)+' · <span>'+e(regime)+'</span></small></div>';
    };
    $("market-summary").innerHTML =
      marketMetric("量能活跃市值",market.volume)+marketMetric("活筹活跃市值",market.chips)+
      metric("上涨家数",num(market.up,0),"家","有效涨跌样本 "+num(market.valid,0)+" 家")+
      metric("大单与特大单净额",signed(market.flow),"亿","有效资金样本 "+num(market.flowCount,0)+" 家",tone(market.flow));
    renderSectors(data);
  }
  const selected = data?.sectors?.find(s=>s.id===state.sector);
  $("pool-context").textContent = selected ? selected.name+" · "+state.day : "全市场 · "+state.day;
  $("clear-sector").hidden = !state.sector;
  showIndustry(selected);drawMarketHistory();
}
async function fetchPool() {
  const request=++seq.pool;
  ++seq.stock;
  const previousCode = state.code;
  state.pool = state.security = null;
  state.poolError = state.stockError = state.code = "";
  renderPool(); renderStock();
  if (!state.market?.available || state.market.partial || feed === "v6") return;
  try {
    const pool = await api("/trade/candidates",{day:state.day,sector:state.sector,q:$("search").value.trim(),signal:$("signal").value,sort:$("stock-sort").value,limit:state.poolLimit || 100});
    if (request !== seq.pool) return;
    state.pool = pool;
    const code = pool.rows.find(r=>r.code===previousCode)?.code || pool.rows[0]?.code || "";
    state.code = code;
    renderPool();
    if (code) await fetchStock(code);
    else renderStock();
  } catch(err) {
    if (request !== seq.pool) return;
    state.poolError = err.message; renderPool();renderStock();
  }
}
function renderPool() {
  for (const button of document.querySelectorAll(".disc-pick")) {
    button.setAttribute("aria-pressed", String(button.dataset.code === state.code));
  }
  const pool=state.pool;
  if (!pool?.rows?.length) {
    $("candidate-list").innerHTML = empty(state.poolError || (state.market?.partial ? "当日只有市场和行业归档，无法取得个股行。" : pool ? "当前范围没有匹配的标的。可调整行业、代码或定式。" : "等待读取候选。"));
    return;
  }
  const previousTop=$("candidate-list").querySelector(".series-list")?.scrollTop || 0;
  $("candidate-list").innerHTML = '<div class="status-line">命中 '+num(pool.total,0)+' 只 · 当前显示 '+pool.rows.length+' 只</div><div class="series-list">'+pool.rows.map(s=>
    '<button class="pick '+(s.code===state.code?"selected":"")+'" data-stock="'+e(s.code)+'" aria-pressed="'+(s.code===state.code)+'"><span class="rowhead"><strong>'+e(s.name)+'</strong><small class="'+tone(s.changePct)+'">'+percent(s.changePct)+'</small></span><span class="meta">'+e(s.code)+' · '+e(s.sectorName || "行业待核")+'</span><span class="meta">5 日 '+change(s.return5)+' · 大单 '+tint(s.flow,signed(s.flow))+' 亿</span><span class="chips">'+chips(s.signals)+'</span></button>').join("")+'</div>'+(pool.rows.length<pool.total && pool.rows.length<500?'<button class="plain" id="pool-more">显示更多结果</button>':pool.rows.length<pool.total?'<p class="source">已显示前 500 只，可按代码、名称或行业收窄范围。</p>':'');
  keepVisible($("candidate-list"),previousTop);
  if($("pool-more")) $("pool-more").onclick=()=>{state.poolLimit=Math.min(500,(state.poolLimit||100)+100);fetchPool();};
}
async function fetchStock(code) {
  const request=++seq.stock;
  state.code = code;state.chartDay=null;state.security=null;state.stockError="";
  $("security").parentElement.scrollTop=0;
  renderPool();renderStock();
  try {
    const detail = await api("/trade/security",{day:state.day,code});
    if (request !== seq.stock) return;
    state.security=detail;
  } catch(err) {if(request!==seq.stock)return;state.stockError=err.message;}
  renderStock();
}
function renderStock() {
  const detail=state.security, s=detail?.stock;
  if (!s) {
    $("security").innerHTML='<h2>个股证据</h2>'+empty(state.stockError || (state.code?"读取日线和指标…":"从候选表选择标的，查看日线、趋势线和当日信号。"));
    return;
  }
  const bars=detail.bars || [], last=bars[bars.length-1] || {};
  const hint = s.signals?.includes("B1") ? "B1 回看低 J 所在的小 K、缩量和前段上涨结构。"
    : s.signals?.includes("B2") ? "B2 回看此前的 B1、J 拐头与启动阳线，记清确认日。"
    : s.signals?.includes("首砖") ? "首砖回看红砖出现的位置和白黄线，区分启动与高位延续。"
    : s.signals?.includes("单针") ? "单针回看短端回落时长端是否仍高，再核对趋势位置。"
    : "观察当前价量如何印证供需假设，并写清什么现象会推翻判断。";
  $("security").innerHTML='<div class="stockhead"><div><h2>'+e(s.name)+'</h2><div class="sub">'+e(s.code)+' · '+e(s.sectorName || "行业待核")+'</div></div><span id="stock-scope" class="sub"></span><button id="write-observation" type="button">写观察</button><div class="price '+tone(s.changePct)+'">'+num(s.close)+'<small class="'+tone(s.changePct)+'">'+percent(s.changePct)+'</small></div></div>'+
    '<div class="chart"><div class="rowhead"><span>日 K · 个股趋势线</span><span class="stock-key">白线 / <span class="yellow">黄线</span></span></div><canvas id="price-chart" tabindex="0" role="img" aria-label="截至所选日期的前复权日 K 与白黄线"></canvas><div class="rowhead"><span>'+e(bars[0]?.day || "—")+'</span><span>'+e(last.day || "—")+'</span></div><output id="stock-crosshair" class="crosshair"></output></div>'+
    '<div class="grid-stats">'+stat("J 值",num(s.j))+stat("白线",num(last.white))+stat("黄线",num(last.yellow),"yellow")+'</div>'+stockDepth(detail)+
    '<p class="source">'+e([detail.source,detail.priceBasis].filter(Boolean).join(" · "))+'</p><div class="chips">'+chips(s.signals)+'</div><p class="reading">'+e(hint)+'</p>'+
    '<form id="observe-form" data-draft="'+e(draftKey("observe",s.code))+'"><label>观察依据<textarea name="thesis" maxlength="2000" required placeholder="哪项供需变化或资金证据值得跟踪？"></textarea></label><button class="full" type="submit">保存观察并建立交易卡</button></form>';
  updateStockScope();
  $("write-observation").onclick=()=>{
    $("observe-form").scrollIntoView({block:"nearest"});
    $("observe-form").elements.thesis.focus({preventScroll:true});
  };
  restore($("observe-form"));bindChart($("price-chart"),"stock");drawStockChart();
}
function drawStockChart() {
  const canvas=$("price-chart");
  if (!canvas || !canvas.clientWidth) return;
  const bars=state.security?.bars || [], w=canvas.clientWidth, h=canvas.clientHeight, dpr=Math.min(2,window.devicePixelRatio || 1);
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  const ctx=canvas.getContext("2d");ctx.scale(dpr,dpr);
  const values=bars.flatMap(b=>[b.h,b.l,b.white,b.yellow]).filter(finite);
  if (!values.length) {ctx.fillStyle=deskPalette["muted"];ctx.fillText("缺少可绘制的行情",10,25);return;}
  const high=Math.max(...values),low=Math.min(...values);
  const range=high-low || Math.max(.01,high*.02);
  const left=2,right=42,top=7,end=Math.round(h*.77),width=w-left-right;
  const x=i=>left+(i+.5)*width/bars.length;
  const y=price=>top+(high-price)/range*(end-top);
  ctx.font="11px system-ui";ctx.fillStyle=deskPalette["dim"];
  for (let i=0;i<4;i++) {
    const price=high-i*range/3, v=y(price);
    ctx.strokeStyle=deskPalette["grid"];ctx.beginPath();ctx.moveTo(left,v);ctx.lineTo(w-right+2,v);ctx.stroke();
    ctx.fillText(price.toFixed(2),w-right+5,v+3);
  }
  const candle=Math.max(1, Math.min(7,width/bars.length*.66));
  const maxVol=Math.max(1,...bars.map(b=>b.vol||0));
  bars.forEach((b,i)=>{
    if (![b.o,b.h,b.l,b.c].every(finite)) return;
    const px=x(i); ctx.strokeStyle=ctx.fillStyle=b.c>=b.o?deskPalette["candle-up"]:deskPalette["candle-down"];
    ctx.beginPath();ctx.moveTo(px,y(b.h));ctx.lineTo(px,y(b.l));ctx.stroke();
    ctx.fillRect(px-candle/2,Math.min(y(b.o),y(b.c)),candle,Math.max(1,Math.abs(y(b.o)-y(b.c))));
    if (finite(b.vol)) {const size=(h-end-9)*b.vol/maxVol;ctx.globalAlpha=.8;ctx.fillRect(px-candle/2,h-size,candle,size);ctx.globalAlpha=1;}
  });
  for (const [key,color] of [["white",deskPalette["white"]],["yellow",deskPalette["yellow"]]]) {
    ctx.strokeStyle=color;ctx.lineWidth=1.4;ctx.beginPath();let pen=false;
    bars.forEach((b,i)=>{if(!finite(b[key])){pen=false;return;} if(pen)ctx.lineTo(x(i),y(b[key]));else ctx.moveTo(x(i),y(b[key]));pen=true;});ctx.stroke();
  }
  const index=Math.min(bars.length-1,Math.max(0,state.chartDay ?? (bars.length-1))), bar=bars[index];
  if(bar){
    $("stock-crosshair").textContent=bar.day+"　开 "+num(bar.o)+"　高 "+num(bar.h)+"　低 "+num(bar.l)+"　收 "+num(bar.c)+"　量 "+num(bar.vol,0)+" 手";
    if(state.chartDay!=null)crosshair(ctx,x(index),h);
  }
}
async function fetchCases() {
  const request=++seq.cases;
  state.loadingCases=true;state.caseError="";
  state.cards=[];state.risk={};state.summary={};
  renderCases();renderReview();
  try {
    const d=await api("/trade/cases",{day:state.day,book:state.book});
    if (request!==seq.cases) return;
    state.cards=d.cases || [];state.risk=d.riskDesk || {};state.summary=d.summary || {};
    if (!currentCard()) state.caseId=state.cards[0]?.id || "";
  } catch(err) {if(request!==seq.cases)return;state.caseError=err.message;}
  state.loadingCases=false;renderCases();renderReview();syncURL();
}
function frozenInterval(reading) {
  const {segment}=reading;
  const rank=(reading.rank || "—")+" / "+reading.valid+"（有效股）";
  const mode=reading.mode==="chips"?"活筹":"量能";
  const extra="超额 "+tint(reading.excess,signed(reading.excess)+" 点");
  if (!segment) {
    return rec("终端区间",reading.start+" 至 "+reading.end+" · "+mode)+
      rowMarkup("活跃市值","全 A "+change(reading.marketActivity)+" · "+e(reading.sector)+" "+change(reading.sectorActivity))+
      rowMarkup("区间股价",change(reading.performance)+" · 行业等权 "+change(reading.benchmark)+" · "+extra)+
      rec("行业内名次",rank);
  }
  const conditions=[segment.band==="all"?"全部行业（本行业"+segment.label+"）":segment.label,
    segment.cross?"跨行业":"同行成分",...(segment.conditions||[])];
  const sortLabels={stock:"区间涨幅",rank:"行业内名次",flow:"复盘日净额",excess:"行业超额"};
  const row=(label,values)=>'<tr><th scope="row">'+e(label)+'</th>'+
    values.map(n=>'<td>'+change(n)+'</td>').join("")+'</tr>';
  const total=row("全段",[segment.market,segment.sector,segment.stock,segment.benchmark]);
  const legs=segment.pivot?["前段","后段"].map((name,i)=>row(name,[
    segment.marketLegs?.[i],segment.sectorLegs?.[i],segment.stockLegs?.[i],segment.benchmarkLegs?.[i]
  ])).join(""):"";
  return rec("终端区间",[segment.start,segment.pivot,segment.end].filter(Boolean).join(" → ")+" · "+mode)+
    rec("区间挖掘",conditions.join(" · ")+(segment.universe==="exST"?" · 排除 ST、*ST":" · 旧卡原名单可能含 ST、*ST"))+
    (segment.eligible?rec("原始候选",segment.matched+" / "+segment.eligible+" 只 · 按"+sortLabels[segment.sort]+"排序"):"")+
    rowMarkup("行业内名次",e(reading.sector)+" · "+e(rank)+" · "+extra)+
    rowMarkup("分段对照",'<div class="scroll"><table class="segment-evidence"><thead><tr><th>区间</th>'+
      '<th>全 A 活跃</th><th>行业活跃</th><th>个股复权</th><th>行业等权</th></tr></thead><tbody>'+
      total+legs+'</tbody></table></div>');
}
function renderCases() {
  const s=state.summary, totalsLoaded=!state.loadingCases&&!state.caseError;
  const count=v=>totalsLoaded?num(v||0,0):"—";
  $("queue-stats").innerHTML=metric("待写预案",count(s.watching),"张","已冻结原始观察证据")+
    metric("等待触发",count(s.planned),"张","核对预案后登记成交或放弃")+
    metric("正在持有",count(s.holding),"笔","跟踪剩余仓位与退出条件")+
    metric("等待复盘",count(s.reviewDue),"笔","已退出或已放弃");
  for(const count of $("queue-stats").querySelectorAll(".metric b")) {
    if(["0","—"].includes(count.firstChild.textContent)) count.classList.add("idle");
  }
  $("book-note").textContent=state.book==="practice"?"练习账本":"个人账本";
  const status=$("status-filter").value;
  const filtered=state.cards.filter(c=>!status || (status==="finished"?["closed","cancelled"].includes(c.status):c.status===status));
  if (filtered.length && !filtered.some(c=>c.id===state.caseId)) state.caseId=filtered[0].id;
  const queueTop=$("queue").querySelector(".series-list")?.scrollTop || 0;
  $("queue").innerHTML=filtered.length?'<div class="series-list">'+filtered.map(c=>
    '<button class="pick '+(state.caseId===c.id?"selected":"")+'" data-case="'+e(c.id)+'"><span class="rowhead"><strong>'+e(c.name)+'</strong>'+stageChip(c.status)+'</span><span class="meta">'+e(c.code)+' · '+e(c.lastDay)+'</span></button>').join("")+'</div>':
    empty(state.caseError || (state.loadingCases?"读取交易卡…":"该账本在选中日期没有符合条件的交易卡。"));
  keepVisible($("queue"),queueTop);
  const card=filtered.find(c=>c.id===state.caseId);
  if (!card) {
    let message;
    if(state.caseError || state.loadingCases) message=empty(state.caseError || "读取交易卡…");
    else if(state.cards.length) message='<h2>当前进度下没有交易卡</h2><button id="all-cards">查看全部交易卡</button>';
    else message='<h2>新建交易卡</h2>'+empty("从行情或机会研究选择一只股票，写下观察依据。建卡时会保存当日的市场、行业和个股证据。")+
      '<a class="start-link" href="#research">进入机会研究 →</a>';
    $("case-detail").innerHTML='<div class="empty-case">'+message+'</div>';
    if($("all-cards")) $("all-cards").onclick=()=>{ $("status-filter").value=""; $("status-filter").onchange(); };
    return;
  }
  const p=card.plan,pos=card.position,hold=state.risk.holdings?.find(r=>r.id===card.id);
  const evidence=card.evidence || {}, sec=evidence.stock || {},sector=evidence.sector || {},market=evidence.market || {};
  const steps='<div class="case-title"><h2>'+e(card.name)+'</h2>'+stageChip(card.status)+'</div><p class="case-meta">'+e(card.code)+' · '+e(card.createdDay)+' 建卡 · '+e(card.lastDay)+' 最近事件</p>';
  const reading=evidence.terminal;
  const replay=reading?new URLSearchParams({day:evidence.day,feed:reading.feed||"v6",book:state.book,code:card.code,sector:reading.sectorId,
    start:reading.start,end:reading.end,mode:reading.mode,pin:reading.pin||"",cursor:reading.cursor||"",
    viewEnd:reading.viewEnd||evidence.day,span:reading.span||45,mainLine:reading.mainLine||"zx",indicator:reading.indicator||"volume",release:reading.archiveVersion||evidence.version||""}):null;
  if (reading?.level === "L1") replay.set("level","L1");
  if (reading?.signals === false) replay.set("signals","0");
  if (reading?.segment) {
    const {pivot,band,flags,cross}=reading.segment;
    if (pivot) replay.set("segPivot",pivot);
    replay.set("segBand",band||"all");
    if(!reading.segment.universe || reading.segment.universe==="legacy") replay.set("segUniverse","legacy");
    replay.set("segFlags",(flags||[]).join(","));
    replay.set("segScope",cross?"all":"sector");
    if(reading.segment.sort) replay.set("segSort",reading.segment.sort);
  }
  const tape=reading?frozenInterval(reading)+
    rec("参照与光标",(reading.pin||"未钉住")+" · "+(reading.cursor||evidence.day))+
    rec("终端来源",reading.source)+"<dt>打开图证</dt><dd><a id='replay-terminal' href='/?"+e(replay.toString())+"'>回到建卡日和原区间 →</a></dd>":"";
  const frozen=details("观察依据与冻结证据",'<dl class="record">'+rec("假设",card.thesis)+rec("证据日",evidence.day)+tape+rec("市场",["量能 "+(market.volume?.regime || "待确认"),"活筹 "+(market.chips?.regime || "待确认")].join(" · "))+rec("行业",sector.name || sec.sectorName)+rowMarkup("行业量能增量",tint(sector.activeChange,signed(sector.activeChange)+" 亿元"))+rec("收盘与 J 值",num(sec.close)+" 元 · J "+num(sec.j))+rec("信号",(sec.signals || []).join("、") || "自主观察")+(evidence.screen?rec("筛选条件",[evidence.screen.title,...(Array.isArray(evidence.screen.conditions)?evidence.screen.conditions:[evidence.screen.conditions])].filter(Boolean).join(" · ")):"")+rec("来源",evidence.source)+'</dl>',card.status==="watching");
  const plan=p?details("已冻结的预案",'<dl class="record">'+rec("定式",p.setup)+rec("触发条件",p.trigger)+rec("入场 / 止损",num(p.entry)+" / "+num(p.stop)+" 元")+rec("风险预算",num(p.budget)+" 元")+rec("计划股数",num(p.plannedQty,0)+" 股")+rec("计划风险",num(p.plannedRisk)+" 元")+rec("部分兑现",p.harvest)+rec("最终退出",p.exit)+'</dl>',card.status==="planned" || card.status==="holding"):"";
  const pendingBasis=String(card.basisCheck || "").includes("待核对");
  const riskWarning = pos.overBudget && !pendingBasis ?
    '<p class="risk-alert">按预案认错价计算，历史持仓风险峰值 '+num(pos.peakRisk)+' 元，高于预算 '+num(p.budget)+
      ' 元，超出 '+num(pos.peakRisk-p.budget)+' 元。计入买入费用，未计卖出费用和滑点。</p>' : "";
  const positions=pos.boughtQty?'<div class="grid-stats">'+
    stat("剩余 / 可卖（股）",num(pos.qty,0)+" / "+num(pos.sellableQty,0))+
    stat("买入均价（元）",num(pos.entryAvg))+
    stat("入场偏差",percent(pos.entryDeviationPct))+
    stat("余仓成本（元）",pendingBasis?"待核算":num(pos.remainingCost))+
    stat("已实现净损益（元）",pendingBasis?"待核算":signed(pos.realizedPnl),pendingBasis?"":tone(pos.realizedPnl))+
    stat("累计费用（元）",num(pos.totalFees))+
    stat("净损益 / 计划风险",pendingBasis||!finite(pos.rMultiple)?"—":num(pos.rMultiple)+" R")+'</div>'+
    (hold?'<p class="reading">'+e(hold.check || "待复核")+' · 收盘 '+num(hold.close)+' 元 · '+e(hold.priceDay || "缺少估值日")+
      ' · 浮动损益 '+tint(hold.unrealizedPnl,signed(hold.unrealizedPnl))+' 元 · 剩余风险 '+num(hold.openRisk)+' 元</p>':"")+riskWarning:"";
  const events=details("完整时间线（"+card.events.length+"）",card.events.map(v=>{
    const d=v.data||{};let line=d.reason||d.lesson||d.thesis||d.trigger||"";
    if(["buy","sell"].includes(v.type)) line=num(d.price)+" 元 × "+num(d.qty,0)+" 股 · 费用 "+num(d.fee)+" 元　"+line;
    const saved=v.saved?new Date(v.saved).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai"}):"";
    return '<div class="event"><strong>'+e(eventNames[v.type])+'</strong><small>'+e(v.day)+'</small><p>'+e(line)+'</p><small>录入于 '+e(saved)+'</small></div>';
  }).join(""),["closed","cancelled","reviewed"].includes(card.status));
  const action=caseAction(card);
  $("case-detail").innerHTML='<div class="case-heading">'+steps+'</div>'+(pendingBasis?'<p class="reading">公司行为或行情口径待核对，该笔净损益暂缓归因。</p>':"")+positions+
    '<div class="case-work"><div class="evidence">'+frozen+plan+events+'</div>'+
    (action?'<div class="execution">'+action+'</div>':"")+'</div>';
  const form=$("case-detail").querySelector("form");
  restore(form);
  if($("plan-form")) riskPreview();
  if($("fill-form")) fillWindow();
}
function area(label,name,placeholder,full=true) {
  return '<label class="'+(full?"wide":"")+'">'+e(label)+'<textarea name="'+e(name)+'" maxlength="2000" required placeholder="'+e(placeholder)+'"></textarea></label>';
}
function numberField(label,name,step,value="") {
  return '<label>'+e(label)+'<input type="number" name="'+e(name)+'" step="'+step+'" min="'+(name==="fee"?"0":step)+'" value="'+e(value)+'" required></label>';
}
function practiceAdvance() {
  if(state.book!=="practice") return "";
  const next=state.fullDays.find(day=>day>state.day);
  return next ? '<button type="button" data-advance="'+e(next)+'">推进至 '+e(next)+' →</button>' :
    '<span class="field-hint">已到最后一个可用交易日。</span>';
}
function caseAction(c) {
  const kind=state.action;
  const form=(id,heading,body,caption)=>'<form class="form-box" id="'+id+'-form" data-draft="'+e(draftKey(id+(id==="fill"?(kind==="sell"?"sell":"buy"):""),c.id))+'"><h3>'+heading+'</h3>'+body+'<button type="submit">'+caption+'</button></form>';
  const action=(key,label,primary=false)=>'<button data-action="'+key+'" class="'+(primary?"":"quiet")+'">'+label+'</button>';
  if(kind==="cancel" && ["planned","watching"].includes(c.status)) return '<div class="actions">'+action("","返回交易卡")+'</div>'+form("cancel","放弃本次机会",'<div class="fields">'+area("放弃原因","reason","触发条件未满足，还是原假设已经失效？")+'</div>',"记录放弃");
  if(c.status==="watching") {
    const signals=(c.evidence.stock?.signals || []).filter(name=>!/^B3(?![A-Z0-9])/i.test(name));
    const options=[...new Set([...signals,"自主观察","B1","B2","首砖","单针"])];
    return form("plan","制定跟随预案",'<div class="fields"><label>使用的定式<select name="setup">'+options.map(v=>'<option>'+e(v)+'</option>').join("")+'</select></label>'+
      numberField("单笔风险预算（元）","budget","0.01")+numberField("计划入场价（元）","entry","0.0001")+numberField("认错价（元）","stop","0.0001")+
      area("触发条件","trigger","观察什么价量证据后才允许执行？")+area("部分兑现条件","harvest","什么时候放飞多少？",false)+area("退出条件","exit","什么情况要认错或离场？",false)+'</div><p id="risk-preview" class="calc"></p>',"冻结预案")+
      '<div class="actions">'+action("cancel","放弃机会")+'</div>';
  }
  if(["planned","holding"].includes(c.status)) {
    const practice=state.book==="practice";
    if(practice && state.day<=c.planDay) {
      return '<h3>等待下一个交易日</h3><p class="reading">预案于 '+e(c.planDay)+' 盘后冻结。推进证据日后，可按当日原价区间登记练习成交。</p>'+
        '<div class="actions">'+practiceAdvance()+action("cancel","放弃机会")+'</div>';
    }
    const holding=c.status==="holding",canSell=!practice || c.position.sellableQty>0;
    const sell=kind==="sell" && holding && canSell,type=sell?"sell":"buy";
    const actions='<div class="actions">'+action("buy",holding?"登记追加买入":"登记买入",!sell)+
      (holding?(canSell?action("sell","登记减仓 / 退出",sell):'<button type="button" disabled>当天买入不可卖</button>'):action("cancel","放弃机会"))+
      practiceAdvance()+'</div>';
    const maxDay=practice?state.day:dayInChina();
    return actions+form("fill",sell?"登记卖出成交":"登记买入成交",'<input type="hidden" name="type" value="'+type+'"><div class="fields"><label>实际成交日<input type="date" name="day" min="'+e(c.lastDay)+'" max="'+e(maxDay)+'" value="'+e(state.day)+'" required></label>'+numberField("实际价格（元）","price","0.0001")+numberField("成交股数","qty","1")+numberField("实际总费用（元）","fee","0.01","0")+
      '<div id="fill-window" class="wide field-hint" aria-live="polite"></div>'+area("成交依据","reason",sell?"是哪一条放飞或退出条件触发？":"预案的哪个条件被确认？实际成交有何偏差？")+'</div>', sell?"保存卖出成交":"保存买入成交");
  }
  if(["closed","cancelled"].includes(c.status)) return form("review","复盘执行",'<div class="fields"><label>执行纪律<select name="discipline"><option>遵守预案</option><option>部分偏离</option><option>偏离预案</option></select></label>'+area("经验与归因","lesson","哪部分来自方向，哪部分来自执行？下次保留或改进什么？")+'</div>',"保存复盘");
  return c.review?'<h3>复盘结论</h3><dl class="record">'+rec("执行纪律",c.review.discipline)+rec("复盘记录",c.review.lesson)+'</dl>':"";
}
function riskPreview() {
  const form=$("plan-form"),read=k=>Number(form.elements[k].value),entry=read("entry"),stop=read("stop"),budget=read("budget");
  const box=$("risk-preview");
  if(!(entry>stop && stop>0 && budget>0)){box.textContent="输入入场价、较低的认错价和可承受亏损，试算最大计划股数。";return;}
  const maxQty=Math.floor((budget+1e-8)/(entry-stop)),star=/^68[89]/.test(currentCard()?.code || "");
  const qty=star?(maxQty>=200?maxQty:0):Math.floor(maxQty/100)*100;
  box.textContent="试算 "+num(qty,0)+" 股 · 占用 "+num(qty*entry)+" 元 · 计划风险 "+num(qty*(entry-stop))+" 元。按入场价与认错价差计算，未计滑点及费用。";
}
let windowSeq=0;
async function fillWindow() {
  const form=$("fill-form"),caseData=currentCard(),box=$("fill-window");if(!form||!caseData||!box)return;
  const turn=++windowSeq, day=form.elements.day.value,book=state.book;
  // The practice tape must not reveal a later close while the evidence day is pinned.
  if (book==="practice" && (!day || day>state.day || day<caseData.lastDay || day<=caseData.planDay)) {
    box.textContent="练习成交须晚于预案日，不早于卡片最近事件，且不得超过当前证据日。";
    return;
  }
  box.textContent="查询当日股价范围…";
  try {
    const d=await api("/trade/fill-window",{day,code:caseData.code});
    if(turn!==windowSeq||!box.isConnected)return;
    box.textContent=(d.available?"归档原价 "+num(d.low)+"–"+num(d.high)+" 元 · 收盘 "+num(d.close)+" 元。":"当日缺少有效的归档报价。")+
      (book==="practice"?"练习按该日区间登记，盘后预案从下一交易日起执行。":"个人账本按交割单登记。");
  } catch(err) {if(turn===windowSeq && box.isConnected)box.textContent="行情区间未能读取。"+err.message;}
}
function renderReview() {
  const root=$("review-body");
  if(state.loadingCases||state.caseError){root.innerHTML=empty(state.caseError||"读取复盘…");return;}
  const r=state.risk,s=state.summary,holdings=r.holdings||[];
  const table=(title,rows)=>'<section class="panel"><div class="panel-title"><h2>'+title+'</h2></div>'+(rows?.length?'<table><thead><tr><th>分类</th><th>笔数</th><th>净盈利笔数</th><th>已实现净损益</th></tr></thead><tbody>'+rows.map(row=>'<tr><td>'+e(row.label)+'</td><td>'+num(row.count,0)+'</td><td>'+num(row.positive,0)+'</td><td>'+tint(row.netPnl,signed(row.netPnl))+'</td></tr>').join("")+'</tbody></table>':empty("有对应的交易记录后在此汇总。"))+'</section>';
  root.innerHTML='<div class="metrics">'+metric("已核对的已实现净损益",signed(r.verifiedRealizedPnl),"元","含已登记费用 · 待核算 "+num(r.pendingBasis || 0,0)+" 笔",tone(r.verifiedRealizedPnl))+metric("剩余仓位估值",num(r.marketValue),"元","覆盖 "+num(r.marked,0)+" / "+num(r.totalHoldings,0)+" 笔")+metric("按认错价计算的剩余风险",num(r.openRisk),"元","剩余成本减预计回收金额，未计滑点")+metric("已完成复盘",num(s.reviewed||0,0),"笔","待归因 "+num(s.reviewDue||0,0)+" 笔")+'</div>'+
    '<div class="review-cols">'+table("按预案定式",r.bySetup)+table("按执行纪律",r.byDiscipline)+'</div>'+
    '<section class="panel"><div class="panel-title"><div><h2>持仓复核</h2><p>尚未对齐估值的持仓会保留缺数。</p></div></div>'+
    (holdings.length?'<div class="scroll"><table><thead><tr><th>交易卡</th><th>剩余 / 可卖</th><th>估值日</th><th>收盘 / 认错</th><th>浮动损益</th><th>风险</th><th>复核提示</th></tr></thead><tbody>'+holdings.map(h=>'<tr><td><button class="plain" data-open="'+e(h.id)+'">'+e(h.name)+'</button></td><td>'+num(h.qty,0)+' / '+num(h.sellableQty,0)+'</td><td>'+e(h.priceDay||"—")+'</td><td>'+num(h.close)+' / '+num(h.stop)+'</td><td>'+tint(h.unrealizedPnl,signed(h.unrealizedPnl))+'</td><td>'+num(h.openRisk)+'</td><td>'+e(h.check)+'</td></tr>').join("")+'</tbody></table></div>':empty("当日没有持仓。"))+'</section>';
}
function uuid() { return crypto.randomUUID(); }
async function submitEvent(form) {
  if(state.busy) return;
  const input=Object.fromEntries(new FormData(form)),draft=form.dataset.draft;
  const type=({ "observe-form":"observe","plan-form":"plan","cancel-form":"cancel","review-form":"review","fill-form":input.type })[form.id];
  if (!type || !form.reportValidity()) return;
  const card=currentCard(),isObserve=type==="observe";
  if(isObserve && !state.security?.stock) return;
  if(!isObserve && !card)return;
  const day=input.day||state.day;
  if(state.book==="practice" && day>state.day) { notify("请先推进证据日再登记练习成交。");return; }
  delete input.day;delete input.type;
  for(const k of ["entry","stop","budget","price","qty","fee"]) if(k in input)input[k]=Number(input[k]);
  if(isObserve) {input.code=state.security.stock.code;input.sourceVersion=state.security.version;if(state.screen)input.screen=state.screen;}
  const fingerprint=JSON.stringify([type,input,card?.version,state.book,day]);
  const existing=retryTokens.get(draft);
  const token=existing?.fingerprint===fingerprint?existing:{requestId:uuid(),caseId:isObserve?uuid():card.id,fingerprint};
  retryTokens.set(draft,token);
  const body={book:state.book,caseId:token.caseId,requestId:token.requestId,day,type,version:isObserve?0:card.version,data:input};
  state.busy=true;document.querySelector("main").inert=true;
  try{
    const result=await api(isObserve?"/trade/cases":"/trade/cases/"+encodeURIComponent(card.id)+"/events",{},body);
    const updated=result.case || result;
    state.caseId=updated.id || token.caseId;
    drafts.delete(draft);retryTokens.delete(draft);state.action="";
    $("status-filter").value="";
    if(day!==state.day){state.busy=false;onDay(day);}
    else await fetchCases();
    showView("cases");notify((eventNames[type] || "记录")+"已保存 · "+day);window.scrollTo({top:0,behavior:"smooth"});
  } catch(err) {
    if(err.status===409)await fetchCases();
    notify(err.message);$("notice").scrollIntoView({block:"nearest"});
  } finally {state.busy=false;document.querySelector("main").inert=false;}
}
document.addEventListener("submit",ev=>{if(ev.target.matches("#research-view form,#cases-view form")){ev.preventDefault();submitEvent(ev.target);}});
document.addEventListener("input",ev=>{
  if(ev.target.form?.dataset.draft) remember(ev.target.form);
  if(ev.target.form?.id==="plan-form") riskPreview();
});
document.addEventListener("change",ev=>{if(ev.target.form?.id==="fill-form" && ev.target.name==="day")fillWindow();});
document.addEventListener("click",ev=>{
  if(state.busy)return;
  const target=ev.target.closest("[data-stock],[data-sector],[data-case],[data-open],[data-action],[data-advance]");
  if(!target)return;
  if(target.dataset.advance) {
    if(state.book==="practice" && target.dataset.advance===state.fullDays.find(d=>d>state.day)) {
      onDay(target.dataset.advance);
    }
    return;
  }
  if(target.dataset.stock){state.screen=null;fetchStock(target.dataset.stock);}
  if(target.dataset.sector) {selectSector(target.dataset.sector);if(target.closest(".heat"))$("pool-context").scrollIntoView({block:"nearest"});}
  if(target.dataset.case||target.dataset.open){
    $("case-detail").scrollTop=0;
    state.caseId=target.dataset.case||target.dataset.open;state.action="";if(target.dataset.open)$("status-filter").value="";
    showView("cases");if(target.dataset.open)$("case-detail").scrollIntoView({block:"start"});
  }
  if(target.hasAttribute("data-action")){state.action=target.dataset.action;renderCases();}
});
function selectSector(id) {
  switchResearch("pool-panel");
  state.sector=id;state.poolLimit=100;state.screen=null;$("search").value="";
  $("signal").value=id?"全部":"";
  renderMarket();fetchPool();
}
$("clear-sector").onclick=()=>selectSector("");
$("rank").onchange=renderMarket;
$("search").oninput=()=>{state.screen=null;clearTimeout(searchTimer);searchTimer=setTimeout(fetchPool,190);};
$("signal").onchange=()=>{state.screen=null;fetchPool();};
$("status-filter").onchange=()=>{state.action="";renderCases();syncURL();};
$("asof").onchange=()=>{if($("asof").value)onDay($("asof").value);else $("asof").value=state.day;};
$("next-day").onclick=()=>onDay(state.days.find(d=>d>state.day));
$("prev-day").onclick=()=>onDay(state.days.filter(d=>d<state.day).at(-1));
$("book").onchange=()=>{state.book=$("book").value;state.action="";state.caseId="";renderStock();fetchCases();syncURL();};
window.addEventListener("hashchange",()=>showView(location.hash.slice(1)));
window.addEventListener("resize",()=>{drawStockChart();drawMarketHistory();});
window.addEventListener("desk-pick",async ev=>{
  const {day,sectorId,code,screen}=ev.detail || {};
  if(day!==state.day||!code||state.busy)return;
  state.screen=screen;state.sector=sectorId || "";state.code=code;
  $("search").value=code;$("signal").value="全部";
  showView("research");renderMarket();
  await fetchPool();
  if(state.code===code){
    $("security").parentElement.scrollTop=0;
    if (window.matchMedia("(max-width: 999px)").matches) $("security").scrollIntoView({block:"start"});
  }
});
bindResearch();
async function start() {
  $("book").value=state.book;
  if (feed==="v6") switchResearch("pool-panel");
  showView(location.hash.slice(1));
  let latest="";
  try {const d=await api("/trade/defaults",{feed});state.version=d.version;state.verifiedFrom=d.verifiedFrom;state.verifiedDay=d.verifiedDay;state.fullDays=d.days || [];state.days=[...new Set([...state.fullDays,...(d.partialDays || [])])].sort();latest=state.latest=d.day;state.partial=d.latestSectorDay || "";}
  catch(err){notify(err.message);}
  const requested=params.get("day");
  onDay(requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : latest || dayInChina());
}
start();
