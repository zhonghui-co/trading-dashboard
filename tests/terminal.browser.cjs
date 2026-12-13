// Optional end-to-end test with Playwright and the local historical archive.
// A private loopback server is mandatory here: creating cards against a running user's ledger is unsafe.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const assert = require("node:assert/strict");
const temp = mkdtempSync(join(tmpdir(), "terminal-proof-"));
const server = spawn(
  "python3",
  [
    "-B",
    "-u",
    "-c",
    [
      "from dashboard import Handler, DashboardServer, Path",
      "from sys import argv",
      "Handler.ledger_path=Path(argv[1])/'isolated.db'",
      "Handler.workspace_path=Path(argv[1])/'workspace.db'",
      "Handler.journal_path=Path(argv[1])/'journal.db'",
      "Handler.log_message=lambda *args: None",
      "server=DashboardServer(('127.0.0.1',0),Handler)",
      "print(server.server_port)",
      "server.serve_forever()",
    ].join("\n"),
    temp,
  ],
  { cwd: join(__dirname, ".."), stdio: ["ignore", "pipe", "inherit"] },
);
(async () => {
  let browser;
  try {
    const port = Number((await once(server.stdout, "data"))[0]);
    assert.ok(port);
    const origin = "http://127.0.0.1:" + port;
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
    const p = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errs = [];
    p.on("pageerror", (e) => {
      errs.push(e.message);
      console.error(e);
    });
    p.on("requestfailed", (r) => console.error(r.url(), r.failure()));
    p.setDefaultTimeout(35000);
    const $ = (s) => p.locator(s),
      click = (s) => $(s).click(),
      text = (s) => $(s).innerText(),
      row = (s, name) => $(s).filter({ hasText: name });
    const go = async (day) => {
      await click("#locateDay");
      await $("#jump").fill(day);
      await click("#setReplayDay");
      await p.waitForFunction(d => !document.querySelector("#desk").inert &&
        document.querySelector("#day").value === d && new URLSearchParams(location.search).get("day") === d, day);
    };
    const ready = async () => {
      await p.waitForFunction(
        () =>
          document.querySelector("#stockCanvas")?.width > 300 &&
          !document.querySelector("#stockCanvas").hidden &&
          !document.querySelector("#desk").inert,
      );
    };
    const read = () =>
      p.evaluate(() =>
        [".listrow", ".member"]
          .map(
            (s) =>
              [...document.querySelectorAll(s)].filter((x) => {
                let r = x.getBoundingClientRect(),
                  t = x.parentElement.getBoundingClientRect();
                return r.top >= t.top + 22 && r.bottom <= t.bottom + 0.1;
              }).length,
          )
          .concat(document.body.scrollWidth, document.body.scrollHeight),
      );
    const sample = origin + "/?day=2025-06-24&start=2025-06-20&end=2025-06-24&code=688230.SH";
    await p.goto(sample);
    await ready();
    const density = await read();
    console.log("首屏", density);
    assert.ok(density[0] >= 25 && density[1] >= 18);
    assert.deepEqual(density.slice(2), [1366, 768]);
    assert.equal(await $("#feed").count(), 0);
    assert.equal(await $("#exitReplay").isVisible(), true);
    assert.equal(await $(".listrow").count(), 125);
    assert.equal(await $(".member").count(), 160);
    assert.match(await text("#marketGain"), /5.33/);
    assert.match(await text("#sectorLegend"), /13.07/);
    assert.match(await text("#quoteGrid"), /11.18%.*3\/160/);
    assert.match(await text("#quoteGrid"), /160\/160/);
    assert.match(await text(".member[aria-selected=true]"), /7.40/);
    if (process.env.SCREENSHOT) await p.screenshot({ path: process.env.SCREENSHOT });
    await p.setViewportSize({ width: 1440, height: 900 });
    const bigger = await read();
    console.log("大屏", bigger);
    assert.ok(bigger[0] >= 30 && bigger[1] >= 23);
    assert.deepEqual(bigger.slice(2), [1440, 900]);
    await p.setViewportSize({ width: 1366, height: 768 });
    const order = await text("#members");
    const zoom = async (dy, length) => {
      await $("#stockCanvas").evaluate((canvas,dy) => {
        const box=canvas.getBoundingClientRect();
        canvas.dispatchEvent(new WheelEvent("wheel",{clientX:box.right-2,clientY:box.top+20,deltaY:dy,cancelable:true}));
      },dy);
      await p.waitForFunction(n=>document.querySelector("#range").textContent.includes(n+" 根"),length);
    };
    assert.match(await text("#range"), /100 根/);
    await zoom(60,120);
    // Verify all pairs, and single-chart toggles in both directions.
    const layers = ["market", "sector", "stock"];
    const visible = () => $(".chartunit:visible canvas").evaluateAll(nodes => nodes.map(x => x.id.replace("Canvas","")));
    const graphState = () => p.evaluate(() => ["day","start","end","stockCode","pin","range"].map(id => {
      const el = document.getElementById(id);
      return el.value || el.textContent;
    }));
    await $("#stockCanvas").focus();
    await p.keyboard.press("ArrowLeft");
    await p.keyboard.press("p");
    await p.waitForFunction(() => document.querySelector("#pin").textContent.includes("06-23"));
    const baseline = await graphState();
    for (const layer of layers) {
      await click("[data-layer=" + layer + "]");
      assert.deepEqual(await visible(), layers.filter(k => k !== layer));
      assert.deepEqual(await graphState(), baseline);
      assert.equal(await $("[data-layer="+layer+"]").getAttribute("aria-pressed"), "false");
      await click("#restoreCharts");
    }
    await click("[data-layer=market]");
    await click("[data-layer=sector]");
    assert.ok(await $("[data-layer=stock]").isDisabled());
    await click("#restoreCharts");
    await click("#pin");
    for (const layer of layers) {
      const canvas = $("#"+layer+"Canvas");
      await canvas.dblclick();
      assert.deepEqual(await visible(), [layer]);
      assert.ok((await canvas.boundingBox()).height > 520);
      await canvas.dblclick();
      assert.deepEqual(await visible(), layers);
      assert.deepEqual((await graphState()).slice(0,4), baseline.slice(0,4));
    }
    await click("[data-layer=market]");
    await $("#sectorCanvas").dblclick();
    assert.deepEqual(await visible(), ["sector"]);
    await $("#sectorCanvas").dblclick();
    assert.deepEqual(await visible(), layers);
    assert.equal(new URL(p.url()).searchParams.has("charts"),false);
    await $("#stockCanvas").click({position:{x:110,y:40}});
    // Cursor labels paint on the next animation frame. The previous
    // double-click at the centre may also have left a valid date.
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const picked=await text("#cursorDay");
    assert.ok(picked.endsWith((await text("#range")).slice(-5)));
    await $("#marketCanvas").hover({position:{x:340,y:35}});
    await p.waitForFunction(day=>!document.querySelector("#range").textContent.endsWith(day),picked.slice(-5));
    assert.equal(await text("#cursorDay"),picked);
    await zoom(-60,100);
    assert.equal(await text("#members"), order);
    await click("[data-stock-sort=changePct]");
    assert.ok(await $("#members").evaluate(list => {
      const row = list.querySelector("[aria-selected=true]").getBoundingClientRect();
      return row.top >= list.querySelector(".memberhead").getBoundingClientRect().bottom &&
        row.bottom <= list.getBoundingClientRect().bottom + 1;
    }), "排序后当前股应在列表内完整可见");
    assert.match(await text("#memberPosition"), /160\//);
    await click("[data-stock-sort=ret]");
    await $("#stockSearch").fill("芯导科技");
    await $("#stockSearch").press("Enter");
    await click("button[data-tab=b1]");
    await row(".listrow", "半导体").locator("[data-pattern=B1]").click();
    assert.equal(await $(".member").count(), 1);
    await click("button[data-tab=sector]");
    assert.equal(await $("#stockSearch").inputValue(), "芯导科技");
    await $("#stockSearch").fill("");
    await click("button[data-tab=b1]");
    await row(".listrow", "小金属").locator("[data-pattern=B1]").click();
    assert.equal(await $(".member").count(), 11);
    assert.ok((await $(".member").allInnerTexts()).every((t) => t.includes("B1")));
    await p.keyboard.press("ArrowDown");
    await row(".listrow", "小金属").locator("[data-pattern=B1]").click();
    await click("button[data-tab=sector]");
    await row(".listrow", "半导体").click();
    await click("[data-filter=缩量]");
    assert.equal(await $(".member").count(), 56);
    await click("#presets");
    await $("#presetName").fill("回看");
    await click("#presetForm .primary");
    await p.keyboard.press("Escape");
    await click("[data-filter=全部]");
    await click("#presets");
    await click("[data-apply='0']");
    assert.equal(await $(".member").count(), 56);
    await click("[data-filter=全部]");
    await click("#stockGrid");
    await click("[data-count='16']");
    assert.equal(await $(".tc-tile").count(), 16);
    await click(".tc-next");
    await $(".tc-tile").nth(3).dblclick();
    await $("#gridHost").waitFor({ state: "hidden" });
    await p.keyboard.press("Escape");
    await $("#gridHost").waitFor();
    await p.keyboard.press("Escape");
    await $("#gridHost").waitFor({ state: "hidden" });
    await go("2025-06-25");
    await ready();
    await $("#members").focus();
    await p.keyboard.press("ArrowLeft");
    await p.waitForFunction(() => document.querySelector("#regime").textContent.includes("空"));
    assert.match(await text("#marketTape"), /多/);
    await click("#cursorDay");
    await p.waitForFunction(() => document.querySelector("#day").value === "2025-06-24" && !document.querySelector("#desk").inert);
    // The previous release has no stock tape on 12-08, while the v6 aggregate still exists.
    await p.goto(origin + "/?feed=v6&day=2026-12-08&release=20261207-beb57849");
    await p.waitForSelector("[data-backday]");
    await click("#locateDay");
    assert.match(await $('#dateDays [data-date="2026-12-08"]').getAttribute("title"), /仅聚合/);
    assert.ok(await $("#dateLegend span").isVisible());
    await p.keyboard.press("Escape");
    await click("button[data-tab=flow]");
    const comm = await row(".listrow", "通信设备").innerText();
    assert.match(comm, /32\.77/);
    assert.match(comm, /-171\.42/);
    assert.match(comm, /-10\.48/);
    assert.equal(await $(".member").count(), 0);
    await click("[data-backday]");
    await ready();
    assert.equal(await $("#day").inputValue(), "2026-12-07");
    await p.goto(sample);
    await ready();
    await click("#star");
    await p.waitForFunction(()=>TradingWorkspace.status().state==="ready");
    assert.match(await text("#star"), /已自选/);
    await $("#scope").selectOption("group:自选");
    assert.equal(await $(".member").count(), 1);
    await $("#book").selectOption("personal");
    assert.doesNotMatch(await text("#star"), /已自选/);
    await $("#book").selectOption("practice");
    await zoom(60,120);
    await p.keyboard.press("ArrowLeft");
    await p.keyboard.press("p");
    await click("#openNotes");
    await $("#reason").fill("测试：对照当日和区间相对强弱。");
    await click("#noteToCase");
    await click("#caseForm .primary");
    await p.waitForURL("**/desk?*#cases");
    await p.waitForFunction(() => document.querySelector("#case-detail").innerText.includes("芯导科技"));
    assert.match(await text("#case-detail"), /7\.40/);
    assert.match(await text("#case-detail"), /3 \/ 160/);
    assert.equal((await (await p.request.get(origin + "/trade/cases?book=personal&day=2025-06-24")).json()).cases.length, 0);
    await click("#replay-terminal");
    await ready();
    await p.waitForSelector("#attachedCases a");
    assert.match(await text("#pin"), /06-23/);
    assert.match(await text("#range"), /120 根.*06-23/);
    assert.equal(await $("#start").inputValue(), "2025-06-20");
    assert.match(await text("#attachedCases"), /观察中/);
    await click("#openLocator");
    await $("#locatorDialog input").fill("300175");
    await p.keyboard.press("Enter");
    await ready();
    assert.equal(await text("#stockCode"), "300175.SZ");
    assert.ok(await $("#makeCase").isDisabled());
    assert.ok(await $("#star").isDisabled());
    await click("#track");
    await $("#researchEditor [name=group]").selectOption("自选");
    await click("#researchEditor [type=submit]");
    assert.match(await text("#researchEditor output"), /风险警示/);
    await click("#researchEditor [data-cancel]");
    // An older saved member may now be ST. Seed the isolated journal to verify historical access.
    await p.evaluate(() => new Promise((resolve, reject) => {
      const day = "2025-06-24", code = "300175.SZ";
      const sector = window.terminalSearch.current(day).sectors.find(s => s.stocks.some(x => x.code === code));
      const stock = sector.stocks.find(x => x.code === code);
      TradingWorkspace.write("practice", day, "entries", {
        day, code, id:crypto.randomUUID(), saved:Date.now(), name:stock.name,
        group:"自选", kind:"member", sectorId:sector.id, sectorName:sector.name,
      }, () => resolve(), reject);
    }));
    await click("#research");
    await $('#researchPool [data-member="300175.SZ"] [data-rp=chart]').click();
    assert.equal(await $("#scope").inputValue(), "group:自选");
    const watch = await p.evaluate(() => {
      const snap = window.terminalSearch.current("2025-06-24");
      return snap.sectors.flatMap(s=>s.stocks).find(x => x.code === "300175.SZ");
    });
    assert.equal(await $(".member").count(), watch.riskName ? 1 : 2);
    assert.equal(await text("#stockCode"), "300175.SZ");
    await p.goto(origin + "/?day=2025-06-22");
    await ready();
    assert.equal(await $("#day").inputValue(), "2025-06-20");
    await p.goto(origin + "/?feed=v6&day=2009-12-30");
    await p.waitForFunction(() => document.querySelector("#loadError").textContent.includes("无可回放"));
    assert.equal(await $(".member").count(), 0);
    // Bare launch is now the verified overview. This flow exercises the original L2 quote workspace.
    await p.goto(origin + "/?feed=native");
    await ready();
    const cal = await (await p.request.get(origin + "/terminal/api/calendar?feed=native")).json();
    assert.equal(await $("#day").inputValue(), cal.latestQuoted || cal.latestFull || cal.latest);
    assert.equal(new URL(p.url()).searchParams.get("feed"), "native");
    assert.equal(await $("#exitReplay").isVisible(), false);
    assert.equal(await $("#feed").count(), 0);
    await go("2026-12-07");
    await ready();
    assert.equal(await $(".listrow").count(),131);
    const nativeSize = await read();
    assert.deepEqual(nativeSize.slice(2), [1366,768]);
    if(process.env.NATIVE_SCREENSHOT) await p.screenshot({path:process.env.NATIVE_SCREENSHOT});
    await click("#openLocator");
    await $("#locatorDialog input").fill("CSBM");
    await p.keyboard.press("Enter");
    await p.waitForFunction(()=>document.querySelector("#stockCode").textContent==="000158.SZ");
    await ready();
    const sector = await p.evaluate(() => window.terminalSearch.current("2026-12-07").sectors.find(s => s.id === "801103.SI"));
    assert.ok(sector.stocks.some(x => x.riskName));
    const normal = sector.stocks.filter(x => !x.riskName);
    const members = () => $(".member").evaluateAll(rows=>rows.map(x=>x.dataset.stock));
    assert.deepEqual((await members()).sort(), normal.map(x=>x.code).sort());
    assert.ok((await text(".listrow[aria-selected=true]")).includes(sector.gain.toFixed(2)));
    assert.ok((await text(".listrow[aria-selected=true]")).includes(sector.price.toFixed(2)));
    const risk = sector.stocks.find(x=>x.riskName);
    await click("#openLocator");
    await $("#locatorDialog input").fill(risk.name);
    assert.ok(!(await text("#locatorResults")).includes(risk.code));
    await $("#locatorDialog input").fill(risk.code);
    assert.match(await text("#locatorResults"), /仅查历史/);
    await p.keyboard.press("Enter");
    assert.equal(await text("#stockCode"),risk.code);
    assert.ok(await $("#makeCase").isDisabled());
    await p.keyboard.press("ArrowDown");
    assert.ok(normal.some(x=>x.code===new URL(p.url()).searchParams.get("code")));
    await click('[data-stock="000158.SZ"]');
    await click("button[data-tab=trend]");
    assert.ok((await text("#listFoot")).includes(sector.trend+"/"+sector.trendValid));
    assert.match(await $(".listrow[aria-selected=true] .day-strip").getAttribute("title"),/20 日白线高于黄线.*0～100%/);
    assert.equal(await $(".member").count(), normal.filter(x=>x.white!=null && x.yellow!=null && x.white>x.yellow).length);
    await click("button[data-tab=b1]");
    assert.ok((await text("#listFoot")).includes("2/"+sector.b1Valid));
    assert.match(await text("[data-sector-sort=b1]"), /B1/);
    assert.match(await $("[data-sector-sort=b1]").getAttribute("title"), /具备 B1 判断条件/);
    assert.equal(await $(".member").count(),2);
    assert.equal(await $(".member:first-of-type > span:first-child").innerText(),
      String(Math.min(...normal.filter(x=>x.signals.includes("B1")).map(x=>x.industryRank))));
    await click("button[data-tab=width]");
    await click('.listrow[aria-selected=true] [data-drill="区间涨"]');
    assert.match(await $(".listrow[aria-selected=true] .day-strip").getAttribute("title"),/当日上涨家数/);
    assert.deepEqual((await members()).sort(), normal.filter(x=>x.ret>0).map(x=>x.code).sort());
    assert.match(await text("#breadth"),/风险警示 .*无报价 0/);
    await click('[data-filter="全部"]');
    await click("button[data-tab=flow]");
    assert.equal(await $(".listrow[aria-selected=true] .day-strip i").count(),5);
    await click("#sectorFlows");
    await p.waitForFunction(value=>document.querySelector("#sectorRead").textContent.includes(value),sector.recent.at(-1).flow.toFixed(2));
    assert.equal(await $("[data-indicator=bbi]").count(),0);
    assert.equal(await $("#signals").getAttribute("aria-pressed"),"true");
    assert.equal(await $("#b3Candidate").count(),0);
    await $("#mainLine").selectOption("ma");
    for (const key of ["needle","brick"]) {
      await click('[data-indicator="'+key+'"]');
      await p.waitForFunction(k=>document.querySelector('[data-indicator="'+k+'"]').getAttribute("aria-pressed")==="true",key);
      assert.equal(await $("#mainLine").inputValue(),"ma");
    }
    await $("#mainLine").selectOption("zx");
    await p.waitForFunction(()=>document.querySelector("#stockRead").textContent.includes("BBI 19.04 +24.58%"));
    assert.match(await text("#stockRead"),/砖值/);
    await click("#signals");
    assert.equal(await $("#signals").getAttribute("aria-pressed"),"false");
    await click("#splitView");
    await $("#pivot").selectOption("2026-12-03");
    await p.waitForFunction(()=>document.querySelector("#splitRows").textContent.includes("常山北明"));
    const split=await text("#splitRows");
    for (const value of [sector.gain,sector.price,41.19]) assert.ok(split.includes(value.toFixed(2)+"%"));
    await click("#pinPivot");
    await p.waitForFunction(()=>document.querySelector("#pin").textContent.includes("12-03"));
    assert.equal(await $("#start").inputValue(),"2026-11-30");
    await click("#quality");
    assert.match(await text("#dateQuality"), /5221.*停牌 3.*未核实 0/);
    assert.match(await text("#dateScope"), /1990-12-19/);
    await $("#jump").fill("2000-01-04");
    await click("#setReplayDay");
    await p.waitForFunction(()=>location.search.includes("2000-01-04")&&!document.querySelector("#desk").inert);
    await ready();
    assert.match(await text("#quality"),/待核 4/);
    await click("button[data-tab=flow]");
    assert.match(await text("#flowRead"),/无资金/);
    await click("button[data-tab=sector]");
    await go("1990-12-19");
    await ready();
    assert.equal(await $("#prev").isDisabled(),true);
    assert.equal(await $(".member").count()>0,true);
    await go("2025-06-24");
    await click("#openLocator");
    await $("#locatorDialog input").fill("688230");
    await p.keyboard.press("Enter");
    await ready();
    assert.match(await text("#marketTape"),/12488.38/);
    assert.equal(await text("#stockCode"),"688230.SH");
    await click("#makeCase");
    await $("#thesis").fill("原生历史回放验证");
    await click("#caseForm .primary");
    await p.waitForURL("**/desk?*#cases");
    await click("#replay-terminal");
    await ready();
    assert.equal(new URL(p.url()).searchParams.get("feed"), "native");
    assert.match(await text("#marketTape"),/12488.38/);
    assert.equal(await $("#signals").getAttribute("aria-pressed"),"false");
    assert.equal(new URL(p.url()).searchParams.has("b3"),false);
    assert.equal(await $("[data-indicator=brick]").getAttribute("aria-pressed"),"true");
    await p.goto(origin+"/?feed=native&day=2026-12-07&start=2026-11-30&end=2026-12-07&code=000158.SZ&mainLine=ma&indicator=bbi");
    await ready();
    await p.waitForFunction(()=>document.querySelector("#stockRead").textContent.includes("BBI 19.04 +24.58%"));
    assert.equal(await $("#mainLine").inputValue(),"zx");
    assert.equal(await $("[data-indicator=volume]").getAttribute("aria-pressed"),"true");
    assert.equal(await $("#start").inputValue(),"2026-11-30");
    assert.equal(await $("#end").inputValue(),"2026-12-07");
    for (const width of [1366,1280,1000,390,360]) {
      await p.setViewportSize({width,height:768});
      for (const selector of [".stock-chart .chart-title","#stockRead"])
        assert.equal(await $(selector).evaluate(n=>n.scrollWidth-n.clientWidth),0,selector+" at "+width);
    }
    await p.setViewportSize({width:1366,height:768});
    for (const code of ["600801.SH","000333.SZ"]) {
      await p.goto(origin+"/?feed=native&day=2026-12-07&release=20261211-3edaf725&b3=1&code="+code);
      await ready();
      await p.waitForFunction(()=>document.querySelector("#stockCanvas").title.includes("复盘日选股口径"));
      assert.equal(new URL(p.url()).searchParams.has("b3"),false);
      assert.equal(await $("#b3Candidate").count(),0);
      const title = await $("#stockCanvas").getAttribute("title");
      assert.doesNotMatch(title,/B3/);
      if (code==="600801.SH") {
        assert.match(title,/B2·首砖/);
        await click("#signals");
        await p.waitForFunction(()=>!document.querySelector("#stockCanvas").title.includes("B2·首砖"));
      }
    }
    await p.goto(origin + "/?feed=v6&day=2025-06-24&code=688230.SH");
    await ready();
    assert.match(await text("#marketTape"),/12462.69/);
    await click("#exitReplay");
    await p.waitForURL("**/?*feed=native*");
    await ready();
    assert.match(await text("#marketTape"),/12488.38/);
    assert.equal(await text("#stockCode"),"688230.SH");
    assert.deepEqual(errs, []);
    console.log("通过联动图表、日常选股、旧链接回放、跨年回放与交易卡回证");
  } finally {
    server.kill();
    if (browser) await browser.close();
    rmSync(temp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
