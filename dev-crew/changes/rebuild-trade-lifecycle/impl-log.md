# 实现记录

- [x] `opportunity.py` 实现全市场、申万二级、个股的双口径分析与证据冻结。
- [x] `archive_research.py` 对较新日期按 v6 归档展示市场和行业。个股范围依赖完整同期数据。
- [x] `rotation.py` 计算历史横截面位次变化，`discovery.py` 按市场、板块、个股逐层联合筛选。
- [x] `lifecycle.py` 建立观察、预案、成交、放弃及归因事件账本。
- [x] `trade_api.py` 和 `riskbook.py` 核对当日练习价格、历史持仓成本与风险，按定式和纪律统计可比样本。
- [x] `desk.html`、ui/desk 系列和 ui/discovery 系列提供图形、条件筛选、个股查证和逐笔操作，保留旧资料阅读入口。
- [x] `tests/test_trade_api.py` 等用例及实际 Chrome 练习验证交易链。
