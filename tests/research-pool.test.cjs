// node --test tests/research-pool.test.cjs
// Optional CHROME_PATH points to a Chrome/Chromium executable. The test uses a
// temporary profile, no real service, browser ledger, npm packages or quotes.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { existsSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { delimiter, join } = require("node:path");
const { pathToFileURL } = require("node:url");

function exercisePool() {
  const first = "2025-06-24", next = "2025-06-25", earlier = "2025-06-23";
  const candle = value => [value,value,value,value];
  const history = (volume,chips) => ({
    volume:[candle(100), candle(volume), candle(volume)],
    chips:[candle(100), candle(chips), candle(chips)],
  });
  function context(day, sector = 0, book = "practice") {
    const stocks = day === "2026-12-08" ? [] : [
      { code:"001", name:"上游股", close:day === next ? 11 : 8, white:10, yellow:9, signals:[] },
      { code:"002", name:"下游股", close:18, white:15, yellow:16, signals:[] },
    ];
    const sectors = [
      { id:"a", name:"设备", stocks:stocks.slice(0,1), ...history(110,125), up:1,valid:3,flow:10,flowCount:2,members:4 },
      { id:"b", name:"材料", stocks:stocks.slice(1), ...history(120,135), up:4,valid:5,flow:null },
    ];
    return { day,book,sectorId:sectors[sector].id,code:stocks[sector]?.code || "",
      start:earlier,end:day,interval:{ stocks:{ "001":11.5 } },
      snapshot:{ days:[earlier,first,next], sectors,market:history(110,120) } };
  }
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const $ = selector => document.querySelector(selector);
  const button = key => $('[data-rp="' + key + '"]').click();
  const fill = fields => {
    const form = $("#researchEditor form");
    for (const [name,value] of Object.entries(fields)) form.elements.namedItem(name).value = value;
    form.requestSubmit();
  };
  const mode = name => $('[data-mode="' + name + '"]').click();
  const pool = window.ResearchPool;
  let current = context(first), chart, card;
  pool.init({ getContext:() => current, locate:x => chart=x, createCase:x => card=x });
  pool.open();
  button("group");
  fill({newGroup:'产业链 <svg onload="boom"> '});
  button("stock");
  fill({role:"上游",thesis:"订单",wait:"产能",invalid:"取消订单"});
  button("sector");
  fill({role:"设备"});
  current = context(first,1);
  pool.refresh();
  button("stock");
  fill({role:"下游"});
  const columns = Array.from($('[data-group][aria-selected=true]').cells, td => td.innerText);
  check(columns.slice(1).join("|") === "2/2|+5.00 2/2|+10.00 2/2|5/8|1/2",
    "行业须去重等权、分开计算量能与活筹、保留广度与资金分母 " + columns);
  button("event");
  fill({note:"<img src=x>", source:"公司公告",published:next});
  check($("#researchEditor").open && !pool.events().length, "不能提前记录未来发布的消息");
  fill({published:earlier});
  check(pool.events()[0].day === earlier && !$("svg,img"), "发布日与输入转义");
  mode("事件待核");
  check(document.querySelectorAll("[data-member]").length === 1, "待核实队列");
  mode("全部");
  $('[data-member="002"]').click();
  for (let i = 0; i < 2; i++)
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{ key:"ArrowUp", bubbles:true }));
  button("case");
  check(card.code === "001" && card.thesis.includes("取消订单"), "上下键连续选择和转卡");
  current = context(next,1);
  pool.open();
  mode("有变化");
  check($("[data-member]").dataset.member === "001", "比较上次记录的双线位置");
  mode("事件待核");
  $("[data-follow]").click();
  fill({status:"已验证",note:"已落实",source:"公告"});
  check(pool.events().length === 2 && !$("[data-member]"), "跟进后保留原事件并移出待核队列");
  mode("全部");
  $('[data-member="002"]').click();
  button("archive");
  check(pool.groups()[1].codes.length === 1, "移出记录");
  current = context(first,1);
  pool.refresh();
  check(pool.groups()[1].codes.length === 2 && pool.events().length === 1, "回放看不到次日事件与移出动作");
  current = context(earlier,1);
  pool.refresh();
  check(!pool.events().length && pool.groups().length === 1, "即使发布较早，记录前也不可见");
  current = context(next,1);
  pool.open(pool.groups()[1].id);
  mode("已移出");
  button("edit");
  fill({});
  check(pool.groups()[1].codes.length === 2, "恢复观察");
  pool.step(1);
  check(chart.code === "001" && chart.sectorId === "a", "跨行业翻股");
  pool.star();
  pool.star();
  check(pool.groups()[0].codes.length === 1 && pool.isStarred(), "自选快捷键幂等");
  current = context(next,1,"personal");
  pool.refresh();
  check(!pool.isStarred() && pool.groups().length === 1 && !pool.events().length, "个人与练习隔离");
  current = context("2026-12-08",1);
  pool.open();
  check($(".rp-gap") && $('[data-rp="case"]').disabled, "无报价时不得用旧价转卡");
}

test("研究池跨行业观察、证据时序、事件跟进、翻股、转卡与账本隔离", t => {
  const chrome = [
    process.env.CHROME_PATH,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    process.env.PROGRAMFILES && join(process.env.PROGRAMFILES,"Google/Chrome/Application/chrome.exe"),
    ...(process.env.PATH || "").split(delimiter).flatMap(dir =>
      ["google-chrome","chromium","chromium-browser","chrome.exe"].map(bin => join(dir,bin))),
  ].find(name => name && existsSync(name));
  if (!chrome) return t.skip("可通过 CHROME_PATH 指定 Chrome 或 Chromium");
  const root = mkdtempSync(join(tmpdir(),"research-pool-"));
  t.after(() => rmSync(root,{recursive:true,force:true,maxRetries:3}));
  const page = join(root,"test.html");
  const file = name => pathToFileURL(join(__dirname,"..","ui",name)).href;
  writeFileSync(page,`<!doctype html><meta charset="utf-8">
    <link rel="stylesheet" href="${file("terminal.css")}">
    <link rel="stylesheet" href="${file("research-pool.css")}">
    <body><script src="${file("research-pool.js")}"></script>
    <script>
      try { (${exercisePool.toString()})(); document.body.textContent="PASS"; }
      catch(error) { document.body.textContent=error.stack; }
    </script>`);
  const result = spawnSync(chrome,["--headless","--disable-background-networking","--no-first-run",
    "--window-size=1366,768","--user-data-dir=" + join(root,"profile"),"--dump-dom",pathToFileURL(page).href],
    { encoding:"utf8", timeout:25000 });
  assert.equal(result.status,0,result.error?.message || result.stderr);
  assert.match(result.stdout,/<body>PASS\s*<\/body>/);
});
