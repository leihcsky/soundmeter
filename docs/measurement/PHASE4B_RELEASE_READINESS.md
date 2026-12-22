# Phase 4B 发布就绪说明

- 日期：2026-12-22  
- 分支：`measurement-stability-v1`  
- 对照生产：`origin/master`（`a100fc9`）  
- 上一阶段：Phase 4A（`53acadd`，默认校准 113）  
- 范围：默认校准值最终调整、校准数据保护、URL 参数安全、Reset 交互、16 语言一致性、发布前验收。  
- 未做：不合并 `master`，不部署生产，不改 A 计权 / Leq / RMS / 采集算法，不按环境音量做经验补偿。

## 1. 本次修改摘要

1. 将正式默认 calibration offset 从 113 调整为 **110**。  
2. 保护已有用户主动保存的有效校准，包括恰好为 113 的记录。  
3. 修复诊断面板在 `offsetTest` 已生效时仍显示 `test offset active: no` 的问题，并增加 `calibration source`。  
4. 禁用生产与普通 URL 中的 `?cal=` 校准覆盖，避免静默改写正式校准。  
5. 统一校准值合法性校验：有限数字，范围 60–200，拒绝 `110abc` 等宽松解析。  
6. 将测量工具相关原生 `alert` / `confirm` 替换为自定义 Dialog 与 Toast。  
7. 16 个语言首页共用 `js/sound-meter.js`，并完成本阶段新增文案本地化。  
8. 核心测量算法保持冻结。安静环境读数仍可能偏高，本阶段不加额外补偿。  
9. 后续小修复：手动校准不再把计算结果静默截断到 60–200；超出范围时拒绝保存，保留原校准和当前会话，并在 `calibrationMsg` 显示本地化提示。  
10. 后续小修复：自定义 Dialog 与原生 `confirm` 都不可用时取消操作；`showModal()` 异常时清理对话框状态，不自动执行重置。

## 2. 修改文件清单

- `js/sound-meter.js`
- `index.html` 及 `cn/` `ja/` `ko/` `de/` `fr/` `es/` `it/` `pt/` `ru/` `sv/` `tr/` `id/` `hu/` `el/` `ar/` 共 16 个语言首页
- `tests/sound-meter-a-weighting.test.js`
- `tests/sound-meter-phase2.test.js`
- `tests/sound-meter-phase2.1.test.js`
- `tests/sound-meter-phase3.1.test.js`
- `tests/sound-meter-phase4a.test.js`
- `tests/sound-meter-phase4b.test.js`（新增）
- `docs/measurement/PHASE4B_RELEASE_READINESS.md`（本文件）

未改 URL 路径、sitemap、robots、其他工具页、A 计权公式、Leq 积分、RMS、平滑时间常数和底层音频采集。`css/style.css` 的 Tailwind 重建差异已还原，未纳入本阶段交付。

## 3. 默认校准值调整说明

同一台 Windows 参考电脑上，Phase 4A 默认 offset 113 与 NIOSH Sound Level Meter 的对照为：

| 场景 | NIOSH LAeq | 网站 Avg(Leq) |
| --- | ---: | ---: |
| 安静房间 | 46.9 | 59.6 |
| 正常说话 | 68.9 | 71.7 |
| 外部播放音乐 | 70.9 | 73.6 |
| 外部粉红噪音 60 dBA | 61.3 | 65.8 |
| 外部粉红噪音 70 dBA | 70.5 | 73.6 |

据此将默认值从 113 调整为 110。这是当前设备实测后的经验性默认值，不是适用于所有设备的专业校准值，也不是标准规定值。

行为约定：

- 新用户首次测量使用 110。  
- 无有效校准记录时使用 110。  
- Reset Calibration 恢复 110。  
- 普通 Reset Measurement 保留当前校准。  
- 默认值唯一来源为 `SoundMeter.defaultCalibrationOffsetDb`。  
- 校准存储版本保持 **3**，不因本次默认值调整升级版本。  
- 手动校准结果必须通过 `SoundMeter.parseCalibrationOffsetDb`，合法范围为有限数字 60–200。  
- 计算结果超出该范围时拒绝保存，不再使用 `Math.max(60, Math.min(200, offsetNew))` 静默截断。  
- 拒绝保存时保留原有有效校准，不重置测量会话，校准窗口保持打开，并在 `calibrationMsg` 显示本地化提示。

