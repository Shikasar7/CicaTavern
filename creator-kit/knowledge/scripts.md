---
title: 卡里的酒馆助手脚本在 CicaTavern 里怎么跑
summary: 卡、预设、全局的酒馆助手脚本放在哪、怎么被分到后台或页面运行、有哪些限制、怎么写才两边都能用
since: 2.4.3
checked: 4.0.1
help: [chat-show-reasoning, card-helper-scripts, card-script-hooks, card-script-buttons, card-script-fullscreen, preset-helper-scripts, global-helper-scripts, card-scripts-switch, card-ui-permissions, card-ui-generate, card-ui-chat-page, workshop-publish, preset-thinking, plugins-transport, card-ui-face-takeover, plugin-overlay, context-memory-book]
sources: [web/model-queue.js, web/send-pipeline.js, web/frame-api.js, server/engine.mjs, server/card-scripts.mjs, server/helper-scripts.mjs, web/shared/th-api.js, web/card-scripts.js, web/compat.js, server/schema.mjs, server/preset-scripts.mjs, server/global-scripts.mjs, server/workshop/scan.mjs, web/card-check.js, server/transport.mjs, server/transport-turn.mjs, server/turn-commit.mjs, server/plugin-reads.mjs]
fingerprint: a12cf5d4f6f5
---

# 卡里的酒馆助手脚本在 CicaTavern 里怎么跑

## 要点

- 卡的脚本放在 `data.extensions.tavern_helper.scripts`，一项一个脚本对象（`type`、`id`、`name`、`enabled`、`content`、`info`、`button`、`data`）。放在文件夹（`type: 'folder'`）里的脚本也认，文件夹关着时里面的都不跑（3.1.0 和更早的版本不认文件夹，里面的脚本不运行）。一张卡最多认 40 个。
- CicaTavern 读代码给每个脚本分类，再决定在哪跑：**只听 MVU 事件、又不碰页面的**在后台服务的沙箱里跑（「跟着变量的后台脚本」）；其余作者开着的，打开对话时在页面上的隔离框架里跑；MVU 框架本身、变量规则（`registerMvuSchema`）、管 SillyTavern 设置的小工具不跑，由应用内置的功能代替。
- 分类**照字面认**：代码里出现 `$('`、`document.querySelector`、`window.parent` 这类写法（注释和字符串里也算），整个脚本就不进后台，改到页面上跑。想让脚本在手机、视觉小说里也照样跑，就只写 MVU 事件和数据处理，不碰页面。
- 后台脚本没有网络、碰不到文件，每个脚本每次事件处理最多 20 秒。超时、内存超限或加载失败的在这次运行里停掉，监听函数里抛的错只记进「错误日志」，回复都照常。它只能改**最新一楼**的变量。
- 后台脚本要调用模型，玩家得先在「检查这张卡」里勾上「允许这张卡的脚本自己调用模型」；每张卡每分钟最多 6 次，一次事件里最多 3 次。卡片界面和页面脚本调用模型是另一套：第一次问玩家，每分钟最多 10 次。
- 脚本按钮从两处读：脚本设置 `button.buttons` 里的，和代码里 `replaceScriptButtons`、`appendInexistentScriptButtons` **写死的名字**。运行时算出来的名字、运行中改按钮都不起作用。每个脚本最多显示 6 个按钮，名字最多 40 个字。
- 听按钮写 `eventOn(getButtonEvent('按钮名'), fn)`，或 `eventOnButton('按钮名', fn)`。监听最好在脚本**一加载就注册**：后台每处理完一个事件会重新看脚本在听什么，处理事件时加的监听从下一个事件起有效。3.1.0 和更早的版本里，后台的 `eventOnButton` 是空的，加载完之后才加的监听也收不到。
- 从网址加载的脚本（不超过 1500 字、里面有 `.js` 地址的「加载器」）只在页面上跑，而且要玩家开着「设置 → 更多 → 隐私与网络」里的「加载酒馆助手脚本库」。**官方工坊不收从网上加载代码的卡**，常见库（jQuery、Vue、Zod、MVU 等）除外。
- 投稿时代码会被扫一遍，列出它能做的事；「自己发送」「调用模型」「联网」「改写请求和回复」，和 4.0.0 起的「发送前改写请求」，这五项要各写一句理由（最多 300 字），不写投不了稿。
- **插件**可以用 `CicaTavern.transport.register` 在发给模型之前改请求、在回复存下之前改回复、回复断掉时补救。这样的脚本只在服务器上插件自己的沙盒里跑，卡和预设里写一样的代码不运行，见「插件的请求钩子」。4.0.1 起，决定每轮想起哪些记忆（`CicaTavern.memory.provideRecall`）和后台任务（`CicaTavern.background.register`）也是这样。一段脚本里写了其中一样，整段都不在页面上跑：按钮、面板放在另一段。
- 模型的原生思考在楼层的 `extra.reasoning` 里（4.0.1 起收到就存；以前要玩家开着「显示模型的思考过程」）。`SillyTavern.getContext().powerUserSettings.reasoning` 和 `getPresetManager('reasoning')` 只在页面上有，自定义的一对思考标签存进对话的预设（3.2.0 起），见「读模型的思考、推理格式」。
- 能调用哪些酒馆助手函数、页面和后台各支持哪些，看 [../api/tavern-helper.md](../api/tavern-helper.md)（从代码生成）。CicaTavern 自己的 `CicaTavern` 对象看 [../api/cicatavern.md](../api/cicatavern.md)。

## 脚本放在哪

| 谁的 | 放在哪 | 什么时候跑 | 关掉 |
| --- | --- | --- | --- |
| 角色卡 | 卡的 `data.extensions.tavern_helper.scripts` | 用这张卡的对话 | 卡片「⋯」→「卡片界面权限…」→「关掉脚本」（`#card-scripts-switch`） |
| 预设 | SillyTavern 预设 JSON 的 `extensions.tavern_helper.scripts`；CicaTavern 导出的预设在 `preset.helperScriptList` | 用这个预设的对话 | 「预设」窗口 →「酒馆助手脚本」里逐个开关 |
| 全局 | 酒馆助手「导出」的 .json（一个脚本、一个文件夹或一组），在「设置 → 写作 → 酒馆助手脚本」导入 | 所有对话 | 同一处逐个开关；导入后**默认关着** |
| 插件 | 插件文件的 `scripts`（见 [../tutorial/05-插件.md](../tutorial/05-插件.md)） | 所有对话，只能做插件声明过的事 | 「设置 → 更多 → 插件」 |

同一个事件的顺序和 SillyTavern 一样：先给全局脚本，再给预设的，最后给卡的。前面的脚本改过的变量和事件参数，后面的看到的是改过的。

卡里还认两种旧写法：`tavern_helper` 是 `[['scripts', [...]], ...]` 这样的成对数组；或者脚本放在 `extensions.TavernHelper_scripts`。脚本对象包在 `{ value: {...} }` 里的也拆得开。新写的卡用 `{ "scripts": [...] }`。

`tavern_helper.variables` 是酒馆助手的「角色变量」：`getVariables({ type: 'character' })` 从它开始（JSON 超过 20 万字的不用）。页面脚本和卡片界面改了它，整份存在**这台设备**的浏览器里，之后用存的那份；后台脚本只能读作者写在卡里的那份，读不到页面改过的，改了也不保存。3.1.0 和更早的版本不读它，从空开始。

## 脚本对象的字段

```json
{
  "type": "script",
  "id": "c0ffee00-0000-4000-8000-000000000001",
  "name": "气运骰",
  "enabled": true,
  "content": "eventOn(Mvu.events.VARIABLE_INITIALIZED, data => { … })",
  "info": "开局随机气运，按钮可重掷。",
  "button": { "enabled": true, "buttons": [{ "name": "重掷气运", "visible": true }] },
  "data": {}
}
```

