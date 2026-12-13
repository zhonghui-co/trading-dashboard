# 知行 v1.1.0 · 发布实现

- [x] 1　数据开发在 `app/overview_candidates.py`、`app/terminal_api.py` 与 `tests/test_overview_candidates.py` 实现按日、当前发布版计算的只读双名单。前 1～5 个交易日逐信号比较，检查当日核验、风险警示和缺失价格。两级名单与第三稿逐只核对一致。
- [x] 2　图表开发在 `ui/stock-chart.js` 和 `ui/charts.js` 复用个股日 K 画布，加上多副图默认组合、读数及销毁处理。`tests/stock-chart.test.cjs` 与第三稿离线测试覆盖。重建第三稿也用此组件。
- [x] 3　主开发在 `ui/terminal.html`、`ui/terminal.js`、`ui/overview.js`、`ui/overview-stocks.js`、`ui/overview-stocks.css`、`dashboard.py` 接入两栏总览，板块统计作为次级入口。测试开发新增 `tests/overview-stock.browser.cjs`。额外验证了总览前后日定位和观察记录目标。
- [x] 4　主开发更新 `VERSION`、`README.md`、`docs/product/用户手册.md`（原名「第一版使用手册」）、`dev-crew/archive/release-110/发布说明.md` 及项目记忆。124 项应用测试、5 项工作台测试、65 项 Node 测试和 13 组浏览器用例通过。导航用例初次读到了本机相同标题的旧状态，改为明确等待模拟响应后复跑通过。

[默认副图](总览三副图.png) · [五项同显](五项副图.png) · [发布说明](发布说明.md)

## 独立验收和部署检查

- [审查](review-report.md)发现成功响应缺少当日日 K 时，旧缓存会阻止重试。已在总览读取前淘汰缺少复盘日 K 的缓存。分别模拟缺代码与空末根，并在隔离浏览器验证首次收到空对象后重试能恢复。
- [独立测试](test-report.md)复核四种窗口、切股请求、逐日复权价格和默认副图读数。首页的「观察记录」先切到图上股票再打开，避免用到行情中先前选择的标的。
- 重新加载同一工作目录下的 8765 本机服务。逐份核对首页引用的 25 份静态资源、已核验日双名单和日 K 接口。2026-12-14 当日行情尚待核验，继续使用 2026-12-11 发布日。
- 用户已明确完成副图即可发布本地 1.1.0。本地 Git 发布与开发流程中的后续试用反馈分别记录，不代填用户实测意见。
