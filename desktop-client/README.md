# 聚众客服 Flutter 原生桌面客户端

Flutter 原生重写的聚众客服桌面客户端（桌面端优先），**绝不内嵌网页**：
不依赖 webview_flutter 或任何 WebView，所有界面均为 Flutter 原生 Widget，
服务端通信只走 `POST /actions` + `GET /health`（见 `API.md`）。

> 状态：v0.35.0+35 候选（2026-12-23，未推送）。本版对齐
> 服务端 v4.9.19 候选「AI 流程编排校验/试运行/渠道级
> AI 配置」：AI 引导流程页每条可展开查看节点链
> （listAiFlows 新增 nodeChain，线性编号步骤无分支、
> branchSupported=false 与服务端 note 照单展示，旧
> 服务端无 nodeChain 明示）；编辑器「保存前校验」
> （validateAiFlow 仅管理员，问题逐项展示、错误拦
> 保存，旧服务端无接口明示后按原规则保存）与
> 「试运行草稿」；流程页试运行面板（dryRunAiFlow
> 仅管理员，模拟访客消息+渠道+全部/指定流程/草稿，
> 结果标注「试运行，未发送」，阶段/将回复/转人工/
> 命中流程/知识/动作卡不执行/节点链照单展示）；
> 设置新增「渠道 AI 配置」分组（getChannelAiConfig
> 登录客服只读、普通客服无编辑控件，管理员认服务端
> canEdit 可编辑保存 saveChannelAiConfig，配置值/
> 生效值/来源渠道独立或沿用全局逐项明示）；settings
> 新增 aiHandoffThreshold 全局转人工阈值（基础组可
> 编辑，默认 0.3）与 channels[].aiHandoffThreshold
> （null 沿用全局），整包保存带回防覆盖、旧服务端
> 缺失兼容、渠道开关切换保留渠道独立配置；判定
> 审计/时间线新增 outcome=flow_validation 流程
> 校验/flow_dry_run 流程试运行（未发送）/
> channel_ai_config 渠道 AI 配置、sourceType=
> admin_config 管理员配置，未知值原文兼容。新增
> 专项测试 test/ai_flow_orchestration_test.dart
> 17 项。对候选服务端 v4.9.19 真实本地冒烟见差距
> 清单。登录仍只输账号密码加二步验证码、服务器
> 地址内置隐藏、不套壳；微信/QQ/支付/AI/翻译未
> 配置如实标注；Windows 包本机编不了、真机未测。
> 上一版 v0.34.0+34 候选对齐
> 服务端 v4.9.18 候选「双向实时互译」：设置新增
> translationAutoReplyEnabled 自动互译模式（管理员
> 在设置「基础与聊天窗口」开启/保存，入判脏清单、
> 整包保存带回防覆盖，旧服务端未下发且未开启时
> 不带该字段；普通客服在账号组只看只读状态，
> 工作台回复区明示条「自动互译已开启，回复将
> 自动译成访客语言」）。新 action
> previewReplyTranslation：回复区「译成访客语言」
> 预览弹窗对照原文/译文（机器翻译，可修改译文、
> 改回发送原文、确认发送译文走 agentSend 带
> translationOriginalBody/translationSourceLocale/
> translationTargetLocale/translationConfirmed=true，
> 取消不发送保留输入）；未配置实时互译/语言不确定/
> 失败/限流/同语言如实提示，只能发送原文，旧服务
> 端无此接口同样如实提示可发原文。agentSend 响应
> 新增 translationStatus/translationMessage，互译
> 未完成按原文发送时回复区如实提示。translateMessage
> 响应新增 localeSource（window 访客窗口语言/text
> 按文本识别/uncertain 语言不确定）、
> localeUncertain、machineTranslated，status 新增
> uncertain/same_locale；翻译弹窗译文标注「机器
> 翻译」，语言不确定/未配置实时互译明示只显示原文。
> 消息模型新增 translationOriginalBody/
> translationSourceLocale/translationTargetLocale/
> machineTranslated：访客与客服译文消息气泡标注
> 「机器翻译」与源→目标语言，可切换查看原文/译文。
> 判定审计/时间线新增 outcome=translation、
> sourceType=translation（判定链 kind=translation），
> 中文标注「实时互译」，失败标红、未配置/不确定/
> 限流标黄。旧服务端缺失字段按空/false 兼容。
> 新增专项测试 test/realtime_translation_test.dart
> 16 项（模型口径、预览确认发送参数、未配置/不确定
> 展示、自动模式明示、机器翻译标注与原文切换）；
> 本轮不对真实服务端冒烟，父级整合时再做，未冒充
> 已联调。登录仍只输账号密码加二步验证码、服务器
> 地址内置隐藏、不套壳；微信/QQ/支付/AI/翻译未配置
> 如实标注（无内置翻译引擎，翻译经管理员自备
> Webhook）；Windows 包本机编不了、真机未测。
> 上一版 v0.33.0+33 候选对齐
> 服务端 v4.9.17 候选「看图片办事安全版」：无新
> action，工作台访客图片消息下方展示识别摘要
> （getConversation 消息字段与 extractImageText
> 响应同口径：ocrSummary 脱敏要点/未配置/失败
> 文案、ocrSourceLabel「OCR Webhook」|「未配置」、
> ocrHighlights 脱敏高亮如订单号 JZ****17/手机号
> 138****8517、ocrActionCardIds 关联动作卡编号；
> 既有 ocrStatus/ocrText/ocrAt 不变，非接待客服/
> 访客恒空不展示，旧服务端缺失按空字符串/空数组
> 兼容退回旧文案）。未配置明示「未配置图片识别，
> 请人工查看原图」不编造，失败给「重新提取」按钮
> 复用 extractImageText 入口（识别中/已完成不给，
> 提取后同步刷新动作卡区与判定链）。办事动作卡
> 新增 origin visitor_message|image_ocr、
> originLabel「访客消息」|「图片识别」、
> sourceMessageId 关联消息（旧服务端默认
> visitor_message，sourceType=image_ocr 亦按图片
> 卡认）；图片卡明示「图片识别 · 关联图片消息
> #编号」徽标与来源标注「图片识别（OCR Webhook
> 识别文字，本地规则提议，非 AI 生成）」，待确认
> 卡确认/拒绝沿用现有逻辑，只读卡不给按钮。
> AI 判定依据时间线新增图片识别条目（审计
> outcome=image_recognition、sourceType=image_ocr，
> 判定链 kind=image_recognition、title=「图片
> 识别」，失败标红/未配置限流标黄）；sendImageMessage
> ocrStatus 枚举新增 failed。对候选服务端 v4.9.17
> 真实本地 scratch 冒烟 21/21（临时数据目录、
> JZ_TOOL_LOOPBACK_TEST=1 本地假 OCR Webhook +
> 假只读订单工具：health 4.9.17、未配置摘要请人工
> 查看原图、识别成功脱敏摘要/高亮/关联卡、动作卡
> origin、审计与判定链、失败重新提取、非接待/
> 访客恒空与权限拒绝、只读卡 confirm 报错；未改
> 候选副本）+ 真实载荷喂客户端模型对齐 10/10。
> 登录仍只输账号密码加二步验证码、服务器地址
> 内置隐藏、不套壳；微信/QQ/支付/AI/图片识别
> 未配置如实标注；Windows 包本机编不了、真机
> 未测。上一版 v0.32.0+32 候选对齐
> 服务端 v4.9.16 候选「查订单物流只读动作」：无新
> action，访客经 visitorSend 触发查订单/物流（本地
> 规则识别，只经已配置只读工具），客服经
> listAiActionCards(status=all) 查看只读卡
> query_order_logistics（actionLabel「查订单物流」，
> status 新增 failed；新增 queryStatus 成功/失败/
> 未配置/缺单号/限流/重复、toolKind 网页接口工具
> （HTTP）/MCP 工具/未用工具、toolName（MCP 为
> 服务器名/工具名，已脱敏）、queryKind 查订单/查
> 物流/查订单与物流、maskedOrderNo/
> maskedTrackingNo 脱敏单号原文永不下发、
> resultSummary 脱敏摘要失败为空原因在
> failureReason；其它动作类型这些字段为空串，旧
> 服务端缺失兼容）。工作台办事动作卡区展示查订单
> 物流卡：结局中文、工具类型与名称、脱敏单号、结果
> 摘要/失败原因、来源标注「本地规则识别（非 AI
> 生成）」；只读卡不给确认/拒绝按钮（已执行无需
> 确认、失败可由访客补单号或重新发送重试），绝不
> 误调 confirm/reject（服务端对只读卡明确报错）。
> AI 判定依据时间线补齐 action_readonly 与
> query_order_logistics 中文标注（审计 outcome=
> action_readonly、toolStatus 成功/失败/未用工具，
> 判定链含 decision + action_card 条目）。对候选
> 服务端 v4.9.16 真实本地 scratch 冒烟 16/16
> （临时数据目录、JZ_TOOL_LOOPBACK_TEST=1 本地假
> HTTP 工具：health 4.9.16、未配置/缺单号/成功/
> 失败字段、脱敏无原文、审计与判定链、未登录/访客
> 拒绝、只读卡 confirm/reject 报错；未改候选副本）
> + 真实卡片喂客户端模型对齐 5/5。登录仍只输账号
> 密码加二步验证码、服务器地址内置隐藏、不套壳；
> 微信/QQ/支付/AI 未配置如实标注；Windows 包本机
> 编不了、真机未测。上一版 v0.31.0+31 候选对齐
> 服务端 v4.9.15 候选「AI 判定链 + 动作卡执行回收」：
> 封装 getAiDecisionChain 与判定链模型，工作台
> 「AI 判定依据」区升级为判定链时间线（默认折叠、
> 展开才请求；AI 判定/办事动作卡/引导流程/知识
> 自学候选/动作卡回收五类 kind 中文标注，按时刻
> 升序，逐条展示标题/详情/来源/置信/原因/状态/
> 关联编号，截断与 note 照单展示，无记录明示，
> 加载失败原样展示可重试，旧服务端无接口如实
> 提示升级至 v4.9.15 且不拖垮工作台）。动作卡
> 新增回收标注：executing 超 10 分钟被服务端
> 回收回待确认的卡明示回收次数与最近回收时刻
> （recoveredCount/lastRecoveredAt，旧服务端
> 缺失兼容不展示）。2026-12-23 收尾验证已对
> 服务端 v4.9.15 候选做真实本地冒烟（隔离
> scratch、临时数据：health 4.9.15、登录建会话
> 触发判定/动作卡/流程、判定链字段逐项对齐、
> executing 超时回收 recoveredCount/
> lastRecoveredAt 实测下发、访客/未登录拒绝）；
> 冒烟发现判定条目 status 实为 outcome 枚举
> （action_pending/action_recovered 等），客户端
> 状态中文与 limit=100 默认值已补齐对齐。登录仍只输
> 账号密码加二步验证码、服务器地址内置隐藏、
> 不套壳；微信/QQ/支付/AI 未配置如实标注；
> Windows 包本机编不了、真机未测。上一版
> v0.30.0+30 候选对齐服务端 v4.9.14 候选
> 「记客户信息动作卡」：工作台
> 办事动作卡区新增记客户信息卡（record_customer_info，
> 与建工单/打标签/查工单状态并列，复用
> listAiActionCards/confirmAiActionCard/
> rejectAiActionCard 无新接口），访客自报手机号/邮箱/
> 微信号/称呼/偏好只生成待客服确认卡，卡片逐项展示
> 脱敏字段（中文名+脱敏值+预计写入位置，如客户字段
> 「手机号」/联系方式/客户备注（追加）/访客称呼）、
> 风险提示与来源标注「本地规则识别（非 AI 生成）」；
> 真实值永不下发、客户端只展示脱敏值。待确认卡
> 「确认记入资料」才写入客户资料、「拒绝（不记入）」
> 不写入，处理中禁用防重复点击（记入中…），服务端
> 拒绝原样提示，处理后刷新动作卡列表、AI 判定审计
> 与会话详情；动作卡区高度上限放宽保证单卡确认按钮
> 直接可见。AI 判定依据折叠区补
> toolName=record_customer_info 中文标注「记客户
> 信息」（审计无新枚举，outcome 复用 action_*、来源
> 办事动作卡）。旧服务端响应无 customerInfoFields
> 按空数组兼容。对隔离候选服务端 v4.9.14 scratch
> 冒烟 20/20（临时数据目录：健康 4.9.14、访客自报
> 生成卡、列卡脱敏字段、未确认未写、确认后写入、
> 拒绝不写、未登录/访客拒绝、审计无原文；未改任何
> 冻结/推送/候选快照、未冒充已推）；登录仍只输账号
> 密码加二步验证码、服务器地址内置隐藏、不套壳；
> 微信/QQ/支付/AI 未配置如实标注；Windows 包本机编
> 不了、真机未测。上一版 v0.29.0+29 候选对齐
> 服务端 v4.9.13 候选「AI 办事动作卡安全版」：工作台
> 会话区新增「办事动作卡」区，访客建工单/打标签意图
> 只生成待客服确认卡（动作类型/状态/脱敏参数摘要/
> 依据/风险提示/来源标注「本地规则识别（非 AI
> 生成）」/决定人时刻/执行结果/失败原因），待确认卡
> 「确认执行」才真正执行、「拒绝（不执行）」不执行，
> 处理中防重复点击，服务端拒绝（非接待客服/重复
> 处理/执行失败回待确认）原样提示并刷新列表与 AI
> 判定审计；查工单状态只读已直接执行照单展示。AI
> 判定依据折叠区补齐动作卡审计结果（待确认/已确认/
> 已拒绝/已执行/执行失败/只读已执行）与「办事动作
> 卡」来源中文标注。对隔离候选服务端 v4.9.13 scratch
> 冒烟 19/19（临时数据目录，未改任何冻结/推送/候选
> 快照、未冒充已推）；登录仍只输账号密码加二步验证
> 码、服务器地址内置隐藏、不套壳；微信/QQ/支付/AI
> 未配置如实标注；Windows 包本机编不了、真机未测。
> 上一版 v0.28.0+28 候选对齐
> 服务端 v4.9.12 候选 AI 引导流程效果统计：知识库「AI
> 引导流程」每条明示运行/完成/卡住/转人工/进行中、完成率
> （无样本明示暂无样本不拿 0 冒充）、最常卡步与最近运行，
> 底部总计与最近 20 次运行记录（流程名/会话/触发词/步数/
> 状态/时刻）及口径说明照单展示；统计仅管理员，失败如实
> 展示且不拖垮流程列表。对隔离候选服务端 v4.9.12 scratch
> 冒烟 11/11（临时数据目录，未改任何冻结/推送/候选快照、
> 未冒充已推）；浏览器实点未验，Windows 包本机编不了、真机
> 未测。上一版 v0.27.0+27 候选对齐
> 服务端 v4.9.11 候选翻译响应新增 sourceLocale/cached：
> 翻译弹窗展示识别源语言，译文来自服务端缓存时标注
> 「译文缓存（未再调用翻译服务）」；未开启/未配置如实
> 显示服务端原话与识别源语言，不编造译文（无内置翻译
> 引擎，翻译仍经管理员自备 Webhook）。对隔离候选服务端
> v4.9.11 scratch 冒烟 7/7（临时数据目录，未改任何冻结/
> 推送/候选快照、未冒充已推）；真实翻译 Webhook 成功
> 调用未验，Windows 包本机编不了、真机未测。上一版
> v0.26.0+26 候选对齐
> 服务端 v4.9.10 候选 AI 判定依据审计链：工作台聊天区
> 新增「AI 判定依据」折叠区（默认折叠、展开才请求，
> 客服登录可见访客不可见；逐条明示已答/转人工、依据
> 来源与知识条目编号、依据强弱与问题重叠/匹配分、
> 工具成败、模型状态、转人工原因与时刻，最近 50 条
> 截断明示，存量会话无记录如实明示；置信认检索重叠
> 口径不编造百分比，未配置大模型明示本地降级/未调用
> 不冒充 AI 生成）。对隔离候选服务端 v4.9.10 scratch
> 冒烟 10/10（临时数据目录，未改任何冻结/推送/候选
> 快照、未冒充已推）；真实大模型作答与真实工具调用
> 路径未验，Windows 包本机编不了、真机未测。上一版
> v0.25.0+25 候选对齐
> 服务端 v4.9.9 候选 AI 知识自学：知识库新增「AI 知识
> 自学」页签（仅管理员，默认关闭；开关/每日时刻/回看
> 天数保存、待审核候选与未匹配计数、来源标注、最近
> 7 次运行记录含敏感跳过；到点由通知轮询懒扫描触发、
> 非准点定时任务，候选须人工审核绝不自动发布，未配置
> 大模型明示本地规则非 AI 生成）；手动提炼结果补敏感
> 跳过计数展示。对隔离候选服务端 v4.9.9 scratch 冒烟
> 12/12（临时数据目录，未改任何冻结/推送快照、未冒充
> 已推）；真实大模型提炼路径未验，Windows 包本机编不
> 了、真机未测。上一版 v0.24.0+24 语音消息接通：
> 调研见 VOICE-LIVEKIT-RESEARCH.md——录音 record 6.2.1
> （BSD-3-Clause，Windows Media Foundation/Linux
> parecord+ffmpeg，7.x 需 Flutter 3.44 故锁定 6.2.1）、
> 内嵌播放 audioplayers 6.7.1（MIT）；输入区「语音」
> 录音对话框（计时/120 秒自动停/试听/重录）走服务端
> sendVoiceMessage，语音气泡内嵌播放、失败回退外部打开。
> LiveKit 本轮不接：现依赖只能解析 livekit_client
> 2.5.0 旧版且需双引擎改造+真机验证，结论与下一步见
> 调研文档，通话仍 P2P 回退。新增 Windows 真机验收清单
> WINDOWS-ACCEPTANCE.md（安装/登录/二步验证/收发/托盘/
> 快捷键/通话/通知/更新）。本机无麦克风，真实录音未验；
> Windows 包本机编不了、真机未测。上一版 v0.23.0+23
> 界面审计打磨：
> 登录/工作台/管理/工单/统计五页在 760x560、1024x700、
> 1600x900 与窄窗 1.3 倍字号、空状态、错误状态、超长
> 名称下逐页核对溢出；修登录页记住/自动登录勾选行放大
> 字号溢出（改自动换行）、工单页窄窗顶部换行挤压底部
> 溢出（顶部区限高可滚动、列表宽自适应、卡片标签换行）。
> 新增审计回归 test/ui_audit_layout_test.dart 17 项；
> 全量 flutter test 357 通过 1 跳过，analyze 本轮文件
> 零问题（存量 15 条 info/warning 未动）。Linux release
> 构建成功并截图核对登录页（账号密码登录、微信/QQ
> 未配置如实标注）；Windows 包本机编不了、真机未测。
> 上一版 v0.22.0+22 补最后一组渠道
> 状态与管理员杂项 13 个 action：微信客服渠道配置/状态/
> 测试连接（无企业微信资质如实未配置）、应用集成推送
> 回调与图片文字提取配置/状态/测试推送、访客图片气泡
> 提取文字展示与悬停重新提取、远程 MCP 服务器维护与
> 测试（工具清单）、邮件转工单配置/生成与清除入站密钥
> （只显示一次）/入站记录、数据保留天数与立即清理过期
> 数据（二次确认）、移除授权（二次确认）、转账确认收款、
> 资金汇总与本地对账页签。设置新字段入模型防整包保存
> 覆盖、秘密留空保留不回读。真实本地服务端 v4.9.8
> scratch 冒烟 38/38（未改冻结快照、未冒充已推；支付
> 未配置无法建转账单，确认收款实测权限拦截与不存在
> 拒绝，真实确认链路未验）。对齐服务端 v4.9.8 最终
> 剩余 9 项：访客侧写入口 7 项只展示不封装、语音录音
> 发送与 LiveKit 令牌无插件不硬凑（通话走 P2P 回退）。
> 上一版 v0.21.0+21 补自动化与知识组
> 四项：触发器试运行（编辑器内未保存草稿零副作用模拟最近
> 100 个真实会话，命中数/每条件命中/样本/动作清单/警告，
> 表单改动后旧结果标过期，仅管理员+专业版）、AI 引导流程
> （知识库页新页签，名称/触发关键词/编号步骤/启用/排序/
> 命中数维护，仅管理员）、知识图片上传（条目编辑上传/换图/
> 移除 JPG/PNG/WebP/GIF ≤5MB，列表缩略图与带图标记，
> saveKnowledge 带 imageUrl、空串移除）、链接预览（聊天
> 文本首个链接预览卡，服务端只抓公网、抓不到只显示原
> 链接，同链接缓存只请求一次）。真实本地服务端 v4.9.8
> scratch 冒烟 23/23（未改冻结快照、未冒充已推；冒烟环境
> 公网抓取返回抓不到，预览卡渲染由客户端测试覆盖）。
> 上一版 v0.20.0+20。账号密码登录（服务器地址内置隐藏）、
> 工作台/工单/知识库/统计/资金/客户/协作/管理/设置全页原生实现；
> 本版补管理/合规台账组五项（管理页新增五页签，均仅管理员，
> 普通客服只见说明不发请求）：访客隐私同意台账与设置同意门
> （v4.8.7）、开放 API 调用审计台账与密钥聚合筛选（v4.8.8）、
> 数据保全锁定台账/解除与会话资料区设/解、列表已保全胶囊
> （v4.8.9）、访客个人数据副本导出台账（v4.9.0，访客本人
> 导出、客服不代导）、事件通知通道维护/测试与投递失败
> 立即重试/放弃重试（v4.5.8/v4.9.8）。会话资料区展示隐私
> 同意版本、数据副本导出次数与保全状态（访客侧写入口只
> 展示不封装）。上一版 v0.12.0 补设置/分配与资金组六项。
> 本版补开放 API 密钥创建/吊销（明文只显示一次、复制后
> 关闭不可再看）与高频工作台 action（消息撤回接通聊天
> 界面、编辑/正在输入/已读回执/关注/免打扰/拉黑黑名单/
> 内部备注封装）；全量审计服务端 353 个 action，客户端
> 已封装 248 个，剩余多为导出导入/报表/访客侧写入口，
> 清单见差距清单文档。
> 本版补二步验证登录与设置三件套（身份验证器 TOTP：
> 登录第二步输错重试/恢复码、开启绑定密钥与 otpauth 链接
> 只显示一次、关闭验密码+验证码、恢复码重生、管理员重置
> 成员双重认证不能重置自己）、全局来电改 listRingingCalls
> 一次查询（不再逐会话扫）、文件消息发送与气泡下载
> （PDF/文档/表格/压缩包 ≤5MB，语音消息气泡可外部播放，
> 客户端内录音/内嵌播放仍缺）。对齐服务端 v4.9.8，真实
> 本地服务端 scratch 冒烟二步验证全链路开启→登录第二步→
> 恢复码重生→关闭→管理员重置 + 全局来电 + 文件消息
> 18/18
> （未改冻结快照、未冒充已推）。微信/QQ 登录与在线支付
> 未配置不变。
> 本版补管理员专属组 16 个 action（均仅管理员，普通客服
> 只见说明不发请求）：管理页新增操作审计日志（筛选/导出
> CSV，v4.3.3）、AI 额度管理（余额/流水搜索/额度包人工
> 发放防重复入账/调整/模式切换，在线支付未开通不假装
> 自动到账）、设置迁移包导出导入（密钥不进包、夹带密钥
> 拒绝、导入警告逐项明示，v4.3.1）；知识库页新增未匹配
> 问题（新建 FAQ/加为别名问法/忽略/找回）、FAQ 候选提炼
> 审核（未配置大模型本地规则提炼如实标注）、已删除条目
> 找回，条目行新增版本历史查看/恢复。真实本地服务端
> v4.9.8 scratch 冒烟 37/37（未改冻结快照、未冒充已推）。
> 本版补工单进阶组 13 个 action：周期工单计划（全员可见、
> 管理员新建/编辑/删除、专业版门槛与标准版只看不生成明示、
> 下次生成填过去立即补建）、等待客户回复标记/恢复（SLA
> 暂停与顺延、详情胶囊）、工单批量指派/改状态/改优先级
> （单批 50 张、逐条成功失败明示）、工单附件上传/下载/删除
> （白名单 ≤5MB、单工单 20 个、签名地址）、处理工时登记/
> 删除（登记人认登录身份、删工时只认本人/管理员）、重复
> 工单合并（二次确认不可撤销、附件工时关注人迁入）、SLA
> 到期试算（只读）。Ticket 模型补等待/合并/附件数/工时
> 合计字段。真实本地服务端 v4.9.8 scratch 冒烟 21/21
> （未改冻结快照、未冒充已推）。
> 本版补导出导入组 11 个 action：客户 CSV 导出（按当前搜索/
> 字段筛选）/导入更新档案（不建假客户、计数明示）、知识库
> CSV 导出（带图条数明示）/导入（跳过重复或覆盖二选一）/
> 导入记录整批撤销（已撤销/旧版无快照状态明示）、对话 CSV
> 导出（管理员，会话列表入口）、单会话聊天记录 txt 导出
> （会话「更多」菜单，截断明示）、话术 CSV 导出/导入
> （话术弹窗，按筛选范围、单批 200 自动分批、记录级解析）、
> 工单 CSV 导出（按状态/搜索）/导入（不重复建单、负责人
> 清空计数）。文件保存/选择走现有 FilePicker 路线，导入前
> 二次确认。真实本地服务端 v4.9.8 scratch 冒烟 19/19
> （未改冻结快照、未冒充已推）。
> 本版补报表与客户组：统计页新增客服绩效报表（近 7/30 天/
> 全部、管理员全员普通客服只看自己、无样本显示暂无样本、
> 导出 CSV）、月度绩效目标（查看达成、管理员设定/删除、
> 导出 CSV）、每日运营简报订阅与今日预览（站内通知，
> 不发邮件/短信）、服务评分质检报表（仅管理员+专业版
> 质检档位，按客服/技能组/日期筛选，导出明细 CSV）；
> 客户页新增客户组织（清单/搜索/按组织筛选全员可读，
> 新建/编辑/删除与客户归入/解除仅管理员，删组织只解除
> 归属）、预约回访（状态/只看我认领/搜索，认领/释放/
> 完成记结果/取消，联系方式按服务端脱敏照单展示）、
> 跟进提醒（本人清单/新建/完成/取消，到期站内通知）；
> 客户详情管理员新增数据擦除（先预览将删计数/拦截项/
> 保账保留，输入客户姓名+二次确认才执行，不可撤销、
> 不自动重试）。真实本地服务端 v4.9.8 scratch 冒烟
> 37/37（未改冻结快照、未冒充已推）。
> 本版补工作台进阶组 10 个 action：保存筛选视图
> （个人/团队共享、一键应用整组筛选、更新为当前筛选、
> 删除；渠道不在可保存口径时明示不硬凑，v4.4.2）、
> 重复会话合并（强标识相同候选+手填编号、二次确认不可
> 撤销、演示不合并，v4.3.2）、标签治理（管理页新页签，
> 仅管理员，用量/重命名合并/删除，系统标签不可改删，
> v4.2.8）、交接摘要编辑确认（五字段、确认人/来源展示，
> 无交接不造，v3.7.9 权限口径）、消息翻译（气泡悬停
> 入口，8 种目标语言，未开启/未配置 Webhook 如实显示
> 原文不编造）、账号状态总览（管理页新页签，授权/试用
> 维护/在线坐席/AI 额度/未读通知/严重度提示）。会话
> 模型补待回复/等待秒数/我关注/服务端星标/交接摘要/
> 合并标记，工作台筛选区新增待回复/我关注/等待最久
> 与保存视图入口。真实本地服务端 v4.9.8 scratch 冒烟
> 26/26（未改冻结快照、未冒充已推）。语音消息客户端内
> 录音发送与内嵌播放仍缺（无录音/播放插件，不硬凑）。
> Windows 包需在 Windows + Visual Studio 上 `flutter build windows`
> 构建（见 packaging/README.md）；真机安装登录/通话/托盘通知未实测。

