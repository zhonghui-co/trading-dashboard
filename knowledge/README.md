# 独立仓库里的交易知识

项目根目录是 `trading-dashboard/`。新会话只拿到这个仓库时，先读[当前交接](../dev-crew/resume.md)、[产品文档与分批批语](../docs/product/README.md)和[使用者的交易理念](我交易的势道术法器.md)。再按下面的问题查原课或旧实现。

本目录按**私人学习仓库**整理，包含课程原文、讲义、图例及历史研究。未上传到远端。若以后准备公开代码，应单独准备公开版，先核对课程、文章、旧工具和历史行情的分享范围。旧软件的 [MIT 许可](trending-trade/LICENSE)随源码保留，课程与行情另行管理。

## 按问题找材料

| 要回答的问题 | 从哪里开始 | 怎样使用 |
| --- | --- | --- |
| 这套工具为谁服务，怎样发现机会 | [我交易的势道术法器](我交易的势道术法器.md) · [顺势而为的操作思维](mimo-handoff/记忆/research_archive/mos_trading_philosophy_2_趋势交易操作思维.md) | 优先按当前使用者的批语确定工作顺序。第一篇另存有 [Mimo 留档版](mimo-handoff/记忆/research_archive/mos_trading_philosophy_1_势道术法器.md) |
| 师父在哪一堂课讲过 | [研读索引](course-assets/课程研读索引.md) · [逐场笔记](course-assets/去水笔记/) · [分段逐字稿](course-assets/逐字稿/) · [术语解码](course-assets/术语解码表.md) | 先按日期定位，再核对原话上下文。逐字稿有语音转写误差，遇到只指向画面的讲法，记下待核 |
| 择时、买点、卖点和仓位怎样衔接 | [交易模块图](20260415知行交易系统总结/知行交易模块.png) · [B1 到卖点案例](course-assets/从B1到卖点的课堂案例.md) · [规则卡](rules.json) | 规则卡按阶段索引，有来源日期、定位和人工核对项。变更前回查原课 |
| 同一个指标为何筛出来不同 | [指标整理及选股公式](course-assets/指标整理及选股公式.pdf) · [B1 图例](course-assets/10张图.png) · [旧引擎日线规则](trending-trade/engine/rules.py) · [参数对照](mimo-handoff/师父课程/参数口径对照表.md) · [差异审计](mimo-handoff/师父课程/差异审计.md) | 对照平台、版本、预热、单位和定式资格。B2 的四张图例收在 [course-assets](course-assets/) |
| 为什么多头找正相关，空头找负相关 | [结构相关性原定义](mimo-handoff/记忆/tasks/v3-state-correlation-design.md) · [v4 决策](mimo-handoff/记忆/tasks/v4-design.md) · [N 型算法](mimo-handoff/记忆/tasks/v4-core-algorithm.md) | 旧版讨论用 K 线结构表达同向和逆向。涨跌幅超额、统计相关系数分别列示。旧版确认条件要核对时点，避免利用未来数据 |
| 怎样区分活跃市值和资金流向 | [v6 手册](mimo-handoff/daily-signal-main/handbook.md) · [资金榜设计](mimo-handoff/记忆/tasks/v6-flow.md) · [旧工具说明](trending-trade/README.md) · [历史数据字典](../legacy/README.md) | 量能、活筹、等权股价、大单净额逐个核实日期和分母。两张旧看板以 [v6](mimo-handoff/daily-signal-main/v6.html.txt) 和 [v6-flow](mimo-handoff/daily-signal-main/v6-flow.html.txt) 文本快照保留，用于查设计 |
| 申万以外还用过哪些标签 | [历史主题分类模板](mimo-handoff/记忆/research_archive/classification_prompt_v2.txt) | 保留核对主营、产业主题和分类依据的做法，省去当次股票清单。历史归类不能倒灌到更早的复盘日 |
| 如何了解旧团队的理解 | [课程总纲](mimo-handoff/师父课程/课程体系总纲v2全文版.md) · [待回溯线索](mimo-handoff/师父课程/待回溯线索.md) · [历史投研流程](mimo-handoff/管线/BUSINESS.md) · [时令快照](course-assets/体系时令快照.md) | 旧团队的归纳和当期市场看法都带时代背景。旧部署指引仅作沿革参考 |
| 哪些需求已经定下来 | [原批语](../docs/product/archive/01-首版设计与试用/00-产品功能与读盘逻辑原始批语.md) · [第一轮答复与续批](../docs/product/archive/01-首版设计与试用/01-第一轮答复与续批.md) · [数据架构草案](../dev-crew/changes/independent-market-data/design.md) | 区分用户决定、师父讲法、软件实际算法和待讨论建议。未验收的方案不要写成已上线 |

