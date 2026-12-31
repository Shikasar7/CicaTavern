---
title: 同一张卡在 CicaTavern 和 SillyTavern 里的差别
summary: 一张卡导到另一边时哪些照常、哪些要装扩展、哪些只有 CicaTavern 有，怎么写一张两边都能玩的卡
since: 3.0.0
checked: 4.0.1
help: [macros, chat-show-reasoning, card-export, card-export-charx, card-export-pack, card-edit-export, forge-export-st, card-import, card-import-zip, risu-cards, card-ejs-template, mvu-variables, mvu-status-bar, card-cover, card-ui-frames, regex-st-compat, book-st-compat, book-variable-macros, forge-player-name, writing-persona-import-export, game-heroes, faq-group-chat, chat-export-sillytavern, preset-post-mode, preset-thinking, sim-gameplay, preset-import]
sources: [server/st-library.mjs, server/library-writes.mjs, server/macros.mjs, server/cards.mjs, server/forge/st-export.mjs, server/forge/cover-frame.mjs, server/card-pack.mjs, web/shared/risu.js, server/prompt.mjs, server/presets.mjs, server/helper-scripts.mjs, web/shared/regex.js, web/compat.js, server/card-scripts.mjs, server/turn-commit.mjs, server/engine.mjs]
fingerprint: c2c8af7cc006
---

# 同一张卡在 CicaTavern 和 SillyTavern 里的差别

## 要点

- CicaTavern 读写的是 SillyTavern 的角色卡格式（V1/V2/V3 的 PNG 和 JSON）。设定、开场白、世界书、正则两边都认；差别在**卡之外的东西**（扩展、脚本、素材）和几处规则细节。
- 在 CicaTavern 里**不用装任何东西**的：EJS 模板、MVU 变量更新和变量规则、状态栏、酒馆助手的常用函数。同一张卡到 SillyTavern 里，要装「提示词模板」扩展（EJS）、酒馆助手（脚本、MVU、卡片界面），卡里还要带着 MVU 框架脚本。
- **只有 CicaTavern 有的**：`CicaTavern` 对象（`assetUrl`、`sheet`、`frameUi`……）、`@frame-ui` 自动载入、游戏规则 `extensions.cicatavern.game`、模拟经营 `extensions.cicatavern.sim`、开场页、应用画的状态栏、剧本、角色名册和立绘场景 CG、群像。卡里用到的地方要写成 `window.CicaTavern?.xxx` 先判断，SillyTavern 里没有时退回去。
- 导出的 PNG 里同时写两份：`chara`（V2 的拷贝）和 `ccv3`（V3）；导出的 JSON 是 V3（`chara_card_v3`）。导出时以原来导入的那份（PNG 或 JSON）为底，原文件里 CicaTavern 不认的字段（酒馆助手脚本、别的扩展）原样带回去。3.1.0 和更早的版本里，从 JSON 导入、没有图片的卡导出时不带这些，见「常见错误」。
- 立绘、场景图、CG、界面图都不在 PNG 和 JSON 里。3.2.2 起，卡里可以写素材包的地址（`extensions.cicatavern.asset_manifest_url` 或 `asset_pack`），玩家导入后可以选择下载，SillyTavern 不认，写法见 [../spec/card.md](../spec/card.md)。给 SillyTavern 带图用「.charx 文件」（主角的立绘和表情、场景、CG，SillyTavern 1.13 以上）；「带上图片和设置…」的压缩包 SillyTavern 只认里面的 `card.png`（或 `card.json`）。
- 宏：3.2.0 起新开的对话里，世界书条目认的宏和 SillyTavern 一样（`{{char}}`、`{{user}}`、随机和骰子、变量宏、时间日期、`{{lastMessage}}` 一族、卡字段宏）；开场白里变量宏开局执行一次，时间、最近消息、卡字段宏不认。之前开的对话和 3.1.0 及更早的版本，世界书里只认前三类和 `{{//}}`、`{{newline}}`、`{{trim}}`。
- **带世界书的卡要写 `data.extensions.world`**，值是 `data.character_book.name`，一字不差。SillyTavern（1.18.0 实测）导入卡时问「要不要导入世界书」，点了「是」也只按这个名字挂：没写的话世界书进了列表、却没挂到卡上，条目一条不发，变量出不来，状态栏是空的。CicaTavern 不看这一项，所以在这里试玩测不出来。样板都写了；3.1.0 之后的 CicaTavern 导出时会补上。
- 世界书的分组、粘性、冷却、延迟、单条扫描深度、向量化在 CicaTavern 里不用（字段保留，导出带回去）。靠这些做玩法的卡，在 CicaTavern 里行为会不同。
- 回复里的 HTML：CicaTavern 把含有 `<div`、`<table`、`<details`、`<html` 这类标签的那段放进小窗、运行里面的脚本；酒馆助手要的是 ```` ```html ```` 代码块里的一整页（`<html><body>…`）。两边都能显示的写法是**正则换出一个 ```` ```html ```` 整页**。
- 卡里称呼玩家写 `{{user}}` 或 `<user>`，两边都换成玩家名（「创作角色卡」做的卡写 `<user>`），别写死名字。CicaTavern 给卡另起的玩家名（`extensions.cicatavern.user_name`）SillyTavern 不读，要在创作者备注里告诉玩家把用户名设成什么。
- RisuAI 的卡：CicaTavern 导入时把 Risu 正则变成卡自己的正则、算 `{{#if}}` 这类条件；触发脚本和 Lua 不运行。

## 汇总表

