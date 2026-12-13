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
      await $("#day").selectOption(day);
      await p.waitForFunction((d) => !document.querySelector("#desk").inert && location.search.includes(d), day);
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
    await zoom(-60,100);
    assert.equal(await text("#members"), order);
    await click("[data-stock-sort=changePct]");
    assert.equal(await $("#members").evaluate((el) => el.scrollTop), 0);
    assert.match(await text("#memberFoot"), /#160/);
    await click("[data-stock-sort=ret]");
    await $("#stockSearch").fill("芯导科技");
    await $("#stockSearch").press("Enter");
    await click("button[data-tab=b1]");
    await row(".listrow", "半导体").click();
    assert.equal(await $(".member").count(), 1);
    await click("button[data-tab=sector]");
    assert.equal(await $("#stockSearch").inputValue(), "芯导科技");
    await $("#stockSearch").fill("");
    await click("button[data-tab=b1]");
    await row(".listrow", "小金属").click();
    assert.equal(await $(".member").count(), 11);
    assert.ok((await $(".member").allInnerTexts()).every((t) => t.includes("B1")));
    await p.keyboard.press("ArrowDown");
    await row(".listrow", "小金属").click();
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
    await go("2026-12-08");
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
    await click("#star");
    await p.waitForFunction(()=>TradingWorkspace.status().state==="ready");
    await click("#research");
    await $("#researchPool [data-rp=chart]").last().click();
    assert.equal(await $("#scope").inputValue(), "group:自选");
    assert.equal(await $(".member").count(), 2);
    await p.goto(origin + "/?day=2025-06-22");
    await ready();
    assert.equal(await $("#day").inputValue(), "2025-06-20");
    await p.goto(origin + "/?feed=v6&day=2009-12-30");
    await p.waitForFunction(() => document.querySelector("#loadError").textContent.includes("无可回放"));
    assert.equal(await $(".member").count(), 0);
    await p.goto(origin);
    await ready();
    assert.equal(await $("#day").inputValue(), "2026-12-07");
    assert.equal(await $("#feed").inputValue(), "native");
    assert.equal(await $(".listrow").count(),131);
    const nativeSize = await read();
    assert.deepEqual(nativeSize.slice(2), [1366,768]);
    if(process.env.NATIVE_SCREENSHOT) await p.screenshot({path:process.env.NATIVE_SCREENSHOT});
    await click("#openLocator");
    await $("#locatorDialog input").fill("CSBM");
    await p.keyboard.press("Enter");
    await p.waitForFunction(()=>document.querySelector("#stockCode").textContent==="000158.SZ");
    await ready();
    assert.match(await text(".listrow[aria-selected=true]"),/37.40[\s\S]*-2.49[\s\S]*14.8/);
    await click("button[data-tab=trend]");
    assert.match(await text("#listFoot"),/18\/122.*15\/122/);
    assert.equal(await $(".member").count(),18);
    await click("button[data-tab=b1]");
    assert.match(await text("#listFoot"),/2\/112.*2\/82/);
    assert.equal(await $(".member").count(),2);
    assert.equal(await $(".member:first-of-type > span:first-child").innerText(),"119");
    await click("button[data-tab=width]");
    await click('.listrow[aria-selected=true] [data-drill="区间涨"]');
    assert.equal(await $(".member").count(),38);
    await click('[data-filter="全部"]');
    await click("button[data-tab=flow]");
    assert.equal(await $(".listrow[aria-selected=true] .day-strip i").count(),5);
    await click("#sectorFlows");
    await p.waitForFunction(()=>document.querySelector("#sectorRead").textContent.includes("-32.89"));
    await $("#mainLine").selectOption("ma");
    for (const key of ["needle","brick","bbi"]) {
      await click('[data-indicator="'+key+'"]');
      await p.waitForFunction(k=>document.querySelector('[data-indicator="'+k+'"]').getAttribute("aria-pressed")==="true",key);
    }
    await p.waitForFunction(()=>document.querySelector("#stockRead").textContent.includes("19.04"));
    await click("#splitView");
    await $("#pivot").selectOption("2026-12-03");
    await p.waitForFunction(()=>document.querySelector("#splitRows").textContent.includes("常山北明"));
    assert.match(await text("#splitRows"),/37.40%[\s\S]*-2.49%[\s\S]*41.19%/);
    await click("#pinPivot");
    await p.waitForFunction(()=>document.querySelector("#pin").textContent.includes("12-03"));
    assert.equal(await $("#start").inputValue(),"2026-11-30");
    await click("#quality");
    assert.match(await text("#dateQuality"), /5221.*停牌 3.*未核实 0/);
    assert.match(await text("#dateScope"), /1990-12-19/);
    await $("#jump").fill("2000-01-04");
    await click("#dateForm .primary");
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
    assert.equal(await $("#feed").inputValue(), "native");
    assert.match(await text("#marketTape"),/12488.38/);
    await $("#feed").selectOption("v6");
    await p.waitForURL("**/?*feed=v6*");
    await ready();
    assert.match(await text("#marketTape"),/12462.69/);
    assert.equal(await text("#stockCode"),"688230.SH");
    assert.deepEqual(errs, []);
    console.log("通过原生历史、v6 切换、跨年回放、两种交易卡图证及行情终端交互回归");
  } finally {
    server.kill();
    if (browser) await browser.close();
    rmSync(temp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
