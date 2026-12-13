// The watchlist is the stock-only view of the existing, versioned 自选 group.
(() => {
  "use strict";
  function mount(panel, api) {
    const {esc, fmt, signed, tone} = api;
    const charts = window.TradeCharts;
    const number = n => `<span class="${tone(n)}">${signed(n)}</span>`;
    const $ = text => panel.querySelector(text);
    panel.innerHTML = `
      <header class="wl-top">
        <button data-wl="back" title="返回行情（Esc）">← 回行情</button>
        <h2>自选池</h2><b class="wl-source"></b>
        <div class="wl-tabs">
          <button data-view-list="active"></button>
          <button data-view-list="missing" title="当前无报价、风险警示或简称待核的历史自选"></button>
          <button data-view-list="archived"></button>
        </div>
        <input class="wl-filter" type="search" aria-label="筛选自选" placeholder="筛选自选 · 代码 / 名称 / 行业">
        <div class="wl-picker">
          <input class="wl-add" type="search" aria-label="搜索股票加入自选" placeholder="＋ 添加股票 · 代码 / 拼音 / 名称" autocomplete="off">
          <div class="wl-options" hidden></div>
        </div>
      </header>
      <div class="wl-body">
        <section class="wl-ledger" aria-label="自选股">
          <div class="wl-grid" tabindex="0"><table><thead></thead><tbody></tbody></table>
            <div class="wl-empty"></div>
          </div>
          <div class="wl-strip"><span class="wl-summary"></span><small>↑ ↓ 选股　Enter 看 K</small></div>
        </section>
        <section class="wl-preview" aria-label="日 K 预览">
          <div class="wl-strip"><strong class="wl-security"></strong><button data-wl="open">看联动 K 线</button></div>
          <div class="wl-read"></div>
          <div class="wl-plot"><canvas tabindex="0" aria-label="自选个股日 K 线" title="← → 移动日 K · 拖动平移 · 滚轮缩放" hidden></canvas><span class="wl-placeholder"></span></div>
          <div class="wl-data"></div>
        </section>
      </div>
      <footer class="wl-strip"><span class="wl-note"></span><output data-rp-message role="status"></output></footer>`;

    const grid=$(".wl-grid"), filter=$(".wl-filter"), add=$(".wl-add"), options=$(".wl-options");
    let c, members, rows, shown, selected="", tab="active", sort="date", ascending=false;
    let entries, choices=[], choice=0, failed=false;
    const collator = new Intl.Collator("zh-CN-u-co-pinyin");
    const watched = code => members.has(code) && !members.get(code).archived;
    const canAdd = stock => stock && !stock.riskName && stock.canObserve !== false && Number.isFinite(stock.close);

    // Editing a thesis does not change the date a stock joined. Only a real
    // transition from archived to active starts a new observation period.
    function render(context, versions, readError, focus) {
      const reset = !c || c.book!==context.book || c.day!==context.day;
      if (c?.snapshot!==context.snapshot) entries=null;
      c=context;
      failed=readError;
      if (reset) {
        filter.value="";
        tab="active";
        selected="";
      }
      add.value="";
      dismiss();
      const joined = new Map();
      members = new Map();
      for (const m of versions) {
        if (!m.archived && !watched(m.code)) joined.set(m.code,m);
        members.set(m.code,m);
      }
      rows = Array.from(members, ([code,m]) => {
        const {stock,sector}=api.lookup(c,code) || {};
        const ready=!!canAdd(stock);
        const record=m.archived ? m : joined.get(code);
        const signals=stock?.signals?.filter(t=>["B1","B2","首砖","单针"].includes(t)).join(" ");
        return {
          code, display:stock?.historicalCode || code, name:stock?.name || m.name || code,
          sector:sector?.name, close:stock?.close, change:stock?.changePct,
          ret:c.interval?.stocks?.[code], excess:stock?.excess, flow:stock?.flow,
          signal:signals || "—", date:record.day, saved:record.saved, stock,
          status:m.archived ? "archived" : ready ? "active" : "missing",
          ready, reason:!stock ? "当日无报价" : stock.riskName ? "风险警示" : "简称或报价待核"
        };
      });
      for (const [name,label] of [["active","在池"],["missing","待核"],["archived","已移出"]]) {
        const b=$('[data-view-list="'+name+'"]');
        b.textContent=label+" "+rows.filter(r=>r.status===name).length;
      }
      const level=c.snapshot.level==="L1" ? "一级" : "二级";
      $(".wl-source").textContent=`${api.bookLabel(c)} · ${c.day} · 申万${level}`;
      $(".wl-note").textContent=failed ? "本机研究记录未完整载入，请刷新后核对。" :
        `区间 ${c.start} → ${c.end}　收盘价（元） · 大单净额（亿元） · 个股按复盘日前复权`;
      add.disabled=!!failed || c.snapshot.partial;
      list(focus || reset);
    }

    function list(focus=false) {
      const q=filter.value.trim().toLowerCase();
      shown=rows.filter(r=>r.status===tab && [r.name,r.display,r.sector,r.signal]
        .some(v=>v?.toLowerCase().includes(q)));
      shown.sort((a,b)=>{
        if (a[sort]==null || b[sort]==null) return Number(a[sort]==null)-Number(b[sort]==null);
        const delta=typeof a[sort]==="number" ? a[sort]-b[sort] : collator.compare(a[sort],b[sort]);
        return (ascending ? 1 : -1) * (delta || (sort==="date" ? a.saved-b.saved : 0)) || a.code.localeCompare(b.code);
      });
      const active=shown.find(r=>r.code===selected) || shown[0];
      selected=active?.code || "";
      for (const button of panel.querySelectorAll("[data-view-list]"))
        button.setAttribute("aria-pressed",String(button.dataset.viewList===tab));
      const cols=[["name","名称 / 代码"],["sector","行业"],["close","收盘"],["change","当日%"],
        ["ret","区间%"],["flow","大单亿"],["signal","定式"],["date",tab==="archived"?"移出日":"加入日"]];
      $("thead").innerHTML='<tr>'+cols.map(([key,title])=>
        `<th aria-sort="${key!==sort?"none":ascending?"ascending":"descending"}"><button data-order="${key}">${title}${key===sort ? ascending?"↑":"↓":""}</button></th>`
      ).join("")+"<th>操作</th></tr>";
      $("tbody").innerHTML=shown.map(r=>`<tr data-watch-code="${esc(r.code)}" aria-selected="${r.code===selected}">
        <td title="${esc(r.display)}　${esc(r.name)}"><b>${esc(r.name)}</b> <small>${esc(r.display.split(".")[0])}</small></td>
        <td title="${esc(r.sector)}">${esc(r.sector || "—")}</td><td>${fmt(r.close)}</td>
        <td>${number(r.change)}</td><td>${number(r.ret)}</td><td>${number(r.flow)}</td>
        <td title="${esc(r.signal)}">${esc(r.ready?r.signal:r.reason)}</td><td>${esc(r.date)}</td>
        <td><button data-wl="open"${r.ready?"":" disabled"}>看 K</button>
          <button data-wl="toggle"${failed || (tab==="archived" && !r.ready) ? " disabled":""}>${tab==="archived"?"恢复":"移出"}</button></td>
      </tr>`).join("");
      $(".wl-empty").textContent=shown.length ? "" : failed ? "研究库未完整载入" : q ? "本页没有匹配的股票" :
        tab==="active" ? "在上方搜索股票加入自选，或回到行情点「☆ 自选」。" :
        tab==="archived" ? "暂无移出记录" : "暂无待核股票";
      const up=shown.filter(r=>r.change>0).length,down=shown.filter(r=>r.change<0).length;
      $(".wl-summary").innerHTML=`显示 ${shown.length} 只　<span class="up">涨 ${up}</span>　<span class="down">跌 ${down}</span>　平 ${shown.filter(r=>r.change===0).length}`;
      if (focus) grid.focus({preventScroll:true});
      select(active);
    }

    const canvas=$("canvas"), placeholder=$(".wl-placeholder");
    let quote=null, ticket=0, first, last, cursor;
    function draw() {
      if (panel.hidden || !quote) return;
      const days=c.snapshot.days;
      const b=quote.bars[cursor];
      const gap=charts.gapText(quote.bars,days,cursor);
      $(".wl-read").textContent=days[cursor]+(gap ? "　"+gap : "")+(b ?
        `　开 ${fmt(b[0])}　高 ${fmt(b[1])}　低 ${fmt(b[2])}　收 ${fmt(b[3])}` : "　无当日记录");
      charts.draw(canvas,{kind:"stock",stock:quote,days,first,last,cursor,compact:true,indicator:"volume",mainLine:"zx"});
    }
    const view=()=>quote && !panel.hidden && {first,last,span:last-first+1,compactBars:quote.bars,days:c.snapshot.days,total:c.snapshot.days.length};
    function move(size,stop,anchor) {
      const n=Math.min(size,c.snapshot.days.length);
      last=Math.max(n-1,Math.min(stop,c.snapshot.days.length-1));
      first=last-n+1;
      cursor=Math.max(first,Math.min(anchor,last));
      draw();
    }
    charts.wheel(canvas,view,move);
    charts.drag(canvas,view,move);
    canvas.onpointermove=e=>{
      if (!view()) return;
      cursor=charts.indexAt(canvas,e,first,last,quote.bars);
      draw();
    };
    new ResizeObserver(draw).observe($(".wl-plot"));
    async function select(r) {
      const token=++ticket;
      selected=r?.code || "";
      quote=null;
      canvas.hidden=true;
      $(".wl-read").textContent="";
      $(".wl-preview button").disabled=!r?.ready;
      $(".wl-security").textContent=r ? r.name+"　"+r.display+"　"+(r.sector || "") : "个股日 K";
      $(".wl-data").innerHTML=r ? `<span>收盘 <b>${fmt(r.close)}</b></span><span>当日% ${number(r.change)}</span>
        <span>区间% ${number(r.ret)}</span><span>超额点 ${number(r.excess)}</span>
        <span>大单亿 ${number(r.flow)}</span><span>J ${fmt(r.stock?.j)}</span>
        <span>白线 ${fmt(r.stock?.white)}</span><span>黄线 ${fmt(r.stock?.yellow)}</span>
        <span class="wl-wide">定式 ${esc(r.signal)}</span>` : "";
      placeholder.textContent=!r ? "选中一只股票查看走势" : !r.ready ? r.reason : "读取日 K…";
      if (!r) return;
      $("tbody [aria-selected=true]")?.setAttribute("aria-selected","false");
      const tr=$("tbody").rows[shown.indexOf(r)];
      tr.setAttribute("aria-selected","true");
      if (tr.offsetTop < grid.scrollTop+$("thead").offsetHeight ||
          tr.offsetTop+tr.offsetHeight > grid.scrollTop+grid.clientHeight)
        grid.scrollTop=tr.offsetTop-grid.clientHeight/2;
      if (!r.ready) return;
      try {
        const x=(await api.loadCharts([r.code]))[r.code];
        if (ticket!==token || panel.hidden) return;
        if (!x) { placeholder.textContent="当日无个股日线"; return; }
        quote=x;
        last=cursor=c.snapshot.days.length-1;
        first=Math.max(0,last-99);
        placeholder.textContent="";
        canvas.hidden=false;
        draw();
      } catch (error) {
        if (ticket===token) placeholder.textContent=error.message || "读取失败";
      }
    }

    function dismiss() {
      choices=[];
      options.hidden=true;
      options.innerHTML="";
    }
    function suggest() {
      const term=add.value.trim();
      if (!term) return dismiss();
      const index=window.TerminalSearchIndex;
      if (!entries) entries=index.indexDay(c.snapshot).filter(x=>canAdd(x.stock));
      choices=index.search(entries,term).slice(0,9);
      choice=0;
      options.innerHTML=choices.map(({name,stock,code,sector},i)=>
        `<button data-add="${i}" aria-selected="${i===choice}">${esc(name)} <small>${esc(code)}</small> <small>${esc(sector.name)}</small>
          <span>${watched(stock.code)?"已自选":"＋ 自选"}</span></button>`
      ).join("") || "<p>当日无匹配的可选股票</p>";
      options.hidden=false;
    }
    function choose(i) {
      const hit=choices[i];
      if (!hit) return;
      const code=hit.stock.code;
      dismiss();
      const reveal=()=>{
        if (panel.hidden) return;
        selected=code;
        tab="active";
        add.value=filter.value="";
        grid.focus({preventScroll:true});
      };
      if (watched(code)) {
        reveal();
        list();
      } else api.setStar(code,true,reveal);
    }
    add.oninput=e=>{if (!e.isComposing) suggest();};
    add.oncompositionend=suggest;
    filter.oninput=()=>list();
    panel.addEventListener("focusout",e=>{
      if (!e.relatedTarget?.closest(".wl-picker")) dismiss();
    });
    panel.addEventListener("click",e=>{
      if (!e.target.closest(".wl-picker")) dismiss();
      const button=e.target.closest("button"), tr=e.target.closest("tr[data-watch-code]");
      const code=tr?.dataset.watchCode || selected;
      const r=shown.find(row=>row.code===code);
      if (button?.dataset.add!=null) return choose(+button.dataset.add);
      if (button?.dataset.viewList) {
        tab=button.dataset.viewList;
        filter.value="";
        return list(true);
      }
      const key=button?.dataset.order;
      if (key) {
        ascending=key===sort ? !ascending : ["name","sector","signal"].includes(key);
        sort=key;
        return list(true);
      }
      if (button?.dataset.wl==="back") return api.close();
      if (!r) return;
      if (button?.dataset.wl==="open" && r.ready) return api.locate(code);
      if (button?.dataset.wl==="toggle") {
        grid.focus({preventScroll:true});
        return api.setStar(code,tab==="archived");
      }
      if (tr) { grid.focus({preventScroll:true}); select(r); }
    });
    panel.addEventListener("keydown",e=>{
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      const step=e.key==="ArrowDown" ? 1 : e.key==="ArrowUp" ? -1 : 0;
      if (e.key==="Escape") {
        if (!options.hidden) { add.value=""; dismiss(); }
        else if (e.target===filter && filter.value) { filter.value=""; list(true); }
        else api.close();
      } else if (e.target===add && step && choices.length) {
        options.children[choice].setAttribute("aria-selected","false");
        choice=(choice+step+choices.length)%choices.length;
        options.children[choice].setAttribute("aria-selected","true");
      } else if (e.target===add && e.key==="Enter") choose(choice);
      else if (step && shown.length && e.target!==add) {
        const i=shown.findIndex(r=>r.code===selected);
        grid.focus({preventScroll:true});
        select(shown[(i+step+shown.length)%shown.length]);
      } else if (["ArrowLeft","ArrowRight"].includes(e.key) && !e.target.closest("input") && view()) {
        const dx=e.key==="ArrowRight" ? 1 : -1;
        charts.step(view(),move,cursor,dx);
      } else if (e.key==="Enter" && !e.target.closest("button")) {
        if (shown.some(r=>r.code===selected && r.ready)) api.locate(selected);
      } else if (e.key==="/" && !e.target.closest("input")) filter.select();
      else return;
      e.stopPropagation();
      e.preventDefault();
    });
    function suspend() {
      ++ticket;
      dismiss();
      quote=entries=members=rows=shown=null;
      if (c) c={book:c.book,day:c.day};
    }
    return {render,suspend};
  }
  window.TradingWatchlist={mount};
})();
