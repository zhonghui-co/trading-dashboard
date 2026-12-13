# 本机第一版实施记录

2026-12-13。团队任务见[第一版范围](proposal.md)和[分工](design.md)。

- [x] 主开发在 [`app/strength.py`](../../../app/strength.py) 将手选起止日、可选分界日和量能或活筹口径带入同一行情版本。区分逆势上行和回落较少，按行业等权股价比较成分。[`app/terminal_api.py`](../../../app/terminal_api.py) 在建卡时复算条件、分母、名次和两段表现。
- [x] 主开发在 [`ui/strength.js`](../../../ui/strength.js)、[`ui/terminal.js`](../../../ui/terminal.js) 接入行业到个股的两列表格和原图候选范围。范围变动后取消旧候选。保留排序、上下翻股与卡片回看。样本页只通过明确链接开启，不改首页默认读盘。
- [x] durable_research 完成 [`app/workspace.py`](../../../app/workspace.py)、[`ui/workspace.js`](../../../ui/workspace.js) 及研究池写入联动，详见[按日记录与旧站迁入](研究存储.md)。
- [x] release_data 完成 [`market_pipeline/coverage.py`](../../../market_pipeline/coverage.py)、[`market_pipeline/service.py`](../../../market_pipeline/service.py) 等更新路径，主开发接入[行情进度](../../../ui/navigation.js)。见[行情核验](行情核验.md)。
- [x] live_lifecycle 完成 [`ui/desk.js`](../../../ui/desk.js) 交易日推进、计划与已实现风险提示、分段证据和回放，见[交易走读](交易走读.md)。
- [x] 主开发在 [`app/backup.py`](../../../app/backup.py) 及 [`dashboard.py`](../../../dashboard.py) 增加本地 SQLite 在线快照、完整性校验、只向空记录目录恢复。网页仅可同源发起备份。研究库、交易库和决策簿独立备份，行情和凭证不随行。
- [x] 整合隔离账本、历史回放、浏览器和独立目录测试，更新[使用说明](../../../docs/product/archive/01-首版设计与试用/第一版使用手册.md)与[接续记忆](../../resume.md)。当前进度为工程自测，等待用户实际试用。

## 审查后的修正

- [x] `app/backup.py` 预检源库、检查清单完整性与多余写日志，覆盖零字节记录、同名目录、孤立日志和不完整的清单。
- [x] `ui/terminal.js` 回放早期观察时统一由已校验的行情加载流程恢复图窗，缺参数沿用可用设置，行业记录优先定位行业。失效预设排序退回区间涨幅。见 `tests/workspace.browser.cjs`。
