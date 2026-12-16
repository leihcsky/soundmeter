# 关键词 → 页面映射（Phase 0）

- 日期：2026-12-16  
- 原则：每个词组**一个主页面**；相关页只做内链，不做第二主目标。  
- 流量/难度/排名：**待站长 GSC + Ahrefs 填入**；空缺标 `TBD`，禁止填 0。

---

## 1. 主映射表

| 词组 / 意图 | 主页面 | 状态 | 支持页（内链） | 备注 |
|---|---|---|---|---|
| sound meter / online sound meter | `/` | 已有 | methodology, accuracy, blog 测量类 | **首页主资产，勿改 URL** |
| decibel meter / online decibel meter | `/` | 已有 | same | 与 sound meter 同页意图，接受共存 |
| phone / browser sound meter accuracy | `/` + `accuracy.html` / `methodology.html` | 已有 | blog/smartphone-decibel-accuracy, phone-decibel-meter-calibration | Phase 4 研究页可增强 |
| classroom noise / classroom noise meter | **`/classroom-noise-meter/`（拟）** | **缺失** | `blog/classroom-noise-levels-guide` | Phase 2 新建；博客不作工具主目标 |
| classroom noise levels（信息型） | `blog/classroom-noise-levels-guide` | 已有 | 未来链到课堂工具 | 指南 ≠ 实时工具 |
| decibel chart / noise level chart | `blog/decibel-chart.html` | 已有 | `/`、safe-decibel-levels | Phase 3 检查交互与来源 |
| safe noise / exposure time | `/`（曝光表）+ `blog/safe-decibel-levels` + `three-db-rule-explained` | 已有 | workplace-noise-checklist | **无**独立 Noise Exposure Calculator |
| microphone test / mic check / mic not working | `/microphone-test/` | 已有 | blog 相关 | Voice Quality 已实现，勿重做 |
| speaker test / left right speaker | `/speaker-test-tones/` | 已有 | blog/how-to-test-speakers-headphones | Phase 3 强化任务完成率 |
| tone generator / frequency generator | `/tone-generator/` | 已有 | — | 防与其它生成类薄页蚕食 |
| online hearing test | `/online-hearing-test/` | 已有 | blog/hearing-test-guide | 非诊断声明需保持 |
| hearing age test | `/hearing-age-test/` | 已有 | — | 娱乐向；缺 GA 事件 |
| tinnitus pitch / frequency matching | `blog/tinnitus-frequency-pitch-matching` | 已有 | tone-generator | 内容页 |
| noise dispute / evidence | `blog/noise-dispute-evidence-guide` | 已有 | `/` Save Report | 不得宣称法律有效证据 |
| headphone safety | `blog/headphone-safety` | 已有 | — | 无独立 headphone test 工具 |
| dBA vs dBC | `blog/dba-vs-dbc` | 已有 | `/` | — |

---

## 2. 集群视图（对应 PRD Phase 3）

### Sound Measurement
- 主：`/`  
- 增：`/classroom-noise-meter/`（Phase 2）  
- 释：`blog/decibel-chart`、`safe-decibel-levels`、`methodology`/`accuracy`  
- **不做第二首页**；不把博客当 sound meter 主着陆。

### Hearing
- `/online-hearing-test/`、`/hearing-age-test/` + hearing-test-guide  
- 动作：流程/安全提示打磨（Phase 3），非重写产品。

### Audio Testing
- `/microphone-test/`、`/speaker-test-tones/`  
- 动作：任务完成率与排障文案（Phase 3）。

### Sound Generation
- `/tone-generator/` 为单一主工具。

---

## 3. 重复意图与蚕食风险

| 风险 | 处理 |
|---|---|
| sound meter vs decibel meter | 同属首页；Title/H1 **冻结**至站长批准 |
| classroom guide vs classroom meter | 指南保留；工具新建后双向内链，主词给工具页 |
| speaker-test-tones 名 vs “speaker test” | Phase 3 用 Title/H1/正文对齐意图，避免再开平行页 |
| 多语言首页 | 各语种自有 URL；工具页目前英语为主 |

---

## 4. Phase 2 课堂页建议定位（待实现，仅映射）

| 字段 | 建议（PRD，可微调） |
|---|---|
| Path | `/classroom-noise-meter/` |
| H1 | Classroom Noise Meter |
| Title | Free Classroom Noise Meter Online \| RealTimeSoundMeter |
| 主词 | classroom noise meter, classroom noise level meter, traffic light noise meter（验证量级后定） |
| 非目标 | 职业噪声合规、听力诊断、替代首页 sound meter |

---

## 5. 待站长用数据回填的列

请在 Ahrefs/GSC 导出后为上表补充：

- `volume`（搜索量）  
- `KD`  
- `current_url` / `position` / `clicks` / `impressions`（注明日期与国家）  
- `decision`：keep / new / merge / ignore  

**Classroom Noise Meter 相关词请在开发前重新验证**（PRD 要求）。
