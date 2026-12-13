# 第一批明确项

对应 [design.md](design.md) 的四项任务，用户尚未验收。

- [x] 1. `app/terminal_data.py` 标记复盘日风险警示，`app/strength.py` 在保留原名次之后筛选。新卡记录名单范围，`ui/desk.js` 与 `ui/strength.js` 恢复原卡，`app/terminal_api.py` 拒绝按旧名单新建。按完整股票代码仍可查旧行情。
- [x] 2. `ui/terminal.js` 复用图窗，图名按钮切换任两图，画布双击放大或恢复。光标日和图上回车保留切日能力。统一入口，旧链接保留回放标识。行业榜补充 B1 分母和近五日比例说明。
- [x] 3. `ui/research-pool.js` 和 `ui/research-pool.css` 实现独立主区域，`ui/navigation.js` 协调返回与定位。编辑记录仍使用小表单。
- [x] 4. `tests/terminal.browser.cjs`、`tests/strength.browser.cjs` 和 `tests/workspace.browser.cjs` 在隔离账本测试。已更新 `README.md`、`docs/product/用户手册.md`（原名「第一版使用手册」） 与 `dev-crew/memory/pjm.md`。

2026-12-07 的 IT 服务样本在两个行情版本的行业成分有调整。固定到 12 月 7 日版本，旧名单 30/122，新名单 27/112。固定到 12 月 11 日版本，旧名单 31/123，新名单 28/113。保持分段、定式和行业统计公式不变。


## 联测修正

- [x] 在 `ui/terminal.js` 分开点选日期和悬停日期。单击后显示「转 月-日」，移过其他图不改跳转目标。图上 Enter 仍跟随十字线。
- [x] 全局定位到旧候选外时暂存原名单，返回时恢复禁建卡状态。切行业、范围或快筛仍退出旧名单。
- [x] `ui/research-pool.js` 同时监听地址片段和历史导航。研究池的「看 K」会补显被隐藏的目标图，普通返回维持原布局。切至最新日保留当前页面。详见[独立审查](review-report.md)和[测试报告](test-report.md)。
