// Run from the generated local file, with HTTP blocked.
const assert = require("node:assert/strict");
const {resolve} = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright");
const sample = resolve(__dirname,"../../../.local/review/2026-12-11-全市场定式试算.html");

(async function verify() {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route(/^https?:/,route=>{errors.push(route.request().url());return route.abort();});
    await page.addInitScript(()=>{
      const proto = CanvasRenderingContext2D.prototype;
      const clear = proto.clearRect, print = proto.fillText;
      proto.clearRect = function(...args) {
        this.canvas.drawn = [];
        return clear.apply(this,args);
      };
      proto.fillText = function(label,...args) {
        this.canvas.drawn.push(label);
        return print.call(this,label,...args);
      };
    });
    await page.goto(pathToFileURL(sample).href);
    const click = q=>page.locator(q).click();
    const text = q=>page.locator(q).textContent();
    const read = (id,s)=>page.waitForFunction(([id,s])=>document.getElementById(id).textContent===s,[id,s]);
    const count = async n=>{
      const codes = await page.locator("[data-code]").evaluateAll(ns=>ns.map(n=>n.dataset.code));
      assert.equal(codes.length,n);
      assert.equal(new Set(codes).size,n);
    };
    assert.equal(await page.locator("canvas").count(),1);
    assert.equal(await page.locator("main > section").count(),2);
    await read("range","100 根");
    const studies = async expected=>{
      await page.waitForFunction(labels=>{
        const text = document.getElementById("stock").drawn;
        const selected = [...document.querySelectorAll('#studies button[aria-pressed=true]')].map(b=>b.textContent);
        return selected.length===labels.length && labels.every(t=>selected.includes(t) && text.includes(t)) &&
          ["成交量","KDJ","MACD","单针","红砖"].every(t=>text.includes(t)===labels.includes(t));
      },expected);
    };
    await studies(["成交量","KDJ","MACD"]);
    await click("[data-study=needle]");await click("[data-study=brick]");
    await studies(["成交量","KDJ","MACD","单针","红砖"]);
    await click("[data-study=volume]");await click("[data-study=kdj]");
    await click("[data-study=needle]");await click("[data-study=brick]");
    await click("[data-study=macd]");
    await studies(["MACD"]);
    await click("[data-study=volume]");await click("[data-study=kdj]");
    await studies(["成交量","KDJ","MACD"]);
    await count(125);
    await click("#cap"); await count(56); await click("#cap");
    await click('[data-group="watch"]'); await count(275);
    for (const [key,n] of [["B1",126],["B2",31],["单针",110],["首砖",28],["",275]]) {
      await page.selectOption("#pattern",key);
      await count(n);
    }
    await click('[data-code="002122.SZ"]');
    await read("name","汇洲智能");
    assert.equal(await page.locator("[data-day]").count(),6);
    for (const [d,pct] of [["04","-3.25%"],["07","+1.02%"],["09","0.00%"],["10","-1.00%"]]) {
      const q = '[data-day="2026-12-'+d+'"]';
      assert.equal(await text(q+" span"),pct);
      await click(q);
      await read("day","2026-12-"+d);
      assert.match(await text("#coverage"),/12-11/);
    }
    await page.fill("#query","美的集团");await count(1);
    assert.match(await text("#signals"),/B2/);
    await page.selectOption("#pattern","B2");await count(0);
    await read("day","");await read("code","");await read("signals","");
    assert.ok(!new URL(await page.getAttribute("#detail","href")).searchParams.has("code"));
    await page.selectOption("#pattern","单针");await count(1);
    assert.match(await text("[data-code]"),/12-09\+0\.77%/);
    await click("#clear");
    await click('[data-group="all"]');await count(349);
    await click('[data-code="688781.SH"]');
    await read("name","视涯科技");
    assert.match(await text("#signals"),/B1 首砖/);
    const url = new URL(await page.getAttribute("#detail","href"));
    assert.equal(url.searchParams.get("code"),"688781.SH");
    assert.equal(url.searchParams.get("sector"),"801080.SI");
    await page.locator("#stock").hover();
    await page.mouse.wheel(0,-120);
    await page.waitForFunction(()=>parseInt(document.getElementById("range").textContent)<100);
    const zoom = await text("#range");
    await page.keyboard.press("ArrowDown");
    assert.equal(await text("#range"),zoom);
    assert.notEqual(await text("#name"),"视涯科技");
    await click("#reset");
    await read("range","100 根");
    await click('[data-code="000026.SZ"]');
    for (let i=0;i<38;i++) {
      await page.keyboard.press("ArrowDown");
      assert.ok(await page.evaluate(()=>{
        const selected = document.querySelector('[aria-selected="true"]');
        const box = selected.getBoundingClientRect();
        return box.top>=document.querySelector(".head").getBoundingClientRect().bottom &&
          box.bottom<=document.querySelector("#stocks").getBoundingClientRect().bottom &&
          selected.dataset.code===document.querySelector("#code").textContent &&
          document.querySelector("#stock").getAttribute("aria-label").startsWith(selected.querySelector("strong").textContent);
      }));
    }
    for (const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,720]]) {
      await page.setViewportSize({width,height});
      const size = await page.evaluate(()=>{
        const grid=document.getElementById("stocks");
        const plot=document.getElementById("stock").getBoundingClientRect();
        return [document.body.scrollWidth,document.body.scrollHeight,Math.floor((grid.clientHeight-25)/23),
          plot.left>=grid.getBoundingClientRect().right,plot.width>innerWidth*.55,plot.height>innerHeight*.68];
      });
      console.log(width,height,size);
      assert.deepEqual(size.slice(0,2),[width,height]);
      assert.ok(size[2]>=24 && size.slice(3).every(Boolean));
    }
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
