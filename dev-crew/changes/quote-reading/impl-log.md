# 第 04 批实施记录

2026-12-13　[设计与分工](design.md) · [第 04 批原批语](../../../docs/product/02-首版后改进/04-行情读数与个股图表.md)

- [x] 1. `app/terminal_data.py`、`app/terminal_distributions.py`、`app/terminal_api.py` 提供 21 个交易日的逐日双线分布、总市值和各定式的可判家数。无需重算日线。核对 `tests/test_terminal_data.py`。
- [x] 2. `ui/quote-board.js`、`ui/terminal.js`、`ui/terminal.html`、`ui/terminal.css`、`ui/strength.js`、`dashboard.py` 更新读数、日期与分母说明、五日柱、按需加载的上升分布、定式命中率、个股标签和总市值条件。见 `tests/quote-board.browser.cjs`、`tests/quote-board.test.cjs`、[上升分布](上升分布.png)、[电子定式与市值](电子定式与市值.png)。先涨后跌的交叉核对暂缓。首页总览另写[第 05 批讨论稿](../../../docs/product/02-首版后改进/05-盘面总览.md)。
- [x] 3. `ui/charts.js`、`ui/chart-tools.css`、`ui/terminal.js`、`ui/terminal.html`、`ui/desk.js`、`app/terminal_api.py` 实现黄白线叠加 BBI 和 MA 切换。四种定式、B3 候选和风险提示分开。旧 BBI 链接回到主图，原证据保留。核对 `tests/chart-views.test.cjs` 和 `tests/terminal.browser.cjs`，见 [B3 候选](B3候选.png)。
- [x] 4. `ui/charts.js`、`ui/terminal.js`、`ui/watchlist.js` 保留真实日索引。对比图仅在个股的中间缺口画前收灰线。单股视图压紧缺口并标明跨过的日期。英力特及 000582.SZ 复核见 `tests/chart-gaps.test.cjs`、`tests/chart-gaps.browser.cjs`、[英力特对比](英力特对比.png)、[英力特单图](英力特单图.png)。

复核后修正了切换个股排序时标签被替换、叠加市值条件时上涨可列差额丢失、低于 100 亿的数值舍入后误显达标三处问题。四种排序和两种上涨筛选增加浏览器回归，市值临界点增加单元测试。

浏览器测试使用临时服务和隔离的交易、决策、研究三库。本批工程结果待用户试用。

- [x] 5. 第 9 条试用调整。用户希望移除独立标签列，直接跟在股名之后。修改 `ui/terminal.js`、`ui/terminal.css`、`ui/charts.js`，单针写全、未命中留空、多项不再简写成「+2」。悬停读数复用图表规则。补充 `tests/quote-board.browser.cjs`，以 2026-12-11 视涯科技的 B1、首砖、白>黄 验证三项并列。
