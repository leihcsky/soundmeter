# Implementation Status — RealTimeSoundMeter Upgrade

- 更新：2026-12-16  
- PRD：`docs/upgrade/RealTimeSoundMeter_Upgrade_PRD_v1.0.md`  
- 当前阶段：**Phase 2 已实现 — 等待独立验收**  
- Phase 1：**继续暂缓**

---

## Phase 0

| 项 | 状态 |
|---|---|
| 基线文档包 | 完成并已验收 |
| 交付 | `BASELINE.md` / `KEYWORD_MAP.md` / `COMPETITOR_MATRIX.md` |

---

## Phase 1 — 首页（暂缓）

未实施。首页仅增加 Classroom 内链（Audio Tools / 移动菜单 / footer），**未改** Title、H1、Canonical、核心布局、测量算法。

---

## Phase 2 — Classroom Noise Meter

| 项 | 状态 |
|---|---|
| 实施计划 | `PHASE2_PLAN.md` |
| `/classroom-noise-meter/` | 已新增 |
| 相对 0–100 + Comfortable / Getting Loud / Too Loud | 已实现 |
| 预设 Silent / Independent / Partner / Group / Custom | 已实现 |
| 灵敏度、阈值、滞回、Quick Calibration | 已实现 |
| Start / Pause / Resume / Stop / Reset / Settings / Fullscreen | 已实现 |
| 会话统计（暂停/后台不计） | 已实现 |
| 无 AdSense 脚本；无季节推广 | 已实现 |
| ShyCritters 卡 | 预留，`SHYCRITTERS_ENABLED=false` |
| sitemap + guide CTA + 首页入口 | 已实现 |
| GA4：`classroom_start` / `fullscreen` / `preset_change` / `stop` | 已实现 |
| 单元测试 + GitHub CI | 已实现 |

### 影响文件

- 新增：`classroom-noise-meter/index.html`、`js/classroom-noise-core.js`、`js/classroom-noise-meter.js`、`tests/classroom-noise-core.test.js`、`.github/workflows/ci.yml`、`docs/upgrade/PHASE2_PLAN.md`
- 修改：`package.json`、`sitemap.xml`、`blog/classroom-noise-levels-guide.html`、`index.html`（仅导航/footer 链接）、`css/style.css`（build）、本文件

### SEO 差异（本页）

| 字段 | 值 |
|---|---|
| Title | Free Classroom Noise Meter Online \| RealTimeSoundMeter |
| H1 | Classroom Noise Meter |
| Canonical | https://realtimesoundmeter.org/classroom-noise-meter/ |
| 首页 Title/H1/Canonical | **未变更** |

### 测试命令与结果（2026-12-16）

| 命令 | 结果 |
|---|---|
| `npm test` | **通过**（14 tests） |
| `npm run build` | **通过** |
| 真机麦克风 / iOS Safari / Chromebook | **未验证**（需站长） |
| 桌面/移动截图 | `docs/upgrade/screenshots/classroom-desktop.png`、`classroom-mobile.png` |
| 全屏沉浸 | CSS `cnm-immersive`；本地点 Fullscreen 验收（原生 FS 依赖浏览器权限） |

### 站长必做（广告）

在 AdSense 后台排除 Auto ads：

- `https://realtimesoundmeter.org/classroom-noise-meter/`

### 未验证事项

- 真实教室投屏可读性与阈值手感（需 Quick Calibration 微调）  
- ShyCritters 上线后再开推荐卡  
- GSC 收录与 classroom 词表现  
- CI 在 GitHub Actions 首次跑通（已添加 workflow）

### 回滚方式

1. 删除 `classroom-noise-meter/`、`js/classroom-noise-*.js`、`tests/classroom-noise-core.test.js`（可选保留 CI）。  
2. 还原 `sitemap.xml`、`index.html` 链接、`blog/classroom-noise-levels-guide.html` CTA。  
3. 或 `git revert` Phase 2 commit。

---

## 下一阶段建议

1. 独立验收 Phase 2（功能 + SEO + 无广告）。  
2. 站长配置 AdSense 排除。  
3. Phase 1 仍暂缓，直至单独批准。  
4. Phase 3 工具集群按 KEYWORD_MAP 推进。