| 功能 | CicaTavern | SillyTavern 里需要什么 | 写卡时怎么兼顾 |
| --- | --- | --- | --- |
| EJS 模板（`<% %>`） | 自带，按「提示词模板」扩展的写法在沙箱里跑 | 装「提示词模板」扩展（ST-Prompt-Template），否则模板原样发给模型 | 在创作者备注里写明要装这个扩展；见 [./ejs.md](./ejs.md) |
| MVU 变量（`[InitVar]`、`<UpdateVariable>`） | 内置，不运行 MVU 脚本本身 | 装酒馆助手，卡里带 MVU 框架脚本 | 卡里带上 MVU 框架脚本：CicaTavern 认出来不跑，不冲突；见 [./mvu.md](./mvu.md) |
| MVU 变量规则（Zod 脚本 `registerMvuSchema`） | 读进后台照规则检查，精简实现 | 酒馆助手 + MVU | 规则写在卡里的脚本里，不要放在网上（放网上的 CicaTavern 读不到） |
| 卡的其他酒馆助手脚本 | 部分函数；跟着变量的在后台跑，其余在页面上跑 | 装酒馆助手 | 只用两边都支持的函数，不碰 SillyTavern 页面；见 [./scripts.md](./scripts.md) |
| 脚本登记的斜杠命令（`SlashCommandParser.addCommandObject`、`registerSlashCommand`） | 能用（4.0.0 起），输入框和 `triggerSlash` 都能调；自带命令的名字不能用 | 照常 | 照 SillyTavern 的写法写；见 [./scripts.md](./scripts.md) |
| 发送前改请求的事件（`CHAT_COMPLETION_PROMPT_READY`、`GENERATE_AFTER_DATA`、`CHAT_COMPLETION_SETTINGS_READY`） | 4.0.0 起，卡、预设、全局的页面脚本能用，玩家允许后才起作用；只认改 `messages`、`tools`、`tool_choice`、`stream`；更早的版本不触发 | 照常，不用玩家允许 | 玩家不允许时也要能玩；见 [./scripts.md](./scripts.md) |
| 登记给模型用的工具（`SillyTavern.getContext()` 的 `registerFunctionTool`、`ToolManager`） | 4.0.0 起能登记，但不会自动交给模型，也不替你执行 | 照常 | 别靠它做核心功能 |
| SillyTavern 的扩展 | 装不了。4.0.0 起的「扩展」是 CicaTavern 自己的格式（`.cicaext`），见 [../tutorial/12-扩展.md](../tutorial/12-扩展.md) | 照常 | 卡别依赖别的扩展的界面和函数 |
| 应用画的状态栏（`extensions.cicatavern.status_bar`） | 应用照变量画 | 不认 | 要在 SillyTavern 里也有状态栏，另写一条正则换出 HTML 状态栏；见 [./status-bar.md](./status-bar.md) |
| 卡片界面（正则换出的 HTML） | 小窗里运行，有酒馆助手兼容层 | 装酒馆助手，HTML 写成 ```` ```html ```` 整页 | 用 ```` ```html ```` 整页；见下面「卡片界面两边都能用」 |
| `@frame-ui` 界面代码 | 写了 `@frame-ui` 的界面自动先载入 | 不会自动载入 | 小壳在 `CicaTavern.frameUi` 不为 true 时自己读条目运行 |
| `CicaTavern` 对象 | 有（[../api/cicatavern.md](../api/cicatavern.md)） | 没有 | 一律写 `window.CicaTavern?.assetUrl?.(…)`，拿不到时给后备 |
| 游戏规则（`extensions.cicatavern.game`） | 检定、战斗、背包、游戏菜单 | 不认，整个不生效 | 卡的设定和变量要能脱离规则单独读通；见 [../tutorial/04-游戏规则.md](../tutorial/04-游戏规则.md) |
| 模拟经营（`extensions.cicatavern.sim`） | 输入框上方的经营盘面，每轮把经营的事附在消息里 | 不认，整个不生效 | 卡的设定和变量要能脱离经营单独读通 |
| 群像（几位主角轮流） | 游戏规则的功能，游戏菜单里切换 | 没有，只剩普通的变量 | 变量照常写；切换主角靠玩家在正文里说 |
| 开场页（`extensions.cicatavern.cover`） | 显示在开场白上面 | 导出时变成第一条开场白 + 两条正则；装了酒馆助手才显示，没装是一行说明 | 默认带；卡要给没装酒馆助手的人，在开场页设置里去掉「导出到 SillyTavern 时带上开场页」 |
| 立绘、场景、CG、界面图 | 存在卡旁边，按名字取 | 不在卡文件里 | 用 .charx 带立绘场景 CG；界面图只在卡包和素材包里；见 [../tutorial/02-带素材的卡（文件包）.md](../tutorial/02-带素材的卡（文件包）.md) |
| 显示正则（`markdownOnly`） | 照 SillyTavern 规则；换出的 HTML 会运行 | 照常 | 见 [./regex.md](./regex.md) |
| 作用于斜杠命令、推理的正则 | 不运行（勾选导出时带回） | 照常 | 别靠它们做核心功能 |
| 宏 | 世界书、开场白里只认一部分（见下） | 全认 | 世界书里只用 `{{char}}`、`{{user}}`、`{{random}}`、`{{roll}}`、变量宏；见 [./macros.md](./macros.md) |
| Risu 条件写法（`{{#if}}`、`{{#when}}`） | 算 | 这是 RisuAI 的写法 | 两边都要用的卡改写成 EJS 或世界书关键词 |
| 世界书 | 支持常用设置；分组、粘性、冷却、延迟不用 | 全支持 | 核心玩法别靠分组和粘性；见 [./worldbook.md](./worldbook.md) |
| 玩家名 | 可以给卡另起（`user_name`） | 用玩家的人设名 | 卡里写 `{{user}}` 或 `<user>`，创作者备注写建议的名字 |
| 剧本、只读变量（`plots`、`read_only`） | 有 | 不认 | 不影响卡的正文 |
| 酒馆助手新建、修改预设、人设、角色卡、世界书的函数 | 4.0.0 起能用，每次改动玩家都能撤销；`loadPreset` 只换当前对话的预设，`getPersona` 返回 Promise，见 [./scripts.md](./scripts.md) | 能用 | 照酒馆助手写，读的时候都加 `await`；3.x 里没有，接住错误 |
| SillyTavern 自己的预设管理器（`getPresetManager()`）、`loadWorldInfo`、`saveWorldInfo`、`getWorldInfoNames`、`writeExtensionField` | 4.0.1 起能用，在页面脚本和卡片界面里；每次改动玩家都能撤销。以前 `getPresetManager()` 返回 `null`，另外几个没有 | 照常 | 读预设前面加 `await`；见下面「用 SillyTavern 自己的接口改预设、世界书、卡」 |
| 酒馆助手的对话世界书（`getOrCreateChatWorldbook`、`setChatLorebook`） | 4.0.0 起能用，新建的只属于这个对话，后台脚本里也有；`setChatLorebook` 只能绑这个对话已经在用的书；更早的版本里调用会报错。玩家把对话导出成 SillyTavern 对话记录时，4.0.1 起旁边多存一个这本书的文件 | 能用 | 照酒馆助手写，旧版里接住错误 |
| 楼层的 `extra.reasoning`（模型的原生思考） | 4.0.1 起收到就存（以前要玩家开着「显示模型的思考过程」），页面脚本、卡片界面、后台脚本都读得到，刚写完的那一楼也有；只有思考、正文为空的也存一楼，页面脚本能用 `setChatMessages` 把正文放进去，变量按它算 | 照常 | 先判断 `extra?.reasoning` 有没有，没有时有后备；见 [./scripts.md](./scripts.md) |
| 推理格式（`powerUserSettings.reasoning`、`getPresetManager('reasoning')`） | 只在页面脚本和卡片界面里有；固定是自动认 `<think>` 这一类标签（折叠显示，但留在正文里，会随历史发回，除非预设正则删掉，所以 `add_to_prompts` 是 `true`）；自己起名的一对字面标签（`<名字>`、`</名字>`，名字用字母、数字、`_`、`-`）`savePreset` 存进对话正在用的预设（最多 3 个，应用自带的预设不存），之后写的回复按它折叠（3.2.0 起；以前存不进）；别的写法拒绝 | 照常，能设任意标签 | 先看 `auto_parse`，开着就不设；`savePreset` 包 `try/catch` |
| 预设的「同酒馆」条目（聊天记录之后的） | 用供应商的模型时按各自的角色单独成消息，挨着的同角色合成一条；「系统」条目只在 Anthropic 官方接口的较新 Claude 模型上、而且站在允许的位置（紧跟用户消息，后面是 AI 助手消息或结尾）时单独发，其他情况放进用户消息的 `<预设指令>` 里 | 按各自的角色发 | 别靠「系统」条目的位置做关键功能；见 [./prompt-assembly.md](./prompt-assembly.md) |
| 预设的 `show_thoughts`、`reasoning_effort` | `show_thoughts` 只在导入后提示玩家打开「显示模型的思考过程」，不自动改；`reasoning_effort` 记成预设的努力程度（`auto` 和认不出的值不记），脚本 `getPreset('in_use').settings.reasoning_effort` 读到的就是它（没设是 `auto`），`request_thoughts` 是预设的 `show_thoughts`；4.0.0 起脚本用 `replacePreset` 这类函数也能改这两项 | 照常 | 见 [../tutorial/07-预设、正则集、世界书、文风.md](../tutorial/07-预设、正则集、世界书、文风.md) |
| 预设依赖外部扩展 | 3.2.1 起，识别出已启用的请求改写、工具绑定或回复整理步骤时，预设列表会标「部分兼容」。导入不会执行这些外部步骤 | 取决于安装和启用的扩展 | 在预设顶部看缺哪些步骤。没有提示也要核对实际发出的内容和收到的回复 |
| 多张卡一起群聊 | 没有，多角色写在一张卡里，用角色名册 | 有群聊 | 一张卡写多个角色两边都能用；`group_only_greetings` CicaTavern 不用 |

