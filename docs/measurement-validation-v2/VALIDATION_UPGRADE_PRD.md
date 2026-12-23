# RealTimeSoundMeter 测量验证内容更新

在 measurement-accuracy-hotfix 上完成英文内容与下载资料更新，提交并推送后等待复审。Cloudflare 合并主干即部署，本阶段禁止合并或发布。

## 页面与资料

按本目录英文稿的插入说明转为现有语义 HTML，注释仅供编辑。先检查分支已有文案，合并重复内容。保留原文、导航和原有锚点，纠正与新证据冲突的绝对承诺并列入报告。不要生成独立 Markdown 网页。

| 页面源文件 | 英文稿 | 要求 |
|---|---|---|
| validation.html | validation-update.md | 原实测后、SOP 前，四组数据、图表与下载 |
| methodology.html | methodology-update.md | 声级计章节内，说明初始化和算法验证 |
| accuracy.html | accuracy-update.md | 原实测结论后，补充浏览器差异与用户操作 |
| blog/online-decibel-meter-accuracy-test.html | article-follow-up.md | 原文末尾相关文章前，保留 12 月 22 日首发与六组原测 |
| changelog.html | changelog-update.md | 实际发布日期条目，置于 2026-12-22 前，已有同版条目则整合 |

四份 CSV 原样复制到公开静态目录，URL 为 /data/validation/2026-12- 加原文件名。文件名分别为 dsp-verification.csv、browser-comparison.csv、continuous-measurement.csv、startup-stability.csv。各表下放对应下载链接。禁止链接内部 docs、原始日志、私人邮件或设备标识。不要将附件、内部稿和 CSV 加入 sitemap。

## 证据边界

- 20 个用例各跑两个浏览器，40/40 通过。两个采样率，最后两项仅 48 kHz。0.278 dB 仅为已测纯音最大绝对计算偏差，任何位置都不可写成设备精度、认证或 NIOSH 背书。数字测试未核实浏览器版本，不补写。
- 保留单台 Dell 的局限。A1–C2 属于预热前，E1–E6 属于预热后。分别使用各轮记录的版本，Firefox 146 与 162 不要统一。各浏览器分开录制。差值按展示值网站减手机，勿混用诊断精度。不得把差异归因于单一机制、推荐固定浏览器补偿或承诺 Reset 提升准确性。
- E3 与 E6 网站均值相差 0.9 dB，各自减手机后差值相差 1.3 dB。仅这两轮有精确有效时长。启动异常与平均偏差分开解释。D1–D4 声道排查和手机单次观察仅供内部使用。
- 遇到缺失数据保留空值。缺少发布日期时在交付报告注明等待发布日确认，页面不放占位符。发布前核对 Changelog 日期、文章 dateModified、可见日期和 sitemap 实际修改页的 lastmod，保留 datePublished。

## 展示与范围

验证页使用稿中四个稳定 ID digital-signal-verification、cross-browser-comparison、continuous-measurement、startup-stability，方法页使用 digital-reference-checks。提供页内导航。数字验证区用紧凑布局展示 40/40、2 个浏览器、2 个采样率、纯音最大偏差 0.278 dB，紧邻麦克风限制说明。

用轻量 HTML 或 SVG 展示两图。频率图以零为基线，按五个频率并列两个采样率的绝对偏差。连续测量图按 E1–E3、E4–E6 分组展示起始及两次 Reset 后相对手机的偏差，明确两组非同步，禁止跨组连线。保留可抓取的完整 HTML 表格、单位、表头作用域和图注，颜色之外有文字标识。移动端仅表格容器允许横向滚动，键盘可用。无需新增依赖。

不新建文章，不改首页及 16 个语言首页版本、工具逻辑、offset 110、预热、仅本地诊断限制、广告、统计、Title/H1、canonical 或 hreflang。复用现有样式，保留共享 CSS 查询版本 20261222p4b4，新增样式限定页面作用域。核对已有本地化对应页，差异列入报告，勿批量改写。

## 验收与交付

1. 执行 npm ci、npm test、npm run build。按项目现有方式验证构建产物，检查五页及跨页锚点、无控制台错误、无重复 ID，四份 CSV 返回 200 和 text/csv，内容与源文件逐字节一致，数据行数依次 40、6、6、5。
2. 在桌面与 360px 手机视口检查图表、表格、下载和键盘焦点，留存截图供复审。确认原六组实测与新结果分开，结构化数据和正文一致。
3. 仅提交本次改动。报告提交 SHA、改动清单、测试结果、预览路径、待确认项与发布日复核事项。无法执行的检查如实标明。等待复审。
