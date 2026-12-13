// Keep the quote terminal's renderer and interactions on one stock canvas.
window.createStockChart = function createStockChart(canvas, data, onRead) {
  "use strict";
  const charts = window.TradeCharts;
  const {days, market} = data;
  const mode = data.mode === "chips" ? "chips" : "volume";
  const lifetime = new AbortController();
  const {signal} = lifetime;
  const studyKeys = ["volume","kdj","macd","needle","brick"];
  const end = days.length - 1;
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  let row = null, axis = null, frame = 0;
  let first = 0, last = end, cursor = end, pin = null;
  let count = 100, right = end;
  let studies = ["volume","kdj","macd"], line = "zx", signals = true;

  function available() {
    return !signal.aborted && canvas.getClientRects().length && !canvas.closest("[hidden],[inert]") &&
      !document.querySelector("dialog[open]") && !charts.gridActive();
  }

  function view() {
    return axis && available() && {days, first, last, span:last-first+1, total:days.length, compactBars:row.chart.bars};
  }

  function paint() {
    frame = 0;
    if (signal.aborted || !canvas.getClientRects().length) return;
    const stock = row?.chart;
    const bars = stock?.bars || [];
    charts.draw(canvas, {
      kind:"stock", days, bars, stock, compact:true, first, last, pin, cursor,
      regimes:market.regimes[mode], marks:market.marks[mode], market:market[mode],
      indicators:studies, mainLine:line, showSignals:signals, empty:"暂无匹配个股"
    });
    if (!axis) {
      onRead({day:"", bar:null, changePct:null, count:0, first:"", last:"", detail:""});
      return;
    }
    const bar = bars[cursor];
    const previous = bars[axis.dates[axis.pos[cursor]-1]]?.[3];
    onRead({
      day:days[cursor], bar, changePct:previous>0 ? (bar[3]/previous-1)*100 : null,
      count:axis.pos[last]-axis.pos[first]+1, first:days[first], last:days[last],
      detail:studies.length ? charts.reading(stock,cursor,studies[0],line) : ""
    });
  }
  function schedule() {
    if (!signal.aborted && !frame) frame = requestAnimationFrame(paint);
  }

  // Stock windows count real candles. Keep the preferred zoom and right-hand
  // date across short histories or suspensions without fabricating any bars.
  function position(at) {
    if (axis) {
      const size = Math.min(count,axis.count);
      const stop = clamp(axis.pos[right],size-1,axis.count-1);
      first = axis.dates[stop-size+1];
      last = axis.dates[stop];
      cursor = at ?? last;
    }
    schedule();
  }
  function move(span, stop, at) {
    first = stop-span+1;
    last = right = stop;
    count = axis.pos[last]-axis.pos[first]+1;
    cursor = at;
    schedule();
  }
  function update(next) {
    if (signal.aborted) return;
    // The loader can briefly have a name but no bars, or bars for the old
    // calendar. In both cases leave the viewport alone and clear stale data.
    if (next?.chart?.bars?.length !== days.length) next = null;
    if (next===row) return;
    axis = charts.stockWindow(next?.chart.bars,0,end);
    row = axis ? next : null;
    pin = null;
    canvas.setAttribute("aria-label",row ? row.name+" 日 K 线" : "个股日 K 线");
    position();
  }
  function locate(day) {
    const at = days.indexOf(day);
    if (!axis || at<0 || axis.dates[axis.pos[at]]!==at) return false;
    pin = at;
    const stop = axis.pos[at]+Math.floor((count-1)/2);
    right = axis.dates[Math.min(stop,axis.count-1)];
    position(at);
    return true;
  }
  function reset() {
    pin = null;
    count = 100;
    right = end;
    position();
  }

  charts.drag(canvas,view,move,signal);
  charts.wheel(canvas,view,move,signal);
  function point(event) {
    if (!axis || !available()) return;
    cursor = charts.indexAt(canvas,event,first,last,row.chart.bars);
    schedule();
  }
  canvas.addEventListener("pointerdown",()=>canvas.focus({preventScroll:true}),{signal});
  canvas.addEventListener("pointermove",point,{signal});
  canvas.addEventListener("click",point,{signal});
  document.addEventListener("keydown",event=>{
    if (event.key!=="ArrowLeft" && event.key!=="ArrowRight") return;
    if (!axis || event.defaultPrevented || event.isComposing || event.altKey ||
        event.metaKey || event.ctrlKey || event.target.closest?.("input,select,textarea,dialog,[contenteditable=true]")) return;
    const current = view();
    if (!current) return;
    event.preventDefault();
    charts.step(current,move,cursor,event.key==="ArrowLeft"?-1:1);
  },{signal});
  const observer = new ResizeObserver(schedule);
  observer.observe(canvas);
  schedule();
  return {
    update, locate, reset,
    setStudies(keys) {
      const selected = new Set(keys);
      studies = studyKeys.filter(k=>selected.has(k));
      schedule();
    },
    setLine(next) { line = next==="ma" ? "ma" : "zx"; schedule(); },
    setSignals(enabled) { signals = !!enabled; schedule(); },
    destroy() {
      lifetime.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      canvas.classList.remove("tc-dragging");
      axis = row = null;
    }
  };
};
