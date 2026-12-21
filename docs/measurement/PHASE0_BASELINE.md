# Phase 0 基线：测量稳定性与会话管理

- 日期：2026-12-21  
- 分支：`measurement-stability-v1`（本地，未推送、未部署）  
- 起始提交：`a100fc9691adae7c14bccce982ace233c1accee2`（`master` / `origin/master`，`classroom noise meter完善`）  
- 生产版：保持 `master` 不变，供原始数据对照测试

## 预览与测试命令

```text
npm test
npm run build
# 静态预览（任选其一）
npx --yes serve -l 8080
python -m http.server 8080
```

- 生产对照：https://realtimesoundmeter.org/  
- 本地开发预览：http://localhost:8080/  
- 诊断视图：仅 localhost / 127.0.0.1，手动打开  
  `http://localhost:8080/?diag=1`  
  关闭：`?diag=0`  
  线上域名即使带 `?diag=1` 也不会出现诊断面板

共享脚本：`js/sound-meter.js`、`js/visualizer.js` 被英语首页及 `de/fr/es/it/sv/cn/ja/ko/ru/pt/hu/el/ar/tr/id` 加载。`ja`/`el` 带 `?v=20260208` 缓存参数。后续改共享 JS 时这些语言页会一起受影响。

本页报告实际是 **html2canvas 导出 PNG**，不是 jsPDF。报告数字来自 DOM 的 `#avgValue` / `#minValue` / `#maxValue`，不读图表缓存，也没有独立快照。

---

## 源码核对（相对 PRD）

| PRD 描述 | 2026-12-21 源码 | 结论 |
|---|---|---|
| 重新开始会清空部分统计 | `startMeter()` 重置 `minValue`/`maxValue`/`readings`/`leqPower` | **仍存在**：统计会清，但图表不清 |
| 图表可能跨轮残留 | `AudioVisualizer.historyData` 只在 `init` 填 0，之后只 `push/shift`；`startMeter` 不重置 | **仍存在** |
| Avg 只取最近 100 个 dB | `updateStatistics`：`readings.length > 100` 则 `shift()`，再算术平均 | **仍存在** |
| 停止时移除末尾 12 个读数 | `stopMeter`：`readings.length > 15` 时 `slice(0, length-12)`，改写 Avg 和 Current | **仍存在** |

### 额外发现（Phase 1/2 相关，本阶段不修）

1. **采集默认值**：`getUserMedia({ audio: true })`，未关闭 echoCancellation / noiseSuppression / autoGainControl。  
2. **虚构读数**：分析器缺失、RMS≤0、平滑功率≤0 时直接 `return 25`。显示再 `clamp` 到 0–130。低但非零的输入若算出负 dB，会被抬到 **0**。这与用户看到的 **0～80 跳变** 相容，但是否就是该路径仍待实机诊断。  
3. **平滑绑在回调上**：`leqPower` 使用固定 `alpha=0.85`，每个 ScriptProcessor 回调更新一次。回调频率随采样率变化（48 kHz / 2048 ≈ 23.4 Hz；44.1 kHz ≈ 21.5 Hz），不是固定时间常数。  
4. **Avg 不是 Leq**：对最近窗口的显示 dB 做算术平均。  
5. **Min 初值**：`minValue` 从 `Infinity` 起；第一帧就会写入。若第一帧是假 25 或被抬到 0，Min 会被污染。  
6. **麦克风未释放**：保存了 `mediaStream` 仅供诊断读取；`stopMeter` 仍不 `getTracks().stop()`，也不在停止后把 stream 置空。  
7. **ScriptProcessor 接到扬声器**：`javascriptNode.connect(audioContext.destination)`，可能把处理后的麦克风信号送回输出。  
8. **历史轴不是真实 30 秒**：`maxHistoryPoints=300` 按“约 10 次/秒”估算；实际按音频回调推进，窗口长度随设备变化。图表把空位当 0 连线。  
9. **校准**：Align reading 用当前 Avg（受 100 点窗口影响）改 offset，测量中立即生效；Reset calibration 把 offset 回到 80。校准逻辑在各语言页内联脚本中，不在 `sound-meter.js`。  
10. **无 Reset 测量按钮**；停止后再 Start 会清统计，但图表仍可能残留。  
11. **启动无防抖**：权限请求期间可重复点击。  
12. **报告可在 readings 非空时下载**；停止时即使未走“丢 12 点”分支，只要 `readings.length > 0` 也会启用下载。

