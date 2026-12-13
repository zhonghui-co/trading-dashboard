---
active_changes:
  - name: market-overview
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第 05 批旧总览保留。用户提出筛出所有疑似买点个股，转第 08 批讨论。"
    iterate_count: 0
  - name: quote-reading
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第 04 批第 9 条按试用反馈调整，标签跟在股名后直接列出。第 5 条第三步暂缓。"
    iterate_count: 1
  - name: industry-levels-and-watchlist
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第 03 批一二级行情三栏联动、四列定式、自选池独立页面已实现。156 项常规测试和 9 组浏览器回归通过，收到试用反馈，转第 04 批，未逐项验收"
    iterate_count: 0
  - name: yearly-chart-history
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "② 历史加载和平移待试用。用户对 ⑤ 申万一级排序不满意，第 03 批改为一二级三栏联动，待试用"
    iterate_count: 0
  - name: after-v1-feedback
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第一批 1、4、6、8、10 已实现，3、7 补含义。145 项常规和 6 组浏览器回归通过，待试用"
    iterate_count: 0
  - name: unify-trading-desk
    mode: standard
    phase: Verify
    plan_confirmed: false
    verify_confirmed: false
    progress: "v1.0.0 记录 · 工作台与课程入口整合。保留原验收状态"
    iterate_count: 0
  - name: rebuild-trade-lifecycle
    mode: standard
    phase: Verify
    plan_confirmed: false
    verify_confirmed: false
    progress: "v1.0.0 记录 · 机会研究、交易卡与执行复盘。保留原验收状态"
    iterate_count: 0
  - name: plan-chart-workspace
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "v1.0.0 记录 · 三栏 K 线联动、人工分段与翻股。保留原验收状态"
    iterate_count: 0
  - name: independent-market-data
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "v1.0.0 记录 · 独立行情发布和逐日核验。保留原验收状态"
    iterate_count: 0
  - name: terminal-navigation
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "v1.0.0 记录 · 终端导航、快捷搜索与返回。保留原验收状态"
    iterate_count: 0
  - name: v6-visual-unity
    mode: express
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "v1.0.0 记录 · 行情、机会研究与交易卡共用 v6 配色。保留原验收状态"
    iterate_count: 0
  - name: first-daily-release
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "v1.0.0 记录 · 区间挖掘、候选回放、研究库与备份。保留原验收状态"
    iterate_count: 0
  - name: quote-continuity
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第 06 批 1、2、4、5 已实施，176 项常规、5 组浏览器及审查通过，待试用。3 整节挂起，6 已按续批在第 07 批实现。"
    iterate_count: 0
  - name: quote-chart-controls
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第 07 批已试用。第 2 条按续批暂停 B3，保留课程和历史。第 7 条挂起，切层级跳日单独修复。"
    iterate_count: 0
  - name: fix-level-date
    mode: express
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "保留复盘、定位、点选及图窗。182 项常规、7 组浏览器和独立复核通过，待用户试用。"
    iterate_count: 0
  - name: review-workspace
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第 08 批第二稿归档，保留计算口径，布局按用户反馈改为第三稿。第 07 批暂停 B3。"
    iterate_count: 0
  - name: overview-stock-chart
    mode: prototype
    phase: Execute
    plan_confirmed: true
    progress: "两栏稿已收到反馈，补副图后转入 release-110。"
    iterate_count: 0
  - name: release-110
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "用户授权完成副图后发布本地 v1.1.0。194 项常规、13 组浏览器、独立复算与审查通过。试用反馈另记。"
    iterate_count: 0
---

# 当前版本 · v1.1.0

**2026-12-14**　[发布说明](changes/release-110/发布说明.md) · [实现](changes/release-110/impl-log.md) · [测试](changes/release-110/test-report.md) · [审查](changes/release-110/review-report.md)。[第 08 批](../docs/product/02-首版后改进/08-总览与疑似买点.md)第三稿加副图后接入正式首页。常用入口是总览，左股右图，成交量、KDJ、MACD 默认同显，单针与红砖按需加选。行业对照留在行情，原行业统计从「板块统计」打开。独立试用稿作为固定样本保存。本地 Git 发布，未推送。

## v1.0.0 后的分批记录

**2026-12-14 试用阶段**　[第 08 批第三稿](../docs/product/02-首版后改进/08-总览与疑似买点.md)按最新反馈调整为左侧个股、右侧单股 K 线。行情三图保留在行情页。信号后第 1～5 个交易日按每次信号的价格分别比至今涨跌，覆盖之前的固定起点和前两日试算。第 07 批按续批暂停 B3。正式总览保留，未推送。

**2026-12-13**　用户认可本地 `v1.0.0` 为改进起点，要求产品文档按批次管理。新批语从[产品文档](../docs/product/README.md)的当前入口查找，也要核对用户指定的试用批次。[十四条原始意见](changes/after-v1-feedback/proposal.md)沿用原编号。

