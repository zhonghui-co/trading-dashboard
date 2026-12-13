---
active_changes:
  - name: unify-trading-desk
    mode: standard
    phase: Verify
    plan_confirmed: false
    verify_confirmed: false
    iterate_count: 0
  - name: rebuild-trade-lifecycle
    mode: standard
    phase: Verify
    plan_confirmed: false
    iterate_count: 0
  - name: plan-chart-workspace
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "保留行情页布局，第一版支持人工分段，相关性自动挖掘与研究组合后谈，未验收"
    iterate_count: 0
  - name: independent-market-data
    progress: "已发布 20261211-3edaf725，申万一级原始发布与日报双校验，历史缺项另列"
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    iterate_count: 0
  - name: terminal-navigation
    progress: "已接入正式导航、机会榜和联动图表，工程回归通过，待用户试用"
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    iterate_count: 0
  - name: v6-visual-unity
    mode: express
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "已统一 v6 视觉，设计师两轮审阅，104 项自动测试和三组浏览器回归通过，待用户试用"
    iterate_count: 0
  - name: first-daily-release
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "区间候选回放、本机研究库与备份、按日核验和交易走读已实现。已发布 12-11 行情，v1.0.0 本地发布"
    iterate_count: 0
---

## 当前工作

2026-12-13 按用户要求发布 v1.0.0，应用版本与行情版本分开管理。后续独立策略复现使用隔离目录，不进入本次标签。

2026-12-13 用户认可演示方向，要求开始本机第一版。请先看 [本机使用说明](../docs/product/第一版使用手册.md)、[实施范围](changes/first-daily-release/impl-log.md)、[工程验收](changes/first-daily-release/test-report.md)和[独立审查](changes/first-daily-release/review-report.md)。已到 Verify，用户没有确认验收。不要擅自归档、改写用户批语或将真实记录作为测试样本。

最新链路是按全 A 行情手选区间，开左上「区间挖掘」，区分同涨领先、逆势上行与回落较少。可加分界日，筛同行或跨行业后带回原图，上下键翻候选，建卡后可还原原始筛选。分段与行业内股价比较均为手工读图的辅助。详见[建卡到复盘](changes/first-daily-release/交易走读.md)、[研究记录迁入](changes/first-daily-release/研究存储.md)及[七日逐项核验](changes/first-daily-release/行情核验.md)。

2026-12-13 视觉更新。用户偏好 v6 的黑底和清晰涨跌色，要求行情、机会研究与交易卡一致。请先看 [两轮设计审查](changes/v6-visual-unity/review-report.md)和[最新截图与测试](changes/v6-visual-unity/test-report.md)。使用 ui/theme.css 共用颜色，机会研究中栏切换全市场筛选、定式候选与行业轮动。用户尚未验收。

2026-12-13 用户授权实施第一版，说明项目根目录的文件是 TuShare 凭证，并要求整理项目。本机已完成首轮工程交付。**用户尚未验收**，本轮工程自测与用户确认分开记录。不要替用户填批语或归档。请优先看 [第一版试用与批语](../第一版试用与批语.md)、[最新缺口](blockers.md)和[历史讨论](../docs/product/README.md)。

- **入口**　在 trading-dashboard 根目录运行 `python3 dashboard.py --open`。8765 服务 ui/terminal.html，8766 兼容旧演示链接并转回正式首页。行情、研究池、机会研究、交易卡与复盘可从顶栏进入。历史导航原型只是存档。
- **数据**　原生发布版 `20261211-3edaf725` 覆盖 1990-12-19 至 2026-12-11 共 8,783 日。12-03 至 12-11 七日已通过核验，最新 131 个可见二级行业、5,220 只报价、4 只停牌。原生旧版固定链接仍保留。v6 单独使用 125 行业归档，12-08 仅聚合。禁止跨来源拼接。
- **当前限制**　TuShare 的 sw_daily 仍返回 40203。已从申万宏源研究取同代码收盘，近期日报和走势逐项比对，沪深 300 取自 TuShare。历史缺项、版本与重查方法见[行情数据与回测范围](../docs/product/行情数据与回测范围.md)。用户后续要插入朋友的策略回测，尚未提供规则。先核对所需字段和股票池，再以固定版只读运行，保持本人练习、实盘记录独立。
- **工程验证**　本轮行情相关工程验证为 143 项自动测试通过，Chrome 已复查七日实收、区间挖掘及切换门禁。见[官方收盘与全量核对](changes/independent-market-data/官方收盘与全量核对.md)。1366 × 768 可见 25 行行业和 18 行个股。另在没有相邻项目的临时副本验证教材、行情与个股图。见 [终端验证](changes/terminal-navigation/test-report.md)、[审查](changes/terminal-navigation/review-report.md)和[试用截图](changes/terminal-navigation/第一版行情.png)。

## 用户决定与读盘顺序

1. 数据完整性优先。仅缺一项应到的官方基准也不开放当日分析。更新状态和正在看的日期分开。通过后主动切换，保留历史日期和未提交内容。没有核验通过日时，只展示明确标识的旧档回放。
2. 用户是趋势交易新手。紧凑、高密度的券商式终端要支持全 A 活跃市值 → 申万二级 → 个股的联动与快速翻股。大盘多头找正相关、空头找负相关，重点看方向与转折先后。保留 [结构定义](../knowledge/mimo-handoff/记忆/tasks/v3-state-correlation-design.md)。当前人工分段，别用区间超额或相关系数替代判断。
3. 复测先选原生 IT服务Ⅱ、常山北明，统计 2026-11-30 至 12-07，分界日 12-03。另用 2025-06-24 半导体和小金属对照原生与 v6，区间起日 06-20。行情、卡片和日记要保留当时可知的证据。
4. 自动分段算法、申万以外标签、研究组合与事件如何贯穿转卡和复盘、第 16、17 节完整走读及手册留待后谈。收到新课程后补证，保留历史解释。旧资金榜新增日期时检查归档可回放性。

## 接手路径

[项目说明](../README.md)描述目录、配置与验证命令。业务在 app/，交互在 ui/，独立行情在 market_pipeline/，专业图表与旧账本在 workbench/，旧聚合在 legacy/。[知识导航](../knowledge/README.md)含 116 场课程、293 个逐字稿、理念与原公式。研究、自选与图上观察存入 .local/workspace.sqlite3，交易卡与成交、每日决策簿使用独立 SQLite。工具菜单可按库做快照。旧专业图表的持仓另存于原浏览器。个人数据、凭证和本机行情库不入 Git。原工程交付见 [整合](changes/unify-trading-desk/)、[交易链路](changes/rebuild-trade-lifecycle/)与[读盘终端](changes/plan-chart-workspace/)。
