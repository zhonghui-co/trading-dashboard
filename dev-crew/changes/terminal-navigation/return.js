// Attached inside the isolated quote view so returning never has to reconstruct a filter from its label.
let restoreList;
document.addEventListener("terminal:locate", (ev) => {
  if (busy || !snap || ev.detail.day !== day) return;
  if (ev.detail.code && stockRows.some(row=>row.code===ev.detail.code)) {
    chooseStock(ev.detail.code);
    return;
  }
  const prior = {day, sid, code, tab, mode, pin, cursor, span, first, last, stockOrder, stockAsc, filters:[...filters],
    scope, autoB1, ordinary, peer, compare, selection, tabState:structuredClone(tabState),
    search:$("stockSearch").value, y:$("members").scrollTop, y2:$("sectorList").scrollTop};
  restoreList = () => {
    if (day !== prior.day || busy) return;
    ({sid, code, tab, mode, pin, cursor, span, first, last, stockOrder, stockAsc, filters, scope, autoB1,
      ordinary, peer, compare, selection} = prior);
    Object.assign(tabState, prior.tabState);
    $("stockSearch").value = prior.search;
    calcSectors(); recomputeMembers(code); renderDesk();
    $("members").scrollTop = prior.y;
    $("sectorList").scrollTop = prior.y2;
    $(selection==="stock" ? "members":"sectorList").focus({preventScroll:true});
  };
  const filtered = !!(scope || filters.length || $("stockSearch").value || tabState[tab].q);
  if(tabState[tab].q) {
    tabState[tab].q = ""; orderIndustries(); industryTable();
  }
  locate(ev.detail);
  $("backList").hidden = false;
  $("backList").textContent = (filtered ? "筛选外 · " : "") + "↩ 返回原列表";
  $("sectorList").querySelector("[aria-selected=true]")?.scrollIntoView({block:"nearest"});
});
$("backList").onclick = () => { if (!busy) {restoreList?.(); $("backList").hidden=true;} };
new MutationObserver(() => {
  if (busy) $("backList").hidden=true;
}).observe($("desk"),{attributeFilter:["inert"]});
