// One workspace and one dated snapshot. Switching pages keeps the overview's selection.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const host = $("overview"), body = $("ovBody"), quality = $("ovQuality");
  const model = window.OverviewModel, finite = Number.isFinite;
  const pickHost = $("ovPicks");
  let picks, board = false;
  const names = ["B1","B2","单针","首砖","白>黄","领先","cap"];
  const patterns = names.slice(0,4);
  const caption = k => ({cap:"总市值≥100亿", 领先:"领先同行"})[k] || k;
  const active = (k, current) => ' aria-pressed="' + (current === k) + '"';
  const ratio = (n,d) => finite(n) && d>0 ? n+"/"+d : "—";
  let api, e, job, context, digest, lastQuality="", pageKey="", band="all", selected="", stock="";
  let filters = [], sectorOrder="gain", sectorAsc=false, stockOrder="ret", stockAsc=false;
  let stocks=[], sectors=[], pending=false, listY=0, stockY=0;
  const signed = (value,unit="") => finite(value)
    ? '<span class="'+api.tone(value)+'">'+api.sign(value)+unit+'</span>' : "—";
  function button(key, value, label, on, title="") {
    return '<button data-ov-'+key+'="'+e(value)+'"'+(on===undefined?"":active(true,on))+
      (title?' title="'+e(title)+'"':"")+'>'+label+'</button>';
  }
  function header(list, type, order, asc) {
    return '<div class="ov-row ov-head">'+list.map(([key,label,title])=>key
      ? button(type+"-sort",key,label+(key===order?(asc?" ↑":" ↓"):""),undefined,title)
      : '<span>'+label+'</span>').join("")+'</div>';
  }
  function check() {
    const {snap,interval,mode}=context;
    const q = window.OverviewQuality.check(job,snap,interval,mode);
    const regimes = q.ok && !board ? '<span class="ov-regimes">全 A '+["volume","chips"].map(k=>{
      const trend = snap.market.regime[k];
      const state = trend==="多" ? '<b class="up">▲ 多头</b>' : trend==="空" ? '<b class="down">▼ 空头</b>' : "待核";
      return '<span title="'+e(snap.market.since[k] || "")+'">'+(k==="volume"?"量能 ":"活筹 ")+state+'</span>';
    }).join("")+'</span>' : "";
    const line = '<strong>'+e(q.headline)+'</strong>'+
      (q.detail?'<span class="ov-detail">'+e(q.detail)+'</span>':"")+
      q.checks.map(c=>'<span class="'+(c.ok?"":"ov-warn")+'">'+e(c.label)+' <b>'+e(c.value)+'</b></span>').join("")+
      regimes+button("quality","status","核验明细 ›")+
      (q.ok?button("board","toggle",board?"返回个股":"板块统计"):"")+
      (!q.ok && job?.verifiedDay ? '<a href="/#overview">返回已核验日</a>' : "");
    if (lastQuality!==line) {
      lastQuality=line;
      quality.innerHTML=line;
      quality.classList.toggle("ov-blocked",!q.ok);
    }
    if (!q.ok) {
      pickHost.hidden=true;
      picks.clear();
      body.hidden=true;
      body.replaceChildren();
      digest=null;
    }
    return q.ok;
  }
  function status(next) {
    job=next;
    if (!api || host.hidden) return;
    context=api.context();
    if (check() && !context.busy && (board ? !digest : pickHost.hidden)) refresh();
  }
  function refresh() {
    if (host.hidden) return;
    context=api.context();
    if (!check() || context.busy) return;
    pickHost.hidden = board;
    body.hidden = !board;
    if (!board) {
      picks.show(context);
      return;
    }
    const {snap,interval,mode}=context;
    const key=[snap.version,snap.day,snap.level,mode,interval.start,interval.end].join("|");
    digest=model.build(snap,interval,mode);
    const resetScroll=key!==pageKey;
    if (resetScroll) {
      const initial=!pageKey;
      pageKey=key;
      band="all";
      selected=initial && initialSector ? initialSector : "";
      stock=initial ? initialStock : "";
      listY=stockY=0;
    }
    if (!snap.trendStatus) api.loadTrends(snap);
    body.hidden=false;
    render(resetScroll,resetScroll);
  }
  const entry=new URLSearchParams(location.search);
  const initialSector=entry.get("sector"), initialStock=entry.get("code") || "";
  function marketStrip(bars) {
    const data=bars.slice(-30);
    const valid=b=>b && b.slice(0,4).every(finite);
    const series=data.filter(valid);
    if (!series.length) return "";
    const min=Math.min(...series.map(b=>b[2])), max=Math.max(...series.map(b=>b[1]));
    const y=n=>max===min ? 12 : 23-22*(n-min)/(max-min);
    const svg=data.map((bar,i)=>{
      if (!valid(bar)) return "";
      const [open, high, low, close]=bar, x=3+i*6;
      return '<path stroke="var(--'+(close>open?"up":close<open?"down":"dim")+
        ')" d="M'+x+' '+y(high)+'V'+y(low)+'"/><rect fill="var(--'+(close>open?"up":close<open?"down":"dim")+
        ')" x="'+(x-2)+'" y="'+Math.min(y(open),y(close))+'" width="4" height="'+Math.max(1,Math.abs(y(open)-y(close)))+'"/>';
    }).join("");
    return '<button class="ov-mini" title="全 A 活跃市值 · 近 '+data.length+' 个交易日，点开看 K 线" data-ov-chart="market">'+
      '<svg aria-hidden="true" viewBox="0 0 '+(6*data.length)+' 24">'+svg+'</svg>全 A 图 ›</button>';
  }
  function toolbar() {
    const {snap,mode,interval,period}=context;
    const m=digest.market, label=mode==="volume"?"量能":"活筹";
    const options=(choices,key,selected)=>'<div class="seg">'+choices.map(([v,text])=>
      button(key,v,text,v===selected)).join("")+'</div>';
    return '<div class="ov-market"><h2>全 A · '+label+'</h2><strong>'+api.fmt(m.close)+' 亿</strong>'+
      '<span>当日 '+signed(m.d1,"%")+'</span><span>区间 '+signed(m.gain,"%")+'</span>'+
      marketStrip(snap.market[mode])+
      options([["volume","量能"],["chips","活筹"]],"mode",mode)+
      options([["L1","申万一级"],["L2","二级"]],"level",snap.level)+
      '<div class="ov-dates">'+["start","end"].map((key,i)=>
        '<input type="date" aria-label="总览统计'+(i?"止":"起")+'日" min="'+snap.days[0]+'" max="'+snap.day+
        '" value="'+interval[key]+'" id="ov-'+key+'">').join(" 至 ")+button("apply","dates","应用")+'</div>'+
      options([5,20,60].map(n=>[n,n+"日"]),"period",period)+'</div>';
  }
  function guidance(s) {
    const {bands,rows}=digest;
    const group=bands.find(b=>["counter","lead","rise","resist"].includes(b.id));
    if (!group) return '当前区间没有可确认的领先行业。'+button("band","all","核对全部行业");
    const leaders=rows.filter(r=>r.band===group.id);
    const up=leaders.filter(r=>r.price>0), missing=leaders.filter(r=>!finite(r.price)).length;
    const strong=group.count+" 个行业"+group.name;
    const summary=missing ? "其中 "+missing+" 个行业缺等权涨幅" : up.length===1 ?
      (leaders.length>1?"仅":"")+e(up[0].name)+"的成分股等权上涨" :
      up.length===leaders.length ? "成分股等权涨幅均为正" : "其中 "+up.length+" 个行业的成分股等权上涨";
    const lead=strong+"，"+summary+"。";
    if (s && band===group.id) return lead+button("chart","sector","查看"+e(s.name)+" K 线 ›");
    return lead+button("band",group.id,"比较"+group.count+"个行业 ›");
  }
  const sectorCols=[
    ["name","行业"],["gain","区间活跃%","行业活跃市值区间涨幅，按所选口径"],
    ["price","股价等权%","同期可比成分股复权涨幅的等权平均"],
    ["breadth","当日上涨","当日上涨家数 / 涨跌可判家数"],
    ["trendPct","白>黄","复盘日白线高于黄线家数 / 双线可判家数"],
    ["trend5","5日变化","白线高于黄线的占比相对 5 个交易日前的变化，单位为百分点"],
    ["b1","B1","B1 命中 / 可判。点数字看该行业 B1 名单"],
    ["matches","命中","当前全部条件的交集，未选条件时为可选家数"],[null,"图"]
  ];
  const stockCols=[
    ["industryRank","名","未筛选的行业内区间涨幅名次"],["name","股票名称"],["close","收盘"],
    ["changePct","当日%"],["ret","区间%"],["excess","超额","区间复权涨幅减行业等权涨幅，百分点"],
    ["cap","总市值亿","复盘日总市值，亿元"]
  ];
  function sectorLine(s) {
    const title="区间活跃 "+api.pct(s.gain)+" · 行业等权 "+api.pct(s.price)+" · 在籍 "+s.members+" 家";
    return '<div class="ov-row" data-ov-sector="'+e(s.id)+'" aria-selected="'+(s.id===selected)+'" title="'+e(title)+'">'+
      '<span>'+e(s.name)+'</span>'+signed(s.gain)+signed(s.price)+
      '<span>'+ratio(s.up,s.valid)+'</span><span>'+ratio(s.trend,s.trendValid)+'</span>'+
      (s.trend5==null?'<span>—</span>':signed(s.trend5))+
      button("b1",s.id,ratio(s.signalCounts.B1,s.signalValid?.B1),undefined,"只看本行业 B1，保留市值条件")+
      button("matches",s.id,s.matches==null?"—":String(s.matches),undefined,s.matches==null?"当前条件暂不可判":"查看本行业符合条件的个股")+
      button("chart",s.id,"K",undefined,s.name+" · 回到行情看图")+'</div>';
  }
  function stockLine(x) {
    return '<button class="ov-row" data-ov-stock="'+e(x.code)+'" aria-selected="'+(x.code===stock)+'" title="'+
      e(x.name+" "+x.code+" · 总市值 "+window.QuoteBoard.capText(x.cap)+" · 看 K 线")+'">'+
      '<span>'+(x.industryRank||"—")+'</span><span>'+e(x.name)+api.badges(x)+'</span><span>'+api.fmt(x.close)+'</span>'+
      signed(x.changePct)+signed(x.ret)+signed(x.excess)+'<span>'+window.QuoteBoard.capText(x.cap).replace(" 亿","").replace("<","&lt;")+'</span></button>';
  }
  function stockPanel(s) {
    if (!s) return '<p class="ov-empty">当前分组没有行业</p>';
    const result=s.result;
    stocks=api.sorted(result.stocks,stockOrder,stockAsc);
    if (!stocks.some(x=>x.code===stock)) stock=stocks[0]?.code || "";
    const skipped=filters.filter(k=>result.missing[k]).map(k=>caption(k)+"缺 "+result.missing[k]+" 家");
    const controls=names.map(k=>{
      const n=result.counts[k], valid=result.valid[k];
      const count=valid?n:"—";
      const title=patterns.includes(k) ? k+" 命中 / 可判 "+ratio(n,valid)+" 家" :
        k==="领先"?"个股区间涨幅高于同行等权":k==="cap"?"按个股总市值原值判断，恰好 100 亿计入":"白线高于黄线";
      return button("filter",k,caption(k)+" <b>"+count+"</b>",filters.includes(k),title+(valid?" · 单项家数，多选取交集":" · 暂不可判"));
    }).join("");
    const beforeCap=filters.includes("cap")?result.before.cap:null;
    const unknown=result.unknown;
    const empty=unknown.length ? unknown.map(caption).join("、")+" 暂不可判。"+button("clear","all","清除筛选") :
      beforeCap>0 ? "市值筛选前 "+beforeCap+" 家，达标 0 家。"+button("filter","cap","看这 "+beforeCap+" 家") :
      "没有符合当前交集的股票。"+button("clear","all","清除筛选");
    const ahead=stocks.filter(x=>x.excess>0).length;
    return '<div class="ov-title"><h2>'+e(s.name)+'</h2><span>可选 '+s.eligible.length+' 家</span>'+
      '<span>等权 '+signed(s.price,"%")+'</span><strong>'+(unknown.length?"暂不可判":"命中 "+stocks.length+" 家")+'</strong>'+
      button("chart","sector","带回行情 ›")+'</div>'+
      '<div class="ov-filter">'+button("clear","all","全部",!filters.length)+controls+'</div>'+
      '<div class="ov-grid" id="ovStocks" tabindex="0" aria-label="选中行业个股，上下键选择，回车看图">'+
      header(stockCols,"stock",stockOrder,stockAsc)+(stocks.map(stockLine).join("")||'<p class="ov-empty">'+empty+'</p>')+
      '</div><div class="ov-foot">'+(beforeCap!==null?"市值筛选前 "+beforeCap+" 家 · ":"")+
      '领先同行 '+ratio(ahead,stocks.filter(x=>finite(x.excess)).length)+
      (skipped.length?" · "+skipped.join("，"):"")+'<span>点股名看图 · ↑ ↓ 翻股</span></div>';
  }
  function render(resetLeft=false,resetRight=false) {
    if (!digest || body.hidden) return;
    const focus=document.activeElement?.id;
    const left=$("ovSectors"), right=$("ovStocks");
    listY=resetLeft?0:left?.scrollTop??listY;
    stockY=resetRight?0:right?.scrollTop??stockY;
    const {rows,bands}=digest;
    if (!bands.some(b=>b.id===band)) band="all";
    sectors=api.sorted(rows.filter(s=>band==="all" || s.band===band).map(s=>{
      const result=model.screen(s,filters);
      return {...s, result, matches:result.unknown.length?null:result.stocks.length};
    }),sectorOrder,sectorAsc);
    const s=sectors.find(r=>r.id===selected)||sectors[0];
    selected=s?.id || "";
    const valid=sectors.reduce((n,r)=>n+r.eligible.length,0);
    const known=sectors.filter(r=>finite(r.matches));
    const matches=known.length?known.reduce((n,r)=>n+r.matches,0)+" 家":"—";
    const uncertain=known.length===sectors.length?"":" · "+(sectors.length-known.length)+" 行业暂不可判";
    const table='<section class="ov-industries"><div class="ov-bands">'+bands.map(b=>
      button("band",b.id,e(b.name)+" <b>"+b.count+"</b>",band===b.id)).join("")+'</div>'+
      '<div class="ov-grid" id="ovSectors" tabindex="0" aria-label="行业分组，上下键选行业，回车看图">'+
      header(sectorCols,"sector",sectorOrder,sectorAsc)+sectors.map(sectorLine).join("")+
      '</div><div class="ov-foot">本组 '+sectors.length+' 个行业 · 可选 '+valid+' 家 · 命中 '+matches+uncertain+
      (context.snap.trendError?button("retry","trends","双线数据重试"):"")+'<span>点行业看成分 · 点 K 看图</span></div></section>';
    if (!$("ovToolbar")) body.innerHTML='<div id="ovToolbar"></div><div id="ovHint"></div><div id="ovTables"></div>';
    const toolbarKey=pageKey+"|"+context.period;
    if ($("ovToolbar").dataset.key!==toolbarKey) {
      $("ovToolbar").innerHTML=toolbar();
      $("ovToolbar").dataset.key=toolbarKey;
    }
    $("ovHint").innerHTML='<b>先看强势板块</b>'+guidance(s);
    if (s && filters.length && !filters.includes("领先") && s.matches && finite(s.price)) {
      const comparable=s.result.stocks.filter(x=>finite(x.excess));
      if (comparable.length) {
        const count=comparable.filter(x=>x.excess>0).length;
        $("ovHint").insertAdjacentHTML("beforeend",'<span class="ov-compare">'+e(s.name)+" · "+comparable.length+" 家可比，"+count+" 家跑赢同行 "+
          button("filter","领先","仅看领先")+"</span>");
      }
    }
    $("ovTables").innerHTML=table+'<section class="ov-members">'+stockPanel(s)+'</section>';
    $("ovSectors").scrollTop=listY;
    if ($("ovStocks")) $("ovStocks").scrollTop=stockY;
    if (["ovSectors","ovStocks"].includes(focus)) $(focus)?.focus({preventScroll:true});
  }
  function openChart(id=selected, code="", market=false) {
    if (!digest || pending || api.context().busy) return;
    api.openChart({sectorId:id, code, market, filters:[...filters], order:stockOrder, asc:stockAsc});
  }
  async function action(event) {
    const d=event.target.closest("button,a")?.dataset || {};
    if (d.ovQuality) return $("stage").click();
    if (d.ovBoard && !pending && !api.context().busy) {
      board = !board;
      refresh();
      return;
    }
    if (!board) return;
    if (!digest || pending || api.context().busy) return;
    const id=event.target.closest("[data-ov-sector]")?.dataset.ovSector;
    if (d.ovApply || d.ovPeriod) {
      const {days}=context.snap;
      const a=$("ov-start").value,b=$("ov-end").value;
      if (!d.ovPeriod && (!days.includes(a) || !days.includes(b) || a>b)) {
        $("ov-start").value=context.interval.start;
        $("ov-end").value=context.interval.end;
        $("ovHint").textContent="请选择已载入的交易日，并确保起日不晚于止日。已恢复原区间。"; return;
      }
      pending=body.inert=true;
      try { await (d.ovPeriod?api.setPeriod(+d.ovPeriod):api.range(a,b)); }
      finally {
        pending=false;
        body.inert=$("desk").inert;
        if ($("ov-start")) {
          $("ov-start").value=api.context().interval.start;
          $("ov-end").value=api.context().interval.end;
        }
      }
    } else if (d.ovMode) api.changeMode(d.ovMode);
    else if (d.ovLevel) api.changeLevel(d.ovLevel);
    else if (d.ovRetry) {
      delete context.snap.trendStatus;
      delete context.snap.trendError;
      api.loadTrends(context.snap);
    } else if (d.ovBand) {
      band=d.ovBand; selected=stock=""; render(true,true);
    } else if (d.ovSectorSort) {
      sectorAsc=d.ovSectorSort===sectorOrder?!sectorAsc:d.ovSectorSort==="name";
      sectorOrder=d.ovSectorSort; render(true);
    } else if (d.ovStockSort) {
      stockAsc=d.ovStockSort===stockOrder?!stockAsc:["name","industryRank"].includes(d.ovStockSort);
      stockOrder=d.ovStockSort; render(false,true);
    } else if (d.ovStock || d.ovChart) {
      if (id && selected!==id) {selected=id;stock="";render(false,true);}
      if (d.ovStock) stock=d.ovStock;
      openChart(selected,stock,d.ovChart==="market");
    } else if (d.ovFilter || d.ovClear || id) {
      if (d.ovFilter) filters=filters.includes(d.ovFilter)?filters.filter(k=>k!==d.ovFilter):[...filters,d.ovFilter];
      if (d.ovClear) filters=[];
      if (id) selected=id;
      if (d.ovB1) filters=["B1",...filters.filter(k=>k==="cap")];
      stock=""; render(false,true);
      $(id?"ovSectors":"ovStocks")?.focus({preventScroll:true});
    }
  }
  function keyboard(event) {
    if (pending || api.context().busy || !digest || !["ovStocks","ovSectors"].includes(event.target.id)) return;
    const right=event.target.id==="ovStocks", list=right?stocks:sectors;
    if (!list.length || !["ArrowDown","ArrowUp","Enter"].includes(event.key)) return;
    event.preventDefault();
    if (event.key==="Enter") return openChart(selected,stock);
    const i=list.findIndex(r=>right?r.code===stock:r.id===selected);
    const next=list[Math.max(0,Math.min(list.length-1,i+(event.key==="ArrowDown"?1:-1)))];
    if (right) stock=next.code;
    else {selected=next.id; stock="";}
    render(false,!right);
    const area=$(event.target.id);
    area.focus({preventScroll:true});
    area.querySelector('[aria-selected=true]')?.scrollIntoView({block:"nearest"});
  }
  function init(options) {
    api=options;e=api.escape;
    picks=window.createOverviewStocks(api);
    host.addEventListener("click",action);
    host.addEventListener("keydown",keyboard);
    new MutationObserver(()=>{
      body.inert=pending || $("desk").inert;
      pickHost.inert=$("desk").inert;
    }).observe($("desk"),{attributeFilter:["inert"]});
  }
  window.MarketOverview={init,status,refresh,showingStocks:()=>!host.hidden && !board,
    selected:()=>picks.selected(),locate:d=>picks.locate(d)};
})();
