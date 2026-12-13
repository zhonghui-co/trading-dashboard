// One copy of the real quote matrix. Only this prototype rearranges its navigation.
(() => {
  const $ = id => document.getElementById(id);
  document.title = "知行 · 导航样稿（模拟更新）";
  const top = document.querySelector(".top"), routes = top.querySelector(".routes");
  const footer = document.querySelector(".footer-tools");
  document.querySelector(".brand h1").innerHTML = '知行 <small>演示</small>';
  $("feed").disabled = $("book").disabled = true;
  footer.prepend($("feed"), $("book"), $("quality"));
  const heading = document.querySelector(".market-chart .chart-title");
  heading.querySelector("h3").after($("marketTape"));
  routes.prepend(footer.querySelector('[data-view="research"]'));
  routes.prepend($("research"));
  routes.insertAdjacentHTML("afterbegin", '<button id="home" aria-current="page">行情</button>');
  $("openLocator").innerHTML = '<span class="search-icon"></span><span>代码 / 拼音首字母 / 名称</span><kbd>⌘K</kbd>';
  $("openLocator").title = "全市场定位 · 代码、中文名、拼音首字母 · ⌘K / Ctrl K";
  $("dateJump").textContent = "当前显示";
  $("dateJump").title = "选择历史日期";
  $("openLocator").insertAdjacentHTML("afterend", '<button id="stage" aria-live="polite" aria-haspopup="dialog">读取演示状态…</button>');
  top.insertAdjacentHTML("beforeend", '<button id="tools">工具 ▾</button><button id="help">帮助 <kbd>?</kbd></button>');
  footer.insertAdjacentHTML("afterbegin",'<button id="backList" hidden>返回原列表</button><button id="reset">重置演示</button>');
  document.body.insertAdjacentHTML("beforeend", '<dialog id="peek"><header><strong></strong><button id="closePeek" aria-label="收起">关闭 Esc</button></header><section id="bodyPeek"></section></dialog>');
  // Offline approximation for the prototype. Preserve both the usual sound and common company readings.
  const collate = new Intl.Collator("zh-Hans-u-co-pinyin").compare;
  const map = new Map();
  const starts = [..."阿八嚓搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝"];
  const initials = "ABCDEFGHJKLMNOPQRSTWXYZ";
  function letter(c) {
    if (!/\p{Script=Han}/u.test(c)) return c;
    if (!map.has(c)) {
      let k = starts.length - 1;
      while (k > 0 && collate(c,starts[k]) < 0) k--;
      map.set(c,initials[k]);
    }
    return map.get(c);
  }
  window.demoInitials = name => {
    const clean = name.normalize("NFKC").toUpperCase().replace(/[\s.*]/g,"");
    const spell = s => [...s].map(letter).join("");
    const known = clean.replace(/银行/g,"YH").replace(/重庆/g,"CQ")
                       .replace(/长(?=江|安|城|电|春|虹|飞|盈|信|沙|盛|华|园|光|远|高|白|青|联)/g,"C")
                       .replace(/乐普/g,"LP").replace(/厦门/g,"XM").replace(/中科/g,"ZK");
    return [spell(clean),spell(known),spell(known.replace(/^(?:ST|XD|DR|XR)/,""))];
  };
})();