## 环境要求

| 项目 | 要求 |
| --- | --- |
| Flutter SDK | 3.35.7 stable（本机装在 `~/flutter`，已加进 `~/.bashrc` 的 PATH） |
| Dart | 3.9.2（随 Flutter 自带） |
| 操作系统 | Ubuntu 24.04（本机验证环境） |
| Linux 构建依赖 | `clang cmake ninja-build pkg-config libgtk-3-dev liblzma-dev`（已装）+ 插件所需的 `libsecret-1-dev libjsoncpp-dev`（flutter_secure_storage）、`libnotify-dev`（local_notifier）、`libayatana-appindicator3-dev`（tray_manager）、`libkeybinder-3.0-dev`（hotkey_manager 全局快捷键）、`libgstreamer1.0-dev libgstreamer-plugins-base1.0-dev`（audioplayers 语音播放，目标机需 gstreamer 运行时）；record 录音 Linux 运行时需 parecord（pulseaudio-utils）+ ffmpeg——缺哪个构建时 CMake 会直接报错，按报错名补装即可 |
| 目标机运行时 | GTK3（`libgtk-3-0`）、通知（`libnotify4`）、托盘（`libayatana-appindicator3-1`）、全局快捷键（`libkeybinder-3.0-0`）；.deb 的 `Depends` 已声明这四项，tar.gz 用户需自行确认已装 |
| 显示 | 本机无桌面，用 Xvfb 虚拟显示跑（见“运行验证”） |

