# P0：A 计权公式错误修复记录

- 日期：2026-12-21  
- 分支：`measurement-stability-v1`  
- 对照基线：Phase 1.1 提交 `52815a9eca9b8036d92142c6f673d8dd4de5e1b4`  
- 生产：不合并 `master`，不部署  
- 范围：只修 A 计权数学与相关诊断/校准兼容，不提前改 Average / Leq / Reset / Duration 的 Phase 2/3 口径

## 1. 问题与根因

`js/sound-meter.js` 的 `aWeightingDb()` 按 IEC 61672-1 实现 A 计权。标准分子是：

```text
RA(f) = (12194.217² × f⁴) / [(f² + 20.598997²) × √((f² + 107.65265²)(f² + 737.86223²)) × (f² + 12194.217²)]
A(f) = 20 × log10(RA(f)) + 2.00
```

代码里 `f4_2` 已经是 `12194.217²`，但分子写成了：

```js
const numerator = f4_2 * f4_2 * f2 * f2;
```

正确应为：

```js
const numerator = f4_2 * f2 * f2;
```

多乘的一次 `f4_2` 使每个频率的 A 计权都恒定偏高：

```text
20 × log10(12194.217²) ≈ 163.45 dB
```

独立复核旧函数：

| 频率 | 旧公式 | 修正后 | IEC 标称 |
|---|---:|---:|---:|
| 31.5 Hz | +123.92 dB | -39.52 dB | -39.4 dB |
| 63 Hz | +137.23 dB | -26.22 dB | -26.2 dB |
| 125 Hz | +147.26 dB | -16.19 dB | -16.1 dB |
| 250 Hz | +154.77 dB | -8.67 dB | -8.6 dB |
| 500 Hz | +160.20 dB | -3.25 dB | -3.2 dB |
| 1000 Hz | +163.45 dB | 0.00 dB | 0.0 dB |
| 2000 Hz | +164.65 dB | +1.20 dB | +1.2 dB |
| 2500 Hz | +164.72 dB | +1.27 dB | +1.3 dB |
| 4000 Hz | +164.41 dB | +0.96 dB | +1.0 dB |
| 8000 Hz | +162.30 dB | -1.15 dB | -1.1 dB |
| 10000 Hz | +160.95 dB | -2.49 dB | -2.5 dB |

## 2. 对计算链路的影响

链路为：时域 RMS² → 频谱功率 → 乘预计算 A 计权功率权重 → `ratio = weighted / unweighted` → `A计权功率 = 未计权功率 × ratio` → 平滑 → `10×log10(power) + 校准偏移`。

旧公式让所有功率权重大约放大 `10^16.345`。相对曲线形状仍在，但 ratio 几乎总是远大于 100，再被硬截成 100。结果是：

- 实机诊断：`raw RMS = 6.063e-3`，`raw dBFS = -44.35`，`A-weighted power = 3.676e-3`
- `3.676e-3 / (6.063e-3)² = 100`，与上限完全吻合
- A 计权被等效成“平坦响应 + 固定 +20 dB”
- 低频本应衰减到 0.01 以下的正常 ratio，也被下限 0.01 挡住

因此旧版常见额外约 20 dB，并不是麦克风突然准了 20 dB。

## 3. 修正方案

1. 改正分子，权重预计算继续用 `10^(A(f)/10)`。  
2. 去掉 `0.01~100` 截断，避免再用上下限掩盖公式或频谱错误。低频按真实 A 计权衰减。  
3. 频谱缺失或 ratio 非有限时，记录 fallback，不把异常伪装成正常计权。  
4. 显示值仍用平滑后的 A 计权功率；`getUnsmoothedAWeightedPower()` 提供未平滑块功率，供后续 Leq 使用。当前 Avg 仍是 Phase 1 的最近 100 点算术平均，等 Phase 2 再改。  
5. 诊断面板增加 Unweighted power、A-weighted power、ratio before/after clamp、A-weighting correction、Calibration offset。去掉截断后，before 与 after 应相等。

## 4. 校准偏移

默认偏移仍是 **80**。未经实机对照，不改成 100。

开发切换（仅 localhost / 127.0.0.1）：

```text
http://localhost:8080/?diag=1
面板按钮：Test offset 80 / Test offset 100
或 URL：?diag=1&offsetTest=100
```

测试偏移只作用于当前开发会话，不写入 `localStorage`。

旧数据迁移：

| 存储 | 处理 |
|---|---|
| 无版本号、但已有 `soundmeter_calibration_offset_db` | 视为 legacy。保留原数字，不自动 +20。诊断显示 `legacy/unversioned` |
| 用户重新 Align 或 Reset calibration | 写入 `soundmeter_calibration_version=2` |
| 新默认测量 | 继续用 80，直到实机决定是否调整 |

原因：旧校准是对着“错误公式 + ratio=100”的读数做的。直接把 80 改成 100，或把旧偏移一律 +20，都会在未验证设备上引入新偏差。修复后读数可能明显下降，需要用同一声源对照 Phase 1.1 与本修复。

## 5. 测试

```text
node --test tests/sound-meter-a-weighting.test.js
npm test
npm run build
```

标准频点容差 0.2 dB。合成信号测试使用真实 `precomputeAWeighting()`，覆盖单频、混合频率、粉红噪音、44100/48000 Hz 和不同振幅。

- A 计权专项：8 通过 / 0 失败  
- 测量相关（含 baseline / Phase 1 / Phase 1.1 / A 计权）：31 通过 / 0 失败  
- 完整 `npm test`：45 通过 / 0 失败  
- `npm run build`：通过  

自动化不能代替 Windows 11 实机。

## 6. 仍需实机验证

- 修复后默认 80 的实时读数，是否比 Phase 1.1 低约 20 dB  
- 同一粉红噪音 / 语音，对照手机 NIOSH 与本页  
- `offsetTest=100` 是否只适合作为候选，而不是立即改默认  
- 旧 localStorage 校准用户是否需要重新 Align  
- 低频为主的声源是否按 A 计权正常下降，而不是被抬高  
- 诊断里 before/after ratio 是否一致，且 1 kHz 附近 correction 接近 0 dB

## 7. 基线保留

实机对照请继续使用 Phase 1.1：

```text
git checkout 52815a9
```

该提交仍含错误 A 计权，专门用作修复前基线。当前开发继续留在 `measurement-stability-v1`。
