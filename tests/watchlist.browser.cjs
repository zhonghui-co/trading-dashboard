// A local server, private browser contexts and temporary SQLite only.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const temp = mkdtempSync(join(tmpdir(),"watchlist-"));
const server = spawn("python3",["-Bu","-c",[
  "from dashboard import Handler,DashboardServer,Path",
  "import sys",
  "root=Path(sys.argv[1])",
  "Handler.workspace_path=root/'research.sqlite3'",
  "Handler.ledger_path=root/'empty.sqlite3'",
  "Handler.journal_path=root/'journal.sqlite3'",
  "Handler.log_message=lambda *args:None",
  "server=DashboardServer(('127.0.0.1',0),Handler)",
  "print(server.server_port)",
  "server.serve_forever()",
].join("\n"),temp], {cwd:join(__dirname,".."),stdio:["ignore","pipe","inherit"]});

(async ()=>{
  let browser;
  try {
    const port=Number((await once(server.stdout,"data"))[0]);
    const origin="http://127.0.0.1:"+port;
    const date="2026-12-07", home=origin+"/?day="+date+"&feed=native&code=000158.SZ";
    browser=await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH||undefined});
    const errors=[];
    async function newPage(){
      const p=await browser.newPage({viewport:{width:1366,height:768}});
      p.on("pageerror",e=>errors.push(e.message));
      p.setDefaultTimeout(30000);
      return p;
    }
    const p=await newPage();
    const $=s=>p.locator(s);
    const codes=()=>$("#watchlist tr[data-watch-code]").evaluateAll(rows=>rows.map(r=>r.dataset.watchCode));
    const ready=(page=p,book="practice",day=date)=>page.waitForFunction(({book,day})=>{
      const ws=window.TradingWorkspace?.status(), watch=document.querySelector("#watchlist");
      return ws?.book===book && ws.day===day && ws.state==="ready" &&
        location.hash==="#watchlist" && watch && !watch.hidden && !watch.inert &&
        watch.querySelector(".wl-source")?.textContent.includes(day) &&
        document.querySelector("#desk").hidden && document.querySelector("#watchlistLink[aria-current=page]");
    },{book,day});
    const save=async action=>{
      const pending=p.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/desk/workspace"));
      await action();
      const response=await pending;
      assert.ok(response.ok(),await response.text());
      await p.waitForFunction(()=>window.TradingWorkspace.status()?.state==="ready");
      return response.json();
    };
    await p.goto(home);
    await p.waitForFunction(()=>!document.querySelector("#desk").inert &&
      document.querySelector("#stockCanvas").width>300 && !document.querySelector("#stockCanvas").hidden);
    await p.click("#watchlistLink");
    await ready();
    assert.equal(await $("dialog[open]").count(),0);
    assert.deepEqual(await codes(),[]);
    await p.keyboard.press("Escape");
    await $("#desk:visible").waitFor();
    const first=await save(()=>p.click("#star"));
    assert.equal(first.entries.length,1);
    assert.equal(first.entries[0].group,"自选");
    assert.equal(first.entries[0].code,"000158.SZ");
    await p.click("#watchlistLink");
    await ready();
    await $("#watchlist canvas:visible").waitFor();
    assert.deepEqual(await codes(),["000158.SZ"]);
    await p.keyboard.press("ArrowLeft");
    assert.match(await $(".wl-read").innerText(),/2026-12-04/);
    await p.keyboard.press("ArrowRight");
    assert.match(await $(".wl-read").innerText(),/2026-12-07/);
    await p.goBack();
    await $("#desk:visible").waitFor();
    await p.goForward();
    await ready();

    // Enter from search adds one exact stock and retains the watchlist page.
    const add=async(term,code,keyboard=false)=>{
      await p.fill(".wl-add",term);
      await $(".wl-options [data-add]").first().waitFor();
      assert.match(await $(".wl-options [data-add]").first().innerText(), new RegExp(code));
      const written=await save(()=>keyboard ? p.keyboard.press("Enter") : $(".wl-options [data-add]").first().click());
      assert.equal(written.entries.at(-1).code,code);
      assert.equal(written.entries.at(-1).group,"自选");
      await ready();
    };
    await add("GZMT","600519.SH",true);
    await add("600036","600036.SH");
    assert.deepEqual(await codes(),["600036.SH","600519.SH","000158.SZ"]);
    // Picking the same stock reveals it without creating a fresh observation.
    await p.fill(".wl-filter","600036");
    await p.fill(".wl-add","600519");
    assert.match(await $(".wl-options [data-add]").first().innerText(),/已自选/);
    await p.keyboard.press("Enter");
    assert.equal(await $('#watchlist tr[aria-selected=true]').getAttribute("data-watch-code"),"600519.SH");
    assert.equal(await p.evaluate(()=>TradingWorkspace.records("practice","2026-12-07","entries").length),3);
    await p.click('[data-order="name"]');
    await p.fill(".wl-filter","600519");
    assert.deepEqual(await codes(),["600519.SH"]);
    await p.fill(".wl-filter","");
    await p.click('[data-watch-code="600519.SH"]');
    await p.keyboard.press("ArrowDown");
    const picked=await $('#watchlist tr[aria-selected=true]').getAttribute("data-watch-code");
    assert.notEqual(picked,"600519.SH");
    await p.keyboard.press("Enter");
    await $("#stockCanvas:visible").waitFor();
    assert.equal(await $("#stockCode").textContent(),picked);

    // An industry in research group 自选 does not expand the watchlist.
    await p.click("#research");
    await p.click('[data-rp="sector"]');
    await p.fill('#researchEditor [name="thesis"]',"行业整体观察");
    const result=await save(()=>p.click("#researchEditor [type=submit]"));
    const sector=result.entries.at(-1);
    assert.equal(sector.level,"L2");
    assert.equal(result.entries.length,4);
    await p.click('[data-member="000158.SZ"]');
    await p.click('[data-rp="edit"]');
    await p.fill('#researchEditor [name="thesis"]',"库存需跟踪");
    await save(()=>p.click("#researchEditor [type=submit]"));
    await p.click("#watchlistLink");
    await ready();
    assert.equal((await codes()).length,3);
    await save(()=>p.click('[data-watch-code="000158.SZ"] [data-wl=toggle]'));
    assert.equal((await codes()).length,2);
    await p.click('[data-view-list=archived]');
    assert.deepEqual(await codes(),["000158.SZ"]);
    const restored=await save(()=>p.click('[data-watch-code="000158.SZ"] [data-wl=toggle]'));
    assert.equal(restored.entries.at(-1).thesis,"库存需跟踪");
    assert.equal(restored.entries.at(-1).archived,false);
    await p.click('[data-view-list=active]');
    assert.equal((await codes()).length,3);
    await p.reload();
    await ready();
    assert.equal((await codes()).length,3);
    await p.click("#locateDay");
    await p.fill("#jump","2026-12-04");
    await p.click("#setReplayDay");
    await ready(p,"practice","2026-12-04");
    assert.deepEqual(await codes(),[]);
    await p.click("#locateDay");
    await p.fill("#jump",date);
    await p.click("#setReplayDay");
    await ready();
    await p.selectOption("#book","personal");
    await ready(p,"personal");
    assert.deepEqual(await codes(),[]);
    await p.selectOption("#book","practice");
    await ready();
    assert.equal((await codes()).length,3);
    await p.click('[data-watch-code="000158.SZ"]');
    await $("#watchlist canvas:visible").waitFor();
    for (const width of [1366,1000,390,360]) {
      await p.setViewportSize({width,height:768});
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const dim=await p.evaluate(()=>{
        const table=document.querySelector(".wl-grid"), pane=document.querySelector("#watchlist").getBoundingClientRect();
        const amounts=table.querySelectorAll("td:nth-child(n+3):nth-child(-n+6)");
        return [document.documentElement.scrollWidth-innerWidth,table.scrollWidth-table.clientWidth,
          [...amounts].filter(cell=>cell.scrollWidth>cell.clientWidth).length,pane.height];
      });
      assert.deepEqual(dim.slice(0,3),[0,0,0],"布局宽度 "+width);
      if (width>=1000) assert.equal(dim[3],697);
      if (process.env.WATCHLIST_SHOT) await p.screenshot({path:process.env.WATCHLIST_SHOT+"-"+width+".png"});
    }
    const other=await newPage();
    await other.goto(home+"#watchlist");
    await ready(other);
    assert.equal(await other.locator("#watchlist tr[data-watch-code]").count(),3);
    await other.click('[data-watch-code="600519.SH"] [data-wl=open]');
    await other.locator("#desk:visible").waitFor();
    assert.equal(await other.innerText("#stockCode"),"600519.SH");

    // A stock resolves against today's industry. An industry-only research
    // record keeps its original level even after the terminal changes level.
    await other.goto(home+"&level=L1#watchlist");
    await ready(other);
    assert.match(await other.innerText(".wl-source"),/申万一级/);
    assert.equal(await other.locator("#watchlist tr[data-watch-code]").count(),3);
    await other.click("#research");
    const sectorRow=other.locator('[data-member="'+sector.sectorId+'"]');
    assert.match(await sectorRow.innerText(),/切至申万二级/);
    await sectorRow.locator('[data-rp=chart]').click();
    await other.waitForFunction(id=>{
      const q=new URLSearchParams(location.search);
      return !document.querySelector("#desk").inert && q.get("level")!=="L1" && q.get("sector")===id;
    },sector.sectorId);

    // A historical *ST or ST member stays on file, away from eligible picks.
    await other.evaluate(()=>{
      localStorage.setItem("trading-dashboard.research.v1.practice.demo",JSON.stringify({
        kind:"member",group:"自选",code:"300175.SZ",name:"历史样本",sectorId:"801103.SI",
        saved:123,day:"2025-06-24",id:"test-risk"
      }));
    });
    await other.goto(origin+"/?day=2025-06-24&code=300175.SZ#watchlist");
    await ready(other,"practice","2025-06-24");
    assert.equal(await other.locator("#watchlist tr[data-watch-code]").count(),0);
    await other.fill(".wl-add","300175");
    assert.equal(await other.locator(".wl-options [data-add]").count(),0);
    await other.click("[data-view-list=missing]");
    const old=other.locator('[data-watch-code="300175.SZ"]');
    assert.match(await old.innerText(),/风险警示/);
    assert.ok(await old.locator('[data-wl=open]').isDisabled());
    const removed=other.waitForResponse(r=>r.request().method()==="POST" && r.url().endsWith("/desk/workspace"));
    await old.locator("[data-wl=toggle]").click();
    assert.ok((await removed).ok());
    await other.locator("[data-view-list=archived]").filter({hasText:"已移出 1"}).waitFor();
    await other.click("[data-view-list=archived]");
    assert.ok(await old.locator("[data-wl=toggle]").isDisabled());
    await other.click("[data-wl=back]");
    await other.click("#track");
    await other.selectOption("#researchEditor [name=group]","自选");
    assert.match(await other.innerText("#researchEditor h2"), /恢复观察/);
    await other.click("#researchEditor [type=submit]");
    assert.match(await other.innerText("#researchEditor output"), /风险警示/);
    await other.click("#researchEditor [data-cancel]");
    assert.deepEqual(errors,[]);
    console.log("通过独立自选池、加星与搜索添加、筛选排序与翻股、研究记录保留、恢复和历史隔离。");
  } finally {
    if (browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
