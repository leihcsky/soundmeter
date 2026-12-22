# Phase 2 状态：统一测量与统计

- 日期：2026-12-21  
- 分支：`measurement-stability-v1`  
- 实机对照基线：`docs/measurement/REAL_DEVICE_BASELINE_AWEIGHTING.md`  
- A 计权公式修复：`4b82e62`  
- Phase 1.1 基线：`52815a9`  
- 生产：不合并 `master`，不部署

## 本阶段完成

1. **低音量频谱人为下限**  
   不再把非有限或过低的频谱 bin 抬到 `minDecibels`。静音 bin 功率记为 0。`levelAnalyser.minDecibels` 降到 -240，减少分析器自身截断。禁止用环境底噪最低显示值掩盖安静房间偏差。

2. **整轮 Leq**  
   每个有效音频块累计未平滑 A 计权功率 `P × dt`。  
   `Leq = 10 × log10(sumEnergy / validTime) + C`。  
   本轮校准偏移在开始时固定。界面 `Avg (Leq)` 显示一位小数。

3. **Min / Max / Duration**  
   Min/Max 取本轮全部有效平滑读数的未取整极值。Duration 为有效音频时长，中断暂停。停止时冻结最后一份有效结果，不再丢弃末尾 12 点，也不改写 Current。

4. **历史曲线**  
   按真实时间戳绘制最近 30 秒，缺口断线，不补零。新一轮开始时清空上一轮曲线。

5. **校准**  
   默认偏移仍为 80。`offsetTest` 与诊断面板测试偏移保留。测量中应用或恢复校准时，若本轮已有数据，先确认再新开一轮。Offset 113 只是当前测试设备候选值，未写入默认值。未按六组 NIOSH 数据做补偿曲线。

6. **诊断**  
   保留原始 RMS/dBFS、计权修正、校准偏移。新增整轮未计权等效数字声级、整轮 A 计权等效数字声级、有效采样时长。

7. **报告与多语言**  
   仍导出 PNG。统计区在各语言首页增加 Duration，Avg 标明 Leq。

## 未做（留给 Phase 3）

- Reset 按钮与停止后清空流程  
- 报告中的起止时间、有效时长、缺失区间说明  
- 窄屏 2×2 统计布局

## 测试命令

```text
node --test tests/sound-meter-phase2.test.js
npm test
npm run build
```

- 完整 `npm test`：54 通过 / 0 失败  
- `npm run build`：通过  

自动化通过不等于安静房间偏差已经消失。Phase 2 完成后需按实机基线复测。
