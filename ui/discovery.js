"use strict";
(() => {
  const root = document.getElementById("discovery");
  if (!root) return;
  if (feed === "v6") { root.hidden = true; return; }
  root.classList.add("discover-panel");
  root.innerHTML = `<div id="disc-body"><div class="disc-controls">
  <label>市场环境<select id="disc-market"><option value="any">全部环境</option><option value="bull">双口径均为多头</option><option value="aligned">当日双口径均上升</option></select></label>
  <label>行业条件<select id="disc-sector"><option value="dual">双口径五日跑赢市场</option><option value="rising">五日超额为正且排名上升</option><option value="broad">上涨过半且广度扩大</option><option value="any">全部有归属的行业</option></select></label>
  <label>个股证据<select id="disc-stock"><option value="entry">课程入场候选</option><option value="trend">五日上涨且收于双线上</option><option value="quiet">白＞黄且缩量至前期峰值一半内</option><option value="any">全部可研究成分股</option></select></label></div>
  <div id="disc-status" aria-live="polite">读取当日研究范围…</div>
  <div class="disc-key">行业超额与个股涨幅取近 5 日 · 超额单位为百分点 · 点选股票查看图证</div><div id="disc-rows"></div><div class="disc-pager"><small id="disc-note"></small><div><button id="disc-prev" type="button">上一页</button> <button id="disc-next" type="button">下一页</button></div></div></div>`;
  const node = id => document.getElementById("disc-"+id);
  const keys = ["market","sector","stock"];
  const size = 8;
  let day = "", offset = 0, serial = 0, data;
  const fmt = (v,suffix) => Number.isFinite(v) ? (v>0?"+":"")+v.toFixed(2)+suffix : "—";
  const td = (tr,text,number) => {const cell=document.createElement("td");cell.textContent=text;cell.className=tone(number);tr.append(cell);return cell;};
  function draw() {
    const {marketPass,matchedSectors,totalSectors,inSectors,total,rows} = data;
    node("status").textContent = !data.available ? "此日缺少完整个股归档，联合筛选需要同日市场、行业和个股数据。" :
      (data.settings.market === "any" ? "未限定市场状态" : marketPass ? "市场条件符合" : "市场条件未满足") + "　→　" + matchedSectors + " / " + totalSectors +
      " 个行业　→　" + inSectors + " 只可研究成分　→　" + total + " 只命中";
    node("prev").disabled = offset===0; node("next").disabled = offset+size>=total;
    node("note").textContent = data.available ? data.conditions.join(" · ") + (total ? "。先按行业量能超额，再按个股涨幅排序。" : "。可逐层放宽条件查看差别。") : "";
    const box=node("rows"); box.replaceChildren();
    if (!rows.length) {
      if(data.available) {
        const message=document.createElement("p");message.className="empty";
        message.textContent="当前条件下没有命中。可放宽上方筛选条件，或切到定式候选。";box.append(message);
      }
      return;
    }
    const table=document.createElement("table");
    const head=table.createTHead().insertRow();
    for (const name of ["股票 / 代码","申万二级","量能超额","活筹超额","上涨占比","个股涨幅","定式"]) {
      const th=document.createElement("th");th.textContent=name;head.append(th);
    }
    const body=table.createTBody();
    for (const r of rows) {
      const tr=body.insertRow();
      const button=document.createElement("button");
      button.type="button"; button.className="disc-pick"; button.textContent=r.name;
      button.dataset.code=r.code; button.setAttribute("aria-pressed", String(state.code===r.code));
      const code=document.createElement("small");code.textContent=r.code.split(".")[0];button.append(code);
      button.onclick=()=>window.dispatchEvent(new CustomEvent("desk-pick",{detail:{day,sectorId:r.sectorId,code:r.code,screen:data.settings}}));
      td(tr,"").append(button);td(tr,r.sectorName);td(tr,fmt(r.volumeExcess,""),r.volumeExcess);td(tr,fmt(r.chipsExcess,""),r.chipsExcess);
      td(tr,Number.isFinite(r.breadth)?r.breadth.toFixed(1)+"%":"—");td(tr,fmt(r.return5,"%"),r.return5);td(tr,r.signals.join(" · ") || "—");
      tr.addEventListener("click",ev=>{if(!button.contains(ev.target)) button.click();});
    }
    box.append(table);
    updateStockScope();
  }
  async function load() {
    if (!day) return;
    const req=++serial;
    node("rows").replaceChildren();updateStockScope();node("note").textContent="";node("status").textContent="正在筛选当日数据…";
    node("prev").disabled=node("next").disabled=true;
    const query=new URLSearchParams({day,limit:size,offset});
    if (state.version) query.set("release",state.version);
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
  window.addEventListener("desk-day", ev=>{day=ev.detail.day;offset=0;load();});
  day=document.getElementById("asof")?.value || "";
  if(day) load();
})();
