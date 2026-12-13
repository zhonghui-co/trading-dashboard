// Replay against the published local archive, using a disposable server and three private databases.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

const temp = mkdtempSync(join(tmpdir(), "history-proof-"));
const server = spawn("python3", ["-Bu", "-c", [
  "from dashboard import Handler, DashboardServer, Path",
  "from sys import argv",
  "Handler.ledger_path=Path(argv[1])/'ledger.db'",
  "Handler.workspace_path=Path(argv[1])/'workspace.db'",
  "Handler.journal_path=Path(argv[1])/'journal.db'",
  "Handler.log_message=lambda *args: None",
  "server=DashboardServer(('127.0.0.1', 0), Handler)",
  "print(server.server_port)",
  "server.serve_forever()",
].join("\n"), temp], { cwd: join(__dirname, ".."), stdio: ["ignore","pipe","inherit"] });

(async () => {
  let browser;
  try {
    const port = Number((await once(server.stdout, "data"))[0]);
    assert.ok(port);
    const origin = "http://127.0.0.1:" + port;
    browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || undefined});
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(35000);
    const $ = s => page.locator(s);
    const click = s => $(s).click();
    const key = k => page.keyboard.press(k);
    const query = () => new URL(page.url()).searchParams;
    const dates = () => $("#start").evaluate(el => [...el.options].map(o => o.value));
    const ready = () => page.waitForFunction(() =>
      document.querySelector("#stockCanvas")?.width > 300 &&
      !document.querySelector("#stockCanvas").hidden && !document.querySelector("#desk").inert);
    const frame = () => page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const context = () => page.evaluate(() =>
      ["day","start","end","stockCode","sectorName","pin","range","marketRead","sectorRead","stockRead"]
        .map(id => document.getElementById(id)).map(node => node.value ?? node.textContent));
    const view = () => $("#range").evaluate(el => el.textContent.match(/\d{4}-\d{2}-\d{2}/g));
    const waitView = (first,last) => page.waitForFunction(([a,b]) => {
      const text = document.querySelector("#range").textContent;
      return text.includes(a + " → " + b);
    }, [first,last]);
    const day = "2026-12-07", code = "000158.SZ";
    await page.goto(origin + "/?feed=native&day=" + day + "&code=" + code);
    await ready();
    assert.equal(await $("#timeline").count(),0);
    assert.equal(await $("#book").inputValue(),"practice");
    const cal = await (await page.request.get(origin + "/terminal/api/calendar?feed=native")).json();
    const all = cal.days.filter(d => d <= day);
    const fromYear = before => all.filter(d =>
      d >= (Number(before.slice(0,4))-1) + before.slice(4) && d <= day);
    let loaded = fromYear(day);
    assert.deepEqual(await dates(),loaded);
    await key("ArrowLeft");
    await key("p");
    await waitView(loaded.at(-101), loaded.at(-2));
    assert.equal(query().get("pin"), loaded.at(-2));
    const original = await context();

    // Failed requests must leave every plot, reference date and statistic untouched.
    await page.route("**/terminal/api/history?*", route =>
      route.fulfill({status:503,json:{error:"年度行情暂不可用"}}), {times:1});
    await click("#loadYear");
    await page.waitForFunction(() => document.querySelector("#loadError").textContent.includes("年度行情暂不可用"));
    assert.deepEqual(await context(), original);
    assert.deepEqual(await dates(), loaded);
    assert.ok(await $("#loadYear").isEnabled());

    for (let pass=0; pass<4; pass++) {
      const before = loaded[0];
      loaded = fromYear(before);
      const request = page.waitForRequest(req => new URL(req.url()).pathname === "/terminal/api/history");
      await click("#loadYear");
      const params = new URL((await request).url()).searchParams;
      assert.equal(params.get("day"),day);
      assert.equal(params.get("before"),before);
      await page.waitForFunction(n => document.querySelector("#start").options.length === n,loaded.length);
      await ready();
      await frame();
      assert.deepEqual(await dates(),loaded);
      assert.deepEqual(await context(),original);
      assert.equal(query().get("pin"),loaded.at(-2));
    }
    assert.ok(loaded.length > 1000);
    console.log("已验证可重试的四次跨年加载，累计",loaded.length,"根。");
    await key("End");
    await waitView(loaded.at(-100),day);
    await key("ArrowLeft");
    await waitView(loaded.at(-101),loaded.at(-2));
    await key("ArrowRight");
    await waitView(loaded.at(-100),day);

    // Verify the browser's real pointer capture and generated post-drag click.
    await page.evaluate(() => {
      window.historyClicks = 0;
      for (const canvas of document.querySelectorAll(".plot canvas")) {
        for (const event of ["click","dblclick"]) canvas.addEventListener(event, () => window.historyClicks++);
      }
    });
    const drag = async (layer, distance) => {
      const r = await $("#"+layer+"Canvas").boundingBox();
      const x = r.x + r.width/2, y = r.y + r.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down({button:"left"});
      await page.mouse.move(x+distance,y,{steps:12});
      await page.mouse.up({button:"left"});
      await frame();
      const [start,end,cursor] = await view();
      assert.equal(loaded.indexOf(end)-loaded.indexOf(start),99);
      for (const id of ["marketRead","sectorRead","stockRead"])
        assert.ok((await $("#"+id).innerText()).startsWith(cursor),id);
      return loaded.indexOf(end);
    };
    const older = await drag("stock",110);
    assert.ok(older < loaded.length-10);
    assert.ok(await drag("market",-75) > older);
    assert.ok(await drag("sector",150) < older);
    assert.equal(await page.evaluate(() => window.historyClicks),0);
    assert.equal(await $(".chartunit:visible").count(),3);
    assert.deepEqual((await context()).slice(0,6),original.slice(0,6));

    await key("Home");
    await waitView(loaded[0],loaded[99]);
    await key("ArrowLeft");
    await frame();
    assert.deepEqual((await view()).slice(0,2),[loaded[0],loaded[99]]);
    await key("ArrowRight");
    await waitView(loaded[1],loaded[100]);
    await key("p");
    const pin = loaded[1];
    assert.equal(query().get("pin"),pin);
    const storedEnd = loaded[100];
    await page.waitForFunction(d => new URL(location.href).searchParams.get("viewEnd") === d,storedEnd);
    await page.reload();
    await ready();
    await waitView(loaded[1],storedEnd);
    assert.equal(query().get("pin"),pin);
    assert.equal(await $("#stockCode").innerText(),code);
    assert.deepEqual(await dates(),loaded);

    await click("#sectorFlows");
    await page.waitForFunction(() => document.querySelector("#sectorRead").textContent.includes("净 "));
    assert.ok((await $("#sectorRead").textContent()).startsWith(storedEnd));
    const start = loaded[10], end = loaded[70];
    for (const [id,value] of [["start",start],["end",end]]) {
      await $("#"+id).selectOption(value);
      await page.waitForFunction(([k,d])=>new URL(location.href).searchParams.get(k)===d,[id,value]);
    }
    await waitView(loaded[1],storedEnd);
    await click("#makeCase");
    await $("#thesis").fill("核对历史图窗、统计日期和钉点回放");
    const saved = page.waitForResponse(r=>new URL(r.url()).pathname==="/trade/cases" && r.request().method()==="POST");
    await click("#caseForm .primary");
    const response = await saved;
    assert.equal(response.status(),201);
    await page.waitForURL("**/desk?*#cases");
    const link = $("#replay-terminal");
    await link.waitFor();
    const evidence = new URL(await link.getAttribute("href"),origin).searchParams;
    for (const [name,value] of Object.entries({day,code,start,end,pin,viewEnd:storedEnd}))
      assert.equal(evidence.get(name),value,name);
    await link.click();
    await ready();
    await waitView(loaded[1],storedEnd);
    assert.deepEqual((await context()).slice(0,4),[day,start,end,code]);
    assert.equal(query().get("pin"),pin);
    assert.equal((await view())[2],evidence.get("cursor"));

    console.log("已回放",start,"至",end,"的卡片和原图窗。");

    // Resolve a pending interval *between* request and response of a year load.
    // The "领先" filter drops the selected name, so the freshly preloaded stock
    // must follow the new selection, not the one sent with the original request.
    await page.goto(origin + "/?feed=native&day=" + day + "&code=" + code);
    await ready();
    await click('[data-filter="领先"]');
    const leaders = () => page.locator("#members [data-stock]").evaluateAll(rows => rows.map(r => r.dataset.stock));
    const five = await leaders();
    await click('[data-period="20"]');
    await page.waitForURL(/period=20/);
    const twenty = await leaders();
    const oldCode = five.find(c => !twenty.includes(c));
    assert.ok(oldCode);
    await click('[data-period="5"]');
    await page.waitForURL(/period=5/);
    await click('#members [data-stock="'+oldCode+'"]');
    assert.equal(query().get("code"),oldCode);
    // The initial year contains fewer than the nominal 250-bar zoom cap.
    const year = fromYear(day);
    const plot = await $("#marketCanvas").boundingBox();
    await page.mouse.move(plot.x+100,plot.y+50);
    await page.mouse.wheel(0,600);
    await page.mouse.wheel(0,600);
    await waitView(year[0],day);
    await page.evaluate(() => {
      const fetch = window.fetch.bind(window);
      const interval = new Promise(resolve => { window.releaseInterval = resolve; });
      const history = new Promise(resolve => { window.releaseHistory = resolve; });
      window.fetch = async (...args) => {
        const path = new URL(args[0], location.href).pathname;
        if (path === "/terminal/api/interval") await interval;
        if (path === "/terminal/api/history") await history;
        return fetch(...args);
      };
    });
    await click('[data-period="20"]');
    await click("#loadYear");
    await page.waitForFunction(()=>document.querySelector("#desk").inert);
    await page.evaluate(()=>window.releaseInterval());
    await page.waitForURL(/period=20/);
    assert.ok(twenty.includes(query().get("code")));
    await page.evaluate(()=>window.releaseHistory());
    await ready();
    await frame();
    assert.deepEqual(await dates(),fromYear(fromYear(day)[0]));
    assert.match(await $("#stockRead").innerText(), /开 /);
    await key("ArrowLeft");
    await waitView(all[all.indexOf(year[0])-1],all.at(-2));
    console.log("已验证统计区间和年度加载同时进行时，图表跟随最新入选个股。");

    // A partial final year must stop at the archive boundary without any duplicate bars.
    const early = all.find(d=>d.slice(0,4)===String(Number(all[0].slice(0,4))+2));
    await page.goto(origin + "/?feed=native&day=" + early);
    await page.waitForFunction(d=>!document.querySelector("#desk").inert &&
      document.querySelector("#day").value===d,early);
    await click("#loadYear");
    await page.waitForFunction(()=>!document.querySelector("#desk").inert);
    if (await $("#loadYear").isEnabled()) await click("#loadYear");
    await page.waitForFunction(()=>!document.querySelector("#desk").inert);
    assert.ok(await $("#loadYear").isDisabled());
    assert.deepEqual(await dates(),all.filter(d=>d<=early));
    assert.deepEqual(errors,[]);
    console.log("通过年度加载重试、"+loaded.length+" 根图窗拖动与键盘平移、旧区间建卡回放和归档起点。");
  } finally {
    if (browser) await browser.close();
    server.kill();
    rmSync(temp,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
