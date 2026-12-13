# 第 03 批 · 板块行情与自选池

2026-12-13　对照[设计](design.md)记录四项实现，用户尚未验收。试用入口与原批语集中在[第 03 批](../../../docs/product/02-首版后改进/03-定式分布与页面分工.md)。

- [x] 1. `app/terminal_api.py`、`app/terminal_data.py`、`app/terminal_history.py`、`app/terminal_distributions.py` 和 `app/strength.py` 读取同层级行情、历史成分、资金和分段。四种定式分别检查数据是否齐备。`app/opportunity.py` 和 `app/trade_api.py` 冻结层级和原始证据。旧卡默认二级。见 `tests/test_terminal_data.py`、`tests/test_trade_api.py`、`tests/test_strength.py` 和 `tests/test_opportunity.py`。
- [x] 2. `ui/terminal.js`、`ui/terminal.html`、`ui/terminal.css` 将板块榜、行业 K 线、成分股和定式名单联动。`ui/terminal-history.js`、`ui/strength.js`、`ui/desk.js` 保留回放层级。`dashboard.py`、`ui/navigation.js`、`ui/navigation.css`、`ui/terminal-search.js` 注册新页、导航与搜索。更新[使用手册](../../../docs/product/第一版使用手册.md)。
- [x] 3. `ui/watchlist.js`、`ui/watchlist.css`、`ui/research-pool.js` 复用「自选」成员记录，支持独立页、预览、移出与恢复。历史风险警示和无报价股票单列待核。见 `tests/watchlist.browser.cjs` 与[自选池截图](自选池.png)。
- [x] 4. `tests/industry-levels.browser.cjs`、`tests/terminal.browser.cjs`、`tests/terminal-history.test.cjs` 等验证逐年补图、切换级别、资金、四列筛选、旧卡和一级图证。联测修复了长同步进度下顶栏溢出、历史风险警示股仍可点击收藏的问题。[一级定式截图](一级定式.png)来自 1366 × 768 隔离服务。

截图使用本机行情版本 20261211-3edaf725，练习样本仅写入临时交易、研究、决策三库。独立「机会研究」联合筛选与 v6 旧档仍采用二级。

## 独立复查后的修正

- [x] `ui/terminal.js` 共用定式排序和行号的取值逻辑。点数字后上下键翻股，点行业名后上下键翻行业。新建和关联卡片的普通返回链接也保留层级。见 `tests/industry-levels.browser.cjs`。
- [x] `ui/research-pool.js` 的研究表单与收藏按钮对新增和恢复自选共用风险警示检查。已有观察仍可保留。见 `tests/terminal.browser.cjs`、`tests/watchlist.browser.cjs` 和[审查报告](review-report.md)。

已在本机工作台核对前端静态资源、行情核验状态与两个层级的 12 月 7 日快照。测试结论与用户试用确认分开，见[测试报告](test-report.md)。
