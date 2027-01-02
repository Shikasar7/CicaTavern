# 功能详解和报错

[← 使用指南](../../guide.md)

> ⭐ **GitHub 仓库：[Shikasar7/CicaTavern](https://github.com/Shikasar7/CicaTavern)**
>
> 如果觉得好用，请在 GitHub 上帮忙点一个 Star，你的喜欢就是作者持续更新的动力。

每个功能写在哪里打开、怎么用、哪些平台有。应用里也能问：左栏「直连对话」默认打开「应用帮助」，直接问就行。

- 提示了报错：[报错](errors.md)，把提示里的字复制到页面里搜（Ctrl+F）
- [常见问题](faq.md)
- [简介、下载和数据位置](overview.md)
- **[历次更新公告](updates.md)**：每一版的公告和图

## 先玩起来

![CicaTavern](../../../docs/screenshots/hero.webp)

### [安装和第一次打开](install.md)

四个平台怎么装，系统拦截怎么办，怎么卸载。

<details>
<summary>10 个功能</summary>

- [Windows 版安装和启动](install.md#install-windows)
- [Windows 提示「已保护你的电脑」或杀毒软件报毒](install.md#install-smartscreen)
- [排查问题（带控制台）.cmd](install.md#install-windows-console)
- [Mac 版（测试版）](install.md#install-mac)
- [安卓版](install.md#install-android)
- [桌面快捷方式](install.md#desktop-shortcut)
- [端口 8790](install.md#system-port)
- [卸载](install.md#uninstall)
- [代码签名和安装包校验](install.md#code-signing)
- [使用指南](install.md#app-guide)

</details>

### [接上模型](model.md)

选哪一家，Key 怎么填，连不上怎么查。

<details>
<summary>40 个功能</summary>

- [添加模型供应商](model.md#provider-add)
- [供应商模板一览](model.md#provider-templates)
- [填 API Key](model.md#provider-api-key)
- [从接口获取模型列表（测试连接）](model.md#provider-model-list)
- [哪些模型能看图](model.md#provider-model-pictures)
- [默认模型](model.md#model-default)
- [思考和努力程度](model.md#model-thinking)
- [接口类型和 Base URL](model.md#provider-api-type)
- [供应商的网络：直连还是走代理](model.md#provider-network)
- [最大输出 token（回复被截断）](model.md#provider-max-tokens)
- [供应商的高级选项](model.md#provider-advanced)
- [传输方式：不用流式](model.md#provider-stream)
- [缓存保留时长（Anthropic 接口）](model.md#provider-cache-ttl)
- [导出供应商（含密钥）](model.md#provider-export)
- [导入供应商](model.md#provider-import)
- [DeepSeek](model.md#provider-deepseek)
- [OpenRouter](model.md#provider-openrouter)
- [Anthropic（Claude 官方 API）](model.md#provider-anthropic)
- [OpenAI](model.md#provider-openai)
- [用 ChatGPT 会员登录聊天](model.md#provider-chatgpt-plan)
- [ChatGPT 会员额度的三个开关](model.md#chatgpt-plan-switches)
- [ChatGPT 会员额度不能做什么](model.md#chatgpt-plan-limits)
- [退出 ChatGPT 登录、换账号、断开](model.md#chatgpt-plan-sign-out)
- [官方附加包](model.md#official-addons)
- [Gemini API（AI Studio）](model.md#provider-gemini)
- [Gemini Agent Platform（原 Vertex AI）](model.md#provider-gemini-agent-platform)
- [Kimi（月之暗面）](model.md#provider-kimi)
- [智谱 GLM](model.md#provider-zhipu)
- [通义千问](model.md#provider-qwen)
- [硅基流动](model.md#provider-siliconflow)
- [火山方舟 Agent Plan](model.md#provider-volcengine)
- [xAI Grok](model.md#provider-grok)
- [本机 Ollama 和 LM Studio](model.md#provider-ollama)
- [中转站（第三方 API）](model.md#provider-relay)
- [能不能用 Claude 订阅（Pro / Max）](model.md#provider-claude-subscription)
- [哪些供应商能命中缓存](model.md#prompt-cache-providers)
- [网络代理](model.md#proxy-settings)
- [「现在走 …」是什么意思](model.md#proxy-status)
- [哪些请求走代理](model.md#proxy-scope)
- [安卓版怎么用代理](model.md#proxy-android)

</details>

### [开始第一段故事](first-story.md)

去哪找卡，怎么开局；不用卡也能直接聊。

<details>
<summary>8 个功能</summary>

- [三步开始](first-story.md#first-steps)
- [新对话](first-story.md#chat-new)
- [直连对话](first-story.md#chat-direct)
- [文件工具：让助手读写文件夹（Beta）](first-story.md#chat-file-tools)
- [应用帮助：问助手 CicaTavern 怎么用](first-story.md#chat-app-help)
- [选择开场白](first-story.md#chat-greeting-pick)
- [搜索设置](first-story.md#settings-search)
- [界面语言](first-story.md#ui-language)

</details>

### [从 SillyTavern 搬过来](from-sillytavern.md)

卡、预设、聊天记录怎么带过来，哪些能用、哪些不能。

<details>
<summary>10 个功能</summary>

- [导入角色卡、世界书或预设](from-sillytavern.md#card-import)
- [导入别人打包的压缩包（图包、整合包、.charx）](from-sillytavern.md#card-import-zip)
- [RisuAI 做的卡](from-sillytavern.md#risu-cards)
- [导出成 SillyTavern 对话记录](from-sillytavern.md#chat-export-sillytavern)
- [导入 SillyTavern 的对话记录](from-sillytavern.md#chat-import-sillytavern)
- [你的角色和 SillyTavern 角色管理互通](from-sillytavern.md#writing-persona-import-export)
- [导入 SillyTavern 预设](from-sillytavern.md#preset-import)
- [正则和 SillyTavern 的兼容](from-sillytavern.md#regex-st-compat)
- [世界书兼容 SillyTavern 的哪些设置](from-sillytavern.md#book-st-compat)
- [宏](from-sillytavern.md#macros)

</details>

## 每天怎么玩

![文字模式，正文下面是卡自带的状态栏](../../../docs/screenshots/play-read.webp)

### [读、写、重来](chat.md)

重新生成、改字、回滚、选项、隐藏楼层，找旧内容。

<details>
<summary>34 个功能</summary>

- [开场白和回复里的图片链接](chat.md#chat-picture-links)
- [对话列表：改名、删除](chat.md#chat-list-manage)
- [发送消息](chat.md#chat-send)
- [后台生成：切走也会写完](chat.md#chat-background-generation)
- [停止生成](chat.md#chat-stop)
- [重新生成](chat.md#chat-regenerate)
- [继续生成](chat.md#chat-continue)
- [自动续写](chat.md#auto-continue)
- [切换回复版本 ‹ ›](chat.md#chat-reply-versions)
- [修改消息](chat.md#chat-edit-message)
- [复制消息](chat.md#chat-copy-message)
- [编辑重发](chat.md#chat-edit-resend)
- [回滚到这里](chat.md#chat-rollback)
- [这一轮的状态](chat.md#chat-floor-state)
- [删除一条消息](chat.md#chat-delete-message)
- [隐藏这一轮](chat.md#chat-hide-round)
- [输入框里的命令：批量隐藏楼层](chat.md#chat-commands)
- [隐藏楼层](chat.md#hide-floors)
- [快捷回复](chat.md#quick-replies)
- [导出剧情存档](chat.md#chat-story-export)
- [导入存档](chat.md#chat-story-import)
- [导出成文本：TXT 和 Markdown](chat.md#chat-text-export)
- [行动选项](chat.md#chat-choices)
- [换一组选项 / 补写选项](chat.md#chat-choices-rewrite)
- [显示模型的思考过程](chat.md#chat-show-reasoning)
- [回看历史与搜索](chat.md#chat-history-search)
- [刻度条和「第 N 轮」](chat.md#chat-history-rail)
- [很长的对话只画最近一段](chat.md#chat-recent-window)
- [联网搜索](chat.md#chat-web-search)
- [发图片给模型看](chat.md#chat-pictures)
- [给这个对话换模型](chat.md#chat-switch-model)
- [给这个对话单独选思考](chat.md#chat-thinking)
- [消息下面的按钮](chat.md#chat-message-buttons)
- [消息下面的小标签](chat.md#chat-reply-marks)

</details>

### [你的角色、文风和预设](writing.md)

怎么写自己，怎么换文风，改了为什么没生效。

<details>
<summary>32 个功能</summary>

- [快捷开关](writing.md#chat-quick-switches)
- [给这个对话换预设](writing.md#chat-switch-preset)
- [你的角色（玩家人设）](writing.md#writing-persona)
- [我的头像](writing.md#my-avatar)
- [文风](writing.md#writing-style)
- [内置文风](writing.md#writing-style-builtin)
- [文风的导入导出](writing.md#writing-style-import-export)
- [这张卡用的角色和文风](writing.md#writing-card-picks)
- [换当前对话的角色或文风](writing.md#writing-use-in-chat)
- [写作语言](writing.md#writing-language)
- [每轮回复字数](writing.md#writing-reply-length)
- [预设窗口：选用和切换预设](writing.md#preset-window)
- [编辑预设的条目](writing.md#preset-edit)
- [预设条目的「前缀」「每轮」标签](writing.md#preset-prefix-turn)
- [聊天记录之后的条目：放进前缀 / 同酒馆 / 每轮都留](writing.md#preset-post-mode)
- [预设的选项写法](writing.md#preset-choice-names)
- [快捷开关](writing.md#preset-quick)
- [基础预设](writing.md#preset-basic)
- [编辑基础预设的条目](writing.md#preset-basic-edit)
- [基础预设的选项](writing.md#preset-basic-options)
- [基础预设的文风](writing.md#preset-basic-style)
- [题材尺度与破限](writing.md#preset-jailbreak)
- [视觉小说预设](writing.md#preset-vn)
- [改了预设为什么没生效：应用到当前对话](writing.md#preset-apply)
- [导出预设、搬到另一台设备](writing.md#preset-export)
- [预设里的思考：显示思考、努力程度](writing.md#preset-thinking)
- [给一张卡指定预设](writing.md#preset-for-card)
- [预设快照：同一个预设存成几份](writing.md#preset-snapshot)
- [对话修改预设](writing.md#preset-talk)
- [内置功能的附加提示词](writing.md#tool-prompts)
- [屏蔽词](writing.md#blockwords)
- [屏蔽词的大小写、整词和例外](writing.md#blockwords-more)

</details>

### [聊得久也不乱](memory.md)

压缩上下文、长期记忆、缓存，每轮花了多少。

<details>
<summary>14 个功能</summary>

- [换模型前先压缩](memory.md#chat-switch-model-compact)
- [压缩上下文](memory.md#context-compact)
- [上下文用量](memory.md#context-meter)
- [自动压缩的设置](memory.md#context-compact-settings)
- [压缩没有成功](memory.md#context-compact-failed)
- [查看、修改剧情存档，撤销压缩](memory.md#context-recap)
- [长期记忆（Beta）](memory.md#context-memory)
- [记忆簿](memory.md#context-memory-book)
- [边玩边整理](memory.md#context-memory-tidy)
- [用量与缓存](memory.md#usage-dashboard)
- [右栏「上一轮」：这一轮的缓存](memory.md#usage-last-turn)
- [查看当前对话的提示词](memory.md#prefix-view)
- [重建当前对话的前缀](memory.md#prefix-rebuild)
- [固定前缀和缓存命中](memory.md#prefix-cache)

</details>

### [让故事往你要的方向走](steer.md)

剧情向导、剧本、支线和分支。

<details>
<summary>13 个功能</summary>

- [剧本](steer.md#chat-plot)
- [支线](steer.md#chat-plot-sides)
- [故事岔开了](steer.md#chat-plot-stray)
- [剧本进度谁来判断](steer.md#chat-plot-judge)
- [回到岔路口换一条路](steer.md#chat-plot-fork-back)
- [剧本的路线图](steer.md#chat-plot-map)
- [做剧本、改剧本](steer.md#card-plots)
- [剧本分卷](steer.md#card-plot-volumes)
- [剧本出口的条件](steer.md#card-plot-conditions)
- [让向导写剧本](steer.md#card-plot-guide)
- [剧情向导](steer.md#chat-story-guide)
- [从这里分支](steer.md#chat-branch-here)
- [分支到新对话](steer.md#chat-fork)

</details>

## 换个玩法

![视觉小说模式](../../../docs/screenshots/play-watch.webp)

### [视觉小说](visual-novel.md)

怎么进、怎么操作，存档、HUD 和 CG 回廊。

<details>
<summary>24 个功能</summary>

- [视觉小说模式](visual-novel.md#vn-mode)
- [视觉小说的操作和快捷键](visual-novel.md#vn-controls)
- [配图在剧情里出现（视觉小说）](visual-novel.md#vn-step-picture)
- [看这一轮的全文（视觉小说）](visual-novel.md#vn-page)
- [视觉小说的对话框：大小、字号和「接着写」](visual-novel.md#vn-box)
- [视觉小说的界面主题](visual-novel.md#vn-look)
- [名字栏和说话人](visual-novel.md#vn-speaker)
- [对白标注](visual-novel.md#vn-dialogue-marks)
- [选项菜单（轮到你了）](visual-novel.md#vn-choices)
- [演出效果、换天和回忆](visual-novel.md#vn-effects)
- [回复里的界面（视觉小说）](visual-novel.md#vn-reply-panels)
- [视觉小说的 HUD](visual-novel.md#vn-hud)
- [视觉小说存档读档](visual-novel.md#vn-saves)
- [CG 回廊](visual-novel.md#vn-cg-gallery)
- [全屏看 CG：缩放和滑动翻页](visual-novel.md#cg-zoom)
- [卡的 CG](visual-novel.md#vn-card-cg)
- [缠斗的 CG](visual-novel.md#hold-cg)
- [普通对话里的卡的 CG](visual-novel.md#chat-card-cg)
- [CG 的动态（推镜、高潮）](visual-novel.md#cg-motion)
- [战斗立绘（战败、胜利）](visual-novel.md#fight-cg)
- [视觉小说里改朗读和配图设置（▾）](visual-novel.md#vn-quick-settings)
- [视觉小说逐句朗读](visual-novel.md#vn-read-aloud)
- [改用视觉小说预设？](visual-novel.md#vn-preset-offer)
- [手机上的视觉小说](visual-novel.md#vn-phone)

</details>

### [给视觉小说备好画面](stage.md)

立绘、表情和场景，一键备齐，让立绘动起来。

<details>
<summary>17 个功能</summary>

- [立绘](stage.md#vn-sprites)
- [立绘大小](stage.md#vn-sprite-size)
- [立绘高低](stage.md#vn-sprite-height)
- [衣柜里每套的立绘](stage.md#vn-outfit-sprites)
- [立绘微动](stage.md#vn-live-sprites)
- [给立绘做微动](stage.md#vn-live-make)
- [自己上传闭眼图（微动）](stage.md#vn-live-eyes-upload)
- [画完图列表停在原处](stage.md#vn-library-stay)
- [立绘抠图](stage.md#vn-cutout)
- [表情差分](stage.md#vn-expressions)
- [导入表情包](stage.md#vn-expression-pack)
- [场景图（背景）](stage.md#vn-scenes)
- [「场景」窗口](stage.md#vn-scene-library)
- [自选背景](stage.md#vn-own-background)
- [一键画人物、一键备齐](stage.md#vn-prepare-all)
- [一键画地点](stage.md#vn-draw-places)
- [做成视觉小说](stage.md#vn-make)

</details>

### [游戏规则和战斗](battle.md)

什么时候该开；检定、战斗、成长和收服。

<details>
<summary>39 个功能</summary>

- [游戏规则](battle.md#game-rules)
- [契约共鸣](battle.md#game-resonance)
- [战斗](battle.md#game-battle)
- [队伍和同伴](battle.md#game-party)
- [敌人的强弱](battle.md#game-strength)
- [成长：升级带来什么](battle.md#game-growth)
- [属性历练、突破和战力](battle.md#game-practice)
- [装备](battle.md#game-gear)
- [羁绊](battle.md#game-bond)
- [成长节奏：升级快一点还是慢一点](battle.md#game-pace)
- [天赋](battle.md#game-perks)
- [打不过又躲不掉的仗：交给剧情](battle.md#game-beyond)
- [成长以后的敌人：跟上一半、记住强度、直接了结](battle.md#game-follow)
- [技能的种类和附加效果](battle.md#game-skill-adds)
- [技能的自定义数值、倍率按钮和更多效果](battle.md#game-skill-free)
- [按你的角色定开局：强弱、属性和技能](battle.md#game-start-persona)
- [精英和首领的招式效果](battle.md#game-foe-adds)
- [技能特写：放技能时切到一张全屏图](battle.md#game-skill-cutin)
- [大天赋：突破时多选一个](battle.md#game-big-perks)
- [游戏菜单的成长页和里程碑](battle.md#game-growth-page)
- [规则窗口里的装备和装备的叫法](battle.md#game-gear-list)
- [里程碑和奖励](battle.md#game-milestones)
- [形态：变身、觉醒、进化](battle.md#game-forms)
- [题材包](battle.md#game-packs)
- [只指挥、不上场](battle.md#game-command)
- [类型克制](battle.md#game-types)
- [收服](battle.md#game-tame)
- [打赢以后的收获](battle.md#game-spoils)
- [异常状态和战败的代价](battle.md#game-conditions)
- [擒技、缠斗和 QTE](battle.md#game-holds)
- [护体、破防和压制](battle.md#game-guard)
- [处境和印记](battle.md#game-plight)
- [群像：几位主角轮流扮演](battle.md#game-heroes)
- [理智](battle.md#game-sanity)
- [游戏菜单](battle.md#game-bag)
- [秘籍：用了学会技能的物品](battle.md#game-teach)
- [资质：高阶位保底和提升资质的道具](battle.md#game-talent-items)
- [两种钱](battle.md#game-money)
- [切磋和试招](battle.md#game-spar)

</details>

### [模拟经营](sim.md)

排班、打烊、招人、外出，一直到结局。

<details>
<summary>21 个功能</summary>

- [模拟经营](sim.md#sim-gameplay)
- [模拟经营的成批做和按客人卖：单子、菜单、行情和打烊](sim.md#sim-house)
- [模拟经营的「下一步」、地契和品级章节](sim.md#sim-deeds)
- [模拟经营的悬赏等级、头目、材料和铁匠炉](sim.md#sim-forge)
- [模拟经营的活物和出门](sim.md#sim-beasts)
- [模拟经营的盼头、名录、席面和贵客](sim.md#sim-ledger)
- [模拟经营的事件和来客](sim.md#sim-events)
- [模拟经营的场地升级：五级、两条路、多站几个人](sim.md#sim-upgrade)
- [模拟经营的掌柜等级和本事](sim.md#sim-keeper)
- [模拟经营的阵营好处、赔礼和寻仇](sim.md#sim-sides)
- [模拟经营的店的品级、招牌菜和默契](sim.md#sim-grade)
- [模拟经营的暗账：夹带、动手、风声和被扣的人](sim.md#sim-shadow)
- [换一块经营盘面](sim.md#sim-swap)
- [模拟经营的伙计：岗位、升级和练功](sim.md#sim-staff)
- [模拟经营的人物页：立绘、加点、装备和 CG](sim.md#sim-person)
- [模拟经营的招募：招贤帖、概率和入伙](sim.md#sim-recruit)
- [在经营中表明心意](sim.md#sim-confess)
- [模拟经营的结局：一局多少天、欠债、工钱和图鉴](sim.md#sim-endings)
- [模拟经营的黄历：节日、集市、约定和告示](sim.md#sim-calendar)
- [编辑经营内容和模拟检查](sim.md#sim-edit)
- [模拟经营和战斗：收服的人进店、队伍上工、背包互通](sim.md#sim-party)

</details>

### [群聊和读小说](group-novel.md)

聊天气泡和表情包；导入一本小说来读。

<details>
<summary>5 个功能</summary>

- [群聊显示](group-novel.md#group-chat-view)
- [读小说：导入一部小说，按章节读](group-novel.md#novel-vn)
- [读小说：普通阅读、目录和翻章](group-novel.md#novel-reading)
- [表情包](group-novel.md#stickers)
- [一键画表情包](group-novel.md#sticker-drawing)

</details>

## 画面和声音

![同一张脸的两种画风](../../../docs/screenshots/art-styles.webp)

### [配图](pictures.md)

画图方式怎么选，第一张图怎么画出来。

<details>
<summary>36 个功能</summary>

- [配图与声音设置窗口](pictures.md#media-settings)
- [从角色卡「⋯」改配图与声音](pictures.md#card-media-shortcuts)
- [给回复配图](pictures.md#draw-reply)
- [从图库选配图或上传本地图片](pictures.md#reply-pick-picture)
- [配图框：改提示词、重写、换个画法](pictures.md#draw-prompt-dialog)
- [重画、改提示词和旧图](pictures.md#draw-redraw)
- [配图放在哪：画的那一句下面](pictures.md#draw-place)
- [一次画几张](pictures.md#draw-count)
- [配图存为 CG](pictures.md#draw-keep-cg)
- [新回复自动配图、自动朗读](pictures.md#media-auto)
- [生图方案：存几种画图设置一点就换](pictures.md#image-presets)
- [画图方式](pictures.md#draw-methods)
- [画图尺寸](pictures.md#draw-size)
- [用 Codex 画图](pictures.md#draw-codex)
- [在手机上本地画图](pictures.md#draw-phone)
- [OpenAI 兼容图片接口](pictures.md#draw-openai)
- [MOSS-Image（MOSI 开放平台）](pictures.md#draw-moss)
- [Gemini 原生生图（Nano Banana）](pictures.md#draw-gemini)
- [NovelAI](pictures.md#draw-novelai)
- [ComfyUI：导入工作流](pictures.md#draw-comfyui-workflow)
- [ComfyUI：背景和立绘单独用的工作流](pictures.md#draw-comfyui-purpose)
- [ComfyUI 简单模式](pictures.md#draw-comfyui-simple)
- [ComfyUI 的负面提示词](pictures.md#draw-comfyui-negative)
- [SD WebUI / Forge](pictures.md#draw-sdwebui)
- [这一张怎么画：临时换画图方式和模型](pictures.md#draw-pick-once)
- [抽图历史（旧图）](pictures.md#draw-history)
- [画面提示词怎么写：辅助模型单独写 / 接着对话写](pictures.md#draw-prompt-source)
- [辅助模型](pictures.md#draw-helper-model)
- [提示词写法：自然语言和标签](pictures.md#draw-prompt-style)
- [提示词详细程度](pictures.md#draw-prompt-detail)
- [写提示词的额外要求（生图 skill）](pictures.md#draw-prompt-rules)
- [画风与 LoRA（每张卡）](pictures.md#draw-card-style)
- [我的画风（画师串列表、默认画风）](pictures.md#draw-style-library)
- [画风预设](pictures.md#draw-style-presets)
- [图库](pictures.md#gallery)
- [提示词库](pictures.md#draw-prompt-library)

</details>

### [角色长什么样](roster.md)

角色名册、人设图、衣柜和画风。

<details>
<summary>10 个功能</summary>

- [角色名册](roster.md#roster)
- [这张卡本身是谁](roster.md#roster-card-self)
- [名册里每个角色填什么](roster.md#roster-looks)
- [衣柜：每人几套衣服](roster.md#roster-wardrobe)
- [衣服跟着变量走](roster.md#wear-variable)
- [换装间：换衣服，先看再穿](roster.md#wear-change)
- [卡的画风：几种画风换着看](roster.md#card-art-styles)
- [人设图](roster.md#roster-ref-picture)
- [让辅助模型起草角色名册](roster.md#roster-draft)
- [从对话里补充角色名册](roster.md#roster-from-chat)

</details>

### [朗读、音乐和语音输入](voice.md)

先用免费的；再给每个人配一个音色，放自己的背景音乐。

<details>
<summary>21 个功能</summary>

- [朗读回复](voice.md#tts-read)
- [点一句对白单独听](voice.md#tts-click-line)
- [对白音色和旁白音色](voice.md#tts-card-voices)
- [默认对白音色](voice.md#tts-default-voice)
- [每个角色自己的音色](voice.md#tts-cast-voices)
- [朗读来源](voice.md#tts-sources)
- [浏览器音色](voice.md#tts-browser)
- [供应商的朗读接口（OpenAI 兼容）](voice.md#tts-provider)
- [Fish Audio](voice.md#tts-fish)
- [MiniMax 朗读](voice.md#tts-minimax)
- [MOSS 朗读](voice.md#tts-moss)
- [通义千问朗读](voice.md#tts-qwen)
- [Gemini 朗读](voice.md#tts-gemini)
- [本地语音桥接](voice.md#tts-bridge)
- [音乐与音效](voice.md#game-sound)
- [语音输入](voice.md#stt-dictation)
- [录音交给谁转写](voice.md#stt-sources)
- [供应商的语音转写（SenseVoice、whisper）](voice.md#stt-provider)
- [浏览器语音识别](voice.md#stt-browser)
- [本地 whisper 服务](voice.md#stt-whisper)
- [手机上的语音输入](voice.md#stt-phone)

</details>

### [外观和阅读](looks.md)

主题、字体、界面大小，手机全屏。

<details>
<summary>23 个功能</summary>

- [主题](looks.md#theme)
- [手机上的顶栏和全屏](looks.md#phone-topbar-fullscreen)
- [调整顶栏按钮的顺序](looks.md#topbar-pill-order)
- [调整角色卡和对话列表的高度](looks.md#list-split)
- [收起左栏和右栏](looks.md#panes-fold)
- [拖动调整左栏和右栏的宽度](looks.md#panes-resize)
- [配色](looks.md#theme-palette)
- [琉璃主题](looks.md#theme-glass)
- [自定义配色（细调颜色）](looks.md#theme-custom-colors)
- [我的主题](looks.md#theme-packs)
- [做一套主题](looks.md#theme-maker)
- [让 agent 来改主题](looks.md#theme-agent)
- [我的配色](looks.md#theme-my-palettes)
- [对话修改主题](looks.md#theme-talk)
- [故事正文的字体和字号](looks.md#theme-font)
- [出字效果](looks.md#theme-reveal)
- [等待时的提示](looks.md#wait-hints)
- [正文宽度](looks.md#theme-read-width)
- [界面大小](looks.md#theme-ui-size)
- [背景图](looks.md#theme-backdrop)
- [对话修改是什么](looks.md#talk-edit)
- [回复写完后回到开头](looks.md#reading-reply-top)
- [写回复时跟着往下走](looks.md#reading-follow)

</details>

## 卡和世界书

![创意工坊的浏览页（作者和数字是演示数据）](../../../docs/screenshots/workshop.webp)

### [管理角色卡](cards.md)

整理、更新、素材包、导出；状态栏、变量和卡脚本。

<details>
<summary>39 个功能</summary>

- [下载和更新角色卡素材包](cards.md#card-asset-pack)
- [更新角色卡的新版本](cards.md#card-update-version)
- [搜索角色卡](cards.md#card-search)
- [角色卡的「⋯」菜单](cards.md#card-menu)
- [置顶角色卡](cards.md#card-pin)
- [收藏角色卡](cards.md#card-favorite)
- [角色卡排序与拖动](cards.md#card-reorder)
- [角色卡分组](cards.md#card-groups)
- [归档角色卡](cards.md#card-archive)
- [删除角色卡](cards.md#card-delete)
- [把删了卡的对话接回来](cards.md#card-delete-chats)
- [导出角色卡](cards.md#card-export)
- [导出成 .charx](cards.md#card-export-charx)
- [导出角色卡时带上图片和设置](cards.md#card-export-pack)
- [卡的文件：给卡加附带文件和界面图](cards.md#card-files)
- [角色卡头像](cards.md#card-avatar)
- [右栏的角色卡信息](cards.md#card-info-panel)
- [MVU 变量](cards.md#mvu-variables)
- [状态面板：查看和手动改变量](cards.md#mvu-status-panel)
- [状态栏](cards.md#mvu-status-bar)
- [补写变量](cards.md#mvu-fill-variables)
- [这轮变量没更新上](cards.md#mvu-turn-issues)
- [卡片界面（回复里的网页界面）](cards.md#card-ui-frames)
- [界面里套着页面的卡](cards.md#card-ui-inner-pages)
- [从页面上读聊天楼层](cards.md#card-ui-chat-page)
- [卡脚本接管回复里的卡面](cards.md#card-ui-face-takeover)
- [卡片界面读角色表](cards.md#card-ui-sheet)
- [关掉一张卡的脚本](cards.md#card-scripts-switch)
- [卡片界面权限](cards.md#card-ui-permissions)
- [卡片界面连不上自己的 API](cards.md#card-ui-relay)
- [卡片界面调用模型](cards.md#card-ui-generate)
- [EJS 模板（提示词模板）](cards.md#card-ejs-template)
- [酒馆助手脚本](cards.md#card-helper-scripts)
- [跟着变量的卡脚本](cards.md#card-script-hooks)
- [卡脚本的按钮和小窗](cards.md#card-script-buttons)
- [脚本界面自动全屏](cards.md#card-script-fullscreen)
- [预设里的酒馆助手脚本](cards.md#preset-helper-scripts)
- [全局的酒馆助手脚本](cards.md#global-helper-scripts)
- [改了角色卡，进行中的对话怎么用上](cards.md#card-edit-prefix)

</details>

### [世界书和正则](books.md)

条目怎么触发、怎么挂到卡上；正则改显示还是改发送。

<details>
<summary>27 个功能</summary>

- [正则管理](books.md#regex-window)
- [新建和编辑一条正则](books.md#regex-edit)
- [只改显示、只改发给模型（仅格式显示 / 仅格式提示词）](books.md#regex-effect)
- [正则集](books.md#regex-sets)
- [正则多选：成批开关、复制、移动](books.md#regex-bulk)
- [导入导出正则](books.md#regex-import-export)
- [对话修改正则](books.md#regex-talk)
- [世界书扫描最近几条](books.md#book-scan-depth)
- [世界书递归触发](books.md#book-recursion)
- [同一条目隔几轮可再注入](books.md#book-reinject)
- [每几轮重发一次完整状态](books.md#book-state-refresh)
- [变量很多时，只发在场角色的变量](books.md#book-state-present)
- [动态设定清理](books.md#book-dynamic-strip)
- [世界书窗口：管理世界书](books.md#book-manager)
- [导入世界书](books.md#book-import)
- [常驻条目和关键词条目（蓝灯、绿灯）](books.md#book-constant-keyword)
- [世界书和预设里的变量宏](books.md#book-variable-macros)
- [查看和修改条目](books.md#book-entry-edit)
- [挂载的世界书](books.md#book-mount)
- [全局世界书](books.md#book-global)
- [书的设置：名称、备注、扫描深度、整本的关键词](books.md#book-settings)
- [条目多选、复制和移动](books.md#book-bulk)
- [卡里自带的世界书：导出和抽出](books.md#book-own)
- [导出、复制、删除世界书](books.md#book-export)
- [搜索世界书和条目](books.md#book-search)
- [从小说抽取世界书](books.md#book-novel)
- [对话修改世界书、用对话来写](books.md#book-talk)

</details>

### [创作一张卡](create.md)

从一个想法到能玩，也能从小说做卡。

<details>
<summary>34 个功能</summary>

- [创作角色卡里的定制外观](create.md#forge-status-skin)
- [从已有的卡学结构](create.md#forge-learn)
- [创作角色卡](create.md#forge-start)
- [创作角色卡里的剧本](create.md#forge-plot)
- [卡的设定（开始前的选项）](create.md#forge-options)
- [创作角色卡的高级选项](create.md#forge-advanced)
- [玩法积木](create.md#forge-bricks)
- [日程、关系网、路线与结局](create.md#forge-bricks-story)
- [卡的规模](create.md#forge-scale)
- [给我灵感、交给 Cica](create.md#forge-ideas)
- [从小说开始做卡](create.md#forge-novel)
- [穿书：几本小说做一张卡](create.md#forge-crossbook)
- [给向导附资料](create.md#forge-references)
- [聊想法](create.md#forge-discuss)
- [设定草图](create.md#forge-sketch)
- [定方案](create.md#forge-plan)
- [方案页直接加、改、删](create.md#forge-plan-edit)
- [出三版来挑](create.md#forge-plan-variants)
- [状态栏与门面](create.md#forge-look)
- [方案里的状态栏](create.md#forge-status-bar)
- [只读变量和变量模板](create.md#forge-var-templates)
- [性格分阶段和事件](create.md#forge-stages-events)
- [你在这张卡里的名字](create.md#forge-player-name)
- [你在这张卡里的性别](create.md#forge-player-gender)
- [动笔：后台写卡和进度](create.md#forge-write)
- [打磨与头像](create.md#forge-polish)
- [数值预览](create.md#forge-values-preview)
- [创作角色卡的头像](create.md#forge-avatar)
- [保存为角色卡、更新这张卡](create.md#forge-save)
- [创作的卡导到 SillyTavern](create.md#forge-export-st)
- [创作用哪个模型、花多少](create.md#forge-model)
- [草稿：继续创作、新卡](create.md#forge-drafts)
- [创作角色卡里的门面](create.md#forge-front)
- [做成视觉小说（创作角色卡里）](create.md#forge-vn)

</details>

### [修改和检查角色卡](edit.md)

对话修改、状态栏外观、开场页、试玩体检。

<details>
<summary>28 个功能</summary>

- [修改角色卡](edit.md#card-edit)
- [对话修改角色卡](edit.md#card-edit-talk)
- [向导能看、能改的](edit.md#card-edit-access)
- [修改角色卡里的状态栏](edit.md#card-edit-status-bar)
- [编辑状态栏的地图](edit.md#status-map-edit)
- [状态栏的定制外观](edit.md#status-bar-skin)
- [外观库](edit.md#status-bar-look-library)
- [定制外观里的图](edit.md#status-bar-skin-pictures)
- [状态栏预览试数值](edit.md#status-bar-tryout)
- [开场页](edit.md#card-cover)
- [开场页的背景图](edit.md#card-cover-art)
- [状态栏上的立绘和场景图](edit.md#status-bar-art)
- [状态栏的版式](edit.md#status-bar-layout)
- [状态栏里的小手机](edit.md#status-bar-phone)
- [状态栏和开场页的动效](edit.md#status-bar-effect)
- [检查这张卡](edit.md#card-check)
- [试玩体检](edit.md#card-trial)
- [试玩的玩家是什么样的人](edit.md#card-trial-player)
- [试玩查数值和事件](edit.md#card-trial-values)
- [全本检查](edit.md#card-check-whole)
- [在检查里修试玩的问题](edit.md#card-trial-fix)
- [检查玩法积木和状态栏样式](edit.md#card-check-bricks)
- [给已有的卡加玩法积木](edit.md#card-brick-add)
- [角色采访：写对话示例](edit.md#card-interview)
- [给向导附文件、读对话](edit.md#card-edit-references)
- [后来出场的角色](edit.md#card-newcomer)
- [换头像、生成头像](edit.md#card-edit-avatar)
- [导出角色卡（带上正则集）](edit.md#card-edit-export)

</details>

### [创意工坊、插件和 mod](workshop.md)

安装、更新、退回和授权；发布自己的作品。

<details>
<summary>25 个功能</summary>

- [发布到工坊](workshop.md#workshop-publish)
- [发布更新](workshop.md#workshop-publish-update)
- [工坊作品的贡献者](workshop.md#workshop-credits)
- [共同更新（给别人的作品提交更新）](workshop.md#workshop-proposals)
- [改作品和撤回](workshop.md#workshop-update-withdraw)
- [工坊账号和作者钥匙](workshop.md#workshop-account)
- [工坊](workshop.md#workshop)
- [已安装和更新](workshop.md#workshop-installed)
- [工坊的红点](workshop.md#workshop-dots)
- [工坊的成人内容](workshop.md#workshop-adult)
- [举报工坊里的作品](workshop.md#workshop-report)
- [第三方源](workshop.md#workshop-third-party)
- [工坊的装的次数和喜欢](workshop.md#workshop-counts)
- [工坊的评论](workshop.md#workshop-comments)
- [作者主页和关注](workshop.md#workshop-follow)
- [创作者等级和成就](workshop.md#workshop-levels)
- [Discord 服务器和关联账号](workshop.md#discord)
- [工坊的投票和错误报告](workshop.md#workshop-polls)
- [工坊里的 mod](workshop.md#workshop-mods)
- [做成 mod](workshop.md#workshop-make-mod)
- [从文件装 mod](workshop.md#workshop-mod-file)
- [插件悬浮窗](workshop.md#plugin-overlay)
- [插件](workshop.md#plugins)
- [插件改写请求和补救断流](workshop.md#plugins-transport)
- [写插件和发布插件](workshop.md#plugins-make)

</details>

### [扩展](extensions.md)

能改应用本身的小程序：装之前看什么，怎么停、怎么退回，页面打不开怎么办。

<details>
<summary>4 个功能</summary>

- [扩展](extensions.md#extensions)
- [被标为恶意的扩展](extensions.md#extensions-malicious)
- [扩展的安全模式](extensions.md#extensions-safe)
- [写扩展](extensions.md#extensions-make)

</details>

## 设备和数据

![手机上的文字模式和视觉小说](../../../docs/screenshots/phones.webp)

### [手机和电脑一起用](devices.md)

手机访问、多端同步、备份搬家，三种怎么选。

<details>
<summary>13 个功能</summary>

- [手机访问（手机打开电脑上的酒馆）](devices.md#lan-access)
- [添加到主屏幕](devices.md#lan-home-screen)
- [出门用（Tailscale）](devices.md#lan-tailscale)
- [手机打不开链接](devices.md#lan-troubleshoot)
- [手机和电脑自动同步](devices.md#chat-multi-device-sync)
- [多端同步（局域网）](devices.md#lan-sync)
- [写完提醒](devices.md#reply-alerts)
- [手机切到后台时回复被掐断](devices.md#phone-background)
- [对话包：整段对话搬到另一台设备](devices.md#chat-package)
- [备份和换设备](devices.md#data-backup-move)
- [给备份里的密钥加口令](devices.md#data-backup-passphrase)
- [多端同步和创意工坊](devices.md#lan-sync-workshop)
- [多端同步时两边都改过、删除和撤销](devices.md#lan-sync-conflicts)

</details>

### [更新、数据和隐私](data.md)

数据在哪，怎么更新和退回，会连哪些地方。

<details>
<summary>17 个功能</summary>

- [数据存在哪](data.md#data-location)
- [检查更新](data.md#update-check)
- [自动接收小修复](data.md#content-updates)
- [国内更新镜像（cnb.cool）](data.md#update-mirror)
- [应用内更新（Windows）](data.md#update-windows)
- [固定入口（CicaTavern 文件夹）](data.md#update-fixed-folder)
- [回到上一版](data.md#update-rollback)
- [清理旧版本](data.md#update-clean-old)
- [安卓版更新](data.md#update-android)
- [Mac 版更新](data.md#update-mac)
- [手动更新](data.md#update-manual)
- [隐私与网络](data.md#privacy-network)
- [错误日志](data.md#error-log)
- [改动和回收站](data.md#changes-bin)
- [使用空间](data.md#storage-usage)
- [性能记录](data.md#perf-log)
- [退出应用并停止后台服务](data.md#stop-server)

</details>