> 构建坑（2026-12-10 实测）：某次构建因缺 dev 包在 CMake 配置中途失败后，
> 已生成的 `build/linux/x64/release/CMakeCache.txt` 会把
> `CMAKE_INSTALL_PREFIX` 定死为 `/usr/local`，之后即使补装了依赖，
> `flutter build linux` 也会把产物装进 `/usr/local` 而不是
> `build/.../bundle`（工具仍报成功，容易误判）。遇此情况删掉
> `build/linux` 整个目录后重新构建即可，顺带清理掉误装进 `/usr/local`
> 的 `juzhong_kefu`、`data/` 与插件 `.so`。

`flutter doctor` 在本机结果：Flutter ✓、Linux toolchain ✓；
Android toolchain ✗、Chrome ✗、Android Studio 未安装——**本项目只做
Linux 桌面，缺的这三项不需要补**。`eglinfo` 缺失只是提示，可装
`mesa-utils` 消除，不影响构建。

### 网络说明（pub.dev）

2026-12-10 实测：本机可以直连 pub.dev（`curl https://pub.dev` 返回
200，`flutter pub get` 成功解析 93 个依赖）。如果在别的机器上
`flutter pub get` 卡住或失败，先检查代理/网络，不要反复重试；
依赖解析成功后构建可用 `--no-pub` 跳过联网步骤：

