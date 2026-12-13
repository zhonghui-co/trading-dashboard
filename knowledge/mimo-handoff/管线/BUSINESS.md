# Daily-Signal 投研管线 — 业务全景

> **项目定位：** 十五五规划方向全产业链的 A 股自动化投研管线
> **用户：** MOS（个人投资者）
> **最后更新：** 2026-05-20

---

## 一、我们在做什么

**一句话：** 用两条自动化管线覆盖十五五规划全部方向的 A 股标的，每天扫描新闻/价格/量能/板块轮动变化，发现投资信号并追踪其演变。

**两条管线，一横一纵：**

| 管线 | 定位 | 标的数 | 分析深度 | 方向数 |
|------|------|--------|---------|--------|
| **trending-china** | 广度：十五五全方向板块轮动 | 1,186 | 板块级别（涨跌/量能/轮动排名） | 10 |
| **daily-signal** | 深度：半导体+机器人信号管线 | 742 | 标级别（Scanner→Analyst→传导链） | 3 条链 |

**trending-china 告诉你"哪儿在动"，daily-signal 告诉你"为什么动、能持续多久"。**

---

## 二、投资框架：从十五五到标的

### 2.1 覆盖方向全景

```mermaid
graph TB
    subgraph 十五五["十五五规划（2026年3月）"]
        direction TB
        A1["专栏3：新产业新赛道<br/>集成电路/具身智能/商业航天/低空经济<br/>生物制造/新型电池/国产大飞机<br/>氢能/脑机接口/高端医疗器械"]
        A2["专栏2：产业基础再造<br/>高端新材料/基础零部件<br/>工业软件/工业母机"]
        A3["专栏5：新型能源体系<br/>光伏/风电/核电/储能"]
        A4["专栏7：新型基础设施<br/>算力网/卫星互联网/6G"]
        A5["专栏8：前沿技术攻关<br/>AI芯片/量子/核聚变/创新药"]
    end
    
    subgraph trending["trending-china 管线 — 广度覆盖"]
        T1["10个方向<br/>1186只标的<br/>板块轮动+异动+量价"]
    end
    
    subgraph daily["daily-signal 管线 — 深度分析"]
        D1["半导体深度<br/>742只 → 20板块 → 3需求链<br/>Scanner→Analyst→传导链"]
    end
    
    十五五 --> trending
    十五五 --> daily
    trending --->|"板块热度信号<br/>→ 深度验证"| daily
```

### 2.2 三条需求链（daily-signal 核心框架）

```mermaid
graph LR
    subgraph 链一["链一 · 国产替代（政策推）"]
        C1A["制裁升级"] --> C1B["设备出口管制"]
        C1C["十五五KPI"] --> C1D["国产化率目标"]
        C1B --> C1E["设备/材料/晶圆制造"]
        C1D --> C1E
    end
    
    subgraph 链二["链二 · AI算力（市场拉）"]
        C2A["全球AI CAPEX"] --> C2B["GPU出货量"]
        C2C["先进封装产能"] --> C2D["CoWoS利用率"]
        C2B --> C2E["AI芯片/存储/光电"]
        C2D --> C2E
    end
    
    subgraph 链三["链三 · 具身智能（新赛道）"]
        C3A["杭州立法"] --> C3C["精密传动/结构件/传感器"]
        C3B["产业链订单"] --> C3C
    end
    
    链一 --> 共振["双链共振<br/>先进封装 / CXMT存储 / 光刻"]
    链二 --> 共振
```

### 2.3 十五五 → 标的映射（classify.json）

742 只标的按以下维度标注：
- `theme_category`：20 个板块
- `sub_theme`：505 个子分类
- `fifteen_five`：十五五专栏+受益级别（直接受益 127 / 间接受益 76 / 无关联 539）
- `driver` / `sustainability` / `risk_note`：投资逻辑归因
- `chain_sub` / `chain_ai` / `chain_robot`：逻辑链标记

