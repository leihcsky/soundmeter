# RealTimeSoundMeter Upgrade PRD v1.0

- 项目：https://realtimesoundmeter.org/
- 日期：2026-12-16
- 执行对象：Cursor（开发）、站长（SEO、研究与推广）
- 状态：待基线审计；本文为阶段实施方案，不代表已核验当前仓库或线上实现。

## 1. 背景与目标

网站曾达到约1500日用户，近期核心词排名下滑。此前讨论中记录了 soundmeterx.com、noisemeter.co、sounddecibelmeter.com、decibelshield.app 等竞争者，以及 Hearing Test、Speaker Test、Decibel Chart、Mic Test 等工具集群。上述为历史观察，不作为当前排名或流量的实时证据。Classroom Noise Meter 曾观察到较低KD及潜在搜索量，开发前重新验证。

目标：恢复首页 sound meter / decibel meter 竞争力；扩大课堂噪声场景流量；强化测量透明度和原创证据；改善已有工具的任务完成率；维持广告收入并验证记录/报告需求。不是承诺排名或流量恢复。

### 产品边界

- 首页保持直接可用的 Sound Meter，不改成工具目录或品牌宣传页。
- 保留既有 URL、语言版本、索引资产、广告配置和有效功能；未经审计不得批量改 Title/H1/canonical。
- RTSM Classroom Noise Meter 是实用型工具；ShyCritters 是独立游戏化产品，分仓部署，不复制其孵化、图鉴或栖息地系统。
- 浏览器麦克风读数不能默认视为经过校准的真实 dB SPL；不得宣称符合专业声级计标准、法律取证或医学诊断能力。
- 不扩展到音视频下载、转换、编辑等无关领域，不引入强制登录。

## 2. 阶段总览

|阶段|交付|负责人|建议工期|
|---|---|---|---|
|0|基线审计及实施清单|Cursor + 站长|1–2天|
|1|首页体验、测量及技术SEO修复|Cursor|3–5天|
|2|Classroom Noise Meter|Cursor|3–5天|
|3|已有工具集群与内链|Cursor + 站长|3–5天|
|4|测量方法与原创验证|站长 + Cursor|1–2周|
|5|外链、GEO、持续观测|站长 + Cursor|持续|
|6|Noise Log / Report 验证型MVP|Cursor + 站长|通过需求门槛后|

工期为估算，不是承诺；Phase 4、5 的准备工作可与开发并行。每阶段单独提交并验收。

## 3. Phase 0 — 基线审计（必须先执行）

### 3.1 仓库及线上盘点
- 列出真实技术栈、路由、语言、音频模块、广告组件、部署、测试及现有功能；禁止假设使用某框架或重新搭建。
- 对首页及主要工具记录桌面/移动截图、首屏操作、权限流程、错误提示、读数算法、校准、统计、广告布局。
- 导出 sitemap、canonical、hreflang（若有）、robots、状态码、重定向、结构化数据；检查孤立页面和重复意图。
- 对历史竞争者及当前 SERP 前10逐项比较：首屏可用性、实时反馈、统计、校准、历史记录、移动端、信任信息、广告干扰。记录日期、地区、设备及实际URL，不凭印象打分。

### 3.2 数据基线（站长提供）
- GSC 最近90天及前90天，另取28天对比；按页面、查询、国家、设备、日期导出。首页单独分析 sound meter、decibel meter、online sound meter 等词组，区分曝光下降、排名下降、CTR下降及搜索需求变化。
- GA4：自然搜索/AI引荐/直接访问，落地页、参与率、工具启动率；AdSense：页面RPM、收入、展示及广告位置；Ahrefs：竞争词、外链新增/丢失及目标页面。
- 记录已有埋点及缺失数据；禁止把缺失数据填为0。建立 baseline.md 和 keyword-page-map.md，明确每个词组的主页面。

### 3.3 验收
提交 docs/upgrade/BASELINE.md、KEYWORD_MAP.md、COMPETITOR_MATRIX.md、IMPLEMENTATION_STATUS.md。按实际发现列出保留/修复/新增项目、文件范围及风险；站长确认后进入 Phase 1。没有 GSC 数据仍可做代码审计，但不能宣称已定位排名下滑原因。

## 4. Phase 1 — 首页 Sound Meter 升级