| 字段 | CicaTavern 怎么用 |
| --- | --- |
| `type` | 写 `"script"`。`"folder"` 是文件夹，`scripts` 里装脚本，展开一层（文件夹里的文件夹不认）；文件夹 `enabled: false` 时里面的都不跑。 |
| `id` | 页面脚本的 `getScriptId()` 返回它（截到 80 字）；没写时用应用给的键。后台脚本的 `getScriptId()` 返回的是脚本名。 |
| `name` | 列表、按钮提示、错误日志里显示的名字，检查结果里截到 60 字。同一张卡里两个同名的脚本都会跑，各存各的：第二个起存的东西记在「名字#2」下。脚本变量按名字记，**改名就找不回原来存的**。 |
| `enabled` | `false` 的哪儿都不跑，「检查这张卡」里写「作者关着」。 |
| `content` | 代码，当 ES 模块执行。一张卡的后台脚本合计最多 400 万字，超出的不跑；一个页面脚本最多 800 万字。预设和全局脚本各最多 40 个、合计 800 万字。 |
| `info` | 作者说明。「检查这张卡」里显示前 160 字，「用对话重做」时向导也读它。 |
| `button.enabled` | `false` 时这个脚本的按钮都不显示（代码里写死的也不显示），脚本照跑。 |
| `button.buttons` | `[{ name, visible }]`。`visible: false` 的不显示。旧版放在脚本旁边的 `buttons` 也认。 |
| `data` | 脚本变量的初值：`getVariables({ type: 'script' })` 从它开始（JSON 超过 20 万字的不用）。3.1.0 和更早的版本里后台脚本不读它，从空开始。 |

## CicaTavern 怎么给脚本分类

导入时读每个脚本的代码（不运行），按顺序判断：

| 分类 | 怎么认出来 | 在 CicaTavern 里 |
| --- | --- | --- |
| MVU 框架 | 代码里有 `MagVarUpdate` 的地址，或者是带「重新处理变量」按钮的加载器 | 不跑，MVU 已内置（见 [./mvu.md](./mvu.md)） |
| 变量规则 | 代码里有 `registerMvuSchema` | 规则读进后台，每轮检查变量；同时画页面、听事件的（整张卡就是一套程序）也在页面上跑；登记了斜杠命令的也是（4.0.0 起） |
| 网上的变量规则 | 加载器，名字或地址里有 zod、schema、变量结构 | 读不到，范围和默认值不生效 |
| 自动更新工具 | 加载器，地址里有「自动更新角色卡」「自动更新世界书」 | 不跑，出新版要重新导入 |
| 设置小工具 | 加载器，地址里有「世界书强制」「自动开启角色卡局部正则」「删除角色卡时删除绑定」 | 不跑，这里用不上 |
| 插件专用的 | 不是加载器；代码里调用了 `CicaTavern.transport.register`，或者 4.0.1 起的 `CicaTavern.memory.provideRecall`、`CicaTavern.background.register`（注释和字符串里的不算） | 插件里的在服务器上插件自己的沙盒里跑；卡、预设、全局脚本里的哪儿都不跑 |
| 跟着变量的后台脚本 | 不是加载器；代码里有 `Mvu.events` 或 `mag_variable_`、`mag_command_parsed`、`mag_before_message_update`；**而且**不碰页面 | 后台沙箱里跑；又登记了斜杠命令的，4.0.0 起在页面上另跑一份，只管命令（见「自己的斜杠命令」）；插件里用了 `CicaTavern.compaction` 的也是，页面那份只管写剧情存档（4.0.1 起） |
| 其余 | 上面都不是 | 打开对话时在页面上跑 |

「加载器」指：代码不超过 1500 字，里面有一个以 `.js` 或 `.mjs` 结尾的 http(s) 地址。加载器永远不进后台。

「碰页面」指代码里出现下面任何一种（照字面找，注释、字符串里的也算）：

- `parent.document`、`top.document`，或 `window.parent`、`window.top`（后面紧跟 `.SillyTavern`、`.TavernHelper`、`.Mvu` 的除外）；
- `document.querySelector`、`document.getElementById` 这一类、`document.createElement`、`document.body`、`document.head`、`document.documentElement`、`document.addEventListener`；
- `.showModal(`、`$('…`、`jQuery('…`。

只听 `tavern_events.MESSAGE_RECEIVED` 这类 SillyTavern 事件、不听 MVU 事件的脚本，也在页面上跑。

## 跟着变量的后台脚本

在后台服务的 QuickJS 沙箱里跑，电脑、手机、视觉小说里一样，不用开着页面。每张卡一个沙箱，每个脚本一个独立的上下文（各有各的全局变量，和 SillyTavern 里一个脚本一个框架一样）。

### 什么时候触发

| 时机 | 事件（按顺序） | 参数 |
| --- | --- | --- |
| 新开对话 | `Mvu.events.VARIABLE_INITIALIZED` | `[data, 0]` |
| 玩家发出消息、开始拼这一轮 | `MESSAGE_SENT`、`GENERATION_STARTED`、`GENERATION_AFTER_COMMANDS` | `[楼号]`、`['normal', {}, false]` |
| 每条回复的变量更新 | `VARIABLE_UPDATE_STARTED` → `COMMAND_PARSED` → `VARIABLE_UPDATE_ENDED` → `BEFORE_MESSAGE_UPDATE` | `[data, false]`、`[data, 命令列表, 回复原文]`、`[data, 更新前的 data]`、`[{ variables, message_content }]` |
| 新回复写完（重填不算） | `MESSAGE_RECEIVED`、`GENERATION_ENDED` | `[楼号, 'normal']`、`[楼号]` |
| 编辑、删除、切换回复 | `MESSAGE_EDITED`、`MESSAGE_DELETED`、`MESSAGE_SWIPED` | `[楼号]` |
| 卡片界面发出卡自己的事件、按下脚本按钮 | 事件名本身（按钮就是按钮名） | 界面给的参数；按钮没有参数 |

- `data` 是 MVU 的样子：`{ stat_data, display_data, delta_data, initialized_lorebooks }`，直接改它就改了这一楼的变量。
- `COMMAND_PARSED` 里改命令列表（删掉、改写、加上）就改了这一轮实际执行的更新命令；没动的命令照原样执行。
- SillyTavern 组装请求时的事件：4.0.0 起，卡、预设和全局的**页面脚本**能收到 `CHAT_COMPLETION_PROMPT_READY`、`GENERATE_AFTER_DATA`、`CHAT_COMPLETION_SETTINGS_READY`，玩家第一次发送时允许以后，就能改每次发出的请求；后台脚本收不到，更早的版本里也不会触发。`WORLDINFO_SCAN_DONE` 这类仍然不会发生。插件要改发给模型的请求，用下面的请求钩子（`transport`）。每个事件会不会触发、什么时候、参数、页面和后台各发不发，见 [../api/tavern-helper.md](../api/tavern-helper.md) 的事件表。

### 能做什么

- 读写变量：`message`（只能写最新一楼）、`chat`（这个对话）、`global`（全局，和 `{{getglobalvar}}` 是同一份）、`script`（脚本自己的，按对话存）。`character` 读到的是作者写在卡里的那份，`preset` 读出来是空的，这两种写了都不存。
- `Mvu.getMvuData`、`Mvu.replaceMvuData`、`Mvu.getMvuVariable`、`Mvu.setMvuVariable`、`Mvu.parseMessage`。
- 读最近 40 楼的正文，最新 6 楼带变量。`SillyTavern.chat`、`SillyTavern.getContext().chat` 和页面上一样按楼号放：`chat[id]` 就是第 `id` 楼，40 楼以前的位置是空的；删掉的楼不算楼号。`setChatMessages` 只会改最新一楼的 `data`；`createChatMessages` 会报错（「这里不能新建聊天消息」）。
- 只对这个对话开关、改写世界书条目和正则（不改世界书本身）。4.0.0 起也能新建只属于这个对话的世界书：`createWorldbook`，或者 `getOrCreateChatWorldbook`（已经绑了对话世界书就返回那一本，没有才新建）。`setChatLorebook` 把这个对话已经在用的一本绑成对话世界书，别的书会报错。以前 `createWorldbook` 在后台什么也不做，返回 `false`。
- `injectPrompts` 注入提示词（在玩家发出消息、开始拼这一轮的那三个事件里注入的这一轮就用上，别的时候注入的从下一轮起；带 `{ once: true }` 的也一样，正在写回复时注入的留给下一轮，4.0.0 起），`registerMacroLike` 加自己的宏（两种写法都行，见下文「自己的宏」），`triggerSlash` 跑斜杠命令（`/send`、`/trigger` 这类要在页面上做的跳过，提示一句「在这里不运行」），`playAudio` 放背景音乐，`toastr` 的提示在这一轮写完后显示给玩家。
- 全局有 `_`（lodash 的常用部分）、`z`（Zod 的常用部分）、`structuredClone`、`Intl` 这些。

### 限制

| 项 | 数 |
| --- | --- |
| 加载一个脚本 | 最多 20 秒 |
| 每个脚本处理一次事件 | 最多 20 秒 |
| 沙箱内存 | 256 MB |
| 调用模型 | 要玩家允许；每张卡每分钟 6 次，一次事件里 3 次 |
| 一个对话里后台脚本存的东西（所有脚本的 localStorage 和脚本变量合计） | 约 20 万字，超了这次不存，记进错误日志 |
| 同时保温的沙箱 | 3 个；空闲 5 分钟关掉 |

