/* All chart coordinates are indices in the market calendar, including suspensions.
   A viewport is independent of both the comparison interval and the replay cutoff. */
(function (root) {
  "use strict";

  // Calculation tests also load the drawing helpers without a browser.
  const theme = typeof getComputedStyle === "function" ? getComputedStyle(document.documentElement) : null;
  const colorOf = (name, fallback) => theme?.getPropertyValue("--"+name).trim() || fallback;
  const up = colorOf("candle-up","#ef4444"), down = colorOf("candle-down","#22c55e");
  const ink = colorOf("muted","#94a3b8"), rule = colorOf("grid","#1e293b");
  const cyan = colorOf("cyan","#38bdf8"), gold = colorOf("yellow","#facc15");
  const white = colorOf("white","#f8fafc"), violet = "#c4b5fd";
  const num = Number.isFinite;
  const clamp = (x, a, b) => Math.max(a, Math.min(x, b));
  const fmt = (v, n = 2) => num(v) ? v.toFixed(n) : "—";
  const shortDay = day => day?.slice(5) || "";
  const OHLC = b => b && num(b[0]) && num(b[1]) && num(b[2]) && num(b[3]);
  const patterns = [
    {bit:2, name:"B1", color:cyan, rule:"连续 10 根白线高于黄线，J＜13"},
    {bit:64, name:"B2", color:violet, rule:"宽口径 B1（J＜15）后 1～10 根内，J 回升且＜55，涨 3%～5%，量增"},
    {bit:16, name:"单针", color:gold, rule:"短端≤20 且长端≥70"},
    {bit:8, name:"首砖", color:up, rule:"前一根砖值下降，当根为正且回升超过前次降幅的 70%，两日收在黄线上，白＞黄，收＜白×1.02，原价＜50 元"},
  ];
  const patternRule = name => patterns.find(p => p.name === name)?.rule;
  function patternState(data, i, pattern) {
    const bits = data.flags?.[i];
    if (!num(bits)) return null;
    if (bits & pattern.bit) return true;
    // On the review date the table and chart use the same eligibility checks.
    if (i === data.flags.length-1 && data.signalReady)
      return data.signalReady.includes(pattern.name) ? false : null;
    const bar = data.bars?.[i];
    if (pattern.bit === 16) return needle(data, i) == null ? null : false;
    if (!num(bar?.[5]) || !num(bar?.[6])) return null;
    if (pattern.bit === 8) return num(data.brick?.[i]) && num(data.prevBrick?.[i]) ? false : null;
    return num(data.j?.[i]) ? false : null;
  }
  const averages = [[10, white], [20, gold], [40, violet], [60, cyan]];
  const signed = v => (v > 0 ? "+" : "") + fmt(v);

  // The archived formula has separate display (20/60) and screen (20/70)
  // conditions. A rising brick is independent of the first-brick flag.
  function needle(data, i) {
    const short = data.short?.[i], long = data.long?.[i];
    if (!num(short) || !num(long)) return null;
    return short > 20 || long < 60 ? 0 : long >= 70 ? 2 : 1;
  }

  // A rounded 69.99 must not appear to have reached the 70 screen threshold.
  function needleValue(value, short) {
    if (short && value > 20 && value < 20.05) return "＞20";
    if (!short) for (const level of [60, 70]) {
      if (value < level && value >= level - .05) return "＜" + level;
    }
    return fmt(value, 1);
  }

  function brickText(data, i) {
    const value = data.brick?.[i], previous = data.prevBrick?.[i];
    if (!num(value) || !num(previous)) return "—";
    if (value === previous) return "平";
    if (value < previous) return "绿砖";
    return "红" + (data.redRun?.[i] || "") + (data.flags?.[i] & 8 ? "·首砖" : "");
  }

  const studyNames = {volume:"成交量", kdj:"KDJ", macd:"MACD", needle:"单针", brick:"红砖"};
  function selectedStudies(options, indicator) {
    if (options.mini || !Array.isArray(options.indicators)) return indicator === "none" ? [] : [indicator];
    return [...new Set(options.indicators)].filter(key => Object.hasOwn(studyNames, key));
  }
  function studyReading(data, i, indicator) {
    const b = data.bars?.[i];
    if (!b) return "—";
    let value;
    if (indicator === "volume") value = "量 " + fmt(b[4], 0) + " 手";
    else if (indicator === "needle") {
      const state = needle(data, i);
      value = "短 " + needleValue(data.short?.[i], true) + " 长 " + needleValue(data.long?.[i], false) +
        (state === 2 ? " 双达标" : state === 1 ? " 仅副图" : "");
    } else if (indicator === "brick") {
      value = "砖值 " + fmt(data.brick?.[i]) + " " + brickText(data, i);
    } else {
      const kdj = indicator === "kdj";
      value = (kdj ? ["k", "d", "j"] : ["dif", "dea", "hist"])
        .map(key => key.toUpperCase() + " " + fmt(data[key]?.[i], kdj ? 1 : 2)).join(" ");
    }
    return value;
  }
  function reading(data, i, indicator, mainLine) {
    const b = data.bars?.[i], value = studyReading(data, i, indicator);
    if (!b || mainLine === "ma") return value;
    const level = data.bbi?.[i], distance = level > 0 ? (b[3]/level - 1)*100 : null;
    const bbi = "BBI " + fmt(level) + (num(distance) ? " " + signed(distance) + "%" : "");
    return bbi + "　" + value + "　白 " + fmt(b[5]) + " 黄 " + fmt(b[6]);
  }

  // Equivalent to workbench/assets/domain.js trend(), with closes in OHLC slot 3.
  // A later, more extreme point can only replace a swing on its own confirmation day.
  const shapes = new WeakMap();
  function structure(bars = [], last = bars.length - 1) {
    const end = Math.min(last, bars.length - 1);
    const cached = shapes.get(bars);
    if (cached?.end === end) return cached;
    const points = [];
    let dir = 0, turn = null;
    for (let t = 6; t <= end; t++) {
      const index = t - 3, value = bars[index]?.[3];
      if (!num(value)) continue;
      let high = true, low = true;
      for (let i = t - 6; i <= t; i++) {
        if (i === index) continue;
        const other = bars[i]?.[3];
        high = high && num(other) && value > other;
        low = low && num(other) && value < other;
        if (!high && !low) break;
      }
      if (!high && !low) continue;
      const type = high ? "H" : "L", prior = points.at(-1);
      if (prior?.type === type) {
        if (high ? value <= prior.value : value >= prior.value) continue;
        points.pop();
      }
      points.push({ index, confirmed: t, value, type });
      if (points.length < 4) continue;
      const a = Math.sign(points.at(-2).value - points.at(-4).value);
      const b = Math.sign(points.at(-1).value - points.at(-3).value);
      const next = a === b ? a : 0;
      if (next !== dir) turn = t;
      dir = next;
    }
    const ready = points.length >= 4;
    const label = !ready ? "待定" : dir > 0 ? "N涨" : dir < 0 ? "N跌" : "横盘";
    const detail = ready
      ? points.slice(-4).map(p => (p.type === "H" ? "高 " : "低 ") + fmt(p.value)).join(" → ")
      : "已确认 " + points.length + " 个交替拐点，尚缺 " + (4 - points.length) + " 个";
    const result = { dir, label, points, turn, end, ready, detail };
    shapes.set(bars, result);
    return result;
  }

  const gutter = (w, mini) => mini && w < 400 ? 43 : 57;
  const plotWidth = (canvas, box) => Math.max(1, box.width - 5 - gutter(box.width, canvas.classList.contains("tc-mini")));
  // Quotes are immutable within a replay. Keep market indices for all reads,
  // and use a second scale only for the horizontal spacing of a solo stock.
  const stockScales = new WeakMap();
  function stockScale(bars) {
    if (!bars) return null;
    let axis = stockScales.get(bars);
    if (!axis || axis.pos.length !== bars.length) {
      const pos = [], dates = [];
      for (let i = 0; i < bars.length; i++) {
        if (OHLC(bars[i])) dates.push(i);
        pos.push(dates.length - 1);
      }
      axis = {pos, dates};
      stockScales.set(bars, axis);
    }
    return axis;
  }
  function stockWindow(bars, first, last) {
    const axis = stockScale(bars);
    if (!axis) return null;
    const {dates,pos} = axis;
    const start = first > 0 ? pos[first - 1] + 1 : 0;
    const end = pos[last];
    return end >= start ? {dates,pos,start,end,count:end - start + 1} : null;
  }
  // Only an interior absence can be shown as a guide. A date before
  // listing, a missing market session or an unpriced endpoint stays blank.
  function stockGap(bars, i, market) {
    if (!bars || OHLC(bars[i]) || !Number.isInteger(i) || market && !OHLC(market[i])) return null;
    const {dates,pos} = stockScale(bars);
    const before = dates[pos[i]], after = dates[pos[i] + 1];
    return before < i && after > i ? {before,after,price:bars[before][3]} : null;
  }
  function gapText(bars, days, i, market) {
    const missing = stockGap(bars,i,market);
    if (missing) return "无日线 · 沿用 " + shortDay(days[missing.before]) + " 收盘 " + fmt(missing.price) + " 元作图";
    if (!OHLC(bars?.[i])) return "";
    const prior = stockGap(bars,i - 1);
    return prior ? "此前缺 " + (i - prior.before - 1) + " 日" : "";
  }
  function indexAt(canvas, event, first, last, compactBars) {
    const box = canvas.getBoundingClientRect();
    const width = plotWidth(canvas, box);
    const offset = (event.clientX - box.left - 5) / width;
    const axis = stockWindow(compactBars,first,last);
    if (axis) return axis.dates[axis.start + clamp(Math.floor(offset * axis.count), 0, axis.count - 1)];
    return clamp(first + Math.floor(offset * (last - first + 1)), first, last);
  }

  // Dragging, zooming and the keyboard operate in visible candles. Convert
  // back to calendar coordinates before changing the shared replay window.
  function project(view) {
    const axis = view && stockWindow(view.compactBars, view.first, view.last);
    if (!axis) return view;
    return {...view, axis, first:axis.start, last:axis.end, span:axis.count, total:axis.dates.length};
  }
  function pan(view, move, size, stop, anchor) {
    if (!view.axis) return move(size,stop,anchor);
    const {dates} = view.axis;
    const n = Math.min(dates.length, size);
    const end = clamp(stop,n - 1,dates.length - 1);
    const pick = dates[clamp(anchor,end - n + 1,end)];
    // Zoom limits apply to real candles. Suspended days only widen the calendar.
    move(dates[end] - dates[end - n + 1] + 1, dates[end], pick);
  }
  function step(view, move, cursor, delta) {
    const v = project(view);
    const at = v.axis ? v.axis.pos[cursor] : cursor;
    pan(v,move,v.span,v.last + delta,at + delta);
  }
  function zoomAt(view, move, anchor, delta) {
    const count = view.last - view.first + 1;
    const size = clamp(Math.round(count * 1.2 ** clamp(delta, -5, 5)), 10, 250);
    // Keep the centre of the anchor candle at the same horizontal fraction.
    const end = anchor + Math.round((view.last - anchor + .5) * size / count - .5);
    pan(view, move, size, end, anchor);
  }
  function zoom(view, move, cursor, delta) {
    const v = project(view);
    if (!v || !delta) return;
    const at = v.axis ? v.axis.pos[cursor] : cursor;
    zoomAt(v, move, clamp(at ?? v.last, v.first, v.last), delta);
  }

  // Expose the actual number of visible bars, including very early sessions.
  // Wheel changes never mutate the replay cutoff or the ranking interval.
  function wheel(canvas, state, move, signal) {
    let amount = 0, axis = "", time = -Infinity;
    canvas.addEventListener("wheel", event => {
      const view = project(state());
      if (!view || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const {first, last, span} = view;
      const count = last - first + 1;
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY);
      const mode = event.shiftKey || horizontal ? "pan" : "zoom";
      const delta = (horizontal ? event.deltaX : event.deltaY) * ([1, 20, 90][event.deltaMode] || 1);
      if (axis !== mode || event.timeStamp - time > 200 || amount * delta < 0) amount = 0;
      time = event.timeStamp;
      axis = mode;
      amount += delta;
      const unit = mode === "pan" ? 10 : 45;
      const steps = Math.trunc(amount / unit);
      if (!steps) return;
      amount %= unit;
      const anchor = indexAt(canvas, event, first, last);
      if (mode === "pan") {
        const end = clamp(last + steps, count - 1, view.total ? view.total - 1 : Infinity);
        pan(view, move, span, end, anchor + end - last);
      } else zoomAt(view, move, anchor, steps);
    }, {passive: false, signal});
  }

  // The pointer grabs a candle, so moving right reveals earlier sessions.
  // Consume only whole bars and discard excess travel at either boundary.
  function drag(canvas, state, move, signal) {
    let hold = null, blockClick = false, priorDrag = false;
    const sameCalendar = view => view && hold.days === view.days && hold.total === view.total && hold.bars === view.compactBars;
    function finish(event) {
      if (!hold || event.pointerId !== hold.id) return;
      if (!sameCalendar(state())) blockClick = true;
      hold = null;
      canvas.classList.remove("tc-dragging");
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    }
    canvas.addEventListener("pointerdown", event => {
      if (event.button !== 0 || event.isPrimary === false || hold) return;
      blockClick = false;
      const view = state();
      if (!view) return;
      hold = {id: event.pointerId, x: event.clientX, days: view.days, total: view.total, bars:view.compactBars};
      canvas.setPointerCapture(hold.id);
    }, {signal});
    canvas.addEventListener("pointermove", event => {
      if (!hold || hold.id !== event.pointerId) return;
      if (!(event.buttons & 1)) return finish(event);
      const raw = state();
      // A new replay or an earlier year changes the meaning of each index.
      if (!sameCalendar(raw)) {
        event.stopImmediatePropagation();
        return finish(event);
      }
      const view = project(raw);
      const dx = event.clientX - hold.x;
      if (!blockClick && Math.abs(dx) < 4) return;
      blockClick = true;
      event.stopImmediatePropagation();
      canvas.classList.add("tc-dragging");
      const count = view.last - view.first + 1;
      const pitch = plotWidth(canvas, canvas.getBoundingClientRect()) / count;
      const steps = Math.trunc(dx / pitch);
      const stop = clamp(view.last - steps, count - 1, view.total - 1);
      if ((dx > 0 && stop === count - 1) || (dx < 0 && stop === view.total - 1)) hold.x = event.clientX;
      else hold.x += steps * pitch;
      // Keep the grabbed session stable while a fraction of a bar is pending.
      if (stop !== view.last) pan(view, move, view.span, stop, indexAt(canvas, {clientX: hold.x}, stop - count + 1, stop));
    }, {capture:true, signal});
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(name, finish, {signal});

    // Pointer capture can generate click and dblclick after pointerup, even
    // outside the canvas. Keep normal single and double clicks available.
    canvas.addEventListener("click", event => {
      if (blockClick) {
        priorDrag = true;
        event.stopImmediatePropagation();
      } else if (event.detail < 2) priorDrag = false;
    }, {capture:true, signal});
    canvas.addEventListener("dblclick", event => {
      if (blockClick || priorDrag) event.stopImmediatePropagation();
      priorDrag = false;
    }, {capture:true, signal});
  }

  function surface(canvas, w, h) {
    const ratio = Math.min(root.devicePixelRatio || 1, 2);
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(width / w, 0, 0, height / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.font = '10.5px "SFMono-Regular", Consolas, "Liberation Mono", "PingFang SC", monospace';
    ctx.textBaseline = "middle";
    function line(x, y, x2, y2, color, lw = 1, dash = []) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lw;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    function label(text, x, y, color = ink, align = "left", maxWidth = w) {
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.fillText(text, x, y, maxWidth);
    }
    function rect(x, y, width, height, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, width, height);
    }
    return {ctx, line, label, rect};
  }

  function draw(canvas, options) {
    if (!canvas || canvas.hidden) return;
    const {width: w, height: h} = canvas.getBoundingClientRect();
    if (w < 75 || h < 32) return;
    const {ctx, line, label, rect} = surface(canvas, w, h);
    const {days, kind, from, to, pin, peer, cursor, compareBase: base, white: whites, regimes,
      indicator = "volume", mini = false, first = 0, last = days.length - 1} = options;
    const stock = kind === "stock", data = options.stock || options;
    const bars = options.bars || data.bars || [];
    const compare = kind === "sector" && !!peer;
    const compact = stock && (options.compact || mini);
    const axis = compact ? stockWindow(bars, first, last) : null;
    const n = axis?.count ?? last - first + 1;
    const x0 = 5, x1 = w - gutter(w, mini), gap = (x1 - x0) / n;
    const x = i => x0 + ((axis ? axis.pos[i] - axis.start : i - first) + .5) * gap;
    const inside = i => Number.isInteger(i) && i >= first && i <= last && (!axis || OHLC(bars[i]));
    const body = Math.min(16, Math.max(0.7, gap * 0.7));
    const ma = stock && options.mainLine === "ma" && options.showLines !== false;
    const flow = kind === "sector" && Array.isArray(options.flow) && !mini;
    const markerRows = stock && !mini && options.showSignals !== false ? patterns : [];
    const top = h < 72 ? 5 : mini ? 7 : ma && markerRows.length ? 27 : 13;
    const bottom = h - (h < 68 ? 4 : 18);
    const bandStep = h >= 205 ? 12 : h >= 148 ? 10 : 0;
    const bands = markerRows.length && bandStep ? markerRows.length * bandStep + 6 : 0;
    const stacked = stock && !mini && Array.isArray(options.indicators);
    const studies = h <= 89 ? [] : flow ? ["flow"] : stock ? selectedStudies(options, indicator) : [];
    // Allocate from the remaining height after signal rows and the shared
    // date axis. Even with all five studies the price chart keeps 40%.
    const room = bottom - bands - top;
    const studySize = studies.length > 1 ? room * Math.min(.21, .60 / studies.length) :
      flow ? Math.max(26, h * .25) : Math.max(30, h * (studies[0] === "volume" ? .21 : .27));
    const priceEnd = bottom - bands - studies.length * studySize;
    const traces = [];
    const values = [];
    const visible = i => OHLC(bars[i]);
    const guides = new Map();
    const noData = text => label(text, w / 2, h / 2, ink, "center", w - 20);
    canvas.removeAttribute("title");
    if (compare) {
      if (!(bars[base]?.[3] > 0 && peer[base]?.[3] > 0)) return noData("比较基准日缺少共同收盘值");
      for (const [source, color] of [[bars, cyan], [peer, gold]]) {
        const value = i => num(source[i]?.[3]) ? source[i][3] * 100 / source[base][3] : null;
        traces.push([value, color]);
      }
    } else {
      for (let i = first; i <= last; i++) {
        if (visible(i)) values.push(bars[i][1], bars[i][2]);
        else if (stock && !compact) {
          const guide = stockGap(bars, i, options.market);
          if (guide) {
            guides.set(i, guide.price);
            values.push(guide.price);
          }
        }
      }
      if (!values.length) return noData(options.empty || "该区间暂无日 K");
      if (options.showLines !== false) {
        if (ma) {
          for (const [period, color] of averages)
            traces.push([i => visible(i) ? data["ma" + period]?.[i] : null, color]);
        } else if (stock) traces.push([i => bars[i]?.[5], white], [i => bars[i]?.[6], gold],
          [i => visible(i) ? data.bbi?.[i] : null, violet]);
        else if (whites) traces.push([i => visible(i) ? whites[i] : null, white]);
      }
    }
    for (const [value] of traces) {
      for (let i = first; i <= last; i++) if (num(value(i))) values.push(value(i));
    }
    if (!values.length) return noData("该区间暂无可比收盘值");
    const low = Math.min(...values), high = Math.max(...values);
    const pad = Math.max((high - low) * .09, high === low ? Math.abs(high) * .04 : 0, .0001);
    const min = low - pad, max = high + pad;
    const y = v => top + (max - v) / (max - min) * (priceEnd - top);
    const precision = stock || compare ? 2 : high >= 1000 && max - min >= 5 ? 0 : 2;
    const axisText = v => fmt(v, precision);

    // Missing indicator values on quoted days always interrupt a trace. For
    // dates with no stock candle, join only the two real endpoints.
    function trace(value, color, scale, width = 1.25) {
      ctx.beginPath();
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      let prev = null;
      const joins = [];
      for (let i = first; i <= last; i++) {
        if (stock && !visible(i)) {
          if (!axis && !guides.has(i)) prev = null;
          continue;
        }
        const v = value(i);
        if (!num(v)) { prev = null; continue; }
        const px = x(i), py = scale(v);
        if (prev !== null && (axis || i === prev + 1)) ctx.lineTo(px, py);
        else {
          if (prev !== null) joins.push([x(prev),scale(value(prev)),px,py]);
          ctx.moveTo(px, py);
          if (i === last || !num(value(i + 1))) rect(px - 1, py - 1, 2, 2, color);
        }
        prev = i;
      }
      ctx.stroke();
      for (const segment of joins) line(...segment, color, 1, [2, 4]);
    }
    if (regimes) {
      // Consecutive sessions share a fill. A suspended session on a compact
      // axis has no x slot and must never recolour the preceding candle.
      let state, left = x0;
      const fillTo = right => {
        if (state === "多" || state === "空")
          rect(left, top, right - left, priceEnd - top, state === "多" ? "#ff64641b" : "#18d4951a");
      };
      for (let i = first; i <= last; i++) {
        if (!inside(i) || regimes[i] === state) continue;
        const next = x(i) - gap/2;
        fillTo(next);
        state = regimes[i];
        left = next;
      }
      fillTo(x1);
    }
    if (Number.isInteger(from) && Number.isInteger(to) && from <= to && to >= first && from <= last) {
      const a = Math.max(from, first), b = Math.min(to, last);
      const left = x(a) + (axis && !visible(a) ? .5 : -.5) * gap, right = x(b) + gap / 2;
      rect(left, top, right - left, bottom - top, "#559ed414");
      rect(left, bottom - 1.5, right - left, 1.5, "#5795b5");
      for (const i of [from, to]) if (inside(i)) {
        const px = x(i);
        line(px, top, px, bottom, "#6bbce4b0", 1, [2, 2]);
        rect(px - 2, bottom - 4, 4, 4, cyan);
      }
    }
    const closeAtCursor = !inside(cursor) ? null : compare ? traces[0][0](cursor) : bars[cursor]?.[3];
    const rows = priceEnd - top > 175 ? 5 : priceEnd - top > 55 ? 3 : 2;
    for (let j = 0; j < rows; j++) {
      const f = j / (rows - 1), py = top + (priceEnd - top) * f;
      line(x0, py, x1, py, rule, 1, [2, 3]);
      if (!num(closeAtCursor) || Math.abs(py - y(closeAtCursor)) >= 13)
        label(axisText(max - (max - min) * f), x1 + 4, py, ink, "left", w - x1 - 6);
    }
    const count = Math.min(n, Math.max(1, Math.min(8, Math.floor((x1 - x0) / 86))));
    const tick = (i, align, color) => {
      const at = clamp(x(i), x0 + 17, x1 - 17);
      const px = align === "left" ? x0 : align === "right" ? x1 : at;
      label(shortDay(days[i]), px, h - 8, color, align);
    };
    if (h >= 68) {
      for (let j = 0; j < count; j++) {
        const slot = count === 1 ? n - 1 : Math.round((n - 1) * j / (count - 1));
        const i = axis ? axis.dates[axis.start + slot] : first + slot;
        line(x(i), top, x(i), bottom, rule, 1, [2, 4]);
        if (!inside(cursor) || Math.abs(x(i) - x(cursor)) > 48)
          tick(i, j === 0 ? "left" : j === count - 1 ? "right" : "center", ink);
      }
      if (inside(cursor)) tick(cursor, "center", white);
    }
    if (!compare) {
      for (const [i,price] of guides)
        rect(x(i) - body / 2, y(price) - .8, body, 1.6, "#94a3b8");
      let labelEdge = x0;
      for (let i = first; i <= last; i++) {
        if (!visible(i)) continue;
        const [open, high, low, close] = bars[i], px = x(i);
        if (axis && i > 0 && !visible(i-1)) {
          const skipped = stockGap(bars,i - 1);
          if (skipped) {
            const left = px - gap / 2;
            line(left, top, left, priceEnd, "#94a3b8", .9, [1, 3]);
            const text = "缺" + (i - skipped.before - 1) + "日";
            const width = ctx.measureText(text).width + 6;
            const at = clamp(left - width / 2,x0,x1 - width);
            if (at >= labelEdge && priceEnd - top >= 40) {
              const py = close > (min+max)/2 ? priceEnd - 14 : top + 14;
              rect(at,py-7,width,14,"#162532");
              label(text, at+3, py, ink);
              labelEdge = at + width + 3;
            }
          }
        }
        const color = close >= open ? up : down;
        line(px, y(high), px, y(low), color);
        rect(px - body / 2, Math.min(y(open), y(close)), body, Math.max(1.2, Math.abs(y(close) - y(open))), color);
      }
    } else if (min <= 100 && max >= 100) {
      line(x0, y(100), x1, y(100), "#73889b", 1, [4, 3]);
    }
    for (const [value, color] of traces) trace(value, color, y, compare ? 1.8 : 1.25);
    const read = inside(cursor) ? cursor : axis ? axis.dates[axis.end] : last;
    if (ma && !mini && top >= 12) {
      const block = Math.min(94, (x1 - x0) / 4);
      averages.forEach(([period, color], index) => {
        label("MA" + period + " " + fmt(traces[index][0](read)), x0 + block * index, top - 6,
          color, "left", block - 5);
      });
    }
    if (compare && top >= 12) {
      const legend = [
        [shortDay(days[base]) + " 收盘 = 100", ink],
        ["当前 " + fmt(traces[0][0](read)), cyan],
        ["对照 " + fmt(traces[1][0](read)), gold],
      ];
      let left = x0;
      for (const [text, color] of legend) {
        label(text, left, 7, color);
        left += ctx.measureText(text).width + 14;
      }
    }

    let note = "";
    if (!compare && !stock && options.showStructure !== false) {
      const shape = structure(bars, options.asOf ?? last);
      let prev = null;
      for (const p of shape.points) {
        if (!inside(p.index) && !inside(p.confirmed)) continue;
        const color = p.type === "H" ? "#ff9297" : "#86efac";
        if (inside(p.index)) {
          const px = x(p.index), py = y(p.value);
          if (prev) line(x(prev.index), y(prev.value), px, py, "#b3c1cdd0", 1, [4, 3]);
          prev = p;
          ctx.beginPath();
          ctx.arc(px, py, mini ? 1.7 : 2.6, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        }
        if (!mini && inside(p.confirmed)) {
          ctx.save();
          ctx.translate(x(p.confirmed), y(bars[p.confirmed][3]));
          ctx.rotate(Math.PI / 4);
          rect(-2.4, -2.4, 4.8, 4.8, "#0e171f");
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.1;
          ctx.strokeRect(-2.4, -2.4, 4.8, 4.8);
          ctx.restore();
        }
        if (cursor === p.index || cursor === p.confirmed)
          note = (p.type === "H" ? "高" : "低") + "点 " + shortDay(days[p.index]) + " " +
            fmt(p.value) + "　" + shortDay(days[p.confirmed]) + " 收盘确认";
      }
    }
    // These are market events, not local price reversals. Use the dated
    // archive marks so an arbitrary window boundary cannot create a signal.
    if (regimes && options.marks?.length) {
      const edges = {多:-Infinity,空:-Infinity};
      let mark = 0;
      for (let i = first; i <= last; i++) {
        while (options.marks[mark]?.day < days[i]) mark++;
        const event = options.marks[mark];
        if (!event) break;
        if (event.day !== days[i] || !inside(i)) continue;
        const r = regimes[i];
        if (event.type !== r || (r !== "多" && r !== "空")) continue;
        const bull = r === "多", color = bull ? "#fca5a5" : "#86efac";
        const ref = compare ? traces[0][0](i) : bars[i]?.[bull ? 2 : 1];
        const py = num(ref) ? y(ref) + (bull ? 8 : -8) : bull ? priceEnd-5 : top+5;
        const cy = clamp(py,top+2,priceEnd-2);
        const px = x(i);
        label(bull ? "▲" : "▼",px,cy,color,"center",mini ? 8 : 11);
        if (!mini && px >= edges[r] && px + 17 < x1) {
          label(r,px+6,cy,color);
          edges[r] = px+22;
        }
      }
    }
    if (markerRows.length) {
      // A coloured cell is a screen hit. A dim tick is a known non-hit.
      // No chart bar or insufficient evidence leaves the cell blank.
      const rowY = row => priceEnd + 6 + (row + .5) * bandStep;
      const showRisk = options.showSignals !== false;
      for (let i = first; i <= last; i++) {
        if (!visible(i)) continue;
        const px = x(i);
        let markY = top;
        for (let row = 0; row < markerRows.length; row++) {
          const pattern = markerRows[row], hit = patternState(data, i, pattern);
          if (hit === null) continue;
          if (bands) {
            const size = hit ? 6 : 1;
            rect(px - body/2, rowY(row) - size/2, body, size, hit ? pattern.color : "#364653");
          }
          if (hit) {
            rect(px - 1.5, markY, 3, 3, pattern.color);
            markY += 4;
          }
        }
        if (showRisk && (data.flags?.[i] & 128)) {
          line(px-2, priceEnd-4, px, priceEnd-1, down);
          line(px, priceEnd-1, px+2, priceEnd-4, down);
        }
      }
      const hits = [];
      for (const [index, pattern] of markerRows.entries()) {
        const hit = visible(read) ? patternState(data, read, pattern) : null;
        if (hit) hits.push(pattern);
        if (bands) {
          const text = hit === null ? " —" : hit ? " ◆" : " ·";
          label(pattern.name + text, x1+4, rowY(index), hit ? pattern.color : ink, "left", w-x1-5);
        }
      }
      if (visible(read)) {
        const risk = showRisk && (data.flags?.[read] & 128);
        if (hits.length || risk) {
          note = shortDay(days[read]) + "　" + hits.map(p => p.name).join("·") + (risk ? "　风险 DD" : "");
        }
        const details = [days[read] + (read === days.length-1 && data.signalReady ?
          "　复盘日选股口径" : "　归档原始信号，未逐日过滤风险简称和预热期")];
        for (const hit of hits) details.push(hit.name + "　" + hit.rule);
        if (risk) details.push("DD 风险　收盘跌破前一根最低价");
        if (showRisk) {
          details.push("J " + fmt(data.j?.[read]) + "　短端 " + needleValue(data.short?.[read], true) +
            "　长端 " + needleValue(data.long?.[read], false) + "　砖 " + fmt(data.prevBrick?.[read]) +
            " → " + fmt(data.brick?.[read]) + " " + brickText(data, read));
        }
        canvas.title = details.join("\n");
      }
    }
    if (!mini && options.events) {
      for (const event of options.events) {
        const i = days.indexOf(event.day);
        if (!inside(i)) continue;
        const px = x(i);
        rect(px - 4, priceEnd - 7, 8, 8, "#162532");
        label("◆", px, priceEnd - 3, violet, "center");
        if (cursor === i) note += (note ? "　" : "") + event.text;
      }
    }
    function drawStudy(indicator, start, bottom) {
      const legend = indicator === "kdj" || indicator === "macd";
      const hasHeader = stacked && studySize >= 26;
      const divider = start + (hasHeader ? 3 : 6);
      line(x0, divider, x1, divider, rule);
      let left = x0;
      if (hasHeader) {
        const title = studyNames[indicator];
        label(title, left, divider + 7, cyan);
        left += ctx.measureText(title).width + 13;
        if (!legend) label(visible(read) ? studyReading(data, read, indicator) : "—",
          left, divider + 7, white, "left", x1 - left);
      }
      const a = divider + (hasHeader && !legend ? 15 : 0);
      if (flow) {
        const values = options.flow.slice(first, last + 1).filter(num);
        const maxFlow = Math.max(...values.map(Math.abs), 0);
        const middle = (a + bottom) / 2;
        line(x0, middle, x1, middle, "#526574");
        for (let i = first; i <= last; i++) {
          const value = options.flow[i];
          if (!num(value)) continue;
          const height = maxFlow ? (middle - a - 1) * value / maxFlow : 0;
          rect(x(i) - body / 2, middle, body, height ? -height : 1, value > 0 ? up : value < 0 ? down : white);
        }
        if (!values.length) label("该段缺资金净额", x0, a + 9);
        label("净额 / 亿", x1 + 4, a + 4);
        const value = options.flow[read];
        label(signed(value), x1 + 4, bottom - 4, value > 0 ? up : value < 0 ? down : ink, "left", w - x1 - 5);
      } else if (indicator === "volume") {
        let maxVolume = null;
        for (let i = first; i <= last; i++) if (num(bars[i]?.[4])) maxVolume = Math.max(maxVolume, bars[i][4]);
        for (let i = first; i <= last; i++) {
          const b = bars[i];
          if (!OHLC(b) || !num(b[4]) || !maxVolume) continue;
          const height = b[4] / maxVolume * (bottom - a - 1);
          rect(x(i) - body / 2, bottom - height, body, height, b[3] >= b[0] ? up : down);
        }
        label("量 / 手", x1 + 4, divider + 6);
        if (maxVolume == null) label("缺成交量", x0, a + 8);
        else if (bottom - divider > 24) {
          const peak = maxVolume > 10000 ? fmt(maxVolume / 10000, 1) + "万" : fmt(maxVolume, 0);
          label(peak, x1 + 4, divider + 19, ink, "left", w - x1 - 6);
        }
      } else if (indicator === "needle") {
        const sy = v => a + (100 - v) / 120 * (bottom - a);
        let available = false;
        for (let i = first; i <= last; i++) {
          if (!visible(i)) continue;
          const state = needle(data, i);
          if (state === null) continue;
          available = true;
          if (state) rect(x(i) - body / 2, sy(0), body, bottom - sy(0), state === 2 ? gold : cyan);
        }
        for (const level of [20, 60, 70]) line(x0, sy(level), x1, sy(level), "#465769", 1, [2, 2]);
        trace(i => data.short?.[i], white, sy);
        trace(i => data.long?.[i], up, sy);
        label("短3 ≤20", x1 + 4, divider + 5, white);
        if (bottom - divider >= 46) label("长21", x1 + 4, divider + 17, up);
        if (bottom - divider >= 34) {
          label("图 ≥60", x1 + 4, bottom - 17, cyan);
        }
        label("选 ≥70", x1 + 4, bottom - 5, gold);
        if (!available) label("单针短长端不足", x0, a + 8);
      } else if (indicator === "brick") {
        const pairs = [];
        for (let i = first; i <= last; i++) {
          if (!visible(i)) continue;
          const previous = data.prevBrick?.[i], current = data.brick?.[i];
          if (num(current) && num(previous)) pairs.push([i, previous, current]);
        }
        if (!pairs.length) label("缺连续砖值", x0, a + 8);
        else {
          const max = Math.max(...pairs.map(([, prev, cur]) => Math.max(prev, cur)), 1);
          const sy = v => bottom - 1 - v / max * (bottom - a - 3);
          for (const [i, prev, cur] of pairs) {
            const y0 = sy(Math.max(prev, cur)), height = Math.max(1, Math.abs(sy(cur) - sy(prev)));
            rect(x(i) - body / 2, y0, body, height, cur > prev ? up : cur < prev ? down : ink);
          }
          label(fmt(max, 1), x1 + 4, divider + 5);
          const brick = brickText(data, read);
          if (!hasHeader && bottom-a >= 36) label(brick, x1+4, (a+bottom)/2,
            brick.startsWith("红") ? up : brick === "绿砖" ? down : ink, "left", w-x1-5);
          label("砖值 0", x1 + 4, bottom - 5);
        }
      } else {
        const kdj = indicator === "kdj";
        const fields = kdj ? ["k", "d", "j"] : ["dif", "dea", "hist"];
        const levels = kdj ? [20, 80] : [0];
        const vals = [];
        for (const f of fields) for (let i = first; i <= last; i++) {
          if (visible(i) && num(data[f]?.[i])) vals.push(data[f][i]);
        }
        if (!vals.length) label(hasHeader ? "该区间缺指标" : indicator.toUpperCase() + "　该区间缺指标", left, a + 7);
        else {
          const hi = Math.max(...vals, ...levels), lo = Math.min(...vals, ...levels);
          const pad = hasHeader ? 15 : 12;
          const sy = v => a + pad + (hi - v) / (hi - lo || 1) * (bottom - a - pad - 2);
          let lastLabel = Infinity;
          for (const level of levels) {
            line(x0, sy(level), x1, sy(level), "#465769", 1, [2, 2]);
            if (lastLabel - sy(level) >= 12) {
              label(String(level), x1 + 4, sy(level));
              lastLabel = sy(level);
            }
          }
          if (hasHeader && !kdj) {
            for (const v of [hi,lo]) {
              if (Math.abs(sy(v) - sy(0)) >= 12)
                label(fmt(v,3), x1 + 4, sy(v), ink, "left", w - x1 - 5);
            }
          }
          for (const [j, f] of fields.entries()) {
            const color = [white, gold, violet][j];
            if (f === "hist") {
              for (let i = first; i <= last; i++) {
                const v = data.hist?.[i];
                if (visible(i) && num(v)) rect(x(i) - body / 2, sy(0), body, sy(v) - sy(0), v >= 0 ? up : down);
              }
            } else trace(i => data[f]?.[i], color, sy);
            const value = visible(read) ? data[f]?.[read] : null;
            const text = (f === "hist" ? "柱" : f.toUpperCase()) + " " + fmt(value, kdj ? 2 : 3);
            label(text, left, a + (hasHeader ? 7 : 6), color);
            left += ctx.measureText(text).width + 13;
          }
        }
      }
    }
    studies.forEach((key, i) => {
      const start = priceEnd + bands + i * studySize;
      drawStudy(key, start, start + studySize);
    });

    if (inside(pin)) line(x(pin), top, x(pin), bottom, gold, 1.7, [5, 3]);
    if (inside(cursor)) {
      const close = closeAtCursor;
      if (num(close)) {
        const py = y(close);
        line(x0, py, x1, py, "#99b3c77d", 1, [2, 3]);
        rect(x1, py - 6.5, w - x1, 13, "#294155");
        label(axisText(close), x1 + 4, py, "#d6f3ff", "left", w - x1 - 6);
      }
      if (cursor !== pin) line(x(cursor), top, x(cursor), bottom, "#b8c9d6", 1, [3, 2]);
    }
    if (stock && inside(cursor)) {
      const text = gapText(bars,days,cursor,options.market);
      if (text) {
        if (guides.has(cursor)) canvas.title = shortDay(days[cursor]) + " " + text;
        else canvas.title = [text,canvas.title].filter(Boolean).join("\n");
      }
    }
    if (note && !mini) {
      canvas.title = [note, canvas.title].filter(Boolean).join("\n");
      const width = Math.min(x1 - x0, ctx.measureText(note).width + 12);
      const px = x(cursor) > (x0 + x1) / 2 ? x0 : x1 - width;
      rect(px, 0, width, 15, "#1b3041");
      label(note, px + 6, 7.5, "#d6edf8", "left", width - 12);
    }
  }

  let currentGrid = null;
  const gridActive = () => !!currentGrid && !currentGrid.host.hidden;
  function refreshGrid() {
    if (gridActive()) currentGrid.reopen();
  }
  function clearGrid(host) {
    if (!currentGrid || (host && host !== currentGrid.host)) return;
    currentGrid.destroy();
    currentGrid = null;
  }

  function grid(host, opts) {
    clearGrid();
    const trigger = document.activeElement;
    const {days, items, kind, activeId, first = 0, last = days.length - 1} = opts;
    const stock = kind === "stock", id = item => stock ? item.code : item.id;
    const controller = new AbortController(), {signal} = controller;
    const cache = new Map();
    let size = [4, 9, 16].includes(opts.size) ? opts.size : 9;
    let selected = Math.max(0, items.findIndex(item => id(item) === activeId));
    let read = Number.isInteger(opts.cursor) ? clamp(opts.cursor, first, last) : last;
    let frame = 0, version = 0, cells = [], overview = true;
    const pageIndex = () => Math.floor(selected / size);
    const pageCount = () => Math.ceil(items.length / size);

    host.hidden = false;
    host.innerHTML = `
      <div class="tc-panel">
        <div class="tc-tools">
          <strong></strong><span class="tc-context"></span>
          <div class="seg"><button type="button" data-count="4">4 图</button><button type="button" data-count="9">9 图</button><button type="button" data-count="16">16 图</button></div>
          <span class="tc-span"></span>
          <span class="tc-help">滚轮翻页　方向键选图　双击 / Enter 放大</span>
          <button type="button" class="tc-reload" hidden>重试</button>
          <button type="button" class="tc-prev" aria-label="上一页">‹</button>
          <output class="tc-page"></output>
          <button type="button" class="tc-next" aria-label="下一页">›</button>
          <button type="button" class="tc-open">查看单图</button>
          <button type="button" class="tc-close">收起 Esc</button>
        </div>
        <div class="tc-matrix" role="listbox" tabindex="0"></div>
        <div class="tc-status"><time></time><b></b><span></span></div>
      </div>`;
    const get = selector => host.querySelector(selector);
    const matrix = get(".tc-matrix"), retry = get(".tc-reload");
    const focusMatrix = () => matrix.focus({preventScroll: true});
    const restoreFocus = () => {
      if (host.contains(document.activeElement)) trigger?.focus({preventScroll: true});
    };
    const name = stock ? "个股多图" : "行业多图";
    get(".tc-tools strong").textContent = name;
    get(".tc-context").textContent = opts.context || (stock ? "价格 / 元" : "活跃市值 / 亿");
    get(".tc-span").textContent = days[first] + " — " + days[last] + "　共 " + items.length + (stock ? " 只" : " 个");
    matrix.setAttribute("aria-label", name);
    const statusDay = get(".tc-status time"), statusName = get(".tc-status b"), status = get(".tc-status span");
    const sizes = host.querySelectorAll("[data-count]");

    function refresh() {
      frame = 0;
      if (host.hidden || signal.aborted) return;
      statusDay.textContent = days[read];
      for (const cell of cells) {
        const {item, node, title, extra, quote, change, canvas, index} = cell;
        const data = item.bars ? item : cache.get(id(item));
        const bars = data?.bars, b = bars?.[read], prev = bars?.[read - 1]?.[3];
        const asOf = opts.asOf ?? read;
        const shape = !stock && bars ? structure(bars, asOf) : null;
        if (shape) {
          extra.textContent = shape.label;
          extra.title = shape.detail;
          extra.className = shape.dir > 0 ? "up" : shape.dir < 0 ? "down" : "";
        }
        const active = index === selected;
        node.setAttribute("aria-selected", String(active));
        if (active) {
          matrix.setAttribute("aria-activedescendant", node.id);
          statusName.textContent = title.textContent;
          status.textContent = !bars ? (cell.error || "载入中…") : !OHLC(b) ? "该日缺日 K" :
            "开 " + fmt(b[0]) + "　高 " + fmt(b[1]) + "　低 " + fmt(b[2]) + "　收 " + fmt(b[3]) +
            (stock ? " 元　量 " + fmt(b[4], 0) + " 手　" + gapText(bars,days,read) : " 亿　" + shape.detail);
        }
        if (!bars) {
          quote.textContent = cell.error || "载入中…";
          continue;
        }
        quote.textContent = fmt(b?.[3]);
        const pct = prev > 0 && num(b?.[3]) ? 100 * (b[3] / prev - 1) : null;
        change.textContent = num(pct) ? (pct > 0 ? "+" : "") + fmt(pct) + "%" : "—";
        change.className = pct > 0 ? "up" : pct < 0 ? "down" : "";
        draw(canvas, {kind, days, bars, first, last, cursor: read, mini: true,
          stock: stock ? data : null, mainLine: opts.mainLine,
          regimes:opts.regimes, marks:opts.marks,
          from: opts.from, to: opts.to, pin: opts.pin, white: data.white || item.white,
          asOf, showStructure: opts.showStructure, showLines: opts.showLines});
      }
    }
    function schedule() {
      if (!frame && !host.hidden) frame = requestAnimationFrame(refresh);
    }

    async function render() {
      const token = ++version, page = pageIndex(), start = page * size;
      const batch = items.slice(start, start + size);
      get(".tc-prev").disabled = page <= 0;
      get(".tc-next").disabled = page >= pageCount() - 1;
      get(".tc-open").disabled = !items.length;
      get(".tc-page").textContent = (items.length ? page + 1 : 0) + " / " + pageCount();
      retry.hidden = true;
      sizes.forEach(btn => btn.setAttribute("aria-pressed", String(+btn.dataset.count === size)));
      matrix.style.setProperty("--tc-count", Math.sqrt(size));
      cells = batch.map((item, j) => {
        const index = start + j;
        const node = document.createElement("div");
        node.id = "tc-tile-" + index;
        node.className = "tc-tile";
        node.setAttribute("role", "option");
        node.innerHTML = '<div class="tc-caption"><b></b><small></small><span></span><span></span></div><canvas class="tc-mini"></canvas>';
        const canvas = node.lastElementChild;
        const [title, extra, quote, change] = node.firstElementChild.children;
        title.textContent = item.name;
        title.title = item.name + " · " + id(item);
        canvas.setAttribute("aria-label", item.name + " 日 K 线");
        if (stock) extra.textContent = item.code;
        node.onclick = () => select(index);
        node.ondblclick = () => { select(index); open(); };
        canvas.onpointermove = event => {
          const bars = stock && (item.bars || cache.get(id(item))?.bars);
          const i = indexAt(canvas, event, first, last, bars);
          if (i !== read) {
            read = i;
            schedule();
            opts.hover?.(i);
          }
        };
        return {item, node, index, title, extra, quote, change, canvas};
      });
      matrix.replaceChildren(...cells.map(cell => cell.node));
      if (!cells.length) {
        matrix.innerHTML = '<div class="tc-empty">当前筛选没有结果</div>';
        return;
      }
      schedule();
      const missing = batch.filter(item => !item.bars && !cache.has(id(item))).map(id);
      if (!missing.length) return;
      try {
        const response = await opts.load(missing);
        if (token !== version || signal.aborted) return;
        for (const key of missing) if (response?.[key]?.bars) cache.set(key, response[key]);
        for (const cell of cells) if (!cache.has(id(cell.item)) && !cell.item.bars) cell.error = "缺行情";
      } catch (error) {
        if (token !== version || signal.aborted) return;
        for (const cell of cells) cell.error = "载入失败";
        retry.title = error.message;
        retry.hidden = false;
      }
      schedule();
    }
    function select(i) {
      if (!items.length) return;
      const old = pageIndex();
      selected = clamp(i, 0, items.length - 1);
      if (pageIndex() !== old) render();
      else schedule();
      focusMatrix();
    }
    function page(step) {
      if (pageIndex() + step >= 0 && pageIndex() + step < pageCount()) select(selected + step * size);
    }
    function open() {
      if (!items[selected]) return;
      overview = false;
      restoreFocus();
      host.hidden = true;
      opts.open?.(items[selected]);
    }
    function close() {
      clearGrid(host);
      opts.close?.();
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(matrix);
    // Rebuild against the current calendar. Keep page size and highlighted item,
    // even when Escape returns from a single chart after loading another year.
    const reopen = () => opts.reopen({size, activeId:id(items[selected])});
    currentGrid = {host, reopen, destroy() {
      controller.abort();
      resize.disconnect();
      cancelAnimationFrame(frame);
      restoreFocus();
      host.hidden = true;
      host.replaceChildren();
    }};
    get(".tc-prev").onclick = () => page(-1);
    get(".tc-next").onclick = () => page(1);
    get(".tc-open").onclick = open;
    get(".tc-close").onclick = close;
    retry.onclick = render;
    sizes.forEach(button => {
      button.onclick = () => {
        size = +button.dataset.count;
        render();
        focusMatrix();
      };
    });
    let wheel = 0, lastWheel = -Infinity;
    matrix.addEventListener("wheel", event => {
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
      event.preventDefault();
      if (event.timeStamp - lastWheel < 160) return;
      wheel += event.deltaY * (event.deltaMode ? 16 : 1);
      if (Math.abs(wheel) < 32) return;
      page(Math.sign(wheel));
      wheel = 0;
      lastWheel = event.timeStamp;
    }, {passive: false, signal});

    document.addEventListener("keydown", event => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
          event.target.closest?.('input,select,textarea,[contenteditable="true"],dialog') ||
          document.querySelector('dialog[open],[role="dialog"]:not([hidden])')) return;
      const key = event.key;
      if (!overview && key !== "Escape") return;
      const offset = {ArrowDown: Math.sqrt(size), ArrowUp: -Math.sqrt(size), ArrowLeft: -1, ArrowRight: 1};
      if (!(key in offset) && !["Enter", "Escape", "PageDown", "PageUp", "Home", "End"].includes(key)) return;
      if (key === "Enter" && event.target.closest?.("button")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (key in offset) select(selected + offset[key]);
      else if (key === "Enter") open();
      else if (key === "PageDown" || key === "PageUp") page(key === "PageDown" ? 1 : -1);
      else if (key === "Home" || key === "End") select(key === "Home" ? 0 : items.length - 1);
      else if (overview) close();
      else reopen();
    }, {capture: true, signal});
    render();
    focusMatrix();
  }

  root.TradeCharts = {draw, reading, indexAt, wheel, drag, step, zoom, stockWindow, stockGap, gapText,
    structure, grid, clearGrid, gridActive, refreshGrid, patternRule};
})(globalThis);
