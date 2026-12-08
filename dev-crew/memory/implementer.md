---
agent: 开发
last_updated: 2026-12-08
changes_completed: 0
---

## 项目认知

工作目录为 trading-dashboard。上游行情与课程原稿继续由相邻目录提供，代码在本项目编辑。

## 维护经验

年份包与资金榜按摘要命名。重新导入保留旧发布日。快照日期、信号日、保存日和成交日分别保留。

## 接手入口

资料增量用 knowledge/build_sources.py、legacy/import_archive.py。行情发布命令用 python3 -m workbench.refresh 先预览。
