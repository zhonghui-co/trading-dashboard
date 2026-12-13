// Run against the offline sample after build_preview.py. No account services required.
const assert = require("node:assert/strict");
const {resolve} = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium} = require("playwright");
const sample = resolve(__dirname,"../../../.local/review/archive/2026-12-11-第二稿.html");

(async function verify() {
  const browser = await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH || undefined});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:768}});
    page.setDefaultTimeout(4000);
    const errors = [];
    page.on("pageerror", e=>errors.push(e.message));
    await page.route(/^https?:/, async route=>{
      errors.push("Unexpected request "+route.request().url());
      await route.abort();
    });
    await page.goto(pathToFileURL(sample).href);
    const click = q=>page.locator(q).click();
    const query = value=>page.fill("#stockQuery",value);
    const text = q=>page.locator(q).textContent();
    const count = async n=>{
      const codes = await page.locator("[data-code]").evaluateAll(ns=>ns.map(n=>n.dataset.code));
      assert.equal(codes.length,n);
      assert.equal(new Set(codes).size,n);
    };
    const checkChart = async (s,name)=>{
      await page.waitForFunction(([kind,v])=>document.querySelector("[data-plot="+kind+"] strong").textContent===v,[s,name]);
    };
    await count(125);
    await page.locator("#stockTable").focus();
    for (let i=0;i<24;i++) {
      await page.keyboard.press("ArrowDown");
      assert.ok(await page.evaluate(()=>{
        const table = document.getElementById("stockTable");
        const row = table.querySelector('[aria-selected="true"]').getBoundingClientRect();
        return row.top>=table.querySelector(".heading").getBoundingClientRect().bottom &&
          row.bottom<=table.getBoundingClientRect().bottom;
      }),"selected stock should remain visible as evidence height changes at row "+(i+2));
    }
    await click("#cap"); await count(56); await click("#cap");
    await click('[data-group="watch"]'); await count(275);
    for (const [pattern,n] of [["B1",126],["B2",31],["单针",110],["首砖",28],["",275]]) {
      await click('[data-pattern="'+pattern+'"]'); await count(n);
    }
    await query("汇洲智能"); await count(1);
    await checkChart("stock","汇洲智能");
    assert.equal(await page.locator("button.evidence").count(),6);
    for (const [day,rise] of [["04","-3.25%"],["07","+1.02%"],["09","0.00%"],["10","-1.00%"]]) {
      const row = '[data-day="2026-12-'+day+'"]';
      assert.equal(await text(row+" span:last-child"),rise);
      assert.equal((await text(row)).includes("✓"),day==="07");
    }
    await click('[data-day="2026-12-07"]');
    await page.waitForFunction(()=>document.querySelector("#linked time").textContent==="2026-12-07");
    assert.equal(await text("#stamp"),"2026-12-11");
    await query("000333"); await count(1);
    assert.match(await text("#reasons"),/B2/);
    await click('[data-pattern="B2"]'); await count(0);
    await checkChart("stock","个股");
    assert.doesNotMatch(await text("#reasons"),/美的/);
    assert.ok(!new URL(await page.getAttribute("#openQuote","href")).searchParams.has("code"));
    await click('[data-pattern="单针"]'); await count(1);
    assert.match(await text("[data-code]"),/12-09\+0\.77%/);
    await click("#reset");
    await click('[data-group="all"]'); await count(349);
    await click('[data-sector="801080.SI"]'); await count(32);
    await click('[data-group="today"]'); await count(10);
    await click('[data-group="watch"]'); await count(23);
    await query("688781"); await count(1);
    await click('[data-level="L2"]');
    await checkChart("sector","光学光电子"); await checkChart("stock","视涯科技");
    await click('[data-mode="chips"]');
    const url = new URL(await page.getAttribute("#openQuote","href"));
    for (const [k,v] of Object.entries({day:"2026-12-11",sector:"801084.SI",level:"L2",code:"688781.SH",mode:"chips"})) {
      assert.equal(url.searchParams.get(k),v);
    }
    await click("#reset");
    await click('[data-code="000026.SZ"]');
    await page.keyboard.press("ArrowDown");
    await checkChart("stock","中国长城");
    await page.locator('[data-plot="stock"] canvas').dblclick();
    assert.equal(await page.locator(".lc-plot:visible").count(),1);
    await click("[data-layout]");
    await click("#expand");
    assert.equal(await page.locator(".lc-plot:visible").count(),0);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".lc-plot:visible").count(),3);
    await click('[data-level="L1"]');
    for (const [width,height] of [[1440,900],[1366,768],[1280,720],[1024,720]]) {
      await page.setViewportSize({width,height});
      const sizes = await page.evaluate(()=>{
        const rows = ["industryTable","stockTable"].map(id=>{
          const t=document.getElementById(id);
          return Math.floor((t.clientHeight-t.querySelector(".heading").offsetHeight)/22);
        });
        return [document.body.scrollWidth,document.body.scrollHeight,...rows];
      });
      console.log(width,height,"page and complete rows",sizes);
      assert.deepEqual(sizes.slice(0,2),[width,height]);
      assert.ok(sizes[2]>=22 && sizes[3]>=13);
    }
    assert.deepEqual(errors,[]);
  } finally {
    await browser.close();
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