## 用 SillyTavern 自己的接口改预设、世界书、卡

4.0.1 起，`SillyTavern.getContext()`（和 `SillyTavern` 是同一个对象）上有这几样，数据的样子就是 SillyTavern 的文件，参数和返回值照 SillyTavern 1.18 的源码（`preset-manager.js`、`world-info.js`、`extensions.js`）。只在页面脚本和卡片界面里有，后台脚本里没有。卡和预设的脚本不用声明什么；插件要声明 `presets`、`books`、`characters`，工坊的检查会从代码里认出来。每次改动记在「改动和回收站」，玩家能撤销。

```js
const st = SillyTavern.getContext()
const manager = st.getPresetManager('openai')
if (manager) { // 4.0.1 以前的 CicaTavern 是 null：改用酒馆助手的 updatePresetWith
  const name = manager.getSelectedPresetName()
  const preset = structuredClone(await manager.getCompletionPresetByName(name)) // 两边都能写 await
  preset.prompts.find(prompt => prompt.name === '文风').content = '多写景，少议论。'
  await manager.savePreset(name, preset)
}

const world = await st.loadWorldInfo('江湖')
world.entries[0].content = '渡口在城南。'
await st.saveWorldInfo('江湖', world, true)

await st.writeExtensionField(st.characterId, 'my_tool', { on: true })
```