| 批次 | 当前进度 | 工程记录 |
| --- | --- | --- |
| [08 总览与疑似买点](../docs/product/02-首版后改进/08-总览与疑似买点.md) | 12 月 11 日试算当日 125、待确认 275、重合 51、去重 349。已进入 v1.1.0 | [第三稿](changes/overview-stock-chart/README.md) · [第二稿存档](changes/overview-candidates/README.md) · [数据核对](changes/review-workspace/test-report.md) · [审查](changes/review-workspace/review-report.md) |
| [07 行情图表与复盘日期](../docs/product/02-首版后改进/07-行情图表与复盘日期.md) | 用户反馈基本没问题。B3 按续批已暂停，第 7 条挂起，另修复行业切换时误写十字线日期。[修复与实测](changes/fix-level-date/impl-log.md) | [实现](changes/quote-chart-controls/impl-log.md) · [测试](changes/quote-chart-controls/test-report.md) · [审查](changes/quote-chart-controls/review-report.md) |
| [06 行情页独立评估与批语](../docs/product/02-首版后改进/06-行情页独立评估与批语.md) | 第 1、2、4、5 条已实现待试用。3 整节挂起，6 按续批实现 | [实现](changes/quote-continuity/impl-log.md) · [测试](changes/quote-continuity/test-report.md) · [审查](changes/quote-continuity/review-report.md) · [原始评估](changes/quote-evaluation/) |
| [05 盘面总览](../docs/product/02-首版后改进/05-盘面总览.md) | 用户对实现不满意，暂缓，保留当前入口 | [实现](changes/market-overview/impl-log.md) · [测试](changes/market-overview/test-report.md) · [审查](changes/market-overview/review-report.md) |
| [04 行情读数与个股图表](../docs/product/02-首版后改进/04-行情读数与个股图表.md) | 第 9 条试用后标签紧跟股名，待复验。第 5 条第三步暂缓 | [实现](changes/quote-reading/impl-log.md) · [测试](changes/quote-reading/test-report.md) · [审查](changes/quote-reading/review-report.md) |
| [03 定式分布与页面分工](../docs/product/02-首版后改进/03-定式分布与页面分工.md) | ⑤ 一二级行情、⑨ 四列定式、⑬ 自选池已收到试用反馈，⑪⑭ 暂缓，③⑦ 可续批 | [实现](changes/industry-levels-and-watchlist/impl-log.md) · [测试](changes/industry-levels-and-watchlist/test-report.md) · [审查](changes/industry-levels-and-watchlist/review-report.md) |
| [02 历史加载与行业归类](../docs/product/02-首版后改进/02-历史加载与行业归类.md) | ② 待试用，⑤ 试用未通过，第 03 批已调整 | [测试](changes/yearly-chart-history/test-report.md) · [审查](changes/yearly-chart-history/review-report.md) |
| [01 选股、图表与研究池](../docs/product/02-首版后改进/01-选股、图表与研究池.md) | ①④⑥⑧⑩ 已实现，③⑦ 补说明，待用户试用 | [测试](changes/after-v1-feedback/test-report.md) · [审查](changes/after-v1-feedback/review-report.md) |

⑫ 练习账本留到下个大版本。尚未确定新版本号，未打新标签。

## 接手顺序

1. 先读[项目长期记忆](memory/pjm.md)、[交易规范](specs/trading.md)和[已知缺口](blockers.md)，再按任务查产品、架构、开发、测试和审查的[角色记忆](memory/)。
2. 对照[第一版手册](../docs/product/第一版使用手册.md)和正式页面，确认用户卡在哪一步。保留批语原文，把新决定记回对应批次，在关联变更中记录实现与复测方法。口头反馈无需用户再抄一遍。
3. 在项目根目录执行 `./crew status`。七项旧工作保留在 Verify 以便追溯，不是新一轮待办。用户认可这一版本作为起点，七项未单独补签。按对应变更执行 `./crew checkpoint fix-level-date`、`./crew checkpoint quote-chart-controls`、`./crew checkpoint quote-continuity`、`./crew checkpoint market-overview`、`./crew checkpoint quote-reading`、`./crew checkpoint after-v1-feedback`、`./crew checkpoint yearly-chart-history` 或 `./crew checkpoint industry-levels-and-watchlist`，未定的计划不推进设计。
4. 启动用 `python3 dashboard.py --open`。改正式入口 `ui/terminal.html` 及相关业务代码。完整验证命令见[开发与接手](../README.md#开发与接手)。改动完成后同步对应记录与此处进度。

## 版本和证据

| 维度 | 本轮起点 |
| --- | --- |
| 应用 | 本地标签 `v1.0.0`，提交 `e1878ed`。本地 Git 已配置 `origin`，本轮只在本地改动，未推送。保留标签、原批语与七项工程记录。 |
| 行情 | 发版时为 `20261211-3edaf725`。12 月 3 日至 11 日七个交易日通过核验。实际当前版本以 `python3 -B -m market_pipeline status` 为准。 |
| 早期报告与后续核验 | [第一版实测](changes/first-daily-release/test-report.md)记录过缺数拦截。其后[官方收盘与全量核对](changes/independent-market-data/官方收盘与全量核对.md)补齐近期数据并完成 143 项常规测试。两次结果对应不同时间。 |
| 独立研究 | 朋友的策略验证已交给另一个会话和独立仓库。主项目不接续该任务，不混入策略代码、报告或交易规则。 |
