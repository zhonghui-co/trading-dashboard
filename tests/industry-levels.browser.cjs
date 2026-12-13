// Run with Playwright and the published 2026-12-11 sample. Never use a running desk.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { chromium } = require("playwright");

const day = "2026-12-07", start = "2026-11-30", release = "20261211-3edaf725";
const temp = mkdtempSync(join(tmpdir(), "industry-levels-"));
const server = spawn("python3", ["-Bu", "-c", [
  "from dashboard import Handler, DashboardServer, Path, market_pipeline, store",
  "from sys import argv",
  "fixture=market_pipeline.release_root(argv[2])",
  "assert fixture, 'Missing local market sample '+argv[2]",
  // Pin both GETs and new card POSTs to the same archive, even after a market update.
  "store.release_root=lambda:fixture",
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
    const query = () => new URL(page.url()).searchParams;
    const row = id => '.listrow[data-sector="' + id + '"]';
    const members = () => $("#members [data-stock]").evaluateAll(els => els.map(el => el.dataset.stock));
    const frame = () => page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const ready = async () => {
      await page.waitForFunction(() => !document.querySelector("#desk")?.inert &&
        document.querySelector("#stockCanvas")?.width > 300 && !document.querySelector("#stockCanvas").hidden);
      await frame();
    };
    const level = async value => {
      await click("[data-industry-level=" + value + "]");
      await page.waitForFunction(expected =>
        (new URL(location.href).searchParams.get("level") || "L2") === expected, value);
      await ready();
    };
    const density = async () => {
      const [sectors,stocks] = await page.evaluate(() => [".listrow",".member"].map(selector =>
        [...document.querySelectorAll(selector)].filter(row => {
          const box = row.getBoundingClientRect(), bounds = row.parentElement.getBoundingClientRect();
          return box.top >= bounds.top+22 && box.bottom <= bounds.bottom+0.1;
        }).length));
      assert.ok(sectors >= 25 && stocks >= 18, "可见行业、个股行数 " + [sectors,stocks]);
      assert.deepEqual(await page.evaluate(() => [document.body.scrollWidth,document.body.scrollHeight]),[1366,768]);
      for (const selector of ["#filters","#sectorList"]) {
        assert.equal(await $(selector).evaluate(el => el.scrollWidth-el.clientWidth),0,selector);
      }
    };
    const board = async (id,name,total,size,change,close) => {
      assert.equal(await $('.listrow[data-sector$=".SI"]').count(),total);
      assert.equal(await $(row(id)).getAttribute("aria-selected"),"true");
      assert.ok((await text(row(id))).includes(change),name+" 表格涨幅");
      assert.ok((await text("#sectorName")).includes(name));
      assert.ok((await text("#sectorLegend")).includes(change+"%"),name+" K 线区间涨幅");
      assert.ok((await text("#sectorRead")).includes("收 "+close),name+" K 线收盘");
      assert.ok((await text("#memberTitle")).includes(name));
      assert.equal((await members()).length,size);
      assert.equal(await $("#start").inputValue(),start);
      assert.equal(await $("#end").inputValue(),day);
      assert.equal(await $("#day").inputValue(),day);
    };
    const chip = "801081.SI", electronics = "801080.SI", cement = "801711.SI";
    const checkChild = () => board(chip,"半导体",131,180,"-10.79","2455.84");
    const checkParent = () => board(electronics,"电子",31,487,"-11.18","4545.74");
    // A mouse crossing the chart on its way from a member to a level button
    // changes the live readout, never the chosen date or replay boundary.
    const latest = "2026-12-11", symbol = "688781.SH";
    const sample = new URLSearchParams({feed:"native",day:latest,book:"practice",release,level:"L1",sector:electronics,code:symbol});
    await page.goto(origin+"/?"+sample);
    await ready();
    await click('[data-stock="'+symbol+'"]');
    const crossAndSwitch = async (next, sectorName, located) => {
      const range = await text("#range");
      const box = await $("#sectorCanvas").boundingBox();
      await page.mouse.move(box.x+box.width*.32,box.y+box.height*.5,{steps:16});
      await frame();
      assert.notEqual(await text("#range"),range,"十字线曾经过别的 K 线");
      assert.equal(await $("#locateDay").inputValue(),located);
      const request = page.waitForRequest(req=>new URL(req.url()).pathname==="/terminal/api/snapshot");
      await level(next);
      const params = new URL((await request).url()).searchParams;
      assert.equal(params.get("level"),next);
      assert.equal(params.get("day"),latest);
      assert.equal(await $("#locateDay").inputValue(),located,"切换层级保留顶栏定位日");
      assert.equal(await $("#day").inputValue(),latest);
      assert.equal(query().get("day"),latest);
      assert.equal(await $("#start").inputValue(),"2026-12-04");
      assert.equal(await $("#end").inputValue(),latest);
      assert.equal(await text("#stockCode"),symbol);
      assert.equal(await text("#sectorName"),sectorName);
      assert.ok((await text("#quoteDay")).includes(latest));
      assert.equal(await text("#range"),range,"回到定位日并保持可见区间、根数");
    };
    await crossAndSwitch("L2","光学光电子",latest);
    await click("#locateDay");
    await $("#jump").fill("20260901");
    await press("Enter");
    await frame();
    await crossAndSwitch("L1","电子","2026-09-01");
    console.log("切换行业层级保留最新复盘日、主动定位日及相同图窗，忽略路过的十字线。");
    const params = new URLSearchParams({day,start,end:day,release,feed:"native",book:"practice",sector:chip});
    await page.goto(origin+"/?"+params);
    await ready();
    assert.equal(await $("#book").inputValue(),"practice");
    await checkChild();
    await density();
    const original = await text("#stockCode");
    const childCodes = new Set(await members());
    await level("L1");
    await checkParent();
    await density();
    assert.equal(await text("#stockCode"),original);
    const parentCodes = await members();
    assert.ok([...childCodes].every(c => parentCodes.includes(c)));
    const other = parentCodes.findIndex((c,i) => i > 0 && !childCodes.has(c));
    assert.ok(other > 0);
    await click('[data-stock="'+parentCodes[other-1]+'"]');
    await press("ArrowDown");
    await ready();
    assert.equal(await text("#stockCode"),parentCodes[other]);
    await checkParent();
    await click('[data-stock="'+original+'"]');
    await ready();
    console.log("三栏同步展示电子 487 只、半导体 180 只，行业图、区间涨幅和一级跨行业翻股通过。");

    await click("#sectorFlows");
    await page.waitForFunction(() => /净 [+-]?\d/.test(document.querySelector("#sectorRead").innerText));
    assert.match(await text("#sectorRead"),/496\/496/);
    await click("#loadYear");
    await page.waitForURL(/historyStart=/);
    await ready();
    await page.waitForFunction(() => /净 [+-]?\d/.test(document.querySelector("#sectorRead").innerText));
    await $("#stockCanvas").focus();
    await press("Home");
    await press("p");
    await press("End");
    await frame();
    const pin = query().get("pin");
    assert.equal(pin,"2024-12-09");
    const context = async () => {
      assert.equal(query().get("pin"),pin);
      assert.equal(query().get("historyStart"),pin);
      assert.equal(await $("#start option").first().getAttribute("value"),pin);
      assert.equal(await $("#start").inputValue(),start);
      assert.equal(await $("#end").inputValue(),day);
    };
    await level("L2");
    await checkChild();
    await context();
    assert.equal(await text("#stockCode"),original);
    await level("L1");
    await checkParent();
    await context();
    await page.reload();
    await ready();
    await checkParent();
    await context();

    // Compare each clickable cell to the filtered symbols, not just a total.
    const patterns = ["B1","B2","单针","首砖"];
    const counts = async (id, expected) => {
      for (const [i,label] of patterns.entries()) {
        const cell = row(id)+' [data-pattern="'+label+'"]';
        assert.equal((await text(cell)).trim(),String(expected[i]),id+" "+label);
      }
    };
    const sortByCount = async (key,label) => {
      const read = () => $('.listrow [data-pattern="'+label+'"]').evaluateAll(cells =>
        cells.map(c => Number(c.textContent.trim())).filter(Number.isFinite));
      const header = "[data-sector-sort="+key+"]";
      await click(header);
      const first = await read();
      assert.equal(await $(".listrow").first().locator("span").first().innerText(),"1",label+" 首行名次");
      assert.ok(new Set(first).size > 1);
      const sorted = [...first].sort((a,b) => a-b);
      if (first[0] > first.at(-1)) sorted.reverse();
      assert.deepEqual(first,sorted,label+" 按命中家数排序");
      await click(header);
      assert.deepEqual(await read(),sorted.reverse(),label+" 反向排序");
    };
    const matches = async (id,label,count) => {
      await click(row(id)+' [data-pattern="'+label+'"]');
      await frame();
      const expected = await page.evaluate(([day,id,label]) => window.terminalSearch.current(day)
        .sectors.find(s => s.id===id).stocks.filter(x=>x.signals.includes(label)).map(x=>x.code),[day,id,label]);
      assert.equal(expected.length,count);
      const result = await members();
      assert.deepEqual(result.sort(),expected.sort());
      await context();
      return result;
    };
    await click("[data-tab=b1]");
    await counts(electronics,[6,0,16,0]);
    for (const [i,key] of ["b1","b2","needle","brick"].entries()) await sortByCount(key,patterns[i]);
    await matches(electronics,"单针",16);
    const needleRows = await members();
    assert.equal(await text("#stockCode"),needleRows[0]);
    await press("ArrowDown");
    await ready();
    assert.equal(await text("#stockCode"),needleRows[1]);
    assert.equal(await $(row(electronics)).getAttribute("aria-selected"),"true");
    await matches(electronics,"B2",0);
    await matches(electronics,"B1",6);
    await click("[data-tab=sector]");
    await click(row(electronics));
    await ready();
    await checkParent();

    await click("#makeCase");
    await $("#thesis").fill("验证一级行业建卡的图证和同层级回放");
    const saving = page.waitForResponse(r => r.request().method()==="POST" &&
      new URL(r.url()).pathname==="/trade/cases");
    await click("#caseForm .primary");
    assert.equal((await saving).status(),201);
    await page.waitForURL("**/desk?*#cases");
    const result = await page.request.get(origin+"/trade/cases?book=practice&day="+day);
    const {cases:[{evidence}]} = await result.json();
    assert.equal(evidence.sector.id,electronics);
    assert.equal(evidence.stock.sectorId,electronics);
    assert.equal(evidence.terminal.level,"L1");
    assert.equal(evidence.terminal.sectorId,electronics);
    assert.equal(evidence.terminal.sectorActivity.toFixed(2),"-11.18");
    assert.equal(evidence.terminal.pin,pin);
    await $("#replay-terminal").waitFor();
    assert.equal(new URL(await $("#back-terminal").getAttribute("href"),origin).searchParams.get("level"),"L1");
    await click("#replay-terminal");
    await ready();
    assert.equal(query().get("level"),"L1");
    await checkParent();
    await context();
    assert.equal(new URL(await $("#attachedCases a").first().getAttribute("href"),origin).searchParams.get("level"),"L1");
    console.log("已核对一级资金、跨年度钉点、刷新与交易卡一级图证回放。");

    await level("L2");
    await click("[data-tab=b1]");
    await counts(chip,[1,0,11,0]);
    await counts(cement,[0,2,0,1]);
    await matches(chip,"单针",11);
    const b2 = await matches(cement,"B2",2);
    const brick = await matches(cement,"首砖",1);
    assert.equal(new Set([...b2,...brick]).size,2);
    assert.deepEqual(errors,[]);
    console.log("已核对两级定式四列、点击换名单、水泥 B2 与首砖去重。");
  } finally {
    if (browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
