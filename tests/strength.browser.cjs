// Compare a falling market with a rising sector, save a split-interval card, then replay it.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

const temp = mkdtempSync(join(tmpdir(), "strength-proof-"));
const server = spawn("python3", ["-B", "-u", "-c", [
  "from dashboard import Handler, DashboardServer, Path",
  "from sys import argv",
  "Handler.ledger_path=Path(argv[1])/'isolated.db'",
  "Handler.journal_path=Path(argv[1])/'journal.db'",
  "Handler.workspace_path=Path(argv[1])/'workspace.db'",
  "Handler.log_message=lambda *args: None",
  "server=DashboardServer(('127.0.0.1',0),Handler)",
  "print(server.server_port)",
  "server.serve_forever()",
].join("\n"), temp], {cwd:join(__dirname,".."), stdio:["ignore","pipe","inherit"]});

(async () => {
  let browser;
  try {
    const port=Number((await once(server.stdout,"data"))[0]);
    assert.ok(port);
    const origin="http://127.0.0.1:"+port;
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(20000);
    const $=selector=>page.locator(selector);
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    const snap=async name=>{
      if(process.env.STRENGTH_SHOTS) await page.screenshot({path:join(process.env.STRENGTH_SHOTS,name+".png")});
    };
    const day="2026-12-07",start="2026-11-30",pivot="2026-12-03",code="000158.SZ",industry="801103.SI";
    const ready=()=>page.waitForFunction(()=>document.querySelector("#stockCanvas")?.width>300 &&
      !document.querySelector("#stockCanvas").hidden && !document.querySelector("#desk").inert);
    const interval=async()=>{
      await ready();
      await page.waitForFunction(()=>document.querySelector("#scope")?.value==="@interval" &&
        !document.querySelector("#strengthDialog").open);
      assert.equal(await $("#book").inputValue(),"practice");
      assert.equal(await $("#stockCode").innerText(),code);
      assert.equal(await $("#day").inputValue(),day);
      assert.equal(await $("#start").inputValue(),start);
      assert.equal(await $("#end").inputValue(),day);
      assert.equal(await $("#strengthPivot").inputValue(),pivot);
      assert.equal(await $("#strengthAll").isChecked(),false);
      assert.equal(await $("#strengthBands [data-band=counter]").getAttribute("aria-pressed"),"true");
      assert.deepEqual(await $("#strengthFilters [aria-pressed=true]").evaluateAll(rows=>rows.map(el=>el.dataset.gate)),["ahead","both"]);
      return $("#members [data-stock]").evaluateAll(rows=>rows.map(el=>el.dataset.stock));
    };

    await page.goto(origin+"/?feed=native&book=practice&day="+day+"&start="+start+"&end="+day+"&code="+code);
    await ready();
    // Compare both cohorts on this release. The local archive can receive dated membership corrections.
    const quote=async(route,args)=>{
      const url=new URL("/terminal/api/"+route,origin);
      url.search=new URLSearchParams({day,feed:"native",...args});
      const response=await page.request.get(url.toString());
      assert.equal(response.status(),200);
      return (await response.json()).sectors.find(s=>s.id===industry);
    };
    const raw=await quote("snapshot",{length:2});
    const risk=new Set(raw.stocks.filter(x=>x.riskName).map(x=>x.code));
    const original=await quote("strength",{start,end:day,pivot,universe:"legacy"});
    const legacyCodes=original.stocks.filter(x=>["ahead","both"].every(flag=>x.flags.includes(flag))).map(x=>x.code);
    const normal=legacyCodes.filter(x=>!risk.has(x));
    assert.ok(normal.length>1 && normal.length<legacyCodes.length);
    const visibleCodes=()=>$("#members [data-stock]").evaluateAll(rows=>rows.map(el=>el.dataset.stock));
    assert.ok(!(await visibleCodes()).some(k=>risk.has(k)));
    await $("#findStrength").click();
    await $("#strengthBands [data-band=counter]").click();
    await $("#strengthPivot").selectOption(pivot);
    await $('#strengthSectors [data-industry="'+industry+'"]').click();
    await $("#strengthFilters [data-gate=both]").click();
    await $('#strengthStocks [data-candidate="'+code+'"]').click();
    const candidates=await $("#strengthStocks [data-candidate]").evaluateAll(rows=>rows.map(el=>el.dataset.candidate));
    assert.deepEqual([...candidates].sort(),[...normal].sort());
    assert.match(await $("#strengthNotice").innerText(),/ST、\*ST/);
    assert.match(await $("#strengthCompare").innerText(),/逆势上行/);
    assert.match(await $("#strengthLegs").innerText(),/-2\.23%/);
    await snap("counter");
    await $("#strengthApply").click();
    const members=await interval();
    assert.deepEqual([...members].sort(),[...candidates].sort());
    assert.equal(members[0],code);
    await $("#members").focus();
    await page.keyboard.press("ArrowDown");
    await $("#stockCode").filter({hasText:members[1]}).waitFor();
    await page.keyboard.press("ArrowUp");
    await $("#stockCode").filter({hasText:code}).waitFor();
    await snap("candidates");

    await $("#makeCase").click();
    await $("#thesis").fill("检查市场回落时的行业与个股分段表现");
    const saving=page.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname==="/trade/cases");
    await $("#caseForm .primary").click();
    assert.equal((await saving).status(),201);
    await page.waitForURL("**/desk?*#cases");
    const cardURL=page.url();
    const response=await page.request.get(origin+"/trade/cases?book=practice&day="+day);
    assert.equal(response.status(),200);
    const {cases:[card]}=await response.json();
    assert.equal(card.id,new URL(page.url()).searchParams.get("case"));
    assert.equal(card.book,"practice");
    assert.equal(card.evidence.day,day);
    assert.equal(card.evidence.terminal.sectorId,industry);
    const segment=card.evidence.terminal.segment;
    assert.equal(segment.pivot,pivot);
    assert.equal(segment.label,"逆势上行");
    assert.deepEqual(segment.flags,["ahead","both"]);
    assert.equal(segment.universe,"exST");
    assert.equal(segment.matched,candidates.length);
    assert.equal(segment.eligible,original.stocks.filter(x=>!risk.has(x.code)).length);
    assert.equal(segment.sort,"excess");
    await $(".segment-evidence").waitFor();
    assert.match(await $(".evidence").innerText(),/逆势上行 · 同行成分 · 跑赢行业等权 · 前后两段均强/);
    const pct=x=>(x>0?"+":"")+x.toFixed(2)+"%";
    assert.deepEqual(await $(".segment-evidence td").allInnerTexts(),[
      "-7.62%",pct(original.gain),"+41.19%",pct(original.benchmark),
      "-2.23%",pct(original.legs[0]),"+33.10%",pct(original.prices[0]),
      "-5.51%",pct(original.legs[1]),"+6.08%",pct(original.prices[1])
    ]);
    assert.equal(await $(".segment-evidence td .green").count(),5);
    assert.equal(await $(".segment-evidence td .red").count(),7);
    await snap("evidence");
    await $("#replay-terminal").click();
    assert.deepEqual(await interval(),members);
    const replay=new URL(page.url()).searchParams;
    assert.equal(replay.get("release"),card.evidence.version);
    assert.equal(replay.get("segScope"),"sector");
    assert.equal(replay.get("segPivot"),pivot);
    assert.equal(replay.get("segBand"),"counter");
    assert.equal(replay.get("segFlags"),"ahead,both");
    assert.equal(replay.get("segSort"),"excess");
    assert.notEqual(replay.get("segUniverse"),"legacy");
    replay.set("scan","1");
    replay.set("segSort","flow");
    await page.goto(origin+"/?"+replay);
    await $("#strengthDialog[open] #strengthStocks [data-candidate]").first().waitFor();
    assert.equal(await $("#strengthStockOrder").inputValue(),"flow");
    const byFlow=await $("#strengthStocks [data-candidate]").evaluateAll(rows=>rows.map(el=>el.dataset.candidate));
    assert.equal(byFlow.length,candidates.length);
    assert.notDeepEqual(byFlow,members);
    await $("#strengthApply").click();
    assert.deepEqual(await interval(),byFlow);
    await page.reload();
    assert.deepEqual(await interval(),byFlow);
    await $("#start").selectOption("2026-12-01");
    await page.waitForFunction(()=>!document.querySelector("#desk").inert &&
        new URLSearchParams(location.search).get("start")==="2026-12-01");
    assert.notEqual(await $("#scope").inputValue(),"@interval");
    assert.equal(new URL(page.url()).searchParams.has("segBand"),false);

    // Simulate a pre-exclusion response without altering the saved card or the ledger.
    await page.route("**/trade/cases?*",async route=>{
      const response=await route.fetch();
      const json=await response.json();
      const old=json.cases.find(x=>x.id===card.id).evidence.terminal.segment;
      delete old.universe;
      old.matched=legacyCodes.length;
      old.eligible=original.stocks.length;
      await route.fulfill({response,json});
    },{times:1});
    await page.goto(cardURL);
    await $("#replay-terminal").waitFor();
    assert.match(await $(".evidence").innerText(),/旧卡原名单/);
    const oldLink=new URL(await $("#replay-terminal").getAttribute("href"),origin);
    assert.equal(oldLink.searchParams.get("segUniverse"),"legacy");
    await $("#replay-terminal").click();
    assert.deepEqual((await interval()).sort(),[...legacyCodes].sort());
    assert.equal(new URL(page.url()).searchParams.get("segUniverse"),"legacy");
    assert.match(await $("#breadth").innerText(),/旧卡.*ST/);
    assert.ok(await $("#makeCase").isDisabled());
    await $("#openLocator").click();
    await $("#locatorDialog input").fill("600519");
    await page.keyboard.press("Enter");
    assert.equal(await $("#stockCode").innerText(),"600519.SH");
    await $("#research").click();
    await $("#backList").click();
    assert.equal(new URL(page.url()).hash,"");
    assert.deepEqual((await interval()).sort(),[...legacyCodes].sort());
    assert.ok(await $("#makeCase").isDisabled());
    await $("#findStrength").click();
    await $("#strengthStocks [data-candidate]").first().waitFor();
    const rescanned=await $("#strengthStocks [data-candidate]").evaluateAll(rows=>rows.map(el=>el.dataset.candidate));
    assert.deepEqual(rescanned,candidates);
    await $("#strengthApply").click();
    assert.deepEqual(await interval(),members);
    assert.equal(new URL(page.url()).searchParams.has("segUniverse"),false);
    for(const exit of [
      ()=>$('#signalFilters [data-filter="领先"]').click(),
      ()=>$('#sectorList [data-sector="801081.SI"]').click(),
      ()=>$("#scope").selectOption("")
    ]){
      await page.goto(oldLink.toString());
      await interval();
      await exit();
      assert.equal(await $("#scope").inputValue(),"");
      assert.equal(await $('#scope option[value="@interval"]').count(),0);
      assert.equal(new URL(page.url()).searchParams.has("segUniverse"),false);
      assert.ok(!(await visibleCodes()).some(k=>risk.has(k)));
      assert.ok(await $("#makeCase").isEnabled());
    }
    await $("#makeCase").click();
    assert.doesNotMatch(await $("#caseContext").innerText(),/区间挖掘依据/);
    await $("#thesis").fill("退出旧名单后建普通交易卡");
    const ordinary=page.waitForResponse(r=>r.request().method()==="POST" && new URL(r.url()).pathname==="/trade/cases");
    await $("#caseForm .primary").click();
    const created=await ordinary;
    assert.equal(created.status(),201);
    assert.equal(created.request().postDataJSON().data.terminal.segment,undefined);
    assert.deepEqual(errors,[]);
    console.log("通过逆势上行分段挖掘、"+members.length+" 只候选翻查与建卡、旧卡 "+legacyCodes.length+" 只原名单回放与退出。");
  } finally {
    if(browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
