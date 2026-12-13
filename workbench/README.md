# 趋势交易工作台

从统一首页打开「工作台」。页面沿用原项目的总览、今日复盘、定式选股、关注证券、预案与持仓、历史研究及组合复盘。研究用信号确认日和当时可见的日线，预案保存后可登记次日成交或放弃原因。初次使用可先切换为「练习账本」。

## 运行与已有行情

日常从 trading-dashboard 目录使用统一启动器。工作台主页是同一服务的 `/workbench/`。在开发中单独运行子应用时，从 trading-dashboard 执行 `python3 -m workbench.service --port 8765`，浏览器打开 `http://127.0.0.1:8765/workbench/`。Python 需 3.9 或更高版本。单独服务只挂载子应用。

行情与终端共用项目的独立发布版本，默认目录为 `.local/market/`，可通过 `TRADING_MARKET_HOME` 指定独立行情目录。教材和附件从本仓库 [assets/](assets/) 与 [knowledge/](../knowledge/README.md) 加载，脱离行情目录仍可查阅。

## 刷新盘后行情

日常从正式首页查看进度和缺项。首次迁入与凭证配置见 [项目说明](../README.md)。兼容命令 `python3 -m workbench.refresh` 只读展示状态，加 `--apply` 运行独立更新，再加 `--verify-only` 强制复核修订。结果未就绪时写入命令返回 65。

## 账本和日期

账本沿用 `zhixing.eod.books.v1` 和原有备份格式。固定使用同一浏览器、协议、主机名和端口时，原站点账本可从新路径直接读取。以新端口或新浏览器进入前，可在旧站「数据与备份」导出完整备份，再到新站恢复。个人与练习账本相互独立。

`?tab=home|market|scan|watchlist|book|study|portfolio` 可直达相应页面。加 `day=YYYYMMDD` 可以选择快照内的复盘日期。行业比较遵循历史成分和复权口径，官方指数缺数按原工作台的标注呈现。

## 维护与验收

- `assets/` 中的 app、data、domain 和样式为本项目可编辑的源码。domain 负责组合、订单和交易成本等规则。data 读取按版本发布的只读行情。
- `engine/` 保留历史前复权、证券曾用名、历史行业归属、确认日证据与个股比较的查询逻辑。统一首页与子工作台共用 service 的行情版本接口。
- 在 trading-dashboard 运行 `node --test workbench/tests/*.cjs` 及 `python3 -m unittest discover -s workbench/tests -p 'test_*.py'`。固定历史集成用例默认读取同级行情归档，可用 `ZH_FIXTURE_ROOT` 指向其他含同一历史版本的归档。HTTP 用例会短暂打开本机随机端口并自动关闭。

初次整合取自 2026-12-08 的本地 trending-trade 工作副本，包含当时的未提交改进。交易算法的迁移核对保留在测试中，软件沿用本目录的 MIT 许可证。