---

## 三、管线全景

### 3.1 数据流总览

```mermaid
graph TB
    subgraph sources["数据源"]
        RH["ReadHub API<br/>新闻聚合"]
        BV["Brave Search<br/>网页搜索"]
        TS["Tushare Pro<br/>行情+财务"]
    end
    
    subgraph trending_c["trending-china 管线（广度）"]
        FN["fetch-news.py<br/>每小时06-22<br/>10方向新闻"]
        FD["fetch-daily.py<br/>每日16:30<br/>日线采集→market.db"]
        DA["detect-anomalies.py<br/>异动检测"]
        AV["analyze-volume.py<br/>量价分析"]
        AR["analyze-rotation.py<br/>板块轮动"]
        GP_t["generate-page.py<br/>板块仪表盘"]
    end
    
    subgraph daily_c["daily-signal 管线（深度）"]
        RS["readhub-scraper.py<br/>每小时05-22"]
        SC["Scanner Agent<br/>10:30/16:30/22:30<br/>信号发现+链分类"]
        AN["Analyst Agent<br/>11:00/17:00/23:00<br/>三问+传导链+告警"]
        PL["pool.py<br/>每日16:30<br/>日线更新+归因"]
        VA["volume-analyzer.py<br/>每日16:40<br/>量价关系分类"]
        WK["weekly-kdj-scanner.py<br/>每日16:35<br/>周线KDJ超卖"]
        TH["compute-theme-returns.py<br/>每日16:45<br/>85组主题收益"]
        GP_d["generate-page.py<br/>每日23:30<br/>HTML日报+GitHub Pages"]
    end
    
    subgraph archive["研究归档"]
        ARC["research_archive/<br/>classify.json<br/>深度归因分析"]
    end
    
    RH --> FN
    RH --> RS
    BV --> SC
    TS --> FD
    TS --> PL
    TS --> TH
    
    RS --> SC
    SC --> AN
    PL --> AN
    AN --> GP_d
    PL --> VA
    PL --> WK
    VA --> GP_d
    WK --> GP_d
    TH --> GP_d
    
    FD --> DA
    DA --> AV
    DA --> AR
    AV --> GP_t
    AR --> GP_t
    
    GP_t -->|"shutil.copy2"| DEPLOY["GitHub Pages<br/>daily-signal/trending-china/"]
    GP_d -->|"git push"| DEPLOY
```

### 3.2 产出物清单

| 管线 | 产出 | 路径 | 频率 | 用途 |
|------|------|------|------|------|
| trending-china | `pool-YYYYMMDD.json` | trending-china/daily/ | 每日 | 板块池当日涨跌 |
| trending-china | `rotation-YYYYMMDD.json` | trending-china/daily/ | 每日 | 板块轮动排名+强度 |
| trending-china | `volume-YYYYMMDD.json` | trending-china/daily/ | 每日 | 全池量价分析 |
| trending-china | `index.html` | trending-china/daily/ | 每日 | 板块仪表盘 |
| trending-china | `news/` | trending-china/news/ | 每小时 | 10方向新闻 |
| daily-signal | `scanner-YYYY-MM-DD.json` | pipeline/daily/ | 3次/日 | 信号清单 |
| daily-signal | `analyst-YYYY-MM-DD.json` | pipeline/daily/ | 3次/日 | 深析+告警 |
| daily-signal | `volume-YYYY-MM-DD.json` | pipeline/daily/ | 每日 | 量价关系 |
| daily-signal | `weekly-kdj.json` | pipeline/daily/ | 每日(覆盖) | 周线超卖标的 |
| daily-signal | `theme-returns-YYYYMMDD.json` | pipeline/daily/ | 每日 | 主题日收益 |
| daily-signal | `YYYY-MM-DD.html` | _gh-pages-repo/ | 每日 | 静态日报 |
| daily-signal | `index.html` | _gh-pages-repo/ | 每日 | Vue SPA 主页 |
| daily-signal | `stocks/*.html` | _gh-pages-repo/stocks/ | 每日 | 个股详情页 |
| 研究 | `classify.json` | research_archive/ | 手动 | 742只分类体系 |
| 研究 | `attribution_*.md` | research_archive/ | 按需 | 深度归因分析 |

