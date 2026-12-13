# 板块0AMV统一应用 — 规划文档

_创建: 2026-08-11 00:22 | 状态: 等待产品设计Agent → 写文档 → 实现 → agent测试 → 汇报_

## MOS 指示

1. 合并现有0AMV页面 + 板块0AMV对比 → 一个统一应用
2. 全功能（不逐个问要不要）
3. 流程：文档 → 实现 → agent测试 → 汇报
4. 更新MEMORY.md（这个idea可能更新策略）

## 已完成组件

| 组件 | 文件 | 状态 |
|------|------|------|
| 全A 0AMV K线页 | pages/0amv.html | ✅ 已有 |
| 板块0AMV对比页 | pages/sector-0amv.html | ✅ 已部署 |
| 数据JSON | daily/sector-compare.json | ✅ |
| 管线脚本 | scripts/compute_sector_0amv.py | ✅ |
| 信号表 | sector_signal (DB) | ✅ |
| 数据底座 | sw_sector_0amv, sw_member, stock_free_share | ✅ |

## 等待

- [ ] 产品设计 Agent 报告
- [ ] 投研方法论 ✅ (已记录)
- [ ] 技术架构 ✅ (已记录)

## 待做

- [ ] 写完整功能文档
- [ ] 实现统一应用
- [ ] agent交叉测试
- [ ] 更新MEMORY.md策略章节
- [ ] 汇报MOS
