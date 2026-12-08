---
active_changes:
  - name: unify-trading-desk
    mode: standard
    phase: Verify
    plan_confirmed: false
    verify_confirmed: false
    iterate_count: 0
---

## 当前版本

2026-12-08 首次整合。主目录 trading-dashboard。入口为 dashboard.py 和「启动交易工作台.command」。已完成源码整合与工程验收，等待用户在自己的交易流程中体验。当前任务范围来自用户本轮原始委托，单独的方案及最终体验签收尚未发生。

## 恢复顺序

1. 阅读 specs/trading.md 理解用户自己的供需、跟随、止损、放飞、离场。
2. 从 knowledge/rules.json 的来源 ID 回到 sources.json、课程笔记和逐字稿，历史参数随课次核对。
3. 阅读 changes/unify-trading-desk/ 下的 proposal、design、impl-log、test-report、review-report，结合 memory/ 里的角色交接推进。
4. 运行 README 的启动和测试命令。保持 .local/ 真实账本与开发测试隔离。

## 待后续有证据时处理

- 取得后续完整课次后重建索引、补证规则，将历史解释与新讲法并列。
- 收到新一期旧管线资金榜后导入，核对两个发布日期在回放中均可访问。累积同日样本来核对两代引擎的活跃市值、行业成员和复权差异。
- 在行情权限可用时，实测上游刷新与申万官方收盘完整性。首次交付验证使用本地已发布数据。
- 由用户实际使用一笔练习预案对照自己的节奏，记录反馈后决定下一项变更。