### 预设：`getPresetManager()`

`getPresetManager()`、`getPresetManager('openai')` 是同一个，管这里的全部预设。`'reasoning'` 见 [./scripts.md](./scripts.md)。别的（`'kobold'`、`'textgenerationwebui'`、`'instruct'`、`'context'`…）返回 `null`：这里没有那些预设。

| 函数 | SillyTavern | CicaTavern |
| --- | --- | --- |
| `getAllPresets()`、`getSelectedPresetName()` | 马上返回名字 | 一样。对话用着应用自带的预设时，名字是「基础预设」或「视觉小说预设」 |
| `findPreset(name)`、`getSelectedPreset()` | 返回下拉框里的值（一个数），没有是 `undefined` | 返回名字。只拿来交给 `selectPreset` 就两边都对 |
| `selectPreset(value)` | 整个酒馆换预设，不返回什么 | 只换当前对话的，过一会儿才换好。收 `findPreset` 的值、名字、`preset_names` 里的数；没有这个预设时报错 |
| `getCompletionPresetByName(name)` | 马上返回内容，没有是 `undefined` | 脚本窗里，对话正在用的那个马上返回；别的预设，和卡片界面里的全部，要 `await`。没等就去读里面的东西会报错，说明要加 `await`，不会给空的 |
| `getPresetList()` | `{ presets, preset_names, settings }` | 一样，`presets` 里每一项同上。`settings` 是正在用的预设的内容，只读：在 SillyTavern 里改它再 `savePreset(name)` 的写法，换成读、改、`savePreset(name, 内容)` |
| `savePreset(name, settings, { skipUpdate })` | 写成文件，然后切到它；`skipUpdate: true` 不切 | 一样。没有这个名字就新建，有就改那一个。不给 `settings` 就存正在用的那个的内容。应用自带的两个不能改，报错 |
| `renamePreset(newName)` | 改正在用的那个 | 一样。改不了时报错 |
| `deletePreset(name)` | 不给名字删正在用的，返回成没成功 | 一样。删掉的在回收站 |
| `readPresetExtensionField({ name, path })`、`writePresetExtensionField({ name, path, value })` | 读写预设 `extensions` 里的一项 | 一样。读别的预设要 `await` |
| `updatePreset()`、`savePresetAs()`、`getDefaultPreset()`、`updateList()`、`select` | 有 | 没有，调用时报错，说明改用什么 |

存预设时：

- `prompts` 里每一项要有 `identifier`；顺序和开关看 `prompt_order` 里 `character_id` 是 `100001` 的那组。`prompts` 里有、顺序里没有的条目留着，是关的。两处都去掉的条目就没有了（酒馆助手的 `replacePreset` 会留着）。
- 应用用得到的字段：`prompts`、`prompt_order`、`temperature`、`top_p`、`openai_max_context`、`openai_max_tokens`、`wi_format`、`scenario_format`、`personality_format`、`new_example_chat_prompt`、`show_thoughts`、`reasoning_effort`、`extensions`。别的（`assistant_prefill`、`impersonation_prompt`、各家模型名…）不存，再读就没有。
- 没写的字段留着原来的。预设没设温度、长度时，读到的内容里就没有这几项。
- 玩家在 CicaTavern 里给这个预设设的快捷开关、注入方式、思考标签不在这个格式里，存的时候不动它们。
- 条目的用途（哪些是压缩要求、记忆要求）是多出来的一项 `uses`，SillyTavern 没有：没写就留着原来的，写了就换成你写的。

### 世界书

- `getWorldInfoNames()`：全部世界书的名字。
- `loadWorldInfo(name)`：`{ entries: { 编号: 条目 } }`，条目用 SillyTavern 的字段（`key`、`keysecondary`、`comment`、`content`、`constant`、`disable`、`order`、`position`…）。名字不存在时是空的 `{ entries: {} }`，和 SillyTavern 一样；没给名字是 `undefined`。每次给的是新的一份：在 SillyTavern 里改了不存也会留在缓存里，这里不会。
- `saveWorldInfo(name, data, immediately)`：整本换成 `data.entries`，没有这本就新建。SillyTavern 不写第三个参数时约一秒后才存，这里总是存好了才返回。缺名字或缺内容时什么都不做，也不报错，两边一样。
- 名字对得上几本时，先是脚本在这段对话里新建的，再是卡自带的，再是世界书库里的。改卡自带的，改的是卡，每段对话都变。脚本在这段对话里新建的那种只改这段对话，不进「改动和回收站」，和 `replaceWorldbook` 一样。
- 和酒馆助手的 `replaceWorldbook` 不同：那个只改这段对话读到的内容，这里改的是书本身。`replaceWorldbook` 改过的条目，这段对话里仍以那次改的为准；`loadWorldInfo` 读不到那些改动。两种别混着用。
- `updateWorldInfoList()`、`reloadWorldInfoEditor()` 能调用，什么都不做：名单和窗口自己会更新。

### 卡的扩展字段

`writeExtensionField(characterId, key, value)` 写卡的 `data.extensions[key]`，整个换掉。`characterId` 写 `SillyTavern.characterId`：4.0.1 起它和 SillyTavern 一样，拿来当 `characters` 的下标：`characters[characterId]` 就是正在用的卡。卡自己的界面和脚本里是 `'0'`；预设、全局脚本和插件里每张卡各有一个不变的数。4.0.0 和更早的版本里它是卡的编号，直接写编号仍然认；以前按那个编号存过东西的卡，在那段对话里读到的还是编号。认卡别只靠它，SillyTavern 里它会随卡的增减变。值写 `getContext().constants.unset` 是去掉这一项。写完马上能从 `characters[characterId].data.extensions` 读到。`regex_scripts` 是卡的正则，`world` 是挂的世界书的名字，这两样写了就生效。SillyTavern 找不到卡时只在控制台说一声，这里报错。