```bash
flutter build linux --no-pub
```

## 怎么跑

```bash
cd ~/workspace/juzhong-team/flutter-desktop
export PATH="$HOME/flutter/bin:$PATH"   # 已写进 ~/.bashrc，新 shell 自动有

flutter pub get          # 首次 / 改 pubspec 后跑一次
flutter analyze          # 静态检查
flutter test             # 冒烟测试（主题色值 + 状态标签）
flutter run -d linux     # 本机有显示时直接跑
```

无显示环境（服务器 / CI）用 Xvfb：

```bash
xvfb-run -a -s "-screen 0 1280x800x24" flutter run -d linux
# 或先编好再跑：
flutter build linux --release
xvfb-run -a -s "-screen 0 1280x800x24" ./build/linux/x64/release/bundle/juzhong_kefu
```

首次启动：未配置服务器地址时先显示**服务器设置页**（填服务端地址，
点“检测连接”调 `GET /health` 验证），保存后进**登录页**，登录成功
进**工作台**（三栏骨架）。

## 目录结构

```
lib/
  main.dart                 入口：窗口初始化 + 按配置选首屏（设置/登录/工作台）
  config/
    app_config.dart         本地配置（SharedPreferences）：服务器地址、记住我等
  api/
    api_client.dart         传输层骨架：POST /actions、sessionToken 注入、/health
                            （完整实现由 API 层同事合入，会替换本文件）
  theme/
    app_theme.dart          按 DESIGN-SYSTEM.md 的 ThemeData + 状态胶囊标签
  ui/
    login_page.dart         登录页占位（含微信/QQ 真实品牌图标快捷登录入口）
    server_setup_page.dart  服务器设置页（/health 检测 + 保存）
    workbench_page.dart     工作台三栏骨架（导航｜会话列表｜对话区｜客户信息）
  native/
    tray_service.dart       系统托盘（tray_manager）：图标/菜单/关闭缩到托盘/未读提示
    notification_service.dart  本地通知（local_notifier）：新消息提醒，去重+节流
    unread_badge.dart       任务栏未读角标：窗口标题 `(n) 聚众客服` + 托盘菜单行
    hotkey_service.dart     全局快捷键（hotkey_manager）：默认 Ctrl+Alt+J 唤出窗口，可自定义
    connectivity_service.dart  离线探测与自动重连：区分“网络断了”与“服务器挂了”
    offline_page.dart       离线页（复用 Electron 版 offline.html 的行为）
    autostart_service.dart  开机自启：写 ~/.config/autostart/juzhong-kefu.desktop
    update_service.dart     在线更新检查：只查服务端部署包版本（G6，见下）
    update_flow.dart        更新流程：后台静默下载 + 右下角 toast + 立即重启
    native_settings.dart    原生偏好：通知/托盘/快捷键/待安装更新的持久化
    native_service.dart     原生能力门面：供 main.dart / 工作台接入的统一入口
    native.dart             导出文件
assets/images/
  mascot-main.png           小聚主形象（登录页品牌图 / 空状态）
  wechat-logo.png           微信真实品牌图标（仅快捷登录渠道识别）
  qq-logo.png               QQ 真实品牌图标（仅快捷登录渠道识别）
test/
  widget_test.dart          冒烟测试
```

