(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const data = JSON.parse($("embedded").textContent);
  $("embedded").remove();
  const {market, day, days, rows, sectors, stats, quality} = data;
  const linked = window.createLinkedCharts($("linked"), data);
  const modes = {volume:"量能", chips:"活筹"};
  const groups = {today:"今天出现信号", watch:"今天待确认", all:"合并去重"};
  const patterns = ["B1","B2","单针","首砖"];
  const sectorsById = new Map(sectors.map(s => [s.id,s]));
  const sectorTable = $("industryTable"), stockTable = $("stockTable");
  const state = {mode:"volume", group:"today", level:"L1", table:"count", sector:"", pattern:"", wide:false};
  let current, currentDay, visible = [], industries = [];
  let industrySort = ["today",-1], stockSort = ["code",1];
  const fmt = (n, digits=2) => Number.isFinite(n) ? n.toFixed(digits) : "—";
  const pct = (n,digits=2) => !Number.isFinite(n) ? "—" :
    (n>0?"+":"") + fmt(n,Math.abs(n)>0 && Math.abs(n)<.005 ? 5 : digits) + "%";
  const color = n => n>0 ? "up" : n<0 ? "down" : "";
  const esc = v => String(v ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;")
    .replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const match = (text,field) => text.toUpperCase().includes($(field).value.trim().toUpperCase());
  const sectorId = r => state.level === "L1" ? r?.sid : r?.subid;
  const sectorName = r => state.level === "L1" ? r.sector : r.sub;
  const activeSector = () => sectorsById.get(state.sector || sectorId(current));
  const pressed = (el, active) => el.setAttribute("aria-pressed",String(active));
  const option = (key, value, name, active) =>
    '<button data-'+key+'="'+value+'" aria-pressed="'+active+'">'+name+'</button>';
  const change = (bars,n) => {
    const close = bars.at(-1)?.[3], base = bars.at(-1-n)?.[3];
    return Number.isFinite(close) && base>0 ? (close/base-1)*100 : null;
  };
  const pill = n => '<span class="'+color(n)+'">'+pct(n)+'</span>';
  const distinct = values => [...new Set(values)];

  // Eligibility belongs to the (date, pattern) pair, never to all signals of a qualifying stock.
  for (const r of rows) {
    r.positive = Object.keys(r.returns).filter(d => r.returns[d]>0).sort().reverse();
    const today = r.reasons[day] || [];
    const watch = distinct(r.positive.flatMap(d => r.reasons[d]));
    r.tags = {today, watch, all:distinct([...today,...watch])};
  }
  function latest(r) {
    return r.positive.find(d => !state.pattern || r.reasons[d].includes(state.pattern));
  }
  function marketStrip() {
    const mode = state.mode, bars = market[mode];
    $("modes").innerHTML = Object.entries(modes).map(([key,name]) => {
      const trend = market.regime[key], since = market.since[key];
      const signal = trend==="多" ? "▲ 多头" : trend==="空" ? "▼ 空头" : "待核";
      return option("mode",key,name+' <b class="'+(trend==="多"?"up":trend==="空"?"down":"")+'">'+signal+
        '</b><small>'+(since?since.slice(5)+" 起":"")+'</small>',mode===key);
    }).join("");
    $("marketInfo").innerHTML = modes[mode]+' <b>'+fmt(bars.at(-1)?.[3],0)+'</b> 亿　今日 '+pill(change(bars,1))+
      '<span class="extra">　5日 '+pill(change(bars,5))+'</span>';
    $("groups").innerHTML = Object.entries(groups).map(([key,name]) =>
      option("group",key,name+'<b>'+stats[key==="all"?"total":key]+'</b>',state.group===key)).join("");
    $("overlap").textContent = "重合 "+stats.both;
  }

  function sortBy(items,sort,get) {
    const [key,direction] = sort;
    return items.sort((a,b) => {
      const av = get(a,key), bv = get(b,key);
      if (av == null || bv == null) return Number(av==null) - Number(bv==null);
      const diff = typeof av==="string" ? av.localeCompare(bv,"zh-CN") : av-bv;
      return diff*direction;
    });
  }
  const heading = (columns,sort) => '<div class="row heading">'+columns.map(([key,name,,title,left]) => {
    const active = sort[0]===key;
    return '<button class="'+(left?"left ":"")+(active?"chosen":"")+'" data-sort="'+key+
      '" title="'+esc(title||name)+'">'+name+(active?(sort[1]===1?"↑":"↓"):"")+'</button>';
  }).join("")+'</div>';
  const cols = (table,columns) => table.style.setProperty("--cols",columns.map(c => c[2]).join(" "));
  function drawIndustries() {
    document.querySelectorAll("[data-level],[data-table]").forEach(b => pressed(b,
      b.dataset.level===state.level || b.dataset.table===state.table));
    pressed($("marketScope"),!state.sector);
    const map = new Map();
    for (const s of sectors) {
      if (s.level!==state.level) continue;
      map.set(s.id,{...s,today:0,watch:0,all:0,B1:0,B2:0,单针:0,首砖:0,gain:change(s[state.mode],5)});
    }
    for (const r of rows) {
      const s = map.get(sectorId(r));
      if (!s) continue;
      s.today += Number(r.today);
      s.watch += Number(r.watch);
      s.all++;
      for (const key of r.tags[state.group]) s[key]++;
    }
    for (const s of map.values()) s.share = s.eligible>0 ? s[state.group]/s.eligible*100 : null;
    const columns = [["name","行业","1.85fr","申万行业名称",true]];
    if (state.table==="count") {
      columns.push(["today","今日",".83fr",groups.today],["watch","待确认","1.16fr",groups.watch],
        ["all","合并",".88fr",groups.all],["share","占比","1.1fr",groups[state.group]+" / 行业可观察股"],
        ["gain","活跃","1.38fr",modes[state.mode]+"活跃市值近 5 个交易日涨跌幅"]);
    } else {
      for (const key of patterns) columns.push([key,key,"1fr",groups[state.group]+" · "+key+" 家数"]);
      columns.push([state.group,"合计","1fr",groups[state.group]+" 去重家数"]);
    }
    cols(sectorTable,columns);
    industries = sortBy([...map.values()].filter(s=>match(s.name+" "+s.id,"industryQuery")),industrySort,(s,k)=>s[k]);
    $("sectorInfo").textContent = industries.length+" 行业";
    sectorTable.innerHTML = heading(columns,industrySort)+industries.map(s =>
      '<div class="row" role="option" data-sector="'+esc(s.id)+'" aria-selected="'+(s.id===state.sector)+
      '" title="'+esc(s.name+" "+s.id+" · "+groups[state.group]+" "+s[state.group]+" / 可观察 "+s.eligible+" 家")+'">'+
      columns.map(([key])=>{
        const v = s[key], cls = key==="name"?"name left":key==="gain"?color(v):key===state.group?"cyan":"";
        return '<span class="'+cls+'">'+(key==="gain"?pct(v,1):key==="share"?(v==null?"—":fmt(v,1)+"%"):esc(v))+'</span>';
      }).join("")+'</div>').join("")+(industries.length?"":'<div class="empty">没有匹配的行业</div>');
  }

  function stockColumns() {
    const columns = [["name","股票 · 定式","2.25fr","当前名单的全部入选定式",true]];
    if (state.wide) columns.push(["code","代码","1.3fr"],["sector","申万一级","1.32fr"],["sub","申万二级","1.62fr"]);
    else columns.push(["industry","行业","1.23fr"]);
    columns.push(["close","收盘","1fr","复盘日收盘价（元）"],["changePct","今日%","1.16fr","复盘日涨跌幅"]);
    if (state.wide || state.group==="today") columns.push(["cap","市值亿","1.08fr","总市值（亿元）"]);
    if (state.wide) columns.push(["j","J","0.85fr","KDJ 的 J 值"],["prevVolumeRatio","量/昨量","1.1fr","当日成交量 / 前一交易日成交量"],
      ["volumeRatio","量峰比","1fr","当日成交量 / 前 20 根有效日 K 的最大成交量"]);
    if (state.wide || state.group!=="today") columns.push(["date","信号日","1.08fr","最近一次符合条件且至今上涨的历史信号日"],
      ["rise","至今%","1.2fr","从左列信号日至复盘日的复权涨跌幅"]);
    return columns;
  }
  function value(r,key) {
    if (key==="date") return latest(r);
    if (key==="rise") return r.returns[latest(r)];
    if (key==="industry") return sectorName(r);
    return r[key];
  }
  function cell(r,key) {
    if (key==="name") return '<span class="ticker left"><strong>'+esc(r.name)+'</strong><em>'+
      r.tags[state.group].join(" ")+'</em></span>';
    const v = value(r,key);
    if (v==null) return "<span>—</span>";
    if (key==="rise" || key==="changePct") return pill(v);
    return "<span>"+(key==="date" ? v.slice(5) : typeof v==="number" ? fmt(v,key==="cap"?0:2) : esc(v))+"</span>";
  }
  function drawStocks() {
    const base = rows.filter(r => r.tags[state.group].length && (!state.sector || sectorId(r)===state.sector)
      && (!$("cap").checked || r.cap>=100) && match(r.code+" "+r.name,"stockQuery"));
    $("patterns").innerHTML = ["",...patterns].map(k => {
      const count = k ? base.filter(r => r.tags[state.group].includes(k)).length : base.length;
      return option("pattern",k,(k||"任一")+" <b>"+count+"</b>",k===state.pattern);
    }).join("");
    visible = sortBy(base.filter(r => !state.pattern || r.tags[state.group].includes(state.pattern)),stockSort,value);
    $("stockTitle").textContent = sectorsById.get(state.sector)?.name || "全市场";
    const columns = stockColumns();
    cols(stockTable,columns);
    stockTable.innerHTML = heading(columns,stockSort)+visible.map(r =>
      '<div class="row" role="option" data-code="'+esc(r.code)+'" title="'+
      esc([r.code,r.name,r.sector,r.sub,r.tags[state.group].join("、")].join(" · "))+'">'+
      columns.map(([k])=>cell(r,k)).join("")+'</div>').join("")+
      (visible.length?"":'<div class="empty">没有符合条件的股票。可重置筛选或切换名单。</div>');
    if (!visible.includes(current)) stockTable.scrollTop = 0;
    selectStock(visible.includes(current)?current:visible[0]);
  }
  function updateRoutes() {
    const q = new URLSearchParams({feed:"native",day,book:"practice",level:state.level,mode:state.mode,release:data.version});
    if (current) q.set("code",current.code);
    if (activeSector()) q.set("sector",activeSector().id);
    for (const a of document.querySelectorAll("[data-route]")) {
      const route = a.dataset.route;
      const desk = ["research","cases","review"].includes(route);
      a.href = "http://127.0.0.1:8765/"+(desk?"desk":"")+"?"+q+(route==="quote"?"":"#"+route);
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
  }
  function evidence(r,d) {
    const index = days.indexOf(d), offset = days.length-1-index, move = r.returns[d];
    const label = !offset ? "今日" : move==null ? "缺价" : move>0 ? "入选" : "未入选";
    const price = r.chart.bars[index]?.[3];
    const hint = d+" "+label+" · 信号日可比收盘 "+fmt(price,5)+" 元 · 定位三图";
    return '<button class="evidence" data-day="'+d+'" aria-pressed="'+(currentDay===d)+'" title="'+hint+'">'+
      '<span>'+d.slice(5)+(move>0?" ✓":"")+'</span><span>'+r.reasons[d].join(" · ")+'</span>'+
      '<span>'+(offset?"T+"+offset:"今日")+'</span><span>'+fmt(price)+'</span>'+pill(move)+'</button>';
  }
  function reveal(table,el) {
    if (!el) return;
    const bounds = table.getBoundingClientRect(), rect = el.getBoundingClientRect();
    const top = bounds.top+table.querySelector(".heading").offsetHeight;
    if (rect.top<top) table.scrollTop -= top-rect.top;
    else if (rect.bottom>bounds.bottom) table.scrollTop += rect.bottom-bounds.bottom;
  }
  function selectStock(row) {
    if (row!==current) currentDay = null;
    current = row;
    $("position").textContent = (visible.indexOf(row)+1)+"/"+visible.length;
    const previous = stockTable.querySelector('[aria-selected="true"]');
    if (previous) previous.setAttribute("aria-selected","false");
    const active = stockTable.querySelectorAll("[data-code]")[visible.indexOf(row)];
    if (active) active.setAttribute("aria-selected","true");
    for (const node of sectorTable.querySelectorAll("[data-sector]")) {
      node.classList.toggle("related",!state.sector && node.dataset.sector===sectorId(row));
    }
    const s = activeSector();
    $("industryFoot").textContent = "点击行业限定范围";
    if (s) {
      const n = rows.filter(r=>sectorId(r)===s.id && r.tags[state.group].length).length;
      $("industryFoot").textContent = (state.sector?"所选 ":"联动 ")+s.name+"　"+n+" / 可观察 "+s.eligible+" 家";
    }
    $("reasons").innerHTML = !row ? '<div class="empty">未选个股</div>' :
      '<div class="security"><b>'+esc(row.name)+'</b><span>'+esc([row.code,row.sector,row.sub].join(" · "))+
      '</span><a data-route="quote">看行情 ↗</a></div>'+
      '<div class="evidence head"><span>信号日 ↗</span><span>当日全部定式</span><span>间隔</span><span>复权收盘</span><span>信号至今</span></div>'+
      Object.keys(row.reasons).sort().reverse().map(d=>evidence(row,d)).join("")+
      '<div class="reason-foot"><span>今收 <b>'+fmt(row.close)+'</b></span><span>市值 <b>'+fmt(row.cap,1)+
      '</b> 亿</span><span>量/昨量 <b>'+fmt(row.prevVolumeRatio)+'</b></span><span>J <b>'+fmt(row.j,1)+'</b></span></div>';
    // Evidence height varies with the number of dates. Scroll after the table has resized.
    reveal(stockTable,active);
    updateRoutes();
    linked.update({stock:row||null,sector:s||null,mode:state.mode});
  }
  function refresh() {
    marketStrip();
    drawIndustries();
    drawStocks();
  }
  function changeWidth(wide) {
    state.wide = wide;
    $("overview").classList.toggle("wide",wide);
    $("expand").textContent = wide ? "返回看图" : "展开名单";
    pressed($("expand"),wide);
    if (!stockColumns().some(c=>c[0]===stockSort[0])) stockSort = ["code",1];
    drawStocks();
  }
  function selectIndustry(id) {
    state.sector = id;
    drawIndustries();
    drawStocks();
    reveal(sectorTable,sectorTable.querySelector('[aria-selected="true"]'));
  }
  function order(key,old) {
    return [key,old[0]===key ? -old[1] : ["name","sector","sub","industry","code"].includes(key) ? 1 : -1];
  }
  function clickOn(container,selector,handler) {
    container.addEventListener("click",event=>{
      const item = event.target.closest(selector);
      if (item) handler(item.dataset);
    });
  }
  clickOn($("modes"),"[data-mode]",d=>{state.mode = d.mode; refresh();});
  clickOn($("groups"),"[data-group]",d=>{
    state.group = d.group;
    state.pattern = "";
    industrySort = [state.group,-1];
    sectorTable.scrollTop = 0;
    if (!stockColumns().some(c=>c[0]===stockSort[0])) stockSort = ["code",1];
    refresh();
  });
  clickOn($("levels"),"[data-level]",d=>{
    if (d.level===state.level) return;
    state.level = d.level;
    $("industryQuery").value = "";
    selectIndustry(state.sector ? sectorId(current)||"" : "");
  });
  clickOn(document.querySelector(".industries"),"[data-table]",d=>{
    state.table = d.table;
    industrySort = [state.group,-1];
    selectIndustry(state.sector);
  });
  clickOn(sectorTable,"[data-sort],[data-sector]",d=>{
    if (d.sort) {
      industrySort = order(d.sort,industrySort);
      drawIndustries();
      sectorTable.scrollTop = 0;
    } else {
      selectIndustry(d.sector);
      sectorTable.focus({preventScroll:true});
    }
  });
  clickOn(stockTable,"[data-sort],[data-code]",d=>{
    if (d.sort) {
      stockSort = order(d.sort,stockSort);
      drawStocks();
    } else {
      selectStock(visible.find(r=>r.code===d.code));
      stockTable.focus({preventScroll:true});
    }
  });
  clickOn($("patterns"),"[data-pattern]",d=>{state.pattern=d.pattern;drawStocks();});
  clickOn($("reasons"),"[data-day]",d=>{
    if (state.wide) changeWidth(false);
    currentDay = d.day;
    linked.locate(currentDay);
    for (const b of $("reasons").querySelectorAll("button")) pressed(b,b.dataset.day===currentDay);
  });
  clickOn($("linked"),"[data-reset]",()=>{
    currentDay = null;
    for (const b of $("reasons").querySelectorAll("button")) pressed(b,false);
  });
  $("expand").onclick = () => changeWidth(!state.wide);
  $("marketScope").onclick = () => {$("industryQuery").value="";selectIndustry("");};
  $("cap").onchange = drawStocks;
  $("stockQuery").oninput = drawStocks;
  $("industryQuery").oninput = () => {drawIndustries();sectorTable.scrollTop=0;};
  $("reset").onclick = () => {
    $("cap").checked = false;
    $("stockQuery").value = $("industryQuery").value = state.pattern = "";
    selectIndustry("");
  };
  $("help").onclick = $("coverage").onclick = ()=>$("info").showModal();
  $("close").onclick = ()=>$("info").close();
  document.addEventListener("keydown",e=>{
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || $("info").open) return;
    const industry = e.target===sectorTable || e.target===$("industryQuery");
    if (e.key==="Escape" && state.wide && !e.target.matches("input")) {
      e.preventDefault();changeWidth(false);return;
    }
    if (e.key==="/" && !e.target.matches("input")) {
      e.preventDefault();$(industry?"industryQuery":"stockQuery").select();return;
    }
    if (!["ArrowUp","ArrowDown","Enter"].includes(e.key) || e.target.closest("#linked,button,a,input[type=checkbox]")) return;
    if (e.key==="Enter" && !e.target.matches("input")) return;
    const list = industry ? industries : visible;
    if (!list.length) return;
    e.preventDefault();
    const i = industry ? list.findIndex(s=>s.id===state.sector) : list.indexOf(current);
    const step = e.key==="Enter"?0:e.key==="ArrowUp"?-1:1;
    const item = list[Math.max(0,Math.min(i+step,list.length-1))];
    if (industry) selectIndustry(item.id);
    else selectStock(item);
    (industry?sectorTable:stockTable).focus({preventScroll:true});
  });
  $("stamp").textContent = day;
  $("scopeInfo").textContent = "可观察 "+stats.eligible+" 家　·　前 5 个交易日有信号 "+stats.prior+" 家　·　✓ 今收高于信号日 "+stats.watch+" 家";
  $("quality").textContent = day+" 收盘　发布版 "+data.version+"　日线 "+days.length+" 个交易日。在籍 "+
    quality.expected+" 家，有报价 "+quality.quoted+" 家，停牌 "+quality.suspended+" 家，缺漏 "+quality.missing+
    " 家。可观察 "+stats.eligible+" 家，历史信号比价存在缺失 "+stats.missing+" 家。";
  refresh();
})();
