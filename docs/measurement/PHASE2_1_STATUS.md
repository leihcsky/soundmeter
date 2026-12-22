# Phase 2.1 状态：测量稳定性修复

- 日期：2026-12-21  
- 分支：`measurement-stability-v1`  
- 基线：Phase 2 `99389f9`  
- 范围：修复 Phase 2 审查提出的 9 项问题。不进入 Phase 3，不新增 Reset 按钮。  
- 约束：保留 Duration / Leq 显示；默认校准偏移仍为 80；保留 `offsetTest=113`；不按六组 NIOSH 数据做硬编码补偿；保留 PNG 报告、多语言和 SEO。  
- 生产：不合并 `master`，不部署。

## 任务 1：测量数据无限增长

- **修改文件**：`js/sound-meter.js`，`tests/sound-meter-baseline.test.js`，`tests/sound-meter-phase1.test.js`，`tests/sound-meter-phase1.1.test.js`，`tests/sound-meter-phase2.1.test.js`
- **原因**：Phase 2 去掉 100 条上限后，`updateStatistics()` 仍执行 `this.readings.push(db)`，长时间测量会让数组无限增长。
- **修复方式**：检查依赖后确认整轮 Leq / Min / Max / Duration 已改用累计能量和有效时长，不再需要全量历史读数。删除 `readings` 数组，不保留短缓存。Leq 继续使用 `sessionSumAPowerTime` 与 `validTimeSec`。
- **测试证据**：`keeps session statistics bounded after 1e6 updates and retains early energy`。先写入 100 次 80 dB，再做 100 万次 40 dB 更新；对象上不存在 `readings`；早期能量仍进入 Leq，结果与能量公式一致。
- **是否完成**：是
- **待实机验证事项**：连续测量 30 分钟以上，确认内存不随 Duration 线性增长，Leq 仍包含开始阶段能量。

## 任务 2：开发环境校准切换污染统计

- **修改文件**：`js/sound-meter.js`，`index.html` 及 `cn/ja/ko/de/fr/es/it/pt/ru/sv/tr/id/hu/el/ar/index.html`，`tests/sound-meter-phase2.1.test.js`
- **原因**：`applyDevelopmentTestOffsetDb()` 会在同一统计会话中改写本轮 offset。正式 Align / Reset 在用户取消确认后，页面仍关闭校准流程。
- **修复方式**：
  - 测量中切换 Test offset 80/100/113 时，保留麦克风连接，调用 `restartRoundKeepingCapture()` 新开独立统计会话。
  - 清空 Min、Max、Leq、Duration、平滑状态、历史曲线、旧快照和本轮诊断统计。
  - 已停止的旧快照继续绑定产生它的 offset，不被新参数重新解释。
  - `saveCalibrationOffsetDb()` / `resetCalibrationOffsetDb()` 在用户取消时返回 `false`；各语言页面据此保持弹窗打开，不改数据和显示。
- **测试证据**：`starts a new independent round when the development offset changes while measuring`；`does not close calibration UI or change data when the user cancels`。
- **是否完成**：是
- **待实机验证事项**：localhost `?diag=1` 测量中切换 Test offset 80/100，确认读数、Leq、Duration 从零开始，麦克风不断开；测量中 Align / Reset 后点取消，弹窗仍在且本轮统计不变。

## 任务 3：启动中资源释放

- **修改文件**：`js/sound-meter.js`，`tests/sound-meter-phase2.1.test.js`
- **原因**：`startMeter()` 在拿到 `owned.stream` 后仍等待 `AudioContext.resume()`。此时 Stop 无法立刻停掉尚未发布到 `this.mediaStream` 的音轨。
- **修复方式**：启动开始即把本次采集放入 `pendingCapture`。Stop、取消、`pagehide` / `beforeunload`、采集模式切换都会立刻 `disposeOwnedCapture(pendingCapture)`，不依赖 resume Promise 结束。resume 返回后若会话已过期，只释放自己的资源并返回 `{ stale: true }`。
- **测试证据**：`releases the microphone immediately if Stop happens while AudioContext.resume is pending`。resume Promise 未完成时调用 Stop，立即断言麦克风 track 已停止。
- **是否完成**：是
- **待实机验证事项**：授权麦克风后立刻连点 Stop；浏览器地址栏麦克风指示应马上熄灭。后台切走页面时同样释放。

## 任务 4：过期请求兼容回退隔离

