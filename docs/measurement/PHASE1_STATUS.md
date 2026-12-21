# Phase 1 状态：采集稳定性与异常处理

- 日期：2026-12-21  
- 分支：`measurement-stability-v1`  
- 生产 `master`：未合并、未部署  
- 报告格式：仍为 html2canvas PNG，未引入 PDF 依赖

## 本阶段完成

### Phase 0 遗留

1. 诊断面板改为保留最近 30 秒摘要（有界缓存，不保存原始音频，不上传）。新增 Zero reading / Clamped low / Fallback 计数、raw dBFS 与截断前 dB 的 min/max、Last anomaly、Longest zero duration。低但有效的非零输入不记为故障。  
2. 图表状态改为读取顶层 `AudioVisualizer`，并区分 placeholder / live / gap。  
3. 停止、切换采集、启动失败、页面销毁时释放 tracks、AudioContext、节点和 ended 监听；启动加锁；旧 session 回调不得写入新一轮。

### Phase 1

- 默认 `getUserMedia` 使用 `ideal: false` 请求关闭 echoCancellation / noiseSuppression / autoGainControl。  
- `getSettings()` 分别记录 true / false / unknown；缺字段不当成已关闭。  
- 仅对约束不兼容回退一次 `{ audio: true }`。  
- 开发诊断保留 **Browser default** 与 **Processing off** 对照，每次切换新开一轮。  
- 取消无效输入时的固定 25 dB；取消把显示值抬到 0 的截断。  
- 全零块、静音轨、结束轨、非有限数、上下文挂起：显示 `--`，不计入统计，曲线断开。持续约 1 秒无信号时提示检查输入设备。  
- ScriptProcessor 经 0 增益节点接到 destination，避免把麦克风回放到扬声器。

## 未做（留给 Phase 2/3）

- Avg 仍是最近 100 个显示值的算术平均  
- 停止时仍丢弃末尾 12 点并改写 Current  
- 重新 Start 仍不清图表历史  
- 无 Reset 按钮、无 Duration、报告仍读 DOM  

## 测试

```text
npm test
npm run build
```

自动化通过不等于 Windows 11 实机跳变已消失。

## 待实机验证

- Chrome/Edge 上 `getSettings()` 是否真正为 false，或缺字段为 unknown  
- 同机播放时 Browser default vs Processing off 的 raw RMS 是否仍间歇归零  
- 关闭处理后，0～80 跳变是否仍在；若 raw RMS 稳定，再查计权/平滑/偏移  
- 停止后系统麦克风指示是否熄灭  
- Firefox / 移动端权限与全零块表现  
- 多语言首页共享 JS 回归；`ja`/`el` 已把缓存参数改为 `v=20261221`