依赖（`pubspec.yaml`，均已验证 Linux 可用）：`http`、`shared_preferences`、
`flutter_secure_storage`、`window_manager`、`tray_manager`、`local_notifier`、
`hotkey_manager`（0.2.x，全局快捷键，Linux 需 keybinder-3.0）、
`url_launcher`（更新失败时“下载安装包”的退路）、
`path_provider`、`file_picker`、`image_picker`（Linux 经 `image_picker_linux`）。

## 托盘三件套与全局快捷键

托盘常驻 + 任务栏未读角标 + 全局快捷键（RESEARCH.md §八建议 3 的思路）：

| 件 | 实现 | 说明 |
| --- | --- | --- |
| 托盘常驻 | `SystemTrayService`（tray_manager） | 图标用 assets 里已有的小聚主形象；左键显示主窗口；右键菜单：显示主窗口（带快捷键提示）/ 未读行 / 状态行 / 设置 / 检查更新 / 退出。 |
| 关闭缩到托盘 | `TrayWindowHandler`（window_manager） | 默认开（设置页可关）；真正退出只在托盘菜单里。 |
| 任务栏未读角标 | `WindowUnreadBadgeService` | Linux 下没有系统级角标接口，走双通道：窗口标题 `(n) 聚众客服` + 托盘菜单“未读消息：n 条”行。见“Linux 上受限的原生能力”。 |
| 全局快捷键 | `SystemHotkeyService`（hotkey_manager 0.2.3） | 默认 **Ctrl+Alt+J** 唤出主窗口；设置页可自定义（`NativeService.updateHotkey` + `NativeSettings.hotkey` 持久化，设置 UI 由登录与设置同事做）。 |

