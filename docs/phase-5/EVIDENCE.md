# 原始证据摘要与复算口径

observations.csv 为内部脱敏汇总，37 行，非 37 个独立设备或独立会话。单台新 Windows 11、Intel 智音技术麦克风阵列，参考为 iPhone NIOSH，粉红噪音由外部设备播放。增强状态与场景按用户实验步骤标注，不能从网页读取；浏览器版本、有效时长仅在有日志时填写。对照时长和麦克风间距未全部核实。不要将 NIOSH 当绝对真值。

| 来源 | 用途与限制 |
|---|---|
| D1D2D3D4.txt | D1/D2 房间，D3/D4 粉红噪音。Firefox / Edge 分开测。D5 为口述观察，说话时恢复，停下后消失，无逐帧记录 |
| E1-result.txt | A 纯噪、B 加人声、C 停止说话，三次累计快照。左右 RMS 和相关性仅采样瞬间，不支持以混合抵消解释这几个异常点 |
| E2-result.txt | 原标签重复，按实际 captureMode 区分 A 默认与 B processing_off。两轮都出现严重异常 |
| E3-result.txt、F1RESULT.txt | 按 D3、E3-B、F1-A、F1-B 顺序开关增强。Firefox 两次开均异常，两次关均为零低值。单机观察。E3-B/C 网站差 0.19 dB 不代表准确性 |
| F2RESULT-NEW.txt | Firefox 关闭增强的独立六档。剔除旧 F2RESULT.txt 的累计快照。首尾网站差 29.7 dB，参考全范围 0.5 dB |
| 三轮测试记录.txt、第二轮诊断结果.txt | Chrome G 默认组，H 增益组，I 关闭增强。G6/G10 空白略过。H5 只有手录，其余五组有效时长 32.469–49.664 秒。I 与 G 非同步，不做因果承诺 |

字段：id 为实验编号。browser、scenario、enhancements、input_volume 为浏览器、声源、系统增强、系统输入档位。niosh_laeq 与 web_avg 是手录 dBA，delta_db 为后者减前者。mode 是浏览器采集策略，与系统增强分别记录。offset 为校准常数。valid_s 是复制日志时有效音频秒数；frames、invalid、below_counter 是历史总帧和计数。coverage_pct 是原有效音频覆盖率。raw_min_dbfs / raw_max_dbfs、digital_leq、peak_dbfs 是数字幅度相关指标（digital_leq 未加权）；diag_leq 是日志中的校准 Leq。clipped 为削波样本数。末三列为立体声抽样。空白表示未获取或不适用，不能填 0。显示与诊断可能存在读取时刻及精度差异。

使用 python docs/phase-5/check.py（Python 3 标准库）复算。G 组 MAE 为 11.5375 dB，保留两位为 11.54；日常 15.87，粉红噪音 8.94。旧聊天中的 11.51 和部分模拟值不要沿用。H6–H1 网站增加 30.4 dB，同期参考增加 1.7 dB，偏差变化 28.7 dB。不同声源或独立场次不要拼接成连续录音。历史摘要不具备完整时序，不足以重建窗口或验证具体检测阈值。使用明确标注的合成时序测试状态机。
