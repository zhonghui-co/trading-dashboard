// Playwright + local archive. The private loopback server has its own ledger.
// The status fixture never launches a real update or edits the installed archive.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const assert = require("node:assert/strict");
const temp = mkdtempSync(join(tmpdir(), "nav-proof-"));
const server = spawn("python3", ["-B", "-u", "-c", [
  "from dashboard import Handler, DashboardServer, Path",
  "from sys import argv",
  "Handler.ledger_path=Path(argv[1])/'isolated.db'",
  "Handler.workspace_path=Path(argv[1])/'workspace.db'",
  "Handler.journal_path=Path(argv[1])/'journal.db'",
  "Handler.log_message=lambda *args: None",
  "server=DashboardServer(('127.0.0.1',0),Handler)",
  "print(server.server_port)",
  "server.serve_forever()",
].join("\n"), temp], { cwd: join(__dirname, ".."), stdio: ["ignore", "pipe", "inherit"] });

(async () => {
  let browser;
  try {
    const port = Number((await once(server.stdout, "data"))[0]);
    assert.ok(port);
    const origin = "http://127.0.0.1:" + port;
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
    const p = await browser.newPage({ viewport: {width: 1366, height: 768} });
    p.setDefaultTimeout(12000);
    const errs = [];
    p.on("pageerror", e => { errs.push(e.message); console.error(e); });
    const $ = sel => p.locator(sel);
    const click = s => $(s).first().click();
    const text = s => $(s).innerText();
    const press = value => p.keyboard.press(value);
    const ready = async () => p.waitForFunction(
      () => document.querySelector("#stockCanvas")?.width > 300 &&
            !document.querySelector("#stockCanvas").hidden && !document.querySelector("#desk").inert);
    const sample = origin + "/?feed=native&day=2026-12-07&code=000158.SZ";
    await p.goto(sample);
    await ready();
    for (const [width,height,left,right] of [[1280,720,23,15], [1440,900,30,23], [1366,768,25,18]]) {
      await p.setViewportSize({width, height});
      const read = await p.evaluate(() => {
        const count = sel => [...document.querySelectorAll(sel)].filter(el => {
          const r = el.getBoundingClientRect(), box = el.parentElement.getBoundingClientRect();
          return r.top >= box.top + 22 && r.bottom <= box.bottom + 0.1;
        }).length;
        const header = document.querySelector("body > .top");
        const footer = document.querySelector(".bottom");
        return {
          rows:[count(".listrow"), count(".member")], body:[document.body.scrollWidth, document.body.scrollHeight],
          header:[header.offsetHeight,header.scrollWidth], footer:footer.scrollWidth,
        };
      });
      console.log(width, height, read);
      assert.ok(read.rows[0] >= left && read.rows[1] >= right);
      assert.deepEqual(read.body,[width,height]);
      assert.deepEqual(read.header,[44,width]);
      assert.equal(read.footer,width);
    }
    if (process.env.NAV_SCREENSHOT) await p.screenshot({path:process.env.NAV_SCREENSHOT});
    assert.equal(await text("#stockCode"), "000158.SZ");
    // Level one is a parent key. No rows are inserted, no indicators are recomputed.
    const ids = () => $(".listrow").evaluateAll(rows => rows.map(row => row.dataset.sector));
    const parents = await p.evaluate(() => Object.fromEntries(window.terminalSearch.current("2026-12-07")
      .sectors.map(s=>[s.id, s.l1])));
    const originalOrder = await ids();
    const parentOrder = new Intl.Collator("zh-CN-u-co-pinyin");
    const grouped = (order,sign) => [...order].sort((a,b) => parents[a] && parents[b]
      ? sign * parentOrder.compare(parents[a],parents[b]) : Number(!parents[a])-Number(!parents[b]));
    await click("#groupL1");
    assert.deepEqual(await ids(),grouped(originalOrder,1));
    assert.equal(await $(".listrow[aria-selected=true] span").first().textContent(),"计算机");
    assert.equal(await text("#stockCode"),"000158.SZ");
    assert.equal(await $(".listrow.parent-start").count(),new Set(Object.values(parents)).size);
    await click("[data-parent-sort]");
    assert.deepEqual(await ids(),grouped(originalOrder,-1));
    await $("#search").fill("计算机");
    assert.deepEqual(await ids(),originalOrder.filter(id=>parents[id]==="计算机"));
    await $("#search").fill("");
    await click("#reverse");
    const sortedAsc=await ids();
    await click("#groupL1");
    const flatAsc=await ids();
    assert.notDeepEqual(flatAsc,originalOrder);
    assert.deepEqual(sortedAsc,grouped(flatAsc,-1));
    await click("#reverse");
    assert.deepEqual(await ids(),originalOrder);
    for (const tab of ["flow","trend","b1","width"]) {
      await click("[data-tab="+tab+"]");
      const rows=await ids();
      await click("#groupL1");
      assert.deepEqual(await ids(),grouped(rows,-1));
      assert.equal(await $("#sectorList").evaluate(el=>el.scrollWidth-el.clientWidth),0);
      await click("#groupL1");
    }
    await click("[data-tab=sector]");
    await click("#groupL1");
    const ranked=await ids();
    await click(".listrow");
    await press("ArrowDown");
    assert.equal(await $(".listrow[aria-selected=true]").getAttribute("data-sector"), ranked[1]);
    await click("#sectorGrid");
    await $(".tc-tile canvas").first().waitFor();
    const names=await $(".listrow > :nth-child(2)").allTextContents();
    const title=await $(".tc-tile canvas").nth(1).getAttribute("aria-label");
    assert.equal(title,names[1]+" 日 K 线");
    await press("Escape");
    await click("#groupL1");
    await click('[data-sector="801103.SI"]');
    await click('[data-stock="000158.SZ"]');
    for (const query of ["CSBM", "csbm", "000158", "常山北明"]) {
      await press("Control+k");
      await $("#locatorDialog input").fill(query);
      assert.match(await text("#locatorResults [aria-selected=true]"), /000158.SZ.*常山北明/s);
      await press("Escape");
    }
    await click("#openLocator");
    await $("#locatorDialog input").fill("无匹配证券");
    assert.match(await text("#locatorResults"), /没有匹配/);
    await $("#locatorDialog input").fill("ZGYH");
    assert.ok(await $("#locatorResults button").count() >= 2);
    await press("ArrowDown");
    assert.equal(await $("#locatorResults [aria-selected=true]").getAttribute("data-index"), "1");
    await press("Escape");
    const readContext = () => p.evaluate(() => {
      const el = id => document.getElementById(id);
      return [location.search, el("day").value, el("stockCode").textContent, el("start").value, el("end").value,
        el("sectorList").scrollTop, el("members").scrollTop, el("viewRange").textContent,
        el("pin").textContent, el("stockSearch").value, el("search").value,
        [...document.querySelectorAll("#signalFilters [aria-pressed=true]")].map(b=>b.dataset.filter)];
    });
    await click("#openNotes");
    await $("#reason").press("?");
    assert.equal(await $("#reason").inputValue(), "?");
    assert.equal(await $("#peek").isVisible(), false);
    await press("Escape");
    await click("[data-filter='白>黄']");
    await press("p");
    await p.waitForFunction(() => document.querySelector("#pin").getAttribute("aria-pressed")==="true");
    const initial = await readContext();
    await click("#openLocator");
    await $("#locatorDialog input").fill("GZMT");
    await press("Enter");
    await $("#backList").waitFor();
    assert.equal(await text("#stockCode"), "600519.SH");
    assert.match(await text("#backList"), /筛选外/);
    await click("#backList");
    assert.deepEqual(await readContext(), initial);
    await click("[data-filter='全部']");
    await $(".member").nth(2).click();
    for (let i=0; i<3; i++) await press("ArrowDown");
    const before = await readContext();
    const next = await $(".member[aria-selected=true] + .member").getAttribute("data-stock");
    await press("?");
    await $("#helpPanel").waitFor();
    await press("Escape");
    assert.deepEqual(await readContext(), before);
    await click("[data-view=cases]");
    await $("#moduleDialog[open]").waitFor();
    const child = p.frameLocator("#moduleFrame");
    await child.locator("#cases-view").waitFor();
    await p.waitForFunction(() => document.getElementById("moduleFrame").contentDocument.getElementById("asof")?.value);
    assert.equal(await child.locator("#asof").inputValue(), "2026-12-07");
    assert.equal(await child.locator("#book").inputValue(), "practice");
    await child.locator("body").evaluate(el => { el.dataset.moduleProbe="loaded"; });
    await click("[data-module=review]");
    await child.locator("#review-view").waitFor();
    await click("[data-module=research]");
    await child.locator("#research-view").waitFor();
    assert.equal(await child.locator("body").getAttribute("data-module-probe"), "loaded");
    assert.equal(await child.locator("#search").inputValue(),before[2]);
    await child.locator("#view-title").click();
    await press("Control+k");
    await $("#locatorDialog").waitFor();
    assert.match(await text("#locatorDialog time"), /2026-12-07/);
    await press("Escape");
    assert.equal(await $("#moduleDialog").isVisible(),true);
    await child.locator("#view-title").click();
    await press("Escape");
    await $("#moduleDialog").waitFor({state: "hidden"});
    assert.deepEqual(await readContext(), before);
    await press("ArrowDown");
    assert.equal(await text("#stockCode"),next);
    await click("#tools");
    assert.match(await $("#journalLink").getAttribute("href"), /day=2026-12-07/);
    await press("Escape");

    // Only the visible month exists. No unlisted session may be typed through.
    assert.equal(await $("#dateJump, select#day, #day option").count(),0);
    await click("#locateDay");
    assert.equal(await $("#dateDays button").count(),31);
    assert.equal(await $("#dateDays [aria-current]").getAttribute("data-date"),"2026-12-07");
    assert.ok(await $('#dateDays [data-date="2026-12-06"]').isDisabled());
    assert.ok(await $('#dateDays [data-date="2026-12-31"]').isDisabled());
    await click('[data-month="-12"]');
    assert.match(await text("#dateMonth"),/2025 年 12 月/);
    await click('[data-month="-1"]');
    assert.equal(await $("#dateDays button").count(),30);
    await click('[data-month="1"]');
    await click('[data-month="12"]');
    assert.match(await text("#dateMonth"),/2026 年 12 月/);
    await $("#jump").fill("20261206");
    await press("Enter");
    assert.match(await text("#jumpMessage"),/无该日归档.*2026-12-04/);
    await click("#setReplayDay");
    assert.ok(await $("#dateDialog").isVisible());
    await click('#dateDays [data-date="2026-12-08"]');
    assert.equal(await $("#jump").inputValue(),"2026-12-08");
    assert.match(await text("#jumpMessage"),/超过复盘截止日/);
    assert.equal(await $("#day").inputValue(),"2026-12-07");
    await click('#dateDays [data-date="2026-12-04"]');
    assert.equal(await $("#locateDay").inputValue(),"2026-12-04");
    assert.equal(await $("#day").inputValue(),"2026-12-07");
    await click("#next");
    assert.equal(await $("#locateDay").inputValue(),"2026-12-07");
    await click("#prev");
    assert.equal(await $("#locateDay").inputValue(),"2026-12-04");
    for (const raw of ["20261130","2026-12-07"]) {
      await click("#locateDay");
      await $("#jump").fill(raw);
      await press("Enter");
      assert.equal(await $("#locateDay").inputValue(),raw === "20261130" ? "2026-11-30" : raw);
      assert.equal(await $("#day").inputValue(),"2026-12-07");
      assert.equal(await text("#stockCode"),next);
    }

    // Simulate a pending day outside the installed calendar as the archive advances.
    const archiveDay = await $("#locateDay").getAttribute("data-latest");
    const nextDate = new Date(archiveDay + "T00:00:00Z");
    do { nextDate.setUTCDate(nextDate.getUTCDate() + 1); } while ([0, 6].includes(nextDate.getUTCDay()));
    const targetDay = nextDate.toISOString().slice(0, 10);
    let state = {
      stage:"blocked", targetDay, archiveDay, verifiedDay:null,
      message:"仅缺官方基准", details:["申万一级 30/31", targetDay + " · 801010.SI"],
    };
    let retries = 0;
    await p.route("**/terminal/api/status", route => route.fulfill({json:state}));
    await p.route("**/terminal/api/retry", route => {
      assert.equal(route.request().method(), "POST");
      assert.deepEqual(route.request().postDataJSON(), {});
      retries++;
      state = { ...state, stage:"checking", running:true, done:4, total:6, message:"核验中" };
      return route.fulfill({json:state});
    });
    await click("#stage");
    // The installed archive can already show the same pending day before the fixture arrives.
    await p.waitForFunction(day => {
      const stage = document.querySelector("#stage");
      return stage.title==="仅缺官方基准" && stage.innerText.includes(day.slice(5) + " 数据未齐");
    }, targetDay);
    assert.match(await text("#progressList"), /30\/31/);
    assert.equal(await text("#progressList summary"), targetDay + " · 申万一级收盘缺 1 项");
    await click("#progressList summary");
    assert.match(await text("#progressList"), /801010\.SI/);
    assert.equal(await $("#switchDay").isVisible(),false);
    assert.equal(await $("#pendingDate").isDisabled(),true);
    assert.equal(await $("#pendingDate").textContent(),targetDay + " · 待核验");
    await click("#retry");
    await p.waitForFunction(() => document.querySelector("#stage").innerText.includes("4/6"));
    assert.equal(await $("#progressList details[open]").count(), 1);
    assert.equal(retries,1);
    state = { ...state, stage:"fetching", targetDay:"2027-01-04", done:14916, total:25221 };
    await p.waitForFunction(() => document.querySelector("#stage").innerText.includes("2027-01-04"));
    for (const width of [1366,1280,1200,1100,1024,1000,390,360]) {
      await p.setViewportSize({width,height:768});
      const bounds = await p.evaluate(() => {
        const top = document.querySelector("body > .top");
        return [top.scrollWidth, document.body.scrollWidth, top.offsetHeight];
      });
      console.log("长进度", width, bounds);
      assert.equal(bounds[0],width);
      assert.equal(bounds[1],width);
      if (width >= 1000) assert.equal(bounds[2],44);
      for (const selector of [".refbar", ".chart-toolbar", ".toolbar-end"]) {
        assert.equal(await $(selector).evaluate(node=>node.scrollWidth-node.clientWidth),0,selector+" at "+width);
      }
    }
    await p.setViewportSize({width:1366,height:768});
    state = { ...state, stage:"failed", running:false, message:"核验失败", details:["官方基准待核"] };
    await p.waitForFunction(() => document.querySelector("#stage").innerText.includes("核验失败"));
    assert.equal(await $("#switchDay").isVisible(),false);
    await press("Escape");
    await click("#research");
    await $("#researchPool:visible").waitFor();
    state = { ...state, stage:"ready", running:false, verifiedDay:state.targetDay, message:"通过", details:[] };
    await click("#stage");
    await $("#switchDay").waitFor();
    assert.equal(await $("#day").inputValue(),"2026-12-07");
    assert.equal(await $("#pendingDate").evaluate(node=>node.hidden && !node.textContent),true);
    // Do not request a synthetic publication date from the actual archive.
    await p.route(origin + "/?*", route => route.fulfill({contentType:"text/html",body:"<main>OK</main>"}));
    await click("#switchDay");
    await p.waitForURL(url => url.searchParams.get("day") === state.targetDay);
    assert.equal(new URL(p.url()).hash, "#pool");
    const target = new URL(p.url()).searchParams;
    for (const key of ["start", "end", "pin", "viewEnd", "release", "segUniverse"]) assert.equal(target.has(key),false);
    assert.equal(target.get("code"),next);
    assert.equal(target.get("feed"),"native");
    assert.deepEqual(errs, []);
    console.log("通过顶栏密度、拼音定位、筛选外返回、跨页和更新门禁交互。");
  } finally {
    server.kill();
    if (browser) await browser.close();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error => { console.error(error); process.exitCode=1; });
