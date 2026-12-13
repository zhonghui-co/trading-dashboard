# 第 08 批 · 两栏独立试用

- [x] 1　主开发在 `dev-crew/archive/overview-stock-chart/preview.html.in`、`dev-crew/archive/overview-stock-chart/preview.css`、`dev-crew/archive/overview-stock-chart/preview.js` 与 `dev-crew/archive/overview-stock-chart/build_preview.py` 完成两栏、双名单、翻股、定位和离线生成。第二稿单独放在本机 archive 子目录。
- [x] 2　Chart 开发复用行情画布，组件在正式发布时移至 [ui/stock-chart.js](../../../ui/stock-chart.js)。只绘一张个股图。实测英力特真实日 K、左右平移、滚轮缩放后切股保留 83 根、点信号日定位与空图清理。
- [x] 3　主开发在 `dev-crew/archive/overview-stock-chart/preview.browser.cjs` 和 `docs/product/02-首版后改进/08-总览与疑似买点.md` 补交互回归和第三稿批语。保留项目记忆与两稿的独立生成路径。

[桌面实测](左股右图.png)使用 2026-12-11 收盘样本。独立页面断网测试核对 125 / 275 / 349、单项定式、百亿、空表、视涯科技同日两项、美的集团逐日比价、汇洲智能日期定位、连续 38 次键盘翻股。1440 × 900、1366 × 768、1280 × 720 和 1024 × 720 分别完整可见 32、26、24、24 行。共享的 6 项数据测试、第二稿存档和第三稿浏览器复测通过。正式首页与用户服务不变。
