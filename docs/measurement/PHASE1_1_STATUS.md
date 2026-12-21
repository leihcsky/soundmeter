# Phase 1.1 修复记录

- 日期：2026-12-21  
- 分支：`measurement-stability-v1`  
- 范围：仅修复 Phase 1 审查发现的 3 个问题，不进入 Phase 2/3  
- 生产：不合并 `master`，不部署

## 1. P0 信号中断后恢复仍受旧平滑功率影响

**根因**  
无效帧不参与统计，但 `analyzeFrame()` 在全零、静音、挂起等路径提前返回，没有把 `leqPower` 置空。恢复后的第一帧继续用 `alpha=0.85` 与中断前功率混合。独立复现：80 dB → 约 10 秒全零 → 40 dB，恢复首帧约 79.29 dB。

**方案**  
- 正常连续音量变化：继续平滑。  
- 孤立异常帧（单帧非有限值）：保留平滑器，下一有效帧仍衔接。  
- 真实中断（全零/非正 RMS、轨道静音、上下文挂起、回调超时、轨道结束，或连续第二帧无效）：立即 `invalidateSmoothing()`。  
- 恢复后第一个有效块因 `leqPower === null` 重新初始化。  
- 不清空中断前已完成的 Min/Max/readings。  
- 不用固定等待、虚构读数或强制限跳。

**测试**  
`tests/sound-meter-phase1.1.test.js`：双向 10 秒中断、连续 80→40、单帧异常、静音/解除静音。

## 2. P0 旧异步请求可能释放新一轮资源

**根因**  
`startMeter()` 在 `resume()` 之后若发现会话过期，会调用全局 `releaseCaptureResources()`。`toggleMeter()` / 诊断切换的 `catch` 也会释放**当前**会话。复现：A 未完成 → 取消 A → B 已拿到麦克风 → A 失败返回 → B 的 stream 被停，但 `isRunning` 仍为 true。

**方案**  
- 每次启动持有独立 `owned` 资源（stream/context/nodes）。  
- 过期成功或失败只 `disposeOwnedCapture(owned)`，只释放自己创建的资源。  
- 过期路径不再改新会话的 `mediaStream`、`isRunning`、按钮或弹错误。  
- `toggleMeter()` 的 catch 不再二次释放；过期 `startMeter()` 返回 `{ stale: true }` 而不是抛错。  
- 启动中再次点击 Start 会取消当前启动。

**测试**  
旧请求延迟成功、延迟失败、快速切换采集模式、resume 期间取消并重启、连续启停 20 次。

## 3. P1 AudioContext 挂起后可能没有音频回调

**根因**  
挂起判断写在 `onaudioprocess` 里。上下文真正挂起后可能不再回调，界面会停在旧读数。

**方案**  
- 监听 `AudioContext.statechange`。  
- 监听 track `mute` / `unmute`。  
- 前台 800ms 无回调则判定 `callback_timeout`。  
- 后台标签页跳过超时检测；回到前台时刷新回调时间戳，降低节流误判。  
- 中断时显示 `--` 并提示；恢复后失效化平滑状态。  
- 停止、切换、页面离开时移除监听并清除 watchdog。

**测试**  
无 `onaudioprocess` 时触发 suspend，读数变为 `--` 且 `leqPower` 为空。

## 测试结果

```text
node --test tests/sound-meter-baseline.test.js tests/sound-meter-phase1.test.js tests/sound-meter-phase1.1.test.js
npm test
npm run build
```

- 测量模块：23 通过 / 0 失败  
- 完整 `npm test`：37 通过 / 0 失败  
- `npm run build`：通过  

自动化不能代替 Windows 11 实机声学对照。

## 仍待实机验证

- 真实麦克风中断/恢复后，首帧是否跟上新声级，而不是拖着旧平滑值  
- 快速连点 Start/Stop、诊断模式切换时，系统麦克风指示与页面状态是否一致  
- Chrome/Edge 后台标签、睡眠唤醒后挂起/恢复提示是否及时且无误报  
- 同机播放场景下的 0～80 跳变是否仍存在（属采集链路，不是本阶段统计口径）

## 明确未改

- Average / Leq / Reset / Duration  
- SEO、首页主体布局、其他工具  
- PNG 报告格式  
- 诊断面板与 Browser default / Processing off 对照  