## 4. 用户校准数据兼容说明

1. 已保存的有效 version 2 / version 3 校准继续使用，不因默认值改为 110 而改写。  
2. **不会**把已有自定义 offset 统一减去 3。  
3. **不会**因为保存值恰好为 113 就覆盖该值。浏览器实测：写入 version 3 / 113 后刷新，仍为 113，状态显示 `Alignment: +3.0 dB`，来源 `user-aligned`。  
4. 未标记或非 2/3 版本的旧记录，继续沿用 Phase 4A：备份到 `soundmeter_calibration_legacy_backup`，活动校准回退到当前默认 110，并提示重新 Align reading。不做 +33 平移。  
5. 旧版自动保存的默认值与用户主动校准，若无法可靠区分，优先保护已保存记录。当前实现中，默认值本身不会自动写入 localStorage；已保存的合法 version 2/3 值一律视为用户校准。  
6. 刷新页面、关闭后重新打开，读取同一套 localStorage 逻辑。

## 5. URL 参数安全修复说明

| 参数 | 生产 / 普通访问 | localhost 开发 |
| --- | --- | --- |
| `?cal=` | 忽略，不覆盖、不写入正式校准 | 同样忽略 |
| `?offsetTest=` | 忽略 | 仅内存覆盖，不写 localStorage |
| `?diag=1` | 不能打开诊断面板 | 可打开 localhost 诊断面板 |

其他规则：

- 诊断面板 Test offset 按钮仅 localhost 可用，来源记为 `development-panel`。  
- URL `offsetTest` 生效时，来源记为 `development-url`，即使测试值等于新默认 110，也显示 `test offset active: yes`。  
- 去掉测试参数后，恢复正式校准逻辑。  
- 浏览器实测：`http://localhost:8080/?diag=1&offsetTest=110` 显示  
  `calibration offset: 110`  
  `default calibration offset: 110`  
  `calibration source: development-url`  
  `test offset active: yes`  
  `test offset value: 110`  
  且未改写 localStorage。  
- 浏览器实测：已保存 113 后访问 `?cal=80`，仍为 113，存储未被改写。

校准入口统一校验：localStorage、手动保存、URL、诊断面板、旧版迁移。合法值为有限数字且位于 60–200。`NaN`、`Infinity`、负数、空字符串、`null`、`undefined`、`999`、`110abc` 均拒绝。无效本地数据安全回退，不覆盖其他仍有效的校准记录。

## 6. Reset UI 优化说明

测量工具相关确认改为原生 `<dialog>` 自定义样式，成功反馈改为约 2.6 秒自动消失的 Toast。未引入 React 或其他 UI 框架。

- Reset Measurement：有有效数据时先确认；取消不改数据；确认后清空本轮统计、图表和历史，保留校准。测量中 Reset 后继续测量；停止后 Reset 保持停止。无数据时 Reset 禁用。  
- Reset Calibration：独立确认文案；恢复默认 110。若正在测量且本轮已有统计，确认框会说明当前统计也会清空，避免新旧校准混在同一轮。停止后的报告快照继续绑定产生该结果时的校准值。  
- 支持 Escape 取消、默认聚焦 Cancel、关闭后恢复原按钮焦点、`aria-live` Toast、`prefers-reduced-motion`。  
- 日语页原先在脚本加载失败时使用 `alert()`，已改为 `console.error`。  
- 其他工具页的 `alert` / `prompt` 未改。浏览器麦克风权限流程未改。  
- 若自定义 Dialog 无法使用且原生 `confirm` 也不可用，确认操作返回取消。  
- `showModal()` 执行异常时清理 `dialogOpen`、事件监听器和焦点状态，不自动执行重置。

## 7. 16 个语言版本验收矩阵

说明：