### 4.1 首屏及交互
- 保留当前品牌与核心工具位置。首屏明确 Start/Stop、当前读数、单位、状态、麦克风授权提示；移动端无需横向滚动，主操作不被广告遮挡。
- 检查并按缺口补齐实时曲线、Min/Max/Avg、测量时长、Reset；已有功能复用，不重复实现。统计定义在界面说明：若为读数算术平均，不称 Leq；只有基于正确能量平均及有效校准时才使用对应术语。
- 权限拒绝、无设备、设备断开、不安全上下文、浏览器不支持均有可执行提示；停止/离开释放音频轨道；暂停与重置语义明确。
- 校准入口易找到但不阻挡首次测量；说明偏移量、参考设备、适用设备和限制。不得以固定偏移伪装绝对精度。
- 保留现有有效的图表/音频模块，避免无依据修改算法。若需要变更，先记录旧算法、对比数据、兼容策略和测试。

### 4.2 内容与可信度
- 工具下方提供简短使用步骤、读数含义、常见环境示例、校准与设备差异、隐私说明、适用/不适用场景。
- 首页链接 Classroom Noise Meter、Decibel Chart、Noise Exposure Calculator（若存在）等相关工具；不堆砌关键词。
- 真实描述音频是否仅本地处理；检查第三方脚本、权限与数据流后再发布隐私声明。
- Title/H1 优先保持；若基线显示明确意图或CTR问题，提出旧/新文案及回滚方案，经站长批准再单独发布。

### 4.3 性能、广告与事件
- 避免音频采样导致全页面高频重渲染；停止后清理定时器、AudioContext及监听器。图表可降频渲染，测量采样保持一致。
- Core Web Vitals 目标：真实用户p75 LCP≤2.5s、INP≤200ms、CLS≤0.1；实验室数据单独记录，不能冒充真实用户数据。
- 广告预留尺寸，避免布局跳动；不得覆盖操作、诱导误点、刷新广告或在测量中弹出遮挡层。保留原广告单元，变更需批准。
- 埋点：meter_start_requested、meter_started、meter_permission_error、meter_stopped、meter_reset、calibration_opened、related_tool_click。仅记录必要事件/错误类别，不上传音频、设备唯一标识、逐秒读数或用户输入文本。核对现有GA4命名，避免重复事件。

### 4.4 验收
模拟音源测试静音、固定幅值、突变、重复启动、停止、后台恢复；真实Chrome/Edge、Android Chrome、iOS Safari（可用设备）验证权限及停止；记录未测设备。对比首屏截图、性能、广告布局及SEO元数据。发布后7/28天观察，不以短期排名波动作为唯一回滚依据。

## 5. Phase 2 — Classroom Noise Meter

### 5.1 页面与定位
- 新增 `/classroom-noise-meter/`（尾斜杠遵循现有规范）；如已有等价页，优先升级而非重复创建。
- 建议 H1: Classroom Noise Meter；候选 Title: Free Classroom Noise Meter Online | RealTimeSoundMeter；Description: Monitor classroom noise in real time with a free visual noise meter, adjustable sensitivity and a full-screen display. 文案以最终功能为准。
- 用户：教师、图书馆/学习空间管理者。核心任务：让学生直观理解当前音量是否适合活动，而非测量合规职业噪声。

### 5.2 功能与界面
- 首屏大号音量仪表，Start/Pause/Resume/Stop、Settings、Fullscreen；默认静音反馈，无需注册。
- 三档视觉状态：Quiet / Getting Loud / Too Loud，颜色同时配合文字/图形，避免仅依赖颜色；大字适合投屏。
- 活动预设 Silent Work / Independent Work / Group Work，自定义灵敏度。默认采用相对音量0–100或明确标注的估算读数；不得将相对阈值标成真实dB SPL。建议相对阈值25/40/60仅作初始测试值，需实际设备调试。
- 建议噪声持续3秒才进入过响状态，明显超阈值可缩短到1秒，低于阈值并持续2秒恢复；具体阈值/滞回参数独立配置并测试，避免瞬时咳嗽触发频繁闪烁。
- 可选简洁课堂计时、安静时间累计；暂停/后台/无有效采样不累计。不得对学生进行识别、录音、排名或惩罚。
- 设置本地保存，课堂会话默认不保留逐秒历史。全屏保留退出、停止和必要状态；浏览器不支持时CSS沉浸模式回退。
- 复用已有麦克风采集能力，但课堂策略独立；不直接修改首页默认阈值。无权限时提供明确说明，可提供标记为模拟的演示，不冒充真实麦克风。

### 5.3 ShyCritters 联动
- 在工具下方或使用指南中增加自然推荐卡，不在课堂全屏中展示，不强制跳转，不做弹窗。
- 候选英文：Looking for a playful way to encourage a quieter classroom? Try ShyCritters, where friendly creatures appear when the room is quiet.
- 链接 `https://shycritters.com/?utm_source=realtimesoundmeter&utm_medium=referral&utm_campaign=classroom_noise_meter`；仅在目标站正式可用且文案与实际功能一致时启用。
- 事件 classroom_start、classroom_fullscreen、classroom_preset_change、classroom_stop、shycritters_click。两站分别衡量引荐效果，不共享学生数据。

