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
    phase: Plan
    plan_confirmed: false
    iterate_count: 0
---

## 当前工作

2026-12-08，用户对已交付的研究首页不满意，希望团队先弄懂旧工具为什么围绕 K 线设计，从交易员的视角规划软件。优先级仍是从全 A 活跃市值到板块、个股的机会挖掘。本轮止于产品规划，DevCrew 变更为 `plan-chart-workspace`，阶段为 Plan，等用户评审。

1. 阅读[产品规划](changes/plan-chart-workspace/proposal.md)，了解收盘后怎样找方向、比较股票、决定是否继续观察。默认从日线开始、沿同一段历史切换标的是团队方案。
2. 阅读[历史走读与数据验收](changes/plan-chart-workspace/design.md)。第一次讨论可以用 2025 年 6 月 24 日收盘，先让使用者自己选板块、解释为什么想翻其中的股票，再揭开下一日。记录他要回看哪一根、想比较谁、哪里会改变判断。9 月 3 日课堂逐根看 B1 的例子尚待定位原图标的和交易日期。
3. 后续负责人把走读中观察到的困难、用户取舍、对应课段和数据版本写回本变更，再决定最小实现范围。个人持仓、交易记录和私人的复盘意见仍存本机账本。

## 已运行的版本

用户明确优先从活跃市值挖掘行业与个股。主入口已重建为「机会研究 / 交易卡 / 复盘归因」。上一版作为资料和历史账本保留。市场与行业有新于个股的收盘时，用 v6 聚合档显示该日可知的内容。当前工程验收覆盖实际浏览器和从临时空账本开始的一笔完整练习。

## 维护已有软件时的入口

1. 看 specs/trading.md，读用户文章和课程规则。新需求及已实现的范围见 changes/rebuild-trade-lifecycle/。旧版背景见 changes/unify-trading-desk/。
2. 研究代码从 opportunity.py、rotation.py、archive_research.py 和 discovery.py 进入，交易写入见 trade_api.py、lifecycle.py，持仓复核见 riskbook.py。
3. 新首页 desk.html，与之配套的脚本在 ui/。运行 README 的启动与测试命令，测试使用临时 .sqlite3。
4. 复现联合筛选可用 2026-12-07 完整归档、市场不限、行业双口径五日跑赢、个股命中任一课程入场初筛。首次实现时得到 50 个行业、1,442 只该范围的可研究成分、47 只命中。重新发布的归档可能修订结果。

## 待后续有证据时处理

- 取得后续完整课次后重建索引、补证规则，将历史解释与新讲法并列。
- 收到新一期旧管线资金榜后导入，核对两个发布日期在回放中均可访问。累积同日样本来核对两代引擎的活跃市值、行业成员和复权差异。
- 在行情权限可用时，实测上游刷新与申万官方收盘完整性。首次交付验证使用本地已发布数据。
- 用上述历史走读检验发现机会的路径，同时记录持仓复核应在何时出现，调整产品规划。
