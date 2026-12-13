(() => {
  "use strict";
  // Match only the selected day's names. ICU index labels are the same
  // boundaries used by workbench/assets/data.js, with company readings as aliases.
  const alphabet = "ABCDEFGHJKLMNOPQRSTWXYZ";
  const compare = new Intl.Collator("zh-CN-u-co-pinyin").compare;
  const letters = new Map();
  const key = value => String(value ?? "").normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]/gu, "");
  function letter(c) {
    if (!/\p{Script=Han}/u.test(c)) return c;
    if (letters.has(c)) return letters.get(c);
    let lo = 0, hi = alphabet.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (compare("\uFDD0" + alphabet[mid], c) <= 0) lo = mid + 1;
      else hi = mid;
    }
    const initial = alphabet[lo - 1] || c;
    letters.set(c, initial);
    return initial;
  }
  const spell = word => Array.from(word, letter).join("");
  function makeEntry(sector, stock) {
    const name = stock ? stock.name : sector.name;
    const code = stock ? stock.historicalCode || stock.code : sector.id;
    const base = key(name);
    const words = base.replace(/银行/g, "YH").replace(/重庆/g, "CQ").replace(/厦门/g, "XM")
      .replace(/长(?=江|城|安|春|虹|沙|电|航|汽|盛|盈|信|远|白|高|联|青|园|飞|光|华|源|久|川|荣)/g, "C")
      .replace(/重(?=工|机|汽|装|科|型|卡)/g, "Z").replace(/会稽/g, "KJ")
      .replace(/东阿/g, "DE").replace(/柏楚/g, "BC").replace(/乐山/g, "LS");
    const aliases = [key(code), key(code.split(".").reverse().join("")), base, spell(base), spell(words)];
    if (stock) {
      const stripped = words.replace(/^(?:XD|XR|DR)?ST|^(?:XD|XR|DR)/, "");
      aliases.push(key(code.split(".")[0]), spell(stripped));
    }
    return { name, code, sector, stock, keys: [...new Set(aliases)] };
  }
  function indexDay(snapshot) {
    const items = [];
    for (const sector of snapshot.sectors) {
      items.push(makeEntry(sector));
      for (const stock of sector.stocks) items.push(makeEntry(sector, stock));
    }
    return items;
  }
  function matchRank(item, query) {
    if (item.keys.includes(query)) return 0;
    if (item.keys.some(value => value.startsWith(query))) return 1;
    return item.keys.some(value => value.includes(query)) ? 2 : 3;
  }
  function search(entries, query, current) {
    const q = key(query);
    // Exact codes remain available for checking old positions and cards.
    const visible = entries.filter(item => !item.stock?.riskName ||
      q === key(item.code.split(".")[0]) || q === key(item.code) || q === key(item.code.split(".").reverse().join("")));
    if (!q) return current ? visible.filter(item => item.sector.id === current) : visible;
    return visible.map(item => ({ item, rank: matchRank(item, q) }))
      .filter(x => x.rank < 3)
      .sort((a, b) => a.rank - b.rank || a.item.code.localeCompare(b.item.code))
      .map(x => x.item);
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { indexDay, search };
    return;
  }
  window.TerminalSearchIndex = { indexDay, search };
  const data = window.terminalSearch;
  const opener = document.getElementById("openLocator");
  if (!data || !opener) return;

  const styles = document.createElement("link");
  styles.rel = "stylesheet";
  styles.href = "/ui/terminal-search.css";
  document.head.append(styles);

  const dialog = document.createElement("dialog");
  dialog.id = "locatorDialog";
  dialog.setAttribute("aria-labelledby", "locatorTitle");
  dialog.innerHTML = `
    <header><strong id="locatorTitle">全市场定位</strong><time></time><button type="button" aria-label="关闭全市场定位">Esc</button></header>
    <input type="search" aria-label="输入代码、拼音首字母或名称" role="combobox" aria-controls="locatorResults" aria-autocomplete="list" aria-expanded="true" placeholder="输入代码、拼音首字母或名称" autocomplete="off" spellcheck="false">
    <div class="locatorColumns" aria-hidden="true"><span>代码</span><span>名称</span><span>行业</span></div>
    <div id="locatorResults" role="listbox" aria-label="定位结果"></div>
    <footer><span role="status"></span><span>↑ ↓ 选择　↵ 定位</span></footer>`;
  document.body.append(dialog);
  const input = dialog.querySelector("input");
  const results = dialog.querySelector("#locatorResults");
  const status = dialog.querySelector('[role="status"]');
  const limit = 40;
  const indices = new WeakMap();
  let entries = [],
    matches = [],
    selected = 0,
    day = "",
    indexedSnapshot;

  function highlight(index) {
    if (!matches.length) {
      input.removeAttribute("aria-activedescendant");
      return;
    }
    results.children[selected]?.setAttribute("aria-selected", "false");
    selected = Math.max(0, Math.min(matches.length - 1, index));
    const row = results.children[selected];
    row.setAttribute("aria-selected", "true");
    input.setAttribute("aria-activedescendant", row.id);
    row.scrollIntoView({ block: "nearest" });
  }
  function refresh() {
    const query = input.value.trim();
    const current = document.querySelector('[data-sector][aria-selected="true"]')?.dataset.sector;
    const ranked = search(entries, query, current);
    matches = ranked.slice(0, limit);
    const fragment = document.createDocumentFragment();
    for (const [index, item] of matches.entries()) {
      const row = document.createElement("button");
      row.type = "button";
      row.tabIndex = -1;
      row.id = "locator-option-" + index;
      row.dataset.index = index;
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", "false");
      for (const value of [item.code, item.name, item.stock?.riskName ? "仅查历史" : item.stock ? item.sector.name : item.code === "UNCLASSIFIED" ? "缺行业归属" : indexedSnapshot.level === "L1" ? "申万一级" : "申万二级"]) {
        const cell = document.createElement("span");
        cell.textContent = value;
        row.append(cell);
      }
      fragment.append(row);
    }
    results.replaceChildren(fragment);
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.textContent = indexedSnapshot.sectors.some((s) => s.stocks.length)
        ? "当日收录的股票及行业中没有匹配项"
        : "当天仅有行业数据，可输入行业名称或代码";
      results.append(empty);
    }
    status.textContent =
      ranked.length > limit
        ? "匹配 " + ranked.length + " 项，显示前 " + limit + " 项"
        : (query ? "匹配 " : "当前范围 ") + ranked.length + " 项";
    selected = 0;
    highlight(0);
  }
  function open(query = "") {
    day = document.getElementById("day").value;
    const snapshot = data.current(day);
    if (!snapshot) return;
    indexedSnapshot = snapshot;
    if (!indices.has(snapshot)) indices.set(snapshot, indexDay(snapshot));
    entries = indices.get(snapshot);
    dialog.querySelector("time").textContent = day;
    input.value = query;
    dialog.showModal();
    refresh();
    input.focus();
  }
  function choose(index) {
    const item = matches[index];
    if (!item || data.current(day) !== indexedSnapshot) return;
    dialog.close();
    document.dispatchEvent(
      new CustomEvent("terminal:locate", {
        detail: { day, sectorId: item.sector.id, code: item.stock?.code },
      }),
    );
  }
  opener.addEventListener("click", () => open());
  dialog.querySelector("header button").addEventListener("click", () => dialog.close());
  input.addEventListener("input", event => { if (!event.isComposing) refresh(); });
  input.addEventListener("compositionend", refresh);
  dialog.addEventListener("close", () => {
    // Do not hold a prior day's entire quote matrix in memory.
    if (!dialog.open) {
      indexedSnapshot = null;
      entries = matches = [];
    }
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(selected);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      highlight(selected + (event.key === "ArrowDown" ? 1 : -1));
    }
  });
  results.addEventListener("click", (event) => {
    const row = event.target.closest("[data-index]");
    if (row) choose(Number(row.dataset.index));
  });
  document.addEventListener("keydown", (event) => {
    if (
      window.TradeCharts.gridActive() ||
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      document.querySelector("dialog[open]") ||
      event.altKey ||
      event.target.closest("textarea,[contenteditable=true]")
    )
      return;
    const shortcut = (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "k";
    const typedCode =
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      /^\d$/.test(event.key) &&
      !event.target.closest("input,textarea,select,[contenteditable=true]");
    if (!shortcut && !typedCode) return;
    event.preventDefault();
    open(typedCode ? event.key : "");
  });
})();
