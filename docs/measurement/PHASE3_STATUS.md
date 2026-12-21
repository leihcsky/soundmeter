# Phase 3 状态：Reset、Duration 与报告

- 日期：2026-12-21  
- 分支：`measurement-stability-v1`  
- Phase 2.1 实机基线：`019c8b2`（保留，便于独立预览和对照）  
- 范围：Reset、统计区、显示清理、PNG 报告、多语言、诊断补充。不改 A 计权、Leq 积分和默认 Offset 80。  
- 生产：不合并 `master`，不部署。

## 本阶段完成

1. **Reset 按钮**  
   首页测量控制区增加带旋转箭头图标的 Reset。桌面端 Start/Stop 为主按钮，Reset 为浅色描边次级按钮，Save Report 保持原样式。移动端主按钮独占一行，Reset 与 Save Report 第二行各占一半。悬浮 Start/Stop 继续与主按钮同步。

2. **严格重置规则**  
   - 初始：Current / Min / Avg / Max 为 `--`，Duration 为 `00:00`，Reset 与 Save Report 禁用。  
   - 测量中 Reset：不停止麦克风、不重新申请权限、不重建 AudioContext，保留校准，立即新开一轮。清空统计、历史曲线、旧快照、平滑状态、诊断统计和旧等级颜色。新有效块到达前 Current 显示 `--`。提示 “Measurement reset. Still measuring.”，无阻塞确认框。  
   - 停止后 Reset：清空本轮统计、曲线和报告资格，恢复初始界面。有未保存结果时先确认。  
   - 停止后再 Start：成功则自动清空旧数据；失败则保留上一轮完整结果和下载资格。  
   - 普通 Reset 不清除校准，也不与 Reset calibration 混用。

3. **统计区与 Duration**  
   保留 Min、Avg (Leq)、Max、Duration。测量卡片内 2×2 排列，避免桌面左栏四列把 Duration 裁切，移动端同样 2×2。Duration：空为 `00:00`；不超过 1 小时 `mm:ss`；超过 1 小时 `hh:mm:ss`；信号中断期间暂停有效时长。界面提供 Leq 与瞬时读数的简短区分说明。

4. **显示遗留**  
   所有新统计会话入口统一清理显示：Start、Reset、Align reading、Reset calibration、开发环境 Offset 切换。各语言首页初始 Current 为 `--`。

5. **PNG 报告**  
   继续使用 html2canvas PNG，不新增 PDF。报告只读取停止时的不可变快照，包含日期、开始/结束时间、有效时长、Min、Avg (Leq)、Max、校准状态、缺失/不完整说明、品牌地址和参考性说明。导出时不重新计算。历史曲线若展示，注明仅代表最近 30 秒。无有效数据不能保存。

6. **多语言**  
   覆盖 `index.html` 及 cn/ja/ko/de/fr/es/it/pt/ru/sv/tr/id/hu/el/ar。新增按钮、提示、确认框、报告标签已本地化。已抽查德语长文本和阿拉伯语 RTL 移动布局。

7. **诊断（仅开发面板）**  
   补充 Wall-clock duration、Valid audio duration、Missing duration、Valid audio coverage %、Input peak dBFS、Clipped sample count/ratio，并复用整轮未计权 / A 计权数字 Leq。不展示在普通用户界面，不上传音频或诊断数据。

## 测试

- `npm test`：79 通过 / 0 失败  
- `npm run build`：通过  
- Phase 3 回归覆盖：测量中 Reset 不重新申请麦克风、保留校准、第一帧不受上一轮平滑影响、清空统计/图表/报告、停止后 Reset 恢复初始、连续 Reset 20 次、无数据不能保存、导出期间新测量不污染旧报告、校准确认取消保留原数据、新会话首帧前 Current 为 `--`、启动失败保留上一轮结果、全语言首页与移动布局。

## 预览截图

本地预览：`http://127.0.0.1:8765/index.html`  
Phase 2.1 对照请检出 `019c8b2`。

- 桌面初始：`docs/measurement/phase3-screenshots/desktop-initial.png`  
- 桌面测量中：`docs/measurement/phase3-screenshots/desktop-measuring.png`  
- 桌面 Reset 后：`docs/measurement/phase3-screenshots/desktop-after-reset.png`  
- 桌面停止后：`docs/measurement/phase3-screenshots/desktop-stopped.png`  
- 桌面 PNG 报告：`docs/measurement/phase3-screenshots/desktop-png-report.png`  
- 移动初始：`docs/measurement/phase3-screenshots/mobile-initial.png`  
- 移动测量中：`docs/measurement/phase3-screenshots/mobile-measuring.png`  
- 移动 Reset 后：`docs/measurement/phase3-screenshots/mobile-after-reset.png`  
- 移动停止后：`docs/measurement/phase3-screenshots/mobile-stopped.png`  
- 移动 PNG 报告：`docs/measurement/phase3-screenshots/mobile-png-report.png`

## 实机数据

Phase 2.1 第二轮 NIOSH LAeq 对照已追加到 `docs/measurement/REAL_DEVICE_BASELINE_AWEIGHTING.md`，与第一轮 Avg 口径分开记录。本阶段未根据该数据修改算法，未增加底噪扣除、非线性补偿或分段校准。默认 Offset 仍为 80；Offset 113 仅作为当前测试设备候选。

## 未做 / 待复审

- 未进入 Phase 4 声学补偿或 AudioWorklet 迁移  
- 未合并 `master`，未发布生产  
- 安静环境底噪、高音量音乐及人声低估仍待后续实机验证  
- 请在独立复审通过前继续停留在本开发分支
