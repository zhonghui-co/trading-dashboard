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

用户要求吸收 trending-trade、v6、v6-flow 的操作方式，优先解决从全 A 活跃市值到板块、个股的机会挖掘。用户否定了低密度卡片稿，明确要求券商终端式的紧凑、高数据密度与操作效率。当前 DevCrew 变更为 `plan-chart-workspace`，处于 Plan。三栏桌面终端已供评审。

1. 先打开[可操作的读盘工作台设计稿](changes/plan-chart-workspace/读盘工作台.html)和[完整产品设计](changes/plan-chart-workspace/产品设计.md)。两份材料共同说明哪些动作在当前样本上可体验，哪些属于下一阶段。初次讨论的选项和理由在[产品规划](changes/plan-chart-workspace/proposal.md)。
2. [历史走读与数据验收](changes/plan-chart-workspace/design.md)列出了课堂原段与回放边界。可以在 2025 年 6 月 24 日收盘选择板块、翻个股，保存依据后再看 25 日。另用 2026 年 12 月 8 日检验资金榜上的分歧：通信设备当日大单净额为正、近五日累计为负、当天量能口径活跃市值也回落。观察使用者想再看哪段图、查哪只股票、哪里会改变判断。9 月 3 日课堂逐根看 B1 的例子尚待定位原图标的和交易日期。
3. 后续负责人把走读中观察到的困难、用户取舍、对应课段和数据版本写回本变更，再决定最小实现范围。个人持仓、交易记录和私人的复盘意见仍存本机账本。

保留同目录的样本、样式和脚本，在浏览器打开 HTML 即可离线走读。[桌面实图](changes/plan-chart-workspace/读盘工作台预览.png)取自 6 月 24 日默认界面。隔离 Chrome 已核验键入代码跨行业定位、键盘连续翻股、B1 与广度对照、固定参照、保存和恢复原判断、资金榜排序及跨日缺数。首屏按完整可见的数据行计，排除表头和被遮挡的行。

| 视口 | 旧稿行业／个股 | 新稿行业／个股 | 新稿整页纵向溢出 |
| --- | --- | --- | --- |
| 1366 × 768 | 4／4 | 23／15 | 0 px |
| 1440 × 900 | 4／4 | 28／20 | 0 px |

三个有个股行情的截止日中，半导体、小金属、通信设备已纳入当日在籍且有报价的全部成分。打开这些行业时保留真实涨跌排名，初选优先定位图窗中 K 线与双线完整的股票，手动选择的代码优先。其余行业沿用已明示的代表股。全市场及行业日 K 已与 v6 年包逐根核对，125 行资金榜已对照原发布文件。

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
