# 接手续读

**当前轮次**　本地 Git 标签 `v1.0.0` 是用户认可的改进起点。截至 2026-12-13，`trading-dashboard` 未配置远端，也未推送到 GitHub。先读[交接状态](dev-crew/resume.md)、[项目长期记忆](dev-crew/memory/pjm.md)和[已知缺口](dev-crew/blockers.md)。本轮在[新一轮改进意见](新一轮改进意见.md)或聊天里逐页收集反馈，统一整理到[本轮提案](dev-crew/changes/after-v1-feedback/proposal.md)。不把旧讨论自动列入本轮，不将版本整体认可替代逐项验收。朋友的策略复现已在独立仓库与会话维护。

本目录是交易工具的维护主项目。用户明确首要目标是沿活跃市值找到板块方向，再挖掘个股机会。用户对上一版的反馈是先理解师父怎样看 K 线、交易员实际怎样发现机会，再吸收 trending-trade、v6、v6-flow 的设计。正式首页是 ui/terminal.html，使用 dashboard.py 启动。对照第一版可查[第一版实测](dev-crew/changes/first-daily-release/test-report.md)、[本机使用说明](docs/product/第一版使用手册.md)、[第一版试用与批语](第一版试用与批语.md)和[终端实测](dev-crew/changes/terminal-navigation/test-report.md)。/desk 保留联合筛选和交易卡。dev-crew 内的离线样稿用于对照，后续修改正式入口和 ui/。

先查 [独立仓库知识导航](knowledge/README.md) 和 [第三轮答复与导航样稿](docs/product/产品功能与读盘逻辑（第三轮答复）.md)。课程、公式、旧系统的设计依据从本仓库查找，新业务在 app/，行情独立运行于 market_pipeline/，旧仓库仅用于首次迁入。按用户要求保留数据正确性、完整性和实时性优先级，更新未通过时继续展示上一已核验交易日和获取进度。无核验通过日期时，旧档回放明确标注未核验。详见 [行情实现记录](dev-crew/changes/independent-market-data/impl-log.md)。

团队协议见 INSTRUCTIONS.md。按任务查阅 dev-crew/memory/ 下的角色记忆、dev-crew/specs/trading.md 和相应变更的验收记录。把有来源的课程讲法、用户决定和团队提案分别记清，并保留可复现的历史样本。

用户是学习趋势交易的新手，明确要求券商行情终端的紧凑程度、数据密度和操作效率。桌面首屏要同时容纳足够多的行业行、个股行和联动 K 线。写判断和查口径按需打开。改动布局时在常见笔记本窗口实测可见行数、整页滚动和键盘连续翻股。界面要能回答每个读数的日期、单位、来源和它支持哪一步判断。变更公式先对照 knowledge/rules.json、逐字稿及现有引擎。带日期的入口只显示当时可知的证据，遇到缺口应保留缺口。

本地行情更新由已有管线负责。用临时行情与隔离账本做测试。终端研究记录、交易卡和决策簿分别使用本机 SQLite。旧专业图表持仓仍在原浏览器站点。浏览器自动化需隔离交易、日记与研究三库，勿向用户实际服务写入测试记录。项目记忆只存规则与决策，不收录个人交易、连接凭据或私有工作目录配置。检索旧库请限定到已知材料文件。用 README 的命令在项目根目录验收。
