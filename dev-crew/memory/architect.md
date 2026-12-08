---
agent: 架构师
last_updated: 2026-12-08
changes_completed: 0
---

## 项目认知

统一站点由 dashboard.py 同源挂载，workbench/ 保留原引擎、API 与浏览器存储键。legacy/ 通过带日期的只读年度包归档。

## 维护经验

重定向到新端口会影响浏览器账本。测试从真实入口带日期进入，不能静默回退到未来交易日。

## 接手入口

决策簿使用追加式 SQLite 与乐观版本检查。本地课程按清单逐个文件提供，用 /desk/source 查证。
