(() => {
  "use strict";
  const $ = id=>document.getElementById(id);
  const data = JSON.parse($("embedded").textContent);
  $("embedded").remove();
  const {day,days,stats,market,quality,rows} = data;
  const patterns = ["B1","B2","单针","首砖"];
  const fmt = (n,d=2)=>Number.isFinite(n)?n.toFixed(d):"—";
  const pct = n => !Number.isFinite(n)?"—":(n>0?"+":"")+fmt(n,n && Math.abs(n)<.005?5:2)+"%";
  const color = n=>n>0?"up":n<0?"down":"";
  const esc = v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const press = (b,on)=>b.setAttribute("aria-pressed",String(on));
  const table = $("stocks");
  let group = "today", pattern = "", order = "code", direction = 1;
  let current = null, list = [], pinned = "";
  const unique = values=>[...new Set(values)];
  for (const r of rows) {
    const today = r.reasons[day] || [];
    r.positive = Object.keys(r.returns).filter(d=>r.returns[d]>0).sort().reverse();
    const watch = unique(r.positive.flatMap(d=>r.reasons[d]));
    r.tags = {today,watch,all:unique([...today,...watch])};
  }
  function latest(r) {
    return r.positive.find(d=>!pattern || r.reasons[d].includes(pattern));
  }
  function columns() {
    const result = [["code","代码","1fr"],["name","股票 · 定式","2.15fr","本组入选的全部定式"],
      ["sector","行业","1.3fr","申万一级行业，可点击排序"],["close","收盘","1.05fr","复盘日收盘价（元）"],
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
    if (k==="code") return '<span class="number">'+esc(r.code.slice(0,6))+'</span>';
    if (k==="sector") return '<span class="sector">'+esc(r.sector)+'</span>';
    const v = value(r,k);
    if (v==null) return "<span>—</span>";
    if (k==="changePct" || k==="rise") return '<span class="'+color(v)+'">'+pct(v)+'</span>';
    return "<span>"+(k==="date"?v.slice(5):fmt(v,k==="cap"?0:2))+"</span>";
  }
  function refresh() {
    const q = $("query").value.trim().toUpperCase();
    const base = rows.filter(r=>r.tags[group].length && (!$("cap").checked || r.cap>=100) &&
      [r.name,r.code,r.sector,r.sub].some(s=>String(s).toUpperCase().includes(q)));
    $("pattern").replaceChildren(...["",...patterns].map(p=>{
      const n = p?base.filter(r=>r.tags[group].includes(p)).length:base.length;
      return new Option((p||"全部定式")+" "+n,p,false,pattern===p);
    }));
    list = base.filter(r=>!pattern || r.tags[group].includes(pattern)).sort(compare);
    for (const b of $("groups").querySelectorAll("button")) {
      const k = b.dataset.group;
      press(b,group===k);
      b.querySelector("b").textContent = stats[k==="all"?"total":k];
    }
    const fields = columns();
    table.style.setProperty("--cols",fields.map(c=>c[2]).join(" "));
    const header = fields.map(([k,label,,tip])=>'<button data-sort="'+k+'" class="'+(k===order?"chosen":"")+
      '" title="'+esc(tip||label)+'">'+label+(order===k?(direction===1?"↑":"↓"):"")+'</button>').join("");
    table.innerHTML = '<div class="row head">'+header+'</div>'+list.map((r,i)=>
      '<div class="row" data-code="'+esc(r.code)+'" id="r'+i+'" role="option" aria-selected="false" title="'+
      esc([r.code,r.name,r.sector,r.sub,r.tags[group].join("、")].join(" · "))+'">'+
      fields.map(([key])=>cell(r,key)).join("")+'</div>').join("")+
      (!list.length?'<div class="empty">没有符合条件的个股。可重置筛选或切换名单。</div>':"");
    $("scope").textContent = group==="watch" ? "前 5 个交易日有信号，至今上涨" :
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
    if (node) reveal(node);
  }).observe(table);
  function routes() {
    const params = new URLSearchParams({feed:"native",day,book:"practice",level:"L1",release:data.version});
    if (current) {
      params.set("sector",current.sid);
      params.set("code",current.code);
    }
    for (const a of document.querySelectorAll("[data-route]")) {
      const k = a.dataset.route;
      a.href = "http://127.0.0.1:8765/"+(["cases","research","review"].includes(k)?"desk":"")+"?"+params+
        (k==="quote"?"":"#"+k);
      a.rel = "noopener noreferrer";
      a.target = "_blank";
    }
  }
  function evidence(r,d) {
    const tags = r.reasons[d].join(" "), change = r.returns[d], price = r.chart.bars[days.indexOf(d)]?.[3];
    const text = d+" · "+tags+" · 复权收盘 "+fmt(price)+" 元"+(d===day?"":" · 至今 "+pct(change))+" · 点此定位";
    return '<button data-day="'+d+'" title="'+esc(text)+'" aria-pressed="'+(pinned===d)+'">'+
      '<time>'+d.slice(5)+'</time><b>'+tags+'</b>'+
      (d===day?"":'<span class="'+color(change)+'">'+pct(change)+'</span>')+'</button>';
  }
  const chart = window.createStockChart($("stock"),data,read=>{
    const {bar,changePct,first,last,detail,count} = read;
    $("day").textContent = read.day;
    $("ohlc").textContent = bar?["开","高","低","收"].map((label,i)=>label+" "+fmt(bar[i])).join("  "):"";
    $("move").className = color(changePct);
    $("move").textContent = bar?pct(changePct):"";
    $("range").textContent = count?count+" 根":"";
    $("range").title = count?first+" 至 "+last:"";
    $("reading").textContent = $("reading").title = detail;
    $("day").title = read.day+" "+detail;
  });
  function select(index) {
    const r = list[index] || null;
    if (r!==current) pinned = "";
    current = r;
    table.querySelector('[aria-selected="true"]')?.setAttribute("aria-selected","false");
    table.removeAttribute("aria-activedescendant");
    if (r) {
      const node = $("r"+index);
      node.setAttribute("aria-selected","true");
      table.setAttribute("aria-activedescendant",node.id);
      reveal(node);
    }
    $("position").textContent = (r?index+1:0)+" / "+list.length+" 只";
    $("name").textContent = r?.name||"未选个股";
    $("code").textContent = r?.code||"";
    $("close").textContent = r?fmt(r.close):"";
    $("change").textContent = r?pct(r.changePct):"";
    $("change").className = $("close").className = color(r?.changePct);
    $("industry").textContent = r?[r.sector,r.sub].join(" · "):"";
    $("detail").hidden = !r;
    $("quote").textContent = r?"总市值 "+fmt(r.cap,1)+" 亿　量 / 昨量 "+fmt(r.prevVolumeRatio)+"　J "+fmt(r.j,1):"";
    $("signals").innerHTML = r?Object.keys(r.reasons).sort().reverse().map(d=>evidence(r,d)).join(""):"";
    routes();
    chart.update(r);
  }
  function click(id,selector,fn) {
    $(id).addEventListener("click",e=>{
      const node = e.target.closest(selector);
      if (node) fn(node);
    });
  }
  const focus = ()=>table.focus({preventScroll:true});
  click("groups","button",b=>{
    if (group===b.dataset.group) return;
    group = b.dataset.group;
    if (!columns().some(c=>c[0]===order)) {order = "code";direction = 1;}
    pattern = "";
    refresh();
    focus();
  });
  click("stocks","[data-sort],[data-code]",node=>{
    if (node.dataset.sort) {
      const k = node.dataset.sort;
      direction = order===k?-direction:["code","name","sector"].includes(k)?1:-1;
      order = k;
      refresh();
    } else select(list.findIndex(r=>r.code===node.dataset.code));
    focus();
  });
  $("pattern").onchange = ()=>{pattern=$("pattern").value;refresh();focus();};
  $("query").oninput = refresh;
  $("cap").onchange = ()=>{refresh();focus();};
  $("clear").onclick = ()=>{
    $("query").value = pattern = "";
    $("cap").checked = false;
    refresh();focus();
  };
  function highlight(d) {
    pinned = d;
    for (const b of $("signals").querySelectorAll("button")) press(b,b.dataset.day===d);
  }
  click("signals","[data-day]",b=>{
    if (chart.locate(b.dataset.day)) highlight(b.dataset.day);
  });
  $("reset").onclick = ()=>{highlight("");chart.reset();};
  $("line").onclick = ()=>{
    const ma = $("line").textContent!=="MA";
    $("line").textContent = ma?"MA":"黄白 + BBI";
    chart.setLine(ma?"ma":"zx");
  };
  $("marks").onclick = ()=>{
    const enabled = $("marks").getAttribute("aria-pressed")!=="true";
    press($("marks"),enabled);
    chart.setSignals(enabled);
  };
  click("studies","button",button=>{
    const selected = [...$("studies").querySelectorAll('[aria-pressed="true"]')];
    if (selected.length===1 && selected.includes(button)) return;
    press(button,!selected.includes(button));
    chart.setStudies([...$("studies").querySelectorAll('[aria-pressed="true"]')].map(b=>b.dataset.study));
  });
  document.addEventListener("keydown",e=>{
    if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.isComposing || $("info").open ||
        e.target.matches("select")) return;
    if (e.key==="/" && e.target!==$("query")) {
      e.preventDefault();
      $("query").focus();
      $("query").select();
      return;
    }
    if (e.key==="Enter" && e.target===$("query")) {focus();return;}
    if (!["ArrowUp","ArrowDown"].includes(e.key) || !list.length) return;
    e.preventDefault();
    select(Math.max(0,Math.min(list.length-1,list.indexOf(current)+(e.key==="ArrowUp"?-1:1))));
    focus();
  });
  for (const [key,name] of [["volume","量能"],["chips","活筹"]]) {
    const trend = market.regime[key];
    const label = trend==="多"?"▲ 多头":trend==="空"?"▼ 空头":"待核";
    $(key).innerHTML = name+' <b class="'+(trend==="多"?"up":trend==="空"?"down":"")+'">'+label+'</b>';
    $(key).title = "全 A "+name+(market.since[key]?" · "+market.since[key]+" 起":"");
  }
  $("coverage").textContent = "✓ 复盘 "+day;
  $("coverage").onclick = ()=>$("info").showModal();
  $("quality").textContent = day+" 收盘，已核验。发布版 "+data.version+"。在籍 "+quality.expected+" 家，有报价 "+
    quality.quoted+" 家，停牌 "+quality.suspended+" 家，缺漏 "+quality.missing+" 家。可观察 "+stats.eligible+
    " 家，前 5 个交易日有信号 "+stats.prior+" 家，其中至今上涨 "+stats.watch+" 家。";
  refresh();
})();
