"use strict";
(() => {
  const root = document.getElementById("discovery");
  if (!root) return;
  root.classList.add("discover-panel");
  root.innerHTML = `<div class="disc-head"><div><h2>跨行业联合筛选</h2><p>同时核对市场状态、行业强弱和个股结构。点选标的可查看图证并冻结观察依据。</p></div>
  <button type="button" id="disc-toggle" aria-expanded="true">收起</button></div>
  <div id="disc-body"><div class="disc-controls">
  <label>市场环境<select id="disc-market"><option value="any">全部环境</option><option value="bull">双口径均为多头</option><option value="aligned">当日双口径均上升</option></select></label>
  <label>行业条件<select id="disc-sector"><option value="dual">双口径五日跑赢市场</option><option value="rising">五日超额为正且排名上升</option><option value="broad">上涨过半且广度扩大</option><option value="any">全部有归属的行业</option></select></label>
  <label>个股证据<select id="disc-stock"><option value="entry">课程入场候选</option><option value="trend">五日上涨且收于双线上</option><option value="quiet">白＞黄且缩量至前期峰值一半内</option><option value="any">全部可研究成分股</option></select></label></div>
  <div id="disc-status" aria-live="polite">读取当日研究范围…</div>
  <div id="disc-rows"></div><div class="disc-pager"><small id="disc-note"></small><div><button id="disc-prev" type="button">上一页</button> <button id="disc-next" type="button">下一页</button></div></div></div>`;
  const node = id => document.getElementById("disc-"+id);
  const keys = ["market","sector","stock"];
  const size = 8;
  let day = "", offset = 0, serial = 0, data;
  const fmt = (v,suffix) => Number.isFinite(v) ? (v>0?"+":"")+v.toFixed(2)+suffix : "—";
  const td = (tr,text) => {const cell=document.createElement("td");cell.textContent=text;tr.append(cell);return cell;};
  function draw() {
    const {marketPass,matchedSectors,totalSectors,inSectors,total,rows} = data;
    node("status").textContent = !data.available ? "此日缺少完整个股归档，联合筛选需要同日市场、行业和个股数据。" :
      (data.settings.market === "any" ? "未限定市场状态" : marketPass ? "市场条件符合" : "市场条件未满足") + "　→　" + matchedSectors + " / " + totalSectors +
      " 个行业　→　" + inSectors + " 只可研究成分　→　" + total + " 只命中";
    node("prev").disabled = offset===0; node("next").disabled = offset+size>=total;
    node("note").textContent = data.available ? data.conditions.join(" · ") + (total ? "。按行业量能五日超额、个股五日涨幅依次排序。" : "。可逐层放宽条件查看差别。") : "";
    const box=node("rows"); box.replaceChildren();
    if (!rows.length) return;
    const table=document.createElement("table");
    const head=table.createTHead().insertRow();
    for (const name of ["股票 / 查看图证","申万二级","量能五日超额","活筹五日超额","上涨家数占比","个股五日涨幅","定式候选"]) {
      const th=document.createElement("th");th.textContent=name;head.append(th);
    }
    const body=table.createTBody();
    for (const r of rows) {
      const tr=body.insertRow();
      const button=document.createElement("button");
      button.type="button"; button.textContent=r.name+"　"+r.code.split(".")[0]; button.className="disc-pick";
      button.onclick=()=>window.dispatchEvent(new CustomEvent("desk-pick",{detail:{day,sectorId:r.sectorId,code:r.code,screen:data.settings}}));
      td(tr,"").append(button);td(tr,r.sectorName);td(tr,fmt(r.volumeExcess," 个百分点"));td(tr,fmt(r.chipsExcess," 个百分点"));
      td(tr,Number.isFinite(r.breadth)?r.breadth.toFixed(1)+"%":"—");td(tr,fmt(r.return5,"%"));td(tr,r.signals.join(" · ") || "—");
    }
    box.append(table);
  }
  async function load() {
    if (!day) return;
    const req=++serial;
    node("rows").replaceChildren();node("note").textContent="";node("status").textContent="正在筛选当日数据…";
    node("prev").disabled=node("next").disabled=true;
    const query=new URLSearchParams({day,limit:size,offset});
    for (const key of keys) query.set(key,node(key).value);
    try {
      const response=await fetch("/trade/discover?"+query);
      const result=await response.json();
      if(req!==serial) return;
      if(!response.ok) throw Error(result.error || "未能读取研究范围");
      data=result;draw();
    } catch(err) {if(req===serial) node("status").textContent=err.message;}
  }
  keys.forEach(k=>node(k).onchange=()=>{offset=0;load();});
  node("prev").onclick=()=>{offset=Math.max(0,offset-size);load();};
  node("next").onclick=()=>{offset+=size;load();};
  node("toggle").onclick=()=>{const hidden=!node("body").hidden;node("body").hidden=hidden;node("toggle").textContent=hidden?"展开":"收起";node("toggle").setAttribute("aria-expanded",String(!hidden));};
  window.addEventListener("desk-day", ev=>{day=ev.detail.day;offset=0;load();});
  day=document.getElementById("asof")?.value || "";
  if(day) load();
})();
