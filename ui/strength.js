// One manually bounded comparison, pinned to the same release as the three charts.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const dialog=$("strengthDialog"), pivot=$("strengthPivot"), cross=$("strengthAll");
  const gates=[...dialog.querySelectorAll("[data-gate]")];
  const fmt=(v, suffix="%")=>Number.isFinite(v)?(v>0?"+":"")+v.toFixed(2)+suffix:"—";
  const escape=value=>String(value??"").replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const signed=(v,unit)=>'<span class="'+(v>0?"up":v<0?"down":"")+'">'+fmt(v,unit)+'</span>';
  const pressed=(el,value)=>el.setAttribute("aria-pressed", String(value));
  const flags=()=>gates.filter(el=>el.getAttribute("aria-pressed")==="true").map(el=>el.dataset.gate);
  const scopeKey=ctx=>[ctx.feed,ctx.level||"L2",ctx.version,ctx.book,ctx.day,ctx.mode,ctx.start,ctx.end].join("|");
  const order=(rows,field)=>rows.sort((a,b)=>{
    const x=a[field],y=b[field];
    if(x==null||y==null) return Number(x==null)-Number(y==null);
    return (field==="rank"?x-y:y-x) || (a.id||a.code).localeCompare(b.id||b.code);
  });
  let api, current, apply, ctx, result, request=0, activeBand="all", industry="", code="";
  let shownSectors=[], shownStocks=[];
  const stockFor=x=>ctx.byCode.get(x.code);
  const note=(msg,isError=false)=>{
    $("strengthNotice").textContent=msg;
    $("strengthNotice").dataset.error=String(isError);
  };
  const empty=msg=>'<p class="unavailable">'+msg+'</p>';
  function table(columns,rows) {
    return "<table><thead><tr>"+columns.map(x=>"<th>"+x+"</th>").join("")+"</tr></thead><tbody>"+rows.join("")+"</tbody></table>";
  }
  function gatesFor(value) {
    for(const button of gates) pressed(button,value.includes(button.dataset.gate));
  }
  function splitText(rows,other) {
    if (!result.pivot) return "";
    return rows.map((v,i)=>signed(v)+" / "+signed(other[i])).join("　后段 ");
  }
  function mark(id,key,value) {
    const container=$(id);
    const old=container.querySelector('[aria-selected=true]');
    if(old) old.setAttribute("aria-selected","false");
    const row=container.querySelector("[data-"+key+'="'+CSS.escape(value)+'"]');
    if(!row)return;
    row.setAttribute("aria-selected","true");
    const box=container.getBoundingClientRect(), r=row.getBoundingClientRect();
    const top=box.top+container.querySelector("thead").offsetHeight;
    if(r.top<top) container.scrollTop+=r.top-top;
    else if(r.bottom>box.bottom)container.scrollTop+=r.bottom-box.bottom;
  }
  function presentChoice() {
    const picked=shownStocks.find(x=>x.code===code);
    $("strengthApply").disabled=!picked;
    $("strengthApply").textContent=picked?"带回行情 · "+shownStocks.length+" 只":"带回行情";
    const sector=cross.checked && picked?picked.group:shownSectors.find(x=>x.id===industry);
    $("strengthCompare").innerHTML=!sector?"无可比行业":escape(sector.name)+" · "+sector.label+"　"+
      (result.pivot?"行业 / 全 A　前段 "+splitText(sector.legs,result.legs):
        "行业 "+signed(sector.gain)+"　全 A "+signed(result.market)+"　超额 "+signed(sector.advantage," 点"));
    $("strengthPrice").innerHTML=!picked?"未选中个股":escape(stockFor(picked).name)+" · "+escape(picked.group.name)+"　"+
      (result.pivot?"股价 / 同行　前段 "+splitText(picked.legs,picked.group.prices):
        "股价 "+signed(picked.stock)+"　同行 "+signed(picked.group.benchmark)+"　超额 "+signed(picked.excess," 点"));
    mark("strengthStocks","candidate",code);
    mark("strengthSectors","industry",sector?.id||"");
  }
  function stocks() {
    if(!result)return;
    const selected=shownSectors.find(x=>x.id===industry);
    const groups=cross.checked?shownSectors:selected?[selected]:[];
    const check=flags();
    const all=groups.flatMap(group=>group.stocks.map(x=>({...x,group,flow:stockFor(x)?.flow})));
    shownStocks=order(all.filter(x=>stockFor(x)&&check.every(key=>x.flags.includes(key))),$("strengthStockOrder").value);
    if(!shownStocks.some(x=>x.code===code))code=shownStocks[0]?.code||"";
    $("strengthScope").textContent=cross.checked?"跨行业候选":selected?.name||"同行成分";
    $("strengthStockCount").textContent=shownStocks.length+" / "+all.length+" 只";
    const list=$("strengthStocks");
    list.innerHTML=shownStocks.length?table(["个股 / 代码",cross.checked?"所属行业":"定式","原名次","股价%","超额点","白＞黄","净额亿"],
      shownStocks.map(x=>{
        const stock=stockFor(x);
        const quality=Number.isFinite(stock.white)&&Number.isFinite(stock.yellow);
        return '<tr aria-selected="false" data-candidate="'+escape(x.code)+'"><td>'+escape(stock.name)+
          '<small>'+escape((stock.historicalCode||x.code).split(".")[0])+'</small></td><td>'+
          escape(cross.checked?x.group.name:stock.signals.join(" · ")||"—")+'</td><td>'+x.rank+
          '</td><td>'+signed(x.stock,"")+'</td><td>'+signed(x.excess,"")+'</td><td>'+
          (quality?(x.flags.includes("trend")?"是":"否"):"—")+'</td><td>'+signed(x.flow,"")+'</td></tr>';
      })):empty("没有符合条件的个股。可放宽条件或切到其他行业。");
    list.scrollTop=0;
    presentChoice();
  }
  function sectors() {
    if(!result)return;
    const available=result.sectors.filter(x=>activeBand==="all"||x.band===activeBand);
    const check=flags();
    for(const row of available){
      row.width=row.valid?row.up/row.valid:null;
      row.matched=row.stocks.filter(x=>check.every(flag=>x.flags.includes(flag))).length;
    }
    shownSectors=order(available,$("strengthSectorOrder").value);
    if(!shownSectors.some(x=>x.id===industry)) industry=shownSectors[0]?.id||"";
    $("strengthSectorCount").textContent=shownSectors.length+" / "+result.sectors.length+" 个";
    $("strengthSectors").innerHTML=shownSectors.length?table(["行业","活跃%","超全 A 点","等权%","区间上涨","命中"],
      shownSectors.map(x=>'<tr aria-selected="false" data-industry="'+escape(x.id)+'"><td>'+escape(x.name)+'</td><td>'+
        signed(x.gain,"")+'</td><td>'+signed(x.advantage,"")+'</td><td>'+signed(x.benchmark,"")+'</td><td>'+
        (x.valid?x.up+"/"+x.valid:"—")+'</td><td>'+x.matched+'</td></tr>')):empty("没有可比较的行业。");
    $("strengthSectors").scrollTop=0;
    stocks();
  }
  function bands() {
    const group=new Map([["all",{name:"全部行业",count:result.sectors.length}]]);
    for(const row of result.sectors) {
      if(!group.has(row.band))group.set(row.band,{name:row.label,count:0});
      group.get(row.band).count++;
    }
    if(!group.has(activeBand))activeBand="all";
    $("strengthBands").replaceChildren(...[...group].map(([key,item])=>{
      const button=document.createElement("button");
      button.dataset.band=key;
      button.textContent=item.name+" "+item.count;
      pressed(button,activeBand===key);
      button.onclick=()=>{
        activeBand=key;
        for(const b of $("strengthBands").children) pressed(b,b.dataset.band===key);
        sectors();
      };
      return button;
    }));
  }
  async function fetchRows(universe="exST") {
    const seq=++request;
    const {day,feed,mode,version,start,end}=ctx;
    const split=pivot.value;
    const both=gates.find(el=>el.dataset.gate==="both");
    both.disabled=!split;
    if(!split) pressed(both,false);
    result=null;
    shownSectors=[]; shownStocks=[];
    for (const id of ["strengthLegs","strengthBands","strengthSectors","strengthStocks","strengthPrice","strengthCompare",
        "strengthSectorCount","strengthStockCount","strengthMarket"]) $(id).replaceChildren();
    $("strengthApply").disabled=true;
    note(universe==="legacy"?"正在回放旧卡原名单，可能含 ST、*ST…":"正在核对同一版本的行业、个股和区间端点…");
    try {
      const answer=await api("strength",{day,feed,mode,version,start,end,pivot:split,universe});
      if(seq!==request||!dialog.open)return;
      if(scopeKey(current())!==scopeKey(ctx)||(answer.level||"L2")!==(ctx.level||"L2")||answer.version!==version||answer.day!==day||answer.universe!==universe)
        throw Error("当前行情已变化，请关闭后重新挖掘。");
      result=answer;
      $("strengthMarket").innerHTML="全 A · "+(mode==="volume"?"量能 ":"活筹 ")+signed(result.market);
      $("strengthLegs").innerHTML=result.pivot?"全 A 前段 "+signed(result.legs[0])+"　后段 "+signed(result.legs[1]):"";
      note("全市场候选排除 ST、*ST "+result.riskExcluded+" 只，行业等权和名次保留。行业端点缺失 "+result.missingSectors+
        " 个 · 归属待核 "+result.unclassified+" 只 · 股价不可比 "+result.missingPrice+" 只。白黄线、定式与大单净额取复盘日。");
      bands();sectors();
    } catch(err){if(seq===request){result=null;note(err.message,true);}}
  }
  function confirm() {
    if(!result || !code || !shownStocks.length)return;
    if(scopeKey(current())!==scopeKey(ctx))return note("当前行情已变化，请重新挖掘。",true);
    const evidence={band:activeBand,flags:flags(),pivot:result.pivot,cross:cross.checked,sort:$("strengthStockOrder").value,
      universe:result.universe};
    const choice={key:scopeKey(ctx), codes:shownStocks.map(x=>x.code), evidence, sort:evidence.sort};
    dialog.close();
    apply(choice,code);
  }
  async function open(saved,restore=false) {
    ctx=current();
    if(!ctx)return;
    if(ctx.partial||ctx.start>=ctx.end)return ctx.notify("区间挖掘需要个股归档和至少两个可比较的交易日。");
    code=ctx.code; industry=ctx.sid;
    activeBand=saved?.band||"all";
    $("strengthStockOrder").value=saved?.sort || "excess";
    if (!$("strengthStockOrder").value) $("strengthStockOrder").value="excess";
    gatesFor(saved?.flags||["ahead"]);
    cross.checked=!!saved?.cross;
    $("strengthPeriod").textContent=ctx.start+" → "+ctx.end+" · 申万"+(ctx.level==="L1"?"一级":"二级")+" · "+(ctx.mode==="volume"?"量能":"活筹");
    $("strengthDay").textContent="复盘日 "+ctx.day+" · "+(ctx.verified?"已核验":"历史回放 · 未核验");
    $("strengthSource").textContent=(ctx.feed==="native"?"历史行情":"旧版回放 · v6")+" · "+ctx.version;
    pivot.replaceChildren(new Option("不分段",""),...ctx.days.filter(d=>ctx.start<d&&d<ctx.end).map(d=>new Option(d,d)));
    pivot.value=saved?.pivot||"";
    // Pre-exclusion lists can only be restored verbatim. Any interactive scan starts fresh.
    const legacy=restore===true && saved?.universe==="legacy";
    dialog.inert=legacy;
    dialog.showModal();
    const wanted=code, original=ctx;
    await fetchRows(legacy?"legacy":"exST");
    if(ctx!==original)return;
    dialog.inert=false;
    if(restore && dialog.open) {
      if(result && wanted && wanted===code && saved.band===activeBand && (saved.pivot||"")===pivot.value &&
          flags().length===saved.flags.length && saved.flags.every(key=>flags().includes(key)))confirm();
      else if(legacy) {
        dialog.close();
        ctx.notify("旧卡原名单无法复现，请回到交易卡核对原始证据。",0);
      } else if(result) note("当前区间无法复现原列表。原始证据保留在交易卡中。",true);
    }
  }
  function choose(id,value){
    if(id==="strengthSectors"){
      industry=value;code="";cross.checked=false;
      stocks();
    }else{
      code=value;presentChoice();
    }
  }
  function init(callbacks) {
    ({api,current,apply}=callbacks);
    $("closeStrength").onclick=()=>dialog.close();
    dialog.addEventListener("close",()=>{request++;});
    $("strengthApply").onclick=confirm;
    pivot.onchange=()=>fetchRows();cross.onchange=stocks;
    $("strengthSectorOrder").onchange=sectors;$("strengthStockOrder").onchange=stocks;
    for(const gate of gates)gate.onclick=()=>{pressed(gate,gate.getAttribute("aria-pressed")!=="true");sectors();};
    for(const [id,key] of [["strengthSectors","industry"],["strengthStocks","candidate"]]) {
      const box=$(id);
      box.onclick=event=>{
        const item=event.target.closest("tr[data-"+key+"]");
        if(item){choose(id,item.dataset[key]);box.focus({preventScroll:true});}
      };
      box.ondblclick=event=>{if(key==="candidate" && event.target.closest("[data-candidate]"))confirm();};
      box.onkeydown=event=>{
        if(!result)return;
        if(event.key==="Enter"&&key==="candidate"){event.preventDefault();confirm();return;}
        if(!["ArrowDown","ArrowUp"].includes(event.key))return;
        event.preventDefault();
        const values=key==="candidate"?shownStocks.map(x=>x.code):shownSectors.map(x=>x.id);
        const idx=values.indexOf(key==="candidate"?code:industry)+(event.key==="ArrowDown"?1:-1);
        if(values[idx])choose(id,values[idx]);
      };
    }
  }
  window.StrengthScan={init,open,scopeKey};
})();
