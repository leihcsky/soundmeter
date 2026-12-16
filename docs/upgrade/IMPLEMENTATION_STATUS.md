# Implementation Status — RealTimeSoundMeter Upgrade

- 更新：2026-12-16  
- PRD：`docs/upgrade/RealTimeSoundMeter_Upgrade_PRD_v1.0.md`  
- 当前阶段：**Phase 0 完成（文档）— 等待站长验收**  
- 站长指示：**跳过/暂缓 Phase 1**；验收后优先 **Phase 2**（勿提前写课堂页代码）

---

## Phase 0

| 项 | 状态 |
|---|---|
| 仓库盘点（栈/路由/音频/广告/SEO/测试） | 完成 → `BASELINE.md` |
| 关键词页面映射 | 完成 → `KEYWORD_MAP.md`（流量列 TBD） |
| 竞品矩阵 | 完成 → `COMPETITOR_MATRIX.md`（SERP 排名 TBD） |
| 站长数据需求清单 | 完成 → `BASELINE.md` §10 |
| 代码改动（功能） | **无**（本阶段不改产品代码） |
| 首页 Title/H1/Canonical | **未改动** |
| Classroom 页开发 | **未开始** |

### Phase 0 交付文件

- `docs/upgrade/BASELINE.md`
- `docs/upgrade/KEYWORD_MAP.md`
- `docs/upgrade/COMPETITOR_MATRIX.md`
- `docs/upgrade/IMPLEMENTATION_STATUS.md`

### 测试命令（本阶段）

| 命令 | 结果 |
|---|---|
| `npm test` | **不存在**（已记录缺口） |
| `npm run build` | 仓库支持；本阶段未作为发布门禁强制重跑 |
| 真机麦克风 | 未作为 Phase 0 门禁 |

### 回滚

本阶段仅文档；删除/回退上述 `docs/upgrade/*.md` 即可。

---

## 分阶段实际改动清单（审查用）

### Phase 1 — 首页（**暂缓，不排期开发**）

仅在站长明确重启时执行。预期缺口（来自审计，非承诺）：

- 权限/无设备/不安全上下文的可执行提示（替代裸 `alert`）  
- Reset / 时长展示核对；Avg 文案勿暗示 Leq  
- 埋点与现有 `start_measuring` 对齐，补 permission/stop/calibration（防重复）  
- CWV/广告叠层观察（需真实用户数据）  
- **禁止**未批准改 Title/H1/Canonical  

### Phase 2 — Classroom Noise Meter（**下一执行阶段，待验收**）

| 动作 | 类型 | 影响范围（预计） |
|---|---|---|
| 新建 `/classroom-noise-meter/index.html` | 新增 | 新目录 + 样式/脚本 |
| 课堂策略 JS（预设、滞回、全屏、相对标度） | 新增 | 建议 `js/classroom-noise-meter.js`；复用采集模式，**不改**首页默认阈值 |
| SEO 正文 + FAQ（可见） | 新增 | 同页；可选 FAQ JSON-LD |
| sitemap / 内链 | 修复+新增 | `sitemap.xml`；`blog/classroom-noise-levels-guide` CTA；首页相关链（**最小改动**，非 Phase 1 大改版） |
| GA 事件 classroom_* | 新增 | 与现有 gtag 模式一致 |
| ShyCritters 卡 | 条件新增 | 默认关；站点 200 且文案一致后开 |
| 广告 | 约束 | 全屏无广告/推广 |

**验收（PRD）：** 可独立完成课堂任务、无游戏化依赖、可索引、首页无回归。

### Phase 3+ 

见 PRD；以 KEYWORD_MAP 无重复主目标为前提，先审计再改。

---

## 风险与未验证事项

| 风险 | 缓解 |
|---|---|
| 无 GSC 时误判排名原因 | 文档已禁止下结论；等数据 |
| Phase 2 与课堂竞品同质化 | 相对读数诚实 + RTSM 集群内链 |
| ShyCritters 不可用 | 推荐卡关闭 |
| Auto ads 进课堂全屏 | 实现时强制全屏 CSS/逻辑屏蔽推广 |
| 跳过 Phase 1 导致首页体验债 | 状态文档标明债项；不阻塞课堂页 |

---

## 下一阶段建议

1. 站长审阅四份文档 + 提供 §10 数据（至少 GSC 首页核心词 + Ahrefs classroom 词验证）。  
2. 书面确认：**进入 Phase 2**（及首页是否仅允许「加一条指向课堂工具的内链」）。  
3. Cursor 提交 Phase 2 实施计划（文件列表/复用模块/测试）后再编码。  
4. Phase 1 保持搁置直至单独批准。

---

## Commit / 推送

- Phase 0：提交升级文档至 GitHub，等待验收（按 PRD §11）。  
- 功能分支策略：Phase 2 起建议独立 commit；本 Phase 0 仅 `docs/upgrade/`。
