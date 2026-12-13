# 行情终端实现记录

- [x] 行情工程由 terminal_backend 负责。`terminal_data.py` 提供交易日、聚合快照、个股历史和区间价格。通过 `tests/test_terminal_data.py` 复现日历、价量与缺口。
- [x] 图表由 terminal_charting 负责。`ui/charts.js`、`ui/charts.css` 实现同轴十字线、N 型确认、定式标记、双行业、分页多图。逻辑回归见 `tests/charts.test.cjs`。
- [x] 研究由 terminal_portfolio 负责。`ui/research-pool.js` 和对应样式管理本机研究组合、事件和版本。浏览器验证见 `tests/research-pool.test.cjs`。
- [x] 主控在 `terminal.html`、`ui/terminal.js`、`ui/terminal-search.js` 和相应样式落地四张行业榜、右侧筛选与资金贡献、图表区间、日期与账本切换。`dashboard.py` 挂接本机接口，旧工作台归入 `/desk`。
- [x] 主控在 `terminal_api.py`、`trade_api.py`、`desk.html`、`ui/desk.js` 串接交易卡与回看，保留原有预案、持仓、成交、分批退出与归因。`tests/test_trade_api.py` 验证服务端重算证据并防止跨日和跨账本串读。
- [x] Reviewer 记录五项回归要求，见 [review-report.md](review-report.md)。主控修复日期回退、信号资格、B1 上下文、多图淘汰和组合跳转，使用 `tests/terminal.browser.cjs` 与独立浏览器补测。

## 2026-12-13 直接复用原生历史

- [x] `terminal_history.py`、`terminal_data.py`、`terminal_api.py` 直接读取已发布行情。原生日历、市场和行业 OHLC、白线、多空、覆盖核对和行业待核报价独立于 v6。
- [x] `terminal.html`、`ui/terminal.js`、`ui/desk.js` 保存行情来源并允许切换和重放，`dashboard.py` 让重复启动时复用已运行的同一终端。
- [x] `tests/test_terminal_data.py`、`tests/test_trade_api.py`、`tests/terminal.browser.cjs` 验证独立行情、跨年、早期缺失、切换与交易卡证据。详见测试报告。
