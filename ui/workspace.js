// Local research is always loaded as-of the selected day. The browser stores
// only the previous version's unmodified data, never the new authoritative copy.
(() => {
  "use strict";
  const endpoint = "/desk/workspace";
  const migrated = new Set();
  let current, pending;
  let status = {state:"loading", message:"等待载入研究记录", book:"", day:""};
  function announce(state, message) {
    status = {state, message, book: current.book, day:current.day};
    window.dispatchEvent(new CustomEvent("workspace:status", {detail: {...status}}));
  }
  const number = data => data.entries.length + data.notes.length + data.filters.length;
  function legacy(book) {
    const result={entries:[], filters:[], notes:[]};
    const prefix="trading-dashboard.research.v1."+book+".";
    for (let i=0; i<localStorage.length; ++i) {
      const key=localStorage.key(i);
      if (key?.startsWith(prefix)) result.entries.push(JSON.parse(localStorage.getItem(key)));
    }
    for (const k of ["notes","filters"]) {
      const values=JSON.parse(localStorage.getItem("zhixing.terminal."+book+"."+k) || "[]");
      if (!Array.isArray(values)) throw Error("旧数据格式不符");
      result[k]=values;
    }
    return result;
  }
  async function request(book,day,change) {
    const url=change ? endpoint : endpoint+"?"+new URLSearchParams({book,day});
    const options=change ? {
      method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify({book,day,...change}),
    } : {cache:"no-store"};
    const response=await fetch(url,{...options,signal:AbortSignal.timeout?.(15000)});
    const data=await response.json();
    if (!response.ok) throw Object.assign(Error(data.error || "本机研究库未响应"), {status:response.status});
    if (data.book!==book || data.day!==day || !Number.isSafeInteger(data.version) ||
        !["entries","filters","notes"].every(k=>Array.isArray(data[k]))) throw Error("研究账本或日期不符");
    return data;
  }
  async function load(book,day) {
    if (pending) await pending;
    let warning="";
    if (!migrated.has(book)) {
      try {
        const old=legacy(book);
        if (number(old)) {
          const data=await request(book,day,{kind:"import",record:old});
          migrated.add(book);
          return data;
        }
        migrated.add(book);
      } catch (error) {
        warning="旧浏览器记录未迁入，原件已保留。"+(error.status ? error.message : "请检查浏览器站点数据。");
      }
    }
    try {
      return {...await request(book,day),warning};
    } catch {
      return {book,day,entries:[],notes:[],filters:[],unavailable:true,
        warning:"研究库暂不可读，请检查本机服务后重载。行情仍可用。"};
    }
  }
  function install(data) {
    current=data;
    announce(data.warning?"error":"ready", data.warning || "研究记录已载入本机");
  }
  const matches=(book,day)=> current?.book===book && current.day===day;
  const records=(book,day,kind)=>matches(book,day) ? current[kind] : [];
  function write(book,day,kind,record,done,fail) {
    if (!matches(book,day) || current.unavailable) {
      fail("研究库尚未载入，请保留输入后重试。");
      return false;
    }
    if (pending) {
      fail("上一笔仍在保存，请稍后重试。");
      return false;
    }
    const previous=current;
    const id=kind==="entries" ? record.id : crypto.randomUUID();
    announce("saving","正在保存研究记录…");
    pending=request(book,day,{kind,record,id,version:current.version}).then(data=>{
      if (current===previous) {
        current={...data,warning:previous.warning};
        announce(current.warning?"error":"ready",current.warning || "研究记录已保存到本机");
      }
      done();
    }, error=>{
      const message=error.status ? "未保存。"+error.message : "未收到保存结果。请保留输入，重载后核对再试。";
      announce(error.status===409?"conflict":"error",message);
      fail(message);
    }).finally(()=>{ pending=undefined; });
    return true;
  }
  window.addEventListener("beforeunload",event=>{
    if (!pending) return;
    event.preventDefault();
    event.returnValue=true;
  });
  window.TradingWorkspace = {
    load, install, records, write, status:()=>({...status}),
    version:(book,day)=>matches(book,day)?current.version:undefined
  };
})();
