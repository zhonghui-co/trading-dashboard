// Optional end-to-end test with Playwright and the local historical archive.
// A private loopback server is mandatory here: creating cards against a running user's ledger is unsafe.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const assert = require("node:assert/strict");
const temp = mkdtempSync(join(tmpdir(), "desk-proof-"));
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
    p.setDefaultTimeout(12000);
    const $ = (s) => p.locator(s),
      click = (s) => $(s).click(),
      text = (s) => $(s).innerText();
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
    const snap = async (name) => {
      await p.waitForTimeout(200);
      if(process.env.DESK_SHOTS) await p.screenshot({path:join(process.env.DESK_SHOTS, name+".png")});
    };
    const sample=origin+"/?feed=native&day=2026-12-07&code=000158.SZ";
    await p.goto(sample);await ready();
    const palette = () => {
      const style=getComputedStyle(document.documentElement);
      return ["--bg","--header","--up","--down","--cyan","--selected"].map(key=>style.getPropertyValue(key).trim());
    };
    const terminalColors=await p.evaluate(palette);
    await snap("quotes");
    await click("[data-view=research]");
    const f=p.frameLocator("#moduleFrame");
    const q=sel=>f.locator(sel);
    const waitDesk=async () => {
      await q("#price-chart").waitFor();
      await q(".disc-pick").first().waitFor();
    };
    await waitDesk();
    const embedded=p.frames().find(frame=>frame.url().includes("/desk?"));
    assert.deepEqual(await embedded.evaluate(palette),terminalColors);
    // The sample was an unverified archive at launch and has since been checked.
    const day = await $("#day").inputValue();
    const checked = await p.evaluate(day => window.terminalSearch.current(day).verified, day);
    if (checked) assert.ok(await q("#coverage-note").isHidden());
    else assert.match(await q("#coverage-note").innerText(),/未通过/);
    assert.match(await q("#market-summary").innerText(),/当日/);
    assert.match(await q("#market-crosshair").innerText(),/较窗口/);
    const readLayout = () => {
      const by=s=>document.querySelector(s);
      const shown=[...document.querySelectorAll("#disc-rows tbody tr")].filter(tr=>{
        const r=tr.getBoundingClientRect();
        return r.top>=0 && r.bottom<=innerHeight && r.bottom<=by("#discovery").getBoundingClientRect().bottom+1;
      }).length;
      return {
        shown, overflow:document.documentElement.scrollWidth-innerWidth, vertical:document.documentElement.scrollHeight-innerHeight,
        table:by("#disc-rows").scrollWidth-by("#disc-rows").clientWidth, pager:Math.ceil(by(".disc-pager").getBoundingClientRect().bottom),
        header:by(".page-title").offsetHeight,
      };
    };
    for (const [width,height] of [[1366,768],[1280,720],[1440,900],[1024,768],[390,844]]) {
      await p.setViewportSize({width,height});
      await snap("research-"+width);
      const info=await embedded.evaluate(readLayout);
      console.log(width,info, "header overflow",await $("#moduleContext").evaluate(el=>el.scrollWidth-el.clientWidth));
      assert.ok(info.overflow<=1);
      if(width>=1280) {
        assert.equal(info.vertical,0);
        assert.equal(info.shown,8);
        assert.ok(info.table<=1);
      }
    }
    await p.setViewportSize({width:1366,height:768});
    const tabs=id=>q('[aria-controls="'+id+'"]');
    await tabs("rotation").click();
    await q(".heat [data-sector]").first().waitFor();
    await snap("rotation");
    await q(".heat [data-sector]").first().click();
    await q("#candidate-list [data-stock]").first().waitFor();
    await q("#security canvas").waitFor();
    assert.equal(await tabs("pool-panel").getAttribute("aria-pressed"),"true");
    await snap("candidates");
    assert.ok(await q("#candidate-list [data-stock]").evaluateAll(items=>items.every(item=>item.scrollHeight<=item.clientHeight+1)));
    await q("#candidate-list [data-stock]").last().click();
    await q("#price-chart").waitFor();
    assert.ok(await q("#candidate-list .selected").evaluate(button=>{
      const row=button.getBoundingClientRect(), list=button.parentElement.getBoundingClientRect();
      return row.top>=list.top-1 && row.bottom<=list.bottom+1;
    }));
    await tabs("discovery").click();
    const selected=await q(".disc-pick").first().getAttribute("data-code");
    await q("#disc-rows tbody tr").first().locator("td").nth(2).click();
    await q("#stock-scope").filter({hasText:"本页命中"}).waitFor();
    assert.ok((await q(".stockhead").innerText()).includes(selected));
    assert.equal(await q(".disc-pick[aria-pressed=true]").count(),1);
    await snap("selected");
    await q("#write-observation").click();
    await q("#observe-form textarea").fill("练习记录，用当日量能超额对照行业内价格。");
    await q("#observe-form button").click();
    await q("#plan-form").waitFor();
    await snap("observation");
    assert.match(await q("#case-detail").innerText(), /筛选条件/);
    await q('#plan-form [name=trigger]').fill("保留草稿，等待复核");
    await click("[data-module=review]");
    await q("#review-view").waitFor();
    await snap("review");
    await click("[data-module=cases]");
    await q("#plan-form").waitFor();
    assert.equal(await q('#plan-form [name=trigger]').inputValue(),"保留草稿，等待复核");
    await q("#status-filter").selectOption("holding");
    await q("#all-cards").click();
    await q("#plan-form").waitFor();
    await click("#returnMarket");await ready();
    assert.equal(await text("#stockCode"),"000158.SZ");
    await click("#makeCase");
    await $("#thesis").fill("对照 IT服务Ⅱ 与全 A 的走势，核对量能、回调位置和行业内的相对强弱。");
    await click("#caseForm .primary");await p.waitForURL("**/desk?*#cases");
    await $("#replay-terminal").waitFor();
    await snap("cards");
    assert.deepEqual(await p.evaluate(palette),terminalColors);
    const proof=await p.evaluate(()=>{
      const el=s=>document.querySelector(s);
      return [getComputedStyle(el(".record .red")).color,getComputedStyle(el(".record .green")).color,
        el("#plan-form button").getBoundingClientRect().bottom, el("#replay-terminal").getBoundingClientRect().bottom];
    });
    assert.notEqual(proof[0],proof[1]);
    assert.ok(Math.max(proof[2],proof[3])<=768);
    await p.goto(sample);await ready();await click("[data-view=cases]");
    await q("#queue .pick").filter({hasText:"常山北明"}).click();
    await q("#replay-terminal").waitFor();await snap("cards-embedded");
    await p.goto(origin+"/journal?day=2026-12-07");
    await $("#results summary").first().waitFor();
    assert.deepEqual(await p.evaluate(palette),terminalColors);
    await snap("journal");
    await p.goto(origin+"/legacy/index.html");
    await p.waitForFunction(()=>document.querySelector("#chart-caption").textContent.includes("归档交易日"));
    assert.deepEqual(await p.evaluate(palette),terminalColors);
    await snap("archive");
    assert.deepEqual(errs,[]);
    console.log("通过研究三栏、筛选建卡、证据配色、草稿和复盘切换");
  } finally {
    if(browser) await browser.close();
    server.kill();
    rmSync(temp,{force:true,recursive:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
