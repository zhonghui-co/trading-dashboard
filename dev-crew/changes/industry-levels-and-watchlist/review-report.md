---
change: industry-levels-and-watchlist
verdict: approve
---

# 第 03 批 · 行业行情与自选池审查

2026-12-13　对照[需求](proposal.md)、[设计](design.md)和[实现记录](impl-log.md)检查 ⑤⑨⑬。发现三处问题，修复后的代码已复核。用户尚未验收。

## 审查发现

| 场景 | 影响 | 修复与复查 |
| --- | --- | --- |
| 历史 ST 个股从研究表单恢复到自选 | 直接加星已受限制，「研究 / 事件」表单仍可新增或恢复同一条自选记录 | [研究池](../../../ui/research-pool.js)的表单和星标共用 `watchlistIssue`。只对新增、恢复自选核查复盘日的报价和简称，保留旧记录与研究依据。 [自选回归](../../../tests/watchlist.browser.cjs)用 2025-06-24 的 300175.SZ 核对待核、移出及表单拦截。 |
| 按 B2、单针或首砖排序 | 排序读命中家数，行号却读了不存在的字段，导致有数的行业也显示横线 | [行业榜](../../../ui/terminal.js)排序与行号共用 `industryValue`。[行业回归](../../../tests/industry-levels.browser.cjs)逐列核对第一名、正反排序、点击数字后的代码集合与键盘翻股。 |
| 从一级建卡后点顶部返回行情 | 原证据回放保留一级，普通返回链接仍可能切回二级 | 新建与关联卡片共用 `cardURL` 传递一级参数。[交易卡](../../../ui/desk.js)的原图回放独立取冻结证据。行业回归已加入普通返回地址、原图回放和关联卡片地址的检查。 |

## 证据与边界

- [行业序列](../../../app/terminal_history.py)按层级和版本隔离缓存，[快照和区间](../../../app/terminal_data.py)使用复盘日成分，[历史拼接](../../../ui/terminal-history.js)检查日期、层级、行业和版本。[建卡](../../../app/trade_api.py)由服务端重读证据，拒绝把独立二级联合筛选写入一级卡。
- [自选池](../../../ui/watchlist.js)按账本和业务日读取原「自选」组合，仅列个股。切换选中股后旧日线响应无法覆盖当前预览。独立「机会研究」与 v6 旧档保留二级，双屏同步尚未实施。
- 审查员独立执行 `node --test tests/navigation.test.cjs tests/research-pool.test.cjs tests/terminal-history.test.cjs`，8 项通过。浏览器联测由开发团队用隔离三库执行，详见[测试报告](test-report.md)。审查未连接用户服务或写入用户账本。