---

## 可复现测试

命令：`npm test`

新增 `tests/sound-meter-baseline.test.js`，锁定**当前缺陷仍在**，避免后续阶段误以为已经修好：

- 最近 100 点窗口改变 Avg  
- 停止丢弃末尾 12 点并改写 Avg/Current  
- `startMeter` 清统计但不清图表  
- 图表跨轮残留旧点  
- 无分析器时返回假 25  
- 默认约束仍是 `{ audio: true }`  
- 非 localhost 诊断关闭  
- 报告读 DOM  
- 停止路径仍不释放音轨  

这些测试**不能**证明 Windows 11 上的 0～80 跳变已被修复。声学结论必须实机对照。

---

## 诊断视图（仅开发环境手动开启）

实现：`js/sound-meter.js`。默认测量路径不变；仅在 localhost 且 `?diag=1` 时每秒刷新：

- 请求的 captureMode（default / processing_off）  
- `getSettings()` 中的 echoCancellation / noiseSuppression / autoGainControl（true / false / unknown）  
- sampleRate、AudioContext.state、轨道 readyState/muted  
- 原始 RMS / dBFS、A 计权能量、平滑后能量  
- 校准偏移、截断前 dB、显示 dB、fallback 原因  
- 有效秒数、帧数、无效帧数、图表点数  

同一版本可切换：

- **Default capture · new round** → 重新 `getUserMedia({ audio: true })`  
- **AEC/NS/AGC off · new round** → 显式请求三项为 false  

每次切换都会先 Stop 再 Start，相当于新开一轮。处理开关的 `getSettings()` 若缺字段，记为 `unknown`，不能当成已关闭。

---

## 排查表

| 观察 | 更可能的位置 | 下一步 |
|---|---|---|
| 诊断里 raw RMS 已间歇接近 0，默认采集时更明显 | 浏览器/系统处理、同机播放被 AEC 吃掉、设备选错 | 对比 processing_off；区分同机 vs 外部播放；查 Windows 增强 |
| raw RMS 稳定，显示仍在 0～80 跳 | 25 回退、0 下限截断、alpha 平滑、A 计权近似、校准偏移 | 看 fallback 计数、dbBeforeClamp vs 显示值 |
| 轨道 muted / ended / context suspended | 采集中断被当成有效声级 | Phase 1 应断开曲线，不得写假读数 |
| 三项处理字段为 unknown | 浏览器未报告设置 | 不得宣称已关闭 AEC/NS/AGC |
| 只有停止瞬间数字跳变 | 丢弃末尾 12 点并改写 Current | 属统计口径问题，不是采集跳变 |
| 第二次测量曲线还在走上一轮 | historyData 未清 | 属会话隔离问题 |

---

## 未验证项（待实机）

- Windows 11 + Chrome/Edge 上，默认采集 vs 关闭处理时 `getSettings()` 实际值  
- 同机播放女声 / 粉红噪音时，raw RMS 是否被 AEC/NS 打到近零  
- 0 dB 与 25 dB 假读数各自出现的比例  
- 外置麦、手机麦、笔记本麦差异  
- 停止后 Windows 录音指示是否仍亮（音轨未 stop）  
- ScriptProcessor 接 destination 是否造成可闻回授或测量污染  
- 真实 30 秒窗口与当前 300 点窗口的时间误差  
- 多语言首页在共享 JS 变更后的回归  
- 生产 Auto ads / 缓存对诊断开关无影响（诊断仅 localhost）

---

## 本阶段未改动

- 未改 Title / H1 / URL / SEO 正文 / 广告 / 其他工具  
- 未改课堂噪声计  
- 未部署生产  
- 未提交、未推送（等审查）  
- 未修跳变、未修统计口径、未加 Reset（留给 Phase 1–3）

## 回退

```text
git checkout master
# 或保留分支但不合并
```

本地预览关掉 `?diag=1` 即回到普通测量界面。生产 `master` 未被本分支改写。
