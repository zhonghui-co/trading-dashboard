---
active_changes:
  - name: market-overview
    mode: standard
    phase: Verify
    plan_confirmed: true
    verify_confirmed: false
    progress: "第 05 批行业总览保留在「板块统计」。第 08 批个股总览已随 v1.1.0 发布。"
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
---

# 当前版本 · v1.1.0

**2026-12-14 本地发布**　[发布说明](archive/release-110/发布说明.md) · [用户手册](../docs/product/用户手册.md) · [实现](archive/release-110/impl-log.md) · [测试](archive/release-110/test-report.md) · [审查](archive/release-110/review-report.md)

- **当前入口**　总览左侧翻股，右侧日 K 与成交量、KDJ、MACD，单针与红砖可加选。「看行情」进入三图。「板块统计」保留第 05 批的行业视角。第 08 批的三份试用稿仅供回查。
- **下一次接手**　先看[第 08 批正式版试用批语](../docs/product/02-首版后改进/08-总览与疑似买点.md)与最新对话。B3 等用户补充定义。用户指明其他批次时，从[产品索引](../docs/product/README.md)回原文。
- **验收状态**　194 项常规测试、13 组浏览器回归和独立审查通过。用户仅确认 [release-110 发布验证](archive/README.md)，已定名归档。
- **下一版参考**　用户提供的网站连接被拒绝。按用户要求暂停，等用户告知恢复后再体验并记录可借鉴之处。

## DevCrew 核查 · 2026-12-14

`changes/` 与上方 `active_changes` 均对应 16 项，分别保留在 Verify。原型和两份附件的去向见[工程档案](archive/README.md)。旧记录不自动列入新版本计划。

| 情况 | 核对结果 |
| --- | --- |
| 11 项已通过测试与审查 | 报告分别写有 `pass` 和 `approve`。用户只确认本次发布，保留这 11 项待确认状态。 |
| 2 项早期方案未确认 | [入口整合](changes/unify-trading-desk/proposal.md)和[交易链重建](changes/rebuild-trade-lifecycle/proposal.md)已有验证记录，但方案确认仍为否。这是历史流程缺口，未补签。 |
| 2 项早期报告格式不完整 | [读盘工作台](changes/plan-chart-workspace/review-report.md)和[首版交付](changes/first-daily-release/review-report.md)有书面实测和审查记录，缺少部分结构化结论，保留原文。 |
| 1 项验证未完 | [独立行情](changes/independent-market-data/design.md)仍有四项验证证据待补，两份报告标记为 `in_progress`。[七日收盘核对](changes/independent-market-data/官方收盘与全量核对.md)只证明对应数据已核验。 |

**工具行为**　当前固定版本 0.5.1 的 `checkpoint` 检索整份交接文件中的确认值，`release` 不单独检查每项批准。先核对当前条目、测试与审查结论，再按名称检查和归档。正文不要复制可被误读的确认字段。未指定变更名的归档命令会移动全部目录。

## 版本和证据

| 维度 | 可核对的记录 |
| --- | --- |
| 当前应用 | 本地附注标签 `v1.1.0` → `c873a36`。发布后另行整理文档。未推送本次发布。 |
| 上版对照 | `v1.0.0` → `e1878ed`。保留原批语与七项工程记录。 |
| 行情 | v1.1.0 发版时为 `20261211-3edaf725`。12 月 3 日至 11 日七个交易日通过核验。实际当前版本以 `python3 -B -m market_pipeline status` 为准。 |
| 早期报告与后续核验 | [第一版实测](changes/first-daily-release/test-report.md)记录过缺数拦截。其后[官方收盘与全量核对](changes/independent-market-data/官方收盘与全量核对.md)补齐近期数据并完成 143 项常规测试。两次结果对应不同时间。 |
| 独立研究 | 朋友的策略验证已交给另一个会话和独立仓库。主项目不接续该任务，不混入策略代码、报告或交易规则。 |

## 接手顺序

