// Run with Playwright and the published 2026-12-11 sample. Never use a running desk.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { chromium } = require("playwright");

const day = "2026-12-11", release = "20261211-3edaf725";
const temp = mkdtempSync(join(tmpdir(), "chart-gaps-"));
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
    const frame = async () => page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const ready = async () => {
      await page.waitForFunction(() => !document.querySelector("#desk").inert &&
        !document.querySelector("#stockCanvas").hidden &&
        /开 [\d.]+/.test(document.querySelector("#stockRead").innerText));
      await frame();
    };
    const home = code => origin + "/?feed=native&book=practice&day="+day+"&span=100&release="+release+"&code="+code;
    const point = async (selector,slot,count=100) => {
      const box = await $(selector).boundingBox();
      const gutter = selector.includes("tc-mini") && box.width < 400 ? 43 : 57;
      return {x:box.x+5+(box.width-5-gutter)*(slot+.5)/count,y:box.y+box.height*.52};
    };
    const hover = async (selector,slot,count) => {
      const {x,y} = await point(selector,slot,count);
      await page.mouse.move(x,y);
      await frame();
      return {x,y};
    };
    const stock = "#stockCanvas";
    const shot = async name => {
      if(process.env.GAP_SHOT) await page.screenshot({path:process.env.GAP_SHOT+"-"+name+".png"});
    };
    await page.goto(home("000635.SZ"));
    await ready();
    await hover(stock,30);
    assert.match(await text("#stockRead"),/08-28.*无日线.*08-27.*6\.56/);
    await hover("#marketCanvas",82);
    for (const id of ["marketRead","sectorRead","stockRead"]) assert.match(await text("#"+id),/11-18/);
    const read = await text("#stockRead");
    assert.match(read,/11-18.*无日线.*11-12.*11\.00/);
    assert.doesNotMatch(read,/开 |量 |BBI|白 |黄 |%/);
    assert.match(await $(stock).getAttribute("title"),/沿用 11-12/);
    await press("p");
    assert.equal(query().get("pin"),"2026-11-18");
    await shot("compare");
    await hover(stock,86);
    assert.match(await text("#stockRead"),/11-24.*收 9\.90/);
    const chosen = await hover(stock,82);
    await page.mouse.dblclick(chosen.x,chosen.y);
    await frame();
    assert.equal(query().get("charts"),"stock");
    assert.match(await text("#stockRead"),/11-18 无日线.*11-12/);
    assert.match(await text("#range"),/91 根/);
    await hover(stock,76,91);
    assert.match(await text("#stockRead"),/11-12.*收 11\.00/);
    await press("ArrowRight");
    await frame();
    assert.match(await text("#stockRead"),/此前缺 7 日.*11-24.*收 9\.90/);
    await press("ArrowLeft");
    await frame();
    assert.match(await text("#stockRead"),/11-12/);
    await press("End");
    await frame();
    const next = await hover(stock,77,91);
    assert.match(await text("#stockRead"),/此前缺 7 日.*11-24/);
    await shot("compact");
    await page.mouse.wheel(0,-100);
    await frame();
    assert.match(await text("#stockRead"),/11-24/);
    await page.mouse.down();
    await page.mouse.move(next.x+38,next.y,{steps:6});
    await page.mouse.up();
    await frame();
    assert.match(await text("#stockRead"),/11-24/);
    assert.equal(query().get("pin"),"2026-11-18");
    assert.equal(await $("#day").inputValue(),day);
    console.log("英力特三图同日、二次缺口占位、91 根连续单图、键盘跳缺、缩放与拖动通过");
    await click("#restoreCharts");
    await click("#loadYear");
    await page.waitForURL(/historyStart=/);
    await ready();
    assert.equal(query().get("pin"),"2026-11-18");
    await page.goto(home("000635.SZ")+"&charts=sector,stock&historyStart="+query().get("historyStart"));
    await ready();
    await hover(stock,82);
    assert.match(await text("#stockRead"),/11-18.*无日线.*11-12.*11\.00/);
    await click("#stockGrid");
    const tile = ".tc-tile[aria-selected=true] .tc-mini";
    await page.locator(tile).waitFor();
    await page.waitForFunction(()=>/开 |该日缺日 K/.test(document.querySelector(".tc-status span").textContent));
    await hover(tile,77,91);
    assert.match(await text(".tc-status time"),/11-24/);
    assert.match(await text(".tc-status span"),/此前缺 7 日/);
    await press("Escape");
    await click("#star");
    await page.waitForFunction(()=>document.querySelector("#star").innerText.includes("已自选"));
    await click("#watchlistLink");
    const preview="#watchlist canvas";
    await page.locator(preview+":visible").waitFor();
    await hover(preview,77,91);
    assert.match(await text(".wl-read"),/11-24.*此前缺 7 日/);
    await press("ArrowLeft");
    assert.match(await text(".wl-read"),/11-12/);
    // A missing first date in a narrow window needs the preceding real
    // candle. Saving the comparison must never replace that date's price.
    await page.goto(home("000635.SZ").replace("span=100","span=10")+"&viewEnd=2026-12-01&start=2026-11-18&end="+day);
    await ready();
    await hover(stock,0,10);
    assert.match(await text("#stockRead"),/11-18.*无日线/);
    const narrow=await point(stock,0,10);
    await page.mouse.dblclick(narrow.x,narrow.y);
    await frame();
    assert.match(await text("#stockRead"),/11-18 无日线.*11-12/);
    await click("#restoreCharts");
    await hover(stock,4,10);
    assert.match(await text("#stockRead"),/11-18.*无日线/);
    await $("#makeCase").evaluate(el=>el.click());
    await $("#thesis").fill("测试缺少真实起日行情的区间和缺口日回放");
    await click("#caseForm .primary");
    await page.waitForURL("**/desk?*#cases");
    const trades=await (await page.request.get(origin+"/trade/cases?book=practice&day="+day)).json();
    const evidence=trades.cases[0].evidence.terminal;
    assert.equal(evidence.start,"2026-11-18");
    assert.equal(evidence.performance,null);
    assert.equal(evidence.rank,null);
    assert.equal(evidence.cursor,"2026-11-18");
    await click("#replay-terminal");
    await page.waitForFunction(()=>document.querySelector("#stockRead").textContent.includes("无日线"));
    assert.match(await text("#stockRead"),/11-18.*无日线.*11-12.*11\.00/);
    console.log("窄图窗跨缺口回拨、缺端点不计排名和交易卡原日回放通过");
    await page.goto(home("000582.SZ"));
    await ready();
    await hover(stock,53);
    assert.match(await text("#stockRead"),/10-08.*无日线.*09-30.*8\.88/);
    await hover(stock,55);
    assert.match(await text("#stockRead"),/10-12.*收 9\.21/);
    // A stock spanning nine missing market sessions must retain 250 real bars
    // when located, panned and reloaded. Card evidence uses the bounded shared axis.
    await page.goto(home("000635.SZ").replace("span=100","span=250")+
      "&charts=stock&historyStart=2023-12-11&viewEnd=2024-12-06");
    await ready();
    const locate = async d => {
      await click("#locateDay");
      await $("#jump").fill(d);
      await press("Enter");
      await page.waitForFunction(value=>document.querySelector("#locateDay").value===value,d);
      await frame();
    };
    assert.match(await text("#range"),/250 根/);
    await locate(day);
    await press("ArrowLeft");
    await frame();
    assert.match(await text("#range"),/250 根/);
    await page.waitForURL(/compactCount=250/);
    assert.equal(query().get("span"),"250");
    await page.reload();
    await ready();
    assert.match(await text("#range"),/250 根/);
    const leftmost = await hover(stock,0,250);
    await page.mouse.click(leftmost.x,leftmost.y);
    await frame();
    const savedRange = await text("#range");
    const savedCursor = savedRange.split("光标 ")[1];
    const savedLocation = await $("#locateDay").inputValue();
    const jump = await text("#cursorDay");
    assert.notEqual(savedLocation,savedCursor);
    // 250 quotes span 259 sessions. Changing the industry level twice
    // must preserve both the leftmost clicked bar and the header date.
    for (const level of ["L1","L2"]) {
      await hover(stock,180,250);
      assert.notEqual(await text("#range"),savedRange);
      assert.equal(await text("#cursorDay"),jump);
      await click("[data-industry-level="+level+"]");
      await page.waitForFunction(l=>(new URL(location.href).searchParams.get("level")||"L2")===l,level);
      await ready();
      assert.equal(await text("#range"),savedRange);
      assert.equal(await $("#locateDay").inputValue(),savedLocation);
      assert.equal(await $("#day").inputValue(),day);
      assert.equal(query().get("compactCount"),"250");
    }
    await $("#makeCase").evaluate(el=>el.click());
    await $("#thesis").fill("检查二百五十根真实日 K 横跨缺口时的保存与回看");
    await click("#caseForm .primary");
    await page.waitForURL("**/desk?*#cases");
    await click("#replay-terminal");
    await ready();
    assert.ok((await text("#range")).endsWith(savedCursor));
    assert.equal(query().get("span"),"250");
    console.log("英力特跨缺口 250 根定位、平移、刷新和首根建卡回看通过");

    await page.goto(home("000635.SZ")+"&charts=stock");
    await ready();
    await click("#sectorGrid");
    await locate("2026-11-18");
    assert.equal(await text(".tc-status time"),"2026-11-18","行业多图不跟随隐藏个股的停牌日跳转");
    await click("#next");
    await frame();
    assert.equal(await text(".tc-status time"),"2026-11-19");
    await press("Escape");
    await click("#restoreCharts");
    await click("#stockGrid");
    await click('.tc-tools [data-count="4"]');
    await press("ArrowRight");
    await frame();
    const highlighted = await text(".tc-status b");
    await locate("2024-07-01");
    await page.waitForFunction(()=>document.querySelector(".tc-status time")?.textContent==="2024-07-01");
    assert.equal(await text(".tc-status b"),highlighted);
    assert.equal(await $(".tc-tile").count(),4);
    await press("Enter");
    await frame();
    await locate(day);
    await press("Escape");
    await frame();
    assert.equal(await text(".tc-status time"),day);
    assert.equal(await text(".tc-status b"),highlighted);
    await press("Escape");
    assert.deepEqual(errors,[]);
    console.log("跨年加载、双图、独立小图、自选预览和第二只证券的缺 K 日期复核通过");
  } finally {
    if (browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
