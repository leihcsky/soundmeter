# RealTimeSoundMeter — Phase 0 基线审计

- 审计日期：2026-12-16
- 仓库：`d:\dev\github\soundmeter`（远端 `https://github.com/leihcsky/soundmeter.git`）
- 线上域名：`https://realtimesoundmeter.org`
- PRD：`docs/upgrade/RealTimeSoundMeter_Upgrade_PRD_v1.0.md`（仓库内无单独的 `PRD.md`）
- 范围：仓库代码盘点 + 有限线上/竞品抓取；**不含**站长尚未提供的 GSC/GA4/Ahrefs/AdSense 数值
- 结论约束：**没有 GSC 数据不能宣称已定位排名下滑原因**

---

## 1. 技术栈（有证据）

| 项 | 现状 |
|---|---|
| 形态 | 静态多页 HTML + 原生 JS，非 React/Next/SPA |
| CSS | Tailwind v4 CLI：`src/input.css` → `css/style.css`（`npm run build` / `dev`） |
| 音频 | Web Audio API + `getUserMedia`；CDN `html2canvas`（报告截图） |
| 分析 | GA4 `G-VBFVZM0MP6` |
| 广告 | AdSense `ca-pub-3293976111230987`；`ads.txt` 已配置 |
| 测试/CI | **无** `test`/`lint` 脚本、无 `.github/workflows`、无 `*.test.js` |
| 托管 | 仓库无 `vercel.json` / `netlify.toml` / `wrangler.toml`；**主机未从代码断定** |
| README | 仍写 Tailwind CDN，与当前构建方式不一致（文档过时） |

---

## 2. 路由与页面盘点

### 2.1 工具页（存在）

| URL（线上惯例） | 文件 |
|---|---|
| `/` | `index.html` |
| `/online-hearing-test/` | `online-hearing-test/index.html` |
| `/hearing-age-test/` | `hearing-age-test/index.html` |
| `/tone-generator/` | `tone-generator/index.html` |
| `/speaker-test-tones/` | `speaker-test-tones/index.html` |
| `/microphone-test/` | `microphone-test/index.html` |

### 2.2 语言首页（15）

`ar/` `cn/` `de/` `el/` `es/` `fr/` `hu/` `id/` `it/` `ja/` `ko/` `pt/` `ru/` `sv/` `tr/` — 各仅 `index.html`。

### 2.3 Trust / 政策

`about.html` `accuracy.html` `changelog.html` `contact.html` `disclaimer.html` `editorial-policy.html` `methodology.html` `privacy.html` `terms.html` `validation.html`

### 2.4 Blog

索引 `blog/index.html` + 19 篇文章（含 `classroom-noise-levels-guide.html`、`decibel-chart.html` 等）。

### 2.5 明确不存在（PRD 候选 vs 仓库）

| 候选 | 状态 |
|---|---|
| `/classroom-noise-meter/` | **不存在**（Phase 2 新建） |
| Noise Exposure Calculator | **不存在** |
| 独立 Headphone Test 工具页 | **不存在**（指南在 blog） |

### 2.6 其它 HTML

- `report-example.html`、`startupranking….html` — sitemap 未列入。

---

## 3. 首页现状（冻结项）

**Phase 0/后续在未获批准前不得改 Title / H1 / Canonical。**

| 字段 | 当前值 |
|---|---|
| Title | `Sound Meter - Free Online Decibel Meter \| Real-Time Noise Level Detection` |
| H1 | `Decibel Meter Online (Sound Meter)` |
| Canonical | `https://realtimesoundmeter.org`（无尾斜杠） |
| 核心交互 | Start/Stop、大号读数、Min/Max/Avg、频谱+30s 历史、Align reading、Save Report、浮动 Start CTA |
| 可信度文案 | 参考级估计、设备差异、隐私本地处理说明已有 |

### 3.1 测量算法要点（`js/sound-meter.js`）