- **静态**：源码检查脚本引用、DOM、默认 fallback、Dialog 文案、无原生 alert。  
- **模拟自动**：Node 测试与本地 HTTP 拉取页面 / 脚本。  
- **浏览器**：Cursor 内置浏览器实际打开页面并操作。  
- **未验证**：未做真实麦克风或该语言页的完整浏览器操作。  
- 模拟或静态通过 **不等于** 真实声压级准确性已验证。

| Language | Page | Measurement Script | Default Offset | Reset | Calibration | Dialog | Toast | Localization | Report | SEO | Result |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| English | `/` | 静态+HTTP+浏览器：共享 `sound-meter.js?v=20261222p4b2` | 静态+浏览器：110 | 静态+模拟自动；浏览器确认无数据时禁用 | 浏览器：113 保留，`?cal=80` 无效 | 浏览器：自定义确认、Cancel、Escape | 浏览器：恢复默认后 Toast 文案出现 | 英文原文 | 静态：报告控件仍在；真实导出未在本阶段重测 | Title/H1/canonical 对生产未改 | 静态 / 模拟 / 浏览器通过；真实麦克风未验证 |
| Arabic | `/ar/` | 静态+HTTP+浏览器 | 浏览器：110 | 静态+模拟；浏览器重置按钮禁用可见 | 静态+浏览器默认来源 | 浏览器：RTL 移动端确认框 | 静态文案已本地化；本页未再点确认看 Toast | 阿拉伯语 | 静态控件存在 | 核心 SEO 对生产未改 | 静态 / HTTP / 浏览器布局通过；真实麦克风未验证 |
| Chinese | `/cn/` | 静态+HTTP+浏览器 | 浏览器：110 | 静态+模拟；浏览器重置按钮禁用可见 | 浏览器打开重置校准确认 | 浏览器：中文确认框 | 静态文案已本地化 | 简体中文 | 静态控件存在 | 核心 SEO 对生产未改 | 静态 / HTTP / 浏览器通过；真实麦克风未验证 |
| German | `/de/` | 静态+HTTP+浏览器 | 浏览器：110 | 静态+模拟；浏览器重置按钮禁用可见 | 静态 | 静态文案；本页未再点开确认框 | 静态 | 德语 | 静态控件存在 | 核心 SEO 对生产未改 | 静态 / HTTP / 浏览器打开通过；真实麦克风未验证 |
| Greek | `/el/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 希腊语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Spanish | `/es/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 西班牙语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| French | `/fr/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 法语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Hungarian | `/hu/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 匈牙利语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Indonesian | `/id/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 印尼语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Italian | `/it/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 意大利语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Japanese | `/ja/` | 静态+HTTP+浏览器 | 浏览器：110 | 静态+模拟；浏览器重置按钮禁用可见 | 静态 | 静态文案；本页未再点开确认框 | 静态 | 日语；原 `alert` 已移除 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP / 浏览器打开通过；真实麦克风未验证 |
| Korean | `/ko/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 韩语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Portuguese | `/pt/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 葡萄牙语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Russian | `/ru/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 俄语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Swedish | `/sv/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 瑞典语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |
| Turkish | `/tr/` | 静态+HTTP | 静态：110 | 静态+模拟 | 静态 | 静态 | 静态 | 土耳其语 | 静态 | 核心 SEO 对生产未改 | 静态 / HTTP 通过；浏览器操作与真实麦克风未验证 |

16 个语言首页均引用同一份测量脚本，没有发现旧版内联测量算法或错误相对路径。仓库中无 Service Worker。

## 8. 与生产分支的 SEO 差异报告

对照 `origin/master`（`a100fc9`）检查 16 个语言首页：

- HTML Title、Meta Description、H1、canonical、hreflang、Open Graph、Twitter Card、JSON-LD：未改。  
- 首页介绍首段：未改。  
- H2：未改。  
- `sitemap.xml`、`robots.txt`：未改。  
- Google Analytics、Google AdSense：仍在。  
- URL 路径：未改。

Phase 4B 本身只增加测量操作文案、Dialog / Toast、校准 fallback 和脚本缓存参数，没有重写 SEO 正文。

相对生产分支，测量稳定性系列阶段已经留下、且本阶段继续保留的功能性差异包括：

