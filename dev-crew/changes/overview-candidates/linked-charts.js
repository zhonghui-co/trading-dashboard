// Bind the terminal's renderer to a read-only, fixed-calendar review sample.
window.createLinkedCharts = function createLinkedCharts(host, sample) {
  "use strict";
  const {days, market} = sample;
  const charts = window.TradeCharts;
  const kinds = ["market", "sector", "stock"];
  const labels = {market:"全 A", sector:"行业", stock:"个股"};
  const studies = {volume:"成交量", kdj:"KDJ", macd:"MACD", needle:"单针", brick:"红砖"};
  const end = days.length - 1;
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
  const fmt = x => Number.isFinite(x) ? x.toFixed(2) : "—";
  const buttons = (items, attr) => Object.entries(items).map(([key, name]) =>
    '<button type="button" data-'+attr+'="'+key+'">'+name+'</button>').join("");
  const controls = '<div class="lc-tools" aria-label="显示或隐藏联动图表">'+
    buttons(labels,"layer")+'<button type="button" data-layout>三图</button>'+
    '<time title="十字线日期，移动不改变复盘日"></time><span class="lc-size"></span>'+
    '<button type="button" data-reset title="回到最近 100 个交易日">复位</button></div>';
  const stockTools = '<div class="lc-studies"><button type="button" data-lines title="切换黄白线及 BBI 与 MA">黄白</button>'+
    buttons(studies,"study")+'<button type="button" data-signals>定式</button>'+
    '<span class="lc-multi">多选</span></div>';
  host.innerHTML = controls + kinds.map(kind =>
    '<section class="lc-plot" data-plot="'+kind+'">'+
    '<div class="lc-data"><strong></strong><span class="lc-status"></span><span class="lc-ohl"></span>'+
    '<span class="lc-close"></span><b></b></div>'+
    (kind === "stock" ? stockTools : "")+
    '<div class="lc-canvas"><canvas tabindex="0" aria-label="'+labels[kind]+'日 K 线"></canvas></div></section>'
  ).join("");
  const get = selector => host.querySelector(selector);
  const plots = kinds.map(kind => {
    const root = get('[data-plot="'+kind+'"]');
    const pick = selector => root.querySelector(selector);
    return {kind, root, canvas:pick("canvas"), name:pick("strong"), state:pick(".lc-status"),
      read:pick(".lc-data"), ohl:pick(".lc-ohl"), close:pick(".lc-close"), change:pick("b")};
  });
  let stock = null, sector = null, mode = "volume";
  let first, last, cursor, pin, frame;
  let layers = [...kinds], line = "zx", indicator = "volume", multi = [], signals = true;
  const solo = () => layers.length === 1 && layers[0] === "stock";
  const compact = () => solo() ? stock?.chart?.bars : null;
  const selected = () => solo() && multi.length ? multi : [indicator];
  const view = () => ({days, first, last, span:last-first+1, total:days.length, compactBars:compact()});

  function layout() {
    for (const {root,kind} of plots) root.hidden = !layers.includes(kind);
    for (const b of host.querySelectorAll("[data-layer]")) {
      const on = layers.includes(b.dataset.layer);
      b.disabled = on && layers.length === 1;
      b.setAttribute("aria-pressed", on);
      b.title = b.disabled ? "至少保留一张图" : (on ? "隐藏" : "显示") + b.textContent;
    }
    get("[data-layout]").disabled = layers.length === 3;
    get("[data-lines]").textContent = line === "ma" ? "MA" : "黄白";
    get("[data-signals]").setAttribute("aria-pressed", signals);
    get(".lc-multi").hidden = !solo();
    for (const b of host.querySelectorAll("[data-study]")) {
      b.setAttribute("aria-pressed", selected().includes(b.dataset.study));
    }
    schedule();
  }

  function readings(p, bars, name) {
    const bar = bars?.[cursor], isStock = p.kind === "stock";
    const label = name || labels[p.kind];
    p.name.textContent = label;
    p.name.title = label + (isStock && stock ? " " + stock.code : "");
    p.canvas.setAttribute("aria-label", label + " 日 K 线");
    p.ohl.textContent = p.close.textContent = p.change.textContent = p.state.textContent = "";
    p.change.className = "";
    p.state.removeAttribute("title");
    p.state.className = "lc-status";
    p.read.removeAttribute("title");
    if (!bar) {
      const message = bars && isStock && charts.gapText(bars,days,cursor,market.volume);
      p.close.textContent = !bars ? "—" : message || "当日无日线";
      p.read.title = days[cursor] + " " + p.close.textContent;
      return;
    }
    const [o,h,l,c] = bar, previous = bars[cursor-1]?.[3];
    const pct = previous > 0 ? (c/previous-1)*100 : null;
    p.ohl.textContent = "开 "+fmt(o)+"  高 "+fmt(h)+"  低 "+fmt(l);
    p.close.textContent = "收 "+fmt(c)+(isStock?" 元":" 亿");
    p.change.textContent = pct == null ? "—" : (pct > 0 ? "+" : "")+fmt(pct)+"%";
    p.change.className = pct > 0 ? "lc-up" : pct < 0 ? "lc-down" : "";
    if (p.kind === "market") {
      const regime = market.regimes[mode][cursor];
      p.state.textContent = regime || "未定";
      if (regime === "多" || regime === "空") p.state.classList.add(regime === "多" ? "lc-up" : "lc-down");
    } else if (p.kind === "sector") {
      const shape = charts.structure(bars,cursor);
      p.state.textContent = shape.label;
      p.state.title = shape.detail;
      if (shape.dir) p.state.classList.add(shape.dir > 0 ? "lc-up" : "lc-down");
    } else {
      p.state.textContent = stock.reasons?.[days[cursor]]?.join(" · ") || "";
    }
    const extra = isStock ? charts.reading(stock.chart,cursor,selected()[0],line) :
      "白 "+fmt((p.kind === "sector" ? sector : market)[mode+"White"]?.[cursor])+" 亿";
    p.read.title = [label,days[cursor],p.ohl.textContent,p.close.textContent,p.change.textContent,extra].join("  ");
  }

  function paint() {
    frame = 0;
    const axis = charts.stockWindow(compact(),first,last);
    if (axis && !compact()[cursor]) cursor = axis.dates[clamp(axis.pos[cursor],axis.start,axis.end)];
    const clock = get("time");
    clock.dateTime = clock.textContent = days[cursor];
    const size = get(".lc-size");
    size.textContent = (axis?.count ?? last-first+1)+" 根";
    size.title = days[first]+" 至 "+days[last];
    const common = {days, first, last, cursor, pin, asOf:cursor, regimes:market.regimes[mode],
      marks:market.marks[mode], from:end-5, to:end};
    for (const p of plots) {
      if (p.root.hidden) continue;
      const kind = p.kind;
      const data = kind === "stock" ? stock?.chart : kind === "market" ? market : sector;
      const bars = kind === "stock" ? data?.bars : data?.[mode];
      const label = kind === "stock" ? stock?.name : kind === "sector" ? sector?.name :
        "全 A · "+(mode === "chips" ? "活筹" : "量能");
      readings(p,bars,label);
      charts.draw(p.canvas, {...common,kind,bars:bars||[],white:data?.[mode+"White"],market:market.volume,
        stock:kind === "stock" ? stock?.chart : undefined, compact:solo(), indicator, indicators:solo()?selected():undefined,
        mainLine:line, showSignals:signals, empty:!data ? "未选"+labels[kind] : "该区间无日 K"});
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function move(size, stop, at) {
    size = clamp(size,1,days.length);
    last = clamp(stop,size-1,end);
    first = last-size+1;
    cursor = clamp(at,first,last);
    schedule();
  }
  function reset() { pin = null; move(100,end,end); }
  function locate(day, mark = true) {
    const at = days.indexOf(day);
    if (at < 0) return false;
    if (mark) pin = at;
    const axis = charts.stockWindow(compact(),first,last);
    const n = axis?.count ?? last-first+1;
    let stop = at+Math.floor((n-1)/2);
    if (axis && axis.pos[at] >= 0) {
      const i = clamp(axis.pos[at]+Math.floor((n-1)/2),n-1,axis.dates.length-1);
      stop = axis.dates[i];
      move(stop-axis.dates[i-n+1]+1,stop,axis.dates[axis.pos[at]]);
    } else move(n,stop,at);
    return true;
  }
  function update(next) {
    if (stock?.code !== next.stock?.code) pin = null;
    stock = next.stock || null;
    sector = next.sector || null;
    mode = next.mode === "chips" ? "chips" : "volume";
    schedule();
  }

  host.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    const d = button.dataset;
    if (d.layer) {
      const next = kinds.filter(k => k === d.layer ? !layers.includes(k) : layers.includes(k));
      if (next.length) layers = next;
    } else if ("layout" in d) layers = [...kinds];
    else if ("reset" in d) reset();
    else if ("lines" in d) line = line === "ma" ? "zx" : "ma";
    else if ("signals" in d) signals = !signals;
    else if (d.study) {
      if (!solo()) indicator = d.study;
      else {
        const active = selected();
        if (!active.includes(d.study)) multi = [...active,d.study];
        else if (active.length > 1) multi = active.filter(k=>k!==d.study);
      }
    }
    layout();
  });
  const observer = new ResizeObserver(schedule);
  for (const {kind,canvas} of plots) {
    observer.observe(canvas.parentElement);
    charts.drag(canvas,view,move);
    charts.wheel(canvas,view,move);
    const point = event => {
      cursor = charts.indexAt(canvas,event,first,last,compact());
      schedule();
    };
    canvas.addEventListener("pointerdown",()=>canvas.focus({preventScroll:true}));
    canvas.addEventListener("pointermove",point);
    canvas.addEventListener("click",point);
    canvas.addEventListener("dblclick",()=>{
      layers = layers.length === 1 ? [...kinds] : [kind];
      layout();
    });
    canvas.addEventListener("keydown",event=>{
      if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
      const key = event.key;
      if (key === "ArrowUp" || key === "ArrowDown") charts.zoom(view(),move,cursor,key === "ArrowUp"?-1:1);
      else if (key === "ArrowLeft" || key === "ArrowRight") charts.step(view(),move,cursor,key === "ArrowLeft"?-1:1);
      else if (key === "Home" || key === "End") locate(key === "Home" ? days[0] : days[end], false);
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
  }
  reset();
  layout();
  return {update,locate,reset};
};
