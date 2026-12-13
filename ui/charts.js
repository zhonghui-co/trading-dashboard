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
  const types = [[2, "B1"], [64, "B2"], [8, "首砖"], [16, "单针"], [128, "DD"]];
  const signalText = bits => types.filter(([bit]) => bits & bit).map(([, text]) => text).join("·");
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

  function reading(data, i, indicator, mainLine) {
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
    } else if (indicator === "bbi") {
      const level = data.bbi?.[i];
      const distance = level > 0 ? (b[3] / level - 1) * 100 : null;
      value = "BBI " + fmt(level) + (num(distance) ? " " + signed(distance) + "%" : "");
    } else {
      const kdj = indicator === "kdj";
      value = (kdj ? ["k", "d", "j"] : ["dif", "dea", "hist"])
        .map(key => key.toUpperCase() + " " + fmt(data[key]?.[i], kdj ? 1 : 2)).join(" ");
    }
    return value + (mainLine === "ma" ? "" : "　白 " + fmt(b[5]) + " 黄 " + fmt(b[6]));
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
  function indexAt(canvas, event, first, last) {
    const box = canvas.getBoundingClientRect();
    const width = Math.max(1, box.width - 5 - gutter(box.width, canvas.classList.contains("tc-mini")));
    const offset = (event.clientX - box.left - 5) / width;
    return clamp(first + Math.floor(offset * (last - first + 1)), first, last);
  }

  // Expose the actual number of visible bars, including very early sessions.
  // Wheel changes never mutate the replay cutoff or the ranking interval.
  function wheel(canvas, state, move) {
    let amount = 0, axis = "", time = -Infinity;
    canvas.addEventListener("wheel", event => {
      const view = state();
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
      const unit = mode === "pan" ? 10 : 60;
      const steps = Math.trunc(amount / unit);
      if (!steps) return;
      amount %= unit;
      const anchor = indexAt(canvas, event, first, last);
      if (mode === "pan") {
        const end = clamp(last + steps, count - 1, view.total ? view.total - 1 : Infinity);
        move(span, end, anchor + end - last);
      } else {
        const size = clamp(Math.round(count * 1.2 ** clamp(steps, -5, 5)), 10, 250);
        move(size, anchor + Math.round((last - anchor + .5) * size / count - .5), anchor);
      }
    }, {passive: false});
  }

  // Keep a single focusable scrollbar while the cursor moves or a new day loads.
  const timelines = new WeakMap();
  function timeline(host, days, first, last, move) {
    if (!host || !days.length) return;
    const n = days.length, size = last - first + 1;
    const state = timelines.get(host);
    if (!state) {
      host.setAttribute("role", "slider");
      host.setAttribute("aria-label", "平移联动图窗");
      host.setAttribute("aria-valuemin", "0");
      host.tabIndex = 0;
      host.innerHTML = '<div class="tc-window"><i data-edge="left"></i><i data-edge="right"></i></div>';
      let drag;
      host.onpointerdown = event => {
        if (event.button !== 0) return;
        const {first, last, days, size, move} = timelines.get(host);
        const box = host.getBoundingClientRect(), scale = days.length / box.width;
        const at = Math.floor((event.clientX - box.left) * scale);
        const edge = event.target.dataset.edge;
        const end = edge || event.target !== host ? last : clamp(at + Math.floor(size / 2), size - 1, days.length - 1);
        drag = {x: event.clientX, days, first, end, size, scale, edge};
        host.setPointerCapture(event.pointerId);
        if (end !== last) move(size, end);
      };
      host.onpointermove = event => {
        if (!drag || !host.hasPointerCapture(event.pointerId)) return;
        const {days, first, end, size, scale, edge} = drag;
        const current = timelines.get(host);
        if (days !== current.days) return;
        const offset = Math.round((event.clientX - drag.x) * scale);
        const min = Math.min(10, days.length);
        if (edge === "left") current.move(clamp(size - offset, min, Math.min(end + 1, 250)), end);
        else if (edge === "right") {
          const next = clamp(size + offset, min, Math.min(days.length - first, 250));
          current.move(next, first + next - 1);
        } else current.move(size, clamp(end + offset, size - 1, days.length - 1));
      };
      host.onlostpointercapture = () => { drag = null; };
      host.ondblclick = () => {
        const {days, move} = timelines.get(host);
        move(100, days.length - 1);
      };
      host.onkeydown = event => {
        const {days, size, last, move} = timelines.get(host);
        const target = {ArrowLeft: last - 1, ArrowRight: last + 1, PageDown: last + size,
          PageUp: last - size, Home: size - 1, End: days.length - 1}[event.key];
        if (target === undefined) return;
        event.preventDefault();
        event.stopPropagation();
        move(size, clamp(target, size - 1, days.length - 1));
      };
    } else if (state.days === days && state.first === first && state.last === last) return;
    timelines.set(host, {days, size, first, last, move});
    host.firstElementChild.style.left = 100 * first / n + "%";
    host.firstElementChild.style.width = 100 * size / n + "%";
    const range = days[first] + " 至 " + days[last] + " · " + size + " 根";
    host.title = range + "。拖动平移，拖两端缩放，双击回到末尾 100 根";
    host.setAttribute("aria-valuemax", String(n - size));
    host.setAttribute("aria-valuenow", String(first));
    host.setAttribute("aria-valuetext", range);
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
    const n = last - first + 1;
    const x0 = 5, x1 = w - gutter(w, mini), gap = (x1 - x0) / n;
    const x = i => x0 + (i - first + 0.5) * gap;
    const inside = i => Number.isInteger(i) && i >= first && i <= last;
    const body = Math.min(16, Math.max(0.7, gap * 0.7));
    const ma = stock && options.mainLine === "ma" && options.showLines !== false;
    const flow = kind === "sector" && Array.isArray(options.flow) && !mini;
    const top = h < 72 ? 5 : mini ? 7 : ma && options.showSignals ? 27 : 13;
    const bottom = h - (h < 68 ? 4 : 18);
    const study = (stock && indicator !== "none" || flow) && h > 89;
    const bands = stock && !mini && h >= 150 ? 26 : 0;
    const studySize = flow ? Math.max(26, h * .25) :
      Math.max(30, h * (indicator === "volume" ? .21 : .27));
    const priceEnd = bottom - bands - (study ? studySize : 0);
    const traces = [];
    const values = [];
    const visible = i => OHLC(bars[i]);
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
      }
      if (!values.length) return noData(options.empty || "该区间暂无日 K");
      if (options.showLines !== false) {
        if (ma) {
          for (const [period, color] of averages)
            traces.push([i => visible(i) ? data["ma" + period]?.[i] : null, color]);
        } else if (stock) traces.push([i => bars[i]?.[5], white], [i => bars[i]?.[6], gold]);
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

    // Never invent a value for a missing market day. Lines split across gaps.
    function trace(value, color, scale, width = 1.25) {
      ctx.beginPath();
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      let prev = false;
      for (let i = first; i <= last; i++) {
        const v = value(i);
        if (!num(v)) { prev = false; continue; }
        const px = x(i), py = scale(v);
        if (prev) ctx.lineTo(px, py);
        else {
          ctx.moveTo(px, py);
          if (i === last || !num(value(i + 1))) rect(px - 1, py - 1, 2, 2, color);
        }
        prev = true;
      }
      ctx.stroke();
    }
    if (!compare && regimes) {
      for (let i = first; i <= last; i++) {
        const r = regimes[i];
        if (r === "多" || r === "空")
          rect(x(i) - gap / 2, top, gap + .1, priceEnd - top, r === "多" ? "#ff70780e" : "#43cda10d");
      }
    }
    if (Number.isInteger(from) && Number.isInteger(to) && from <= to && to >= first && from <= last) {
      const left = x(Math.max(from, first)) - gap / 2, right = x(Math.min(to, last)) + gap / 2;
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
        const i = count === 1 ? last : first + Math.round((n - 1) * j / (count - 1));
        line(x(i), top, x(i), bottom, rule, 1, [2, 4]);
        if (!inside(cursor) || Math.abs(x(i) - x(cursor)) > 48)
          tick(i, j === 0 ? "left" : j === count - 1 ? "right" : "center", ink);
      }
      if (inside(cursor)) tick(cursor, "center", white);
    }
    if (!compare) {
      for (let i = first; i <= last; i++) {
        if (!visible(i)) continue;
        const [open, high, low, close] = bars[i], px = x(i);
        const color = close >= open ? up : down;
        line(px, y(high), px, y(low), color);
        rect(px - body / 2, Math.min(y(open), y(close)), body, Math.max(1.2, Math.abs(y(close) - y(open))), color);
      }
    } else if (min <= 100 && max >= 100) {
      line(x0, y(100), x1, y(100), "#73889b", 1, [4, 3]);
    }
    for (const [value, color] of traces) trace(value, color, y, compare ? 1.8 : 1.25);
    const read = inside(cursor) ? cursor : last;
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
    if (!mini && regimes && !compare) {
      let edge = x0;
      for (let i = Math.max(first, 1); i <= last; i++) {
        const r = regimes[i];
        if (!r || !regimes[i - 1] || regimes[i - 1] === r) continue;
        const color = r === "多" ? "#fca5a5" : "#86efac";
        line(x(i), top, x(i), priceEnd, color, .85, [2, 3]);
        const px = clamp(x(i), x0 + 12, x1 - 12);
        if (top >= 12 && px - 11 >= edge) {
          label("转" + r, px, 7, color, "center");
          edge = px + 13;
        }
      }
    }
    const flags = data.flags || options.flags || options.signals;
    if (!mini && stock && options.showSignals && flags) {
      let edge = x0;
      for (let i = first; i <= last; i++) {
        if (!visible(i)) continue;
        const text = signalText(flags[i]);
        if (!text) continue;
        const color = flags[i] & 128 ? down : gold;
        const px = x(i), half = ctx.measureText(text).width / 2;
        const lx = clamp(px, x0 + half, x1 - half);
        rect(px - 1.5, top, 3, 3, color);
        if (top >= 12 && lx - half >= edge) {
          label(text, lx, 7, color, "center");
          edge = lx + half + 3;
        }
        if (cursor === i) note = shortDay(days[i]) + " 指标 " + text;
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
    // Signals stay aligned with their dates even when a different study is open.
    // A dim tick is a known non-hit, a blank slot means no applicable reading.
    if (bands) {
      const firstY = priceEnd + 13, secondY = firstY + 12;
      for (let i = first; i <= last; i++) {
        if (!visible(i)) continue;
        const state = needle(data, i);
        if (state !== null) {
          const color = state === 2 ? gold : state === 1 ? cyan : "#364653";
          rect(x(i) - body / 2, firstY - (state ? 3 : .5), body, state ? 6 : 1, color);
        }
        if (num(data.brick?.[i]) && num(data.prevBrick?.[i])) {
          const rise = data.brick[i] > data.prevBrick[i];
          rect(x(i) - body / 2, secondY - (rise ? 3 : .5), body, rise ? 6 : 1, rise ? up : "#364653");
          if (flags?.[i] & 8) rect(x(i) - body / 2, secondY - 4, body, 2, gold);
        }
      }
      const state = needle(data, read);
      label("针 " + (state === null ? "—" : state === 2 ? "选" : state === 1 ? "图" : "·"),
        x1 + 4, firstY, state === 2 ? gold : state === 1 ? cyan : ink);
      const text = brickText(data, read);
      label(text.includes("首砖") ? text : "砖 " + (text === "绿砖" ? "绿" : text),
        x1 + 4, secondY, text.startsWith("红") ? up : ink, "left", w - x1 - 5);
      const stateNote = days[read] + "　短端 " + needleValue(data.short?.[read], true) +
        "　长端 " + needleValue(data.long?.[read], false) +
        "　上砖 " + fmt(data.prevBrick?.[read]) + "　当砖 " + fmt(data.brick?.[read]) +
        "\n短端≤20，长端≥60 亮蓝，≥70 亮黄。砖值连升计红砖，金边标出首砖。";
      canvas.title = stateNote;
    }
    if (study) {
      const a = priceEnd + bands + 6;
      line(x0, a, x1, a, rule);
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
        label("量 / 手", x1 + 4, a + 6);
        if (maxVolume == null) label("缺成交量", x0, a + 8);
        else if (bottom - a > 26) {
          const peak = maxVolume > 10000 ? fmt(maxVolume / 10000, 1) + "万" : fmt(maxVolume, 0);
          label(peak, x1 + 4, a + 19, ink, "left", w - x1 - 6);
        }
      } else if (indicator === "needle") {
        const sy = v => a + (100 - v) / 120 * (bottom - a);
        let available = false;
        for (let i = first; i <= last; i++) {
          const state = needle(data, i);
          if (state === null) continue;
          available = true;
          if (state) rect(x(i) - body / 2, sy(0), body, bottom - sy(0), state === 2 ? gold : cyan);
        }
        for (const level of [20, 60, 70]) line(x0, sy(level), x1, sy(level), "#465769", 1, [2, 2]);
        trace(i => data.short?.[i], white, sy);
        trace(i => data.long?.[i], up, sy);
        label("短3 ≤20", x1 + 4, a + 5, white);
        if (bottom - a >= 42) {
          label("长21", x1 + 4, a + 17, up);
          label("图 ≥60", x1 + 4, bottom - 17, cyan);
        }
        label("选 ≥70", x1 + 4, bottom - 5, gold);
        if (!available) label("单针短长端不足", x0, a + 8);
      } else if (indicator === "brick") {
        const pairs = [];
        for (let i = first; i <= last; i++) {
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
          label(fmt(max, 1), x1 + 4, a + 5);
          label("砖值 0", x1 + 4, bottom - 5);
        }
      } else if (indicator === "bbi") {
        const values = [];
        for (let i = first; i <= last; i++) {
          if (visible(i) && num(data.bbi?.[i])) values.push(bars[i][3], data.bbi[i]);
        }
        if (!values.length) label("BBI 需 24 根同口径日 K", x0, a + 8);
        else {
          const high = Math.max(...values), low = Math.min(...values);
          const sy = v => high === low ? (a + bottom) / 2 : a + 2 + (high - v) / (high - low) * (bottom - a - 4);
          trace(i => num(data.bbi?.[i]) ? bars[i]?.[3] : null, white, sy);
          trace(i => data.bbi?.[i], gold, sy);
          label("收盘", x1 + 4, a + 5, white);
          label("BBI", x1 + 4, bottom - 5, gold);
          const close = bars[read]?.[3], bbi = data.bbi?.[read];
          if (bottom - a >= 36 && num(close) && num(bbi)) {
            label(close > bbi ? "线上" : close < bbi ? "线下" : "平线", x1 + 4, (a + bottom) / 2,
              close > bbi ? up : close < bbi ? down : ink);
          }
        }
      } else {
        const kdj = indicator === "kdj";
        const fields = kdj ? ["k", "d", "j"] : ["dif", "dea", "hist"];
        const levels = kdj ? [20, 80] : [0];
        const vals = [];
        for (const f of fields) for (let i = first; i <= last; i++) {
          if (num(data[f]?.[i])) vals.push(data[f][i]);
        }
        if (!vals.length) label(indicator.toUpperCase() + "　该区间缺指标", x0, a + 9);
        else {
          const hi = Math.max(...vals, ...levels), lo = Math.min(...vals, ...levels);
          const sy = v => a + 12 + (hi - v) / (hi - lo || 1) * (bottom - a - 14);
          for (const level of levels) {
            line(x0, sy(level), x1, sy(level), "#465769", 1, [2, 2]);
            label(String(level), x1 + 4, sy(level));
          }
          let left = x0;
          for (const [j, f] of fields.entries()) {
            const color = [white, gold, violet][j];
            if (f === "hist") {
              for (let i = first; i <= last; i++) {
                const v = data.hist?.[i];
                if (num(v)) rect(x(i) - body / 2, sy(0), body, sy(v) - sy(0), v >= 0 ? up : down);
              }
            } else trace(i => data[f]?.[i], color, sy);
            const text = (f === "hist" ? "柱" : f.toUpperCase()) + " " + fmt(data[f]?.[read], kdj ? 2 : 3);
            label(text, left, a + 6, color);
            left += ctx.measureText(text).width + 13;
          }
        }
      }
    }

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
            (stock ? " 元　量 " + fmt(b[4], 0) + " 手" : " 亿　" + shape.detail);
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
          const i = indexAt(canvas, event, first, last);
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
    currentGrid = {host, destroy() {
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
      else {
        overview = true;
        host.hidden = false;
        schedule();
        focusMatrix();
      }
    }, {capture: true, signal});
    render();
    focusMatrix();
  }

  root.TradeCharts = {draw, reading, indexAt, wheel, timeline, structure, grid, clearGrid, gridActive};
})(globalThis);