---

## 四、组件详解

### 4.1 trending-china：板块广度管线

**定位：** 十五五 10 个方向的板块级别监控，回答"现在什么方向在动？"

**池子：** 1,186 只（从 10 个方向池子 JSON 加载后去重）

| 方向 | 标的数 | 说明 |
|------|--------|------|
| 集成电路 | 194 | 全半导体产业链 |
| 新能源 | 258 | 光伏/风电/储能/电池 |
| 核电 | 193 | 核电全链 |
| 高端医疗器械 | 189 | CT/MRI/手术机器人 |
| 创新药与生物医药 | 177 | 创新药/生物医药 |
| 高端装备与工业母机 | 177 | 数控机床/轴承/液压 |
| 新材料 | 161 | 高温合金/碳纤维/超纯金属 |
| 商业航天与低空经济 | 131 | 卫星/火箭/eVTOL |
| 机器人 | 118 | 精密传动/传感器/整机 |
| AI算力 | 91 | AI芯片/光通信/算力基建 |

**管线流程（每日 16:30 串行执行）：**
1. `fetch-daily.py` → 从 Tushare 拉日线存 market.db（1,186 只，~60K 条/天）
2. `detect-anomalies.py` → 检测涨跌幅异动（>5%或量比>3x）
3. `analyze-volume.py` → 全池量价分析
4. `analyze-rotation.py` → 10 方向板块强度排名
5. `generate-page.py` → 生成板块仪表盘 HTML

**新闻管线（每小时 06:00-22:00）：**
- `fetch-news.py` → 爬取 10 个方向的新闻

### 4.2 daily-signal：半导体+机器人深度管线

**定位：** 对半导体和机器人方向做标级别的信号发现→验证→传导链→标的映射，回答"这个变化意味着什么？"

**池子：** 742 只（classify.json），其中 127 只十五五直接受益

**信号管线（3 轮/日）：**

```mermaid
graph LR
    subgraph 发现["发现层"]
        RH2["ReadHub 新闻<br/>~85条/窗口"] --> |"91.8%过滤"| SC2["Scanner<br/>7条信号<br/>链分类+优先级"]
    end
    
    subgraph 验证["验证层"]
        SC2 --> AN2["Analyst<br/>三问框架<br/>变量/量级/持续性<br/>传导链+置信度<br/>定价程度+生命周期<br/>资金面评估"]
        PL2["Pool异动<br/>502条/日"] --> AN2
    end
    
    subgraph 追踪["追踪层"]
        AN2 --> |"涉及的ticker"| TH2["Thesis Tracker<br/>投资逻辑追踪"]
        AN2 --> |"归因匹配"| AT2["异动归因表"]
    end
    
    subgraph 决策["决策层"]
        AN2 --> AL2["告警系统<br/>72条活跃"]
        WK2["周线KDJ<br/>J<15买入参考"]
        VA2["量价分析<br/>bullish/distribution/背离"]
    end
```

**核心产出字段（Analyst 每条信号）：**

| 字段 | 说明 | 示例 |
|------|------|------|
| `the_three_questions` | 变量/量级/持续性 | "YMTC IPO辅导→存储双核→5年级别" |
| `conduction_chain` | 传导链+tickers | 设备→材料→设计→封测 |
| `confidence` | 🟢已确认/🟡推断/🔴猜测 | 多源交叉验证=🟢 |
| `lifecycle` | 🌱初现/📊建仓/🔥共识/💨完毕 | "emerging<6h，0券商跟进" |
| `priced_in` | 定价程度 | "not_priced，48-72h窗口" |
| `capital_backing` | 资金面覆盖 | "strong(大基金+ETF双覆盖)" |
| `divergences` | 背离信号 | "佰维-5.34%→存储模组受损" |
| `scanner_correction` | Scanner纠错 | "CPO lifecyle从24h→12h" |

