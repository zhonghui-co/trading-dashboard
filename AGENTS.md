# 接手续读

**当前轮次**　当前本地版本为 [v1.1.0](dev-crew/archive/release-110/发布说明.md)，`v1.0.0` 为改进前的对照。2026-12-13 第 03 批交接时，本机已配置 Git 远端。本轮仅在本机修改，未推送。先读[交接状态](dev-crew/resume.md)、[项目长期记忆](dev-crew/memory/pjm.md)和[已知缺口](dev-crew/blockers.md)。从[产品文档](docs/product/README.md)找到当前批次，结合聊天逐项处理批语。新稿放入对应阶段并按批次顺序编号，沿用原反馈编号。已结束的产品阶段连同批语原文按批次移入[产品档案](docs/product/archive/README.md)。工程工作在 `dev-crew/changes/` 进行，完成后按流程转入[工程档案](dev-crew/archive/README.md)。不把旧讨论自动列入本轮，不将版本整体认可替代逐项验收。朋友的策略复现已在独立仓库与会话维护。

本目录是交易工具的维护主项目。用户明确首要目标是沿活跃市值找到板块方向，再挖掘个股机会。用户对上一版的反馈是先理解师父怎样看 K 线、交易员实际怎样发现机会，再吸收 trending-trade、v6、v6-flow 的设计。正式入口是 ui/terminal.html，使用 dashboard.py 启动。第 08 批后正式首页为左侧个股、右侧日 K 和多副图。保留核验状态。第 05 批的行业总览从「板块统计」进入，带标的链接直达行情。操作步骤见[用户手册](docs/product/用户手册.md)。对照第一版可查[第一版实测](dev-crew/changes/first-daily-release/test-report.md)、[第一版试用与批语](docs/product/archive/01-首版设计与试用/04-第一版试用与批语.md)和[终端实测](dev-crew/changes/terminal-navigation/test-report.md)。/desk 保留联合筛选和交易卡。dev-crew 内的离线样稿用于对照，后续修改正式入口和 ui/。

先查 [独立仓库知识导航](knowledge/README.md) 和 [第三轮答复与导航样稿](docs/product/archive/01-首版设计与试用/03-第三轮答复与导航样稿.md)。课程、公式、旧系统的设计依据从本仓库查找，新业务在 app/，行情独立运行于 market_pipeline/，旧仓库仅用于首次迁入。按用户要求保留数据正确性、完整性和实时性优先级，更新未通过时继续展示上一已核验交易日和获取进度。无核验通过日期时，旧档回放明确标注未核验。详见 [行情实现记录](dev-crew/changes/independent-market-data/impl-log.md)。

团队协议见 INSTRUCTIONS.md。按任务查阅 dev-crew/memory/ 下的角色记忆、dev-crew/specs/trading.md 和相应变更的验收记录。把有来源的课程讲法、用户决定和团队提案分别记清，并保留可复现的历史样本。

发布前对照 VERSION、README、[用户手册](docs/product/用户手册.md)和[产品索引](docs/product/README.md)，核对默认首页、数据口径和试用入口。同步交接状态和受影响的角色记忆，检查旧结论是否仍被写成现状。发布后用 Git 核实标签和提交，区分本地发布、远端推送和用户验收。

按 INSTRUCTIONS.md 核对变更模式、阶段和该项的确认记录。每次只对目标变更运行 `./crew checkpoint <name>` 与 `./crew release <name>`。归档后同步交接正文、经验和引用，检查样稿仍能离线复现。纯评估材料或附件不在 `changes/` 下单独建目录。

用户是学习趋势交易的新手，明确要求券商行情终端的紧凑程度、数据密度和操作效率。桌面首屏要同时容纳足够多的行业行、个股行和联动 K 线。写判断和查口径按需打开。改动布局时在常见笔记本窗口实测可见行数、整页滚动和键盘连续翻股。界面要能回答每个读数的日期、单位、来源和它支持哪一步判断。变更公式先对照 knowledge/rules.json、逐字稿及现有引擎。带日期的入口只显示当时可知的证据，遇到缺口应保留缺口。

本地行情更新由已有管线负责。用临时行情与隔离账本做测试。终端研究记录、交易卡和决策簿分别使用本机 SQLite。旧专业图表持仓仍在原浏览器站点。浏览器自动化需隔离交易、日记与研究三库，勿向用户实际服务写入测试记录。项目记忆只存规则与决策，不收录个人交易、连接凭据或私有工作目录配置。检索旧库请限定到已知材料文件。用 README 的命令在项目根目录验收。
