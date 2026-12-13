# 第 08 批 · 第三稿存档

**独立原型**　正式版包含多副图，见 [v1.1.0 发布说明](../release-110/发布说明.md)。以下命令只用于重建两栏试用稿。

[试用和批语](../../../docs/product/02-首版后改进/08-总览与疑似买点.md) · [桌面截图](左股右图.png)

打开本机 `.local/review/2026-12-11-全市场定式试算.html`。点股票或按 ↑ ↓ 翻图，点图上的信号日期定位。样本固定在 2026-12-11 收盘，筛选和画图离线可用。点击「看行情」才打开原有三图工作台。

在仓库根目录重建和复测需要本机归档 `20261211-3edaf725`、Playwright 与 Chromium。

```sh
python3 -B dev-crew/archive/overview-stock-chart/build_preview.py
python3 -B -m unittest discover -s dev-crew/archive/overview-candidates -p test_preview_data.py
node dev-crew/archive/overview-stock-chart/preview.browser.cjs
```

复用[已核验的逐日信号计算](../overview-candidates/preview_data.py)和[行情画布](../../../ui/charts.js)。[第二稿](../overview-candidates/README.md)现有独立的存档路径，重建任一稿都不覆盖另一稿。