### 不支持的

`writeExtensionFieldBulk`、`createCharacterData`，和改 `powerUserSettings.personas` 再保存：用到时报错，说明改用什么。新建卡用 `createCharacter`，人设用 `createPersona`、`updatePersonaWith`。`saveSettings()`、`saveSettingsDebounced()` 仍然什么都不做。直接请求 `/api/presets/save`、`/api/worldinfo/edit` 这类后台地址不行。

## 导出：PNG、JSON、charx、卡包

| 导出方式 | 里面有什么 | SillyTavern 怎么用 |
| --- | --- | --- |
| 「PNG 图片」 | 卡的头像，`chara`（V2 拷贝，`spec: 'chara_card_v2'`）和 `ccv3`（V3）两段数据 | 直接导入 |
| 「JSON 文件」 | V3 JSON（`spec: 'chara_card_v3'`, `spec_version: '3.0'`） | 直接导入 |
| 「.charx 文件」 | 卡、头像、主角的立绘和表情（4.0.0 起包括自己加的表情和动作，按起的名字放）、场景图、卡的 CG | 1.13 以上直接导入：立绘表情进表情包（joy、anger 这类名字），场景进这张卡的背景 |
| 「带上图片和设置…」 | `card.png`（没头像是 `card.json`）、`cicatavern-pack.json` 和各类图 | 解压，只导入 `card.png` / `card.json`；别的不认 |

导出的卡里：

- 包括在 CicaTavern 里改过的地方：设定、开场白、世界书、卡自己的正则、角色备注。
- `extensions.cicatavern` 里写着 CicaTavern 自己的东西：`status_bar`、`cover`、`user_name`、`read_only`、`game`（游戏规则）、`sim`（模拟经营）、`plots`、`default_plot`，和素材包的 `asset_manifest_url`、`asset_pack`、`asset_bindings`（3.2.2 起）。SillyTavern 不认，一般会原样保存，再导回 CicaTavern 时还在。
- 有开场页的卡（没关「导出到 SillyTavern 时带上开场页」）：第一条开场白换成开场页的标记，原来的开场依次排在后面（成了这条消息的其他版本），多两条正则：一条对模型隐藏开场页，一条只改显示、换出开场页的整页界面。开场页带文字、颜色和动效，不带场景图和立绘。再导回 CicaTavern 时自动复原。
- 定制外观用到的图（「PNG 图片」「JSON 文件」导出时）直接写进卡里，合计最多 1.5 MB，超出的不带。
- 不带：你的角色（玩家人设）、文风、挂着的正则集（「修改角色卡」的导出可以勾「导出时带上挂在这张卡上的正则集」）、立绘场景 CG、对话。

**以原文件为底**：导出时先读出导入时的那份数据（在卡图里；没有图片的卡存在卡旁边），再把 CicaTavern 记着的字段盖上去。原文件里的酒馆助手脚本、别的扩展、`group_only_greetings` 这类 CicaTavern 不用的字段都原样留着。从 JSON 导入的卡，之后配上头像，也会把原来那份写进图里。例外是在 3.1.0 和更早的版本里从 JSON 导入、一直没有图片的卡：那时没留原文件，导出时酒馆助手脚本还在，别的扩展字段和 `group_only_greetings` 没有，把原来的 JSON 再导入一次、选「更新这张卡」就补上了。

对话也能搬：对话列表里 ⇩ →「SillyTavern 对话记录（.jsonl）」，每条回复带当时的 MVU 变量和思考（`#chat-export-sillytavern`）。脚本给这段对话单独建的世界书，4.0.1 起另存成旁边的 .json：在 SillyTavern 里先导入世界书、不改文件名，再导入聊天，就绑在这段对话上；有几本时只绑上一本。反过来导入 SillyTavern 的对话记录，4.0.1 起楼层的 `extra.reasoning` 也带进来。

## 导入：SillyTavern 卡和 RisuAI 卡

- SillyTavern 的卡：PNG（读 `ccv3`，没有再读 `chara`）和 JSON（V1/V2/V3）。卡里的世界书、正则、多个开场白、酒馆助手脚本一起进来；游戏规则 `extensions.cicatavern.game`、模拟经营 `extensions.cicatavern.sim` 存到卡旁边。更早的工具写的 JSON（字段叫 `char_name`、`char_persona`、`char_greeting`、`world_scenario`、`example_dialogue`）也认，读成 `name`、`description`、`first_mes`、`scenario`、`mes_example`。
- 酒馆助手脚本导入后按 [./scripts.md](./scripts.md) 分类：MVU 框架不跑（内置），变量规则读进后台，其余能跑的在后台或页面上跑。
- RisuAI 的 .charx、PNG、JSON（`#risu-cards`）：
  - `extensions.risuai.customScripts` 里的正则变成卡自己的正则（改输入、改输出、只改发给模型、只改显示照原来的作用），排在 SillyTavern 正则后面；替换成 `@@emo` 这类 Risu 指令的、翻译用的不导入。导出给 SillyTavern 时，这些正则写在 `regex_scripts` 里，那边也能用。
  - `{{#if}}`、`{{#if_pure}}`、`{{#unless}}`、`{{#when}}`、`{{:else}}`、`{{equal::a::b}}` 这类条件，在卡、世界书、预设、开场白和显示内容里都会算，条件是 1 或 true 算成立。
  - 触发脚本、Lua、Risu 模块（.risum）不运行、不导入；`{{? 1+2}}` 这类计算原样留着。
  - .charx 里的头像、表情、背景图分别放进角色名册、表情差分、场景图。