## 在线更新：后台静默下载 + 右下角 toast + 立即重启

（RESEARCH.md §八建议 4 的思路；G6：只针对服务端部署包，绝不伪造客户端更新。）

流程（`ServerUpdateFlow`，状态机在 `lib/native/update_flow.dart`）：

1. 检查到服务端有新版 → **不弹强制弹窗**，只出右下角 toast（标题 + 更新内容 + “立即更新并重启服务”/“稍后提醒”）。
2. 点“立即更新”→ 后台调 `applyUpdate`，不阻塞工作台、不打断对话。
3. 有进行中对话时服务端只下载不安装 → 记为“已下载、待安装”，toast 变成“完成安装并重启服务”；对话结束后再点才真正安装（替换文件 + 重启部署服务）。
4. 正忙可点“稍后提醒”关掉提示（强制更新 1 小时后、普通更新 24 小时后再次提醒；强制更新没有“忽略本次”）。
5. “退出重开即完成”的含义：已下载的更新包会被记住，下次启动时恢复为“已下载、待安装”并再次弹出 toast；真正完成安装的仍是服务端 `applyUpdate` 那次调用，**绝不是“重启桌面客户端就自动完成”**。
6. 更新失败时 toast 给“下载安装包”退路：打开 `checkUpdate` 返回的 `downloadUrl`，手动下载后覆盖安装；无地址时 UI 应展示地址文本供手动复制。

