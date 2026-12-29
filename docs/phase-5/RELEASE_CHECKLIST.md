# Phase 5D Final 发布检查

当前仅开发分支，未上线。原基线 691f45e。产品负责人接受单设备证据限制，见 DEFAULT_ACCURACY_REVIEW.md。旧 Dell 高估是重点风险。

## 发布前

- 核对 npm test、npm run build、python docs/phase-5/check.py、git diff --check。Cloudflare Pages 本地模拟端口 8795，外部 Playwright Core 和 Chrome 执行 node tests/signal-browser.cjs。自动化使用合成输入。
- 核对 16 个首页、长翻译和 RTL、360/390/768/1024/1440px、四个内容页、六份历史 CSV 和两份模板。核对 JS 与 meter-ui.css 版本 5d1，公共 style.css 保持原版本及内容。内部文档和测试路径应为 404。公网 URL 不得启用诊断和实验偏移。
- 真人最小复测：同一 Windows Chrome 关闭本地实验参数，核对默认 120、安静与稳定声源、旧自定义值、后台重试、独立验证完成、普通重置与恢复默认。Firefox 和 Edge 实机兼容性尚待确认。
- 独立复审后由负责人决定是否上线。实际发布时才填写 Changelog 日期。

## 发布后待执行

- 新旧浏览器缓存分别核对 HTML、JS、CSS 版本与 MIME、主要页面样式、内部路径保护及对齐入口。若 CDN 返回旧内容，先核查缓存键并刷新相关资源。
- 关注旧设备高估、高声级提示、低值不可用、黄色提示频率、既有校准丢失及报告不一致。禁止把单机结果推广为准确率。
- 快速回退只需将 js/sound-meter.js 的 DEFAULT_OFFSET_DB 改回 110。同步更新默认值断言、说明和资源版本，重新构建并复测。不要批量修改用户配置或重算历史报告。完整回退基线为 691f45e。