## 宏

CicaTavern 在不同位置认的宏不一样（完整规则见 [./macros.md](./macros.md)）：

下表的「世界书条目」一栏是 3.2.0 起新开的对话；之前开的对话（和 3.1.0 及更早的版本）里，标「新对话认」的在世界书里原样留着。

| 宏 | 世界书条目、开场白 | 预设条目 |
| --- | --- | --- |
| `{{char}}`、`{{user}}`、`<USER>`、`<BOT>` | 认 | 认 |
| `{{random::a::b}}`、`{{random:a,b}}`、`{{roll:2d6}}` | 认 | 认 |
| `{{// 注释}}`、`{{newline}}` | 认 | 认 |
| `{{getvar::名}}`、`{{setvar::名::值}}`、`{{getglobalvar::名}}` 等变量宏 | 世界书里认（算动态设定，每轮算）；开场白里新对话开局执行一次，读的取值写进开场白（之前的对话原样发给模型） | 认 |
| `{{pick::a::b}}` | 认（当 `{{random}}`，每次重抽；3.1.0 和更早的版本不认） | 认（当 `{{random}}`） |
| `{{time}}`、`{{date}}`、`{{weekday}}`、`{{isodate}}`、`{{isotime}}` | 世界书新对话认（含它的常驻条目每轮算）；开场白**不认** | 认；日期写成「2026年12月15日」，星期写成「星期二」 |
| `{{lastMessage}}`、`{{lastUserMessage}}`、`{{lastCharMessage}}` | 世界书新对话认；开场白**不认** | 认 |
| `{{description}}`、`{{personality}}`、`{{scenario}}`、`{{persona}}`、`{{mesExamples}}` | 世界书新对话认（字段里再写的卡字段宏不展开）；开场白**不认** | 认 |
| `{{noop}}`、`{{original}}` | 世界书新对话认（`{{original}}` 是空）；开场白**不认** | 认 |

不认的宏原样发给模型。要老版本、老对话也一样，世界书里只写第一组到第五组，开场白里只写前三组。

## 世界书

CicaTavern 支持：常驻和关键词条目、`/正则/` 关键词、次要关键词和它的逻辑、区分大小写、整词匹配、概率、顺序、角色定义前后、`@D` 聊天中按深度、EJS 和 `@@activate` 这类写法、`[InitVar]` 初始变量。

不一样的（`#book-st-compat`）：

- 分组和组权重、粘性、冷却、延迟、单条的扫描深度、向量化：不用。字段保留，导出带回去。
- 作者注释前后的常驻条目放在固定前缀最后，每轮附一句提醒。
- 关键词条目不管设在角色定义前还是后，都在触发的那一轮随消息发送。
- 扫描深度按应用设置或这本书自己的设置。

细节和写法见 [./worldbook.md](./worldbook.md)、[./prompt-assembly.md](./prompt-assembly.md)。

## 正则

照 SillyTavern 的规则执行：作用于 AI 回复和用户输入，仅格式显示 / 仅格式提示词，深度，修剪，查找里的宏，捕获组和 `{{match}}`。不一样的（`#regex-st-compat`）：

- 作用于世界书的正则只在勾了「仅格式提示词」时运行。
- 作用于斜杠命令、推理的正则不运行；「编辑时运行」不用。
- 一条正则最多跑 250 毫秒，超时的跳过并记进错误日志；一条替换内容最多 600 万字。

见 [./regex.md](./regex.md)。

## 卡片界面两边都能用

CicaTavern 把回复里含有这些标签的那段 HTML 放进小窗：`<!doctype`、`<html`、`<head`、`<body`、`<style`、`<script`、`<div`、`<table`、`<section`、`<details`、`<svg`、`<canvas`、`<link`、`<iframe`、`<form`、`<button`，还有 ```` ```html ```` 代码块。SillyTavern 的酒馆助手要 ```` ```html ```` 代码块里的一整页：CicaTavern 导出给 SillyTavern 的状态栏，就是包成 ```` ```html ````、`<!DOCTYPE html>`、`<html><body>…</body></html>` 的样子。所以：

1. 显示正则（`markdownOnly: true`，`placement: [2]`）把模型写的标记换成 ```` ```html ```` 整页。
2. 用到 `CicaTavern` 的地方先判断，拿不到时给后备（空图、文字）。
3. 用 `@frame-ui` 只放一份代码时，小壳自己补上 SillyTavern 那一步：

````html
```html
<!DOCTYPE html>
<html><body>
<div class="hud" data-place="$1" data-mood="$2"><!-- @frame-ui --></div>
<script>
// CicaTavern 已经把 @frame-ui 的代码载进来了；SillyTavern 里自己从卡的世界书读出来运行。
if (!(window.CicaTavern && window.CicaTavern.frameUi)) {
  (async () => {
    const book = getCharWorldbookNames('current').primary
    if (!book) return
    const entries = await getWorldbook(book)
    const code = entries.filter(e => /^@frame-ui/.test(String(e.name || '').trim())).map(e => e.content).join('\n')
    if (code) new Function(code)()
  })()
}
</script>
</body></html>
```
````