文案铁律：每次检查结果都写明查的是**服务端部署包版本，不是桌面客户端本身**；桌面客户端暂不支持自我更新，新版客户端请从发布渠道手动下载安装包。

toast 的渲染（右下角弹出、按钮接线）由 UI 同事按 `UpdateToastData`（`title/body/primaryLabel/primaryAction/showSnooze/isForced`）接；`NativeService.updateFlow` 提供流程实例，`setUpdateAdmin` 在登录/登出后更新管理员身份。

## Linux 上受限的原生能力（逐条如实说明，不要假装已生效）

- **任务栏未读角标**：GNOME/KDE 没有 Flutter 可用的系统级角标接口；Electron 版的 `app.setBadgeCount` 在 Linux 上同样不显示。已实现的是窗口标题 `(n) 聚众客服` + 托盘菜单未读行；Ubuntu Dock 的 Unity LauncherEntry（`com.canonical.Unity.LauncherEntry`）协议是另一条路，没有 Flutter 插件，本期不做。
- **托盘 tooltip**：tray_manager 0.5.3 的 Linux 插件没有 `setToolTip`（只有 destroy/setIcon/setTitle/setContextMenu），调它会抛 `MissingPluginException`；本实现已改为尽力而为（失败一次后不再尝试），未读数在 Linux 上靠窗口标题 + 菜单行传达，Windows/macOS 上 tooltip 正常。
- **托盘图标本身**：需要系统托盘宿主（GNOME AppIndicator 扩展 / KDE 系统托盘）；无宿主的纯 Xvfb 环境下图标注册成功但无处显示。
- **系统通知**：需要通知服务（libnotify + 通知守护进程，如 GNOME Shell / dunst）；没有时静默失败，不阻塞主流程。
- **全局快捷键**：X11（含 XWayland）下可用；原生 Wayland 下 keybinder 无法抓取，须走 `org.freedesktop.portal.GlobalShortcuts`，hotkey_manager 0.2.x 不支持该路径，Wayland 会话里注册失败、设置页应提示“当前桌面不支持全局快捷键”。
- **开机自启**：只在 Linux 上真实生效（写 `~/.config/autostart/juzhong-kefu.desktop`）；其他平台 `isEnabled` 恒为 false。
- **客户端自我更新**：没有服务端接口（G6），本期不做；设置页“检查更新”只查服务端版本。
- **Windows/macOS 包**：本机编不出（见“Windows / macOS 为什么本机编不出”），不要假装编出来了。

## 怎么打包 Linux

```bash
flutter build linux --release
```

产物在 `build/linux/x64/release/bundle/`：

```
bundle/
  juzhong_kefu        可执行文件（直接双击/命令行运行）
  lib/                Flutter engine 与插件 .so
  data/               flutter_assets（Dart 代码 + 图片资源）与 icudtl.dat
```

分发时把整个 `bundle/` 目录一起拷走（不要只拷可执行文件）。
目标机器需装 GTK3 运行时（`libgtk-3-0`），不需要装 Flutter SDK。

## Windows / macOS 为什么本机编不出

本项目只启用了 `linux` 平台（`flutter create --platforms linux`），
原因是：

- **Windows**：需要 Windows 系统 + Visual Studio（含 C++ 桌面开发组件）
  才能编 `flutter build windows`；本机是 Ubuntu，没有 Windows 工具链，
  也装不了 Visual Studio。
- **macOS**：需要 macOS + Xcode 才能编 `flutter build macos` / iOS；
  本机是 Ubuntu，没有 Xcode，也没有 Apple 签名环境。

要在能上网的对应系统上编：

```bash
# Windows（装好 Visual Studio 2022 + C++ 桌面开发后）：
flutter config --enable-windows-desktop
flutter create --platforms windows .   # 补生成 windows/ 目录（只需跑一次）
flutter build windows --release        # 产物 build/windows/x64/runner/Release/

# macOS（装好 Xcode 后）：
flutter config --enable-macos-desktop
flutter create --platforms macos .     # 补生成 macos/ 目录（只需跑一次）
flutter build macos --release          # 产物 build/macos/Build/Products/Release/
```

`lib/` 与 `pubspec.yaml` 是跨平台共用的，加平台只需补生成对应目录，
不用改业务代码。`linux/` 目录已提交在本仓库里。

## 还缺什么（骨架之后的工作）

- API 层完整实现合入（`lib/api/`、`lib/models/`、登录/会话/工单等动作方法）。
- 登录页接真实 login 动作；工作台接真实会话列表、消息流、客户信息。
- 原生能力接入 main.dart / 工作台（`NativeService` 已提供完整门面，
  见 `lib/native/native_service.dart` 头注释的接入说明）：`init()`、
  每次轮询后 `reportConversations`、轮询失败 `reportPollFailure`、
  有服务器地址后 `startConnectivityMonitoring`、登录后 `setUpdateAdmin`、
  更新 toast 按 `UpdateToastData` 渲染、设置页接快捷键自定义与开机自启开关。
