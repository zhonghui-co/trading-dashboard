(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const peek = $("peek"), panel = $("bodyPeek");
  const safe = value => {
    const node = document.createElement("span");
    node.textContent = value || "—";
    return node.innerHTML;
  };
  const day = () => $("day").value;
  const code = () => $("stockCode").textContent;
  const field = id => safe($(id).textContent);
  const symbol = () => field("stockName")+"　"+field("stockCode");
  const owner = () => '显示日 '+safe(day())+'　·　原生历史　·　练习演示';
  const row = (label,value) => '<div class="fact"><span>'+label+'</span><b>'+value+'</b></div>';
  let fromList;
  function show(title, html, style="") {
    peek.querySelector("strong").textContent=title;
    peek.className=style;
    panel.innerHTML=html;
    if (!peek.open) peek.showModal();
  }
  const close=()=>peek.close();
  $("closePeek").onclick=close;
  peek.onclick=e=>{
    const r=peek.getBoundingClientRect();
    if(e.target===peek && (e.clientY<r.top || e.clientX<r.left || e.clientY>r.bottom || e.clientX>r.right))close();
  };
  document.addEventListener("focusin",e=>{
    if(e.target.closest("#members,#sectorList")) fromList=e.target.closest("#members,#sectorList");
  });
  peek.onclose=()=>{if(fromList?.isConnected && !document.querySelector("dialog[open]"))fromList.focus({preventScroll:true});};
  const target = "2026-12-07", previous="2026-12-04";
  const steps = {
    funds: ["数据未齐","资金 4,916/5,221","模拟资金到齐"],
    benchmark: ["数据未齐","缺基准 1 项","模拟基准补齐"],
    checking: ["核验中","已核对 4/6 项","模拟核验通过"],
    failed: ["核验未通过","图表不一致","模拟修复并重试"],
    ready: ["已通过核验","切至最新","切至 12-07"]
  };
  let step;
  function updateHeader() {
    if (!steps[step]) return;
    const ready = step==="ready", active = day()===target;
    $("stage").className=ready ? "ready" : "";
    $("stage").innerHTML='<b>'+(ready?'✓':'⚠')+' 12-07 '+steps[step][0]+'</b><span>'+(active?'查看明细':steps[step][1])+' ▾</span>';
    $("dateJump").textContent=day() && day() < (ready ? target:previous) ? "复盘" : "当前显示";
  }
  function progress() {
    if(!steps[step])return;
    const ready=step==="ready", checking=step==="checking", funds=step==="funds", failed=step==="failed";
    const missing=funds || step==="benchmark";
    const data=[
      ["大单资金",funds?"4,916 / 5,221":"5,221 / 5,221",funds?"缺 305 只":"已收齐"],
      ["申万一级基准",missing?"30 / 31":"31 / 31",missing?"缺 1 项":"已收齐"],
      ["个股报价","5,221 / 5,221","另 3 只停牌"],
      ["复权因子","5,221 / 5,221","已收齐"],
      ["行业成分","131 / 131","已收齐"],
      ["指标与图表",ready?"核对通过":failed?"与日线不一致":checking?"核验中":"等待核验",ready?"完成":"未发布"]
    ].sort((a,b)=>Number(b[2].startsWith("缺"))-Number(a[2].startsWith("缺")));
    const status=ready?"核验通过":failed?"核验未通过":checking?"核验中 · 4/6 项":"数据未齐";
    show(target+"　"+status,
      '<div class="explain '+(ready?"pass":"")+'">'+(ready?"新日可以查看。切换前保留当前复盘位置。":"当日分析未开放。继续显示 "+safe(day()||previous)+" 的图表和榜单。")+'</div>'+
      '<table><thead><tr><th>项目</th><th>实收 / 应收</th><th>状态</th></tr></thead><tbody>'+
      data.map(([n,c,s])=>'<tr class="'+(s.startsWith("缺")?"wait":"")+'"><td>'+n+'</td><td>'+c+'</td><td>'+s+'</td></tr>').join("")+
      '</tbody></table><p class="hint">演示进度 · 不连接行情源。'+(missing?"上次检查 17:00，下次重试 17:05。":"此处核验结果仅用于交互走查。")+'</p>'+
      '<div class="actions"><button data-back>返回行情</button>' + (checking?'<button id="fail">模拟核验失败</button>':'') + (ready&&day()===target ? '' : '<button id="step" class="primary">'+steps[step][2]+'</button>')+'</div>',"progress");
    const advance=async event=>{
      if(ready){
        const params=new URLSearchParams({feed:"native",day:target,code:code(),mode:new URLSearchParams(location.search).get("mode") || "volume"});
        location.assign("/?"+params);
        return;
      }
      $("step").disabled=true;
      if ($("fail")) $("fail").disabled=true;
      try {
        const action=event.target.id==="fail" ? "fail":"next";
        const response=await fetch("/demo/"+action,{method:"POST"});
        if(!response.ok)throw Error("preview");
        step=(await response.json()).stage;
        updateHeader();progress();
      } catch { $("step").textContent="服务已断开"; }
    };
    if($("step"))$("step").onclick=advance;
    if($("fail"))$("fail").onclick=advance;
  }
  $("stage").onclick=progress;
  fetch("/demo/stage").then(r=>r.json()).then(data=>{ step=data.stage;updateHeader(); });
  new MutationObserver(updateHeader).observe($("marketTape"),{childList:true});
  $("reset").onclick=async()=>{
    await fetch("/demo/reset",{method:"POST"});
    location.assign("/?feed=native&code=000158.SZ");
  };
  let back = '<div class="actions"><button class="primary" data-back>返回原行情　Esc</button></div>';
  function help(){
    show("使用帮助 · 行情终端",
    '<h3>固定市场回落区间，再逐只翻股</h3><ol><li>移到全 A 回落起点，按 <kbd>P</kbd> 钉住。</li><li>移到结束日，点图下方「钉点→光标」。</li><li>点行业，再选一只股票，用 <kbd>↑ ↓</kbd> 连翻。</li></ol>'+
    '<p>先看全 A 的多空区间。同一段时间，多头看同行业谁先走强，空头看谁逆势走强。跌得少和逆势上涨分开看。</p>'+
    row("全市场搜索","⌘ K / Ctrl K　代码、首字母、名称")+row("当前列表内查找","/")+row("锁定参照日 / 多图","P / G")+row("相邻 K 线 / 关闭浮层","← → / Esc")+
    '<p class="hint">区间决定榜单名次。移动十字线查看那一天，图窗只控制可见范围。样稿中点击顶部进度可模拟数据从未齐到通过。</p>'+back);
  }
  $("help").onclick=help;
  document.addEventListener("keydown",e=>{
    if(e.key==="?"&&!e.isComposing&&!e.ctrlKey&&!e.metaKey&&!e.target.closest("input,select,textarea,[contenteditable]")&&!document.querySelector("dialog[open]")){
      e.preventDefault();help();
    }
  });
  const views={
    research:["机会研究","沿用当前显示日和区间，可以接着核对同行业股票的强弱。"],
    cases:["交易卡","本次只查看建卡会带入的标的和图表范围，未创建交易卡。"],
    review:["复盘归因","样稿未接入成交账本。回到行情保留原来的图窗、筛选与列表位置。"],
    journal:["每日决策簿","按当日记录市场判断与等待条件。样稿不读写日记。"],
    chart:["专业图表","正式工具提供更多技术指标和原工作台功能。"],
    legacy:["v6 / 资金","旧版归档单独查看。切换之前先核对行业范围与统计口径。"]
  };
  function view(key){
    const [title,copy]=views[key];
    show(title+' · 导航预览','<p class="hint">'+owner()+'</p><h3>'+symbol()+'</h3>'+
      row('所属行业',field("sectorName"))+row('统计区间',safe($("start").value)+' → '+safe($("end").value))+
      row('筛选范围',field("memberTitle"))+row('图窗',field("viewRange"))+row('参照',field("pin"))+
      '<p>'+copy+'</p>'+back);
  }
  document.querySelectorAll(".routes a").forEach(link=>link.onclick=e=>{e.preventDefault();view(link.dataset.view);});
  $("home").onclick=()=>{ if(peek.open) close(); else $("members").focus({preventScroll:true}); };
  $("tools").onclick=()=>show("工具",'<div class="toolList"><button data-opt="journal">每日决策簿<span>当日判断</span></button><button data-opt="chart">专业图表<span>技术指标</span></button><button data-opt="legacy">v6 / 资金<span>旧版口径</span></button><a href="/journal#library" target="_blank" rel="noopener">课程与规则<span>打开课程库 ↗</span></a></div>',"tools");
  panel.onclick=e=>{
    if (e.target.closest("[data-back]")) close();
    const key=e.target.closest("[data-opt]")?.dataset.opt;
    if(key)view(key);
  };
  document.addEventListener("click",e=>{
    if(e.target.closest("#makeCase,#noteToCase,[data-rp=case]")){
      e.preventDefault();e.stopImmediatePropagation();
      if(document.querySelector("dialog[open]")) document.querySelector("dialog[open]").close();
      view("cases");
    }
  },true);
})();