- **修改文件**：`js/sound-meter.js`，`tests/sound-meter-phase2.1.test.js`
- **原因**：`acquireStream()` 在 `OverconstrainedError` 后直接回退 `getUserMedia({ audio: true })`，不检查 `sessionId`。旧请求 A 取消、新请求 B 成功后，A 的延迟约束错误会再打一次采集，并可能改写当前会话的 `constraintFallbackUsed`。独立复现时实际调用 3 次。
- **修复方式**：回退前检查当前请求 `sessionId`；过期则抛出原错误，不再二次 `getUserMedia`，也不改 `constraintFallbackUsed`。回退成功但会话已过期时，立即停止刚拿到的 tracks。诊断模式 restart 在 `startMeter()` 返回后若结果过期或当前未在运行，不再改写按钮状态。
- **测试证据**：`does not fall back or mutate a newer session after a stale OverconstrainedError`，`getUserMedia` 调用次数为 2，B 的 `constraintFallbackUsed` 仍为 false。`does not let a stale diagnostic restart overwrite the current button state`。
- **是否完成**：是
- **待实机验证事项**：在会触发约束回退的浏览器上快速 Stop/Start，确认不会出现第二次权限弹窗，诊断面板 fallback 标志属于当前会话。

## 任务 5：没有音频回调时的中断持续时间

- **修改文件**：`js/sound-meter.js`，`tests/sound-meter-phase2.1.test.js`
- **原因**：`noSignalMs` 只在 `processAudioFrame()` 里按块时长累加。AudioContext 挂起 1.55 秒且没有回调时，该值仍为 0。watchdog 使用 `Date.now()`，与回调时钟不统一。
- **修复方式**：用 `performance.now()` 作为单调时钟。中断开始记 `interruptStartedAt`，持续时间 = 现在 − 开始，不按 watchdog 次数累加。无回调超时从最后一次回调时刻起算。后台标签跳过 watchdog，回到前台重置回调时钟，避免误报。无效时长仍不计入 Duration 和 Leq。
- **测试证据**：`measures interrupt duration from a monotonic clock even without audio callbacks`。无回调推进 1.55 s 后 `noSignalMs >= 1500`；再次 tick 只增加实际经过时间；hidden 期间不继续累计；`validTimeSec` 不变。
- **是否完成**：是
- **待实机验证事项**：测量中手动挂起或拔插导致无回调超过 1 s，界面应显示中断/无信号，Duration 暂停。切到后台再回来不应立刻误报长时间无信号。

## 任务 6：Max 初始值

- **修改文件**：`js/sound-meter.js`，`tests/sound-meter-baseline.test.js`，`tests/sound-meter-phase2.1.test.js`
- **原因**：`maxValue` 初始化为 0。全程负数有效估算值会错误得到 Max = 0。
- **修复方式**：`maxValue` 改为 `-Infinity`。无有效数据时 Min、Max、Leq 显示 `--`。有效估算值按实际值进入统计，包括显示范围外的未钳位结果，不再用 0 填空。
- **测试证据**：`records negative valid estimates and shows -- when there is no data`。输入 -12.4 / -7.1 / -9.5 后 Max 为 -7.1，不是 0.0；重置后三项为 `--`。
- **是否完成**：是
- **待实机验证事项**：用很低的测试偏移或安静输入，确认负估算不会把 Max 显示成 0.0；未开始或刚开新一轮时统计为 `--`。

## 任务 7：不可变测量快照

- **修改文件**：`js/sound-meter.js`，`tests/sound-meter-phase2.1.test.js`
- **原因**：`freezeSessionSnapshot()` 返回普通对象，`Object.isFrozen(snapshot)` 为 false，后续操作可能改写已结束结果。
- **修复方式**：快照使用 `Object.freeze()`。报告和停止后的统计显示继续读取该快照。
- **测试证据**：`freezes an immutable stop snapshot`。`Object.isFrozen(snapshot) === true`；改写 `snapshot.leqDb` 抛错；之后继续更新统计或修改 offset 不改变已冻结 Leq。
- **是否完成**：是
- **待实机验证事项**：停止后下载 PNG，再改校准或开始新一轮，确认报告数字仍是刚结束那一轮。

## 任务 8：真实音频块积分连续性

- **修改文件**：`js/sound-meter.js`，`tests/sound-meter-phase2.1.test.js`，`tests/sound-meter-phase1.1.test.js`
- **原因**：原先 `onaudioprocess` 触发后读取 AnalyserNode 最近分析窗口，并用 `fftSize / sampleRate` 累计时间。主线程或回调延迟时，分析窗口可能与回调次数不对齐，存在重复积分、遗漏或时长偏差。同时两个 Analyser 都接到 ScriptProcessor，计量输入不是单一未混合音源。
- **审查结论**：
  - AnalyserNode 窗口是“最近 fftSize 个样本”的滑动视图，不是回调交付的非重叠块。回调晚到时，窗口可能已滑过中间样本；回调连发时，相邻两次可能重叠。
  - 用 `fftSize / sampleRate` 给每次回调记账，默认 2048/48 kHz 时单块约 42.67 ms；采样率或实际块长变化时，若仍按分析器 fftSize 计时，Duration / Leq 会偏。
  - ScriptProcessor 的 `inputBuffer` 按 `bufferSize` 给出连续非重叠块。把它作为计量时域输入后，块长和时间可以对齐。
