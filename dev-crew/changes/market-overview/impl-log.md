# 第 05 批实施记录

2026-12-13　[方案](design.md) · [批语](../../../docs/product/02-首版后改进/05-盘面总览.md)

- [x] 1. `app/market_access.py`、`app/terminal_api.py` 读取指定正式版的复盘日核验记录。`ui/overview-quality.js` 区分已发布数据与更新进度。见 `tests/overview-quality.test.cjs`。
- [x] 2. `ui/overview-model.js` 用行情已计算的区间口径进行强弱分组、独立命中统计和多条件筛选。见 `tests/overview-model.test.cjs`。
- [x] 3. `ui/overview.js`、`ui/overview.css`、`ui/terminal.html`、`ui/terminal.js`、`ui/navigation.js`、`ui/research-pool.js`、`dashboard.py` 接入总览、导航和回到原图。见 `tests/overview.browser.cjs`。原行情回归用显式行情入口，裸路径交给总览回归。


## 复验

- [全 A 与行业](全A与行业.png)和[电子筛选](电子筛选.png)取 2026-12-07 申万一级、量能、11-30 至 12-07。用户从「总览」勾选条件进入行情，回到本窗口的总览时保留筛选、排序和滚动位置。
- 修正总市值排序在行情页复位、无效日期未回滚、无可判断数据误写为 0 的问题。左表和右表使用同一项可判状态。表头「命中」按已选条件交集排序，缺数据的行业放末尾。
- `ui/navigation.css` 收紧窄屏嵌入模块顶栏，机会研究页在 1024 和 1280 宽度下均能完整显示原行情上下文。所有浏览器回归均使用隔离服务。原始行情、交易卡和研究记录未迁移。
