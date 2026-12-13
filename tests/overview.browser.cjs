// Run with Playwright and the published 2026-12-11 sample. Never use a running desk.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { chromium } = require("playwright");

const day = "2026-12-07", start = "2026-11-30", release = "20261211-3edaf725";
const temp = mkdtempSync(join(tmpdir(), "overview-"));
const server = spawn("python3", ["-Bu", "-c", [
  "from dashboard import Handler, DashboardServer, Path, market_pipeline, store",
  "from sys import argv",
  "fixture=market_pipeline.release_root(argv[2])",
  "assert fixture, 'Missing local market sample '+argv[2]",
  // Pin both GETs and new card POSTs to the same archive, even after a market update.
  "store.release_root=lambda:fixture",
  "from app import market_access",
  "with store.pin_release(fixture):",
  "    job=dict(market_access.bounds(),stage='ready',targetDay='2026-12-11',version=fixture.name,running=False,sessions=market_access.release_info(fixture)['verifiedSessions'])",
  "market_pipeline.status=lambda:job",
  "Handler.ledger_path=Path(argv[1])/'ledger.db'",
  "Handler.workspace_path=Path(argv[1])/'workspace.db'",
  "Handler.journal_path=Path(argv[1])/'journal.db'",
  "Handler.log_message=lambda *args: None",
  "server=DashboardServer(('127.0.0.1',0),Handler)",
  "print(server.server_port)",
  "server.serve_forever()",
].join("\n"), temp, release], {cwd:join(__dirname,".."), stdio:["ignore","pipe","inherit"]});