- 超时、内存超限或加载失败的脚本这次运行里不再跑（沙箱关掉重开、或脚本改过之后才再跑），别的脚本照常。监听函数里抛的错记进错误日志，这个脚本下次事件照跑。
- 没有网络：`fetch` 直接报「联网在这里不运行」（插件要在服务器上联网，用 4.0.1 起的后台任务）。从网上 `import` 的脚本加载失败（地址里是 zod、lodash、MVU 的除外，换成内置的那份）。
- 定时器走沙箱自己的钟：一次事件里推迟 3 秒以内的 `setTimeout` 在事件结束前跑完，更远的不跑；`setInterval` 不跑。
- `$(fn)` 会立刻执行 `fn`，别的 jQuery 写法都是空操作。`console.error` 记进错误日志，`console.log` 丢掉。
- 大脚本要算一会儿：带 Zod 和 lodash 打包的变量守卫每轮约 3 秒，变量会晚一点出来。

### 一个能在后台跑的例子

```js
// 只用 MVU 事件和数据处理，不碰页面：CicaTavern 把它放进后台沙箱。
// 卡里还要有 MVU 框架脚本（SillyTavern 里靠它发这些事件；CicaTavern 不跑它，自己发）。
eventOn(Mvu.events.VARIABLE_INITIALIZED, data => {
  _.set(data, 'stat_data.主角.气运', _.random(1, 10))
})

// 每轮更新后把生命钳在 0 到 100
eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, data => {
  const hp = Number(_.get(data, 'stat_data.主角.生命')) || 0
  _.set(data, 'stat_data.主角.生命', Math.max(0, Math.min(100, hp)))
})

// 按钮：名字写进 button.buttons，代码用 eventOn(getButtonEvent(…)) 听
eventOn(getButtonEvent('重掷气运'), async () => {
  const data = Mvu.getMvuData({ type: 'message', message_id: 'latest' })
  _.set(data, 'stat_data.主角.气运', _.random(1, 10))
  await Mvu.replaceMvuData(data, { type: 'message', message_id: 'latest' })
})
```

脚本对象里写 `"button": { "enabled": true, "buttons": [{ "name": "重掷气运", "visible": true }] }`。后台脚本的按钮按下后，改了的变量马上显示。

## 页面上的脚本

不进后台的脚本，打开对话约 0.8 秒后在页面上启动（和 SillyTavern 一样），一直跑到换对话。用的是和卡片界面一样的酒馆助手兼容层。

- **同一张卡的页面脚本在同一个隔离框架里**（同一个预设的也是）：像在 SillyTavern 里一样看得见彼此的全局变量、事件和画出来的界面，库只加载一次。每个全局脚本各在各的框架里。卡、预设、全局脚本之间，以及它们和应用本身之间，互相隔离。
- **找酒馆的窗口**：写 `window.parent.TavernHelper`、`window.parent.SillyTavern`，每一版都行。写成 `window.top` 的 4.0.1 起也行；更早的版本会报 `Blocked a frame with origin "null"`。用 `<script src>`、`import` 从网址加载的文件里，以及 `const { top } = window`、`window[名字]` 这样取的，`window.top` 仍然不行，用 `window.parent`。直接写函数名（`getWorldbook(…)`）最稳。
- 脚本往「SillyTavern 页面」上画的东西（悬浮面板、外置状态栏）放进右下角的小窗，不挡正文；视觉小说里在文字框上方。玩家可以「放大」「收起」、拖动、调大小，收起后屏幕边上留一条小标签。
- 脚本画出铺满整个窗口、又能点的界面（全屏 Galgame、全屏菜单、SillyTavern 的弹窗）时，这个界面自动盖住整个应用；脚本关掉它就缩回小窗。悬浮球、贴边面板这类留在小窗里（`#card-script-fullscreen`）。按 Esc（安卓返回键）先交给脚本。
- 4.0.1 起，画面可以铺在 SillyTavern 顶栏和输入框之间：脚本找 `#top-bar`、`#top-settings-holder`、`#form_sheld`、`#send_form` 都找得到，量它们的位置（`getBoundingClientRect()`）来摆画面就行。这样的画面盖住应用，下面露出应用自己的输入框，玩家照常打字。只是占位的：往里面加按钮、改它的样式，玩家看不到。
- 一个脚本启动时出错，提示一次是哪个脚本（报错太长的截短），完整的报错连同第几行和调用栈记进「错误日志」；别的脚本照常。
- 打包好的脚本要的 jQuery、lodash、Vue、VueRouter 总会先载好；Zod、YAML、jQuery UI、Font Awesome、Tailwind 在代码里看得出用到时载入。3.2.2 起，前六个随应用带着，不用联网；jQuery UI、Font Awesome、Tailwind 仍从公共 CDN 来（更早的版本全从 CDN 来）。都要开着「加载酒馆助手脚本库」。
- 找 SillyTavern 聊天楼层（`#chat .mes .mes_text`）的脚本能找到一份排好的最近 100 楼原文，见 `#card-ui-chat-page`。
- 3.2.0 起，开场白或显示正则画出的卡面本身没有脚本，卡自己的页面脚本又在找里面的特有标记时，脚本能在那一楼找到卡面的副本。比如卡面写 `<button data-inn-menu>菜单</button>`，脚本找 `[data-inn-menu]`。点击、输入和按键会传给副本，脚本改完的样子会显示回原处。预设、全局脚本和插件拿不到这份副本。见 `#card-ui-face-takeover`。
- 用不了的：改 SillyTavern 自己的菜单、设置页、提示词管理页面；直接调用 SillyTavern 后台接口；让模型自动调用脚本的工具（function calling）；拦截网络请求；装 SillyTavern 的扩展。用到这些的那一步失败，其余照常。`SillyTavern.getContext()` 里的 `registerFunctionTool`、`ToolManager` 4.0.0 起能登记工具，但应用不会自动交给模型，也不替你执行。3.x 里还不能切换、新建、删除预设，不能新建或修改角色卡和人设，不能删世界书、改世界书的绑定。
- **4.0.0 起，玩家的预设、人设、角色卡、世界书都能新建、修改、删除**：酒馆助手的 `createPreset`、`loadPreset`、`createPersona`、`createCharacter`、`updateCharacterWith`、`rebindGlobalWorldbooks`、`importRawCharacter` 这些照原样写就行，参数和返回值一样；也可以用 `CicaTavern.presets`、`personas`、`characters`、`books`（按编号）。不问玩家，改完应用提示一条，玩家能撤销，删掉的在回收站里。常见的写法 `createWorldbook` → `createCharacter({ worldbook })` → `rebindGlobalWorldbooks` 能用：只属于这段对话的书，绑到卡上或设成全局时存进玩家的世界书库。要在旧版里也不出错，先看 `CicaTavern.has?.('presets.list')`，或者接住错误。4.0.1 起 SillyTavern 自己的 `getPresetManager()`、`saveWorldInfo`、`writeExtensionField` 也能用，见 [./st-compat.md](./st-compat.md)。
- 和酒馆不一样的：`loadPreset` 只换当前对话的预设，立刻返回 `true`（没有这个名字是 `false`），真正换好之前 `getPreset` 会报错；`getPersona`、`getCharacter` 返回 Promise；`replacePreset` 没列进去的条目还留着；`deleteCharacter` 不删对话。上一条里新建、修改、删除的这些函数，写在后台脚本里（听 MVU 事件、不碰页面的那种）用不了，要放在页面脚本里；`createWorldbook` 除外。
- 4.0.1 起，`formatAsTavernRegexedString`、`getTavernRegexes`、`getAudioList`、`getAudioSettings`、`getCurrentAudio`、`stopGenerationById`、`stopAllGeneration` 和酒馆助手一样当场给结果，可以直接接着用。更早的版本返回 Promise，要写 `await`；要兼顾两边就一律写 `await`，别用 `.then`。代码要在界面或脚本里直接写着这些名字才认得出；全从网上载入、消息里的界面又没写名字、正则又多的，还是返回 Promise。
- 世界书函数 4.0.0 起有两处和以前不同，后台脚本里也一样。用 `createWorldbookEntries`、`replaceWorldbook` 新建的条目，没写 `strategy.type` 又没写关键词的算常驻，每轮都发给模型（以前永远不触发）；只想存数据就写 `enabled: false`。`createLorebookEntries` 这类老函数照旧。卡没有自带世界书时，`getCharWorldbookNames('current').primary` 是第一本挂着的（以前是 `null`，那本在 `additional` 里）。
- 改请求的事件（`CHAT_COMPLETION_PROMPT_READY`、`GENERATE_AFTER_DATA`、`CHAT_COMPLETION_SETTINGS_READY`，4.0.0 起）排在插件的请求钩子之后，只管供应商模型写的故事。直接改收到的对象；最后只用 `messages`、`tools`、`tool_choice`、`stream`，别的参数改了不起作用。每个框架（同一张卡或同一个预设的脚本共用一个）最多 4 秒，全部合计 10 秒，超时或格式不对就照原样发，记进「错误日志」。这一轮不能带工具时，加了 `tools` 的改动整个不用，所以在事件里先看 `SillyTavern.getContext().ToolManager.isToolCallingSupported()`（`ToolManager` 不是全局变量），别把正文挪进工具里。只改这一次发出去的，不写回聊天记录。插件听这些事件没有用。
- 页面上的 `GENERATION_ENDED` 4.0.0 起和 `GENERATION_STARTED` 成对：没写成、被停止时也发，参数是当前最后一楼的编号，不代表来了新回复；玩家点停止时，后面还有一个 `GENERATION_STOPPED`。要等新回复的，听 `MESSAGE_RECEIVED`。更早的版本只在收到回复时发。后台脚本不变：`GENERATION_ENDED` 仍然只在有新回复时收到，没有 `GENERATION_STOPPED`。
- 4.0.0 起 `CicaTavern` 对象多了几组，卡、预设、全局脚本和插件都能用：`ui`（消息菜单、消息下的标注、输入框、对话框、提示、主题）、`events`（生成和楼层的变化）、`model.generate`（能选辅助模型）、`chat.addVersion`（给最新回复加一个版本，原来那版还在）。改正文优先用 `addVersion`，别用 `setChatMessage` 盖掉原文。插件还能用 `scriptWindow` 打开、收起自己的脚本窗。要兼顾旧版，先看 `CicaTavern.has?.('ui.menu.add')`。写法见 [../api/cicatavern.md](../api/cicatavern.md)。
- 同步的 `getPreset` 只能读**这个对话正在用的预设**，别的用 `updatePresetWith(name, …)` 读和改。3.2.0 起 `getPreset()` 还给 `uses`（哪些条目是压缩要求、记忆要求）；用 `replacePreset`、`updatePresetWith` 改不了它，要在预设窗口里改，4.0.1 起也能用 `getPresetManager()` 的 `savePreset` 写。