- 整页里自己的脚本用到三个反引号时，4.0.0 起也能完整显示，条件是它们不在行首；更早的版本会在那里切断。要兼顾旧版，把它们拆开写。
- 在 CicaTavern 里，`@frame-ui` 的代码在小壳的 HTML 出来**之前**运行；按上面这样在 SillyTavern 里补载时，代码在 HTML **之后**运行，`DOMContentLoaded` 已经过去了。界面代码里找元素要两种都接得住：

  ```js
  const ready = fn => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', fn) : fn())
  ready(() => { /* 找 .hud、画界面 */ })
  ```

- 工具包样板 [../templates/card-frame-ui](../templates/card-frame-ui) 的小壳是一个 `<div>`，只在 CicaTavern 里显示，要两边用照上面改。
- 这段补载用的是酒馆助手 4.x 的 `getCharWorldbookNames`、`getWorldbook`，发布前在 SillyTavern 里试一次。

### 界面里再开页面

SillyTavern 里，界面和它自己开的 `<iframe>` 同源：里面的 `parent.开始()`、外面的 `frame.contentWindow.setState(…)`、`contentDocument`、共用的对象都能用。CicaTavern 4.0.1 起也这样，照原样写就行；更早的版本里各层互相隔开，里面只读得到聊天（`SillyTavern.chat`、名字、`saveChat`）和外面挂在 `frame.__host` 上的函数，叫一次返回一个 Promise；外面碰不到里面。

- 应用看界面的代码决定：自己往 `<iframe>` 里放页面（`srcdoc`、`text/html` 的 Blob 地址、`contentDocument.write`），代码里又有 `parent`、`frameElement`、`contentWindow`、`contentDocument` 的，里外互通；别的界面和以前一样。
- 代码从网址加载（`<script src>`、`import`、`fetch` 整页）时应用看不到，按旧办法载入，里外不通。要互通就把开页面的那段写在卡里。
- 用到 `AudioWorklet`、WebGPU（`navigator.gpu`）、`VideoEncoder` 这类编解码接口的界面不会互通：互通的界面里没有这几样。
- 里面的页面别写 `sandbox` 属性。写了又没有 `allow-same-origin` 的，和在 SillyTavern 里一样是隔开的。
- Firefox 和安卓手机上 Chrome 以外的浏览器里还没有互通（安卓应用和安卓上的 Chrome 有）。要在那里也能用，里外用 `postMessage` 说话，每个平台、每一版都行。
- 里外互通的界面和应用在同一个进程里：界面里的死循环、很长的同步计算会让整个应用停住。重活切成小段。
- 应用有没有让它互通、为什么没有，写在「错误日志」的开头。

### 楼层变量和开局消息

4.0.1 起这两种 SillyTavern 里的写法照样能用：

- `SillyTavern.chat[i].variables[swipe_id]` 有这一楼的变量（`stat_data` 等）。一楼的变量只给当前这一版，除第 0 楼外 `swipe_id` 总是 0。
- 开局页把消息放好（往 `#send_textarea` 写，或 `createChatMessages` 加一条玩家消息）、再点发送或 `triggerSlash('/trigger')`：中间清空了输入框，消息也不会丢。

## MVU 和状态栏

- CicaTavern 内置 MVU：`[InitVar]` 初始变量、`<UpdateVariable>` 里的 JSONPatch、旧版 `_.set()`、变量规则都照常，**不运行 MVU 脚本本身**。SillyTavern 里这些全靠酒馆助手加 MVU 框架脚本。
- 卡里带上 MVU 框架脚本两边都对：CicaTavern 看到地址里有 `MagVarUpdate` 就当成 MVU 框架不跑；工坊扫描也不把它算成「从网上加载代码」。「创作角色卡」做的卡带的就是这样一条（名字「MVU」，按钮「重新处理变量」「重新读取初始变量」，内容是一行 `import 'https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js'`）。
- 应用画的状态栏只有 CicaTavern 有。「创作角色卡」做的卡导出时另带一份正则画的状态栏，在 SillyTavern 里装了酒馆助手才显示；地图不带图、按片区排，头像、克制图和形态链不带（`#mvu-status-bar`）。
- 不经过应用、直接写文件时，这份正则要自己写，写法见 [./status-bar.md](./status-bar.md) 的「手写一份给 SillyTavern 的」，成品见样板 [../templates/card-mvu](../templates/card-mvu)。
- 写法细节见 [./mvu.md](./mvu.md)、[./status-bar.md](./status-bar.md)。

## 玩家名、人设和多角色

- 卡里写 `{{user}}` 或 `<user>`，别写死玩家的名字。CicaTavern 里玩家名来自「你的角色」，或者这张卡自己的玩家名（`extensions.cicatavern.user_name`，最多 24 字）；SillyTavern 用玩家当前的人设名。「创作角色卡」做的卡在创作者备注里写着该把用户名设成什么（`#forge-player-name`）。
- 「你的角色」能导出成 SillyTavern 角色管理的备份文件，也能导入那边的备份（`#writing-persona-import-export`）。
- CicaTavern 没有 SillyTavern 那种把几张卡拉进一个对话的群聊：多个角色写在一张卡里，CicaTavern 用角色名册分人、配图，「群聊」显示把台词画成气泡（`#faq-group-chat`）。这种一卡多人的写法 SillyTavern 也能玩。
- 「群像」（几位主角轮流扮演）是游戏规则的功能：变量里的 `群像.成员`、`群像.当前` 这些在 SillyTavern 里只是普通变量，没有切换、汇合的菜单，`CicaTavern.switchHero` 也没有（`#game-heroes`）。

## 怎么写一张两边都能玩的卡