- 测量控件、Reset、Duration、报告快照、校准状态等功能 UI。  
- 英语首页有一处 H3 从 `What the PDF Captures` 调整为 `What the PNG Report Captures`，这是更早阶段把 PDF 报告改为 PNG 后的事实性修正，不是本阶段 SEO 重写。  
- Phase 4A 已做过的最小准确性说明修正，本阶段未再扩写。

未新增 Professional-grade accuracy、Guaranteed ±1 dB、Certified sound level meter、NIOSH approved 一类承诺。

### 仍建议人工决定的既有正文矛盾

以下内容在生产页已存在，本阶段按 SEO 冻结要求未改写。仅列出最小修改建议：

1. 英语 FAQ “Is this sound meter accurate?” 仍写 *good estimations* / *professional-grade devices*。建议以后改成与当前实现一致的参考估计说明，避免被理解成精度承诺或专业仪器对比。  
2. 英语 “How it works” 仍写 *calibration algorithm designed to approximate standard room acoustics* 和 *best-fit curve*。当前实现是 A 计权 + 单一 offset，建议以后改成设备灵敏度差异 + Align reading。  
3. 部分语言页仍有同类旧表述，例如韩语校准说明中的 best-fit 曲线。建议按各语言做同等最小修正。

## 9. 自动化测试执行结果

命令：`npm test`  
结果：**111 通过 / 0 失败**

新增 `tests/sound-meter-phase4b.test.js` 覆盖：

- 新用户默认 110，Reset Calibration 恢复 110  
- 已保存 113 不被改成 110  
- version 2 校准保留，普通 Reset 不清校准  
- 未标记旧记录迁移到 110 且不平移  
- 非法校准值拒绝  
- 生产环境 `?cal=` / `offsetTest` 不污染存储  
- localhost `offsetTest=110` 时诊断来源正确  
- 去掉测试参数后恢复用户校准  
- Reset 取消 / 确认  
- 无数据时 Reset 禁用  
- 16 语言首页静态一致性  
- 对生产 Title / Description / H1 / canonical 的冻结检查  
- 校准结果超出 60–200 时拒绝保存，并保留已有校准与当前会话  
- 自定义 Dialog 与原生 `confirm` 都不可用时取消 Reset  
- `showModal()` 异常时清理对话框状态且不重置会话

既有 A 计权、Leq、Reset、报告、断开显示测试继续通过。这些测试验证程序行为与计算一致性，不是声学计量证明。

项目没有 Playwright 依赖，未新增该框架。

## 10. 浏览器测试结果

预览：`http://localhost:8080`

已实际完成：

- 英语页 `?diag=1&offsetTest=110`：诊断来源显示正确，Reset 在无数据时禁用。  
- 英语 Reset Calibration：自定义对话框、默认焦点在 Cancel、Cancel 不改校准、Escape 关闭对话框并保留校准弹层。  
- 确认 Reset Calibration 后出现 Toast 文案 `Calibration restored to default.`，校准为 110。  
- 保存 113 后刷新仍为 113；`?cal=80` 不能覆盖。  
- 中文页默认 110，确认框为中文。  
- 阿拉伯语 RTL、375px 宽度下确认框无横向溢出，按钮可换行。  
- 德语、日语首页可打开，共享脚本 200，默认 110。  
- 16 个语言首页 HTTP 200，均引用 `sound-meter.js?v=20261222p4b`（当时版本）。本次后续小修复将缓存参数更新为 `sound-meter.js?v=20261222p4b2`，静态检查已覆盖；本轮未重新做浏览器逐页点击。

未完成：

- 真实麦克风授权后的 Start / Stop / 运行中 Reset。  
- 真实环境声压级对照。  
- 除英语、中文、阿拉伯语、德语、日语外，其余语言页未逐页做浏览器点击。  
- Firefox / Safari 未测。

浏览器中的模拟或空闲状态检查，不能当作真实声压级准确性证明。

## 11. 生产构建结果

命令：`npm run build`  
结果：**通过**（Tailwind CSS 压缩成功）