### 按钮

- 按钮在输入框上方。按下后，脚本这时画的界面在居中的大窗口里显示；没收起的小窗照常。
- 按钮名的来源：脚本设置 `button.buttons` 里的排前面，再加代码里 `replaceScriptButtons([...])`、`appendInexistentScriptButtons([...])` 的参数里**直接写在引号里的** `name`（前面带不带脚本 id 都行）。存在变量里、拼出来的名字不认；`visible: false` 的不显示；同名的只出一个。
- 代码只读前 40 万字、最多 50 处这样的调用。
- 运行中调用 `replaceScriptButtons`、`updateScriptButtonsWith` 不起作用，`getScriptButtons()` 返回空列表：按钮一开始就要定好。
- 按钮名按原样保留，最多 40 个字（超出的截掉，那样脚本用全名就收不到了）。按钮上最多显示 30 个字，连着的空格显示成一个。按下发出的事件名就是按钮名，`getButtonEvent('名字')` 返回的就是 `'名字'`。
- 每个脚本最多显示 6 个按钮。两个脚本有同名按钮时，按哪个只有那个脚本收到。预设和全局脚本的按钮是虚线框。

### 脚本变量和 localStorage

| 存什么 | 页面脚本 | 后台脚本 |
| --- | --- | --- |
| `localStorage` | 和这张卡的卡片界面共用一份，存在应用的数据文件夹里，换浏览器、用手机都在；整张卡合计约 50 万字，超了 `setItem` 当场抛 `QuotaExceededError` | 按对话存，跟着对话走；`sessionStorage` 是同一份 |
| 脚本变量 `getVariables({ type: 'script' })` | 从 `data` 开始，改了存在**这台设备**的浏览器里，每个脚本各存各的 | 从 `data` 开始，按对话存 |
| 上限 | 见左 | 一个对话里所有后台脚本合计约 20 万字 |

设置类的东西（玩家选的选项）放 `localStorage` 或脚本变量；跟剧情走的东西放对话变量或 MVU 变量。卡、预设删掉时它们存的 `localStorage` 一起删。

玩家开着多端同步时，4.0.1 起 `localStorage` 不再问玩家用哪边的：两台改的是不同的键就合到一起，有一个键两边都改过就整份用较新的。互不相干的东西分开放在几个键里，别全塞进一个大 JSON。

用浏览器数据库（IndexedDB，比如 Dexie）存的，由应用按卡保存。

## 自己的斜杠命令

4.0.0 起，卡、预设、插件的脚本登记的斜杠命令真的能用：玩家在输入框里打「/名字」，或者脚本用 `triggerSlash` 调，都交给登记它的那个脚本执行，返回的文字进管道。打 / 时会列出来，写着是哪张卡的。命令在页面上跑。一段脚本既有改变量的 MVU 监听、又登记命令（不碰页面），两边各跑一份：后台沙箱那份照常处理事件、改变量，页面那份只管命令。**两份不共用脚本里的变量**，命令要用的状态从对话变量里读。

两边都能用的写法（SillyTavern 自己的接口）：

```js
const { SlashCommandParser, SlashCommand, SlashCommandArgument, SlashCommandNamedArgument, ARGUMENT_TYPE } = SillyTavern.getContext()
SlashCommandParser.addCommandObject(SlashCommand.fromProps({
  name: 'weather',
  aliases: ['天气'],
  callback: async (args, value) => `${value}：${args.day ?? '今天'}有雨`,   // 返回字符串，只交给 | 后面的命令
  namedArgumentList: [SlashCommandNamedArgument.fromProps({ name: 'day', description: '哪一天', typeList: [ARGUMENT_TYPE.STRING] })],
  unnamedArgumentList: [new SlashCommandArgument('地方', [ARGUMENT_TYPE.STRING])],
  helpString: '查一个地方的天气',
}))
```

- 返回的字玩家看不到：在回调里用 `toastr.info(…)` 说一声，或者写成 `/weather 京城 | /echo {{pipe}}`。
- 旧的 `registerSlashCommand(name, callback, aliases, helpString)`、`executeSlashCommandsWithOptions(text)` 也有。`acceptsMultiple` 的参数是数组，`splitUnnamedArgument` 照拆，闭包是 `{ rawText, execute() }`。
- 没有的：`_scope`、`_abortController` 这类内部参数，按参数补全候选值，`import` SillyTavern 自己的脚本文件。
- 自带命令（`/send`、`/hide`、`/gen`……）的名字不能用，别人先登记的也不能用：不报错，写进控制台和错误日志。
- 只给 CicaTavern 写时用 `CicaTavern.commands.register({ name, help, aliases, args, run })`，名字用不了会以 `error.code` 告诉你，见 [../api/cicatavern.md](../api/cicatavern.md)。

## 自己的宏：`registerMacroLike`

脚本注册的宏在每轮发给模型的消息里展开（不进固定前缀，不改历史）。两种写法：

- **声明的写法**（3.2.0 起）：`registerMacroLike({ name: '天气', text: '下雨' })` 把 `{{天气}}` 换成那段文字；`registerMacroLike({ name: '心情', replace: 'stat_data.心情' })` 换成那个变量的值（按 `{{getvar}}` 的读法：先找对话变量，再找 `stat_data` 下的状态；对象写成 JSON）。名字不分大小写，不能有 `{`、`}`、`:`，最多 40 个字；文字最多 2000 字。返回 `{ unregister }`，也可以 `unregisterMacroLike('天气')` 按名字撤。
  - 后台脚本：和函数写法一样，每轮展开，变量取这一轮的。
  - 页面上的脚本：宏记在这段对话上（按脚本记，一个对话最多 50 个），玩家没开页面时（比如在别的设备上接着玩）也展开。注册它的脚本关掉、卡的脚本关掉、脚本没了，之后就不展开，下一轮从对话上清掉。同样的再注册一次什么也不改，每次打开对话都注册一遍没关系。插件的脚本要声明 `inject`。
- **函数的写法**：`registerMacroLike(/<天气>/g, (context, match) => '下雨')`。后台脚本里每轮展开（`context.role` 是 `user` 或 `assistant`）；页面上的脚本只在页面开着时、它自己的 `substitudeMacros` 里展开，发给模型的消息里不展开。「检查这张卡」会对这样的页面脚本说一句。要页面不开也生效，改成声明的写法。

