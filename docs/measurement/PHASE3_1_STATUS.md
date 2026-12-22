# Phase 3.1 状态：导出隔离、布局与文案修复

- 日期：2026-12-22  
- 分支：`measurement-stability-v1`  
- 范围：只做 Phase 3.1 针对性修复。不进入 Phase 4，不合并 `master`，不部署生产。  
- 未改：A 计权核心算法、Leq 能量积分、默认校准偏移量 80、`offsetTest=113`、音频采集与资源管理、广告、URL、SEO 主体及其他工具。

## 修复内容

1. **PNG 报告异步导出状态污染（P1）**  
   每轮统计会话分配独立 `roundId`，停止时写入不可变快照。导出开始时冻结该快照并启用 `reportExportLock`。导出成功只在所属 `roundId` 仍是当前已停止结果时，才把 `reportExported` 设为 true。旧导出回调不能改写新一轮的 `hasUnsavedResults()`。导出期间禁用 Save Report，按钮文案切换为本地化的 Generating…。成功、失败、同步异常都会释放锁并恢复按钮。导出锁持有期间，其他轮次不能覆盖正在导出的报告内容。

2. **桌面端测量区域布局（P1）**  
   去掉读数列 `overflow-hidden`。主分贝值与音量等级拉开间距。统计、Leq 说明和校准入口改为卡片全宽显示，Alignment / Align reading / How it works 完整可见。保留品牌配色和主视觉，未靠裁切隐藏必要内容。

3. **移动端测量布局（P1）**  
   移动端声音图标改为 64px。主分贝数字仍是最醒目元素。Min、Avg (Leq)、Max、Duration 独立占满卡片宽度，保持 2×2。Leq 说明完整换行显示。校准入口单独占一行。Start/Stop 独占一行，Reset 与 Save Report 第二行各占一半。

4. **PNG 报告**  
   主指标改为 Equivalent Sound Level (LAeq)，并标明估算、仅供参考。报告不再展示历史曲线，已删除“最近 30 秒”条件说明。日期只保留一处，开始/结束时间、Duration 和数据完整性仍在明细区。安全结论改为谨慎参考文案。继续使用 PNG 和不可变快照。

5. **报告文案事实修正**  
   16 个语言首页中与报告导出相关的 PDF 表述已改为 PNG / Sound Level Report。未改 Title、H1、canonical、URL 和核心 SEO 主题。

6. **多语言错误提示**  
   16 个语言首页补齐 `errorNoSignal`、`statusSignalInterrupted`、`errorTrackEnded`、`statusNotReady`、`statusOutOfRange`、`errorMicDenied`、`errorMicNotFound`、`errorMicBusy`、`errorMicConstraint`，以及 `saveReport`、`generatingReport`、`reportMetricLabel`、`reportEstimateNote`。非英语页面不再回退到英文。

## 测试证据

- `npm test`：84 通过 / 0 失败  
- `npm run build`：通过  
- 新增 `tests/sound-meter-phase3.1.test.js`：延迟 Promise 下，测量 A 导出完成后，测量 B 仍保持未保存；重复点击复用同一次导出；失败和同步异常后恢复按钮；成功导出只标记所属轮次。  
- 真实浏览器检查：320 / 375 / 390 / 768 / 1024 / 1440；英语、德语、中文、阿拉伯语 RTL。覆盖初始、测量中、停止后、Reset 后、100.0 / 120.0 三位数读数、长状态提示和报告导出。测量卡片内未见元素溢出、读数与等级重叠、校准入口裁切或按钮不可点。  
- 英语页实测：Save Report 导出期间显示 Generating… 且按钮禁用；完成后恢复 Save Report。Reset 后仍在测量，校准保持 Alignment: Default。

## 截图

本地预览：`http://127.0.0.1:8765/index.html`

- 桌面测量中：`docs/measurement/phase3.1-screenshots/desktop-measuring.png`  
- 桌面 1024 三位数读数：`docs/measurement/phase3.1-screenshots/desktop-1024-120.png`  
- 桌面 1440 测量读数区：`docs/measurement/phase3.1-screenshots/desktop-1440-measuring.png`  
- 平板 768 三位数读数：`docs/measurement/phase3.1-screenshots/tablet-768-120.png`  
- 移动测量中：`docs/measurement/phase3.1-screenshots/mobile-measuring.png`  
- 移动 120.0 与长状态：`docs/measurement/phase3.1-screenshots/mobile-120-long-status.png`  
- 320px 长状态：`docs/measurement/phase3.1-screenshots/mobile-320-long-status.png`  
- 德语 320px：`docs/measurement/phase3.1-screenshots/mobile-de-320.png`  
- 中文 375px：`docs/measurement/phase3.1-screenshots/mobile-cn-375.png`  
- 阿拉伯语 375px RTL：`docs/measurement/phase3.1-screenshots/mobile-ar-375.png`  
- PNG 报告：`docs/measurement/phase3.1-screenshots/desktop-png-report.png`

## 剩余问题

- 未进入 Phase 4，未合并 `master`，未发布生产。  
- 768px 宽度下，站点顶部桌面导航仍可能造成页面级横向滚动；测量卡片本身未溢出。该导航不属于本阶段测量区修复范围。  
- 很短的实测会话仍可能被现有完整性规则标为数据不完整；本阶段未改该判定。  
- 安静环境底噪、高音量音乐及人声低估仍待后续实机验证。  
- 请在独立复审通过前继续停留在本开发分支。
