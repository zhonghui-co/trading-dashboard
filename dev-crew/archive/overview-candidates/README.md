# 第 08 批 · 第二稿存档

**独立样本**　[第三稿](../overview-stock-chart/README.md) · [正式发布版](../release-110/发布说明.md)。以下仅说明第二稿，重建不会覆盖新版。

2026-12-14　[讨论和续批](../../../docs/product/02-首版后改进/08-总览与疑似买点.md) · [实现记录](../../changes/review-workspace/impl-log.md)

打开 `.local/review/archive/2026-12-11-第二稿.html`。同屏的名单、明细和三图全部离线可用。只有前往原工作台的链接需要本机 8765 服务。当时的三图布局仅供回查。

## 在仓库根目录重建和检查

```sh
python3 -B dev-crew/archive/overview-candidates/build_preview.py
python3 -B -m unittest discover -s dev-crew/archive/overview-candidates -p test_preview_data.py
node dev-crew/archive/overview-candidates/preview.browser.cjs
```

重建需要本机归档 `20261211-3edaf725`。浏览器复测需要 Playwright，可设置 CHROME_PATH。页面不访问账号服务。HTML 内嵌行情，仅留本机。

[读取和计算](preview_data.py)核对前五日和复盘日的交易日历、发布版本、报价和核验凭证。复用行情的可观察资格、四个定式和复权口径。根据每次信号日分别比较复盘日收盘价，跳过缺价，按未舍入价格判涨。今日和待确认分别计股，合并去重。12 月 11 日为 125、275、349，交集 51。明细保留所有日期，条件筛选只取对应日期的有效理由。早期可切回看 1～4 日的试算法已停用。

[生成脚本](build_preview.py)组合[页面](preview.html.in)、[交互](preview.js)、[联动图](linked-charts.js)和行情渲染器。在同目录生成后原子替换，缺快照或校验失败不会覆盖已有试用稿。图表固定 243 个交易日，默认显示最近 100 根。试用稿内定位不移动统计截止日。

[数据测试](test_preview_data.py)覆盖多次信号、跨复权、正负、持平、缺价、复盘日、过期与未来日期。[浏览器测试](preview.browser.cjs)核对总数、同股跨日跨定式、行业筛选、明细定位、空表、展开、导航参数和笔记本行数。