- 时域去直流 → RMS；频域 A-weighting 近似 dB(A)。
- 内部 `leqPower` 为帧功率 EMA，**不是**会话真 LAeq；UI **未**标 “Leq”（正确，应保持）。
- Avg = 最近最多约 100 个读数的**算术平均**（非能量平均）。
- 默认校准 offset ~80 dB；`localStorage` 持久化；支持 `?cal=`。
- 权限失败：`alert` 级提示（可体验缺口，属 Phase 1 范围，本期不改）。

---

## 4. 音频与工具模块

| 模块 | 文件 | 备注 |
|---|---|---|
| Sound Meter | `js/sound-meter.js` + `visualizer.js` | 可复用于课堂页采集核 |
| Mic Test + Voice Quality | `microphone-test.js` + `mic-voice-*` | 已较完整，勿重复开发 |
| Hearing Test | `hearing-test.js` + `hearing-ui.js` | 有 GA 事件 |
| Hearing Age | `hearing-age-test.js` | **无 gtag** |
| Tone Generator | `tone-generator.js` | 与频率意图重叠需在 Phase 3 防蚕食 |
| Speaker Test | `speaker-test.js` | L/R/扫频/噪声等 |
| MerryLoop 横幅 | `merryloop-promo.js` | 至 2026-12-26；仅 en/de/fr/it/es/sv |

**课堂页可复用：** getUserMedia / RMS / 平滑 / 停止释放轨的模式。  
**不可照搬：** 首页 dB 阈值与“真实 SPL”话术；课堂应用相对 0–100 或明确标注估算值（见 PRD Phase 2）。

---

## 5. SEO / 抓取资产

| 资产 | 现状 | 风险/缺口 |
|---|---|---|
| `sitemap.xml` | 首页+语种+工具+blog+trust | `lastmod` 偏旧；无 classroom 页；部分 trust loc 无 `.html` |
| `robots.txt` | `Allow: /` + Sitemap | `Crawl-delay: 1` 对部分爬虫无效或多余 |
| hreflang | 语种首页齐全 + `x-default` | 工具/blog **无** hreflang |
| 结构化数据 | WebApplication / FAQ / Article / HowTo 等 | 需避免虚构评分/认证 |
| IndexNow | 根目录存在密钥形态文件 | **无**自动提交脚本 |

孤立/弱链接：`blog/classroom-noise-levels-guide` CTA 指向 `/`，尚无专用课堂工具页。

---

## 6. 广告

- 多页加载 AdSense 脚本；仓库内 **未见** `data-ad-slot` / `<ins class="adsbygoogle">` → 更像 Auto ads 或控制台配置单元。
- 布局风险：底栏浮动 Start、季节横幅、测量主区可能与 Auto ads 叠层；**课堂全屏必须无广告干扰**（Phase 2 验收项）。
- **未拿到** RPM/收入/位置数据前，不建议改广告策略。

---

## 7. 埋点现状 vs PRD 目标

### 已有（节选）

`start_measuring`、`generate_report`、hearing_*、mic_*、speaker_*、`tone_generator_play`、`promo_*`、`affiliate_click`

### PRD Phase 1 建议但未统一命名

`meter_start_requested`、`meter_started`、`meter_permission_error`、`meter_stopped`、`meter_reset`、`calibration_opened`、`related_tool_click`

→ 进入 Phase 1 时必须先对照现有命名，**避免双事件**；本期不改。

### Phase 2 课堂事件（均未实现）

`classroom_start`、`classroom_fullscreen`、`classroom_preset_change`、`classroom_stop`、`shycritters_click`

---

## 8. 测试体系

- 人工验证材料：`data/validation/` CSV 模板、`validation.html`。
- 缺失：单元测试、权限/释放回归、E2E、CI、音频纯函数测试。
- Phase 0 记录：`npm run build` 可用；**无** `npm test`。

---

## 9. 保留 / 修复 / 新增（基于代码事实）

