# 第 08 批续批 · 同屏复盘

2026-12-14　正式总览保留。按[用户批语](../../../docs/product/02-首版后改进/08-总览与疑似买点.md)更新独立文件。

- [x] 1　remove_b3 在 `ui/charts.js`、`ui/terminal.js`、`app/terminal_api.py`、`app/lifecycle.py`、`workbench/assets/domain.js` 和 `knowledge/rules.json` 等暂停 B3 入口、标记、规则和新增预案。保留历史记录和[原规则卡](暂停前规则卡.json)。
- [x] 2　candidate_data 在 `dev-crew/changes/overview-candidates/preview_data.py` 和 `dev-crew/changes/overview-candidates/test_preview_data.py` 接入固定版本和逐次信号日复权比较。451 只历史命中，275 只仍上涨，今日 125 只，重合 51 只。
- [x] 3　主开发在 `dev-crew/changes/overview-candidates/preview.js`、`dev-crew/changes/overview-candidates/preview.html.in`、`dev-crew/changes/overview-candidates/preview.css` 和 `dev-crew/changes/overview-candidates/build_preview.py` 接入导航、全 A 多空、申万一级和二级、分组计数、右栏筛选和同股多次信号明细。
- [x] 4　candidate_charts 与主开发在 `dev-crew/changes/overview-candidates/linked-charts.js`、`dev-crew/changes/overview-candidates/linked-charts.css` 接入行情画布。点历史信号日定位三图，保留复盘日与名单。
- [x] 5　主开发补 `dev-crew/changes/overview-candidates/preview.browser.cjs`、`dev-crew/changes/overview-candidates/README.md`、产品文档和长期记忆。固定版 6 个数据测试及离线浏览器通过。1366 × 768 中国长城样本完整行业 24 行、股票 20 行，明细行多时右表相应变短。正式应用 183 项常规和 12 组隔离浏览器通过。

正式首页没有接入这套候选逻辑。未写用户账本。服务端的旧客户端兼容改动需要重新加载 Python 进程。独立试用稿直接重新打开即可。

## 独立复核

[审查](review-report.md)发现明细变高时选中行可能被挡。已将行定位移到明细更新后，在离线浏览器用例中加入连续翻 24 行的断言。三份名单各走一个来回，1,492 次翻行均可见。[独立测试](test-report.md)按二级行业快照和原始报价复权因子核对，总计 719 个股票日期组合中有 405 个上涨、10 个持平、304 个下跌。复算后双名单的代码、日期和涨跌一致。

[待确认与汇洲智能](汇洲智能.png) · [一级电子与视涯科技](行业联动.png)
