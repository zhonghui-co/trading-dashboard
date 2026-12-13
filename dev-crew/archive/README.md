# 工程档案

[当前交接](../resume.md) · [产品档案](../../docs/product/archive/README.md) · [正式用户手册](../../docs/product/用户手册.md)

## 2026-12-14　正式发布验证

| 变更 | 归档依据 | 证据 |
| --- | --- | --- |
| [release-110](release-110/发布说明.md) | Standard。用户确认本次发布验证，Verify 检查通过。已执行 `./crew release release-110` | [需求](release-110/proposal.md) · [设计](release-110/design.md) · [实现](release-110/impl-log.md) · [测试](release-110/test-report.md) · [审查](release-110/review-report.md) |

> 只确认 v1.1.0 的发布验证并归档该项

本地标签 `v1.1.0` 指向 `c873a36`。确认范围为该次交付的 194 项常规测试、13 组浏览器回归和独立复核。其他变更保留各自的确认状态。第 08 批仍可补充[试用批语](../../docs/product/02-首版后改进/08-总览与疑似买点.md)。

## 原型与参考材料

| 材料 | 归档方式 |
| --- | --- |
| [第 08 批第三稿](overview-stock-chart/README.md) | `overview-stock-chart` 为 Prototype。[三项实现](overview-stock-chart/impl-log.md)均完成，Execute 检查通过。按原型流程单独归档，无 Verify 阶段。 |
| [第 08 批第二稿](overview-candidates/README.md) | 离线试用样本及两稿共用的计算脚本。归属 [review-workspace](../changes/review-workspace/proposal.md)，该变更仍待确认。 |
| [第 06 批独立评估](quote-evaluation/) | [产品经理](quote-evaluation/产品经理独立评估.md)、[设计师](quote-evaluation/设计师独立评估.md)与[交互复核](quote-evaluation/联动与口径复核.md)的原始附件。关联[试用批语](../../docs/product/02-首版后改进/06-行情页独立评估与批语.md)。 |

后两项是未登记为独立变更的资料目录。移动资料不产生验收记录，也不计入角色完成数。两份离线稿使用同一份行情样本，重建命令见各自说明。

**迁移后复测**　两稿在隔离目录用 `20261211-3edaf725` 重建。6 项数据用例通过，两套断网浏览器测试均覆盖四档窗口。2026 年 12 月 11 日样本均复现今日 125 只、待确认 275 只、重合 51 只、合并 349 只。