## 2026-12-13 入库范围

- **跟项目走**　课程资料清单收录 122 个场次，其中 2025-05-31 至 2026-11-11 的 116 场有 116 份分场笔记、293 个逐字稿文件。另有 6 场保留待补记录。原始录制目录名和当时的视频数量在 [录像盘点](recordings.json)，仅供查档。另存两篇交易文章、公式与图例、两份补充文稿、旧版需求、精选 Mimo 方法和设计记录。交易规则、产品批语、DevCrew 交接、工程文档、验证步骤与源码一起维护。
- **共享一份正文**　专业图表的教材和导读在 [workbench/assets](../workbench/assets/)。教材的 411 个历史附件名与本仓库材料按内容摘要逐一匹配，映射见 [readings.json](../workbench/assets/readings.json)。它们对应 116 份笔记、293 个逐字稿、1 份索引、1 份公式 PDF。原图文件名里的英文冒号改为全角，避免 Windows 检出失败。旧教材从下方的本机入口打开。
- **仅作历史参考**　旧版规则代码单独存放，未接入当前计算。早期笔记中的录像、已遗失的截图、旧版教材和临时转写路径可能仍指向原资料目录。用场次 ID 回到仓内原稿。缺少截图时保留疑点。旧 v6 聚合包原已随项目版本管理，未重复复制 Mimo 行情库。
- **留在本机或另行备份**　不带入原始录像、压缩安装包、重复的 Mimo 转写库、OpenClaw 私人记忆、个人账本和成交、行情库、下载缓存、设备配置、密钥、运维日志与旧 Git 目录。忽略规则见 [项目 .gitignore](../.gitignore)。浏览器存储与本机 SQLite 分开备份，Git 无法恢复它们。
- **行情独立维护**　课程库可离线使用。原生行情在本机独立导入、更新与核验，换机需另行准备历史底库，见 [项目说明](../README.md)。

## 单独检出与后续补课

在仓库根目录执行 `python3 dashboard.py`，打开 [课程与规则](http://127.0.0.1:8765/journal#library)、[教材导读](http://127.0.0.1:8765/workbench/assets/course-workflow.html) 或 [完整教材](http://127.0.0.1:8765/workbench/assets/course.html)。无需旧目录、行情权限或上网。不要直接双击教材 HTML，历史附件名由本机服务解析。

1. 新课逐字稿放进 `knowledge/course-assets/逐字稿/YYYYMMDD标题/`，分场笔记放进 `knowledge/course-assets/去水笔记/YYYYMMDD标题.md`，在研读索引补上对应行。只有录像盘点或下载状态改变时才更新 `recordings.json`。
2. 从项目根目录运行 `python3 -B knowledge/build_sources.py`。它只读取仓内目录，检查 [sources.json](sources.json) 的新增场次与缺口。旧教材是固定版本，重命名旧文件时同步更新附件映射。
3. 变更 [rules.json](rules.json) 时记录场次、定位、指标版本和当时可见的数据。遇到口径冲突保留两版适用范围。先检查 [项目交易规范](../dev-crew/specs/trading.md)，再改引擎。
4. 执行 `python3 -B -m unittest discover -s tests -p test_integration.py -k course`。服务启动后会缓存目录，补课后重启即可刷新。
