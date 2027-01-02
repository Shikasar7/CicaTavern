<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.1.0 的代码生成（web/compat.js 的 @api 注释、独立悬浮页接口），不要手改：改应用代码再生成。 -->

# CicaTavern 对象

适用：CicaTavern 3.0.0 起（插件的 plugin、panel、settingsPage 要 3.0.0 起；卡用的 frameUi、assetUrl、assetIndex 2.9.1 起就有）。卡片界面、卡脚本和插件的框架里有一个全局的 `CicaTavern`，是 CicaTavern 自己的功能（酒馆助手的函数见 [tavern-helper.md](tavern-helper.md)）。在 SillyTavern 里没有它：写成 `window.CicaTavern?.sheet?.()` 这样，两边都能用。

要知道这个应用有没有某个接口，用 `CicaTavern.has?.('scriptWindow.open')`（4.0.0 起；更旧的应用得到 `undefined`，当没有）。卡、插件、悬浮页和服务器沙盒里都有它和 `CicaTavern.apiVersion`，各说各处有的接口。弃用的接口会在「做什么」里标明从哪版起、改用什么，并至少再留一个小版本。

「谁能用」：卡 = 卡自己的框架（卡片界面、卡脚本）；插件 = 插件的框架；别处调用会失败。「要声明的能力」：插件没声明就被拦下（卡不用声明）。「从哪版起」：比它旧的应用里没有这个接口，插件用到了就写 `requires.app`。「要玩家刚点过」：只在玩家刚在这个框架里点过之后有效。

