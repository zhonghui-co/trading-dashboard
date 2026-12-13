(() => {
  "use strict";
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
    <header><strong id="locatorTitle">代码定位</strong><time></time><button type="button" aria-label="关闭代码定位">Esc</button></header>
    <input type="search" aria-label="输入代码、行业或证券简称" role="combobox" aria-controls="locatorResults" aria-autocomplete="list" aria-expanded="true" placeholder="输入代码、行业或证券简称" autocomplete="off" spellcheck="false">
    <div class="locatorColumns" aria-hidden="true"><span>代码</span><span>名称</span><span>行业</span></div>
    <div id="locatorResults" role="listbox" aria-label="定位结果"></div>
    <footer><span role="status"></span><span>↑ ↓ 选择　↵ 定位</span></footer>`;
  document.body.append(dialog);
  const input = dialog.querySelector("input");
  const results = dialog.querySelector("#locatorResults");
  const status = dialog.querySelector('[role="status"]');
  const limit = 40;
  let entries = [],
    matches = [],
    selected = 0,
    day = "";

  function key(text) {
    return text.normalize("NFKC").toUpperCase().replace(/[\s.]/g, "");
  }
  function makeEntry(sector, stock) {
    const name = stock ? stock.name : sector.name;
    const code = stock ? stock.code : sector.id;
    const fullCode = key(code);
    const marketCode = code.includes(".") ? key(code.split(".").reverse().join("")) : fullCode;
    return { name, code, sector, stock, keys: [fullCode, marketCode, key(name)] };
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
    if (item.keys.some((value) => value.startsWith(query))) return 1;
    return item.keys.some((value) => value.includes(query)) ? 2 : 3;
  }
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
    const query = key(input.value.trim());
    const current = document.querySelector('[data-sector][aria-selected="true"]')?.dataset.sector;
    let ranked;
    if (query) {
      ranked = entries
        .map((item) => ({ item, rank: matchRank(item, query) }))
        .filter((x) => x.rank < 3)
        .sort((a, b) => a.rank - b.rank || a.item.code.localeCompare(b.item.code))
        .map((x) => x.item);
    } else {
      ranked = current ? entries.filter((item) => item.sector.id === current) : entries;
    }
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
      for (const value of [item.code, item.name, item.stock ? item.sector.name : item.code === "UNCLASSIFIED" ? "缺行业归属" : "申万二级"]) {
        const cell = document.createElement("span");
        cell.textContent = value;
        row.append(cell);
      }
      fragment.append(row);
    }
    results.replaceChildren(fragment);
    if (!matches.length) {
      const empty = document.createElement("p");
      empty.textContent = data.current(day).sectors.some((s) => s.stocks.length)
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
    if (!data.current(day)) return;
    entries = indexDay(data.current(day));
    dialog.querySelector("time").textContent = day;
    input.value = query;
    dialog.showModal();
    refresh();
    input.focus();
  }
  function choose(index) {
    const item = matches[index];
    if (!item) return;
    dialog.close();
    document.dispatchEvent(
      new CustomEvent("terminal:locate", {
        detail: { day, sectorId: item.sector.id, code: item.stock?.code },
      }),
    );
  }
  opener.addEventListener("click", () => open());
  dialog.querySelector("header button").addEventListener("click", () => dialog.close());
  input.addEventListener("input", refresh);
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
      event.altKey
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
