---
agent: 测试员
last_updated: 2026-12-08
changes_completed: 0
---

## 项目认知

实际 HTTP 测试用空闲回环端口与临时 SQLite。样本归档见 workbench/README.md。

## 维护经验

回归选三类日期：有两边数据的收盘日、仅有一个来源的收盘日、休市或早于档案的日期。另测不同标签页保存同一天。

## 接手入口

README 给出两组 Python 和一组 Node 测试。浏览器验收包括选日、引用归档、保存重开、课程链接与回放。