(async () => {
  let browser;
  try {
    const port = Number((await Promise.race([
      once(server.stdout,"data"),
      once(server,"exit").then(([status])=>{ throw Error("行情测试服务启动失败 "+status); }),
    ]))[0]);
    assert.ok(port);
    const origin = "http://127.0.0.1:" + port;
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || undefined});
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(35000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const $ = s => page.locator(s);
    const text = s => $(s).innerText();
    const click = s => $(s).click();
    const press = k => page.keyboard.press(k);
    const frame = () => page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const ready = async () => {
      await page.waitForFunction(() => !document.querySelector("#desk")?.inert &&
        document.querySelector("#stockCanvas")?.width > 300 && !document.querySelector("#stockCanvas").hidden);
      await frame();
    };
    const loaded=async () => {
      await page.waitForFunction(()=>!document.getElementById("ovBody").hidden &&
        document.querySelector("[data-ov-sector]") && !document.getElementById("desk").inert);
      await frame();
    };
    const rows=async n=>assert.equal(await $("[data-ov-stock]").count(),n);
    const sector=id=>'[data-ov-sector="'+id+'.SI"]';
    const electron=sector("801080");
    const filter=k=>click('.ov-filter [data-ov-filter="'+k+'"]');
    await page.goto(origin);
    // The stock list is now the default. The sector board keeps its own filters and scroll.
    await click("[data-ov-board]");
    await loaded();
    assert.equal(new URL(page.url()).hash,"#overview");
    assert.match(await text("#ovQuality"),/2026-12-11 已核验/);
    assert.match(await text("#ovQuality"),/32\/32/);
    assert.equal(await $("[data-ov-sector]").count(),31);
    await click("[data-ov-quality]");
    await $("#progressPanel").waitFor({state:"visible"});
    await press("Escape");
    await click("#locateDay");
    await $("#jump").fill(day);
    await click("#setReplayDay");
    await page.waitForFunction(d=>document.getElementById("ovQuality").innerText.includes(d+" 已核验"),day);
    await loaded();
    assert.equal(await $("#ov-start").inputValue(),start);
    assert.equal(await $("#ov-end").inputValue(),day);
    assert.match(await text(".ov-market"),/-7.62%/);
    assert.match(await text("#ovHint"),/4 个行业逆势上行.*食品饮料/);
    await $("#ov-start").fill("2026-12-05");
    await click("[data-ov-apply]");
    assert.equal(await $("#ov-start").inputValue(),start);
    assert.match(await text("#ovHint"),/已恢复原区间/);
    await click("[data-ov-apply]");
    await page.waitForFunction(()=>!document.getElementById("ovBody").inert);
    assert.equal(await $('[data-ov-period="5"]').getAttribute("aria-pressed"),"false");
    await click('[data-ov-period="5"]');
    await page.waitForFunction(()=>!document.getElementById("ovBody").inert);
    assert.equal(await $('[data-ov-period="5"]').getAttribute("aria-pressed"),"true");
    for(const [b,n] of [["counter",4],["resist",9],["lag",18]]) {
      assert.equal(await text('.ov-bands [data-ov-band='+b+'] b'),String(n));
    }
    await click("#ovHint [data-ov-band]");
    assert.equal(await $("[data-ov-sector]").count(),4);
    assert.match(await text(".ov-industries .ov-foot"),/可选 607 家/);
    await filter("B1");
    await rows(5);
    await filter("cap");
    await rows(0);
    assert.match(await text(".ov-industries .ov-foot"),/命中 1 家/);
    assert.match(await text(".ov-empty"),/市值筛选前 5 家/);
    await click(".ov-empty button");await rows(5);
    await click(".ov-bands [data-ov-band=all]");
    await click(electron+" > span:first-child");await rows(6);
    await click(".ov-filter [data-ov-clear]");await rows(487);
    await click(electron+" [data-ov-b1]");await rows(6);
    await filter("cap");await rows(4);
    const codes=()=>$("[data-ov-stock]").evaluateAll(rows=>rows.map(r=>r.dataset.ovStock));
    const four=await codes();
    assert.equal(four.at(-1),"688781.SH");
    await click("#ovHint [data-ov-filter]");await rows(0);await filter("领先");await rows(4);
    await click("[data-ov-stock-sort=ret]");
    assert.deepEqual(await codes(),[...four].reverse());
    await click('[data-ov-stock="688781.SH"] .member-tags');
    await ready();
    assert.equal(await text("#stockCode"),"688781.SH");
    assert.ok(await $("#capOnly").isChecked());
    assert.equal(await $(".member").count(),4);
    assert.equal(await $("#start").inputValue(),start);
    await page.goBack();
    await loaded();await rows(4);assert.deepEqual(await codes(),[...four].reverse());
    await click("[data-ov-stock-sort=cap]");
    const byCap=await codes();
    await click('.ov-title [data-ov-chart]');await ready();
    assert.equal(await $("#stockSort").inputValue(),"cap");
    assert.deepEqual(await $(".member").evaluateAll(ns=>ns.map(n=>n.dataset.stock)),byCap);
    await click("#overviewLink");await loaded();await rows(4);
    await click('[data-ov-chart="market"]');
    await page.waitForFunction(()=>document.querySelector("#chartPanel").dataset.rows==="1");
    assert.ok(await $("#marketCanvas").isVisible());
    await click("#overviewLink");await loaded();await rows(4);
    await click("#home");await $("#desk").waitFor({state:"visible"});
    await click("#overviewLink");await loaded();await rows(4);
    await click("#watchlistLink");await $("#watchlist").waitFor({state:"visible"});
    await click("#overviewLink");await loaded();await rows(4);
    await click("#research");await $("#researchPool").waitFor({state:"visible"});
    await click("#overviewLink");await loaded();await rows(4);
    for (const width of [1366,1280,1000,390]) {
      await page.setViewportSize({width,height:768});await frame();
      assert.equal(await page.evaluate(()=>document.body.scrollWidth),width);
    }
    await page.setViewportSize({width:1366,height:768});
    await click('[data-ov-mode=chips]');
    await click('[data-ov-level=L2]');
    await page.waitForFunction(()=>document.querySelectorAll("[data-ov-sector]").length===131);
    await click('[data-ov-period="20"]');
    await page.waitForFunction(()=>document.getElementById("ov-start").value==="2026-11-09");
    assert.match(await text(".ov-market"),/全 A · 活筹/);
    console.log("总览首屏、强弱与筛选、跨页返回、排序、层级、口径及交易日区间通过");
    const job=await (await page.request.get(origin+"/terminal/api/status")).json();
    const fake=async state=>{await page.evaluate(job=>window.MarketOverview.status(job),state);await frame();};
    const incomplete={...job,stage:"blocked",targetDay:"2026-12-14",sessions:[]};
    await fake(incomplete); assert.ok(await $("#ovBody").isVisible());
    assert.match(await text("#ovQuality"),/目标日 2026-12-14 待核/);
    const mismatch={...job,sessions:job.sessions.map(row=>row.day===day?{...row,benchmarks:31}:row)};
    for(const broken of [mismatch,{stage:"offline"},{...incomplete,verifiedDay:null}]) {
      await fake(broken);
      assert.ok(await $("#ovBody").isHidden());
      assert.equal(await $("#ovHint").count(),0);
      await fake(job);await loaded();
    }
    // Limit missing-input simulation to this temporary browser's in-memory snapshot.
    await page.evaluate(d=>{
      const s=window.terminalSearch.current(d).sectors.find(r=>r.id===document.querySelector('[data-ov-sector][aria-selected=true]').dataset.ovSector);
      for (const x of s.stocks) x.cap=x.white=x.excess=null;
      window.MarketOverview.refresh();
    },day);
    await click(".ov-filter [data-ov-clear]");
    for (const key of ["白>黄","领先","cap"]) assert.equal(await text('.ov-filter [data-ov-filter="'+key+'"] b'),"—");
    await filter("cap");
    assert.match(await text(".ov-empty"),/暂不可判/);
    assert.equal(await text('[data-ov-sector][aria-selected=true] [data-ov-matches]'),"—");
    await click("[data-ov-sector-sort=matches]");
    assert.equal(await $(".ov-title strong").innerText(),"暂不可判");
    await click("#locateDay");
    await $("#jump").fill("20261202");
    await click("#setReplayDay");
    await page.waitForFunction(()=>document.querySelector("#ovQuality").innerText.includes("未完整核验"));
    assert.ok(await $("#ovBody").isHidden());
    await click("#home");await $("#desk").waitFor({state:"visible"});
    assert.deepEqual(errors,[]);
    console.log("未核验、离线、基准不足时清除分析，待核目标日保留上个已核验复盘日");
  } finally {
    if(browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