### 4.3 辅助管线

| 组件 | 频率 | 功能 |
|------|------|------|
| Archivist 周复盘 | 周六 00:00 | 本周信号验证+因子校准+错误模式学习 |
| 公告抓取 | 工作日 20:00 | 持仓标的公告 |
| 招标信息 | 周一 12:00 | 半导体/机器人招标 |
| 相关性计算 | 17:30 | 标的间相关矩阵 |
| 估值框架 | 18:00 | 估值分位更新 |
| 新股日历 | 每日 04:00 | IPO日历 |

### 4.4 research_archive：研究资产

| 文件 | 说明 |
|------|------|
| `classify.json` (427KB) | 742 只标的完整分类（板块/子主题/十五五/投资逻辑） |
| `classification_prompt*.txt` | AI 分类标注的提示词模板 |
| `attribution_*.md` | 2026-05-16 全市场 228 只涨幅>40% 标的的归因分析（6 篇，1353 行） |
| `stocks_40pct_gainer*.json` | 归因分析的原始数据 |
| `stocks_compact*.tsv` | 精简数据 |

---

## 五、数据存储

### 5.1 数据库

| 数据库 | 位置 | 大小 | 内容 |
|--------|------|------|------|
| `pool.db` | pipeline/ | 160MB | 742只元数据+117万条日线(2020-2026)+异动+除权 |
| `market.db` | trending-china/data/ | ~50MB | 1,186只日线(2026.2-至今) |

### 5.2 每日 JSON 产出

| 文件 | 平均大小 | 生成者 | 保留策略 |
|------|---------|--------|---------|
| `pool-YYYYMMDD.json` | 250KB | trending-china fetch-daily | 无限制 |
| `rotation-YYYYMMDD.json` | 5KB | trending-china analyze-rotation | 无限制 |
| `volume-YYYYMMDD.json` | 300KB | trending-china analyze-volume | 无限制 |
| `scanner-YYYY-MM-DD.json` | 12KB | Scanner Agent | 无限制 |
| `analyst-YYYY-MM-DD.json` | 43KB | Analyst Agent | 无限制 |
| `volume-YYYY-MM-DD.json` | 200KB | daily-signal volume-analyzer | 无限制 |
| `weekly-kdj.json` | 154B | weekly-kdj-scanner | 单文件覆盖 |
| `theme-returns-YYYYMMDD.json` | 66KB | compute-theme-returns | 无限制 |

---

## 六、定时任务总览

```mermaid
gantt
    title 每日任务时间线
    dateFormat HH:mm
    axisFormat %H:%M
    
    section trending-china
    fetch-news (每小时)     :active, 06:00, 16h
    fetch-daily            :16:30, 10min
    detect-anomalies       :16:40, 1min
    analyze-volume         :16:41, 3min
    analyze-rotation       :16:44, 2min
    generate-page (trend)  :16:46, 1min
    
    section daily-signal
    readhub-scraper (每时)  :active, 05:00, 17h
    Scanner (3次)          :crit, 10:30, 5min
    Analyst (3次)          :crit, 11:00, 10min
    pool.py                :16:30, 7min
    weekly-kdj-scanner     :16:35, 1min
    volume-analyzer        :16:40, 2min
    compute-theme-returns  :16:45, 4min
    generate-theme-page    :16:50, 1min
    Scanner (2)            :crit, 16:30, 5min
    Analyst (2)            :crit, 17:00, 10min
    announcements          :20:00, 5min
    Scanner (3)            :crit, 22:30, 5min
    Analyst (3)            :crit, 23:00, 10min
    generate-page          :23:30, 10min
    
    section 辅助
    xinpi                  :04:00, 1min
    correlation            :17:30, 2min
    valuation              :18:00, 2min
```

