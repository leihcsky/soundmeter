# 竞品对比矩阵（Phase 0）

- 记录日期：2026-12-16  
- 地区/设备：公开网页抓取（自动化浏览器/Fetch），**非**登录用户实地；桌面为主  
- 方法：打开公开 URL，记录首屏与功能陈述；**不凭历史印象打分**  
- 局限：未测真实麦克风权限全流程；广告干扰以可见结构为准；排名以 Ahrefs/GSC 为准（待站长）

---

## 1. 通用 Sound Meter 竞品

| 维度 | realtimesoundmeter.org `/` | soundmeterx.com | noisemeter.co | sounddecibelmeter.com |
|---|---|---|---|---|
| 实际 URL | https://realtimesoundmeter.org/ | https://soundmeterx.com/ | https://noisemeter.co/ | https://sounddecibelmeter.com/ |
| 首屏可测 | 是（Start Measuring） | 是（Start） | 是（Start Meter） | 有工具页（抓取内容偏少） |
| 实时读数 | 是 | 是 | 是 | 是（据站点） |
| 加权 | A 权近似 | A/C/Z 可选 | dBA + LAeq 相关展示 | 未在本次抓取中确认 |
| Min/Max/Avg | 有；Avg 为算术平均 | Min/Avg(标 Leq)/Max/Peak | Min/Avg/Max + LAeq/暴露 | 未充分确认 |
| 历史曲线 | 30s | 30/60/120s 可选 | 30s | 未充分确认 |
| 频谱 | 有 | 有 | 有 | 未充分确认 |
| 校准 | Align reading + offset | Calibration offset ±30 | 校准说明 + 本机保存 | 有 dBFS vs SPL 说明 |
| 报告/导出 | Save Report（本地 PDF 向） | 未见同等强调 | 未见同等 | 未确认 |
| 信任/限制文案 | 有 reference-only | 强：非校准 SPL、AGC 等 | Disclaimer 明确 | 有 dBFS vs SPL |
| 工具集群 | Hearing/Mic/Speaker/Tone + 多语言 | 偏单工具深页 | Tone 等内链 | 偏单工具 |
| 移动端 | 有浮动 CTA；需真机验广告叠层 | 移动友好陈述 | 有 | 未验 |
| 广告干扰（观察） | Auto ads 可能；代码无固定 slot | 未系统测 | 未系统测 | 未系统测 |

### 对本站含义（非排名结论）

- 竞品更强调 **A/C/Z、Peak Hold、Smooth、真·会话平均/LAeq 话术**；本站已有 Min/Max/Avg/频谱/校准/报告，但 **Avg 诚实性**与设置深度是 Phase 1 差异点（暂缓）。  
- 本站优势：**工具集群 + 多语言 + methodology/accuracy 资产**；应继续强化可信度而非只堆功能。

---

## 2. Classroom Noise Meter 竞品（Phase 2 直接相关）

| 维度 | RTSM（现状） | decibelmeter.io/classroom-noise-meter | soundlevel.app/classroom-noise-meter | lessonscreen.com/tools/noise-meter | teach.peabody.kids/noise | lans.cloud/classroom-noise-meter |
|---|---|---|---|---|---|---|
| URL | **无专用页** | https://decibelmeter.io/classroom-noise-meter/ | https://soundlevel.app/classroom-noise-meter/ | https://lessonscreen.com/tools/noise-meter/ | https://teach.peabody.kids/noise | https://lans.cloud/classroom-noise-meter |
| 大字/投屏 | — | 主题+Fullscreen | Traffic light + fullscreen | 绿/黄/红 | 多种主题 | Traffic light + ad-free fullscreen |
| 相对 vs dB | — | 可读 dB 估计 + 灵敏度 | dB 阈值示例 | 限值 | **明确 0–100 非 dB** | **明确 0–100** |
| 预设活动 | — | 校准分钟+限值 | 安静/小组阈值建议 | 限值 | Work time + limits | Threshold recipes |
| 滞回/防闪烁 | — | 灵敏度/限值 | Slow 1s | 未细述 | 灵敏度滑条 | 阈值配方 |
| 隐私 | — | 不录不传 | 不录不传 | 不录不传 | 不录不传 | 强调 private by construction |
| SEO 正文 | 仅有 blog 指南 | 强（how to / FAQ） | 中 | 中 | FAQ 强 | 强 |
| 游戏化 | — | Face/balls 等可选 | 否 | 铃声可选 | 主题图 | 否 |

### 对本站 Phase 2 含义

- 市场已有多款「课堂红绿灯 + 全屏」工具；差异化应靠：**诚实相对读数、活动预设、滞回稳定、与 RTSM 测量集群/博客内链、非游戏化主路径**（ShyCritters 仅非全屏推荐）。  
- 2026-12-16：`https://shycritters.com/` 抓取 **HTTP 500** → 推荐卡默认 **关闭**，待站长确认可用后再开。

---

## 3. PRD 历史竞品备注

| 域名 | 本次 | 说明 |
|---|---|---|
| decibelshield.app | 未深入抓取 | 待站长 Ahrefs/SERP 补一行 |
| soundmeterx / noisemeter / sounddecibelmeter | 已抓 | 见上表 |

---

## 4. 站长需补的竞品数据

1. 目标国（如 US/UK）桌面与手机 SERP 前 10 截图（查询：`sound meter`、`decibel meter`、`classroom noise meter`），标注日期。  
2. Ahrefs：各竞品引用域、新增外链、内容类型。  
3. 是否付费投放占据 SERP（影响「内容缺口」判断）。
