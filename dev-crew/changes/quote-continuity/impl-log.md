# 第 06 批 · 开发记录

2026-12-13　按[技术设计](design.md)处理行情列表、空结果和数值呈现。复用现有归档。

- [x] 1　[终端选择和滚动](../../../ui/terminal.js)跟随列表焦点，更新名单位置，局部显示选中行。[终端浏览器用例](../../../tests/terminal.browser.cjs)改验排序后仍可见。
- [x] 2　[筛选说明](../../../ui/quote-board.js)试算移除单项后真实可恢复的数量，保留搜索、百亿和其他条件。[单测](../../../tests/quote-board.test.cjs)覆盖缺市值、搜索及多条件无解。
- [x] 4　[行情摘要](../../../ui/terminal.js)沿用原行业可判数及风险标记，区分白>黄可选、百亿和附加条件。
- [x] 5　[表格样式](../../../ui/terminal.css)与[行情表格](../../../ui/terminal.js)按率排序显示实际百分比。右表增加临时排序列，保留收盘和超额，区分原名次和名单内位置。[实机回归](../../../tests/quote-board.browser.cjs)补两档桌面与窄屏验证。
- [x] 边界　[批语稿](../../../docs/product/02-首版后改进/06-行情页独立评估与批语.md)保留原反馈，挂起第 3 条，第 6 条加三个例子。未改总览、持久化、交易、指标或数据源。

## 复核与试用

[审查](review-report.md)发现两处边界。已在 `ui/terminal.js` 对两表监听 focusin，覆盖 Shift+Tab 先进入表头的情况。搜索和百亿同时开启时，摘要分清搜索交集与全行业数字。`tests/quote-board.browser.cjs` 已补两项复测并通过。试用图为[连续翻股](连续翻股.png)、[白黄差额](白黄与百亿.png)、[命中率与净额](命中率与净额.png)、[零家说明](零家说明.png)。

本轮运行 5 组隔离浏览器用例均通过。除[独立测试](test-report.md)列出的行情浏览器外，主验收分别运行 `node tests/terminal.browser.cjs`、`node tests/navigation.browser.cjs`、`node tests/industry-levels.browser.cjs`、`node tests/overview.browser.cjs`。后两处边界修正后重跑了行情专项，未重跑其他四组。共用原生归档回放与各用例原有旧档样本，日常服务只读核对静态文件。