悬浮页另有自己的接口，下面的只有一部分，见[独立悬浮页接口](#overlay)。

在编辑器里写代码时，用 [cicatavern.d.ts](cicatavern.d.ts) 可以有补全和提示，每个参数和返回值的字段也写在里面；用法见[教程](../tutorial/05-插件.md#types)。

## 普通框架接口

<a id="top"></a>
### CicaTavern（顶层）

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `help` | `CicaTavern.help() → Promise<{ app, version, apiVersion, apis, abilities, docs }>` | 都可以 |  | 3.2.0 |  | 不会失败；旧版应用没有这个函数，写成 CicaTavern.help?.() | 这个应用给框架里的代码的说明：apis 是这一页列的每个接口（名字、写法、谁能用、从哪版起、要的能力……），abilities 是能力表（代号、说法、要不要问玩家、从哪版起……），docs 是创作者工具包的地址（github、mirror 国内镜像）。给编程助手查用 |
| `has` | `CicaTavern.has(name) → boolean` | 都可以 |  | 4.0.0 |  | 不会失败；没有这个接口、名字写错都是 false | 这个应用在这里有没有某个接口：name 写这一页的名字，不带 CicaTavern.，如 'scriptWindow.open'。只看有没有，不看插件声明没声明要的能力。旧版应用没有这个函数，写成 CicaTavern.has?.('…')，得到 undefined 就当没有 |
| `apiVersion` | `CicaTavern.apiVersion → number` | 都可以 |  | 4.0.0 |  |  | 接口的版本，整数，和应用版本分开：某一版应用加了接口或改了行为就加一。要知道有没有某个接口用 has；同一个接口多了选项或改了行为，才看这个数。旧版应用没有，是 undefined |
| `compat` | `CicaTavern.compat → { app, target, functions }` | 都可以 |  | 1.9.3 |  |  | 这是哪个应用；target 写明只兼容酒馆助手 4.x 的一部分；functions 是这里有的酒馆助手函数名 |
| `openSlab` | `CicaTavern.openSlab() → Promise<boolean>` | 都可以 | `game` | 2.8.0 | 要 | 没打开（没点过、没开游戏规则、在战斗里）返回 false | 打开当前这张卡的随身册（养成）；只在玩家刚在这个框架里点过之后有效，返回打开了没有。插件 4.0.0 起能用 |
| `spar` | `CicaTavern.spar(name, { practice?, tier? }) → Promise<{ ok, error? }>` | 都可以 | `game` | 2.9.1 | 试招要 | 不抛错：失败返回 { ok: false, error } | 和当前这张卡的敌人图鉴里叫 name 的那个切磋；practice 为 true 是试招（不记结果，要先在框架里点一下）；tier 是 'normal'、'elite'（默认）或 'boss'；不会抛错。插件 4.0.0 起能用；不是试招的会发出一轮，插件还要声明 `send`，没点过就按「自己发送」问玩家 |
| `assetUrl` | `CicaTavern.assetUrl(ask) → string` | 卡 |  | 2.9.1 |  | 没有这张图返回空字符串 | 卡自己的一张图或一个附带文件的地址，没有就是空字符串。ask 是 { sprite, expression?, outfit? }、{ scene }、{ cg, index? }、{ image }、{ file }、{ avatar: true } 之一；只给一个字符串时先找人物的立绘、再找场景。expression 也可以是自己加的表情或动作的名字；和 outfit 一起写时，那套衣服有这个表情的图就给那张（4.0.0 起）。卡有几种画风时，立绘和 CG 按这一条消息上的画风给（这种画风没有的退回默认那张）。要当 WebGL 贴图，或者要在画布上读像素：先写 image.crossOrigin = 'anonymous'，再设 src（4.1.0 起，更早的版本只能显示）。{ file: '名字' } 是文件包里的附带文件（4.1.0 起，模型、动作、声音、字体、表格都行），用 fetch 读，声音和视频也能直接放进 audio、video；地址只在这一次打开里有效，不要存起来 |
| `assetIndex` | `CicaTavern.assetIndex() → { avatar, characters, scenes, cgs, images, style, styles }` | 卡 |  | 2.9.1 |  |  | 卡的全部图，按人物、场景、CG、界面图列出地址，给人物志、地图、CG 画廊用；有自己加的表情和动作的人物多一项 moods（id、name、kind、url），画过表情的衣服多 expressions 和 moods（4.0.0 起）；卡有几种画风时 style 是这一条消息上整体用的画风 id，styles 是卡的画风（id、name、note、samples 例图地址），立绘和 CG 都按这条消息上的画风给。卡有附带文件时多一项 files（name、type、size、url，4.1.0 起） |
| `frameUi` | `CicaTavern.frameUi → boolean` | 卡 |  | 2.9.1 |  |  | 应用有没有把卡片界面代码（标题为 @frame-ui 的世界书条目）放进这个框架；为 true 时卡自己不用再读那个条目 |
| `sheet` | `CicaTavern.sheet() → object 或 null` | 都可以 |  | 2.9.1 |  | 没开游戏规则是 null | 玩家的角色表（等级、属性、技能、装备、队伍、钱），和游戏菜单里看到的一样，每次给一份拷贝；卡没开游戏规则时是 null。只读：要改就改卡的变量 |
| `onSheet` | `CicaTavern.onSheet(fn) → stop()` | 都可以 |  | 2.9.1 |  |  | 角色表每次变了就调用 fn；返回的函数用来停止 |
| `sim` | `CicaTavern.sim() → object 或 null` | 都可以 |  | 3.2.0 |  | 没开模拟经营是 null | 2D 模拟经营盘面的当前视图（天数、节气天气、资金、口碑、预计营收、房间槽位、库房、搭档好感与精力、店里每个伙计的星级等级本事、岗位和是不是跟着出门、手里的招贤帖、等你拿主意的事件和它的选项、上一件事的结果、一局多少天、到了哪个结局、还欠多少债和每天的工钱、今天上门的客人、各方阵营对店里的态度），卡没开模拟经营时是 null。4.0.0 起还有：每个位置能做的货 `slots[].makes`（id）、要用的操作 `slots[].makeBy`，和这些货的名字、本钱、售价、天数 `catalog`。只读拷贝 |
| `simAct` | `CicaTavern.simAct(op) → Promise<boolean>` | 都可以 | `game` | 3.2.0 | 撤不回来的事：玩家刚点过，点一下做一件 | 做不了、没点过、玩家没允许都返回 false；卡的经营规则写了 plugins: false 时，插件调用返回 false | 在模拟经营盘面上做一件事，和玩家在盘面上点是一样的：排进这一轮，下一条消息一起结算，盘面上能看到、能撤。op 是 {op, …}，比如 {op:'assign', slotId, who} 派岗、{op:'plant', slotId, itemId} 培育、{op:'serve', who, itemId} 给来客上菜、{op:'choose', eventId, option} 拿主意。做不了（钱不够、没有这个人）返回 false。表白（{op:'confess', eventId}，能选谁看 sim().hearts）、招人、买帖子、请走、派活、救人、接着开店、打烊（{op:'open_day'}，会发出这一轮）撤不回来：4.0.0 起玩家在你的界面里亲手点一下能做一件，没点就调返回 false（3.2 一律返回 false）。插件 4.0.0 起能用，盘面上会写明是哪个插件排的；插件排的出行（trek）、哄路上遇见的留下（tame）、给贵客上菜（treat）、打探悬赏（probe），还有熟客会说出口味的卡里的陪来客说话（chat）和上菜（serve），也要玩家点；插件在每张卡上第一次做撤不回来的事时，应用会问玩家一句 |
| `onSim` | `CicaTavern.onSim(fn) → stop()` | 都可以 |  | 3.2.0 |  |  | 模拟经营盘面每次变了就调用 fn；返回的函数用来停止 |
| `switchHero` | `CicaTavern.switchHero(name) → Promise<boolean>` | 都可以 | `game` | 2.9.1 |  | 不是主角之一、没开游戏规则返回 false；卡的游戏规则写了 plugins: false 时，插件调用返回 false | 群像卡：从下一轮起扮演另一位主角，和游戏菜单里的「切换」一样；name 不是主角之一就不换。插件 4.0.0 起能用 |

<a id="ui"></a>
### CicaTavern.ui

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ui.theme` | `CicaTavern.ui.theme() → Promise<{ dark, lang, colors, fonts, radius }>` | 都可以 |  | 4.0.0 |  | 不会失败 | 应用现在的主题：深浅、语言、颜色、字体、圆角。CSS 里直接用同一份的 `--cica-*` 变量 |
| `ui.onThemeChange` | `CicaTavern.ui.onThemeChange(fn) → stop()` | 都可以 |  | 4.0.0 |  |  | 主题变了时调用 fn(theme)，值和 ui.theme() 的一样；`--cica-*` 变量自己会跟着变，不用管 |
| `ui.menu.add` | `CicaTavern.ui.menu.add({ id, label, where, hint?, role? }, onClick) → remove()` | 都可以 |  | 4.0.0 |  | 没写 id、label、onClick 或 where 写错：当场抛 Error；超过 8 项：不加，弹出提示 | 往应用的菜单里加一项，由应用画。where 是 'message'（每条消息的「⋯」；role 写 'user' 或 'assistant' 就只在那一方的消息上出现）或 'chat'（输入框旁的插件按钮，视觉小说里在「游戏」菜单）。点了调用 onClick：'message' 的带 { messageId, nodeId, role, text }，text 是玩家在那条消息里选中的字，没选是空字符串；'chat' 的带 {}。同一个 id 再加就换掉旧的；返回的函数用来去掉。label 最多 24 字，hint（下面一行小字）60 字，每处最多 8 项 |
| `ui.message.set` | `CicaTavern.ui.message.set(messageId, { badge?, tone?, note?, buttons? } 或 null) → Promise<boolean>` | 都可以 |  | 4.0.0 |  | 没有这一楼返回 false；挂了超过 200 条消息：Promise 以 Error 拒绝 | 在一条消息下面挂一行，由应用画：badge 是短标签（24 字），tone 是标签的颜色 'info'、'good' 或 'warn'，note 是说明（300 字，超过两行先折起来），buttons 是最多 3 个 { label, onClick }，点了调用 onClick({ messageId, nodeId })。再调用就整行换掉，写 null 去掉。messageId 是楼层，-1 是最新一楼。只画在那一个版本的回复上，左右翻过去就不显示。不存盘：框架没了就没了，换对话、重新载入后自己再挂 |
| `ui.input.get` | `CicaTavern.ui.input.get() → string` | 都可以 |  | 4.0.0 |  |  | 输入框里现在的字 |
| `ui.input.set` | `CicaTavern.ui.input.set(text, { at }?) → Promise<string>` | 都可以 | `messages` 或 `send` | 4.0.0 |  | 没声明能力：Promise 以 Error 拒绝 | 写进输入框，不发送。at 是 'replace'（默认，整个换掉）、'end'（接在后面）或 'cursor'（插在光标处，换掉选中的字）；返回写完后输入框里的全文 |
| `ui.dialog` | `CicaTavern.ui.dialog({ title, text, buttons?, input? }) → Promise<{ button, text? } 或 { closed: true }>` | 都可以 |  | 4.0.0 |  | title 和 text 都没写、排队超过 5 个：Promise 以 Error 拒绝 | 弹一个应用样式的对话框，标明是谁弹的。text 是纯文本（2000 字），buttons 是最多 3 个名字或 { label, danger? }，第一个最显眼，不写就只有「知道了」；input 写 { value?, placeholder?, long? } 会多一个输入框（long 是多行）。返回点了第几个（从 0 数）和填的字；玩家关掉返回 { closed: true }。不限时间；一次一个，后面的排队，最多排 5 个 |
| `ui.toast` | `CicaTavern.ui.toast(text)` | 都可以 |  | 4.0.0 |  |  | 弹一行提示，几秒后自己消失 |
| `ui.scrollTo` | `CicaTavern.ui.scrollTo(messageId) → Promise<boolean>` | 都可以 |  | 4.0.0 |  | 没有这一楼、开着视觉小说返回 false | 把对话滚到这一楼并闪一下；-1 是最新一楼 |
| `ui.open` | `CicaTavern.ui.open(name) → Promise<true>` | 插件 | `appUi` | 4.0.0 | 玩家刚点过这个插件 | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、UNKNOWN_SCREEN、NO_CHAT（memory 要先开着对话） | 打开应用的一个窗口：settings、presets、worldbooks、gallery、memory、plugins |

<a id="commands"></a>
### CicaTavern.commands

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `commands.register` | `CicaTavern.commands.register({ name, help?, aliases?, args?, run }) → Promise<remove()>` | 都可以 |  | 4.0.0 |  | 看 error.code：taken（和自带命令重名，或别人先登记了）、invalid（没写 name 或 run；名字里有空格或 \|，或以 / # : 开头）。run 抛错：那一串命令停下，把你的错误告诉玩家 | 登记一个斜杠命令：玩家在输入框里打「/名字」就能用（打 / 会列出来，写明是谁的），triggerSlash 和快捷回复也能调，能用 `\|` 和自带命令接起来。run({ args, text, chatId, by }) 里 args 是写成 key=值 的参数，text 是其余的字（写成闭包的是闭包里的原文，用 triggerSlash(text) 执行），by 是 'player'（玩家打的，算刚点过你）或 'script'；返回的文字交给下一个命令，可以返回 Promise，不限时。args 写 [{ name, about }]，只用来提示用法，不写 name 的那条说明其余的字。命令按登记它的那一方的权限执行。框架没了命令就没了，回复里的卡面每次出现都登记一次就行 |
| `commands.list` | `CicaTavern.commands.list() → Promise<[{ name, aliases, help, from, builtIn }]>` | 都可以 |  | 4.0.0 |  | 不会失败 | 现在能用的斜杠命令：登记的（from 是谁的）和应用自带、能直接打的（builtIn 为 true） |

<a id="sendPipeline"></a>
### CicaTavern.sendPipeline

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `sendPipeline.register` | `CicaTavern.sendPipeline.register({ id, priority?, timeoutMs?, historyLimit?, prepare }) → () => void` | 插件 | `prepare` | 4.1.0 |  | 参数不合法抛错；玩家拒绝、失败或超时跳过，不改输入 | 玩家普通发送时，扩展改字之后，按 priority 由小到大依次调用 prepare({ chatId, turnId, input, messages, signal, reportProgress })。historyLimit 默认 12，0–50 条；reportProgress(current, total) 只显示数字。返回 { context: 临时参考文字 } 或 null，可异步。建议在插件常驻脚本登记；只支持无持久会话的 API 正文模型。调用模型还要声明 model 并把 signal 传给 generate。返回注销函数 |

<a id="model"></a>
### CicaTavern.model

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `model.quota` | `CicaTavern.model.quota() → Promise<ModelQuota>` | 都可以 | `model` | 4.1.0 |  | undeclared、not-allowed、unavailable | 只查本页自己的本地额度，不询问授权，不调用模型，不是供应商余额。limit 为每 windowMs 毫秒最多几次，remaining 为剩余次数，concurrency 为并发上限，inFlight 已发出，queued 在等待。resetInMs 是最早一笔额度释放还需的毫秒（无记录为 0），nextInMs 是当前有空位还需的毫秒（并发满或等候前序核对时可能为 null、可用为 0，不预留）。queueSupported 为 true 才可传 queue:true。后台任务没有此方法 |
| `model.budget` | `CicaTavern.model.budget({ model?, maxTokens? }) → Promise<{ model, maxTokens, upstreamMaxTokens: null }>` | 都可以 | `model` | 4.1.0 |  | no-model（未就绪）、invalid（参数不合法）、undeclared、unavailable、no-chat | 只估算本次请求在酒馆内的输出上限，不发模型请求。与 generate 使用同样的选择和上限；上游真实上限未知。普通框架、独立悬浮页和原生扩展可用 |
| `model.list` | `CicaTavern.model.list() → Promise<[{ id, label, ready }]>` | 都可以 | `model` | 4.0.0 |  | 看 error.code：undeclared、unavailable、no-chat | 能用哪几个模型：id 是 'chat'（这段对话的模型）、'helper'（玩家选的辅助模型）、'own'（玩家给这个插件单独选的，只有插件有）；label 是模型的名字，ready 为 false 就是没选或用不了。看不到供应商、地址和密钥 |
| `model.pick` | `CicaTavern.model.pick() → Promise<{ label } 或 null>` | 插件 | `model` | 4.0.0 | 玩家刚点过这个插件 | 看 error.code：need-gesture（没有刚点过）、undeclared、unavailable | 请玩家给这个插件单独选一个模型（应用弹出选择框），以后用 model: 'own' 调它；不选是 null。玩家也能在插件的「权限」里改 |
| `model.generate` | `CicaTavern.model.generate({ prompt, system?, context?, model?, maxTokens?, onText?, id?, signal?, queue? }) → Promise<{ text, model, cut, usage }>` | 都可以 | `model` | 4.0.0 |  | 看 error.code：no-model（选的那个没有，不会改用别的）、not-allowed（玩家没允许）、busy、too-many、stopped、invalid、chat-changed、model-changed（排队期间更换模型）、failed | 调一次模型，内容不进对话。普通框架从 4.1.0 起可传 AbortSignal 取消，也可传 queue:true 按调用方先到先等空位（悬浮页和后台任务不支持排队）。默认不排队。等待不扣次数，失败不重试。准备阶段要传当轮 signal，等待也算超时。context 是 'chat'（默认，带角色卡、世界书和剧情）或 'none'（只发 system 和 prompt）；model 是 model.list 里的 id，默认 'chat'；maxTokens 不写是 32000（玩家在供应商里填的「最大输出 token」更大就按玩家的，更小也按玩家的），最多 65536。思考也算在里面。4.0.x 默认 8192，最多 32768。onText(目前为止的全文) 边写边调用。cut 为 true 是写到上限被截断；usage 是 { input, output }。回复正在写时也能调。每个插件（或卡）同时 2 次、每分钟 10 次，各算各的 |
| `model.stop` | `CicaTavern.model.stop(id?) → Promise<number>` | 都可以 | `model` | 4.0.0 |  | 没有在写的返回 0 | 停下自己的 model.generate 调用（包括排队的），写 id 只停那一个；返回停了几个 |

<a id="chat"></a>
### CicaTavern.chat

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `chat.info` | `CicaTavern.chat.info() → Promise<{ id, title, cardId, card, user, messages, turns, preset, style, model }>` | 都可以 | `system` | 4.0.0 |  | 看 error.code：no-chat、undeclared、unavailable | 这段对话是什么：标题、卡名、玩家名、楼层数、轮数、预设名、模型名；style 是正在用的文风 { name, text } |
| `chat.messages` | `CicaTavern.chat.messages({ from?, limit? }?) → Promise<{ total, from, next, messages }>` | 都可以 | `history` | 4.0.0 |  | 看 error.code：invalid、no-chat、undeclared、unavailable | 读当前分支的整段对话，一次最多 100 楼（合计约 30 万字）；from 是从第几楼读起，负数从末尾数；next 是下一页的 from，读完是 null。每楼 { messageId, nodeId, role, text, hidden, version, versions }。玩家那一楼做过检定时多一项 check { roll, stat, modifier, total, dc, tier }（4.1.0 起），是已经存下的结果，拿来重放骰子，不要再掷 |
| `chat.injections` | `CicaTavern.chat.injections() → Promise<{ waiting, sent }>` | 都可以 | `inject` | 4.1.0 |  | 看 error.code：no-chat、undeclared、unavailable | 自己用 injectPrompts 放进这段对话的提示词，只有编号，没有内容。waiting 是玩家接着最新一楼说话时会带上的：[{ id, once, withMessage }]。sent 是当前分支上随玩家的消息发出去过的：[{ nodeId, id }]，从早到晚，nodeId 是玩家那一楼；只有放的时候写了 withMessage: true 的才记。换分支、删消息、编辑重发以后重新读一次，就知道玩家在这条线上做过什么 |
| `chat.addVersion` | `CicaTavern.chat.addVersion(text, { nodeId }?) → Promise<{ nodeId, versions }>` | 都可以 | `messages` | 4.0.0 |  | 看 error.code：changed（最新的回复换了）、busy（正在生成）、no-reply、folded、archived、subscription（这条回复不支持加版本，改用 setChatMessages）、invalid | 给最新的回复加一个版本并翻到它：变量和游戏照原来那版，原来那版还在，玩家左右翻就能换回。写 nodeId（开始时最新回复的）就只在它还是最新一楼、还显示着时才加。4.0.1 起，最新一楼只有思考、没有正文时，放进去的就是这一轮的正文，变量和游戏按它算 |
| `chat.showVersion` | `CicaTavern.chat.showVersion(nodeId) → Promise<{ nodeId }>` | 都可以 | `messages` | 4.0.0 |  | 同 chat.addVersion | 最新的回复翻到它的另一个版本，nodeId 是那一版的 |

<a id="memory"></a>
### CicaTavern.memory

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `memory.add` | `CicaTavern.memory.add({ kind, title, text, keys? }) → Promise<条目>` | 插件 | `memoryWrite` | 4.0.0 |  | 看 error.code：off（长期记忆没开）、full（满了）、protected（玩家删过同名的）、busy、folded、invalid | 往记忆簿加一条，kind 是 'person'、'event'、'thing' 或 'promise'；标题最多 40 字，正文最多 600 字。玩家在记忆簿里能看到、能撤销 |
| `memory.update` | `CicaTavern.memory.update(id, { kind?, title?, text?, keys? }) → Promise<条目>` | 插件 | `memoryWrite` | 4.0.0 |  | 同 memory.add，另有 protected（玩家的）、not-found | 改一条记忆，没写的照旧。玩家改过、固定或限定知情的不能动 |
| `memory.remove` | `CicaTavern.memory.remove(id) → Promise<null>` | 插件 | `memoryWrite` | 4.0.0 |  | 同 memory.update | 去掉一条记忆，规则同 memory.update |
| `memory.list` | `CicaTavern.memory.list({ kind?, since? }?) → Promise<条目[]>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 当前分支在用的记忆簿条目 { id, kind, title, keys, text, from, to, pinned, story? }，旧版或未标注时可无 story；可选标注含 when（时间）、people（涉及人物数组）、knownBy（知情人数组，空数组表示待核实）、basis（fact/rumor/guess）、state（open/done/cancelled/past）、muted（仅留档）。读取包含受限条目，勿当作角色已知。from、to 是整数轮次；kind 只要一类（person、event、thing、promise），since 只要到这一轮还有效的；玩家关着长期记忆时是空数组 |
| `memory.lineage` | `CicaTavern.memory.lineage() → Promise<{native,path,floors,first,api,grant,nativeTurns,receipt,memoryModelLabel,memoryModelRef,memoryOptionsV1}>` | 插件 | `system` | 3.2.2 |  | 同 context.usage | native 为内置长期记忆开关；api 表示使用 API 对话模型；grant 为本机对本插件改写请求的授权（allow、deny 或尚未选择的 null）。path 是本分支可见完整问答对的指纹；floors 是对应楼层号对；first 是可取正文的首个序号（1 起）。nativeTurns 为每对对应的内置剧情轮次。memoryOptionsV1 为 true 才支持本次整理单独指定输出上限和思考。memoryModelLabel 为记忆簿所选整理模型的显示名，memoryModelRef 为对应的不透明标记，不可用时为空。receipt 只反馈本插件在当前已完成末轮给模型的请求：{status:included/none/timeout/failed,count:条数,n:问答序号} 或 null。旧版无此方法，请先检查。 |
| `memory.turns` | `CicaTavern.memory.turns({from,to,anchor}) → Promise<数组>` | 插件 | `system` 和 `messages` | 3.2.2 |  | 无权限、范围不符、对话切换或指纹变化时拒绝 | 仅页面：取最近消息范围内的问答正文 [{n,user,assistant}]，从 first 起，含首尾最多十对，anchor 必须是 path[to-1]。请在整理完成后再次核对指纹。 |
| `memory.recalled` | `CicaTavern.memory.recalled() → Promise<string[]>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 最近一轮「想起」的记忆条目的标题；关闭长期记忆时是空数组 |
| `memory.onChange` | `CicaTavern.memory.onChange(fn) → stop()` | 插件 | `system` | 3.2.0 |  | 不会失败；没声明 system 时收不到 | 记忆簿有变化时调用 fn（同上，kind 是 memory 或 reload）：压缩顺带写了记忆、边玩边整理、玩家改了记忆簿。要内容调 memory.list()；不补发。仅页面的可选标志 CicaTavern.memory.notifiesSwitch === true 表示开关变化也会通知，无需轮询；旧版可无此标志 |

<a id="changes"></a>
### CicaTavern.changes

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `changes.list` | `CicaTavern.changes.list() → Promise<[{ id, at, undone, items: [{ kind, id, name, op }] }]>` | 都可以 |  | 4.0.0 |  | 看 error.code：failed | 自己对预设、人设、角色卡和世界书做过的改动，新的在前，留 30 天。「自己」是这个插件、这张卡或这个预设的脚本，看不到别人的。kind 是 preset、persona、card、book、style 或 picks（默认选用的），op 是 edit、create 或 delete。消息、变量和记忆簿的改动不在里面 |
| `changes.undo` | `CicaTavern.changes.undo(id, { conflicts }?) → Promise<{ changeId, left: [{ kind, id, name, part, why }] }>` | 都可以 |  | 4.0.0 |  | 看 error.code：changed（玩家后来改过同一处）、gone（记录过期、已经撤销过，或者那样东西整个删掉了）、not-found（不是自己的改动）、busy（正在生成，或文件被占用）、invalid | 撤销自己的一次改动，删除的也会还原。玩家后来改过别处的留着；改了同一处时默认什么都不动，报 changed，写 conflicts: 'mine' 就留玩家的、撤掉其余的，留下的在 left 里。撤销本身也是一次改动，用返回的 changeId 能再撤回来。不用玩家点过，也不问 |

<a id="presets"></a>
### CicaTavern.presets

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `presets.list` | `CicaTavern.presets.list() → Promise<[{ id, name, builtin, inUse }]>` | 都可以 | `presets` | 4.0.0 |  | 看 error.code：undeclared、not-allowed、unavailable | 玩家的全部预设，和应用自带的两个。builtin 是自带的和它们的快照：能用、能删快照，内容改不了；inUse 是这段对话在用的那个 |
| `presets.get` | `CicaTavern.presets.get(id) → Promise<{ id, name, settings, prompts, prompts_unused, extensions }>` | 都可以 | `presets` | 4.0.0 |  | 看 error.code：not-found、undeclared、not-allowed、unavailable | 一个预设的全部内容，写法和酒馆助手的 getPreset 一样；自带的两个也能读，规则在条目里，拿去新建就是一份能改的 |
| `presets.create` | `CicaTavern.presets.create(name, preset?) → Promise<{ id, name, changeId }>` | 都可以 | `presets` | 4.0.0 |  | 看 error.code：taken（重名）、invalid、undeclared、not-allowed、unavailable | 新建一个预设，不会自动换上。preset 是 presets.get 给的那种内容，正则和脚本放在 extensions 里；不写就是只有角色卡、世界书、聊天记录这些位置的空预设 |
| `presets.update` | `CicaTavern.presets.update(id, preset) → Promise<{ id, name, changeId }>` | 都可以 | `presets` | 4.0.0 |  | 看 error.code：not-found、builtin（应用自带的）、invalid、busy（这段对话在用它，又正在生成）、undeclared、not-allowed、unavailable | 改一个预设，只写要改的部分：settings、prompts、prompts_unused、extensions。写了 prompts 时，没列进去的条目留着、照原来的开关 |
| `presets.rename` | `CicaTavern.presets.rename(id, name) → Promise<{ id, name, changeId }>` | 都可以 | `presets` | 4.0.0 |  | 看 error.code：taken、not-found、builtin、invalid、undeclared、not-allowed、unavailable | 改名，用它的对话照旧用它 |
| `presets.remove` | `CicaTavern.presets.remove(id) → Promise<{ id, changeId }>` | 都可以 | `presets` | 4.0.0 |  | 看 error.code：not-found、builtin、busy、undeclared、not-allowed、unavailable | 删掉一个预设，进回收站，玩家 30 天内能还原 |
| `presets.use` | `CicaTavern.presets.use(id) → Promise<{ id, changeId }>` | 都可以 | `presets` | 4.0.0 |  | 看 error.code：no-chat、not-found、busy、undeclared、not-allowed、unavailable | 这段对话换用一个预设，别的对话不变；自带的写 'basic'（基础预设）或 'vn'（视觉小说预设）。下一轮会重写一次缓存。换预设不算改动，changeId 是 null，要换回去再调一次 |

<a id="personas"></a>
### CicaTavern.personas

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `personas.list` | `CicaTavern.personas.list() → Promise<[{ id, name, title, isDefault, current }]>` | 都可以 | `personas` | 4.0.0 |  | 看 error.code：undeclared、not-allowed、unavailable | 玩家的全部人设（设置里的「你的角色」）；current 是这段对话在用的 |
| `personas.get` | `CicaTavern.personas.get(id) → Promise<{ id, name, title, description, isDefault, current, cardIds }>` | 都可以 | `personas` | 4.0.0 |  | 看 error.code：not-found、undeclared、not-allowed、unavailable | 一个人设的内容；cardIds 是指定用它的卡 |
| `personas.create` | `CicaTavern.personas.create({ name, title?, description? }) → Promise<{ id, name, changeId }>` | 都可以 | `personas` | 4.0.0 |  | 看 error.code：invalid（没写名字）、undeclared、not-allowed、unavailable | 新建一个人设，可以和别的重名。title 是只给玩家看的备注，不发给模型 |
| `personas.update` | `CicaTavern.personas.update(id, { name?, title?, description? }) → Promise<{ id, name, changeId }>` | 都可以 | `personas` | 4.0.0 |  | 看 error.code：not-found、invalid、busy（这段对话在用它，又正在生成）、undeclared、not-allowed、unavailable | 改一个人设，没写的照旧。这段对话在用它的话马上跟着变，下一轮会重写一次缓存 |
| `personas.remove` | `CicaTavern.personas.remove(id) → Promise<{ id, changeId }>` | 都可以 | `personas` | 4.0.0 |  | 看 error.code：last（只剩这一个）、not-found、busy、undeclared、not-allowed、unavailable | 删掉一个人设，进回收站。删的是默认的，下一个就成了默认的 |
| `personas.use` | `CicaTavern.personas.use(id) → Promise<{ id, changeId }>` | 都可以 | `personas` | 4.0.0 |  | 看 error.code：no-chat、not-found、busy、undeclared、not-allowed、unavailable | 这段对话换用一个人设，玩家的名字跟着换，写过的内容不变。不算改动，changeId 是 null |
| `personas.setDefault` | `CicaTavern.personas.setDefault(id) → Promise<{ id, changeId }>` | 都可以 | `personas` | 4.0.0 |  | 看 error.code：not-found、undeclared、not-allowed、unavailable | 卡没指定时，新对话用哪个人设；开始了的对话不变 |

<a id="characters"></a>
### CicaTavern.characters

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `characters.list` | `CicaTavern.characters.list() → Promise<[{ id, name, current }]>` | 都可以 | `characters` | 4.0.0 |  | 看 error.code：undeclared、not-allowed、unavailable | 玩家的全部角色卡，归档的也在；current 是这段对话的卡。id 和 navigation.cards 里的是同一个 |
| `characters.get` | `CicaTavern.characters.get(id) → Promise<Character>` | 都可以 | `characters` | 4.0.0 |  | 看 error.code：not-found、undeclared、not-allowed、unavailable | 一张卡的内容，写法和酒馆助手的 getCharacter 一样（description、first_messages、creator_notes、version、worldbook、extensions…），另有 id、name、personality、scenario、mes_example、system_prompt、post_history_instructions、tags 和 worldbook_ids。avatar 是卡的 id，头像用 navigation.avatar 读 |
| `characters.create` | `CicaTavern.characters.create({ name, avatar?, worldbook?, … }) → Promise<{ id, name, changeId }>` | 都可以 | `characters` | 4.0.0 |  | 看 error.code：invalid（没写名字，图片读不了或超过 15 MB）、not-found（没有这本世界书，卡也没有建）、undeclared、not-allowed、unavailable | 新建一张卡，字段同 characters.get，只有 name 必须写，可以重名。avatar 写图片的 Blob；worldbook 写一本世界书的名字，会挂到卡上 |
| `characters.update` | `CicaTavern.characters.update(id, patch) → Promise<{ id, name, changeId }>` | 都可以 | `characters` | 4.0.0 |  | 看 error.code：not-found、invalid、busy（是这段对话的卡，又正在生成）、undeclared、not-allowed、unavailable | 改一张卡，没写的照旧；写 name 就是改名。worldbook 写 null 会摘下挂着的那本，卡里自带的世界书不受影响，用 books.replace('card-' + id, …) 改 |
| `characters.remove` | `CicaTavern.characters.remove(id) → Promise<{ id, changeId }>` | 都可以 | `characters` | 4.0.0 |  | 看 error.code：not-found、busy、undeclared、not-allowed、unavailable | 删掉一张卡，进回收站，立绘、配乐都能一起还原。它的对话都留着 |

<a id="books"></a>
### CicaTavern.books

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `books.list` | `CicaTavern.books.list() → Promise<[{ id, name, description, scanDepth, entries, enabled, constant, global }]>` | 都可以 | `books` | 4.0.0 |  | 看 error.code：undeclared、not-allowed、unavailable | 玩家的全部独立世界书。entries、enabled、constant 是条数；卡里自带的不在里面，用 'card-' + 卡的 id 读 |
| `books.get` | `CicaTavern.books.get(id) → Promise<{ id, name, description, scanDepth, entries }>` | 都可以 | `books` | 4.0.0 |  | 看 error.code：not-found（卡没有自带世界书也是它）、undeclared、not-allowed、unavailable | 一本世界书，条目写法和酒馆助手的 getWorldbook 一样。id 写 'card-' + 卡的 id 就是那张卡自带的 |
| `books.create` | `CicaTavern.books.create(name, entries?) → Promise<{ id, name, changeId }>` | 都可以 | `books` | 4.0.0 |  | 看 error.code：taken（重名）、invalid、undeclared、not-allowed、unavailable | 新建一本独立世界书。建好还没有对话读它，要挂到卡上（setCard）或设成全局（setGlobal）。只对这段对话有效的书用 createWorldbook |
| `books.replace` | `CicaTavern.books.replace(id, entries) → Promise<{ id, name, changeId }>` | 都可以 | `books` | 4.0.0 |  | 看 error.code：not-found、invalid、busy（这段对话在用它，又正在生成）、undeclared、not-allowed、unavailable | 换掉一本书的全部条目：没列进去的就删了，uid 对得上的只改写了的部分。'card-' + 卡的 id 也能写，卡没有自带的就新建 |
| `books.remove` | `CicaTavern.books.remove(id) → Promise<{ id, changeId }>` | 都可以 | `books` | 4.0.0 |  | 看 error.code：not-found、invalid（卡里自带的不能单独删）、busy、undeclared、not-allowed、unavailable | 删掉一本独立世界书，进回收站；用到它的卡一起摘下，还原时再挂回去 |
| `books.setGlobal` | `CicaTavern.books.setGlobal(ids) → Promise<{ ids, changeId }>` | 都可以 | `books` | 4.0.0 |  | 看 error.code：not-found（一本都不会改）、busy、undeclared、not-allowed、unavailable | 哪几本是全局的（每段对话都用）。整个换掉：要加一本，先用 books.list 看现在有哪些 |
| `books.setCard` | `CicaTavern.books.setCard(cardId, ids) → Promise<{ cardId, ids, changeId }>` | 都可以 | `books` | 4.0.0 |  | 看 error.code：not-found、busy、undeclared、not-allowed、unavailable | 一张卡挂哪几本，整个换掉，现在挂着的在 characters.get 的 worldbook_ids 里。卡里自带的一直在，不用写 |

<a id="events"></a>
### CicaTavern.events

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `events.on` | `CicaTavern.events.on(kind, fn) → stop()` | 都可以 |  | 4.0.0 |  | 不会失败；不认识的 kind 收不到东西，先看 events.kinds | 应用里发生了什么，发生时调用 fn({ kind, seq, missed, chatId, … })：生成开始和结束、换对话、楼层增删改、面板开合、应用切到后台等，每种带什么见下面的「事件」表。kind 是一种的名字、几种的数组，或 '*'（除了 generation.stream 的全部）。只给编号和楼层，内容用已有的函数去读。seq 在这个框架里从 1 起逐个加一；missed 是 true 说明上次收到以后漏过事件（框架还没载入完时发的也算），该把要用的重读一遍。返回取消函数 |
| `events.kinds` | `CicaTavern.events.kinds → string[]` | 都可以 |  | 4.0.0 |  |  | 这个应用会发的事件的名字，用来看某一种有没有 |

<a id="plugin"></a>
### CicaTavern.plugin

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `plugin.storage.usage` | `CicaTavern.plugin.storage.usage() → Promise` | 插件 |  | 3.2.0 |  | Promise 以 Error 拒绝，按 error.code 分支（见下） | 查询本插件所有对话合计用量、上限、只读状态和版本 |
| `plugin.storage.read` | `CicaTavern.plugin.storage.read({prefix, after, revision}?) → Promise` | 插件 |  | 3.2.0 |  | 同 usage | 当前对话的一批键值，返回 {entries, next, revision}；next 为空时读完 |
| `plugin.storage.write` | `CicaTavern.plugin.storage.write(entries, revision?) → Promise` | 插件 |  | 3.2.0 |  | 同 usage；整批没写进去 | 当前对话批量写入 [[键, 字符串值]]；整批成功才返回新用量 |
| `plugin.storage.remove` | `CicaTavern.plugin.storage.remove(keys, revision?) → Promise` | 插件 |  | 3.2.0 |  | 同 usage | 当前对话批量删除，返回新用量 |
| `plugin.post` | `CicaTavern.plugin.post(data) → Promise` | 插件 |  | 3.0.0 |  | 不在插件的框架里调用会失败 | 发给同一个插件的其他框架（脚本、面板、设置页），它们用 plugin.onMessage 收到 |
| `plugin.onMessage` | `CicaTavern.plugin.onMessage(fn) → stop()` | 插件 |  | 3.0.0 |  |  | 收同一个插件其他框架发来的消息；返回的函数用来停止 |

<a id="panel"></a>
### CicaTavern.panel

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `panel.open` | `CicaTavern.panel.open() → Promise` | 插件 | `panel` | 3.0.0 |  | 没声明 panel：Promise 以 Error 拒绝，错误日志记一条 | 展开插件在右栏的面板（要声明 panel）。手机和窄窗口里右栏是收着的抽屉：玩家刚点过这个插件时会把面板拉出来，不然只是展开，等玩家自己点开（4.0.0 起） |
| `panel.close` | `CicaTavern.panel.close() → Promise` | 插件 | `panel` | 3.0.0 |  | 同 panel.open | 关上插件的面板（要声明 panel） |
| `panel.setTitle` | `CicaTavern.panel.setTitle(text) → Promise` | 插件 | `panel` | 3.0.0 |  | 同 panel.open；超过 30 个字截掉 | 改面板的标题，最多 30 个字（要声明 panel） |

<a id="context"></a>
### CicaTavern.context

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `context.usage` | `CicaTavern.context.usage() → Promise<{ used, window, threshold, auto, source }>` | 插件 | `system` | 3.2.0 |  | 没声明 system、插件关着、对话切走了：Promise 以 Error 拒绝 | 这段对话上下文用了多少：和顶栏「8.6万/100万」同一个数（上一轮实际算的，不算思考；刚压缩完是 0），window 是模型上限，threshold 是到多少自动压缩，auto 是开没开自动压缩，source 是上限从哪来（set 玩家设的、learned、table、guess） |
| `context.archive` | `CicaTavern.context.archive() → Promise<{ summary, turns, at, model, kept, by } 或 null>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 当前分支上最新一份剧情存档：summary 正文，turns 压缩到第几轮，at 时间，model 写它的模型，kept 是不用模型、只留原文时留的轮数，by 是写它的插件的名字（4.0.1 起；应用写的是 null，插件写的 model 是 null）；没有存档是 null |
| `context.onCompaction` | `CicaTavern.context.onCompaction(fn) → stop()` | 插件 | `system` | 3.2.0 |  | 不会失败；没声明 system 时收不到 | 剧情存档有变化时调用 fn({ chatId, nodeId, revision, eventId, kind })：kind 是 compactionStarted（开始压缩）、compaction（压缩完、存好了）、compactionFailed、compactionEdited（玩家改了存档）、compactionDropped（撤销了存档）、reload（切了分支、回退或同步了，状态要重读）。只说变了，不带内容：要内容调 context.archive()。只发保存成功之后的，页面关着、切走时的不补发：回来时自己重读一遍 |

<a id="vn"></a>
### CicaTavern.vn

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `vn.state` | `CicaTavern.vn.state() → Promise<{ on, scene, sprites, line, lines }>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 视觉小说：on 是这段对话开没开视觉小说，scene 是当前地点 { place, drawn }，sprites 是台上的人 [{ name, expression }]，line 是正在读第几句（从 0 数），lines 是这一轮一共几句；没开时 scene、sprites 为空 |
| `vn.onChange` | `CicaTavern.vn.onChange(fn) → stop()` | 插件 | `system` | 3.2.0 |  | 不会失败；没声明 system 时收不到 | 视觉小说换了地点、人或读到下一句时调用 fn（kind 是 vn 或 reload）；要内容调 vn.state() |

<a id="compaction"></a>
### CicaTavern.compaction

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `compaction.provide` | `CicaTavern.compaction.provide(fn) → Promise<remove()>` | 插件 | `compact` | 4.0.1 |  | 看 error.code：undeclared、not-allowed（玩家关了这一项）、invalid（没传函数） | 登记：压缩时由你来写剧情存档，写不成由应用写。fn(task) 返回存档的文字（模型的原话就行，标签由应用去掉），或 { summary, memory }；返回 null 这次不接，由应用写；抛错时玩家看到原因，存档不动。自动压缩也先问你，最多等 180 秒，没写成就由应用写。task：by 是谁发起的（'player'、'plugin'，自动压缩是 'auto'），names，direct（true 是直连对话），opening 开场，turns 上次压缩以后的每一轮 [{ turn, user, reply }]（不含隐藏、删除的和思考），archive 之前的存档 { summary, turns } 或 null（新的要把它也写进去），instruction 应用自己会发给模型的完整说明，memory 声明了 memoryWrite、这次会写记忆时是 { entries }（交回的 memory 写 { entries: [{ kind, title, text, keys }], removed: ['标题'] }），signal 玩家停下时触发。剧情存档至少 200 字，最多 6 万字。登记随框架，每次加载登记一次；同一个插件再登记，用新的 |
| `compaction.run` | `CicaTavern.compaction.run() → Promise<{ turns, chars, by }>` | 插件 | `compact` | 4.0.1 |  | 看 error.code：busy、no-chat、too-few（没有够压缩的剧情）、undeclared、not-allowed、stopped（玩家停了）、changed（写的时候剧情变了）、chat-changed、too-short、too-long、failed | 现在就把打开的对话压缩一次：自己登记过 provide 就由自己写，没有就由应用写（花玩家的钱，还要声明 model，第一次用时问玩家）。turns 是压缩到第几轮，chars 是存档字数，by 是写它的插件的名字，应用写的是 null |

<a id="voice"></a>
### CicaTavern.voice

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `voice.speak` | `CicaTavern.voice.speak(text, { voice? }?) → Promise<boolean>` | 插件 | `audio` | 3.2.0 |  | 没声明 audio、超过 500 字、一分钟超过 10 次、玩家没允许云端朗读、这个人设成了不读：Promise 以 Error 拒绝 | 用玩家设好的朗读读一段话：voice 写卡的名册里一个人的名字就用他的音色，不写用对白音色。应用自己正在读时排在后面，不打断。读完是 true，被停下或没读成是 false。每个插件每分钟最多 10 次，一次最多 500 字；玩家的音色是云端服务时，第一次用会问玩家（按设备记），浏览器音色和本地语音桥接不问 |
| `voice.stop` | `CicaTavern.voice.stop() → Promise` | 插件 | `audio` | 3.2.0 |  | 没声明 audio：Promise 以 Error 拒绝 | 停下这个插件的朗读（还在排队的一起取消），应用自己的朗读不动 |
| `voice.onSpeak` | `CicaTavern.voice.onSpeak(fn) → stop()` | 插件 | `system` | 3.2.0 |  | 不会失败；没声明 system 时收不到 | 应用自己的朗读开始、结束时调用 fn({ kind })，kind 是 speakStart 或 speakEnd（插件自己的不算） |

<a id="settingsPage"></a>
### CicaTavern.settingsPage

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `settingsPage.setDirty` | `CicaTavern.settingsPage.setDirty(dirty) → Promise<boolean>` | 插件 | `settings` | 3.2.2 |  | 不是当前设置页返回 false | 只在自己的设置页里有效。编辑草稿时传 true，保存或放弃时传 false。用户点击关闭或按 Esc 时若有未保存内容会先询问。不会为插件保存草稿，也不拦退出应用。 |
| `settingsPage.open` | `CicaTavern.settingsPage.open() → Promise` | 插件 | `settings` | 3.0.0 |  | 没声明 settings：Promise 以 Error 拒绝 | 打开插件在 设置 → 更多 → 插件 里的设置页（要声明 settings） |

<a id="scriptWindow"></a>
### CicaTavern.scriptWindow

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `scriptWindow.open` | `CicaTavern.scriptWindow.open({ size }?) → Promise<{ ok, mode, reason? }>` | 都可以 |  | 4.0.0 | 玩家收起过才要 | 不抛错：玩家收起过又没点过 reason 是 'dismissed'；没有打开的对话 'no-chat'；没有在页面上跑的脚本，或者 4.0.x 上由卡、预设、全局脚本调用 'no-script' | 打开自己的脚本窗。size 是 'big'（默认）、'docked'（右下角小窗）、'split'（4.1.0 起，和正文并排：宽的在左边，窄的在上面，正文照样能读能打字；视觉小说里先用小窗，退出后回到并排）或 'full'（盖住整个应用，没画到的地方透明，只适合自己画满整个窗口的界面，比如游戏画面）。玩家收起过这个窗口时，要玩家刚点过（按脚本的按钮、点脚本画的东西、点这个插件的任一框架）才打开，并且从此不再算收起；没点过就不弹，只让屏幕边上的标签亮一下，返回 { ok: false, reason: 'dismissed' }，可以提示玩家「点一下打开」。没收起过的照开。脚本还什么都没画时，5 秒内画出来就按 size 打开（返回时 mode 还是 'away'），所以先画一句「正在加载」再调。插件的脚本、面板、设置页里都能调，插件有几段页面脚本时，面板和设置页打开的是第一段的窗口。卡、预设和全局脚本 4.1.0 起能用，要在脚本的窗口里调；消息里的界面没有自己的脚本窗，返回 'no-script'，要打开就发脚本的按钮事件：eventEmit(getButtonEvent('按钮名')) |
| `scriptWindow.close` | `CicaTavern.scriptWindow.close() → Promise<{ ok, mode }>` | 都可以 |  | 4.0.0 |  | 不会失败 | 自己收起脚本窗：不算玩家收起，输入框上方的按钮和 scriptWindow.open 照常能打开。收起后脚本的界面不变时窗口不会自己回来；清空再画才会。卡、预设和全局脚本 4.1.0 起能用 |
| `scriptWindow.mode` | `CicaTavern.scriptWindow.mode() → 'away'、'docked'、'big'、'split' 或 'full'` | 都可以 |  | 4.0.0 |  |  | 脚本窗现在怎么显示：away 收着，docked 右下角小窗，big 大窗口，split 和正文并排（4.1.0 起），full 盖住整个应用。插件的面板和设置页刚载入的一瞬间可能还是 'away'，以 onChange 为准。卡、预设和全局脚本 4.1.0 起在自己的脚本窗里有，消息里的界面一直是 'away' |
| `scriptWindow.onChange` | `CicaTavern.scriptWindow.onChange(fn) → stop()` | 都可以 |  | 4.0.0 |  |  | 脚本窗的显示变了就调用 fn({ mode, by })：by 是 'player'（玩家点收起、按 Esc、缩小、放大、点边上的标签、按输入框上方的按钮）、'plugin'（这个插件自己 open、close）、'script'（卡、预设、全局脚本自己 open、close，4.1.0 起）或 'app'（脚本画了或清空了界面、换了对话、别的窗口顶替了它或盖住了整个应用）。收到 away 时停掉动画和声音，再显示时接着画；只在显示方式变了时通知，大小变了听网页自己的 resize。返回的函数用来停止 |

<a id="page"></a>
### CicaTavern.page

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `page.open` | `CicaTavern.page.open() → Promise<{ ok, reason? }>` | 插件 | `page` | 4.0.0 | 玩家关掉过、或应用正开着别的对话框时才要 | 玩家关掉过又没点过这个插件：不抛错，reason 是 'dismissed'；正开着别的对话框 'busy'。没声明 page、文件里没有 pages.page：Promise 以 Error 拒绝 | 打开这个插件的整页（文件里的 pages.page，要声明 page），占满应用；已经开着就什么也不做。没有打开的对话也能用。关上后页面不销毁，再开还是原来的样子；换了对话、更新了插件才重新载入 |
| `page.close` | `CicaTavern.page.close() → Promise<{ ok }>` | 插件 | `page` | 4.0.0 |  | 同 page.open | 关上这个插件的整页，回到打开它之前的地方；不算玩家关的，page.open 照常能打开。打开脚本窗、面板时会自动关上，不用先调它 |
| `page.onChange` | `CicaTavern.page.onChange(fn) → stop()` | 插件 |  | 4.0.0 |  | 不会失败 | 整页打开或关上时调用 fn({ open, by })：by 是 'player'（玩家从菜单打开、点返回、按 Esc 或返回键）、'plugin'（插件自己 open、close）或 'app'（插件被关掉）。整页自己也收得到，关上时可以停掉动画和轮询 |

<a id="navigation"></a>
### CicaTavern.navigation

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `navigation.cards` | `CicaTavern.navigation.cards() → Promise<[{ id, name, group, favorite, pinned }]>` | 插件 | `navigationRead` | 4.0.0 |  | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项） | 角色卡列表，不含已归档的（正开着的除外）。悬浮页里 3.2.1 起就有，这里和下面几个是给脚本、面板、设置页、整页的，写法和结果相同。装上就能用，不弹窗；玩家可以在插件的「权限…」里单独关掉 |
| `navigation.chats` | `CicaTavern.navigation.chats({ cardId }?) → Promise<[{ id, cardId, title, updatedAt, turns }]>` | 插件 | `navigationRead` | 4.0.0 |  | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项） | 对话列表，只有标题和轮数，没有正文；可以只要一张卡的 |
| `navigation.recent` | `CicaTavern.navigation.recent({ limit }?) → Promise<[{ id, cardId, title, updatedAt, turns }]>` | 插件 | `navigationRead` | 4.0.0 |  | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项） | 最近打开过的在前，默认 64 条，最多 512 条 |
| `navigation.avatar` | `CicaTavern.navigation.avatar(cardId) → Promise<string 或 null>` | 插件 | `navigationRead` | 4.0.0 |  | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项） | 头像缩略图的 data: 地址，没有就是 null |
| `navigation.current` | `CicaTavern.navigation.current() → Promise<{ cardId, chatId }>` | 插件 | `navigationRead` | 4.0.0 |  | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项） | 现在开着哪张卡、哪段对话；没开对话时 chatId 是 null |
| `navigation.onChange` | `CicaTavern.navigation.onChange(fn) → stop()` | 插件 | `navigationRead` | 4.0.0 |  | 不会失败 | 玩家换了卡或对话时调用 fn({ cardId, chatId })。玩家关掉了读列表就收不到；换对话时会重新载入的框架（脚本、面板、整页）收不到，它们起来时自己读一次 navigation.current() |
| `navigation.openChat` | `CicaTavern.navigation.openChat(chatId) → Promise<true>` | 插件 | `navigationSwitch` | 4.0.0 | 玩家刚点过这个插件 | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、BUSY（正在切换别的）、STALE | 打开一段对话。先回答再切换，切换后这个框架可能就没了 |
| `navigation.openCard` | `CicaTavern.navigation.openCard(cardId) → Promise<true>` | 插件 | `navigationSwitch` | 4.0.0 | 玩家刚点过这个插件 | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、BUSY、STALE | 打开一张角色卡 |

<a id="library"></a>
### CicaTavern.library

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `library.updateCard` | `CicaTavern.library.updateCard(cardId, { favorite, pinned, group }) → Promise<boolean>` | 插件 | `libraryEdit` | 4.0.0 | 玩家刚点过这个插件 | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、INVALID_CARD、INVALID_CHANGE、BUSY | 收藏、置顶、分组，每次由应用问玩家；玩家不同意是 false |
| `library.renameChat` | `CicaTavern.library.renameChat(chatId, title) → Promise<boolean>` | 插件 | `libraryEdit` | 4.0.0 | 玩家刚点过这个插件 | 看 error.code：NOT_ALLOWED（玩家在权限里关掉了这一项）、NEED_GESTURE（没有刚点过）、NOT_FOUND、INVALID_TEXT、BUSY | 给对话改名（最多 80 字），每次由应用问玩家；玩家不同意是 false |

<a id="plugins"></a>
### CicaTavern.plugins

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `plugins.list` | `CicaTavern.plugins.list() → Promise<[{ id, name, item, version, provides }]>` | 插件 | `plugins` | 4.0.0 |  | 没声明 plugins：Promise 以 Error 拒绝 | 别的、开着的、也会互通的插件。id 是安装时随机给的，每台设备不同；item 是条目编号：从工坊装的是 作者.条目名（应用填的，冒充不了），从文件装的是文件里自己写的 release.id，没写是空；provides 是 [{ type, about }]，照 type 找能回应你的插件 |
| `plugins.emit` | `CicaTavern.plugins.emit(type, data?) → Promise` | 插件 | `plugins` | 4.0.0 |  | Promise 以 Error 拒绝，看 error.code：not-provided（自己没声明这个 type）、invalid（不能转成 JSON）、too-big、too-many（emit 和 request 合计每分钟 600 次） | 告诉别的插件一件事。type 要写在自己插件文件的 provides 里；data 要能转成 JSON，一次最多 100 万字符。只有正在跑的代码收得到，不补发；同一个插件自己的框架收不到，那个用 plugin.post |
| `plugins.on` | `CicaTavern.plugins.on(type, fn) → stop()` | 插件 | `plugins` | 4.0.0 |  | 不会失败 | 别的插件 emit 这个 type 时调用 fn({ type, data, from })；from 是 { id, name, item }，由应用填 |
| `plugins.request` | `CicaTavern.plugins.request(to, type, data?, { timeout }?) → Promise<对方的返回值>` | 插件 | `plugins` | 4.0.0 |  | Promise 以 Error 拒绝，看 error.code：unavailable（没装、没开或关掉了）、not-provided（对方没声明这个 type）、ambiguous（几个插件同一个 item）、no-handler（3 秒内对方没有代码在听）、timeout、failed（对方的代码出错，message 是它的话）、invalid、too-big、too-many | 问另一个插件一件事，等它回应。to 是 plugins.list() 里的 id 或 item（从工坊装的也可以只写条目名）；type 要在对方的 provides 里。默认等 10 秒，timeout 写毫秒，最多 600000；对方要问玩家或调模型时写长一点 |
| `plugins.handle` | `CicaTavern.plugins.handle(type, fn) → stop()` | 插件 | `plugins` | 4.0.0 |  | 不抛错；没在 provides 里声明这个 type：弹出提示，不生效 | 回应别的插件的 request：fn({ type, data, from }) 的返回值（可以是 Promise）就是回应，抛错就是失败。type 要写在自己的 provides 里。写在脚本里：面板和整页没打开过时没有代码在跑。一个 type 只有最后登记的那个框架回应。做的事用的是你自己插件的权限，也不算玩家点过：要不要替对方做，由你决定 |

<a id="theme"></a>
### 主题（`--cica-*` 变量和 `CicaTavern.ui`，4.0.0 起）

每个框架里都有下面这些 CSS 变量，玩家换主题时当场跟着变，不用写代码。`CicaTavern.ui.theme()` 给出同一份，多了深浅（`dark`）和语言（`lang`）。应用旧时没有它们，写上备用值：`var(--cica-ink, #222)`。

| CSS 变量 | `ui.theme()` 里 | 是什么 |
| --- | --- | --- |
| `--cica-surface` | `colors['--surface']` | 普通块的底色 |
| `--cica-raised` | `colors['--raised']` | 浮起来的块的底色（卡片、弹层） |
| `--cica-pane` | `colors['--pane']` | 侧栏的底色 |
| `--cica-line` | `colors['--line']` | 边框 |
| `--cica-line-soft` | `colors['--line-soft']` | 更淡的边框 |
| `--cica-ink` | `colors['--ink']` | 正文颜色 |
| `--cica-muted` | `colors['--muted']` | 次要文字 |
| `--cica-accent` | `colors['--accent']` | 强调色（主按钮、选中） |
| `--cica-accent-ink` | `colors['--accent-ink']` | 强调色上面的文字 |
| `--cica-accent-soft` | `colors['--accent-soft']` | 很淡的强调色，做底色用 |
| `--cica-lamp` | `colors['--lamp']` | 第二种强调色，偏暖 |
| `--cica-ok` | `colors['--ok']` | 成功 |
| `--cica-warn` | `colors['--warn']` | 提醒 |
| `--cica-bad` | `colors['--bad']` | 出错、危险 |
| `--cica-font` | `fonts.ui` | 界面的字体 |
| `--cica-font-story` | `fonts.story` | 正文的字体，玩家在设置里选的那种 |
| `--cica-radius-control` | `radius.control` | 按钮、输入框的圆角，如 `10px`；有的外观是 `999px`（两头圆） |
| `--cica-radius-card` | `radius.card` | 卡片的圆角，如 `16px` |

```css
.card { background: var(--cica-raised, #fff); color: var(--cica-ink, #222); border: 1px solid var(--cica-line, #ccc); border-radius: var(--cica-radius-card, 16px); font-family: var(--cica-font, sans-serif); }
.card button { background: var(--cica-accent, #2b5869); color: var(--cica-accent-ink, #fff); border-radius: var(--cica-radius-control, 10px); }
```

颜色都能直接写进 CSS，写法不固定（`rgb(…)`、`#rrggbb` 都可能），不要拿字符串去拼。判断深浅用 `(await CicaTavern.ui.theme()).dark`，不要用 `prefers-color-scheme`：它跟的是系统。卡的页面自己给 `--cica-*` 写了值时，用卡自己的；插件的页面里总是应用的。关了脚本的框架也有这些变量。独立悬浮页里两样都有。

<a id="event-kinds"></a>
### 事件（`CicaTavern.events`，4.0.0 起）

每个事件都有 `kind`、`seq`、`missed` 和 `chatId`，下表是另外带的。只给编号和楼层，不给内容：收到以后用 `getChatMessages(messageId)` 这类函数读。酒馆助手的 `eventOn(tavern_events.…)` 照常可用，两套互不影响。

| 名字 | 什么时候 | 另外带什么 |
| --- | --- | --- |
| `generation.start` | 这段对话开始写一轮回复：玩家发出、重新生成、继续生成，或别的设备在写。框架载入时已经在写的（比如切回一段正在写的对话），载入后补发一次，这时 `resumed` 是 `true` | `resumed` |
| `generation.stream` | 正在写的回复，约每 0.2 秒一次；`text` 是到目前为止的全文（没经过正则，不是增量）。只有点名订阅才发；别的设备在写时没有 | `text` |
| `generation.end` | 这一轮结束。`reason`：`done` 写完了；`cut` 没写完，写好的部分留下了；`stopped` 玩家停了；`error` 出错了。有回复留下时 `nodeId`、`messageId` 是它的，否则是 `null`；这时回复已经在对话里，对应的 `message.added` 或 `chat.branch` 在它之前发 | `reason`、`nodeId`、`messageId` |
| `chat.branch` | 楼层从 `from` 起换了内容：左右翻、重新生成、从某处分支，或一次变了很多楼。`from` 之后的都要重读 | `from` |
| `message.added` | 对话末尾多了一楼，已经存好。玩家的话和回复各发一次 | `nodeId`、`messageId`、`role`（`user` 或 `assistant`） |
| `message.edited` | 一楼的正文改了，不管是玩家、脚本还是别的设备改的 | `nodeId`、`messageId`、`role` |
| `message.removed` | 一楼不在当前分支上了：删除或回滚。`messageId` 是它原来的楼层 | `nodeId`、`messageId`、`role` |
| `injection.removed` | 玩家在输入框上方点掉了你用 `injectPrompts` 放的、还没发的动作，只发给放它的那张卡或插件的框架。重新读一次 `chat.injections()`，把画面还原 | `ids` |
| `panel.change` | 这个插件自己的右栏面板展开或收起了，只发给它自己的框架。`by` 是 `player` 或 `plugin` | `open`、`by` |
| `page.change` | 这个插件自己的整页打开或关上了，只发给它自己的框架（同 `page.onChange`）。`by` 是 `player`、`plugin` 或 `app`（插件被关掉） | `open`、`by` |
| `app.hidden` | 应用切到后台、锁屏或换了标签页。手机上可能来不及收到，或回来以后才收到 |  |
| `app.visible` | 应用回到前台。离开期间的变化随后才读到，会另发事件 |  |

```js
const stop = CicaTavern.events?.on(['message.added', 'message.edited', 'message.removed', 'chat.branch'], event => {
  // 漏过事件，或者整段换了：全部重读；否则只看这一楼
  if (event.missed || event.kind === 'chat.branch') rebuild()
  else update(event.messageId)
})
```

换到别的对话时，卡和插件的框架都会重新载入，所以没有「换了对话」这种事件：脚本从头跑一遍就是。

`seq` 是每个框架各自的编号，不要拿去和别的框架比。只订阅几种时，收到的 `seq` 中间有空是正常的，漏没漏看 `missed`。

### 本地模型额度与排队（4.1.0 起）

先用 `CicaTavern.has?.("model.quota")` 检测方法，再查 `(await CicaTavern.model.quota()).queueSupported`。普通页面显式用 `model.generate({prompt, queue:true, signal})` 等待本页、本调用方的本地空位，等待时没有发送提示词。不会自动重试失败的调用。默认不等，旧 generateRaw 不变。独立悬浮页只能查；后台任务不支持查询或排队。见[分批调用与迁移](../tutorial/05-插件.md#model-queue)。

### 使用记忆簿单独选择的整理模型（开发版 3.2.2 起）

只有已启用、声明 system、messages 和 model 并获得调用授权的插件，在内置长期记忆关闭时可使用。先调用 CicaTavern.memory.lineage()，用 memoryModelLabel 告诉玩家所选整理模型及调用可能消耗 Token，确认后调用 generateRaw({memoryModel:true, memoryModelRef, max_chat_history:0, ordered_prompts:[{role:"system",content:"整理说明"},{role:"user",content:"已选择的资料"}]})。模型由玩家在记忆簿底部「整理用」选择；memoryModelRef 只能原样传回，不可自行指定模型。未选择、已移除、所选模型变化或未获授权时不会自动切换或重试。旧版须检测字段，不能直接调用，否则旧版可能按普通调用计费。没有 memoryModel 选项的普通调用不受影响。

普通卡片和插件调用 generate 或 generateRaw 默认最多输出 32000 Token（4.0.x 是 8192），思考也算在里面，不能自行提高；玩家在供应商里填的「最大输出 token」更大时按玩家的，更小时也按玩家的。记忆插件应先检查 lineage 结果的 memoryOptionsV1 === true；相同版本号的早期预览版也可能不支持，缺失时不要发起请求。只有上述具备授权的插件能在 generateRaw 中使用 memoryMaxTokens（1–65536 的整数；不写时和普通调用一样默认 32000，4.0.x 是 8192）和 memoryThinking（off 尽量关闭、on 尽量开启、inherit 沿用，默认 off）。跟随对话模型时传这两个参数，不传 memoryModel 和 memoryModelRef；用整理模型时再同时传 memoryModel:true 和 memoryModelRef。限明确填写 system / user 文本，末条为 user，不附带额外历史。实际输出受供应商配置和已知模型上限影响，思考开关取决于协议支持。缺少权限、内置开启、空回复、思考耗尽或截断会报错，不自动换模型、不重试。只有一种例外：模型不收这么大的上限时，会用小一点的上限重发（模型说了能写多少就用那个数，没说的先 32000 再 8192）；被拒的那次没有生成内容。4.0.x 不会重发，直接报错。

### 分支记忆和发送反馈（开发版 3.2.2 起，工坊能力 pluginMemoryV1）

记忆插件需要在页面或常驻脚本里明确调用 CicaTavern.memory.lineage()，并声明 system。读最近问答还要 messages；用 memory.turns({from,to,anchor:path[to-1]})，从 first 起，最多 10 对。最近约 30 万字符以外、隐藏或已删除的消息、没有配对的单条均不可补录。nativeTurns 和 path 一一对应，不要把问答序号当内置轮次。变更前后复核标记。

需要 transport 且经玩家授权，只有 API 对话才调用 beforeRequest。声明 system 后 ctx.memoryLineage 给出请求父分支的 path、floors、first、nativeTurns、native、carried（已有内置召回）、userIndex（本轮玩家输入下标，-1 表示无法确定）。原生开关打开、已有内置召回、分支对不上时不要添加。预期一次插入：返回 {messages, memoryCount:条数}，无匹配返回 {memoryCount:0}，停用返回 null。应用复核本轮插入是否保留，反馈条数由插件统计；不证明模型使用了内容。重新生成不引用被替代的回答。只有提交成功的当前末轮有反馈。

### 决定每轮想起哪些记忆：CicaTavern.memory.provideRecall（4.0.1 起，能力 recall）

只在插件的脚本里用，和请求钩子跑在同一个服务器沙盒里：没有页面、网络和酒馆助手的函数。页面上没有这个成员，不能在页面里用 has 判断，插件文件里写 "requires": { "app": "4.0.1" }。不问玩家，投稿不用写理由。

```js
CicaTavern.memory.provideRecall(ctx => {
  const open = ctx.getEntries().filter(one => one.story?.state === 'open' && ctx.input.includes(one.title))
  return [...open.map(one => one.id), ...ctx.picked]
}, { priority: 100 })
```

| ctx | 内容 |
| --- | --- |
| `chatId`、`turn`、`compactedTurns` | 对话编号；这是故事的第几轮（和条目的 from、to 同一种数法）；已经压缩掉几轮 |
| `enabled`、`budget`、`input` | 玩家开没开长期记忆；每轮最多想起多少字；玩家这一轮说的话 |
| `picked` | 到现在为止的名单：条目编号，或 `{ title, text }`。第一个插件看到的是应用挑的 |
| `getEntries()` | 整本记忆簿的副本，另有 `sent`（上次压缩以后带过）、`inContext`（说的是还没压缩掉的剧情）。仅留档的不给；长期记忆关着时是空数组 |
| `getMessages(limit = 20)` | 模型还看得到原文的最近几条 `{ role, text }`，不含这一轮 |
| `getLineage()` | `{ native, path, floors, first, nativeTurns }`，核对分支用 |
| `getStorage(key)`、`getChatStorage(key)` | 插件的 localStorage、这段对话的分批存储，只读 |

返回 null 不改；返回数组就是这一轮的名单，每一项是条目编号或 `{ title, text }`（插件自己的记忆），前面的优先，空数组是什么都不带；返回 `{ entries, viewers }` 可以说明这一轮谁在说话，填了知情人的条目只有 viewers 全在知情人里才带。应用从头往后装，不截断，装不下的跳过，合计不超过玩家设的字数。只在新的一轮跑一次；结果跟着玩家的消息存下，重新生成照用。每次最多 1500 毫秒，和请求钩子合计每轮 3000 毫秒；出错、超时、格式不对就用前面那份名单。带进去的字留在上下文里直到下次压缩，看 `sent` 避免反复带。

### 后台任务：CicaTavern.background.register（4.0.1 起，能力 background）

只在插件的脚本里用，单独写一段：它在服务器上插件自己的沙盒里跑，没有页面、import 和酒馆助手的函数。每几轮（回复存好以后）或玩家停下来几分钟后跑一次，页面关着也跑，应用要开着。页面上没有这个成员，不能在页面里用 has 判断，插件文件里写 "requires": { "app": "4.0.1" }。运行不问玩家，投稿不用写理由；里面调用模型、联网照各自的规矩。

```js
CicaTavern.background?.register({
  id: 'digest', title: '整理摘要', everyTurns: 5, idleMinutes: 3,
  async run(ctx) {
    const { messages } = await CicaTavern.chat.messages({ from: -10 })
    await CicaTavern.plugin.storage.write([['last', messages[messages.length - 1].nodeId]])
    await CicaTavern.plugin.post({ type: 'done' })
  },
})
```

id 必填：英文字母开头，字母、数字、_、-，最多 40 个字符，同一个插件里不能重复。title 可选，40 字以内。everyTurns（1–1000）和 idleMinutes（1–120）是整数，至少写一个。一个插件最多 20 个任务。写错了这段脚本不加载，原因在错误日志里。

| ctx | 内容 |
| --- | --- |
| `task`、`reason` | 任务的 id；`turns`、`idle` 或 `manual`（玩家点了「现在跑一次」） |
| `chatId`、`nodeId`、`turn` | 哪段对话；开始时最新的那条回复；第几轮 |
| `lastTurn` | 这条分支上，上次做完时是第几轮，没有是 0。只记在这台设备上 |
| `getStorage(key)` | 插件 localStorage 的快照，只读，没有是 null |

| 能用的 | 能力 |
| --- | --- |
| `plugin.storage.*`、`plugin.post`、`has`、`apiVersion` | 无 |
| `chat.messages` | `history` |
| `chat.info`、`context.usage`、`context.archive`、`memory.list`、`memory.recalled` | `system` |
| `chat.addVersion` | `messages` |
| `memory.add`、`memory.update`、`memory.remove` | `memoryWrite` |
| `model.list`、`model.generate`（没有 onText、quota；queue:true 抛 unavailable） | `model`，而且玩家选了允许；没允许抛 `not-allowed` |
| `fetch(url, { method, headers, body })` | `net`；只连代码里写了完整地址的公网主机 |
| `setTimeout`、`clearTimeout`、`URL`、`TextEncoder`、`atob` | 无 |

每次运行是新的沙盒，变量不留。异步调用都要 await：run 返回后没等的请求停下。连续计算最多 3 秒，一次运行最多 10 分钟，模型同时 2 次、每分钟 10 次。fetch 的 body 只收字符串（最多 2 MB），回答是文字（最多 4 MB），一次 30 秒；连不上才抛错，error.code 有 undeclared、not-allowed、private-address、timeout、too-large、network、stopped。写记忆簿和加版本会等正在写的回复写完；玩家已经换了分支就抛 changed，不写。出错不会马上重试，等下一次。plugin.post 只有正开着这段对话的页面收得到，一次最多 100 KB：内容要存进 plugin.storage。样板 templates/plugin-background。

### 替应用写剧情存档：CicaTavern.compaction（4.0.1 起，能力 compact）

在页面上跑（脚本、面板、整页），不问玩家，投稿不用写理由。脚本里同时有 transport.register、memory.provideRecall 或 background.register 的，整段只在服务器上跑，登记不上：分成两段。玩家点「压缩上下文」时由插件写，写不成可以换回应用。上下文快满时的自动压缩也先问插件（task.by 是 auto）：玩家的那句话在等，最多 180 秒，没写成就由应用写。玩家能在设置里指定由谁写。

```js
await CicaTavern.compaction?.provide(async task => {
  const { text, cut } = await CicaTavern.model.generate({ prompt: task.instruction, maxTokens: 16000 })
  if (cut) throw new Error('存档没写完')
  return text
})
```

task.turns 只有上次压缩以后的，更早的在 task.archive.summary 里，新的存档要把它也写进去。写到上限（cut）的不要交：缺的是最新的剧情。写的时候 memory.add 会报 busy，要写记忆就在返回里带 memory，或者把模型的原话整段返回（instruction 里已经要了记忆条目）；没声明 memoryWrite 的，交了也不读。写的时候剧情变了，这份不写入。

<a id="overlay"></a>
## 独立悬浮页：浮窗、导航、应用界面与整理

仅在插件的 `pages.overlay.html` 里提供。插件写 `requires.app` 为 `3.2.1` 或更高；工坊还要求应用支持 `pluginOverlayV1`。可以只提供悬浮页，不写独立脚本。见[可运行示例](../tutorial/05-插件.md#overlay)。

浮球和展开动作由应用管理，只有玩家能打开。悬浮页不能联网，不注入消息正文和酒馆助手；4.0.0 起有[一部分普通框架接口](#overlay-shared)，其余的用 `CicaTavern.plugin.post` 请自己的脚本去做。读列表、切换、调用宿主界面、整理资料是四项独立授权；代码中直接写完整方法名，以便应用识别。页面关闭后不能继续读取；换卡或换对话后不要使用上一次请求留下的旧结果。

所有 `on…(fn)` 同步返回取消监听函数，`has` 和 `apiVersion` 直接给出结果；其余方法都返回 Promise。请处理玩家拒绝、关闭页面或目标已经删除等情况；不要在异常后自动重试切换。

<a id="navigation"></a>
| 调用 | 要声明的能力 | 结果或用途 |
| --- | --- | --- |
| `CicaTavern.has(name)` | `overlay` | 悬浮页里有没有某个接口，如 `'navigation.cards'`；规则同普通框架的 [`has`](#top)（4.0.0 起） |
| `CicaTavern.apiVersion` | `overlay` | 接口版本，整数（4.0.0 起） |
| `CicaTavern.overlay.close()` | `overlay` | 关闭悬浮页 |
| `CicaTavern.overlay.minimize()` | `overlay` | 收起悬浮页 |
| `CicaTavern.overlay.onOpen(fn)` | `overlay` | 监听打开；返回取消函数 |
| `CicaTavern.overlay.onClose(fn)` | `overlay` | 监听关闭；返回取消函数 |
| `CicaTavern.overlay.preferences.get()` | `overlay` | 获取此插件在本机的悬浮页偏好 |
| `CicaTavern.overlay.preferences.set(object)` | `overlay` | 保存 JSON 对象，上限 16 KiB，适合记住排序和布局 |
| `CicaTavern.ui.theme()` | `overlay` | 应用的主题 `{ dark, lang, colors, fonts, radius }`，同普通框架的[主题](#theme)（3.2 只有 `lang` 和 6 个颜色） |
| `CicaTavern.ui.onThemeChange(fn)` | `overlay` | 主题变化时调用 `fn(theme)`；返回取消函数 |
| `CicaTavern.navigation.cards()` | `navigationRead` | 角色卡数组，每项有 `id`、`name`，还可能有 `favorite`、`pinned`、`group` |
| `CicaTavern.navigation.chats({ cardId } = {})` | `navigationRead` | 对话摘要数组，不设条数上限；可指定角色卡 |
| `CicaTavern.navigation.recent({ limit } = {})` | `navigationRead` | 最近对话摘要数组，默认 64 条，最多 512 条 |
| `CicaTavern.navigation.avatar(cardId)` | `navigationRead` | 头像的 data URL 或 `null` |
| `CicaTavern.navigation.current()` | `navigationRead` | `{ cardId, chatId }` |
| `CicaTavern.navigation.onChange(fn)` | `navigationRead` | 监听切换；返回取消函数 |
| `CicaTavern.navigation.openChat(id)` | `navigationSwitch` | 由玩家点击后打开指定对话 |
| `CicaTavern.navigation.openCard(id)` | `navigationSwitch` | 由玩家点击后打开指定角色卡 |
| `CicaTavern.ui.toast(text)` | `appUi` | 显示纯文本提示 |
| `CicaTavern.ui.dialog({ title, text, buttons })` | `appUi` | `buttons` 为字符串数组；返回所选按钮的索引，取消为 `-1` |
| `CicaTavern.ui.open(name)` | `appUi` | 仅限 `settings`、`presets`、`worldbooks`、`gallery`、`memory`、`plugins` |
| `CicaTavern.library.updateCard(id, { favorite?, pinned?, group? })` | `libraryEdit` | 经宿主确认后调整指定卡的收藏、置顶或分组 |
| `CicaTavern.library.renameChat(id, title)` | `libraryEdit` | 经宿主确认后修改对话标题，不更改消息正文 |

<a id="overlay-shared"></a>
### 悬浮页里的普通框架接口（4.0.0 起）

写法、结果和要声明的能力都和[普通框架接口](#top)相同：`plugin.post`、`plugin.onMessage`、`plugin.storage.*`、`plugins.list`、`plugins.emit`、`plugins.on`、`plugins.request`、`sheet`、`onSheet`、`sim`、`onSim`、`simAct`、`switchHero`、`openSlab`、`spar`、`events.on`、`events.kinds`（没有 `generation.stream`）、`panel.*`、`page.open`、`page.close`、`settingsPage.open`、`scriptWindow.open`、`scriptWindow.close`、`context.*`、`memory.*`、`vn.*`、`voice.*`。

- 在 `overlay.onOpen` 之后才能调用，之前是 `OVERLAY_NOT_READY`；关着时收不到通知，打开后第一个事件的 `missed` 会说漏没漏。
- 打开面板、整页、设置页、脚本窗、随身册或试招时，悬浮页自己收起让开；没打开成就回来。没有那一页时 `error.code` 是 `NO_PAGE`。
- 没有 `plugins.handle`：悬浮页关着就答不了，放在脚本里回应。
- `ui.dialog` 写了 `input` 或对象形式的按钮时，按普通框架的格式返回对象。

反过来，`navigation.*`、`library.*` 和 `ui.open` 从 4.0.0 起在脚本、面板、设置页和整页里也能用，见上面的表；权限和悬浮页共用一份。

主题、主题通知和偏好只需基础悬浮页能力。偏好不是聊天存档，也不是普通插件分批存储。整理操作需玩家手势和宿主确认，不能用插件自己的选择框代替；不支持删除卡片或对话。

每条对话摘要为 `{ id, cardId, title, updatedAt, turns }`。名称或标题可能相同，请用编号切换，用 `textContent` 显示名称和标题。

## 插件分批存储（可选，需要新版）

只在插件的页面或脚本框架、插件开启且有当前对话时使用。先检查 `window.CicaTavern?.plugin?.storage`；旧版没有这个接口，不要自动把大数据改存 localStorage。宿主只允许读写本插件当前对话；切换后重新读取，忽略旧请求返回的结果。权限、用量和 revision 按插件共享。

硬限制：每批 1–100 对，按 JSON.stringify(entries).length 最多 64000 个 UTF-16 单位；键长 1–128，同批不重复，值为字符串。read 按键升序，prefix 是前缀，after 不含本键。usage 返回 {local,batch,used,limit,remaining,expanded,readOnly,revision}。local 是原 localStorage 对象的 JSON 长度（空对象为 2），上限仍为 50 万；batch 是所有 [对话ID,键,值] 行组成的数组的 JSON 长度，空为 0。默认合计 500 万，玩家可在插件管理 → 数据与容量主动扩到 1000 万（4.0.x 是 50 万和 500 万，以 usage 返回的 limit 为准）。撤权后超额仍可读、导出和删除，不能写入。每批独立原子保存，不是跨批事务。

失败时 Promise 以 Error 拒绝：`error.message` 是给玩家看的文字，随界面语言变化，不要拿来判断；`error.code` 是固定的代码，按它分支：

| code | 什么时候 | 怎么办 |
| --- | --- | --- |
| `conflict` | 传了 revision，但数据已被别处改过（别的窗口，或多端同步刚写进来） | 重新读取，核对后再决定要不要写 |
| `quota` | 写入后会超过合计上限，或已经超额（只读） | 删掉不要的数据，或请玩家在「数据与容量」扩容；整批没有写入 |
| `unavailable` | 插件被关掉、停用或已卸载 | 停止读写，不要重试 |
| `chat-gone` | 这个对话已经不存在（被删除） | 丢掉这个对话的待写数据 |
| `chat-changed` | 玩家已切到别的对话，这是旧对话发出的请求 | 按新对话重新读取，忽略这次结果 |
| `damaged` | 本机这个插件的分批数据文件坏了 | 停止读写分批数据，提示玩家到「数据与容量」清空分批数据（坏文件会改名留底）；localStorage 不受影响 |
| `invalid` | 参数不合上面的硬限制 | 改代码，重试没有用 |
| `failed` | 其它：网络断了、存盘失败等 | 稍后重新读取确认，勿盲重试 |

没有 `code` 的旧版只有 `message`；以后可能增加新的代码，不认识的按 `failed` 处理。

记忆插件示例（可选）：同一楼层重复生成时复用稳定键，避免重复追加。用 revision 检查并发修改；冲突、切换、超额或存盘失败时停止，重新读取确认，勿盲重试。

```js
async function saveMemory(floorKey, summary) {
  const db = window.CicaTavern?.plugin?.storage
  if (!db) return false
  const { revision } = await db.usage()
  await db.write([[`memory/${floorKey}`, JSON.stringify(summary)]], revision)
  return true
}
async function readMemories(db, consume) {
  const { revision } = await db.usage()
  let after
  do {
    const page = await db.read({ prefix: "memory/", after, revision })
    await consume(page.entries)
    after = page.next
  } while (after)
}
```

迁移先导出备份，确认旧记录所属对话后分批复制、回读核对，再删旧键；不要在每个对话重复搬同一份旧数据。测试重复生成、两窗同时改、写满、撤权、切换对话和重启。删除对话回收对应行，卸载会删除全部数据。玩家可在「数据与容量」导出含 localStorage 的所有对话快照（非插件文件）；整机备份勾选角色卡保存这些文件，恢复后需重新扩容；恢复时只留下恢复后本机还有的对话的行。

4.0.1 起分批数据随多端同步走（两台都装了这个插件、都是 4.0.1 或更新；更早的版本里只在本机），不用声明。两台都改过时按键合：不同的键都留，同一个键用较新的，不通知插件，所以一条数据一个键，不要把整个名册塞进一个键；localStorage 改的键有重叠时整份用较新的一边。同步写入后 revision 会变，带旧的写得到 conflict，重读即可。键要两台算出来一样。降级到没有这个接口的旧版时，这部分数据不会被读取，也不会被删除，升回来还在。
