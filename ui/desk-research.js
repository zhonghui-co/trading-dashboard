"use strict";

function bindResearch() {
  bindChart($("activity-chart"),"market");
  for (const id of ["sector-mode","rank","dual","broadening"]) $(id).onchange=renderMarket;
  $("stock-sort").onchange=()=>{state.screen=null;fetchPool();};
  $("practice-history").onclick=()=>{
    if(state.busy)return;
    if(!state.fullDays.length){notify("尚未接入历史交易日。");return;}
    state.book="practice";state.action="";state.caseId="";$("book").value="practice";
    const trainingDay=state.fullDays[Math.max(0,state.fullDays.length-11)];
    onDay(trainingDay);showView("research");notify("已切到练习账本，可逐日推进至后续成交和复盘。");
  };
  $("rotation").addEventListener("toggle",()=>{if($("rotation").open)fetchRotation();});
  $("rotation-mode").onchange=fetchRotation;
  $("rotation-sort").onchange=renderRotation;
}
function drawMarketHistory(){
  const canvas=$("activity-chart"),history=state.market?.market?.history || [];
  $("history-panel").hidden=!history.length;
  if(!history.length||!canvas.clientWidth)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
  const ctx=canvas.getContext("2d");ctx.scale(dpr,dpr);
  const series=["volume","chips"].map(key=>{
    const base=history.find(row=>finite(row[key])&&row[key]>0)?.[key];
    return history.map(row=>finite(row[key])&&base?100*(row[key]/base-1):null);
  });
  const valid=series.flat().filter(finite);
  $("history-range").replaceChildren();
  for(const text of [history[0].day,history.at(-1).day]){const label=document.createElement("span");label.textContent=text;$("history-range").append(label);}
  if(!valid.length)return;
  const min=Math.min(0,...valid),max=Math.max(0,...valid),diff=max-min||1;
  const x=i=>3+(w-58)*i/Math.max(1,history.length-1),y=v=>6+(max-v)/diff*(h-12);
  ctx.font="10px system-ui";ctx.lineWidth=1;
  for(let i=0;i<3;i++){const v=max-i*diff/2,py=y(v);ctx.strokeStyle="#e4eae4";ctx.beginPath();ctx.moveTo(0,py);ctx.lineTo(w-47,py);ctx.stroke();ctx.fillStyle="#52665b";ctx.fillText(signed(v,1)+"%",w-43,py+3);}
  for(let n=0;n<2;n++){
    ctx.lineWidth=n?2:2.3;ctx.strokeStyle=n?"#af7b32":"#197763";ctx.setLineDash(n?[5,3]:[]);
    ctx.beginPath();let pen=false;
    series[n].forEach((v,i)=>{if(!finite(v)){pen=false;return;}if(pen)ctx.lineTo(x(i),y(v));else ctx.moveTo(x(i),y(v));pen=true;});
    ctx.stroke();ctx.setLineDash([]);
  }
  const i=Math.min(history.length-1,Math.max(0,state.marketIndex??(history.length-1))), row=history[i];
  $("market-crosshair").textContent=row.day+"　量能 "+num(row.volume)+" 亿 · "+percent(series[0][i])+"　活筹 "+num(row.chips)+" 亿 · "+percent(series[1][i]);
  if(state.marketIndex!=null)crosshair(ctx,x(i),h);
}
function renderSectors(data){
  const key=$("rank").value,mode=$("sector-mode").value;
  const label=$( "rank").selectedOptions[0].textContent;
  const metricValue=s=>typeof s[mode]?.[key]==="number"?s[mode][key]:s[key];
  const rows=data.sectors.filter(s=>(!$("dual").checked||(s.volume?.excess5>0 && s.chips?.excess5>0))
    && (!$("broadening").checked||s.breadthChange5>0)).sort((a,b)=>(finite(metricValue(b))?metricValue(b):-Infinity)-(finite(metricValue(a))?metricValue(a):-Infinity));
  const max=Math.max(.01,...rows.map(s=>Math.abs(metricValue(s)||0)));
  const unit=key.startsWith("excess")?" pp":key==="beatDays5"?" 天":key==="breadthPct"?"%":" 亿";
  $("rank-source").textContent=label+" · "+rows.length+" 个行业。超额为行业活跃市值变化率减同期全市场，单位为百分点。";
  $("sectors").innerHTML=rows.length?'<div class="series-list">'+rows.map(s=>{
    const v=metricValue(s),sig=s[mode] || {};
    return '<button class="pick '+(s.id===state.sector?"selected":"")+'" data-sector="'+e(s.id)+'" aria-pressed="'+(s.id===state.sector)+'"><span class="rowhead"><strong>'+e(s.name)+'</strong><small>'+((key==="beatDays5"||key==="breadthPct")?num(v,key==="beatDays5"?0:1):signed(v))+unit+'</small></span><span class="bar-rail" style="display:block"><i class="'+(v<0?'out':'')+'" style="width:'+Math.round(Math.abs(v||0)/max*100)+'%"></i></span><span class="meta">跑赢 '+num(sig.beatDays5,0)+' / '+num(sig.pairedDays5,0)+' 日 · 上涨 '+num(s.up,0)+' / '+num(s.valid,0)+' 家</span></button>';
  }).join("")+'</div><p class="source">'+e(data.source || "")+'</p>':empty("所选条件下没有行业，调整筛选后可继续比较。");
}
function showIndustry(s){
  const box=$("industry-evidence");if(!s){box.innerHTML="";return;}
  const main=(s.topInflow || []).map(r=>e(r.name)+" "+signed(r.flow)+" 亿").join("、");
  box.innerHTML='<details class="industry-detail" open><summary>'+e(s.name)+' · 成分证据</summary><div class="mini-stats">'+
    stat("5 日量能超额",signed(s.volume?.excess5)+" pp")+stat("5 日活筹超额",signed(s.chips?.excess5)+" pp")+stat("上涨占比 / 五日变化",num(s.breadthPct,1)+"% / "+signed(s.breadthChange5,1)+" pp")+stat("有资金读数",num(s.flowCount,0)+" / "+num(s.members,0)+" 家")+
    '</div><p class="source">正净流入前 3 家占行业正流入 '+num(s.top3InflowShare,1)+'%。'+(main?"　"+main:"")+'</p></details>';
}
function stockDepth(d){
  const s=d.stock,a=d.activity || s.activity || {};
  const table='<div class="scroll"><table><thead><tr><th>相对所属行业</th><th>1 日</th><th>5 日</th><th>20 日</th></tr></thead><tbody>'+[["volume","量能超额"],["chips","活筹超额"]].map(([key,label])=>
    '<tr><td>'+label+'</td>'+[1,5,20].map(n=>'<td>'+signed(a[key]?.["excess"+n])+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
  return details("资金与价格证据",'<dl class="record">'+rec("五日价格回报",percent(s.return5))+rec("当日大单净额",signed(s.flow)+" 亿")+rec("收盘偏离白 / 黄线",percent(s.distWhitePct)+" / "+percent(s.distYellowPct))+rec("缩量比",num(s.volumeRatio)+" 倍 · 今日量 / 此前 20 日最大量")+'</dl>'+table+'<p class="source">超额为个股活跃市值变化率减所选日所属行业同口径变化率，单位为百分点。</p>',true);
}
let rotationRequest=0, rotationData=null;
async function fetchRotation(){
  const request=++rotationRequest;
  rotationData=null;$("rotation-body").innerHTML=empty("正在计算可见交易日的行业位次…");
  try{
    const data=await api("/trade/rotation",{day:state.day,mode:$("rotation-mode").value});
    if(request!==rotationRequest || data.day!==state.day)return;
    rotationData=data;renderRotation();
  }catch(err){if(request===rotationRequest)$("rotation-body").innerHTML=empty(err.message);}
}
function renderRotation(){
  if(!rotationData)return;
  const r=rotationData,key=$("rotation-sort").value;
  const rows=r.rows.filter(row=>finite(row[key])).slice().sort((a,b)=>key==="gain5"?b.gain5-a.gain5:a.rank-b.rank);
  if(!rows.length){$("rotation-body").innerHTML=empty(r.message||"当日缺少可比较的行业位次。");return;}
  const days=r.days || [],counts=r.counts || [];
  $("rotation-body").innerHTML='<p class="source">每天按行业五日活跃超额降序排名，数字越小排名越前。升温取五个交易日前位次减当前位次。点击行业下钻。</p><div class="heat-scroll"><table class="heat"><thead><tr><th>二级行业</th>'+days.map(d=>'<th>'+e(d.slice(5))+'</th>').join("")+'<th>升温</th></tr></thead><tbody>'+rows.map(row=>
    '<tr><th><button class="plain" data-sector="'+e(row.id)+'">'+e(row.name)+'</button></th>'+row.ranks.map((rank,i)=>{
      const strength=finite(rank)&&counts[i]>0?1-(rank-1)/Math.max(1,counts[i]-1):null;
      const color=strength===null?"#f3f4f2":'hsl(151 27% '+Math.round(95-strength*27)+'%)';
      return '<td style="background:'+color+'" title="'+e(days[i])+' · 排名 '+num(rank,0)+' / '+num(counts[i],0)+' · 超额 '+signed(row.excess[i])+' pp">'+num(rank,0)+'</td>';
    }).join("")+'<td>'+signed(row.gain5,0)+'</td></tr>').join("")+'</tbody></table></div>';
}

function showCoverage() {
  const box=$("coverage-note");
  if(!box)return;
  const partial=state.market?.partial || state.day===state.partial && state.partial>state.latest;
  const hasNewer=state.partial>state.latest && state.day===state.latest;
  box.hidden=!(partial||hasNewer);
  if(box.hidden)return;
  box.innerHTML=partial?'本日已有市场与行业归档，个股证据截至 '+e(state.latest)+'。 <button type="button" class="plain" id="coverage-jump">查看最近完整收盘 →</button>':
    '行业归档已更新至 '+e(state.partial)+'。 <button type="button" class="plain" id="coverage-jump">查看更新的行业数据 →</button>';
  $("coverage-jump").onclick=()=>{showView("research");onDay(partial?state.latest:state.partial);};
}
function crosshair(ctx,x,h){
  ctx.save();ctx.lineWidth=1;ctx.strokeStyle="#6b8278";ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(x,2);ctx.lineTo(x,h-2);ctx.stroke();ctx.restore();
}
function bindChart(canvas,which){
  if(!canvas)return;
  const draw=which==="stock"?drawStockChart:drawMarketHistory;
  const key=which==="stock"?"chartDay":"marketIndex";
  const length=()=>which==="stock"?(state.security?.bars || []).length:(state.market?.market?.history || []).length;
  canvas.onpointermove=ev=>{
    if(!length())return;
    const box=canvas.getBoundingClientRect(),plot=box.width-(which==="stock"?44:58);
    state[key]=Math.min(length()-1,Math.max(0,Math.round((ev.clientX-box.left-3)/plot*(length()-1))));
    draw();
  };
  canvas.onpointerleave=()=>{state[key]=null;draw();};
  canvas.onkeydown=ev=>{
    if(!length()||!["ArrowLeft","ArrowRight"].includes(ev.key))return;
    ev.preventDefault();state[key]=Math.min(length()-1,Math.max(0,(state[key]??(length()-1))+(ev.key==="ArrowLeft"?-1:1)));draw();
  };
}
