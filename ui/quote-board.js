// As-of cross sections are independent of the selected stock and of the chart viewport.
(function(root) {
  "use strict";
  const finite = Number.isFinite;
  const fmt = (v, n=2) => finite(v) ? v.toFixed(n) : "—";
  const pct = n => finite(n) ? fmt(n)+"%" : "—";
  function capText(cap) {
    if (!finite(cap)) return "待核";
    const value=fmt(cap);
    return (cap<100 && value==="100.00" ? "<" : "")+value+" 亿";
  }
  const point = d => d?.trendValid > 0 && finite(d.trend) ? 100*d.trend/d.trendValid : null;
  const share = (hits,total) => total>0 && finite(hits) ? 100*hits/total : null;
  const ratio = (hits,total) => total>0 && finite(hits) ? hits+"/"+total : "—";
  const describe = d => d ? d.day+"　"+ratio(d.trend,d.trendValid)+" 家　"+pct(point(d)) : "历史不足";
  const periods = [5,20];
  function movement(series, n) {
    const now=point(series.at(-1)), then=point(series.at(-1-n));
    return finite(now) && finite(then) ? now-then : null;
  }
  function parseTrends(data,snapshot,feed) {
    const dates=data.days;
    if (data.day!==snapshot.day || data.level!==snapshot.level || data.feed!==feed ||
        data.version!==snapshot.version || !Array.isArray(dates) || !dates.length || dates.length>21 ||
        dates.join()!==snapshot.days.slice(-dates.length).join() || !data.sectors)
      throw Error("上升分布和当前日期、层级或行情版本不符");
    const series=snapshot.sectors.map(s=>{
      const rows=data.sectors[s.id] ?? dates.map(day=>({day}));
      if (rows.length!==dates.length || rows.some((d,i)=>d?.day!==dates[i])) throw Error("上升分布交易日不连续");
      return rows;
    });
    snapshot.sectors.forEach((s,i)=>{
      s.trendSeries=series[i];
      for (const n of periods) s["trend"+n]=movement(series[i],n);
    });
  }
  function spark(rows, large=false) {
    const data=rows.slice(-20).map(point);
    const range=data.filter(finite);
    if (!range.length) return "—";
    const lo=large ? Math.max(0, Math.min(...range)-1) : 0;
    const hi=large ? Math.min(100, Math.max(...range)+1) : 100;
    const w=large?313:64,h=large?58:17;
    let line="", dots="",on=false;
    for (const [i,v] of data.entries()) {
      if (!finite(v)) {on=false;continue;}
      const x=(2+(19-data.length+1+i)*(w-4)/19).toFixed(2);
      const y=(h-2-(v-lo)/(hi-lo)*(h-4)).toFixed(2);
      line+=(on?"L":"M")+x+","+y;
      if (large || !on || !finite(data[i+1])) dots+='<circle cx="'+x+'" cy="'+y+'" r="'+(large?2:1.35)+'"/>';
      on=true;
    }
    return '<svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none" aria-hidden="true"><path d="'+line+'" fill="none" stroke="currentColor" stroke-width="1.35" vector-effect="non-scaling-stroke"/>'+dots+'</svg>';
  }
  function mountPreview(list,getSector,esc) {
    const tip=document.createElement("aside");
    tip.className="trend-preview"; tip.hidden=true;
    document.body.append(tip);
    let target;
    const hide=()=>{target=null;tip.hidden=true;};
    list.addEventListener("pointerover",ev=>{
      const bar=ev.target.closest("[data-trend-preview]");
      if (!bar) return hide();
      if (bar===target) return;
      const s=getSector(bar.closest("[data-sector]").dataset.sector);
      const rows=s?.trendSeries?.slice(-20);
      if (!rows?.some(d=>finite(point(d)))) return hide();
      target=bar;
      tip.innerHTML='<b>'+esc(s.name)+' · 白线高于黄线占比</b><small>局部放大 · 从左到右</small>'+
        spark(rows,true)+'<div>'+rows.map(d=>'<span><time>'+esc(d.day.slice(5))+'</time><i>'+
          ratio(d.trend,d.trendValid)+'</i><strong>'+pct(point(d))+'</strong></span>').join("")+'</div>';
      tip.hidden=false;
      const box=bar.getBoundingClientRect();
      tip.style.left=Math.max(4,Math.min(innerWidth-tip.offsetWidth-5,box.right+7))+"px";
      tip.style.top=Math.max(4,Math.min(innerHeight-tip.offsetHeight-5,box.top-48))+"px";
    });
    list.addEventListener("pointerleave",hide);
    list.addEventListener("scroll",hide);
    list.addEventListener("click",hide);
    document.addEventListener("keydown",hide);
    window.addEventListener("resize",hide);
    new MutationObserver(hide).observe(list,{childList:true});
  }
  function help({day,prev,start,end,mode,legacy}) {
    const period=start+" → "+end, active=mode+"活跃市值";
    const delta=n=>"复盘日 "+day+" 的白>黄占比减 "+n+" 个交易日前占比，单位为百分点。点表头按变化排序";
    return {
      d1:day+" · 行业"+active+"收盘相对上一交易日 "+prev+" 收盘的涨跌幅",
      gain:period+" · 行业"+active+"收盘涨跌幅，按统计起止日计算",
      price:period+" · 取 "+day+" 在籍且起止日股价可比的成分，复权涨跌幅逐只等权平均",
      trend:day+" · 白线高于黄线家数 / 知行双线可判家数。点数字看可列名单",
      trendPct:day+" · 白线高于黄线的家数占知行双线可判家数的百分比",
      trend5:delta(5),trend20:delta(20),
      mf:day+" · "+(legacy?"v6-flow 原榜大单净额":"行业内逐股汇总大单和特大单买入额减卖出额")+"，单位亿元",
      mf5:day+" · "+(legacy?"v6-flow 原榜五日累计":"按复盘日行业归属，限连续五个交易日资金齐全的股票，合计五日大单和特大单净额")+"，单位亿元",
      active:day+" · 行业量能活跃市值收盘减前一交易日收盘，单位亿元。切换到活筹时仍按量能计算",
      inflow:day+" · 大单和特大单净额为正的家数 / 有资金记录的家数",
      breadth:day+" · 当日收盘高于昨收的家数 / 当天可判涨跌家数。按比例排序",
      periodUp:period+" · 区间复权股价上涨家数 / 起止两日价格可比的家数。按比例排序",
      top:day+" · 正净流入金额前三只之和 / 所有净流入为正的金额之和。缺报或无正净流入时不算比例",
      members:day+" · 行业在籍成分总数，含无报价和风险警示股。定式命中率按各自可判断的家数计算",
    };
  }
  function explain(s,k,ctx) {
    const {day,prev,mode,modeLabel,start,end,interval,legacy}=ctx;
    const pair=(a,b)=>fmt(a)+" → "+fmt(b);
    const total=s.stocks.length;
    switch(k) {
      case "gain": case "d1": {
        const daily=k==="d1";
        return (daily?prev:start)+" → "+(daily?day:end)+" · "+modeLabel+"活跃市值收盘（亿元）\n"+
          pair(s[mode]?.[daily?ctx.today-1:ctx.from]?.[3],s[mode]?.[daily?ctx.today:ctx.to]?.[3])+"　"+pct(s[k]);
      }
      case "price": {
        const coverage=interval.coverage[s.id];
        return start+" → "+end+" · 等权股价 "+pct(s.price)+"\n复盘日在籍 "+(coverage?.members??"—")+" 家，起止股价可比 "+(coverage?.valid??"—")+" 家，各股复权涨跌幅等权平均";
      }
      case "trendPct": return day+" · 白线高于黄线 "+ratio(s.trend,s.trendValid)+" 家　"+pct(s.trendPct);
      case "trend5": case "trend20": {
        const n=Number(k.slice(5)),rows=s.trendSeries||[];
        return "白>黄占比 · "+n+" 个交易日变化 "+(finite(s[k])?fmt(s[k])+" 个百分点":"—")+"\n"+
          describe(rows.at(-n-1))+"\n"+describe(rows.at(-1));
      }
      case "top": {
        const values=s.stocks.map(x=>x.flow).filter(v=>v>0).sort((a,b)=>b-a);
        const sum=vs=>vs.reduce((a,b)=>a+b,0);
        return day+" · 前三净流入占比 "+pct(s.top)+"\n"+(s.flowIncomplete || !total ?
          "资金覆盖 "+ratio(s.flowCount,total)+"，缺报不计算" : !values.length ? "无正净流入，净流出请查资金榜" :
          "前三只合计 "+fmt(sum(values.slice(0,3)))+" 亿 / "+values.length+" 家正净流入合计 "+fmt(sum(values))+" 亿");
      }
      case "active": return prev+" → "+day+" · 固定按量能活跃市值收盘计算（亿元）\n"+
        (legacy?"v6-flow 原榜量能日增 "+fmt(s.active):pair(s.volume?.at(-2)?.[3],s.volume?.at(-1)?.[3])+"　相减 "+fmt(s.active));
      case "mf": case "mf5": {
        const five=k==="mf5",count=five?s.flow5Count:s.flowCount;
        return day+" · "+(five?"5 日":"当日")+"大单净额 "+fmt(s[k])+" 亿元\n"+(legacy?"v6-flow 原榜，五日累计沿用原值":
          "大单与特大单买入减卖出，"+(five?"连续五日完整 ":"当日覆盖 ")+ratio(count,total)+" 家"+
          (count!=null && count<total?"，缺 "+(total-count)+" 家":""));
      }
      default: return "";
    }
  }
  // Only called for an empty intersection. Test each proposed relaxation
  // against ALL remaining constraints, including any search and market-cap gate.
  function emptySelection(base, steps) {
    let rows = base;
    const trace = [];
    for (const step of steps) {
      const before = rows;
      rows = before.filter(step.test);
      trace.push((trace.length ? "其中" : "") + step.label + " " + rows.length + " 家");
      if (!rows.length) {
        if (step.cap) {
          const missing = before.filter(x => !finite(x.cap)).length;
          const below = before.length - missing;
          if (below) trace.push("低于百亿 " + below + " 家");
          if (missing) trace.push("缺市值 " + missing + " 家");
        }
        break;
      }
    }
    const reason = trace.join(" → ") + "。";
    const keepCap = steps.some(s => s.cap);
    for (const step of [...steps].reverse()) {
      const count = base.filter(x => steps.every(s => s === step || s.test(x))).length;
      if (!count) continue;
      const action = step.cap ? "取消「≥100亿」" : step.search ? "清空搜索" : "移除「" + step.label + "」";
      return reason + (keepCap && !step.cap ? "保留百亿，" : "") + action + "可看 " + count + " 家。";
    }
    return reason + "仅取消一个条件仍无匹配。";
  }
  const api={movement,share,capText,parseTrends,spark,mountPreview,help,explain,emptySelection};
  if (typeof module==="object") module.exports=api;
  else root.QuoteBoard=api;
})(globalThis);
