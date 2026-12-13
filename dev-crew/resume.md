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
    progress: "正式行情终端和交易卡图证已通过工程回归，待实际使用反馈"
    iterate_count: 0
---

## 当前工作

用户优先挖掘全 A 活跃市值 → 板块 → 个股机会，要求券商式高数据密度、紧凑和键盘连续操作。2026-12-13 正式终端已默认直读 trending-trade 原生历史。正式入口为 `python3 dashboard.py --open`，`/` 服务 `terminal.html`。旧研究台、交易卡、复盘在 `/desk`。不再把离线样稿当成主版本。

1. 先看[实测画面](changes/plan-chart-workspace/原生历史实测.png)、[验收记录](changes/plan-chart-workspace/test-report.md)和[实现记录](changes/plan-chart-workspace/impl-log.md)。沿用 [课堂与技术依据](changes/plan-chart-workspace/design.md)。用户未亲自确认验收，勿替用户填写交易观察。
2. 行情从 `terminal_data.py`、`terminal_history.py` 和 `terminal_api.py` 开始，图表在 `ui/charts.js`，榜单、时间和键盘在 `ui/terminal.js`，研究组合在 `ui/research-pool.js`。交易卡由 `trade_api.py`、`lifecycle.py`、`riskbook.py` 和 `ui/desk.js` 处理。数据与测试见 [README](../README.md)。
3. 回放 2025-06-24，选 6 月 20 日至 24 日，半导体与小金属对照。用 6 月 25 日测试十字线回到 24 日仍显示空。2026-12-08 仅聚合，个股归档到 12 月 7 日。原生模式随本机已发布的 8,779 个交易日，起自 1990-12-19，最新日 131 个二级行业、5,221 只有报价。v6 模式独立使用 125 行业包。旧版 6 月对照样本请明确用 feed=v6。两种口径不拼接，来源和归档版本跟随交易卡。
4. 原交付历史见 changes/rebuild-trade-lifecycle/ 与 changes/unify-trading-desk/。研究、自选与图上观察保存在浏览器，交易卡及成交在同机 SQLite。维护记忆只保留方法和公用样本。

## 待后续有证据时处理

- 取得后续完整课次后重建索引、补证规则，将历史解释与新讲法并列。
- 收到新一期旧管线资金榜后导入，核对两个发布日期在回放中均可访问。累积同日样本来核对两代引擎的活跃市值、行业成员和复权差异。
- 在行情权限可用时，实测上游刷新与申万官方收盘完整性。首次交付验证使用本地已发布数据。
- 用上述历史走读检验发现机会的路径，同时记录持仓复核应在何时出现，调整产品规划。