### 保留（不要重复开发）

- 首页 Sound Meter 核心、URL、多语言首页、现有工具集群、methodology/accuracy/privacy、Mic Voice Quality、Speaker/Tone/Hearing 主流程、AdSense 发布商 ID、GA4 属性。

### 修复（分阶段，非本期实现）

| 项 | 建议阶段 | 说明 |
|---|---|---|
| 首页权限/错误提示体验、Reset 语义、统计文案澄清 | Phase 1（**暂缓**） | 站长要求先不做首页大改 |
| Avg 勿称 Leq；竞品有 Leq 文案需差异化诚实表述 | Phase 1 / 4 | 算法已非真 Leq |
| sitemap lastmod、孤立页、内链到课堂工具 | Phase 2+ | 新建页后更新 |
| hearing-age 缺埋点 | Phase 3 | 低优先 |
| README 与构建不一致 | 随时小修 | 文档债 |

### 新增（确认后）

| 项 | 阶段 | 说明 |
|---|---|---|
| `/classroom-noise-meter/` | **Phase 2（审查通过后）** | 全屏、预设、滞回、相对读数、SEO 正文、事件 |
| ShyCritters 推荐卡 | Phase 2 | **仅当** `shycritters.com` 可用且功能一致；2026-12-16 抓取返回 **500** |
| 准确度研究数据页增强 | Phase 4 | 需站长参考声级计 |
| Noise Log MVP | Phase 6 | 有需求证据后再做 |

---

## 10. 站长必须提供的数据清单

未提供前，基线中的流量/排名/广告结论一律标 **数据缺失（不得填 0）**。

### GSC（必给）

1. 最近 **90 天** + 再往前 **90 天**；另附 **28 天** 对比导出。  
2. 维度：页面、查询、国家、设备、日期。  
3. 首页单独切片：`sound meter`、`decibel meter`、`online sound meter` 等 — 区分曝光↓ / 排名↓ / CTR↓ / 需求变化。  
4. 覆盖：索引状态、是否有 `classroom` 相关查询曝光。

### GA4（必给）

1. 渠道：Organic / Direct / Referral（含 AI 引荐若可分）最近 28/90 天。  
2. 落地页：首页与各工具 `/online-hearing-test/`、`/microphone-test/` 等会话、参与率。  
3. 事件计数：`start_measuring`、`promo_impression`、`promo_click` 及主要 mic/speaker/hearing 事件。  
4. 说明：自定义事件在「互动度/留存」总览可能不可见；以 **事件报告 / 实时** 为准。

### Ahrefs（必给）

1. 核心词：sound meter / decibel meter / classroom noise meter 等难度、量级、当前 URL 排名（注明日期）。  
2. 外链：新增/丢失、引用域、指向页面。  
3. 竞品对比：soundmeterx.com、noisemeter.co、sounddecibelmeter.com、decibelshield.app 及课堂竞品（见 COMPETITOR_MATRIX）。

### AdSense（必给）

1. 按 URL 的展示、点击、RPM、收入（28/90 天）。  
2. 是否开启 Auto ads、主要广告格式/位置说明（控制台截图即可）。  
3. 是否曾有「遮挡主按钮 / 高 CLS」相关警告。

### 其它

1. 主机与部署方式（便于状态码/重定向核对）。  
2. 真实设备清单：Chrome/Edge、Android Chrome、iOS Safari 是否可测。  
3. ShyCritters 上线状态与产品文案确认。

---

## 11. 阶段执行约定（站长 2026-12-16 指示）

1. **仅完成 Phase 0 文档与审计。**  
2. **暂不执行 Phase 1**（首页体验/Title 等）。  
3. Phase 0 **审查通过后进入 Phase 2**（Classroom Noise Meter），不以 Phase 1 为前置阻塞。  
4. 不提前实现课堂页代码；不擅自改首页 Title/H1/Canonical；不做无必要架构重构。
