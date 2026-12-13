// Run with Playwright and the published 2026-12-11 sample. Never use a running desk.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { chromium } = require("playwright");

const today = "2026-12-11", release = "20261211-3edaf725";
const temp = mkdtempSync(join(tmpdir(), "overview-stock-"));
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

(async function verify() {
  let browser;
  try {
    const port = Number((await Promise.race([
      once(server.stdout,"data"),
      once(server,"exit").then(([code])=>{throw Error("临时服务启动失败 "+code);}),
    ]))[0]);
    assert.ok(port);
    const origin = "http://127.0.0.1:"+port;
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || undefined});
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    // Check the actual visible study labels and values, not only button states.
    await page.addInitScript(()=>{
      const p = CanvasRenderingContext2D.prototype;
      const clear = p.clearRect, text = p.fillText;
      p.clearRect = function (...args) {
        if (this.canvas.id==="pickChart") this.canvas.labels=[];
        return clear.apply(this,args);
      };
      p.fillText = function (label,...args) {
        if (this.canvas.id==="pickChart") this.canvas.labels.push(String(label));
        return text.call(this,label,...args);
      };
    });
    const picks = page.locator("#ovPicks");
    const get = selector=>picks.locator(selector);
    const click = selector=>get(selector).click();
    const select = code=>click('#pickList [data-code="'+code+'"]');
    const group = label=>click('[data-group="'+label+'"]');
    const study = key=>click('[data-study="'+key+'"]');
    const setPattern = key=>get("#pickPattern").selectOption(key);
    const rows = get("#pickList [data-code]");
    const frame = ()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const labels = ()=>get("#pickChart").evaluate(c=>c.labels);
    const count = async n=>{
      const codes = await rows.evaluateAll(nodes=>nodes.map(r=>r.dataset.code));
      assert.equal(codes.length,n);
      assert.equal(new Set(codes).size,n);
    };
    const ready = async (code,day=today)=>{
      await page.waitForFunction(([code,d])=>{
        const panel=document.querySelector("#ovPicks");
        const selected=panel?.querySelector("#pickCode")?.textContent;
        return panel?.offsetWidth && !document.querySelector("#desk").inert &&
          (code ? selected===code : !!selected) &&
          (d ? panel.querySelector("#pickDay")?.textContent.includes(d) : !!panel.querySelector("#pickDay")?.textContent) &&
          panel.querySelector("#pickChart")?.dataset.codeLoaded===selected &&
          panel.querySelector("#pickChart")?.labels?.includes("MACD");
      },[code,day]);
      await frame();
    };
    const replay = async d=>{
      await page.click("#locateDay");
      await page.fill("#jump",d);
      await page.click("#setReplayDay");
      await page.waitForFunction(date=>document.querySelector("#ovQuality").innerText.includes(date+" 已核验"),d);
    };
    const requested = new Set();
    page.on("request",request=>{
      const url = new URL(request.url());
      if (url.pathname==="/terminal/api/charts")
        for (const code of url.searchParams.get("codes").split(",")) requested.add(code);
    });
    await page.goto(origin);
    await ready();
    assert.equal(new URL(page.url()).hash,"#overview");
    assert.match(await page.innerText("#ovQuality"),/2026-12-11 已核验/);
    assert.equal(await get("canvas:visible").count(),1);
    assert.equal(await get("#pickChart").isVisible(),true);
    assert.match(await get("#pickRange").innerText(),/100\s*根/);
    await count(125);
    assert.deepEqual(await get('[data-study][aria-pressed=true]').evaluateAll(nodes=>nodes.map(n=>n.dataset.study)),
      ["volume","kdj","macd"]);
    const expectLabels = async (...wanted)=>{
      await frame();
      const texts = await labels();
      for (const title of wanted) assert.ok(texts.includes(title),title+" 副图未绘制");
    };
    await expectLabels("成交量","KDJ","MACD");
    assert.match((await labels()).join(" "),/量 [0-9]+ 手.*K -?[0-9.]+ D -?[0-9.]+ J -?[0-9.]+.*DIF -?[0-9.]+ DEA -?[0-9.]+ 柱 -?[0-9.]+/);
    await study("needle");await study("brick");
    await expectLabels("成交量","KDJ","MACD","单针","红砖");
    assert.match((await labels()).join(" "),/砖值 [\d.]+ /);
    await study("needle");await study("brick");await frame();
    assert.ok(!(await labels()).includes("红砖"));
    await click("#pickCap");await count(56);await click("#pickCap");
    await group("watch");await count(275);
    for (const [key,n] of [["B1",126],["B2",31],["单针",110],["首砖",28],["",275]]) {
      await setPattern(key);await count(n);
    }
    await select("002122.SZ");await ready("002122.SZ");
    assert.equal(await get("#pickName").innerText(),"汇洲智能");
    assert.equal(await get("[data-day]").count(),6);
    for (const [d,pct] of [["04","-3.25%"],["07","+1.02%"],["09","0.00%"],["10","-1.00%"]]) {
      const date = "2026-12-"+d;
      const signal = get('[data-day="'+date+'"]');
      assert.ok((await signal.textContent()).includes(pct));
      await signal.click();await ready("002122.SZ",date);
      assert.match(await page.innerText("#ovQuality"),/2026-12-11 已核验/);
    }
    await page.click("#prev");await ready("002122.SZ","2026-12-10");
    await page.click("#next");await ready("002122.SZ");
    await page.click("#openNotes");
    await page.waitForSelector("#noteDialog[open]");
    assert.match(await page.innerText("#noteTarget"),/汇洲智能/);
    await page.keyboard.press("Escape");
    await page.click("#overviewLink");await ready("002122.SZ");
    await get("#pickQuery").fill("美的集团");await count(1);
    await ready("000333.SZ");
    await setPattern("B2");await count(0);await frame();
    assert.doesNotMatch(await get("#pickName").innerText(),/美的集团/);
    assert.doesNotMatch(await get("#pickCode").innerText(),/000333/);
    assert.ok(!(await labels()).includes("MACD"));
    assert.ok(!await get("#pickQuote").isVisible() || !await get("#pickQuote").isEnabled());
    await setPattern("单针");await count(1);
    assert.match(await rows.textContent(),/12-09\+0\.77%/);
    await click("#pickClear");
    await group("all");await count(349);
    await select("688781.SH");await ready("688781.SH");
    const todaySignal = get('[data-day="'+today+'"]');
    assert.match(await todaySignal.textContent(),/B1.*首砖/);
    await click("#pickQuote");
    await page.waitForFunction(()=>!document.querySelector("#desk").hidden &&
      document.querySelector("#stockCode").textContent==="688781.SH");
    await page.click("#overviewLink");await ready("688781.SH");await count(349);
    console.log("首屏三副图、五项同显、双名单、逐日定位、空表和跨页返回通过");

    // Hold one uncached response until a different stock has already drawn.
    const codes = await rows.evaluateAll(ns=>ns.map(n=>n.dataset.code));
    // An incomplete HTTP 200 response must not poison the shared chart cache.
    const missingCode = codes.find(c=>!requested.has(c));
    const incomplete = url=>url.pathname==="/terminal/api/charts" &&
      url.searchParams.get("codes").split(",").includes(missingCode);
    await page.route(incomplete,route=>route.fulfill({json:{}}),{times:1});
    await select(missingCode);
    await get("#pickMessage button").click();
    await ready(missingCode);
    await expectLabels("成交量","KDJ","MACD");
    const slowCode = codes.find(c=>!requested.has(c));
    assert.ok(slowCode);
    let unblock;
    const barrier = new Promise(resolve=>{unblock=resolve;});
    const slowURL = url=>url.pathname==="/terminal/api/charts" && url.searchParams.get("codes").split(",").includes(slowCode);
    await page.route(slowURL,async route=>{
      const response = await route.fetch();
      await barrier;
      await route.fulfill({response});
    },{times:1});
    const pending = page.waitForRequest(req=>slowURL(new URL(req.url())));
    await select(slowCode);
    await pending;
    const late = page.waitForResponse(res=>slowURL(new URL(res.url())));
    await select("688781.SH");await ready("688781.SH");
    const before = await labels();
    unblock();
    await (await late).finished();await frame();
    assert.equal(await get("#pickCode").textContent(),"688781.SH");
    assert.deepEqual(await labels(),before,"迟到的图覆盖当前股票");
    assert.equal(await get("#pickChart").getAttribute("data-code-loaded"),"688781.SH");
    await get("#pickChart").hover();
    await page.mouse.wheel(0,-120);
    await page.waitForFunction(()=>parseInt(document.querySelector("#ovPicks #pickRange").innerText)<100);
    const zoom = await get("#pickRange").innerText();
    await select(codes[0]);await ready(codes[0],null);
    for (let i=1;i<=32;i++) await page.keyboard.press("ArrowDown");
    await ready(codes[32],null);
    assert.equal(await get("#pickRange").innerText(),zoom);
    const selected = get('#pickList [aria-selected=true]');
    assert.equal(await selected.getAttribute("data-code"),codes[32]);
    const box = await selected.boundingBox(), grid=await get("#pickList").boundingBox();
    assert.ok(box.y>=grid.y && box.y+box.height<=grid.y+grid.height+1);
    console.log("迟到请求、缩放、连续翻股和当前行可见通过");

    for (const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,720]]) {
      await page.setViewportSize({width,height});await frame();
      const [plot,list,first] = await Promise.all([get("#pickChart").boundingBox(),
        get("#pickList").boundingBox(),rows.first().boundingBox()]);
      const head = await get("#pickList .pk-head").boundingBox();
      const visible = Math.floor((list.height-head.height)/first.height);
      console.log(width,height,"完整股票行数",visible,"画布",plot.width,plot.height);
      assert.ok(visible>=18 && plot.x>=list.x+list.width-1 && plot.width>=width/2 && plot.height>=height*.55);
      assert.deepEqual(await page.evaluate(()=>[document.body.scrollWidth,document.body.scrollHeight]),[width,height]);
      await expectLabels("成交量","KDJ","MACD");
    }
    // A failed read must not keep yesterday's signal list or chart visible.
    const retryDay = "2026-12-10";
    await page.route(url=>url.pathname==="/terminal/api/candidates" && url.searchParams.get("day")===retryDay,
      route=>route.fulfill({status:503,json:{error:"模拟名单读取中断"}}),{times:1});
    await replay(retryDay);
    await get("#pickRetry").waitFor({state:"visible"});
    assert.equal(await rows.count(),0);
    assert.ok(await get("#pickChart").isHidden());
    await click("#pickRetry");
    await ready(null,retryDay);
    await group("today");await count(105);
    assert.ok(await get("#pickNotice").isHidden());
    console.log("名单读取失败清除旧图和旧行，重试后恢复通过");

    const archive = "2026-12-07";
    const result = page.waitForResponse(res=>{
      const url = new URL(res.url());
      return url.pathname==="/terminal/api/candidates" && url.searchParams.get("day")===archive;
    });
    await replay(archive);
    const old = await (await result).json();
    assert.equal(old.day,archive);
    await ready(null,archive);await group("today");await count(old.stats.today);
    assert.equal(old.stats.today,167);
    assert.equal(old.historyComplete,false);
    assert.match(await get("#pickNotice").innerText(),/仅 2 日核验/);
    await group("watch");await count(119);
    await group("all");await count(264);await ready(null,archive);
    assert.ok((await get("[data-day]").evaluateAll(ns=>ns.map(n=>n.dataset.day))).every(d=>d<=archive));
    await replay(today);await ready();await group("today");await count(125);
    await page.click("#locateDay");await page.fill("#jump","2026-12-02");await page.click("#setReplayDay");
    await page.waitForFunction(()=>document.querySelector("#ovQuality").innerText.includes("未完整核验"));
    assert.ok(await picks.isHidden());
    assert.deepEqual(errors,[]);
    console.log("历史复盘重算、返回最新日期和未核验拦截通过");
  } finally {
    if (browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
