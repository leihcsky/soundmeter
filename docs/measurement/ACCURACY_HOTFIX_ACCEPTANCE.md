# 测量精度热修复验收记录

- 日期：2026-12-23
- 分支：`measurement-accuracy-hotfix`
- 对照生产：`origin/master`（`c28c01e`）
- 状态：等待最终审核。未合并 `master`，未部署。

## 本次修复内容

1. **越界帧不再进入可信 Min/Max。** 越界、无效采样不再写成可信的最小值或最大值。不把读数钳到固定下限。
2. **新增 300 ms 采集预热。** 预热从首次收到音频处理数据开始，按实际采样时长累计。48 kHz、2048 点一帧时为 8 帧、约 341.3 ms。预热期间不累计正式 Min、Max、Avg、有效时长和历史曲线，界面显示麦克风初始化状态。预热结束后清空平滑器、频谱历史和正式累积状态。
3. **Reset 保持采集链。** 采集持续有效时，普通 Reset 只清空正式统计，不重新申请麦克风，也不重新执行完整预热。若 Reset 或校准重启发生在预热中，预热继续完成。
4. **诊断增强。** 新增预热时长、预热帧数、预热异常帧、正式测量起始帧和时间、首个正式读数、前 10 个音频帧、前 10 个正式帧、预热前后最小/最大读数。`session A-weighting correction dB` 改为同一正式会话的 A 计权数字 Leq 减去未计权数字 Leq，使用未舍入的累计能量；没有有效数据时显示 `--`。单帧 `A-weighting correction (dB)` 保留。
5. **本地 DSP 自测。** 仅 localhost 可用，复用生产 `analyzeFrame` 与 `accumulateValidBlock`。
6. **本地双声道诊断。** 仅 `diag=1&stereoDiag=1` 且为 localhost 时启用。正式声道混合逻辑未改。
7. **缓存。** 测量 JS 版本更新为 `sound-meter.js?v=20261223acc3`。CSS 版本保持 `style.css?v=20261222p4b4`。

保持不变：默认 offset 110、正式用户校准、A 计权公式、Leq 能量累计、SEO 正文、广告代码、网站布局。没有浏览器专属 offset，也没有低声级人为补偿。

## 自测结果

localhost DSP 自测覆盖 44100 Hz 与 48000 Hz。Chrome 与 Firefox 均为 `pass=20 fail=0`。

| 信号 | 采样率 | 结果 |
| --- | --- | --- |
| 1000 Hz sine，RMS 约 0.01 | 48000 | A 计权修正约 0 dB，估算约 70 dB |
| 1000 Hz sine，RMS 约 0.01 | 44100 | A 计权修正约 0 dB，估算约 70 dB |
| Digital silence | 44100 / 48000 | 保持无效 |
| Near-zero startup frames | 44100 / 48000 | 不可报告 |
| Startup transient sequence | 48000 | 预热期间不进入 Min |

相同数字输入下，Chrome 与 Firefox 的自测结果差值远小于 0.1 dB。

自动化测试：142 通过，0 失败。`npm run build` 成功。

## 真实设备结果

同一台 Dell、Realtek 内置麦克风、默认 offset 110。

| 浏览器 | 首次启动 | 第一次 Reset | 第二次 Reset | NIOSH |
| --- | --- | --- | --- | --- |
| Firefox | 78.8 | 76.4 | 76.1 | 70.1 |
| Chrome | 75.1 | 75.1 | 75.2 | 70.5 |

Firefox 启动预热已消除此前 -97.6 和 8.2 这类异常 Min。持续采集后，两个浏览器最终读数差距约 0.9 dB。

## 开发诊断入口

`diag=1`、`selfTest=1`、`stereoDiag=1`、`offsetTest` 仅在 `localhost`、`127.0.0.1`、`[::1]`、`::1` 可用。正式域名不能通过这些参数开启。

## 已知局限

- 网站读数相对 NIOSH 仍偏高约 5–8 dB。本轮决定停止进一步调整核心算法，未做环境拟合补偿。
- 持续采集后，Firefox 与 Chrome 仍有约 0.9 dB 差距。
- 300 ms 预热只能覆盖启动初期的过渡采样。若设备启动过渡更长，仍可能进入正式统计。
- 正式路径仍是 `createScriptProcessor(2048, 1, 1)`。双声道到单声道的浏览器混合只在本地诊断模式中观察，未改正式声道处理。
- DSP 自测验证的是数字测量算法，不能替代声学校准。
- 诊断面板仅供本地开发使用。