---

## 七、网站部署

### 7.1 GitHub Pages 结构

```
https://zhonghui-co.github.io/daily-signal/
├── index.html              ← Vue 3 SPA（主页，读 data/*.json）
├── YYYY-MM-DD.html         ← 静态日报（每日新增）
├── directory.html           ← 标的目录
├── theme-tracker.html       ← 85 组主题日收益
├── reports.html             ← 报告索引
├── stocks/*.html            ← 个股详情页（912 页）
├── trending-china/
│   └── index.html           ← 板块轮动仪表盘
├── daily/index.html         ← 日报子目录
├── weekly/                  ← 周报
├── meta/                    ← 链条日志+因子映射
└── data/                    ← JSON 数据（Vue 消费）
    ├── pool.json            ← 742 只当日数据
    ├── scanner.json         ← 最新信号
    ├── analyst.json         ← 最新深析
    ├── theses.json          ← 投资逻辑
    ├── correlations.json    ← 相关矩阵
    ├── valuations.json      ← 估值数据
    ├── bidding.json         ← 招标
    ├── ipo_calendar.json    ← 新股
    └── weekly-kdj.json      ← 周线KDJ
```

### 7.2 部署流程

```mermaid
graph LR
    A["daily-signal<br/>generate-page.py<br/>23:30"] -->|"生成HTML+JSON<br/>git push"| B["_gh-pages-repo/"]
    C["trending-china<br/>generate-page.py<br/>16:46"] -->|"生成index.html<br/>shutil.copy2"| D["_gh-pages-repo/trending-china/"]
    E["correlation-stats.py<br/>valuation-framework.py<br/>fetch-bidding.py"] -->|"直接写JSON"| F["_gh-pages-repo/data/"]
    B --> G["GitHub Pages"]
    D --> G
    F --> G
```

---

## 八、设计哲学

### 8.1 信号层次

```
资讯噪音 → Scanner过滤 → 变量变化 → Analyst验证 → 传导链 → 标的映射 → 逻辑跟踪
  90%丢弃      链匹配      三问框架    置信度      ticker精确     theses.json
```

### 8.2 从信号到决策

```mermaid
graph TB
    S["🔍 信号发现<br/>Scanner筛选"] --> A["🔬 信号验证<br/>Analyst三问+传导链"]
    A --> P["📊 仓位评估<br/>标的在哪个链？<br/>priced_in什么程度？"]
    P --> D{"⚡ 决策分<br/>lifecycle + confidence<br/>+ priced_in + capital<br/>- divergence"}
    D -->|"≥50 强信号"| ACT["考虑调仓<br/>记录到theses.json"]
    D -->|"30-49 观察"| WAIT["加入watchlist<br/>等下一轮验证"]
    D -->|"<30 噪音"| SKIP["忽略"]
    
    ACT --> EVAL["📝 周复盘<br/>Archivist验证准确率<br/>→ 反馈到Scanner/Analyst prompt"]
```

### 8.3 信息不对称窗口

管线的核心价值之一：识别事件发生后市场尚未充分定价的窗口期。

```
事件发生 → ReadHub抓取(~1-2h) → Scanner识别(~30min) → Analyst评估(~30min)
         ├─ emerging: 0-24h, 最佳风险收益比
         ├─ positioning: 24-72h, 市场开始定价
         ├─ consensus: 72h+, 广泛认知
         └─ exhausted: 利好出尽
```

---

## 九、已知限制

### 9.1 覆盖盲区

