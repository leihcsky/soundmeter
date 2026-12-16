# Phase 2 实施计划 — Classroom Noise Meter

- 日期：2026-12-16  
- 依据：PRD §5 + 站长补充需求；Phase 1 继续暂缓  
- 状态：按本计划实施并提交验收

---

## 1. 目标

新增 `/classroom-noise-meter/`：专业、简单、无干扰的课堂相对音量工具。不改首页 Title/H1/Canonical/核心布局/测量算法；不做游戏化；首发不加载 AdSense / 全站季节推广。

---

## 2. 影响文件

| 文件 | 动作 |
|---|---|
| `docs/upgrade/PHASE2_PLAN.md` | 新增（本计划） |
| `classroom-noise-meter/index.html` | **新增** 页面（无 AdSense） |
| `js/classroom-noise-core.js` | **新增** 可测纯逻辑（阈值/滞回/统计/校准推荐） |
| `js/classroom-noise-meter.js` | **新增** UI、麦克风、全屏、设置 |
| `tests/classroom-noise-core.test.js` | **新增** Node 测试 |
| `.github/workflows/ci.yml` | **新增** CI（test + build） |
| `package.json` | 增加 `test` 脚本 |
| `sitemap.xml` | 加入课堂页 |
| `blog/classroom-noise-levels-guide.html` | CTA 指向新工具 |
| `index.html` | **最小**内链：Audio Tools 菜单 + footer Tools（不改 Title/H1/canonical/仪表） |
| `docs/upgrade/IMPLEMENTATION_STATUS.md` | 更新 Phase 2 状态 |
| `css/style.css` | `npm run build` 若页面用到新 utility |

**不改：** `js/sound-meter.js` 算法与首页测量默认阈值。

---

## 3. 复用模块

| 复用 | 方式 |
|---|---|
| 导航/页脚视觉模式 | 对齐 mic-test / 首页结构，复制精简 |
| getUserMedia + AudioContext + Analyser | 课堂页独立实现；模式参考 sound-meter，**不共享可变状态** |
| gtag 事件风格 | 与现有一致；事件名 `classroom_*` |
| Tailwind `/css/style.css` | 共用；课堂页可加少量 scoped CSS |

---

## 4. 界面方案

1. **首屏工具区**：大号 0–100 相对读数 + 状态文字/图标（非仅颜色）+ Start/Pause/Resume/Stop/Reset/Settings/Fullscreen。  
2. **预设条**：Silent / Independent / Partner / Group / Custom。  
3. **会话统计卡**：Session / Comfortable / Within target % / 三态占比。  
4. **Settings 面板**：灵敏度、两档阈值、滞回时间、声音反馈（默认关）、Quick Calibration。  
5. **下方 SEO**：How to use、presets、calibration、projector、privacy、FAQ + 默认隐藏的 ShyCritters 卡。  
6. **全屏**：工具壳沉浸；保留退出与停止；无广告/推荐卡。

---

## 5. 核心逻辑摘要

- 相对音量：RMS → 平滑 → 灵敏度映射到 0–100；文案明确 **not dB SPL**。  
- 状态：Comfortable / Getting Loud / Too Loud；滞回进入/退出（默认 3s / 1s 明显超阈 / 2s 恢复）。  
- 统计：仅在 running + 前台 + 有效采样时累计。  
- 设置：`localStorage`；不保留逐秒历史。  
- 释放：Stop / pagehide / beforeunload 停轨并 `getTracks().stop()`。

---

## 6. 风险

| 风险 | 缓解 |
|---|---|
| 设备麦克风差异 | Quick Calibration + 灵敏度；相对标度诚实声明 |
| Auto ads 仍可能注入 | 页内不加载脚本；**站长需在 AdSense 排除该 URL** |
| Fullscreen API 失败 | CSS 沉浸回退 |
| ShyCritters 不可用 | `SHYCRITTERS_ENABLED = false` |
| 首页回归 | 仅加链接；CI + 手工抽查 |

---

## 7. 站长 AdSense 配置（记录）

请在 AdSense / 网站设置中将下列 URL **排除 Auto ads**（及任何广告单元）：

- `https://realtimesoundmeter.org/classroom-noise-meter/`
- `https://realtimesoundmeter.org/classroom-noise-meter/index.html`（若单独可进）

代码侧首发不引入 `adsbygoogle.js`。

---

## 8. 验收检查表（实现后）

- [ ] 工具可独立完成课堂任务  
- [ ] 相对 0–100，非 SPL  
- [ ] 全屏无广告/季节推广/推荐卡  
- [ ] sitemap + guide + 首页入口  
- [ ] `npm test` + `npm run build` + CI  
- [ ] IMPLEMENTATION_STATUS 已更新  
