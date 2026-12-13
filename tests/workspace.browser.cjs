// A local server, private browser contexts and temporary SQLite only.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const temp = mkdtempSync(join(tmpdir(),"workspace-"));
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
      p.setDefaultTimeout(15000);
      return p;
    }
    const ready=(p,book="practice",day=date)=>p.waitForFunction(({book,day})=>{
      const ws=window.TradingWorkspace?.status();
      return ws?.book===book && ws.day===day && ws.state==="ready" &&
        !document.querySelector("#desk").inert && document.querySelector("#stockCanvas").width>300;
    },{book,day});
    const snapshot=(p,day=date,book="practice")=>p.evaluate(async params=>{
      const response=await fetch("/desk/workspace?"+new URLSearchParams(params));
      return response.json();
    },{book,day});
    const p=await newPage();
    await p.goto(origin+"/ui/theme.css");
    await p.evaluate(day=>{
      localStorage.setItem("trading-dashboard.research.v1.practice.old",JSON.stringify({
        day,group:"留档组合",kind:"group",id:"old",saved:1,
      }));
      localStorage.setItem("zhixing.terminal.practice.filters",JSON.stringify([
        {name:"旧筛选",order:"gain",asc:false,filters:["白>黄"]},
      ]));
      localStorage.setItem("zhixing.terminal.practice.notes",JSON.stringify([
        {day,code:"000158.SZ",name:"常山北明",reason:"旧观察",start:day,end:day},
        {day,code:"",sectorId:"801016.SI",name:"行业",reason:"行业观察",start:day,end:day},
        {day,code:"",sectorId:"missing",name:"已失效",reason:"缺少行业",start:day,end:day},
      ]));
    },date);
    await p.goto(home);
    await ready(p);
    assert.ok(existsSync(join(temp,"research.sqlite3")));
    const imported=await snapshot(p);
    assert.equal(imported.entries[0].group,"留档组合");
    assert.equal(imported.filters[0].name,"旧筛选");
    assert.equal(imported.notes[0].reason,"旧观察");
    assert.equal((await snapshot(p,"2026-12-04")).notes.length,0);
    // v6's earliest notes lacked mode, span, cursor, sector and chart window.
    await p.goto(home.replace("feed=native","feed=v6"));
    await ready(p);
    await p.click("#openNotes");
    await p.click('[data-note="history"]');
    await p.click('#history [data-restore="0"]');
    await p.waitForFunction(()=>document.querySelector("#loadError").textContent.includes("旧观察"));
    assert.equal(await p.innerText("#stockCode"),"000158.SZ");
    assert.equal(await p.inputValue("#start"),date);
    assert.equal(new URL(p.url()).searchParams.get("mode"),"volume");
    assert.ok(Number(new URL(p.url()).searchParams.get("span"))>=10);
    await p.click('[data-mode="chips"]');
    assert.equal(new URL(p.url()).searchParams.get("mode"),"chips");
    await p.click("#presets");
    await p.click("#savedFilters [data-apply]");
    assert.equal(await p.inputValue("#stockSort"),"ret");
    for (const [index, message] of [[1,"行业观察"],[2,"该行业在观察日没有"]]) {
      await p.click("#openNotes");
      await p.click('[data-note="history"]');
      await p.click('#history [data-restore="'+index+'"]');
      await p.waitForFunction(t=>document.querySelector("#loadError").textContent.includes(t),message);
      const query=new URL(p.url()).searchParams;
      assert.equal(query.get("sector"),"801016.SI");
      assert.equal(query.has("code"),false);
    }
    await p.goto(home);
    await ready(p);
    await p.click("#star");
    await ready(p);
    assert.match(await p.innerText("#star"), /已自选/);
    await p.click("#research");
    await p.click('#researchPool [data-rp="event"]');
    await p.fill('#researchEditor [name="note"]',"跟踪事件");
    await p.fill('#researchEditor [name="source"]',"测试原文");
    let release;
    const delayed=new Promise(resolve=>{release=resolve});
    await p.route("**/desk/workspace",async route=>{await delayed;await route.continue()},{times:1});
    await p.click('#researchEditor [type="submit"]');
    assert.equal(await p.evaluate(()=>TradingWorkspace.status().state),"saving");
    assert.ok(await p.evaluate(()=>document.querySelector("#researchEditor form").inert));
    assert.equal((await snapshot(p)).entries.filter(e=>e.kind==="event").length,0);
    release();
    await ready(p);
    await p.click('#researchPool [data-rp="close"]');
    await p.selectOption("#book","personal");
    await ready(p,"personal");
    assert.doesNotMatch(await p.innerText("#star"), /已自选/);
    await p.selectOption("#book","practice");
    await ready(p);
    await p.click("#presets");
    await p.click("#savedFilters [data-remove]");
    await ready(p);await p.keyboard.press("Escape");
    await p.reload();
    await ready(p);
    assert.equal((await snapshot(p)).filters.length,0);
    assert.equal((await snapshot(p)).notes.length,3);
    await p.click("#tools");
    await p.click("#backupRecords");
    await p.waitForFunction(()=>document.querySelector("#backupResult").textContent.includes("已备份"));
    const backupId=(await p.innerText("#backupResult")).split("/").pop();
    assert.ok(existsSync(join(temp,"backups",backupId,"workspace.sqlite3")));
    assert.ok(existsSync(join(temp,"backups",backupId,"manifest.json")));
    await p.keyboard.press("Escape");
    const second=await newPage();
    await second.goto(home);
    await ready(second);
    assert.match(await second.innerText("#star"), /已自选/);
    assert.equal(await second.evaluate(()=>localStorage.getItem("zhixing.terminal.practice.notes")),null);
    assert.ok(await second.evaluate(()=>ResearchPool.events().some(event=>event.text.includes("跟踪事件"))));
    assert.equal((await snapshot(second,"2026-12-04")).entries.length,0);
    for(const tab of [p,second]) await tab.click("#openNotes");
    await p.fill("#reason","新观察");
    await p.click("#noteForm .primary");
    await ready(p);
    await second.fill("#reason","另一个窗口");
    await second.click("#noteForm .primary");
    await second.waitForFunction(()=>TradingWorkspace.status().state==="conflict");
    assert.match(await second.innerText("#message"),/另一窗口/);
    assert.equal(await second.inputValue("#reason"),"另一个窗口");
    const latest=await snapshot(second);
    assert.deepEqual(latest.notes.map(x=>x.reason),["新观察","旧观察","行业观察","缺少行业"]);
    await second.reload();
    await ready(second);
    await second.route("**/desk/workspace",route=>route.fulfill({status:503,json:{error:"本机暂不可写"}}));
    await second.click("#openNotes");
    await second.fill("#reason","保留这笔");
    await second.click("#noteForm .primary");
    await second.waitForFunction(()=>TradingWorkspace.status().state==="error");
    assert.match(await second.innerText("#message"),/未保存/);
    assert.equal(await second.inputValue("#reason"),"保留这笔");
    assert.deepEqual(errors,[]);
    console.log("通过浏览器旧记录迁移、跨会话重开、切账本、移除预设、冲突提示与草稿保留。");
  } finally {
    if(browser)await browser.close();
    server.kill();
    rmSync(temp,{force:true,recursive:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
