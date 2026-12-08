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
---

## 当前版本

用户明确优先从活跃市值挖掘行业与个股。主入口已重建为「机会研究 / 交易卡 / 复盘归因」。上一版作为资料和历史账本保留。市场与行业有新于个股的收盘时，用 v6 聚合档显示该日可知的内容。当前工程验收覆盖实际浏览器和从临时空账本开始的一笔完整练习。

## 恢复顺序

1. 看 specs/trading.md，读用户文章和课程规则。新需求及已实现的范围见 changes/rebuild-trade-lifecycle/。旧版背景见 changes/unify-trading-desk/。
2. 研究代码从 opportunity.py、rotation.py、archive_research.py 和 discovery.py 进入，交易写入见 trade_api.py、lifecycle.py，持仓复核见 riskbook.py。
3. 新首页 desk.html，与之配套的脚本在 ui/。运行 README 的启动与测试命令，测试使用临时 .sqlite3。
4. 复现联合筛选可用 2026-12-07 完整归档、市场不限、行业双口径五日跑赢、个股命中任一课程入场初筛。首次实现时得到 50 个行业、1,442 只该范围的可研究成分、47 只命中。重新发布的归档可能修订结果。

## 待后续有证据时处理

- 取得后续完整课次后重建索引、补证规则，将历史解释与新讲法并列。
- 收到新一期旧管线资金榜后导入，核对两个发布日期在回放中均可访问。累积同日样本来核对两代引擎的活跃市值、行业成员和复权差异。
- 在行情权限可用时，实测上游刷新与申万官方收盘完整性。首次交付验证使用本地已发布数据。
- 由用户实际使用一笔练习预案对照自己的节奏，记录反馈后决定下一项变更。
