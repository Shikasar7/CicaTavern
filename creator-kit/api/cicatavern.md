<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.2.2 的代码生成（web/compat.js 的 @api 注释、独立悬浮页接口），不要手改：改应用代码再生成。 -->

# CicaTavern 对象

适用：CicaTavern 3.0.0 起（插件的 plugin、panel、settingsPage 要 3.0.0 起；卡用的 frameUi、assetUrl、assetIndex 2.9.1 起就有）。卡片界面、卡脚本和插件的框架里有一个全局的 `CicaTavern`，是 CicaTavern 自己的功能（酒馆助手的函数见 [tavern-helper.md](tavern-helper.md)）。在 SillyTavern 里没有它：写成 `window.CicaTavern?.sheet?.()` 这样，两边都能用。

「谁能用」：卡 = 卡自己的框架（卡片界面、卡脚本）；插件 = 插件的框架；别处调用会失败。「要声明的能力」：插件没声明就被拦下（卡不用声明）。「从哪版起」：比它旧的应用里没有这个接口，插件用到了就写 `requires.app`。「要玩家刚点过」：只在玩家刚在这个框架里点过之后有效。

悬浮页不使用普通框架，另见[独立悬浮页接口](#overlay)。

## 普通框架接口

<a id="top"></a>
### CicaTavern（顶层）

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `help` | `CicaTavern.help() → Promise<{ app, version, apis, abilities, docs }>` | 都可以 |  | 3.2.0 |  | 不会失败；旧版应用没有这个函数，写成 CicaTavern.help?.() | 这个应用给框架里的代码的说明：apis 是这一页列的每个接口（名字、写法、谁能用、从哪版起、要的能力……），abilities 是能力表（代号、说法、要不要问玩家、从哪版起……），docs 是创作者工具包的地址（github、mirror 国内镜像）。给编程助手查用 |
| `compat` | `CicaTavern.compat → { app, target, functions }` | 都可以 |  | 1.9.3 |  |  | 这是哪个应用；target 写明只兼容酒馆助手 4.x 的一部分；functions 是这里有的酒馆助手函数名 |
| `openSlab` | `CicaTavern.openSlab() → Promise<boolean>` | 卡 |  | 2.8.0 | 要 | 没打开（没点过、没开游戏规则、在战斗里）返回 false | 打开卡的随身册（养成）；只在玩家刚在这个框架里点过之后有效，返回打开了没有 |
| `spar` | `CicaTavern.spar(name, { practice?, tier? }) → Promise<{ ok, error? }>` | 卡 |  | 2.9.1 | 试招要 | 不抛错：失败返回 { ok: false, error } | 和卡的敌人图鉴里叫 name 的那个切磋；practice 为 true 是试招（不记结果，要先在框架里点一下）；tier 是 'normal'、'elite'（默认）或 'boss'；不会抛错 |
| `assetUrl` | `CicaTavern.assetUrl(ask) → string` | 卡 |  | 2.9.1 |  | 没有这张图返回空字符串 | 卡自己的一张图的地址，没有就是空字符串。ask 是 { sprite, expression?, outfit? }、{ scene }、{ cg, index? }、{ image }、{ avatar: true } 之一；只给一个字符串时先找人物的立绘、再找场景。卡有几种画风时，立绘和 CG 按这一条消息上的画风给（这种画风没有的退回默认那张） |
| `assetIndex` | `CicaTavern.assetIndex() → { avatar, characters, scenes, cgs, images, style, styles }` | 卡 |  | 2.9.1 |  |  | 卡的全部图，按人物、场景、CG、界面图列出地址，给人物志、地图、CG 画廊用；卡有几种画风时 style 是这一条消息上整体用的画风 id，styles 是卡的画风（id、name、note、samples 例图地址），立绘和 CG 都按这条消息上的画风给 |
| `frameUi` | `CicaTavern.frameUi → boolean` | 卡 |  | 2.9.1 |  |  | 应用有没有把卡片界面代码（标题为 @frame-ui 的世界书条目）放进这个框架；为 true 时卡自己不用再读那个条目 |
| `sheet` | `CicaTavern.sheet() → object 或 null` | 卡 |  | 2.9.1 |  | 没开游戏规则是 null | 玩家的角色表（等级、属性、技能、装备、队伍、钱），和游戏菜单里看到的一样，每次给一份拷贝；卡没开游戏规则时是 null。只读：要改就改卡的变量 |
| `onSheet` | `CicaTavern.onSheet(fn) → stop()` | 卡 |  | 2.9.1 |  |  | 角色表每次变了就调用 fn；返回的函数用来停止 |
| `sim` | `CicaTavern.sim() → object 或 null` | 都可以 |  | 3.2.0 |  | 没开模拟经营是 null | 2D 模拟经营盘面的当前视图（天数、节气天气、资金、口碑、预计营收、房间槽位、库房、搭档好感与精力、店里每个伙计的星级等级本事、岗位和是不是跟着出门、手里的招贤帖、等你拿主意的事件和它的选项、上一件事的结果、一局多少天、到了哪个结局、还欠多少债和每天的工钱、今天上门的客人、各方阵营对店里的态度），卡没开模拟经营时是 null。只读拷贝 |
| `simAct` | `CicaTavern.simAct(op) → Promise<boolean>` | 卡 |  | 3.2.0 |  | 做不了返回 false | 在模拟经营盘面上做一件事，和玩家在盘面上点是一样的：排进这一轮，下一条消息一起结算，盘面上能看到、能撤。op 是 {op, …}，比如 {op:'assign', slotId, who} 派岗、{op:'plant', slotId, itemId} 培育、{op:'serve', who, itemId} 给来客上菜、{op:'choose', eventId, option} 拿主意。做不了（钱不够、没有这个人）返回 false。招人、买帖子、接着开店和打烊要玩家自己点，返回 false |
| `onSim` | `CicaTavern.onSim(fn) → stop()` | 都可以 |  | 3.2.0 |  |  | 模拟经营盘面每次变了就调用 fn；返回的函数用来停止 |
| `switchHero` | `CicaTavern.switchHero(name) → Promise<boolean>` | 卡 |  | 2.9.1 |  | 不是主角之一、没开游戏规则返回 false | 群像卡：从下一轮起扮演另一位主角，和游戏菜单里的「切换」一样；name 不是主角之一就不换 |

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
| `panel.open` | `CicaTavern.panel.open() → Promise` | 插件 | `panel` | 3.0.0 |  | 没声明 panel：Promise 以 Error 拒绝，错误日志记一条 | 打开插件在右栏的面板（要声明 panel） |
| `panel.close` | `CicaTavern.panel.close() → Promise` | 插件 | `panel` | 3.0.0 |  | 同 panel.open | 关上插件的面板（要声明 panel） |
| `panel.setTitle` | `CicaTavern.panel.setTitle(text) → Promise` | 插件 | `panel` | 3.0.0 |  | 同 panel.open；超过 30 个字截掉 | 改面板的标题，最多 30 个字（要声明 panel） |

<a id="context"></a>
### CicaTavern.context

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `context.usage` | `CicaTavern.context.usage() → Promise<{ used, window, threshold, auto, source }>` | 插件 | `system` | 3.2.0 |  | 没声明 system、插件关着、对话切走了：Promise 以 Error 拒绝 | 这段对话上下文用了多少：和顶栏「8.6万/100万」同一个数（上一轮实际算的，不算思考；刚压缩完是 0），window 是模型上限，threshold 是到多少自动压缩，auto 是开没开自动压缩，source 是上限从哪来（set 玩家设的、learned、table、guess） |
| `context.archive` | `CicaTavern.context.archive() → Promise<{ summary, turns, at, model, kept } 或 null>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 当前分支上最新一份剧情存档：summary 正文，turns 压缩到第几轮，at 时间，model 写它的模型，kept 是不用模型、只留原文时留的轮数；没有存档是 null |
| `context.onCompaction` | `CicaTavern.context.onCompaction(fn) → stop()` | 插件 | `system` | 3.2.0 |  | 不会失败；没声明 system 时收不到 | 剧情存档有变化时调用 fn({ chatId, nodeId, revision, eventId, kind })：kind 是 compactionStarted（开始压缩）、compaction（压缩完、存好了）、compactionFailed、compactionEdited（玩家改了存档）、compactionDropped（撤销了存档）、reload（切了分支、回退或同步了，状态要重读）。只说变了，不带内容：要内容调 context.archive()。只发保存成功之后的，页面关着、切走时的不补发：回来时自己重读一遍 |

<a id="memory"></a>
### CicaTavern.memory

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `memory.list` | `CicaTavern.memory.list({ kind?, since? }?) → Promise<条目[]>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 当前分支在用的记忆簿条目 { id, kind, title, keys, text, from, to, pinned, story? }，旧版或未标注时可无 story；可选标注含 when（时间）、people（涉及人物数组）、knownBy（知情人数组，空数组表示待核实）、basis（fact/rumor/guess）、state（open/done/cancelled/past）、muted（仅留档）。读取包含受限条目，勿当作角色已知。from、to 是整数轮次；kind 只要一类（person、event、thing、promise），since 只要到这一轮还有效的；玩家关着长期记忆时是空数组 |
| `memory.lineage` | `CicaTavern.memory.lineage() → Promise<{native,path,floors,first,api,grant,nativeTurns,receipt,memoryModelLabel,memoryModelRef,memoryOptionsV1}>` | 插件 | `system` | 3.2.2 |  | 同 context.usage | native 为内置长期记忆开关；api 表示使用 API 对话模型；grant 为本机对本插件改写请求的授权（allow、deny 或尚未选择的 null）。path 是本分支可见完整问答对的指纹；floors 是对应楼层号对；first 是可取正文的首个序号（1 起）。nativeTurns 为每对对应的内置剧情轮次。memoryOptionsV1 为 true 才支持本次整理单独指定输出上限和思考。memoryModelLabel 为记忆簿所选整理模型的显示名，memoryModelRef 为对应的不透明标记，不可用时为空。receipt 只反馈本插件在当前已完成末轮给模型的请求：{status:included/none/timeout/failed,count:条数,n:问答序号} 或 null。旧版无此方法，请先检查。 |
| `memory.turns` | `CicaTavern.memory.turns({from,to,anchor}) → Promise<数组>` | 插件 | `system` 和 `messages` | 3.2.2 |  | 无权限、范围不符、对话切换或指纹变化时拒绝 | 仅页面：取最近消息范围内的问答正文 [{n,user,assistant}]，从 first 起，含首尾最多十对，anchor 必须是 path[to-1]。请在整理完成后再次核对指纹。 |
| `memory.recalled` | `CicaTavern.memory.recalled() → Promise<string[]>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 最近一轮「想起」的记忆条目的标题；关闭长期记忆时是空数组 |
| `memory.onChange` | `CicaTavern.memory.onChange(fn) → stop()` | 插件 | `system` | 3.2.0 |  | 不会失败；没声明 system 时收不到 | 记忆簿有变化时调用 fn（同上，kind 是 memory 或 reload）：压缩顺带写了记忆、边玩边整理、玩家改了记忆簿。要内容调 memory.list()；不补发。仅页面的可选标志 CicaTavern.memory.notifiesSwitch === true 表示开关变化也会通知，无需轮询；旧版可无此标志 |

<a id="vn"></a>
### CicaTavern.vn

| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `vn.state` | `CicaTavern.vn.state() → Promise<{ on, scene, sprites, line, lines }>` | 插件 | `system` | 3.2.0 |  | 同 context.usage | 视觉小说：on 是这段对话开没开视觉小说，scene 是当前地点 { place, drawn }，sprites 是台上的人 [{ name, expression }]，line 是正在读第几句（从 0 数），lines 是这一轮一共几句；没开时 scene、sprites 为空 |
| `vn.onChange` | `CicaTavern.vn.onChange(fn) → stop()` | 插件 | `system` | 3.2.0 |  | 不会失败；没声明 system 时收不到 | 视觉小说换了地点、人或读到下一句时调用 fn（kind 是 vn 或 reload）；要内容调 vn.state() |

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

### 使用记忆簿单独选择的整理模型（开发版 3.2.2 起）

只有已启用、声明 system、messages 和 model 并获得调用授权的插件，在内置长期记忆关闭时可使用。先调用 CicaTavern.memory.lineage()，用 memoryModelLabel 告诉玩家所选整理模型及调用可能消耗 Token，确认后调用 generateRaw({memoryModel:true, memoryModelRef, max_chat_history:0, ordered_prompts:[{role:"system",content:"整理说明"},{role:"user",content:"已选择的资料"}]})。模型由玩家在记忆簿底部「整理用」选择；memoryModelRef 只能原样传回，不可自行指定模型。未选择、已移除、所选模型变化或未获授权时不会自动切换或重试。旧版须检测字段，不能直接调用，否则旧版可能按普通调用计费。没有 memoryModel 选项的普通调用不受影响。

普通卡片和插件调用 generate 或 generateRaw 默认最多输出 8192 Token，不能自行提高。记忆插件应先检查 lineage 结果的 memoryOptionsV1 === true；相同版本号的早期预览版也可能不支持，缺失时不要发起请求。只有上述具备授权的插件能在 generateRaw 中使用 memoryMaxTokens（1–65536 的整数，默认 8192）和 memoryThinking（off 尽量关闭、on 尽量开启、inherit 沿用，默认 off）。跟随对话模型时传这两个参数，不传 memoryModel 和 memoryModelRef；用整理模型时再同时传 memoryModel:true 和 memoryModelRef。限明确填写 system / user 文本，末条为 user，不附带额外历史。实际输出受供应商配置和已知模型上限影响，思考开关取决于协议支持。缺少权限、内置开启、空回复、思考耗尽或截断会报错，不自动换模型、不重试。

### 分支记忆和发送反馈（开发版 3.2.2 起，工坊能力 pluginMemoryV1）

记忆插件需要在页面或常驻脚本里明确调用 CicaTavern.memory.lineage()，并声明 system。读最近问答还要 messages；用 memory.turns({from,to,anchor:path[to-1]})，从 first 起，最多 10 对。最近约 30 万字符以外、隐藏或已删除的消息、没有配对的单条均不可补录。nativeTurns 和 path 一一对应，不要把问答序号当内置轮次。变更前后复核标记。

需要 transport 且经玩家授权，只有 API 对话才调用 beforeRequest。声明 system 后 ctx.memoryLineage 给出请求父分支的 path、floors、first、nativeTurns、native、carried（已有内置召回）、userIndex（本轮玩家输入下标，-1 表示无法确定）。原生开关打开、已有内置召回、分支对不上时不要添加。预期一次插入：返回 {messages, memoryCount:条数}，无匹配返回 {memoryCount:0}，停用返回 null。应用复核本轮插入是否保留，反馈条数由插件统计；不证明模型使用了内容。重新生成不引用被替代的回答。只有提交成功的当前末轮有反馈。

<a id="overlay"></a>
## 独立悬浮页：浮窗、导航、应用界面与整理

仅在插件的 `pages.overlay.html` 里提供。插件写 `requires.app` 为 `3.2.1` 或更高；工坊还要求应用支持 `pluginOverlayV1`。可以只提供悬浮页，不写独立脚本。见[可运行示例](../tutorial/05-插件.md#overlay)。

浮球和展开动作由应用管理，只有玩家能打开。悬浮页不能联网，不注入消息正文、酒馆助手、普通框架 API 或下文的分批存储。读列表、切换、调用宿主界面、整理资料是四项独立授权；代码中直接写完整方法名，以便应用识别。页面关闭后不能继续读取；换卡或换对话后不要使用上一次请求留下的旧结果。

所有 `on…(fn)` 同步返回取消监听函数；其余方法都返回 Promise。请处理玩家拒绝、关闭页面或目标已经删除等情况；不要在异常后自动重试切换。

<a id="navigation"></a>
| 调用 | 要声明的能力 | 结果或用途 |
| --- | --- | --- |
| `CicaTavern.overlay.close()` | `overlay` | 关闭悬浮页 |
| `CicaTavern.overlay.minimize()` | `overlay` | 收起悬浮页 |
| `CicaTavern.overlay.onOpen(fn)` | `overlay` | 监听打开；返回取消函数 |
| `CicaTavern.overlay.onClose(fn)` | `overlay` | 监听关闭；返回取消函数 |
| `CicaTavern.overlay.preferences.get()` | `overlay` | 获取此插件在本机的悬浮页偏好 |
| `CicaTavern.overlay.preferences.set(object)` | `overlay` | 保存 JSON 对象，上限 16 KiB，适合记住排序和布局 |
| `CicaTavern.ui.theme()` | `overlay` | 获取 `{ lang, colors }` |
| `CicaTavern.ui.onThemeChange(fn)` | `overlay` | 主题变化时通知 `fn({ lang, colors })`；返回取消函数 |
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

主题、主题通知和偏好只需基础悬浮页能力。偏好不是聊天存档，也不是普通插件分批存储。整理操作需玩家手势和宿主确认，不能用插件自己的选择框代替；不支持删除卡片或对话。

每条对话摘要为 `{ id, cardId, title, updatedAt, turns }`。名称或标题可能相同，请用编号切换，用 `textContent` 显示名称和标题。

## 插件分批存储（可选，需要新版）

只在插件的页面或脚本框架、插件开启且有当前对话时使用。先检查 `window.CicaTavern?.plugin?.storage`；旧版没有这个接口，不要自动把大数据改存 localStorage。宿主只允许读写本插件当前对话；切换后重新读取，忽略旧请求返回的结果。权限、用量和 revision 按插件共享。

硬限制：每批 1–100 对，按 JSON.stringify(entries).length 最多 64000 个 UTF-16 单位；键长 1–128，同批不重复，值为字符串。read 按键升序，prefix 是前缀，after 不含本键。usage 返回 {local,batch,used,limit,remaining,expanded,readOnly,revision}。local 是原 localStorage 对象的 JSON 长度（空对象为 2），上限仍为 50 万；batch 是所有 [对话ID,键,值] 行组成的数组的 JSON 长度，空为 0。默认合计 50 万；玩家可在插件管理 → 数据与容量主动扩到 500 万。撤权后超额仍可读、导出和删除，不能写入。每批独立原子保存，不是跨批事务。

失败时 Promise 以 Error 拒绝：`error.message` 是给玩家看的文字，随界面语言变化，不要拿来判断；`error.code` 是固定的代码，按它分支：

| code | 什么时候 | 怎么办 |
| --- | --- | --- |
| `conflict` | 传了 revision，但数据已被别处改过 | 重新读取，核对后再决定要不要写 |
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

分批数据只在本机：有意不随多端同步走（localStorage 那部分照旧同步），别的设备上从空的开始。降级到没有这个接口的旧版时，这部分数据不会被读取，也不会被删除，升回来还在。
