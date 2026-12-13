# 联动图表与左栏排序

对应 [design.md](design.md)。用户尚未试用确认。

- [x] 1. `app/terminal_data.py`、`app/terminal_api.py` 和 `app/strength.py` 支持按年回查、统一复权基准和跨年端点。按当前复盘日取行业范围，保留更早的空值。覆盖见 `tests/test_terminal_data.py`。
- [x] 2. `ui/charts.js` 与 `ui/charts.css` 移除旧时间轴。左键按住画布拖动，吸附交易日，拖动结束不触发选日和放大。组件检查在 `tests/chart-views.test.cjs`。
- [x] 3. `ui/terminal-history.js` 校验日期、版本和行业后拼接。`ui/terminal.js` 联动平移、回放、向前加载和一级归类，`ui/terminal.html` 和 `ui/terminal.css` 保持三栏密度。见 `tests/terminal-history.test.cjs`、`tests/history.browser.cjs`、`tests/navigation.browser.cjs` 和[使用手册](../../../docs/product/第一版使用手册.md)。

隔离测试从 2026-12-11 开始连续补 36 次到 1990-12-19，共 8783 个不同交易日。最早一天市场有记录，所选行业与个股显示无当日记录。

## 联测修正

- [x] `ui/terminal.js` 处理已在途的统计结果改变选股、旧观察的原 250 根序号、单屏缩放大小和补入早期拐点后的 N 结构刷新。见[独立复查](review-report.md)。
- [x] `tests/history.browser.cjs` 控制统计与补图返回顺序，检验「领先」自动换股和最大缩放后按键仍只平移一个交易日。`tests/workspace.browser.cjs` 验证仅存图窗序号的旧观察回放。两项已在隔离服务复测。