1. 正文（设定、开场白、世界书）不依赖任何扩展就读得通。EJS、变量、界面都是加分项。
2. 世界书和开场白里的宏只用 `{{char}}`、`{{user}}`、`{{random}}`、`{{roll}}`；变量宏只用在世界书里。
3. 用 EJS 的，创作者备注写「SillyTavern 里要装提示词模板扩展」。
4. 用 MVU 的，卡里带 MVU 框架脚本；变量规则写在卡里的脚本里。创作者备注写「SillyTavern 里要装酒馆助手」。
5. 界面用显示正则换出 ```` ```html ```` 整页；`CicaTavern` 的功能都先判断再用；`@frame-ui` 小壳带上补载。
6. 卡的其他脚本只用 [../api/tavern-helper.md](../api/tavern-helper.md) 里两边都有的函数，不碰 SillyTavern 页面，不从网上加载代码。
7. 游戏规则、开场页、剧本、立绘场景 CG 当作 CicaTavern 的增强：没有它们，卡也能玩。
8. 不靠世界书的分组、粘性、冷却、延迟做核心玩法。
9. 玩家可能还在用 3.1.0 和更早的版本：发给别人用带头像的 PNG（旧版里没头像的 JSON 卡再导出会丢酒馆助手脚本）。
10. 两边各开一局试：CicaTavern 里看「检查这张卡」，SillyTavern 里看界面和变量有没有出来。

## 常见错误

- **在 SillyTavern 里变量、状态栏、EJS 条目全都没有**：多半是没写 `data.extensions.world`（见「要点」），或者导入时的三个提示（启用内置正则、启用酒馆助手脚本、导入世界书）有没点「是」的。
- **界面里直接调用 `CicaTavern.assetUrl(…)`**：SillyTavern 里报 `CicaTavern is not defined`，整个界面脚本停下。写成 `window.CicaTavern?.assetUrl?.({ … }) || ''`。
- **只用 `@frame-ui` 不写补载**：SillyTavern 里小壳是空的。照「卡片界面两边都能用」补上，或者那边就只显示文字。
- **界面 HTML 只是一个 `<div>`**：CicaTavern 里显示，SillyTavern 的酒馆助手不把它当界面运行，里面的脚本不跑。换成 ```` ```html ```` 整页。
- **世界书里写 `{{time}}`、`{{date}}`、`{{lastMessage}}`，指望之前开的对话也认**：CicaTavern 3.2.0 起新开的对话里才展开（含它的常驻条目每轮算）；之前开的对话原样发给模型，要玩家点「用新规则重建」。开场白里不认时间宏。
- **把规则写在 `extensions.cicatavern.game` 里就以为 SillyTavern 也有检定战斗**：那边整块不认。要在那边也有，用世界书和变量另外写。
- **卡的玩家名写死成某个名字**：两边的人设对不上。写 `{{user}}` 或 `<user>`。
- **在 3.1.0 和更早的版本里，没头像的 JSON 卡改完再导出**：导出的文件没有酒馆助手脚本和别的扩展字段，事后配头像也补不回来。更新应用后把原来的 JSON 再导入一次、选「更新这张卡」，再导出就全了。
- **以为卡包（zip、.cicapack）能直接拖进 SillyTavern**：那边要解压后导入里面的 `card.png`，立绘场景另用 .charx 带。
- **Risu 卡导到 SillyTavern 后 `{{#if}}` 不算了**：CicaTavern 会算，换个应用就不一定。两边都要用的条件改成 EJS 或世界书关键词。
- **拿 `getPresetManager()` 是不是 `null` 判断「这里是 CicaTavern」**：4.0.1 起不是 `null` 了，走的就是 SillyTavern 那条路，上面写的都能用。要认应用本身，看有没有 `window.CicaTavern`。
- **读别的预设没写 `await`**：在 SillyTavern 里没事，这里报「要等一下才读得到」。加上 `await`，两边都对。
- **把 MVU 框架脚本删了**：CicaTavern 里照常，SillyTavern 里变量不更新。留着它。

## 在 SillyTavern 里

这一篇整篇讲的就是两边的差别，见上面的汇总表。

## 相关

- [./scripts.md](./scripts.md)、[./ejs.md](./ejs.md)、[./mvu.md](./mvu.md)、[./status-bar.md](./status-bar.md)、[./macros.md](./macros.md)、[./worldbook.md](./worldbook.md)、[./regex.md](./regex.md)、[./prompt-assembly.md](./prompt-assembly.md)、[./forge-cards.md](./forge-cards.md)
- [../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md)（「同一张卡在 SillyTavern 里」一节）、[../tutorial/02-带素材的卡（文件包）.md](../tutorial/02-带素材的卡（文件包）.md)、[../tutorial/04-游戏规则.md](../tutorial/04-游戏规则.md)
- [../spec/card.md](../spec/card.md)：卡的字段表；[../api/cicatavern.md](../api/cicatavern.md)、[../api/tavern-helper.md](../api/tavern-helper.md)
- 帮助资料（CicaTavern 仓库 `docs/help/features.md`，`#faq-group-chat` 在 `docs/help/faq.md`）：`#card-export`、`#card-export-charx`、`#card-export-pack`、`#card-edit-export`、`#forge-export-st`、`#card-import`、`#card-import-zip`、`#risu-cards`、`#card-ejs-template`、`#mvu-variables`、`#mvu-status-bar`、`#card-cover`、`#card-ui-frames`、`#regex-st-compat`、`#book-st-compat`、`#book-variable-macros`、`#forge-player-name`、`#writing-persona-import-export`、`#game-heroes`、`#faq-group-chat`、`#chat-export-sillytavern`、`#preset-post-mode`、`#preset-thinking`、`#sim-gameplay`