- **修复方式**：未做大规模架构重写。测量路径改为：
  1. `javascriptNode` 只连接麦克风，避免双 Analyser 混音。
  2. 可视化 Analyser 与回退 `levelAnalyser` 仍接到静音增益，保持图谱工作。
  3. 有 `inputBuffer` 时，RMS、本文件 FFT 频谱和 A 计权都来自同一块；时长 = `inputBuffer.length / sampleRate`。
  4. 无事件对象的旧单测路径仍可读 AnalyserNode。
- **验证方法**：
  - 用不同 `sampleRate`（48000 / 44100）和块长（2048 / 1024）喂入非重叠 `inputBuffer`，断言 `validTimeSec = blocks * length / sampleRate`。
  - 有 `inputBuffer` 时，Analyser 的 time/frequency 读取若被调用则失败。
  - 启动后检查接到 ScriptProcessor 的边只有 `microphone`。
- **测试结果**：`integrates non-overlapping inputBuffer blocks using sampleRate and actual block length`、`connects the measurement processor to a single microphone source` 通过。原先把 240 帧 × 64/48000 ≈ 0.32 s 当成 10 s 中断的测试，已改为 `ceil(10 * sampleRate / blockLength)`。
- **剩余近似误差**：
  - 本文件 FFT 使用 Blackman 窗，幅度按 `1/N` 归一；与浏览器 AnalyserNode 的内部实现仍可能有小幅频谱差。A 计权用的是同块加权/未加权功率比，绝对标定差会被比值抵消一部分，但窗函数和实现差异仍可能带来约 0.1 dB 量级的计权比偏差，需实机对照。
  - ScriptProcessor 跑在主线程。主线程长时间卡顿时，浏览器可能丢块；丢掉的块不会被补积分，Duration 会短于墙上时钟。这是欠计，不是重复计。
  - 无 `inputBuffer` 的回退路径仍读 Analyser 窗口，只用于旧测试和异常回退。
- **是否需要后续迁移 AudioWorklet**：当前阶段不强制。若实机出现主线程卡顿丢块、Duration 明显短于实际测量时间，或需要更稳的音频线程积分，再迁移 AudioWorklet。本阶段保留 ScriptProcessor。
- **是否完成**：是（审查 + 有限度修复 + 测试）。AudioWorklet 列为后续项，不阻塞本次复审。
- **待实机验证事项**：48 kHz 与非 48 kHz 设备各测一段稳定声源，核对 Duration 是否接近实际有效时长；对照诊断面板 raw RMS 与听感；主线程压力下观察是否丢块。

## 任务 9：自动化回归测试

- **修改文件**：`tests/sound-meter-phase2.1.test.js`，以及 baseline / phase1 / phase1.1 中依赖旧 `readings` 或 0.32 s 伪 10 s 中断的断言
- **原因**：审查要求为上述修复提供可重复证据，并修正中断测试时长。
- **修复方式**：新增 Phase 2.1 回归，覆盖：
  - 100 万次统计更新内存有界
  - 测量中 offset 切换
  - 校准操作取消
  - 等待 resume 期间取消
  - 过期约束错误不回退
  - 无音频回调的持续中断
  - 负数输入统计
  - 快照不可变
  - 不同采样率和实际音频块长
  - 新旧测量统计独立
  - 启动停止连续 20 次
- **测试证据**：
  - `npm test`：66 通过 / 0 失败
  - `npm run build`：通过
- **是否完成**：是
- **待实机验证事项**：见各任务；自动化通过不等于实机偏差已经消失。

## 未完成项

无代码未完成项。下列事项必须实机确认，不能用本次自动化代替：

1. 长时间测量内存与 Leq 稳定性  
2. 开发 offset 切换和校准取消的真实页面流程  
3. resume 等待中 Stop 后系统麦克风指示立即消失  
4. 真机约束回退与快速重启  
5. 无回调中断超过 1 s 的提示与 Duration 暂停  
6. 负数或超范围估算的显示  
7. 停止后 PNG 报告不被后续操作改写  
8. 真机 Duration 与音频块连续性，以及是否出现主线程丢块  

本阶段未做：Phase 3、Reset 按钮、AudioWorklet 迁移、生产部署、合并 `master`。
