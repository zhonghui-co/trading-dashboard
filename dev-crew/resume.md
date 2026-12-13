---
active_changes:
  - name: after-v1-feedback
    mode: standard
    phase: Plan
    plan_confirmed: false
    verify_confirmed: false
    progress: "本轮从 v1.0.0 出发收集改进意见，尚无具体条目，版本号未定"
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
---

# 当前工作 · v1.0.0 之后的改进意见

**2026-12-13**　用户对第一版比较满意，准备逐页提改进意见。本轮唯一新任务是 [after-v1-feedback](changes/after-v1-feedback/proposal.md)，阶段为 Plan。下一步接收第一条反馈。用户可以直接在聊天中说，也可以在[新一轮改进意见](../新一轮改进意见.md)里批注。不预定功能、优先级或版本号。

## 接手顺序

1. 先读[项目长期记忆](memory/pjm.md)、[交易规范](specs/trading.md)和[已知缺口](blockers.md)，再按任务查产品、架构、开发、测试和审查的[角色记忆](memory/)。
2. 对照[第一版手册](../docs/product/第一版使用手册.md)和正式页面，确认用户卡在哪一步。保留批语原文，将当前行为、期待的变化和复测方法记入[本轮提案](changes/after-v1-feedback/proposal.md)。口头反馈无需用户再抄一遍。
3. 在项目根目录执行 `./crew status`。七项旧工作保留在 Verify 以便追溯，不是新一轮待办。用户认可这一版本作为起点，七项未单独补签。新需求只对照 `./crew checkpoint after-v1-feedback`，未定的计划不推进设计。
4. 启动用 `python3 dashboard.py --open`。改正式入口 `ui/terminal.html` 及相关业务代码。完整验证命令见[开发与接手](../README.md#开发与接手)。改动完成后同步对应记录与此处进度。

## 版本和证据

| 维度 | 本轮起点 |
| --- | --- |
| 应用 | 本地标签 `v1.0.0`，提交 `e1878ed`。截至 2026-12-13 未配置远端，未推送 GitHub。保留标签、原批语与七项工程记录。 |
| 行情 | 发版时为 `20261211-3edaf725`。12 月 3 日至 11 日七个交易日通过核验。实际当前版本以 `python3 -B -m market_pipeline status` 为准。 |
| 早期报告与后续核验 | [第一版实测](changes/first-daily-release/test-report.md)记录过缺数拦截。其后[官方收盘与全量核对](changes/independent-market-data/官方收盘与全量核对.md)补齐近期数据并完成 143 项常规测试。两次结果对应不同时间。 |
| 独立研究 | 朋友的策略验证已交给另一个会话和独立仓库。主项目不接续该任务，不混入策略代码、报告或交易规则。 |
