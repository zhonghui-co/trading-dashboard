---
agent: 开发
last_updated: 2026-12-13
changes_completed: 0
---

## 项目认知

工作目录为 trading-dashboard。上游行情与课程原稿继续由相邻目录提供，代码在本项目编辑。

## 维护经验

年份包与资金榜按摘要命名。重新导入保留旧发布日。快照日期、信号日、保存日和成交日分别保留。

## 接手入口

资料增量用 knowledge/build_sources.py、legacy/import_archive.py。行情发布命令用 python3 -m workbench.refresh 先预览。

## 交易台重建

当前实现为机会研究与交易卡。行情、轮动、复合条件和交易事件分别位于 opportunity.py、rotation.py、discovery.py、lifecycle.py。旧应用的浏览器持仓单独保留。新的业务日和保存时间分别记录。

## 2026-12-12 行情终端

行业和股票翻页需保留各自排序。异步股票图绑定当天缓存，淘汰时保留主图。行业榜 N 截至复盘日，图上 N 截至光标。板块图比较基准为统计起日。研究组合按业务日、账本和浏览器来源隔离。

## 2026-12-13 原生历史

`terminal_history.py` 用已发布版之前的日历、原生 OHLC 和每年开始前的双 EMA10 状态，行业归属按日查询。注意保留行业不明确但有报价的股票。终端默认 feed=native，已有 API 无参数时仍兼容 v6。复制链接、存观察、建卡与回看时需要保留来源。