### 5.4 SEO与验收
- 可抓取正文：How to use、classroom activities、adjust sensitivity、projector setup、privacy、FAQ；避免复制ShyCritters正文。课堂噪声建议注明来源及场景，不把相对值当标准。
- 首页、相关指南及工具目录建立自然内链；独立 metadata、self canonical、OG、sitemap、200状态。FAQ结构化数据仅在内容可见且符合规范时使用，不承诺富结果。
- 测试16:9、4:3、Chromebook/iPad横屏及手机；噪声短峰、持续超阈值、恢复、暂停、后台、权限失败、全屏退出及停止释放设备。课堂全屏无广告/推广干扰。
- 验收：页面可独立完成课堂任务、无游戏化依赖、可索引、首页无回归。

## 6. Phase 3 — 已有工具与SEO集群

先审计真实路由及功能，以下为候选集群，不是要求重复开发。

|集群|核心页面/意图|优先动作|
|---|---|---|
|Sound Measurement|首页、Classroom Noise Meter、Decibel Chart、Noise Exposure Calculator|读数解释、场景联动、可信来源|
|Hearing|Online Hearing Test、Hearing Age Test|流程与安全提示、结果解释、非诊断声明|
|Audio Testing|Speaker Test、Speaker Test Tones、Mic Test、Headphone Test（如有）|任务完成率、左右声道、故障诊断|
|Sound Generation|Tone Generator / Frequency Generator|单一主工具覆盖重叠意图，避免蚕食|

- Mic Test 已讨论 Voice Quality Check + Personalized Fixes：先检查是否已实现及上线，验证输入过低、背景噪声、削波、权限等诊断及误判保护，不重新开发已完成模块。
- Speaker Test：明确左右声道、测试音、音量安全、结果及故障排查；先检查现有 speaker-test-tones 的意图，避免重复页。
- Decibel Chart：检查交互比较、声级例子、来源及暴露时长依据；不混用不同机构标准，不提供虚假精度。
- Hearing：安全音量提示、非医学诊断、设备差异；不把未经验证的浏览器结果描述为临床听力阈值。
- 建立上下文内链：测量→声级解释→课堂工具；麦克风问题→Mic Test；音频播放问题→Speaker Test；听力疑问→Hearing Test。避免所有页面机械互链。
- 新页面须有独立搜索意图、实际可用功能或原创信息、可维护性及关键词证据。先做少量高价值页，禁止批量生成仅替换数值/地名的薄页。
- 验收：keyword map 无明显重复目标；所有新增链接有效；旧路由无404；多语言 canonical/hreflang 正确；主要工具功能回归通过。

## 7. Phase 4 — 测量可信度与原创研究

### 7.1 方法页
建立或完善 `/methodology/`、About、Privacy（复用已有等价路由）。解释采集、RMS/dBFS与估算声压的区别、校准、浏览器自动增益、硬件限制、统计口径、隐私、适用场景及维护日期。作者/审核信息必须真实，不虚构资质。

### 7.2 Browser Sound Meter Accuracy Study
- 站长准备可用参考声级计（记录型号、校准状态、精度限制）、多台手机/电脑、浏览器、稳定声源；记录环境、距离、位置、设置及重复次数。
- 建议低/中/高三个安全声级区间，每个设备/条件至少3次重复；不为测试制造危险噪声。记录参考值、浏览器值、是否校准、差值、均值/离散程度及失败样本。
- 分开报告校准前后及不同设备表现；样本不足明确局限，不能推断全部设备准确性。没有参考设备时仅发布重复性/相对响应实验，不称准确度验证。
- Cursor 提供本地测试导出及数据展示；站长实际采集、核对数据。发布可复现方法、真实表格、图表、匿名CSV及更新日期；不生成虚构实验结果。
- 研究页作为自然外链目标，并从首页方法说明链接。验收：数据可追溯、结论与数据一致、无过度准确性承诺。

## 8. Phase 5 — 外链、GEO 与持续运营

