// Live UI + archived quotes. Only the server created here may receive practice writes.
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const assert = require("node:assert/strict");

const temp = mkdtempSync(join(tmpdir(), "lifecycle-proof-"));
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
    const port = Number((await once(server.stdout,"data"))[0]);
    assert.ok(port);
    const origin="http://127.0.0.1:"+port;
    browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(20000);
    const errors=[],fillQueries=[],hiddenResearch=[];
    page.on("request",request=>{
      const url=new URL(request.url());
      if (page.url().includes("/desk?") && /#(cases|review)$/.test(page.url()) &&
          ["/trade/discover","/trade/rotation","/trade/market"].includes(url.pathname)) hiddenResearch.push(url.pathname);
      if (url.pathname==="/trade/fill-window") fillQueries.push(url.searchParams.get("day"));
    });
    page.on("pageerror", error=>errors.push(error.message));
    const $=selector=>page.locator(selector);
    const snap=async name=>{
      if(process.env.LIFECYCLE_SHOTS) await page.screenshot({path:join(process.env.LIFECYCLE_SHOTS,name+".png")});
    };
    const ready=()=>page.waitForFunction(()=>document.querySelector("#stockCanvas")?.width>300 &&
      !document.querySelector("#stockCanvas").hidden && !document.querySelector("#desk").inert);
    const stage=async (day,status)=>{
      await page.waitForFunction(([day,status])=>document.querySelector("#asof")?.value===day &&
        document.querySelector(".case-title [data-stage]")?.dataset.stage===status &&
        !document.querySelector("main").inert,[day,status]);
      assert.equal(await $("#book").inputValue(),"practice");
    };
    const ledger=async (day,book="practice")=>{
      const response=await page.request.get(origin+"/trade/cases?day="+day+"&book="+book);
      assert.equal(response.status(),200);
      return response.json();
    };
    const write=async (form,type,expected=201)=>{
      const response=page.waitForResponse(resp=>resp.request().method()==="POST" &&
        new URL(resp.url()).pathname.startsWith("/trade/cases") && resp.request().postDataJSON().type===type);
      await $(form+" button[type=submit]").click();
      const result=await response, body=await result.json();
      assert.equal(result.status(),expected,JSON.stringify(body));
      return body;
    };
    const fill=async (type,price,qty,fee,reason,expected=201)=>{
      if(type==="sell") await $('[data-action="sell"]').click();
      for (const [key,value] of Object.entries({price,qty,fee,reason})) {
        await $('#fill-form [name="'+key+'"]').fill(String(value));
      }
      return write("#fill-form",type,expected);
    };
    const advance=async(day,status)=>{
      assert.equal(await $("[data-advance]").getAttribute("data-advance"),day);
      await $("[data-advance]").click();
      await stage(day,status);
      assert.equal(await $('#fill-form input[name="day"]').inputValue(),day);
      await $("#fill-window").filter({hasText:"归档原价"}).waitFor();
    };
    const entry="2026-12-02", buy="2026-12-03", partial="2026-12-04", closing="2026-12-07";
    const code="000158.SZ";
    await page.goto(origin+"/?feed=native&book=practice&day="+entry+"&start=2026-11-25&end="+entry+"&code="+code);
    await ready();
    assert.equal(await $("#stockCode").innerText(),code);
    const start=await $("#start").inputValue();
    assert.equal(start,"2026-11-25");
    await $("#makeCase").click();
    await $("#thesis").fill("练习样本，记录全 A、行业和个股区间方向。");
    await $("#caseForm .primary").click();
    await page.waitForURL("**/desk?*#cases");
    await stage(entry,"watching");
    const evidence=(await ledger(entry)).cases[0].evidence;
    assert.equal(evidence.day,entry);
    assert.equal(evidence.terminal.start,start);
    assert.equal(evidence.terminal.end,entry);
    assert.equal(evidence.terminal.feed,"native");
    assert.equal(evidence.stock.signals.length,0);
    assert.equal("b3" in evidence.terminal,false);
    assert.doesNotMatch(await $('#plan-form [name="setup"]').textContent(),/B3/);
    assert.equal(await $('#plan-form [name="setup"]').inputValue(),"自主观察");
    for (const [key,value] of Object.entries({
      entry:"22",stop:"21",budget:"500",trigger:"以当日历史区间演练",harvest:"记录部分兑现",exit:"登记剩余持仓退出",
    })) await $('#plan-form [name="'+key+'"]').fill(value);
    assert.match(await $("#risk-preview").innerText(),/500 股/);
    const plan=await write("#plan-form","plan");
    await stage(entry,"planned");
    assert.equal(plan.plan.plannedQty,500);
    assert.equal(plan.plan.plannedRisk,500);
    assert.match(await $("#case-detail").innerText(),/等待下一个交易日/);
    assert.equal(await $("#fill-form").count(),0);
    await snap("planned");
    await advance(buy,"planned");
    assert.match(await $("#fill-window").innerText(),/21.81–22.36/);
    const date=$('#fill-form input[name="day"]');
    assert.equal(await date.getAttribute("max"),buy);
    await date.fill(partial);
    await $("#fill-window").filter({hasText:"不得超过当前证据日"}).waitFor();
    await date.fill(buy);
    await $("#fill-window").filter({hasText:"归档原价"}).waitFor();
    assert.ok(fillQueries.every(day=>day<=buy));
    const outside=await fill("buy",25,500,5,"原价区间外，必须拒绝",400);
    assert.match(outside.error,/原价区间/);
    assert.equal((await ledger(buy)).cases[0].events.length,2);
    const opened=await fill("buy",22,500,5,"模拟开仓");
    await stage(buy,"holding");
    assert.equal(opened.position.remainingCost,11005);
    assert.equal(opened.position.sellableQty,0);
    assert.equal(opened.position.totalFees,5);
    assert.equal(opened.position.overBudget,true);
    assert.match(await $("#case-detail").innerText(),/500 \/ 0/);
    assert.match(await $("#case-detail .risk-alert").innerText(),/505.00 元，高于预算 500.00 元，超出 5.00 元/);
    assert.equal(await $('[data-action="sell"]').count(),0);
    await snap("opened");
    await advance(partial,"holding");
    assert.match(await $("#case-detail").innerText(),/500 \/ 500/);
    const reduced=await fill("sell",24,200,7,"按预案部分退出");
    await stage(partial,"holding");
    assert.equal(reduced.position.qty,300);
    assert.equal(reduced.position.sellableQty,300);
    assert.equal(reduced.position.remainingCost,6603);
    assert.equal(reduced.position.totalFees,12);
    assert.equal(reduced.position.realizedPnl,391);
    assert.equal(reduced.position.rMultiple,.782);
    assert.match(await $("#case-detail").innerText(),/6,603.00/);
    assert.match(await $("#case-detail").innerText(),/浮动损益 \+654.00 元 · 剩余风险 303.00 元/);
    await snap("reduced");
    await $('nav [data-view="review"]').click();
    await $("#review-view").waitFor();
    const review=await $("#review-view").innerText();
    assert.match(review,/7,257.00/);
    assert.match(review,/\+654.00/);
    assert.match(review,/303.00/);
    await snap("holding-review");
    await $("[data-open]").click();
    await stage(partial,"holding");
    await advance(closing,"holding");
    const sold=await fill("sell",23.5,300,9,"退出余仓");
    await stage(closing,"closed");
    assert.equal(sold.position.qty,0);
    assert.equal(sold.position.totalFees,21);
    assert.equal(sold.position.realizedPnl,829);
    assert.equal(sold.position.rMultiple,1.658);
    assert.match(await $("#case-detail").innerText(),/\+829.00/);
    await $('#review-form [name="discipline"]').selectOption("部分偏离");
    const lesson="复核三次费用，检查计划风险与开仓费用差额。";
    await $('#review-form [name="lesson"]').fill(lesson);
    await write("#review-form","review");
    await stage(closing,"reviewed");
    await page.reload();
    await stage(closing,"reviewed");
    assert.ok((await $("#case-detail").innerText()).includes(lesson));
    const full=await ledger(closing);
    assert.equal(full.cases[0].version,6);
    assert.deepEqual(full.cases[0].evidence,evidence);
    assert.equal(full.riskDesk.verifiedRealizedPnl,829);
    assert.deepEqual(full.riskDesk.bySetup,[{label:"自主观察",count:1,positive:1,netPnl:829}]);
    assert.deepEqual(full.riskDesk.byDiscipline,[{label:"部分偏离",count:1,positive:1,netPnl:829}]);
    assert.deepEqual((await ledger(closing,"personal")).cases,[]);
    assert.deepEqual((await ledger("2026-12-01")).cases,[]);
    await $('nav [data-view="review"]').click();
    await $("#review-view").waitFor();
    assert.match(await $("#review-view").innerText(),/部分偏离/);
    await snap("closed-review");
    await $("#prev-day").click();
    await stage(partial,"holding");
    assert.match(await $("#review-view").innerText(),/\+391.00/);
    const then=await ledger(partial);
    assert.equal(then.cases[0].events.length,4);
    assert.equal(then.cases[0].review,null);
    assert.equal(then.riskDesk.verifiedRealizedPnl,391);
    assert.ok(!(await $("#case-detail").textContent()).includes(lesson));
    await $('nav [data-view="cases"]').click();
    await $(".evidence .details summary").first().click();
    assert.equal(new URL(await $("#replay-terminal").getAttribute("href"),origin).searchParams.has("segBand"),false);
    await $("#replay-terminal").click();
    await ready();
    assert.equal(await $("#day").inputValue(),entry);
    assert.equal(await $("#stockCode").innerText(),code);
    assert.equal(await $("#start").inputValue(),start);
    assert.equal(await $("#end").inputValue(),entry);
    assert.equal(new URL(page.url()).searchParams.get("release"),evidence.version);
    await page.waitForLoadState("networkidle");
    // A second card uses a split interval. Numbers and labels come from the server.
    const pivot="2026-11-27", flags=["ahead","both"];
    await $("#findStrength").click();
    await $("#strengthBands [data-band=lead]").waitFor();
    await $("#strengthPivot").selectOption(pivot);
    await $("#strengthBands [data-band=lead]").click();
    await $("#strengthAll").check();
    await $("#strengthFilters [data-gate=both]").click();
    await $('#strengthStocks [data-candidate="'+code+'"]').click();
    await $("#strengthApply").click();
    const intervalList=await $("#scope").inputValue();
    assert.equal(intervalList,"@interval");
    await $("#makeCase").click();
    assert.match(await $("#caseContext").innerText(),/区间挖掘依据/);
    await $("#thesis").fill("检查分段相对表现");
    await $("#caseForm .primary").click();
    await page.waitForURL("**/desk?*#cases");
    await stage(entry,"watching");
    const segment=$(".segment-evidence");
    assert.match(await $(".evidence").innerText(),/同涨领先 · 跨行业 · 跑赢行业等权 · 前后两段均强/);
    assert.equal(await segment.locator("td .red").count(),12);
    // Later releases corrected historical membership. Compare with the exact
    // source and keep independent numeric checks for both archived editions.
    const frozen=(await ledger(entry)).cases.find(c=>c.evidence.terminal?.segment).evidence.terminal.segment;
    const proof=["market","sector","stock","benchmark"];
    const shown=await segment.locator("td").allInnerTexts();
    assert.deepEqual(shown,[-1,0,1].flatMap(i=>proof.map(k=>{
      const n=i<0?frozen[k]:frozen[k+"Legs"][i];
      return "+"+n.toFixed(2)+"%";
    })));
    if (evidence.version==="20261207-beb57849") assert.deepEqual(shown,[
      "+30.09%","+66.14%","+61.09%","+17.88%",
      "+14.93%","+24.18%","+21.00%","+9.88%",
      "+13.18%","+33.79%","+33.14%","+6.99%"
    ]);
    if (evidence.version==="20261211-3edaf725") assert.deepEqual(shown,[
      "+30.09%","+65.45%","+61.09%","+17.82%",
      "+14.93%","+23.97%","+21.00%","+9.86%",
      "+13.18%","+33.46%","+33.14%","+6.95%"
    ]);
    const replay=new URL(await $("#replay-terminal").getAttribute("href"),origin).searchParams;
    assert.equal(replay.get("segPivot"),pivot);
    assert.equal(replay.get("segBand"),"lead");
    assert.equal(replay.get("segFlags"),flags.join(","));
    assert.equal(replay.get("segScope"),"all");
    await snap("split");
    await $("#replay-terminal").click();
    await ready();
    await page.waitForFunction(scope=>document.querySelector("#scope")?.value===scope,intervalList);
    assert.equal(await $("#stockCode").innerText(),code);
    assert.equal(await $("#strengthPivot").inputValue(),pivot);
    assert.equal(await $("#strengthAll").isChecked(),true);
    assert.equal(await $("#strengthBands [data-band=lead]").getAttribute("aria-pressed"),"true");
    assert.deepEqual(await $("#strengthFilters [aria-pressed=true]").evaluateAll(rows=>rows.map(el=>el.dataset.gate)),flags);
    assert.deepEqual(errors,[]);
    assert.deepEqual(hiddenResearch,[]);
    console.log("通过历史原价练习、分批退出、费用与归因、刷新、历史回看及分段图证。");
  } finally {
    if(browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