## 读模型的思考、推理格式

### 楼层里的思考：`extra.reasoning`

模型用自己的思考（接口单独回的那部分，不是正文里的 `<think>`）想过再写的回复，思考存在这一楼上，脚本这样读：

- `getChatMessages(...)[i].extra.reasoning`
- `SillyTavern.chat[i].extra.reasoning`、`SillyTavern.getContext().chat[i].extra.reasoning`

页面脚本、卡片界面、后台脚本都有。没有思考的楼层，`extra` 是 `{}`（后台脚本里没有思考的楼层也是 `{}`）。

什么时候有：

- 4.0.1 起，模型发来了思考就有，不看玩家的「设置 → 模型 → 显示模型的思考过程」（它只管显示，和向 Gemini、OpenAI 要不要思考摘要）。4.0.0 和更早的版本，玩家开着它才存。
- 4.0.1 起，模型只写了思考、正文完全是空的，这一楼也留着：页面脚本和卡片界面照常收到 `MESSAGE_RECEIVED`，这一楼的 `message` 是空字符串，`extra.reasoning` 是思考全文。SillyTavern 里「正文为空时从思考里捞正文」的写法能直接用：`await setChatMessages([{ message_id, message: 正文 }])`。放进去的正文当成这一轮的回复来算：变量更新块、骰子、经营和正文里的模板都从上一条回复的状态算起，只算一次；然后再发一次 `MESSAGE_RECEIVED`，不发 `MESSAGE_EDITED`。同时给了 `data` 的，先放正文，再写你给的变量。插件用 `chat.addVersion` 给这一楼加版本，效果一样。
- 后台脚本不能改正文。这样的一楼，它在正文放进来时才收到变量更新那几个事件和 `MESSAGE_RECEIVED`，只收到一次。
- 4.0.0 和更早的版本，正文为空的这一轮报「没有返回正文」，不存这一楼，也不发 `MESSAGE_RECEIVED`。
- 刚写完的这条新回复也带着思考：页面脚本和卡片界面在 `MESSAGE_RECEIVED` 发出之前就能读到；后台脚本在变量更新那几个事件和 `MESSAGE_RECEIVED` 里，最新一楼就是这条回复，也带着。

### 推理格式：`powerUserSettings.reasoning`、`getPresetManager('reasoning')`

SillyTavern 的「推理格式」（自动解析 `<think>`）在 CicaTavern 里不用设：回复里的 `<think>`、`<thinking>`、`<思考>` 这一类标签本来就自动认成思考，折叠起来，不进剧情存档。但标签还在回复正文里，会跟着聊天记录发回给模型，发不发回取决于预设的正则（预设用正则删掉它们才不发回）。模型原生的思考（`extra.reasoning`）不在正文里，从不发回。给脚本看的设置照这个样子写（`web/compat.js`），只在页面脚本和卡片界面里有，后台脚本里没有：

- `SillyTavern.getContext().powerUserSettings.reasoning`（也可以直接写 `SillyTavern.powerUserSettings.reasoning`）：`auto_parse` 是 `true`，`prefix` 是 `<think>` 换行，`suffix` 是换行 `</think>`，`add_to_prompts` 是 `true`（正文里的思考标签会随历史发回，除非预设正则删掉）。查「推理格式开没开」的脚本会看到已经开着。
- `SillyTavern.getContext().getPresetManager('reasoning')`：一个推理格式管理器。`getPresetManager` 挂在 `SillyTavern` 上，不是全局函数。它有 `savePreset(name, template)`、`getSelectedPresetName()`、`getPresetList()`、`getAllPresets()`、`findPreset(name)`、`selectPreset(name)`。
- `savePreset` 的 `template.prefix`、`template.suffix` 是应用认得的那一类标签（前后同名，比如 `<thinking>` 和 `</thinking>`）时收下，上面的设置跟着改。
- 自己起名的一对字面标签（`<dream>` 和 `</dream>`，前后同名，名字只用字母、数字、`_`、`-`，最多 40 个字）：存进对话正在用的预设（3.2.0 起），跟着预设导出导入，之后写的回复把这对标签里的内容当思考折叠，也不进剧情存档和配图读的正文；每条回复记着写它时的标签，预设换了、标签删了，已经写的照旧折叠。同名的套在里面按层数配对（`<dream>…<dream>…</dream>…</dream>` 整段都是思考）；开了没关的，从开标签到回复末尾都算思考。一个预设最多 3 个；应用自带的预设不存。存不进时 Promise 拒绝，说明原因。
- 别的写法（正则、前后名字不同、带属性的标签）不收：控制台说明原因，返回的 Promise 拒绝，设置不变。
- 管理器里的列表（`getPresetList()` 这些）只在这一次打开的页面里有；存进预设的标签在玩家的预设窗口里，能看能删。
- `getPresetManager()`、`getPresetManager('openai')` 4.0.1 起是玩家的预设，能读能存，见 [./st-compat.md](./st-compat.md) 的「用 SillyTavern 自己的接口改预设、世界书、卡」；以前是 `null`。别的（`'instruct'`、`'kobold'`…）返回 `null`。
- `saveSettings()`、`saveSettingsDebounced()` 可以调，什么都不做。

```js
// 设推理格式之前先看这里有没有、要不要设
async function ensureReasoning() {
  const st = window.SillyTavern?.getContext?.()
  if (st?.powerUserSettings?.reasoning?.auto_parse) return // CicaTavern 和设好了的 SillyTavern 都走这里：不用再设
  const manager = st?.getPresetManager?.('reasoning')
  try {
    await manager?.savePreset('思考', { prefix: '<think>', suffix: '</think>', separator: '' })
  } catch (error) {
    console.warn('推理格式没设上', error)
  }
}
ensureReasoning()
```

## 卡片界面里的脚本

开场白、回复里由卡的正则换出来的 HTML，和世界书 `@frame-ui` 条目里的界面代码，也是会运行的代码。它们在回复里的隔离小窗里跑，不在「酒馆助手脚本」的列表里，但用的是同一套酒馆助手兼容层，存的 `localStorage` 和这张卡的页面脚本是同一份。写法见 [../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md) 和 [./status-bar.md](./status-bar.md)。