### 8.1 站长任务
- 每周筛选5–10个真实相关机会：听力保护、声学、教师资源、音频设备测试、教育技术网站。优先研究资源页、工具清单、原创研究引用；历史联系对象 hearinglosshelp.com、lidinco 可重新核实后联系。
- 用Ahrefs检查竞品新增外链、来源页面、获取方式、主题相关性、是否可编辑/投稿；不把付费链接当自然推荐，不批量垃圾评论或交换无关链接。
- 课堂工具优先联系教师资源博客/教育技术作者；研究页优先联系声学与听力作者。提供真实使用价值、研究数据和可直接引用的说明。
- 每周记录联系人、目标URL、理由、发送日期、回复、实际获得链接及目标页面；一次合理跟进即可。

### 8.2 Cursor任务
- 统一品牌 RealTimeSoundMeter、站点URL、About、联系信息；使用与可见内容一致的 WebSite/Organization/WebApplication 等适用结构化数据，不虚构评分、奖项或专业认证。
- 工具正文可抓取、回答具体任务、明确输入/输出/限制；确保 robots/CDN 不误阻必要抓取，按站长隐私政策决定AI爬虫策略；不把 llms.txt 视为排名保证。
- 新增/实质更新页面进入 sitemap；若已有IndexNow则检查仅提交相关页面URL，不重复提交静态素材。Google索引通过GSC检查，不承诺即时收录。
- 建立固定英文问题集，每月人工测试AI推荐（如 free online decibel meter、classroom noise meter without download、how to test my microphone）；记录平台、日期、是否提及/引用及落地页，避免把随机回答当稳定排名。

## 9. Phase 6 — Noise Log / Report（条件性开发）

目的：验证从一次性测量向长期记录的需求，而非立刻建设付费SaaS。进入条件：站长确认关键词/SERP及用户反馈、记录需求或工具使用数据，评估开发成本；无足够证据则暂缓。

MVP：用户主动开始记录；本地保存时间、估算/相对读数及统计、可选手动备注；提供CSV和可打印报告，显示设备/校准状态及测量限制；支持删除、导出、存储失败提示。不得后台偷偷录音、上传音频、默认长期追踪或宣传法律有效证据。报告不是认证声级计报告。付费、云同步、账户、B2B/widget 另立PRD。

验收：记录开始/停止明确，刷新恢复符合设计，时间与统计正确，导出与原始记录一致，删除有效，存储失败不虚报成功，移动端可用。

## 10. 观测与发布纪律

|指标|基线与观察窗口|判断|
|---|---|---|
|首页核心词曝光、点击、排名、CTR|发布前28/90天；发布后7/28/56天|分词组、设备、国家对比，考虑季节性|
|工具启动率|启动成功会话/对应工具落地会话|先验证埋点，比较同渠道同设备|
|权限失败率|权限失败请求/启动请求|定位浏览器及错误类型|
|课堂页流量与使用|收录、查询、启动、全屏、引荐点击|新页先观察索引和意图匹配|
|广告|页面RPM、收入、CLS|兼顾流量结构及体验|
|外链/GEO|真实新增相关引用域、AI引荐及固定问题测试|不以DR或单次AI回答作为唯一目标|

目标值在Phase 0基线后由站长确认。发布前保存截图、元数据、测试结果及回滚提交；按阶段发布，避免首页改版、广告改动、URL迁移同时发生。出现核心工具不可用、麦克风未释放、错误canonical/noindex、严重广告遮挡等立即回滚；搜索波动先排查，不自动归因。

## 11. Cursor执行协议

1. 先阅读仓库、本文及已有PRD，完成Phase 0；不直接开始全部阶段。
2. 每阶段先列出计划、影响文件、复用模块及风险；已有功能只修缺口。禁止无关重构、框架迁移、批量SEO改写。
3. 音频模块增加纯函数/模拟测试；关键权限、存储、路由及UI流程增加适合当前栈的回归测试。执行仓库已有 lint/typecheck/test/build；若缺少脚本记录并补充合理测试，不虚报通过。
4. 更新 `docs/upgrade/IMPLEMENTATION_STATUS.md`：阶段、commit、完成项、测试命令及结果、截图、SEO差异、埋点、未验证事项、回滚方式、下一阶段建议。
5. 每阶段独立提交并推送，CI通过后等待站长/独立审查；未经确认不进入下一阶段。真实设备测试与CI分开记录。

### 首次给Cursor的提示词

请阅读本PRD及现有RealTimeSoundMeter仓库，仅执行Phase 0。核对线上和仓库现状、已有工具、音频算法、广告、SEO及测试体系，输出基线审计、关键词页面映射、竞品对比和分阶段实际改动清单。需要站长提供的GSC/GA4/Ahrefs/AdSense数据明确列出，不猜测。不要修改首页Title/H1/URL、不要重构、不要提前开发Classroom Noise Meter。完成文档后提交GitHub并等待验收。