构建产生的 `css/style.css` 差异已还原。本阶段 Dialog / Toast 样式由 `sound-meter.js` 注入，不依赖本次 CSS 重建。

## 12. 已知问题及限制

- 110 只来自当前一台 Windows 参考设备的经验对照，不能外推为所有麦克风的统一灵敏度。  
- 安静房间相对 NIOSH 仍明显偏高。本阶段按算法冻结要求，没有增加安静环境补偿。  
- 浏览器麦克风灵敏度、残留自动增益、摆放位置都会造成设备间差异。  
- 本工具是日常环境噪音参考，不是认证声级计。  
- localhost 访问过 `?diag=1` 后，sessionStorage 可能继续显示诊断面板，直到 `?diag=0`。生产域名不能靠 URL 打开该面板。  
- Node 测试环境没有 `HTMLDialogElement`，自动化确认走 `confirm()` 回退；真实浏览器走自定义 Dialog。  
- 其他工具页仍可能保留原生 `alert` / `prompt`，不在本次范围。

## 13. 尚需人工实测的项目

请在独立审核后，用同一参考设备复测：

1. 安静房间  
2. 正常说话  
3. 外部音乐  
4. 外部粉红噪音 60 / 70 dBA  

同时确认：

- 首次打开使用 110  
- 普通 Reset 保留校准  
- Reset Calibration 恢复 110  
- 已保存的 113 或其它自定义值刷新后仍在  
- 运行中 Reset 后继续测量，且不重新申请麦克风  
- 停止后 Reset 回到待测量，统计清空  
- 拒绝麦克风权限、无设备、轨道中断  
- 页面切后台后恢复  
- Stop 后麦克风释放  
- 报告数据与当前测量结果一致  
- 移动端真实设备上的 Dialog / Toast  

建议继续记录 NIOSH LAeq 与网站 Avg(Leq)。默认 110 是否作为生产值，以最终实机结果为准。

## 14. 发布建议

P0 对照：

| 项 | 结果 |
| --- | --- |
| 默认 offset 为 110 | 通过 |
| 已有用户校准不被错误覆盖 | 通过（自动化 + 浏览器 113 保留） |
| 生产 URL 不能污染校准 | 通过（自动化；生产域名实站未部署验证） |
| 测量核心功能正常 | 自动化通过；真实麦克风未验证 |
| Reset 不残留旧统计 | 自动化通过；真实麦克风运行中 Reset 未验证 |
| Reset 使用自定义确认框 | 浏览器通过 |
| 全部语言页面功能一致 | 静态 + HTTP 通过；浏览器抽查英 / 中 / 阿 / 德 / 日 |
| 新增交互文案已本地化 | 静态通过 |
| 无核心 SEO 意外修改 | 通过 |
| 无已知严重读数异常或资源泄漏 | 自动化回归通过；实机长测未做 |
| 必要自动化测试通过 | 通过 |
| 生产构建成功 | 通过 |

P1：英语 / 中文桌面与阿拉伯语移动端 Dialog 已看过；完整无障碍读屏、其余语言长文本、真实移动设备仍待人工确认。

**发布状态：READY FOR MANUAL VERIFICATION**

代码和自动化验收已完成，但真实麦克风、实机对照和其余语言页浏览器点击尚未完成，因此不能标记为 READY FOR RELEASE。当前也没有已知阻断发布的代码失败，故不是 BLOCKED。

等待最终复审及人工实测后再决定是否合并生产。不要自行部署。

## 15. 回滚方案

1. 代码回滚：将 `measurement-stability-v1` 恢复到 Phase 4A 提交 `53acadd`，默认值回到 113。  
2. 若已错误发布，回退到发布前生产提交，并清理 CDN / 浏览器对 `sound-meter.js?v=20261222p4b2` 的缓存。  
3. 用户校准：version 2 / 3 记录在 110 与 113 两套默认值之间都继续有效，回滚不需要迁移用户自定义 offset。  
4. 未标记旧记录仍走备份 + 重新对齐，回滚后默认值变回 113，已备份数据保留。  
5. 不要用 `?cal=` 做回滚或批量改用户校准。
