// One mounted list per dated publication. Chart requests reuse the terminal cache.
window.createOverviewStocks = function createOverviewStocks(api) {
  "use strict";
  const $ = id=>document.getElementById(id);
  const host = $("ovPicks"), panels = $("pickPanels"), status = $("pickStatus");
  let source, sourceDays, generation = 0, selection = 0, chart = null, activeChart = null;
  let day, days, stats, rows = [], current = null, list = [], pinned = "";
  let group = "today", pattern = "", order = "code", direction = 1, line = "zx";
  const isVisible = ()=>!host.closest("[hidden],[inert]") && !panels.hidden;
  const showStatus = (message,retry=false)=>{
    status.hidden = !message;
    $("pickNotice").textContent = message || "";
    $("pickRetry").hidden = !retry;
  };
  function clear() {
    generation++;
    selection++;
    source = sourceDays = current = activeChart = null;
    chart?.destroy();
    chart = null;
    pinned = "";
    list = rows = [];
    panels.hidden = true;
    table.replaceChildren();
    $("pickChart").removeAttribute("data-code-loaded");
    showChartMessage("");
    readChart({day:"",bar:null,detail:"",count:0});
    $("pickSignals").replaceChildren();
    $("pickName").textContent = $("pickCode").textContent = "";
    showStatus("");
  }
  async function show(context) {
    const {snap,mode} = context;
    if (source===snap && sourceDays===snap.days && mode===chartMode) return;
    clear();
    source = snap;
    days = sourceDays = snap.days;
    day = snap.day;
    chartMode = mode;
    const token = generation;
    showStatus("读取 "+day+" 个股信号…");
    try {
      const data = await api.candidates(snap);
      if (generation!==token) return;
      if (data.day!==day || data.level!==snap.level || data.version!==snap.version ||
          !Array.isArray(data.rows) || data.stats?.total!==data.rows.length) {
        throw Error("个股名单与复盘日、行业层级或行情版本不符");
      }
      rows = data.rows;
      stats = data.stats;
      prepare();
      const unverified = !data.historyComplete;
      showStatus(data.notice || (unverified?"部分历史未核验，待确认和合并仅计已核验信号":""));
      for (const b of $("pickGroups").querySelectorAll("button")) {
        const limited = unverified && b.dataset.group!=="today";
        b.classList.toggle("pk-limited",limited);
        b.title = limited?status.textContent:b.dataset.group==="watch"?
          "此前 1～5 个交易日出现信号，至复盘日收盘仍上涨":"同股去重，保留所有信号日";
      }
      chart = window.createStockChart($("pickChart"),{days,market:snap.market,mode},readChart);
      applyStudies();
      chart.setLine(line);
      chart.setSignals($("pickMarks").getAttribute("aria-pressed")==="true");
      panels.hidden = false;
      refresh();
    } catch (err) {
      if (generation!==token) return;
      panels.hidden = true;
      showStatus("暂时无法载入个股总览 · "+err.message,true);
    }
  }
  let chartMode;
  $("pickRetry").onclick = ()=>{clear();show(api.context());};
  function showChartMessage(message,retry=false) {
    const box = $("pickMessage");
    box.hidden = !message;
    box.textContent = message;
    if (retry) {
      const retryButton = document.createElement("button");
      retryButton.textContent = "重试";
      retryButton.onclick = ()=>load(current);
      box.append(" ",retryButton);
    }
  }
  async function load(row) {
    const ticket = ++selection;
    activeChart = null;
    chart.update(null);
    $("pickChart").removeAttribute("data-code-loaded");
    $("pickSignals").replaceChildren();
    readChart({day:"",bar:null,detail:"",count:0});
    showChartMessage(row?"正在读取 "+row.name+" 日 K…":"");
    if (!row) return;
    try {
      const result = await api.loadCharts([row.code]);
      if (ticket!==selection || current!==row) return;
      const series = result[row.code];
      if (series?.bars?.length!==days.length || !series.bars.at(-1))
        throw Error("缺少与复盘日对应的日 K");
      activeChart = series;
      chart.update({code:row.code,name:row.name,chart:series});
      $("pickChart").dataset.codeLoaded = row.code;
      $("pickSignals").innerHTML = Object.keys(row.reasons).sort().reverse().map(d=>evidence(row,d)).join("");
      showChartMessage("");
    } catch (err) {
      if (ticket===selection) showChartMessage("日 K 暂不可用 · "+err.message,true);
    }
  }
  $("pickQuote").onclick = ()=>{
    if (current && !api.context().busy) api.openChart({sectorId:current.sid,code:current.code,filters:[],order:"ret",asc:false});
  };
  const esc = api.escape;
  const prepare = ()=>{
    for (const r of rows) {
      const today = r.reasons[day] || [];
      r.positive = Object.keys(r.returns).filter(d=>r.returns[d]>0).sort().reverse();
      const watch = unique(r.positive.flatMap(d=>r.reasons[d]));
      r.tags = {today,watch,all:unique([...today,...watch])};
    }
  };
  const patterns = ["B1","B2","单针","首砖"];
  const fmt = (n,d=2)=>Number.isFinite(n)?n.toFixed(d):"—";
  const pct = n => !Number.isFinite(n)?"—":(n>0?"+":"")+fmt(n,n && Math.abs(n)<.005?5:2)+"%";
  const color = n=>n>0?"up":n<0?"down":"";
  const press = (b,on)=>b.setAttribute("aria-pressed",String(on));
  const table = $("pickList");
  const unique = values=>[...new Set(values)];
  function latest(r) {
    return r.positive.find(d=>!pattern || r.reasons[d].includes(pattern));
  }
  function columns() {
    const result = [["code","代码","1fr"],["name","股票 · 定式","2.15fr","本组入选的全部定式"],
      ["sector","行业","1.3fr","当前申万行业，可点击排序"],["close","收盘","1.05fr","复盘日收盘价（元）"],
      ["changePct","今日%","1.16fr","复盘日涨跌幅"]];
    if (group==="today") result.push(["cap","总市值亿","1.2fr","复盘日总市值（亿元）"]);
    else result.push(["date","信号日","1fr","最近一次符合筛选且至今上涨的历史信号日"],
      ["rise","至今%","1.2fr","从左列信号日到复盘日的复权涨跌幅"]);
    return result;
  }
  const value = (r,k)=>k==="date"?latest(r):k==="rise"?r.returns[latest(r)]:r[k];
  function compare(a,b) {
    const x = value(a,order), y = value(b,order);
    if (x==null || y==null) return Number(x==null)-Number(y==null);
    return (typeof x==="string"?x.localeCompare(y,"zh-CN"):x-y)*direction;
  }
  function cell(r,k) {
    if (k==="name") return "<span><strong>"+esc(r.name)+"</strong><em>"+r.tags[group].join(" ")+"</em></span>";
    if (k==="code") return '<span class="pk-number">'+esc(r.code.slice(0,6))+'</span>';
    if (k==="sector") return '<span class="pk-sector">'+esc(r.sector)+'</span>';
    const v = value(r,k);
    if (v==null) return "<span>—</span>";
    if (k==="changePct" || k==="rise") return '<span class="'+color(v)+'">'+pct(v)+'</span>';
    return "<span>"+(k==="date"?v.slice(5):fmt(v,k==="cap"?0:2))+"</span>";
  }
  function refresh() {
    const q = $("pickQuery").value.trim().toUpperCase();
    const base = rows.filter(r=>r.tags[group].length && (!$("pickCap").checked || r.cap>=100) &&
      [r.name,r.code,r.sector].some(s=>String(s).toUpperCase().includes(q)));
    $("pickPattern").replaceChildren(...["",...patterns].map(p=>{
      const n = p?base.filter(r=>r.tags[group].includes(p)).length:base.length;
      return new Option((p||"全部定式")+" "+n,p,false,pattern===p);
    }));
    list = base.filter(r=>!pattern || r.tags[group].includes(pattern)).sort(compare);
    for (const b of $("pickGroups").querySelectorAll("button")) {
      const k = b.dataset.group;
      press(b,group===k);
      b.querySelector("b").textContent = stats[k==="all"?"total":k];
    }
    const fields = columns();
    table.style.setProperty("--cols",fields.map(c=>c[2]).join(" "));
    const header = fields.map(([k,label,,tip])=>'<button data-sort="'+k+'" class="'+(k===order?"pk-chosen":"")+
      '" title="'+esc(tip||label)+'">'+label+(order===k?(direction===1?"↑":"↓"):"")+'</button>').join("");
    table.innerHTML = '<div class="pk-row pk-head">'+header+'</div>'+list.map((r,i)=>
      '<div class="pk-row" data-code="'+esc(r.code)+'" id="pickRow'+i+'" role="option" aria-selected="false" title="'+
      esc([r.code,r.name,r.sector,r.tags[group].join("、")].join(" · "))+'">'+
      fields.map(([key])=>cell(r,key)).join("")+'</div>').join("")+
      (!list.length?'<div class="pk-empty">没有符合条件的个股。可重置筛选或切换名单。</div>':"");
    $("pickScope").textContent = group==="watch" ? "前 5 个交易日有信号，至今上涨" :
      group==="all" ? "两组重合 "+stats.both+" 只，每股只列一次" : "复盘日命中任一定式";
    if (!list.includes(current)) table.scrollTop = 0;
    select(list.includes(current)?list.indexOf(current):0);
  }
  function reveal(option) {
    const box = table.getBoundingClientRect(), rect = option.getBoundingClientRect();
    const top = box.top+table.firstElementChild.offsetHeight;
    if (rect.top<top) table.scrollTop -= top-rect.top;
    else if (rect.bottom>box.bottom) table.scrollTop += rect.bottom-box.bottom;
  }
  new ResizeObserver(()=>{
    const node = table.querySelector('[aria-selected="true"]');
    if (node && isVisible()) reveal(node);
  }).observe(table);
  function evidence(r,d) {
    const tags = r.reasons[d].join(" "), change = r.returns[d], price = activeChart.bars[days.indexOf(d)]?.[3];
    const text = d+" · "+tags+" · 复权收盘 "+fmt(price)+" 元"+(d===day?"":" · 至今 "+pct(change))+" · 点此定位";
    return '<button data-day="'+d+'" title="'+esc(text)+'" aria-pressed="'+(pinned===d)+'">'+
      '<time>'+d.slice(5)+'</time><b>'+tags+'</b>'+
      (d===day?"":'<span class="'+color(change)+'">'+pct(change)+'</span>')+'</button>';
  }
  function readChart(read) {
    const {bar,changePct,first,last,detail,count} = read;
    $("pickDay").textContent = read.day;
    $("pickOhlc").textContent = bar?["开","高","低","收"].map((label,i)=>label+" "+fmt(bar[i])).join("  "):"";
    $("pickMove").className = color(changePct);
    $("pickMove").textContent = bar?pct(changePct):"";
    $("pickRange").textContent = count?count+" 根":"";
    $("pickRange").title = count?first+" 至 "+last:"";
    $("pickReading").textContent = $("pickReading").title = detail;
    $("pickDay").title = read.day+" "+detail;
  }
  function select(index) {
    const r = list[index] || null;
    const changed = r!==current;
    if (changed) pinned = "";
    current = r;
    table.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected","false");
    table.removeAttribute("aria-activedescendant");
    if (r) {
      const node = $("pickRow"+index);
      node.setAttribute("aria-selected","true");
      table.setAttribute("aria-activedescendant",node.id);
      reveal(node);
    }
    $("pickPosition").textContent = (r?index+1:0)+" / "+list.length+" 只";
    $("pickName").textContent = r?.name||"未选个股";
    $("pickCode").textContent = r?.code||"";
    $("pickClose").textContent = r?fmt(r.close):"";
    $("pickChange").textContent = r?pct(r.changePct):"";
    $("pickChange").className = $("pickClose").className = color(r?.changePct);
    $("pickIndustry").textContent = r?r.sector:"";
    $("pickQuote").hidden = !r;
    $("pickFacts").textContent = r?"总市值 "+fmt(r.cap,1)+" 亿　量 / 昨量 "+fmt(r.prevVolumeRatio)+"　J "+fmt(r.j,1):"";
    if (changed || !r) load(r);
  }
  function click(id,selector,fn) {
    $(id).addEventListener("click",e=>{
      const node = e.target.closest(selector);
      if (node) fn(node);
    });
  }
  const focus = ()=>table.focus({preventScroll:true});
  click("pickGroups","button",b=>{
    if (group===b.dataset.group) return;
    group = b.dataset.group;
    if (!columns().some(c=>c[0]===order)) {order = "code";direction = 1;}
    pattern = "";
    refresh();
    focus();
  });
  click("pickList","[data-sort],[data-code]",node=>{
    if (node.dataset.sort) {
      const k = node.dataset.sort;
      direction = order===k?-direction:["code","name","sector"].includes(k)?1:-1;
      order = k;
      refresh();
    } else select(list.findIndex(r=>r.code===node.dataset.code));
    focus();
  });
  $("pickPattern").onchange = ()=>{pattern=$("pickPattern").value;refresh();focus();};
  $("pickQuery").oninput = refresh;
  $("pickCap").onchange = ()=>{refresh();focus();};
  $("pickClear").onclick = ()=>{
    $("pickQuery").value = pattern = "";
    $("pickCap").checked = false;
    refresh();focus();
  };
  function highlight(d) {
    pinned = d;
    for (const b of $("pickSignals").querySelectorAll("button")) press(b,b.dataset.day===d);
  }
  click("pickSignals","[data-day]",b=>{
    locate(b.dataset.day);
  });
  $("pickReset").onclick = ()=>{highlight("");chart.reset();};
  $("pickLine").onclick = ()=>{
    const ma = $("pickLine").textContent!=="MA";
    $("pickLine").textContent = ma?"MA":"黄白 + BBI";
    line = ma?"ma":"zx";
    chart.setLine(line);
  };
  $("pickMarks").onclick = ()=>{
    const enabled = $("pickMarks").getAttribute("aria-pressed")!=="true";
    press($("pickMarks"),enabled);
    chart.setSignals(enabled);
  };
  click("pickStudies","button",button=>{
    const selected = [...$("pickStudies").querySelectorAll('[aria-pressed="true"]')];
    if (selected.length===1 && selected.includes(button)) return;
    press(button,!selected.includes(button));
    applyStudies();
  });
  function applyStudies() {
    chart.setStudies([...$("pickStudies").querySelectorAll('[aria-pressed="true"]')].map(b=>b.dataset.study));
  }
  document.addEventListener("keydown",e=>{
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || !isVisible() || document.querySelector("dialog[open]") ||
        (e.target!==$("pickQuery") && e.target.matches("input,textarea,[contenteditable=true]")) ||
        e.target.matches("select")) return;
    if (e.key==="/" && e.target!==$("pickQuery")) {
      e.preventDefault();
      $("pickQuery").focus();
      $("pickQuery").select();
      return;
    }
    if (e.key==="Enter" && e.target===$("pickQuery")) {focus();return;}
    if (!["ArrowUp","ArrowDown"].includes(e.key) || !list.length) return;
    e.preventDefault();
    select(Math.max(0,Math.min(list.length-1,list.indexOf(current)+(e.key==="ArrowUp"?-1:1))));
    focus();
  });
  function locate(d) {
    if (!activeChart || !chart?.locate(d)) return false;
    highlight(d);
    return true;
  }
  return {show,clear,locate,selected:()=>!panels.hidden && source===api.context().snap ? current : null};
};