- 第一次「自己发送输入框里的内容」「自己调用模型」「经 CicaTavern 连接的地址」时各问玩家一次，之后照玩家的选择（`#card-ui-permissions`）。4.0.0 起，要改请求的（听「页面上的脚本」里那三个事件的）在下一次发送前也问一次。在界面里点它的按钮发送算玩家自己发的，不用问。
- 调用模型：用这个对话的模型，一次只跑一个，每分钟最多 10 次（整个应用合计，不是每张卡各 10 次），对话正在生成时不能调用（`#card-ui-generate`）。这是 `generate`、`generateRaw` 的；4.0.0 起的 `CicaTavern.model.generate` 回复正在写时也能调，每张卡、每个插件各算各的：同时 2 次、每分钟 10 次。
- 4.1.0 起普通页面可用 `CicaTavern.model.quota()` 查本地额度（不发请求，不是供应商余额）。先确认 `queueSupported`，再用 `CicaTavern.model.generate({prompt, context:'none', queue:true, signal})` 等空位；准备阶段必须传本轮 signal，超时含等待。后台任务、独立悬浮页不支持排队。不要自己定时重发；先看[分批调用示例](../tutorial/05-插件.md#model-queue)。
- 卡的页面脚本和卡片界面用的是同一份「卡片界面权限」；预设的脚本按预设另外问，全局脚本按脚本另外问。
- 界面里自己再开 `<iframe>` 的，里外怎么互通、哪些平台还不行，见 [./st-compat.md](./st-compat.md) 的「界面里再开页面」。页面脚本画的界面里开的页面也一样。
- 卡片界面发出的卡自己的事件（`eventEmit('打开背包')`），后台脚本和页面脚本听了的都会收到。

## 从网址加载的脚本和库

两件事要分开：

1. **加载器脚本**：脚本本身只有一行 `import 'https://…/index.js'` 这样的。CicaTavern 不会预先去拉它，只知道名字、地址和作者说明，「检查这张卡」里写「从网址加载（主机名），内容不在卡里」。它只在页面上跑，要开着「加载酒馆助手脚本库」；关着时点它的按钮会提示先打开。
2. **常见库**：jQuery、lodash、Vue、Zod 这些由应用按需载入（3.2.2 起随应用带着，见「页面上的脚本」），同一个开关管。

投稿时，代码里用 `<script src>`、`import`、`import()`、`$.getScript` 加载的地址，除了常见库都算「从网上加载代码」，报 `remote-code`，官方工坊不收。不算的地址里要有这些名字之一：jquery、lodash、underscore、vue、vue-router、tailwind、fontawesome、bootstrap、gsap、animejs、chart.js、marked、katex、highlight、toastr、swiper、echarts、three.、pixi、howler、zod、yaml，MVU 的 `MagicalAstrogy/MagVarUpdate/` 和 `StageDog/tavern_resource/dist/util/mvu_zod`，或者是 `.css`。`$(…).load('https://…')`、`eval(await fetch(…))`、`new Function(await fetch(…))` 也算；3.2.2 起，把网上的网页取回来放进界面的（`fetch` 或 `$.get` 一个 `.html`，或者取回文字再写进 `innerHTML`）也算。

从工坊装的卡，界面和页面脚本只能连应用自己、库的主机（`testingcf.jsdelivr.net`、`cdn.jsdelivr.net`、`cdn.tailwindcss.com`）和投稿时扫出来的主机，别的被浏览器拦下。自己导入的卡没有这层限制。

## 能力怎么被认出来

投稿和「检查」时，应用把卡里所有会运行的代码（全部酒馆助手脚本，开着的关着的都算；带 HTML 的开场白；会换出 HTML 的正则；`@frame-ui` 条目；经营规则里卡自己的盘面 `board.replace`）连在一起读，照字面找函数名，列出能做的事：

| 能力 | 列成 | 认什么 |
| --- | --- | --- |
| `vars` | 读写这段故事的状态数值 | `getVariables`、`replaceVariables`、`insertOrAssignVariables`、`Mvu.`、`/setvar` 等 |
| `messages` | 读和修改最近的几条消息 | `getChatMessages`、`setChatMessages`、`createChatMessages`、`deleteChatMessages`、`CicaTavern.chat.addVersion`、往输入框写字 |
| `book` | 修改这段故事用的设定和正则 | `getWorldbook`、`replaceWorldbook`、`getLorebookEntries` 这一类，`getOrCreateChatWorldbook`，`replaceTavernRegexes` 等；4.0.1 起还有 `loadWorldInfo`、`saveWorldInfo` |
| `preset` | 会改预设（卡的） | `replacePreset`、`updatePresetWith`、`setPreset`、`createPreset`、`loadPreset` 等；4.0.1 起还有 `getPresetManager(`（只读也算，写死 `'reasoning'` 的不算） |
| `presets`、`personas`、`characters`、`books` | 新建、修改和删除玩家的预设、人设、角色卡、世界书（插件的） | `CicaTavern.presets` 这四组，和酒馆助手里做同样事的函数；4.0.1 起还有 SillyTavern 自己的 `getPresetManager(`（算 `presets`，`'reasoning'` 除外）、`writeExtensionField`（算 `characters`）、`loadWorldInfo` 和 `saveWorldInfo`（算 `books`） |
| `inject` | 给模型加额外的指示 | `injectPrompts`、`uninjectPrompts`、`registerMacroLike`、`unregisterMacroLike` |
| `audio` | 播放声音 | `playAudio`、`new Audio`、`<audio` 等 |
| `buttons` | 在输入框上方加按钮 | `replaceScriptButtons`、`getButtonEvent`、`eventOnButton` 等 |
| `send` | 自己替你发送消息 | `SillyTavern.sendMessage`、`/send`、`/trigger`、点 `#send_but`、`CicaTavern.spar`（试招除外）等 |
| `model` | 自己调用模型（每次都计费） | `generate(`、`generateRaw(`、`/gen`、`CicaTavern.model` |
| `net` | 连接网络 | `fetch(`、`XMLHttpRequest`、`WebSocket`、`$.ajax` 等 |
| `transport` | 改写发给模型的请求和收到的回复 | 插件脚本里调用 `CicaTavern.transport.register(`（只认完整名字，注释和字符串里的不算；卡和预设不算） |
| `request` | 在发送前读到并改写发给模型的请求（卡和预设的，4.0.0 起） | `CHAT_COMPLETION_PROMPT_READY`、`GENERATE_AFTER_DATA`、`CHAT_COMPLETION_SETTINGS_READY`，写成小写的事件名也算 |
| `remote` | 从网上加载代码运行 | 见上一节 |

- **照字面找，注释和字符串也算**：注释里写了 `fetch(` 就多列「连接网络」，自己的函数叫 `generate` 就多列「调用模型」。用不到的别写。
- 拼出来的函数名（`window['gen' + 'erate']`）认不出；写成 `TavernHelper['generate']` 的照样认。
- 联网的主机按代码里写出的完整地址算，常见库的主机不算。
- `send`、`model`、`net`、`transport` 和 4.0.0 起的 `request` 这五项，在投稿的「脚本」一步要各写一句为什么需要，不写报 `scripts-why-missing`，投不了稿。新版本多了能力或主机，玩家更新前会被问一次。
- 上表没有列全：插件另有读存档和记忆 `system`、读整段对话 `history`、写记忆簿 `memoryWrite`、决定每轮想起哪些记忆 `recall`、后台任务 `background`、替应用写剧情存档 `compact`（这三项 4.0.1 起，见「插件读剧情存档和记忆簿、收通知、朗读」）、操作游戏和经营 `game`、和别的插件互通 `plugins`，以及各种页面的能力。每项能力只限谁（`preset` 只算卡的，`request` 只算卡和预设的，`presets` 等四项、`transport` 和这一条里列的只算插件的）、第一次用时问不问玩家、从哪版起，见 [../api/tavern-helper.md](../api/tavern-helper.md) 的「需要声明的能力」。插件用到比 3.0.0 新的能力（比如 3.2.0 起的 `transport`），插件文件里要写 `requires.app`，`check` 不写会提醒。
- 3.2.1 起，插件写 `pages.overlay` 可以提供跨对话保留的悬浮窗，`requires.app` 至少写 `3.2.1`。导航摘要、切换对话、调用应用界面和整理资料是四项分开的能力。4.0.0 起，插件的脚本、面板、设置页和整页也能用它们（`requires.app` 写 `4.0.0`），以前只有悬浮页能用。悬浮页里没有消息正文，也没有酒馆助手的函数；4.0.0 起能用一部分普通框架接口，也能用 `CicaTavern.plugin.post` 和自己的脚本通信。见 [悬浮页示例](../tutorial/05-插件.md#overlay)。
- 审核的人会读代码，和写的理由对照（`scripts-present`）。

## 发送前等资料模型（4.1.0 起）

需要在玩家点击发送后等待资料、又不改聊天记录，选 [plugin-prepare](../templates/plugin-prepare)。把 `CicaTavern.sendPipeline.register` 放在插件常驻页面脚本里。先用 `CicaTavern.has?.('sendPipeline.register')` 检测。原生扩展用 `ctx.sendPipeline.register`，不是改掉玩家文字的 `ctx.beforeSend`。

- 普通发送只准备一次。按登记项询问权限，historyLimit 默认 12，0–50 条可见历史，0 只给输入。用 reportProgress(1, 3) 报数字进度。
- 额外问模型先说明费用、发送内容和模型选择。用 model.list 看 ready，model.budget 看本地上限；模型提供方的实际限制未知。用 model.generate 时传本轮 signal 和 context: 'none'，历史和输入各传一次。跳过或取消会中止关联请求；截断、空结果返回 null。返回 { context: 临时资料 } 只作用于本轮。
- 要改最终请求才用 transport，它的短时沙盒不能等待模型；要在页面关掉后定时整理才用 background。三者写在不同脚本里。[完整示例](../tutorial/05-插件.md#prepare)。

## 插件的请求钩子

只有**插件**能用。脚本里调用了 `CicaTavern.transport.register(...)`，应用就把这段脚本单独分一类：只在服务器上这个插件自己的沙盒里跑，不在页面上跑，也不跟 MVU 事件跑。卡和预设里写一样的代码，哪儿都不运行。按钮、面板放在插件的另一段脚本里。

```js
CicaTavern.transport.register({
  priority: 100,                       // 小的先跑，默认 100
  beforeRequest(ctx) { return null },  // 发给模型之前
  afterResponse(ctx) { return null },  // 存进对话之前
  onInterrupted(ctx) { return { action: 'none' } },  // 回复断掉时
})
```

- **玩家同意**：能力表里叫「改写发给模型的请求和收到的回复」（`transport`）。每台酒馆（运行它的那台电脑或手机，连到它的页面共用）第一次发送前问玩家一次，回答不随多端同步；插件关掉、卸载或改成不允许，下一轮就不调。更新插件不重新问；重新安装、被多端同步删掉又带回来才重新问。
- **沙盒里有什么**：`register`、什么都不打印的 `console`、`CicaTavern.has` 和 `apiVersion`（4.0.0 起）、`CicaTavern.memory.provideRecall`（4.0.1 起），和 `ctx` 上两个只读函数：`ctx.getStorage(key)` 读插件 `localStorage` 的当前快照，`ctx.getChatStorage(key)` 读这段对话的分批存储，没有就是 `null`。每轮开始读一次。没有 Key、地址、请求头、网络、文件，不能 `import`，没有酒馆助手的函数。3.2.1 起，每个插件在每段对话里各用一个沙盒。两段对话同时生成时，各自用到这一轮结束。同一段对话的下一轮可能复用沙盒，也可能重新加载脚本。要保留的数据请写进存储。
- **时限**：每个钩子每次 1500 毫秒，一轮所有插件合计 3000 毫秒，到点打断；脚本加载（跑一遍顶层代码）也算在这 3000 毫秒里，顶层只放 `register`；4.0.1 起，挑记忆的 `provideRecall` 用的时间也算在里面。抛错、超时、返回的格式不对，这次跳过这个插件，用它之前那一份接着走，记进「错误日志」。返回值要能转成 JSON。4.0.0 起，玩家在「设置 → 更多 → 插件」展开这个插件点「最近运行」，能看到上一轮每次调用用了多久、有没有起作用，也能复制给你。
- **只管故事的每一轮**：发出、继续生成、自动续写、补救。压缩、长期记忆整理、插件自己的 `generate` 不经过。只适用于支持这个能力的接口（能发消息列表的那几种）。
- **`beforeRequest(ctx)`**：拿到 `{ meta, system, messages, options }`（`meta` 有 `chatId`、`turnKind`、`attempt`、`providerApi`、`modelId`、`stream`、`hasExternalTools`、`isContinue`、`rescueContext`；`options` 有 `stream`、`maxTokens`、`thinkingOff`、`effort`）。返回 `{ system, messages, tools, toolChoice, options, streamReplaceRules, preserveTags }` 里要改的。`messages` 只能是合法角色，普通消息要有 `content`（字符串，或 `text` 片段加应用原来给的别的片段），`tool` 的结果要对应前面的调用，最长原来的 2 倍加 20 万字，不合格当没改。应用文件工具的结果插件看到的是占位，模型照样收到真的；原样留下的消息照应用原来的那条发（签名、调用 ID、缓存标记都在）。`options` 只认 `stream`、`thinkingOff`、`effort`。多个插件依次传。4.0.0 起，玩家发了图片的消息多一个 `pictures: [{ id }]`（`id` 只在这一次请求里有效，看不到图片内容）：用 `{ ...message, content }` 改文字，图跟着走；没写 `pictures` 的，应用尽量按位置或文字补回；要去掉图写 `pictures: []`；编一个 `id` 或放到不是 `user` 的消息上，这一次不算。
- **只改这一次发出去的那一份**，不写回聊天记录。重新生成时钩子再跑，结果只由输入决定才稳定。改了 `system` 或历史，提示词缓存会用不上，更贵。
- **`tools`**：这一轮有应用自带的工具（直连对话的文件工具、联网搜索、应用帮助）时不用；接口没有原生工具调用时也不用；模型拒绝时这一轮不带它们重发。模型只回了调用、没写正文时，不当空回复，把 `calls` 交给 `afterResponse`：有插件给了正文就照常存下，都没给就报「模型只返回了工具调用，插件没有给出正文」。
- **`streamReplaceRules: [[from, to], …]`**：只做字面替换，最长的先，跨分片也换；`preserveTags` 里的标签（从 `<名字` 到对应的 `</名字`，嵌套的要先闭合；`<名字 … />` 只保护它自己）里面不换，规则也不跨过标签开头。最多 1000 条，`from` 128 字、`to` 1024 字、合计 20 万字，标签 50 个；空的 `from` 丢掉，重复的以后一条为准，超了截掉。替换后超过原文 4 倍或 100 万字的那条回复不替换。屏幕上的和存下的用同一套实现；供应商最后存的和流式发来的不同时，页面按存下的重新显示。直连对话里，文件工具的调用只从模型原文里认，替换出来的不算。
- **`afterResponse(ctx)`**：拿到 `{ meta, text, calls, reasoning, stopReason }`，整轮写完（自动续写、补救拼完）、存下之前。`text` 是要存的整段，继续生成时前面原有的也在（`meta.isContinue`）；`calls` 是最后一段的插件工具调用。返回新的整段正文，或 `null` 保持原样。4.0.1 起，模型只写了思考、没写正文时也会调：`text` 是空字符串，`reasoning` 是思考全文；返回了正文就是普通的一轮，没返回就留着这一楼，等玩家自己从思考里取。
- **`onInterrupted(ctx)`**：回复 `dropped`（流断了）、`halfway`（停在半句）、`empty`（空回复）、`error`（连接断开、超时、5xx）时调，拿到 `{ meta, kind, stopReason, partialText, errorType, errorMessage, providerStatus }`：`errorType` 是 `empty`、`timeout`、`server`（5xx）、`network` 之一，`errorMessage` 是应用写的一句说明，不是供应商的原始报错（那个只进本机错误日志）。返回 `{ action: 'continue', nudge? }` 从 `partialText` 接着写，`{ action: 'retry' }` 重发，都可以带 `rescueContext`（能转成 JSON，最多 16 KB），下一次 `beforeRequest` 的 `meta.rescueContext` 就是它、`meta.attempt` 加 1。每轮最多 2 次，几个插件取 `priority` 最小、给出不是 `none` 的那个。模型的内容审查拦下的（结束原因或报错是 SAFETY、PROHIBITED_CONTENT、RECITATION、content_filter、refusal 之类）、400/401/403、玩家点了停止、写到输出上限的（自动续写管）都不调。每次补救都是新的请求，照常计费。
- 不要用它躲开服务商的内容检测（改写文字、把正文塞进工具参数、被拦了换写法重发），官方工坊不收。

样板：[../templates/plugin-transport](../templates/plugin-transport)。

## 插件读剧情存档和记忆簿、收通知、朗读

3.2.0 起只有**插件**能用（卡的脚本里写一样的代码不算），旧版应用里没有：先判断 `window.CicaTavern?.context` 在不在，插件文件里写 `"requires": { "app": "3.2.0" }`。

- **读**（能力 `system`，「读剧情存档和记忆簿」，装上时列给玩家看，不问）：`CicaTavern.context.usage()` 上下文用了多少（和顶栏同一个数）、`context.archive()` 最新一份剧情存档、`CicaTavern.memory.list({ kind, since })` 记忆簿条目（玩家关着长期记忆时是空数组）、`memory.recalled()` 最近一轮想起的标题、`CicaTavern.vn.state()` 视觉小说读到哪（只在页面上有）。都是 async、只读，读的是玩家当前这条分支；每次读服务器都再查插件开着、有 `system`。跟着变量的后台脚本里也有同名的 `context`、`memory` 四个函数。
- **剧情标注**（3.2.1 起）：`memory.list()` 返回的条目可能有 `story`，也可能没有。插件能读到仅留档的记忆和限定知情人的记忆，不能把整个列表当作角色已知的事发给模型。字段见 [记忆簿接口](../api/cicatavern.md)。页面上 `memory.notifiesSwitch === true` 时，开关长期记忆也会触发 `memory.onChange`，收到后重新读取。
- **收通知**：`context.onCompaction(fn)`、`memory.onChange(fn)`、`vn.onChange(fn)`，存好以后才发，一件事一次，只说变了（`{ chatId, nodeId, revision, eventId, kind }`），要内容自己再读。**不保证送达**：页面关着、休眠、切走时的不补发，回到这段对话时重读一遍，以读到的为准。后台脚本里是 `eventOn('compacted', fn)`、`eventOn('memoryChanged', fn)`，只发给有 `system` 的插件脚本，只听这两个、不碰页面的脚本也放在后台跑。
- **4.0.0 起多了**：`CicaTavern.chat.messages`（分页读整段对话，能力 `history`）、`CicaTavern.chat.info`（`system`；这两个卡也能用，不用声明）、`CicaTavern.memory.add`、`update`、`remove`（写记忆簿，能力 `memoryWrite`；玩家改过、固定的条目不能动，写的玩家能撤销）。只在页面上有（4.0.1 起后台任务里也有），插件文件里写 `requires.app` 为 `4.0.0`。
- **4.0.1 起多了**（插件文件里写 `requires.app` 为 `4.0.1`；三项能力都不问玩家，投稿不用写理由，玩家能在「权限…」里单独关掉）：
  - `CicaTavern.memory.provideRecall`（能力 `recall`）决定每轮想起哪些记忆，和请求钩子跑在同一个沙盒里；`CicaTavern.background.register`（`background`）每几轮或玩家停下来后自己做事，页面关着也跑，一次运行一个新沙盒，和请求钩子、`provideRecall` 写在一段里就登记不上。写法见 [../tutorial/05-插件.md](../tutorial/05-插件.md)。
  - `CicaTavern.compaction.provide`、`compaction.run`（`compact`）替应用写剧情存档，只在页面上有：别和上面两样、请求钩子写在同一段。写法见 [../api/cicatavern.md](../api/cicatavern.md#compaction)。
  - `context.archive()` 多一个 `by`：写这份存档的插件的名字，应用写的是 `null`。
- **世界书这一轮触发了哪些**：`tavern_events.WORLD_INFO_ACTIVATED`（`world_info_activated`），这一轮的提示拼好以后发一次，参数 `{ selected, included, carried }`，每条 `{ book, uid, title }`，不带正文；卡的脚本都收得到，插件要声明 `book`。重新生成和查看提示词不发；报的是插件改写请求之前的。
- **朗读**：`CicaTavern.voice.speak(text, { voice })` 用玩家设好的音色读（`voice` 写名册里的人名），`voice.stop()` 停下，要能力 `audio`；每个插件每分钟 10 次、一次 500 字；玩家的音色是云端服务时第一次用会问玩家。`voice.onSpeak(fn)` 听应用自己的朗读开始、结束，要 `system`。

## 「检查这张卡」怎么列脚本

「检查这张卡」最上面的「酒馆助手脚本 N 个」逐个列：

- 标签：「不受影响」「部分影响」「功能缺失」。作者关着的、MVU 框架、设置小工具、只在后台读的变量规则算不受影响；在这里跑但用到这里没有的函数、碰 SillyTavern 页面、改请求组装的算部分影响；加载器和别的看不出来的也算部分影响。
- 一句话说在哪跑：「每轮变量更新前后照 MVU 的方式执行（在服务器的沙盒里…）」或「打开对话时在页面上启动…」。
- 用到的、这里没有的酒馆助手函数（最多列 12 个），按钮（最多 6 个），作者说明（前 160 字）。
- 后台脚本里有 `generate(` 的，下面多一个「允许这张卡的脚本自己调用模型」勾选。
- 页面脚本有用不了的部分时有「用对话重做」：向导读脚本（每个最多 6000 字，合计 16000 字），用世界书、变量和开场白做差不多的效果。脚本本身不会被改。

卡图换过、或者很早以前用 JSON 导入的卡，可能只剩脚本个数，读不到各是什么；重新导入一次就好。

## 写脚本的规矩

- **不碰 SillyTavern 自己的页面**：不找它的菜单、按钮、设置面板，不往它的页面里塞东西。界面画在自己的框架里，按钮用脚本按钮。读聊天用 `getChatMessages`，读写数值用 `getVariables` / `Mvu`。
- **不从网上加载代码**：把代码全写进 `content`。常见库直接用全局的 `$`、`_`、`Vue`、`z`，不用自己 `import`。
- 只用 [../api/tavern-helper.md](../api/tavern-helper.md) 里标「支持」的函数，并看清页面和服务器两列。不确定的先判断在不在：`typeof getPreset === 'function'`。
- CicaTavern 独有的功能写成 `window.CicaTavern?.sheet?.()` 这样，SillyTavern 里没有这个对象也不报错。
- 能放进后台的逻辑（开局随机、每轮钳数值、按变量开关条目）写成只听 MVU 事件的独立脚本，和画界面的脚本分开。这样它在手机、视觉小说里也照样跑。
- 调用模型、发消息都要 `try/catch`，失败不自动重试。
- 一个脚本只做一件事，名字写清楚，`info` 写一两句它做什么：「检查这张卡」和审核都看它。

## 常见错误

- **把后台逻辑和界面写在一个脚本里**：代码里一出现 `$('`、`document.querySelector`，整个脚本就改到页面上跑，玩家没开着页面（或在视觉小说里）时变量守卫不生效。拆成两个脚本。
- **注释里写了 `document.body`**：分类照字面认，注释也算，脚本被分到页面上。删掉这类注释。
- **后台脚本用 `eventOnButton('重掷', fn)`**：3.1.0 和更早的版本里按了没反应。要兼顾旧版，写 `eventOn(getButtonEvent('重掷'), fn)`。
- **在事件处理里才 `eventOn`**：3.1.0 和更早的版本收不到；新版本从下一个事件起才收到。在脚本最外层注册最稳。
- **按钮名用变量拼**（`replaceScriptButtons([{ name: prefix + '背包' }])`）：认不出，按钮不出来。名字直接写在引号里，或写进 `button.buttons`。
- **运行中改按钮**：`replaceScriptButtons` 在这里什么都不做。一开始就把所有按钮列好，不需要的在脚本里忽略。
- **脚本放进文件夹**：3.1.0 和更早的版本里，卡里 `type: 'folder'` 里面的脚本不跑。要兼顾旧版，把脚本放在 `scripts` 最外层。
- **只靠 `data` 给后台脚本的默认值**：3.1.0 和更早的版本里后台的从空开始。代码里也给一份：`getVariables({ type: 'script' }).难度 ?? '普通'`。
- **改历史楼层的变量**：只有最新一楼的变量会保存，改旧楼层的不保存。
- **在后台脚本里靠 `CHAT_COMPLETION_PROMPT_READY` 之类改提示词**：后台收不到。4.0.0 起页面脚本里能用，但要玩家允许；把这部分单独写成一个不听 MVU 事件的脚本，免得被分到后台。更早的版本不会触发。只是给模型加指示，用 `injectPrompts` 或者写进世界书更稳。
- **从 CDN `import` 自己的程序**：自己用时要开着「加载酒馆助手脚本库」，投稿报 `remote-code`。把打包好的代码放进 `content`。
- **注释或变量名里带 `fetch(`、`generate(`**：投稿时多列「连接网络」「调用模型」，要多写理由，审核也会问。
- **在请求钩子的脚本里调用酒馆助手的函数、`fetch`、`document`**：那里没有这些，脚本加载失败或钩子出错被跳过。钩子脚本只放钩子。
- **钩子里用随机数或时间**：重新生成时结果不一样，玩家会觉得这一轮变了。

## 在 SillyTavern 里

- 卡里的脚本要装**酒馆助手**（JS-Slash-Runner）才跑；用 MVU 事件的还要卡里带着 MVU 框架脚本（MVU 本身也是一个酒馆助手脚本）。CicaTavern 认出 MVU 框架脚本后不跑它，所以两边都带上它不冲突。
- SillyTavern 里所有脚本都在页面上跑，没有「后台」：玩家关着页面时什么都不跑。CicaTavern 的后台分法只影响 CicaTavern。
- 运行中 `replaceScriptButtons` 改按钮，在 SillyTavern 里一般照常有效；为了两边一致，别依赖它。角色变量那边改了存进卡里，跟着卡走；这里改的只存在本机。
- 碰 SillyTavern 页面的脚本在 SillyTavern 里能用，在 CicaTavern 里那部分失效。
- 详细的两边差别见 [./st-compat.md](./st-compat.md)。

## 相关

- [../api/tavern-helper.md](../api/tavern-helper.md)：酒馆助手函数在页面和服务器两边的支持清单、事件名表（生成的）
- [../api/cicatavern.md](../api/cicatavern.md)：`CicaTavern` 对象
- [../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md)、[../tutorial/05-插件.md](../tutorial/05-插件.md)、[../tutorial/10-投稿和更新.md](../tutorial/10-投稿和更新.md)
- [../spec/checks.md](../spec/checks.md)：`remote-code`、`scripts-why-missing`、`scripts-present`
- [./mvu.md](./mvu.md)、[./status-bar.md](./status-bar.md)、[./worldbook.md](./worldbook.md)、[./regex.md](./regex.md)、[./st-compat.md](./st-compat.md)
- 帮助资料（CicaTavern 仓库 `docs/help/features.md`，搜编号）：`#card-helper-scripts`、`#card-script-hooks`、`#card-script-buttons`、`#card-script-fullscreen`、`#preset-helper-scripts`、`#global-helper-scripts`、`#card-scripts-switch`、`#card-ui-permissions`、`#card-ui-generate`、`#card-ui-chat-page`、`#workshop-publish`、`#preset-thinking`
