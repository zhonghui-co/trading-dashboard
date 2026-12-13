(() => {
  "use strict";

  const iso = value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
  function availability(job, snap) {
    const target = iso(job.targetDay);
    const shown = iso(snap?.day);
    const verified = iso(job.verifiedDay);
    // Completion of a download, or a matching number of rows, is not publication.
    const ready = Boolean(job.stage === "ready" && target && verified === target && !job.running);
    const canSwitch = ready && !(shown === target && snap?.verified && snap?.version === job.version);
    const label = shown && target.slice(0, 4) === shown.slice(0, 4) ? target.slice(5) : target;
    let task = ({
      checking: "核验中", fetching: "获取中", failed: "核验失败",
      empty: "待导入", blocked: "查看缺项", offline: "服务未连接",
    })[job.stage] || "待核验";
    const count = Number.isInteger(job.done) && job.done >= 0 && Number.isInteger(job.total) && job.total > 0
      ? job.done.toLocaleString("en-US") + "/" + job.total.toLocaleString("en-US") : "";
    if (!target && job.message?.includes("日历待核")) task = "日历待核";
    if (job.running && count) task += " " + count;
    return {
      target, ready, canSwitch, count,
      headline: (ready ? "✓ " : "⚠ ") + (label ? label + " " : "") + (ready ? "已核验" : "数据未齐"),
      detail: ready ? (canSwitch ? "切至最新" : "查看明细") : task,
      provenance: !shown ? "" : snap.verified ? "已核验" : "旧档回放 · 未核验",
    };
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { availability };
    return;
  }

  const $ = id => document.getElementById(id);
  const peek = $("peek"), moduleDialog = $("moduleDialog"), frame = $("moduleFrame");
  const search = window.terminalSearch;
  if (!search) return;
  const snapshot = () => search.current($("day").value);
  if (!/Mac|iPhone|iPad/.test(navigator.platform)) {
    for (const key of document.querySelectorAll("#openLocator kbd, #moduleSearch kbd")) key.textContent = "Ctrl K";
  }
  const fromURL = () => new URLSearchParams(location.search);
  const set = (node, value) => {
    if (node.textContent !== value) node.textContent = value;
  };
  const textNode = (tag, value) => {
    const node = document.createElement(tag);
    node.textContent = value;
    return node;
  };
  let selectedList;
  document.addEventListener("focusin", event => {
    const list = event.target.closest("#members, #sectorList");
    if (list) selectedList = list;
  });
  function refocus() {
    if (!document.querySelector("dialog[open]")) selectedList?.focus({ preventScroll: true });
  }
  function show(panel, title) {
    for (const section of peek.querySelectorAll("section")) section.hidden = section.id !== panel;
    peek.dataset.panel = panel;
    set($("peekTitle"), title);
    if (!peek.open) peek.showModal();
    peek.scrollTop = 0;
  }
  $("closePeek").onclick = () => peek.close();
  peek.addEventListener("close", refocus);
  peek.addEventListener("click", event => {
    if (event.target !== peek) return;
    const {left, right, top, bottom} = peek.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) peek.close();
  });

  // The worker owns retries. Re-reading its status must never initiate an update or change the chart date.
  let job = { stage: "checking", running: true }, timer, inFlight = false, retryQueued = false;
  const clock = value => {
    if (!value || !Number.isFinite(Date.parse(value))) return "—";
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
      hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).format(new Date(value));
  };
  function updateProgress(info, snap) {
    const {ready, target, count, canSwitch} = info;
    set($("peekTitle"), "原生行情 · " + (target || "目标交易日待核"));
    const summary = ready ? "核验通过。切换前保留当前图表与列表。" :
      "数据未齐，当日分析未开放。" + (snap ? "正在查看 " + snap.day + " 的" + (snap.verified ? "已核验行情。" : "旧档回放。") : "");
    set($("progressSummary"), summary);
    $("progressSummary").classList.toggle("ready", ready);
    set($("progressMessage"), job.message || "");
    const panel=$("progressDays");
    const days=Array.isArray(job.sessions) ? job.sessions.filter(row=>iso(row?.day)) : [];
    panel.hidden=!days.length;
    const sessionKey=JSON.stringify([ready,days]);
    if(days.length && panel.dataset.signature!==sessionKey){
      const table=document.createElement("table");
      const lag=days.filter(row=>row.day > job.archiveDay).length;
      table.createCaption().textContent=ready ? "已核验并发布 · "+days.length+" 个交易日" :
        "候选库实收 · 未发布"+(lag ? " · 新增 "+lag+" 个交易日" : "");
      const header=table.createTHead().insertRow();
      for(const name of ["交易日","在籍","报价","停牌","复权","资金","基准"]) header.append(textNode("th",name));
      const body=table.createTBody();
      for(const row of days) {
        const line=body.insertRow();
        for(const field of ["day","listed","quotes","suspended","factors","flows","benchmarks"]) {
          const value=row[field], td=line.insertCell();
          if(field==="day") { td.textContent=value;continue; }
          td.textContent=Number.isInteger(value)?String(value):"—";
          const required=field==="benchmarks" ? row.benchmarkTarget : ["flows","factors"].includes(field) ? row.quotes : null;
          if(field==="benchmarks" && Number.isInteger(required)) td.textContent+="/"+required;
          td.classList.toggle("missing",Number.isInteger(required)&&value!==required);
        }
      }
      panel.replaceChildren(table);
      panel.dataset.signature=sessionKey;
    }
    const details = Array.isArray(job.details) ? job.details.filter(line => typeof line === "string") : [];
    const list = $("progressList"), signature = JSON.stringify(details);
    // A status poll should keep the trader's expanded dates and scroll position.
    if (list.dataset.signature !== signature) {
      list.dataset.signature = signature;
      list.replaceChildren(...details.map(line => {
        const match = /^(\d{4}-\d{2}-\d{2}) · (\d{6}\.SI(?:, \d{6}\.SI)*)$/.exec(line);
        if (!match) return textNode("li", line);
        const row = document.createElement("li"), group = document.createElement("details");
        const label = match[1] + " · 申万一级收盘缺 " + match[2].split(", ").length + " 项";
        group.append(textNode("summary", label), textNode("div", match[2]));
        row.append(group);
        return row;
      }));
    }
    const times = [
      ["最近核验通过", iso(job.verifiedDay) || "暂无"],
      ["历史行情截至", iso(job.archiveDay) || "暂无"],
      ["最近检查", clock(job.checkedAt)],
      ["下次检查", clock(job.nextCheck)],
    ];
    if (count) times.unshift(["任务进度", count + (job.unit || "")]);
    $("progressTimes").replaceChildren(...times.flatMap(([key,value]) => [textNode("dt", key), textNode("dd", value)]));
    $("retry").disabled = Boolean(job.running || retryQueued);
    set($("retry"), job.running ? "处理中…" : retryQueued ? "已请求重试" : "重新检查");
    $("switchDay").hidden = !canSwitch || moduleDialog.open;
    set($("switchDay"), "切至 " + target);
  }
  function renderStatus() {
    const snap = snapshot();
    const info = availability(job, snap);
    for (const stage of [$("stage"), $("moduleStatus")]) {
      stage.classList.toggle("ready", info.ready);
      set(stage.querySelector("b"), info.headline);
      stage.title = job.message || "查看行情更新进度";
    }
    set($("stage").querySelector("span"), info.detail);
    set($("archiveLabel"), info.provenance);
    $("archiveLabel").title = snap?.version || "";
    $("openLocator").disabled = !snap;
    $("research").setAttribute("aria-disabled", String(!snap));
    const pending = $("pendingDate");
    pending.hidden = !snap || info.ready || !(info.target > $("locateDay").dataset.latest);
    set(pending, pending.hidden ? "" : info.target + " · 待核验");
    if (peek.open && peek.dataset.panel === "progressPanel") updateProgress(info, snap);
    window.MarketOverview?.status(job);
  }
  async function readStatus(retry = false) {
    if (inFlight) {
      if (retry) retryQueued = true;
      return;
    }
    clearTimeout(timer);
    inFlight = true;
    retryQueued = retry;
    if (retry) renderStatus();
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 8000);
    try {
      const options = { cache: "no-store", signal: controller.signal };
      if (retry) Object.assign(options, { method: "POST", headers: {"Content-Type":"application/json"}, body: "{}" });
      const response = await fetch(retry ? "/terminal/api/retry" : "/terminal/api/status", options);
      if (!response.ok) throw Error();
      const result = await response.json();
      if (!result || !result.stage) throw Error();
      job = result;
    } catch {
      job = { stage: "offline", message: "暂时无法连接行情服务。请检查工作台是否仍在运行。" };
    } finally {
      clearTimeout(deadline);
      inFlight = false;
      if (!retry && retryQueued) return readStatus(true);
      renderStatus();
      timer = setTimeout(readStatus, retry ? 650 : job.running ? 2500 : 15000);
    }
  }
  function progress() {
    show("progressPanel", "行情更新");
    renderStatus();
    readStatus();
  }
  $("stage").onclick = $("moduleStatus").onclick = progress;
  $("retry").onclick = () => readStatus(true);
  $("switchDay").onclick = () => {
    const info = availability(job, snapshot());
    if (!info.canSwitch || moduleDialog.open) return;
    const params = fromURL();
    params.set("feed", "native");
    params.set("day", info.target);
    for (const key of ["start", "end", "cursor", "pin", "viewEnd", "historyStart", "version", "release",
                       "scan", "segPivot", "segBand", "segFlags", "segScope", "segSort", "segUniverse"]) params.delete(key);
    location.assign("/?" + params + (["#overview","#watchlist","#pool"].includes(location.hash) ? location.hash : ""));
  };
  new MutationObserver(renderStatus).observe($("desk"), {attributeFilter: ["inert"]});
  document.addEventListener("visibilitychange", () => { if (!document.hidden) readStatus(); });
  renderStatus();
  readStatus();

  function workspaceStatus() {
    const info=window.TradingWorkspace?.status(), node=$("workspaceInfo");
    if (!info) return;
    node.dataset.warning=String(["conflict","error"].includes(info.state));
    set(node,[info.book==="personal"?"个人账本":"练习账本",info.day,info.message].filter(Boolean).join(" · "));
  }
  window.addEventListener("workspace:status",workspaceStatus);
  function tools() {
    workspaceStatus();
    const params = fromURL();
    const day = snapshot()?.day;
    const stamp = day?.replaceAll("-", "");
    $("journalLink").href = day ? "/journal?day=" + day : "/journal";
    const query = new URLSearchParams({tab: "market", level: params.get("level") === "L1" ? "L1" : "L2"});
    if (stamp) {
      query.set("day", stamp);
      query.set("through", iso(params.get("viewEnd")).replaceAll("-", "") || stamp);
      if (params.get("span")) query.set("span", params.get("span"));
      if (params.get("release")) query.set("version", params.get("release"));
      if (params.get("sector")) query.set("sector", params.get("sector"));
      if (params.get("code")) query.set("stock", params.get("code"));
    }
    $("chartLink").href = "/workbench/?" + query;
    show("toolsPanel", "工具");
  }
  function help() {
    const view = moduleDialog.querySelector("[data-module][aria-current=page]")?.dataset.module;
    const hints = {
      research: "复核证据截至日和已选标的。在行业资金、定式候选里筛选，再看个股 K 线。若该日没有可比资料，回到行情核对来源和日期。",
      cases: "先看账本和证据截至日。选中交易卡，展开「观察依据与冻结证据」核对建卡时的依据。练习账本和个人账本分开保存。",
      review: "按账本和证据截至日查看持仓，回到对应交易卡复核执行过程。点「返回原行情」继续从原位置翻股。",
    };
    $("moduleHint").hidden = !moduleDialog.open;
    set($("moduleHint"), hints[view] || "");
    show("helpPanel", "使用帮助 · " + (moduleDialog.open ? modules[view] : "行情终端"));
  }
  $("help").onclick = $("moduleHelp").onclick = help;
  $("tools").onclick = $("moduleTools").onclick = tools;
  $("toolsPanel").onclick = event => { if (event.target.closest("a")) peek.close(); };
  $("backupRecords").onclick = async () => {
    const trigger=$("backupRecords"), note=$("backupResult");
    note.dataset.error="false";
    if(window.TradingWorkspace?.status()?.state==="saving") {
      set(note,"请在研究记录保存完成后再备份。");
      return;
    }
    trigger.disabled=true;
    set(note,"正在备份已保存的本机记录…");
    try {
      const response=await fetch("/desk/backup",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
      const result=await response.json();
      if(!response.ok) {
        note.dataset.error="true";
        set(note,result.error||"备份失败。");
      } else {
        set(note,"已备份 "+result.files+" 个记录库，保存在项目目录 .local/backups/"+result.id);
      }
    } catch {
      note.dataset.error="true";
      set(note,"没有收到备份结果，请核对 .local/backups/ 目录。");
    } finally {
      trigger.disabled=false;
    }
  };
  function shortcut(event) {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        event.altKey || peek.open || $("locatorDialog")?.open ||
        event.target.closest("input,textarea,select,[contenteditable=true]")) return;
    if (event.ctrlKey || event.metaKey) {
      if (moduleDialog.open && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        $("moduleSearch").click();
      }
      return;
    }
    if (event.key === "Escape" && moduleDialog.open) {
      event.preventDefault();
      moduleDialog.close();
    } else if (event.key === "?" && !document.querySelector("dialog[open]:not(#moduleDialog)")) {
      event.preventDefault();
      help();
    }
  }
  document.addEventListener("keydown", shortcut);

  // Leave the quote matrix mounted. The original scroll positions, study and
  // keyboard selection survive even when the user changes dates in the ledger.
  let submitted = false, loadedContext = "";
  const modules = { research: "机会研究", cases: "交易卡", review: "复盘归因" };
  function markView(view) {
    set($("moduleTitle"), modules[view] || "机会研究");
    for (const button of moduleDialog.querySelectorAll("[data-module]")) {
      if (button.dataset.module === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
  }
  function switchModule(view) {
    // Resolve the fragment against /desk, not the top-level quote URL.
    // Keep the same document so pending form edits and the selected card survive.
    const active = new URL(frame.contentWindow.location.href);
    if (active.pathname !== "/desk") return;
    active.hash = view;
    frame.contentWindow.location.replace(active.href);
  }
  function openModule(view, caseId) {
    if (!snapshot()) return progress();
    const query = fromURL();
    if (caseId) query.set("case", caseId);
    const context = "/desk?" + query;
    const destination = context + "#" + view;
    const day=query.get("day") || "";
    const compactDate=value=>day && value.slice(0,4)===day.slice(0,4)?value.slice(5):value;
    const name=$("stockName").textContent, start=$("start").value, end=$("end").value;
    const text = ["原行情", day, name, query.get("code"), compactDate(start)+" → "+compactDate(end)].filter(Boolean);
    set($("moduleContext"), text.join("  "));
    $("moduleContext").title = ["原行情",day,name,query.get("code"),start+" → "+end].filter(Boolean).join("　");
    markView(view);
    const active = new URL(frame.contentWindow.location.href);
    if (loadedContext !== context || active.pathname !== "/desk" ||
        active.searchParams.get("book") !== query.get("book") || active.searchParams.get("day") !== query.get("day")) {
      loadedContext = context;
      frame.contentWindow.location.replace(destination);
    } else switchModule(view);
    if (!moduleDialog.open) moduleDialog.showModal();
  }
  frame.addEventListener("load", () => {
    const inner = frame.contentDocument;
    if (!inner || inner.location.pathname !== "/desk") return;
    const mast = inner.querySelector(".mast");
    if (mast) mast.hidden = true;
    const sync = () => markView(inner.location.hash.slice(1));
    const title = inner.getElementById("view-title");
    if (title) new MutationObserver(sync).observe(title, {childList: true});
    sync();
    inner.addEventListener("keydown", shortcut);
    inner.addEventListener("submit", () => { submitted = true; });
    inner.addEventListener("click", event => {
      const link = event.target.closest("a");
      if (!link || event.ctrlKey || event.metaKey || event.shiftKey || link.hash === link.getAttribute("href")) return;
      if (link.id === "back-terminal") {
        event.preventDefault();
        returnMarket();
      } else if (link.pathname !== "/desk") {
        // A card replay or a source document has its own date and view.
        link.target = "_blank";
        link.rel = "noopener";
      }
    });
  });
  moduleDialog.addEventListener("close", () => {
    if (submitted) search.refreshCards();
    submitted = false;
    refocus();
  });
  function returnMarket() {
    if (moduleDialog.open) moduleDialog.close();
    window.ResearchPool.close();
  }
  $("returnMarket").onclick = returnMarket;
  $("moduleSearch").onclick = () => $("openLocator").click();
  document.addEventListener("terminal:locate", returnMarket, true);
  moduleDialog.querySelector(".routes").onclick = event => {
    const view = event.target.dataset.module;
    if (["overview", "watchlist", "pool", "home"].includes(view)) {
      moduleDialog.close();
      if (view === "overview") $("overviewLink").click();
      else if (view === "watchlist") $("watchlistLink").click();
      else if (view === "pool") $("research").click();
      else returnMarket();
    } else if (Object.hasOwn(modules, view)) {
      switchModule(view);
    }
  };
  document.addEventListener("click", event => {
    const link = event.target.closest(".routes a[data-view], #attachedCases a");
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
    event.preventDefault();
    const address = new URL(link.href);
    openModule(address.hash.slice(1), address.searchParams.get("case"));
  });
  $("home").onclick = () => {
    returnMarket();
    (selectedList || $("members")).focus({preventScroll: true});
  };
})();