- 真机验证：Windows/macOS 包、Linux 在有显示的机器上的点击验收
  （托盘菜单点击、快捷键唤出、通知点击进会话、离线页按钮）。

## 本机验证记录（2026-12-10 12:24 CST）

- `flutter analyze`：No issues found。
- `flutter test`：2/2 通过（主题色值 + 状态标签）。
- `flutter build linux --release`：成功，产物
  `build/linux/x64/release/bundle/`（50M），可执行文件
  `build/linux/x64/release/bundle/juzhong_kefu`。
- Xvfb 下实际运行并截图确认：首次启动显示**服务器设置页**；
  预置服务器地址后重启显示**登录页**（小聚形象、账号已预填、
  微信/QQ 真实品牌图标均正常显示）。运行日志只有无头环境常见的
  Atk/GSettings 噪音，无 Flutter 报错；验证用的预置配置已清除。

## 托盘 / 通知 / 打包验证记录（2026-12-10 14:13 CST）

- `flutter analyze lib/native test/native_service_test.dart test/native_update_hotkey_test.dart`：**No issues found**。
- `flutter test test/native_service_test.dart test/native_update_hotkey_test.dart`：**51/51 通过**（托盘菜单/提示、通知去重节流、离线重连、自启、更新文案 G6、快捷键解析与注册、更新流程状态机）。
- `packaging/build-linux.sh --deb`：成功。tar.gz 19.4M（`packaging/dist/juzhong-kefu-0.1.0-linux-x64.tar.gz`）、.deb 15.5M（`packaging/dist/juzhong-kefu_0.1.0_amd64.deb`，Depends 含 `libkeybinder-3.0-0`）；bundle 内含小聚图 `assets/images/mascot-main.png` 与 `libhotkey_manager_linux_plugin.so`、`libtray_manager_plugin.so`、`liblocal_notifier_plugin.so`。
- Xvfb 冒烟重跑（冒烟应用 `~/tray-smoke`，含 hotkey_manager/url_launcher 新依赖；证据：截图与日志在 `~/workspace/juzhong-team/smoke-evidence-20261210/`）：
  - 托盘在 D-Bus 上注册成功（StatusNotifierWatcher 收到 5 次 `RegisterStatusNotifierItem`），`tray available=true`；tooltip 缺口已修复为仅记一次日志、不再阻塞托盘菜单（日志：`[tray] 托盘 tooltip 不可用（Linux AppIndicator 无此接口）`）。
  - 系统通知真实弹出（dunst 截图）：“聚众客服（3 条未读）/ 2 个对话共收到 3 条新消息”。
  - 离线页渲染正常（截图）：“无法连接到服务器 / 服务器拒绝连接，服务可能未启动或端口未开放 / 5 秒后自动重试 / 立即重试 / 更换服务器地址”——连接被拒正确识别为“服务器挂了”而非“网络断了”。
  - 任务栏角标双通道：`badge title=(3) 聚众客服`。
  - 开机自启：`enabled=true` → `disable` 后 `false`（HOME 指向临时目录，未碰真实 `~/.config`）。
  - 全局快捷键：`hotkey available=true current=Ctrl+Alt+J`；窗口隐藏后 xdotool 发 Ctrl+Alt+J，日志出现第二次 `[smoke] window focused`，截图显示窗口重新出现。
  - 已知冒烟假象（非真实应用问题）：截图中小聚图显示为 📡 emoji 兜底，是冒烟应用未打包 juzhong_kefu 的 assets 所致；按钮呈紫色是冒烟应用的默认 Material 主题，真实应用用 AppColors（主蓝 #2563eb）。
- 环境事故与修复（本机问题，与项目无关）：本轮开始时 ninja、clang、libgtk-3-dev 等开发包从本机消失（apt 列表也被清空），构建一度被堵；已用阿里云镜像直链 + 本地 Packages 索引解析依赖闭包逐批装回（clang 18.1.3、ninja 1.12.1、gtk/notify/appindicator/secret/keybinder 各 -dev 包、dunst、xdotool、python3-dbus、python3-gi、imagemagick），并恢复了 apt 源。另：`/etc/timezone` 因 overlay 层权限问题写不进导致 tzdata 半配置，已删后重建解决。解析脚本在 `~/resolve-deps.py`（镜像慢，大包需多次断点续传）。

## 0.4.0 全文检索入口（2026-12-11）

工作台搜索框接入服务端 v1.9.0 `searchAll`（FTS5 + 中文二元分词）：
输入防抖 350ms 查询，结果面板按会话消息 / 工单 / 知识库分组，标题与
片段高亮关键词（多词逐词高亮）；点击直达——消息/关联工单开会话，
无会话工单切工单页定位选中（清筛选、翻页、演示工单自动显示），
知识条目切知识库页定位高亮并滚动到可见；键盘 ↑/↓ 循环移动选中、
Enter 打开、Esc 清空，搜索框带清空按钮；本地会话过滤照常并行。
旧服务器无 `searchAll`（报「未知接口: searchAll」）时自动降级：
面板只显示一行提示、不报错、不再重试。实现：`lib/models/search.dart`、
`lib/ui/search/global_search_panel.dart`，`JuzhongApi.searchAll`。

- `flutter analyze`：0 error（14 项既有 info/warning，非本轮引入）。
- `flutter test`：全过（新增 `test/global_search_test.dart` 11 项；
  线上冒烟 `live_server_check_test.dart` 改为默认跳过、
  `--dart-define=LIVE_CHECK=1` 开启，不再依赖公网/线上版本）。
- 本地 v1.9.0 服务端实测（临时目录构建、公开动作造数）：搜「退款」
  三类全命中、多词 AND、空结果、kinds 过滤、直达 id 均符（16 项）。
- Linux 包：`packaging/dist/juzhong-kefu-0.4.0-linux-x64.tar.gz`
  （30,524,152 字节）、`packaging/dist/juzhong-kefu_0.4.0_amd64.deb`
  （24,703,862 字节）。Windows/macOS 包仍需对应系统构建，未出。