| 十五五方向 | 当前覆盖 | 缺口 |
|-----------|---------|------|
| 集成电路 | ✅ trending 194只 + daily 742只 | 半导体零部件板块缺失 |
| 具身智能 | ✅ trending 118只 + daily 40只 | 灵巧手/力传感器/空心杯电机 |
| 生物制造 | ❌ 零覆盖 | 基因治疗/抗体药物/合成生物 |
| 新型电池 | 🟡 trending有新能源方向 | 未区分固态电池 |
| 商业航天 | 🟡 trending 131只 | daily无深度分析 |
| 国产大飞机 | ❌ 零覆盖 | C919产业链 |
| 低空装备 | ❌ 零覆盖 | eVTOL/无人机 |
| 氢能 | ❌ 零覆盖 | 制氢/储运/应用 |
| 脑机接口 | ❌ 零覆盖 | 无相关标的池 |
| 高端医疗器械 | 🟡 trending 189只 | daily无深度分析 |
| 高端新材料 | 🟡 trending 161只 | daily无深度分析 |
| 工业母机 | 🟡 trending 177只 | daily无深度分析 |
| 创新药 | 🟡 trending 177只 | daily无深度分析 |

### 9.2 管线限制

- **无实时数据**：最快频率 = 每小时 ReadHub，无 Level 2 行情
- **盘前盲区**：Scanner 最早 10:30 跑，A 股 9:15 已开盘
- **Brave API 配额**：月 2000 次，耗尽后退化
- **Intel MacBook 合盖**：cron 停跑
- **trending-china 和 daily-signal 各自独立**：数据库、token、配置都在两套代码中重复

### 9.3 已知技术债

- 无统一配置管理（Token 硬编码 10+ 处）
- Thesis 追踪冻结（14 天未更新）
- 数据无生命周期管理（JSON/日志无限增长）
- 两份"日报"（Vue SPA + 静态 HTML）并存
- 目录结构平铺（pipeline/ 51 条目无分层）

---

## 十、MOS 的使用场景

| 场景 | 频率 | 使用什么 |
|------|------|---------|
| 📱 盘前速览 | 每日 08:45 | 前一日 Scanner/Analyst 信号摘要 |
| 📊 盘中关注 | 盘中 | Scanner 10:30 推送 + 持仓异动 |
| 📈 盘后复盘 | 每日 16:00+ | 日报三层（概览/分析/决策） |
| 🔥 板块轮动 | 每日 | trending-china 仪表盘 |
| 📉 超卖机会 | 每日 | weekly-kdj.json J<15 标的 |
| 🗓️ 周末深度 | 周末 | Archivist 周复盘 + theses 检查 |

---

## 十一、目录结构

```
workspace/
├── pipeline/                    ← daily-signal 深度管线（源码+数据+部署）
│   ├── *.py                     ← 20+ 脚本
│   ├── pool.db                  ← 核心数据库（160MB）
│   ├── daily/                   ← 每日 JSON 产出
│   ├── readhub/                 ← 每小时新闻快照
│   ├── announcements/           ← 公告缓存
│   ├── surveys/                 ← 调研纪要
│   ├── _gh-pages-repo/          ← GitHub Pages 部署仓库
│   ├── research_archive/        ← 历史研究归档
│   │   └── _review-*.md         ← 15 篇审查报告
│   └── state.json               ← 管线状态
│
├── trending-china/              ← 板块广度管线
│   ├── scripts/                 ← 10 个 Python 脚本
│   ├── daily/                   ← 每日产出（pool/rotation/volume JSON）
│   ├── pools/                   ← 10 方向标的池子定义
│   ├── news/                    ← 每小时新闻（116 文件）
│   ├── data/market.db           ← 日线数据库
│   ├── research/                ← 十五五规划原文
│   └── state.json
│
└── research_archive/            ← 全项目共享研究资产
    ├── classify.json            ← 742 只分类体系
    ├── classification_prompt*.txt ← AI 分类提示词
    ├── attribution_*.md         ← 深度归因分析
    └── stocks_40pct_gainer*.json ← 归因原始数据
```
