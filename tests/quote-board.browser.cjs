// Run with Playwright and the published 2026-12-11 sample. Never use a running desk.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { chromium } = require("playwright");

const day = "2026-12-07", start = "2026-11-30", release = "20261211-3edaf725";
const temp = mkdtempSync(join(tmpdir(), "quote-board-"));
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
    const base=new URLSearchParams({day,start,end:day,release,feed:"native",book:"practice",level:"L1",sector:"801080.SI"});
    const current=row("801080.SI");
    const item=k=>current+' [data-reading="'+k+'"]';
    const tab=id=>click("button[data-tab="+id+"]");
    const hint=selector=>$(selector).getAttribute("title");
    const cap=()=>click("#capOnly");
    const count=async n=>assert.equal((await members()).length,n);
    let failOnce=true;
    await page.route("**/terminal/api/trends?*",route=>{
      if(!failOnce) return route.continue();
      failOnce=false;
      return route.fulfill({status:503,json:{error:"模拟重试"}});
    });
    await page.goto(origin+"/?"+base);
    await ready();
    await count(487);
    assert.match(await hint("#findStrength"),/全 A/);
    assert.match(await text(item("d1")),/-6.46%/);
    assert.match(await text(item("gain")),/-11.18%/);
    assert.match(await text(item("price")),/-7.50%/);
    assert.match(await hint(item("price")),/可比 496 家/);
    assert.match(await hint("[data-sector-sort=gain]"),/量能/);
    await click("[data-mode=chips]");
    assert.match(await hint("[data-sector-sort=gain]"),/活筹/);
    assert.match(await text(item("price")),/-7.50%/);
    await tab("flow");
    assert.match(await text(item("mf")),/-175.00/);
    assert.match(await hint(item("mf")),/496\/496/);
    assert.match(await hint(item("active")),/4859.60.*4545.74.*-313.86/);
    await tab("width");
    assert.match(await text(item("top")),/40.97%/);
    assert.match(await hint(item("top")),/12.75.*134.*31.12/);
    const px=await $(current+" .series").evaluateAll(nodes=>nodes.map(n=>parseFloat(n.style.height)));
    assert.equal(px.length,5);
    assert.ok(Math.abs(px[1]-14*448/496)<.01);
    for (const [name,total] of [["当日涨",50],["区间涨",44]]) {
      await click(current+' [data-drill="'+name+'"]');
      const original=await hint("#breadth");
      assert.ok(original.startsWith(name+" "+total+" · 可列 "));
      assert.match(original,/风险警示/);
      if (name==="区间涨") assert.match(original,/无报价/);
      await cap();
      assert.ok((await hint("#breadth")).includes(original));
      assert.match(await text("#breadth"),/市值达标/);
      await cap();
      assert.equal(await hint("#breadth"),original);
      await click("#breadth button");
    }
    await click("[data-mode=volume]");
    await tab("trend");
    await click("#retryTrends");
    await $(current+" .spark svg").waitFor();
    assert.equal(await text(item("trend5")),"+3.08");
    assert.equal(await text(item("trend20")),"+2.67");
    assert.match(await hint(item("trend20")),/2026-11-09/);
    await $(current+" .spark").hover();
    assert.equal(await $(".trend-preview:visible time").count(),20);
    await click("[data-sector-sort=trend20]");
    await page.setViewportSize({width:1000,height:768});
    await frame();
    assert.ok(await $("#trendPeriod").isVisible());
    await click("#trendPeriod");
    assert.ok(await $(item("trend5")).isVisible());
    assert.ok(!(await $(item("trend20")).isVisible()));
    await page.setViewportSize({width:1366,height:768});
    await frame();
    assert.ok(await $(item("trend20")).isVisible());
    console.log("已核对行业表头、资金式、五日百分比、21日端点、重试、窄屏和悬停。");
    await tab("sector");
    await cap();
    await count(234);
    await tab("b1");
    await click(current+" [data-pattern=B1]");
    await ready();
    await count(4);
    assert.equal(await text(item("members")),"497");
    assert.match(await text("#listFoot"),/6\/478.*1.26%/);
    assert.match(await text("#breadth"),/6 家.*4 家/);
    assert.equal(await $(".member-tags .state").count(),4);
    await click("[data-filter=领先]");
    await count(0);
    assert.match(await text("#members .empty"),/B1 6 家.*领先 0 家.*保留百亿.*移除「领先」可看 4 家/);
    assert.ok(await $("#capOnly").isChecked());
    await click("[data-filter=领先]");
    await count(4);
    await $("#stockSort").selectOption("flow");
    assert.deepEqual(await $(".member [data-reading=flow]").allTextContents(),["+0.01","-0.37","-0.54","-3.80"]);
    assert.equal(await text("[data-stock-sort=industryRank]"),"原名次");
    assert.equal(await text(".member:first-of-type > span:first-child"),"487");
    await click('[data-stock="688781.SH"]');
    assert.match(await text("#memberPosition"),/1\/4/);
    assert.match(await text(".memberhead"),/收盘.*超额.*净额亿/s);
    await $("#sort").selectOption("ratio");
    const rate = name => $(".listrow").filter({hasText:name}).locator("[data-pattern=B1]");
    assert.equal(await rate("银行").innerText(),"14.29%");
    assert.equal(await rate("传媒").innerText(),"13.82%");
    assert.match(await rate("传媒").getAttribute("title"),/17\/123/);
    assert.ok(await rate("银行").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await click("[data-sector-sort=ratio]");
    assert.match(await text("[data-sector-sort=ratio]"),/↑/);
    for(const [key,label] of [["b2Rate","B2"],["brickRate","首砖"],["needleRate","单针"]]) {
      await $("#sort").selectOption(key);
      assert.match(await text(current+' [data-pattern="'+label+'"]'),/%$/);
    }
    assert.match(await text("#listFoot"),/按单针率排.*正看 B1/);
    await count(4);
    await $("#sort").selectOption("b1");
    assert.equal(await text(current+" [data-pattern=B1]"),"6");
    await $("#stockSort").selectOption("ret");
    await click(current+" [data-pattern=B1]");
    const before=await members();
    await press("ArrowDown");
    assert.equal(await text("#stockCode"),before[1]);
    await cap();
    await count(6);
    assert.deepEqual((await members()).filter(c=>before.includes(c)),before);
    await click(current+' [data-pattern="单针"]');
    await count(16);
    assert.match(await text("#listFoot"),/16\/487/);
    assert.match(await hint(current+' [data-pattern="单针"]'),/16\/487/);
    for(const tags of await $(".member-tags").all())assert.match(await tags.getAttribute("title"),/单针/);
    for (const [value,metric] of [["j","J "],["flow","大单净额"],["flow5","5日净额"],["volumeRatio","量/前20峰"]]) {
      await $("#stockSort").selectOption(value);
      assert.doesNotMatch(await text(".memberhead"),/标签/);
      assert.equal(await $(".member > :nth-child(2) .member-tags").count(),16);
      assert.equal(await $(".member-tags").getByText("单针",{exact:true}).count(),16);
      assert.ok((await $(".member").first().getAttribute("title")).includes(metric));
    }
    await $("#sort").selectOption("needleRate");
    const ids=await $(".listrow").evaluateAll(ns=>ns.map(n=>n.dataset.sector));
    const rates=await page.evaluate(day=>Object.fromEntries(window.terminalSearch.current(day).sectors.map(s=>
      [s.id,s.signalValid["单针"]?s.signalCounts["单针"]/s.signalValid["单针"]:null])),day);
    const sorted=ids.map(id=>rates[id]).filter(x=>x!=null);
    assert.deepEqual(sorted,[...sorted].sort((a,b)=>b-a));
    await tab("sector");
    await click("#findStrength");
    assert.match(await text("#strengthPeriod"),/申万一级.*量能/);
    await press("Escape");
    const target = '[data-stock="688781.SH"]';
    const tagCell = '#members '+target+' > :nth-child(2) .member-tags';
    await page.goto(origin+'/?feed=native&day=2026-12-11&book=practice&level=L1&sector=801080.SI&code=688781.SH&release=20261211-3edaf725');
    await ready();
    assert.equal(await text("#stockCode"),"688781.SH");
    assert.equal(await $(".memberhead > *").count(),6);
    assert.deepEqual(await $(tagCell+" b").allTextContents(),["B1","首砖","白>黄"]);
    assert.equal(await $(tagCell+" .pattern").count(),2);
    assert.equal(await $(tagCell+" .state").count(),1);
    const details = await hint(tagCell);
    assert.match(details,/2026-12-11.*视涯科技/);
    assert.match(details,/B1.*J 1.69/);
    assert.match(details,/首砖.*70%/);
    assert.match(details,/白线 50.68.*黄线 47.87/);
    for (const width of [1366,1280,1000,360]) {
      await page.setViewportSize({width,height:768});
      await frame();
      const fit=await $(tagCell).evaluate(tags=>{
        const name=tags.parentElement, row=name.parentElement;
        return name.firstChild.textContent==="视涯科技" &&
          row.children.length===6 && name.scrollWidth<=name.clientWidth+1 &&
          tags.lastElementChild.getBoundingClientRect().right<=row.children[2].getBoundingClientRect().left+1;
      });
      assert.ok(fit,"视涯科技的三项标记需完整跟在名称后，视口 "+width);
    }
    const visible = () => $("#members").evaluate(list => {
      const row=list.querySelector("[aria-selected=true]").getBoundingClientRect();
      return row.top>=list.querySelector(".memberhead").getBoundingClientRect().bottom &&
        row.bottom<=list.getBoundingClientRect().bottom+1;
    });
    await page.setViewportSize({width:1366,height:768});
    await tab("trend");
    assert.ok(await visible());
    assert.match(await text("#memberPosition"),/23\/48/);
    // Backward traversal reaches a sortable column before the list container.
    await $("#flowToggle").focus();
    await press("Shift+Tab");
    assert.equal(await page.evaluate(()=>document.activeElement.dataset.stockSort),"excess");
    await press("ArrowDown");
    assert.equal(await text("#stockCode"),"688018.SH");
    await press("ArrowUp");
    assert.equal(await text("#stockCode"),"688781.SH");
    await $("#sectorList").focus();
    await $("#capOnly").focus();
    await press("Tab");
    assert.equal(await page.evaluate(()=>document.activeElement.id),"members");
    await press("ArrowDown");
    assert.equal(await text("#stockCode"),"688018.SH");
    assert.match(await text("#memberPosition"),/24\/48/);
    await press("ArrowUp");
    assert.equal(await text("#stockCode"),"688781.SH");
    assert.equal(await $(current).getAttribute("aria-selected"),"true");
    assert.match(await text("#breadth"),/白>黄 49.*风险警示 1.*可选 48/);
    await cap();
    await count(31);
    assert.match(await text("#breadth"),/白>黄 49.*风险警示 1.*可选 48.*百亿 31/);
    await $("#stockSearch").fill("视涯科技");
    await count(1);
    assert.match(await text("#breadth"),/搜索交集 1 家.*市值达标 1 家/);
    assert.match(await hint("#breadth"),/白>黄 49.*风险警示 1.*可选 48.*搜索交集 1 家/);
    await $("#stockSearch").fill("");
    await count(31);
    await cap();
    await $(current+" [data-drill]").click();
    await count(48);
    await click(target);
    for(const [width,height] of [[1440,900],[1366,768],[1000,768]]) {
      await page.setViewportSize({width,height});
      await frame();
      await $("#stockSort").selectOption("j");
      await frame();
      assert.ok(await visible(),"J 排序后当前股可见 "+width);
      assert.match(await text("#memberPosition"),/39\/48/);
      assert.equal(await text(target+" [data-reading=j]"),"1.7");
      assert.ok(await $("#members").evaluate(list=>[...list.querySelectorAll(".member > *, .memberhead > *")]
        .every(el=>el.scrollWidth<=el.clientWidth+1)), "名称、标签与排序值不截断 "+width);
      await $("#stockSort").selectOption("ret");
    }
    // Review cutoff and viewport are independent. Locating a candle never resets a screen.
    await page.setViewportSize({width:1366,height:768});
    const baseline=await members();
    const snapshot=()=>page.evaluate(()=>["day","start","end"].map(k=>document.getElementById(k).value)
      .concat(document.querySelector("#stockCode").textContent));
    const initial=await snapshot();
    await $("#stockSearch").fill("乐鑫科技");
    await count(1);
    assert.equal(await text("#makeCase"),"给视涯科技建卡");
    await press("Enter");
    assert.equal(await text("#stockCode"),"688018.SH");
    assert.equal(await text("#makeCase"),"建交易卡");
    await $("#stockSearch").fill("");
    await click(target);
    await click("#locateDay");
    assert.equal(await $("#dateDays [data-date]").count(),31);
    assert.ok(await $('#dateDays [data-date="2026-12-06"]').isDisabled());
    await $("#jump").fill("20260901");
    await press("Enter");
    await frame();
    assert.equal(await $("#locateDay").inputValue(),"2026-09-01");
    const range=async()=>await text("#range");
    const countBars=async()=>Number((await range()).match(/(\d+) 根/)[1]);
    assert.equal(await countBars(),100);
    for(const key of ["marketRead","sectorRead","stockRead"]) assert.match(await text("#"+key),/2026-09-01/);
    assert.equal(await $("#chartPanel").evaluate(el=>el.classList.contains("viewing-history")),true);
    assert.equal(await $("#quoteDay").evaluate(el=>getComputedStyle(el,"::before").content),'"复盘"');
    await click("#next");
    assert.equal(await $("#locateDay").inputValue(),"2026-09-02");
    await click("#prev");
    assert.equal(await $("#locateDay").inputValue(),"2026-09-01");
    await frame();
    const beforeDrag = (await range()).split(" → ")[0];
    const canvas = $("#sectorCanvas");
    const bounds = await canvas.boundingBox();
    await page.mouse.move(bounds.x+300,bounds.y+45);
    await page.mouse.down();
    await page.mouse.move(bounds.x+235,bounds.y+45,{steps:5});
    await page.mouse.up();
    await frame();
    assert.ok((await range()).split(" → ")[0]>beforeDrag,"可以拖到定位日之后");
    assert.equal(await countBars(),100);
    await canvas.focus();
    await press("ArrowUp");
    await frame();
    assert.equal(await countBars(),83);
    await press("ArrowDown");
    await frame();
    assert.equal(await countBars(),100);
    assert.deepEqual(await snapshot(),initial);
    assert.deepEqual(await members(),baseline);
    await $("#stockCanvas").dblclick();
    for (const study of ["kdj","macd","needle","brick"]) await click('[data-indicator="'+study+'"]');
    assert.equal(await $('[data-indicator][aria-pressed=true]').count(),5);
    await click('[data-indicator="macd"]');
    assert.equal(await $('[data-indicator][aria-pressed=true]').count(),4);
    await click("#restoreCharts");
    assert.equal(await $('[data-indicator][aria-pressed=true]').count(),1);
    await click("#locateDay");
    await click("#lastDate");
    await frame();
    assert.equal(await $("#locateDay").inputValue(),initial[0]);
    assert.deepEqual(await snapshot(),initial);
    console.log("已核对定位、拖动、同步日期、建卡对象、键盘缩放和多副图。");
    await $("#members").evaluate(list=>{list.scrollTop=0;});
    await frame();
    assert.equal(await $("#members").evaluate(list=>list.scrollTop),0,"手动滚动不拉回");
    await $("#sectorList").focus();
    await press("ArrowDown");
    assert.match(await text("#memberTitle"),/煤炭/);
    assert.deepEqual(errors,[]);
    console.log("已核对四列单项分母和命中率、总市值、标签、叠加过滤及区间挖掘标题。");
  } finally {
    if(browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