1. 读[项目长期记忆](memory/pjm.md)、[交易规范](specs/trading.md)和[已知缺口](blockers.md)，再按任务查[角色记忆](memory/)。
2. 在项目根目录执行 `./crew status`。现有变更用 `./crew checkpoint <name>` 复核。已归档的发布按[原始报告](archive/release-110/test-report.md)回查。
3. 用 `python3 dashboard.py --open` 打开正式入口 `ui/terminal.html`。对照[用户手册](../docs/product/用户手册.md)复现问题，记录复盘日、行情版本和操作顺序。验证命令见[开发与接手](../README.md#开发与接手)。
4. 保留批语原文，口头决定记回对应批次，关联实现与复测方法。同步交接和受影响的角色记忆。注意区分实现选择、用户决定与用户验收。

## v1.0.0 至 v1.1.0 分批记录

**2026-12-13**　用户认可本地 `v1.0.0` 为改进起点，要求产品文档按批次管理。新批语从[产品文档](../docs/product/README.md)的当前入口查找，也要核对用户指定的试用批次。[十四条原始意见](changes/after-v1-feedback/proposal.md)沿用原编号。

| 批次 | 当前进度 | 工程记录 |
| --- | --- | --- |
| [08 总览与疑似买点](../docs/product/02-首版后改进/08-总览与疑似买点.md) | 12 月 11 日试算当日 125、待确认 275、重合 51、去重 349。已进入 v1.1.0 | [正式版](archive/release-110/发布说明.md) · [第三稿](archive/overview-stock-chart/README.md) · [第二稿存档](archive/overview-candidates/README.md) · [数据核对](changes/review-workspace/test-report.md) · [审查](changes/review-workspace/review-report.md) |
| [07 行情图表与复盘日期](../docs/product/02-首版后改进/07-行情图表与复盘日期.md) | 用户反馈基本没问题。B3 按续批已暂停，第 7 条挂起，另修复行业切换时误写十字线日期。[修复与实测](changes/fix-level-date/impl-log.md) | [实现](changes/quote-chart-controls/impl-log.md) · [测试](changes/quote-chart-controls/test-report.md) · [审查](changes/quote-chart-controls/review-report.md) |
| [06 行情页独立评估与批语](../docs/product/02-首版后改进/06-行情页独立评估与批语.md) | 第 1、2、4、5 条已实现待试用。3 整节挂起，6 按续批实现 | [实现](changes/quote-continuity/impl-log.md) · [测试](changes/quote-continuity/test-report.md) · [审查](changes/quote-continuity/review-report.md) · [原始评估](archive/quote-evaluation/) |
| [05 盘面总览](../docs/product/02-首版后改进/05-盘面总览.md) | 原行业总览从「板块统计」进入。首页已由第 08 批替代 | [实现](changes/market-overview/impl-log.md) · [测试](changes/market-overview/test-report.md) · [审查](changes/market-overview/review-report.md) |
| [04 行情读数与个股图表](../docs/product/02-首版后改进/04-行情读数与个股图表.md) | 第 9 条试用后标签紧跟股名，待复验。第 5 条第三步暂缓 | [实现](changes/quote-reading/impl-log.md) · [测试](changes/quote-reading/test-report.md) · [审查](changes/quote-reading/review-report.md) |
| [03 定式分布与页面分工](../docs/product/02-首版后改进/03-定式分布与页面分工.md) | ⑤ 一二级行情、⑨ 四列定式、⑬ 自选池已收到试用反馈，⑪⑭ 暂缓，③⑦ 可续批 | [实现](changes/industry-levels-and-watchlist/impl-log.md) · [测试](changes/industry-levels-and-watchlist/test-report.md) · [审查](changes/industry-levels-and-watchlist/review-report.md) |
| [02 历史加载与行业归类](../docs/product/02-首版后改进/02-历史加载与行业归类.md) | ② 待试用，⑤ 试用未通过，第 03 批已调整 | [测试](changes/yearly-chart-history/test-report.md) · [审查](changes/yearly-chart-history/review-report.md) |
| [01 选股、图表与研究池](../docs/product/02-首版后改进/01-选股、图表与研究池.md) | ①④⑥⑧⑩ 已实现，③⑦ 补说明，待用户试用 | [测试](changes/after-v1-feedback/test-report.md) · [审查](changes/after-v1-feedback/review-report.md) |

⑫ 练习账本留到下个大版本。双屏联动、研究池与机会研究的分工、交易卡与复盘归因是否整合，仍待讨论。
