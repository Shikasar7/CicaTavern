# CicaTavern 插件开发指南

这份文档写给 AI 编程助手，也写给自己动手的作者。照着写，插件能装上、能过审，按钮和面板都能出来。

内容照 2026-12 的代码写。代码在哪一处决定了某条规矩，文中会写出文件名，有疑问以代码为准。给玩家看的说明在 `docs/help/features.md` 的插件一节。样板、打包和检查命令、分批存储的完整接口在[创作者工具包](https://github.com/CicaTavern-Workshop/creator-kit)（[国内镜像](https://cnb.cool/cicatavern/workshop/creator-kit)）。

---

## 0. 先记住这几条

1. 插件是一个 JSON 文件，`format` 必须是 `"cicatavern-plugin"`。
2. 插件可以带酒馆助手脚本、右栏面板、设置页、占满应用的整页、模拟经营的盘面或独立悬浮页。只有悬浮页、没有脚本也可以。
3. **按钮写进脚本设置的 `button.buttons`**。代码里 `replaceScriptButtons([{ name: '…' }])` 这样直接写出名字的，也会读出来；名字放在变量里或拼出来的读不到（详见第 3 节）。
4. 文件里**没有**声明能力的字段。程序读你的代码，认出用了哪些函数，就算声明了哪些。认不出来的调用，运行时会被拦下。
5. 联网只能连代码里**写出完整地址**的主机，比如 `https://api.example.com/...`。
6. 不要从网上加载代码。官方工坊不收。
7. 装上后先关着。玩家看过它能做什么，在 设置 → 更多 → 插件（从工坊装的，也可以在 工坊 → 已安装）里自己打开。没经过官方审核的标「未审核」，打开前多问一句。
8. 用到「自己发送」「调用模型」「联网」「改写请求和回复」的，投稿时每项要写一句理由。
9. 要在发给模型之前改请求、在回复存下之前改回复、或者回复断掉时补救，用服务器沙盒里的 `CicaTavern.transport.register`（第 4.4 节），只有插件能用。
10. 要决定每一轮带哪些记忆、或者把插件自己存的记忆带给模型，用 `CicaTavern.memory.provideRecall`（第 4.5 节，4.0.1 起）：存进对话、重新生成照用，比在请求钩子里塞文字好。
11. 要在页面关着时也自己做事（每几轮整理一次、停下来以后查资料），用后台任务 `CicaTavern.background.register`（第 4.6 节，4.0.1 起）。服务器上只有它能联网。

---

## 1. 插件文件

### 1.1 整体结构

```text
{
  "format": "cicatavern-plugin",   必填，写错就不认
  "version": 1,                    写 1（现在不检查，导出时总是写 1）
  "name": "记分板",                插件名
  "about": "一段说明",             给玩家看的介绍
  "release": {                     可选，见下
    "id": "jifenban", "version": "1.0.0", "changes": "这一版改了什么"
  },
  "provides": [                    可选，见 5.4「和别的插件互通」
    { "type": "contacts.list", "about": "联系人" }
  ],
  "scripts": [ … ],                酒馆助手脚本，见 1.2
  "pages": {                       可选，见 1.3
    "panel":    { "title": "…", "html": "…" },
    "settings": { "title": "…", "html": "…" },
    "page":     { "title": "…", "html": "…" },
    "overlay":  { "title": "…", "html": "…" }
  }
}
```

`scripts` 和 `pages` 至少要有一样。都没有，文件会被拒。

`release` 是发布信息，可以不写：`id` 是投稿时的条目名（不带作者短名），`version` 是作品的版本（上面的 `version` 是格式版本，一直写 1），`changes` 最多 600 字。应用靠 `id` 认出装着的旧版（改了名字也认得），发布更新时预填版本和改了什么。它不当作身份：替换前照样会问。写错的一项会忽略并提醒。

`requires.app` 是最低应用版本。包含悬浮页的文件应写 `"requires": { "app": "3.2.1" }`，工坊源还会标记必需特性 `pluginOverlayV1`。带整页（`pages.page`）、带经营盘面（`pages.simBoard`）、写了 `provides`、用到 `CicaTavern.plugins`，在悬浮页以外用到 `CicaTavern.navigation`、`library`、`ui.open`，或在悬浮页里用到 5.5 节第 8 条那些接口的写 `4.0.0`：旧版应用没有它们。若还用到更晚才有的功能，按其中最高的版本填写。

文件顶层的其他字段（比如设计稿里的 `uses`、`hosts`、`why`，或者顶层的 `data`）**都不读**。能力由程序从代码里认（第 2 节），理由在投稿时填（第 8 节），脚本自己的初始数据写在每段脚本的 `data` 里。

### 1.2 `scripts` 里的每一项

和酒馆助手（Tavern Helper）导出的脚本一样：

| 字段 | 说明 |
| --- | --- |
| `type` | 写 `"script"`。 |
| `id` | 随便一个字符串，最多 80 字。 |
| `name` | 脚本名。装上后变成「插件名/脚本名」。 |
| `content` | 脚本代码，必须是字符串。没有 `content` 的项直接跳过。 |
| `enabled` | 写 `true`。装上时一律改成关，跟着插件的总开关走。 |
| `button` | `{ "enabled": true, "buttons": [{ "name": "按钮名", "visible": true }] }`。按钮就写在这里。 |
| `info` | 作者说明，最多 4000 字。 |
| `data` | 这段脚本自己的初始变量，`getVariables({ type: 'script' })` 从这里开始。 |

旧版酒馆助手把按钮写在脚本旁边的 `buttons` 数组里，也认，但新写的请用 `button.buttons`。

### 1.3 `pages`

支持以下键：

- `overlay`：独立悬浮页。使用下文 5.5 节的专用接口，不继承普通脚本环境。
- `panel`：右栏里的一块面板。
- `settings`：设置 → 更多 → 插件 里这个插件的设置页。
- `page`：打开时占满应用的整页（4.0.0 起），见 5.4 节。
- `simBoard`：模拟经营的盘面，代替应用自带的那块（4.0.0 起），见 5.4 节「换掉经营盘面」。

每个都是 `{ "title": "…", "html": "…" }`。`html` 是一整页 HTML，可以带 `<style>` 和 `<script>`。其他键名不认。

### 1.4 上限，和会被拒的情况

照 `server/plugins.mjs`（`PLUGIN_LIMITS`）、`server/preset-scripts.mjs` 的 `keptScripts` 和 `server/http.mjs`。字数按 JavaScript 的 `length` 算：

| 项目 | 上限 / 规则 | 超了会怎样 |
| --- | --- | --- |
| 插件名 `name` | 40 字。连续空白并成一个空格。`/`、`\` 换成 `-`。 | 截断、替换。空的叫「插件」。和已装的插件或玩家自己的全局脚本重名时，自动加 ` (2)`。从文件装的像是已有插件的新版时，会先问替换还是另装一份（见 7.1）。 |
| 说明 `about` | 1000 字 | 截断 |
| 脚本数 | 一个插件最多 20 段 | 整个文件拒收（400） |
| 脚本代码总长 | 所有脚本加起来 8,000,000 字 | 整个文件拒收（400） |
| 脚本名 | 40 字，不能有 `/` | 截断、替换。空的叫「脚本1」「脚本2」…… |
| 装上后的全名「插件名/脚本名」 | 60 字 | 按钮条和脚本说明里截到 60 字。插件名和脚本名合起来控制在 60 字以内 |
| `info` | 4000 字 | 截断 |
| 每段脚本的按钮 | 设置里最多 20 个；按钮名最多 40 字；**按钮条上每段脚本最多显示 6 个** | 名字超过 40 字的截到 40 字；多的按钮不显示 |
| 脚本 `data` | 转成 JSON 后 200,000 字 | 整个丢掉 |
| 页面 `html` | 每页 2,000,000 字 | 整个文件拒收（400）。空的页面跳过 |
| 页面 `title` | 30 字 | 截断 |
| 已装插件数 | 30 个 | 拒绝安装（409）：先卸载几个 |
| 全局脚本总数 | 玩家自己的加上所有插件的，一共 40 段 | 拒绝安装（400），写明超出几个 |
| 上传文件 | 请求体 40 MB | 拒绝（413） |

面板或设置页超过 500,000 字、脚本超过 10 段的插件，3.1.0 和更早的版本装不全。用量超过旧版上限，或者接近现在的上限时，安装前会列出各项用量再问一句。

整个文件被拒（400）的情况：

- 不是 JSON：「读不懂这个 JSON 文件。」
- 不是对象，或者 `format` 不是 `cicatavern-plugin`：「这不是 CicaTavern 的插件文件」。
- 超过上表里写着「整个文件拒收」的任何一项：写明哪一项超了多少。
- `scripts` 不是数组：「scripts 必须是数组」。
- 跳过不合格的脚本和页面以后，一个都不剩：「这不是 CicaTavern 的插件文件」。

### 1.5 装进去以后

- 脚本进「全局脚本」列表（设置 → 写作 → 酒馆助手脚本），名字是「插件名/脚本名」，带插件编号。在那里只能看，不能单独开关和删除，跟着插件走。插件的开关在 设置 → 更多 → 插件；从工坊装的，工坊 → 已安装 里那一行也有开关，两处是同一份状态。
- 插件记录（开关、能力、地址、来源、是否审核过）放在全局脚本的列表里，页面另存一个文件。都进备份。
- 插件的所有框架（脚本、面板、设置页、整页）都以同一个身份 `plugin:插件编号` 问权限、存东西。编号是安装时定的，和名字无关：替换旧版时编号不变，改了名字，权限和存的数据也都在；「另装一份」是新编号，从头开始。

---

## 2. 能力（uses）

### 2.1 能力是读出来的，不是写出来的

程序用 `server/workshop/scan.mjs` 的 `scanPieces` 读插件的全部脚本和页面，按函数名认能力；再加上：带 `panel` 页就有「右栏面板」，带 `settings` 页就有「设置页」，带 `page` 页就有「整页」，带 `simBoard` 页就有「经营盘面」，带 `overlay` 页就有「悬浮窗」，脚本设置里有可见按钮就有「加按钮」（`server/plugins.mjs` 的 `scanPlugin`）。

从工坊装的，取「源里写的」和「应用自己读出来的」两者的并集，源不能少报。

运行时查能力和扫描用的是同一组表：`web/shared/th-api.js` 的 `frameNeed`（框架的请求）、`SLASH_NEEDS` / `SLASH_SENDS` / `SLASH_INPUT`（斜杠命令）、`sandboxNeed`（服务器沙盒的请求），有测试把每个函数、每条命令都跑一遍和扫描对照。所以**运行时会查的，扫描都认得**。前提是代码里用原名直接调用。下面这种写法扫描看不见，运行时照样要查，结果就是被拦：

```text
globalThis['inject' + 'Prompts']([...])   ✗ 扫描看不见，调用时报「没有声明」
injectPrompts([...])                      ✓
```

反过来，扫描是照字面找的，**注释和字符串里的字也算**：注释里写了 `fetch(`，就会多列一项「连接网络」；自己的函数叫 `generate`，就会多列「自己调用模型」。装上后对一对，多出来的去代码里（包括注释）找。

### 2.2 能力清单

照 `server/workshop/scan.mjs` 的 `SIGNS`、`SLASHES`：

| 代号 | 玩家看到的说法 | 程序认的函数和写法 | 程序认的斜杠命令 | 没声明时 |
| --- | --- | --- | --- | --- |
| `vars` | 读写这段故事的状态数值 | `getVariables` `replaceVariables` `insertOrAssignVariables` `insertVariables` `updateVariablesWith` `deleteVariable` `getAllVariables` `Mvu.` `chatMetadata` | `/setvar` `/getvar` `/addvar` `/incvar` `/decvar` `/flushvar`，和对应的全局变量命令 `/setglobalvar` 等 | 页面上：改对话变量、全局变量被拦。服务器上：改的变量不保存。 |
| `messages` | 读和修改最近的几条消息 | `getChatMessages` `setChatMessage` `setChatMessages` `createChatMessages` `deleteChatMessages` `rotateChatMessages` `refreshOneMessage` `formatAsDisplayedMessage` `getLastMessageId` | `/message` `/messages` `/sendas` `/cut` `/del` `/hide` `/unhide` `/hideold` | 改消息、改开场被拦 |
| `book` | 修改这段故事用的设定和正则 | `getLorebook…` `setLorebook…` `createLorebook…` `replaceLorebook…` `updateLorebook…` `deleteLorebook…`；`getWorldbook…` `createWorldbook…` `createOrReplaceWorldbook…` `replaceWorldbook…` `updateWorldbook…` `deleteWorldbook…`；`getCharWorldbookNames` `rebindCharWorldbooks` `rebindChatWorldbook` `getOrCreateChatWorldbook`；`setChatLorebook` `getOrCreateChatLorebook`；`getTavernRegexes` `replaceTavernRegexes` `updateTavernRegexesWith` `formatAsTavernRegexedString` | `/createentry` `/getentryfield` `/findentry` `/setentryfield` | 读写设定、正则被拦 |
| `inject` | 给模型加额外的指示 | `injectPrompts` `uninjectPrompts` `setExtensionPrompt` | `/inject` | 被拦 |
| `audio` | 播放声音 | `new Audio` `<audio>` `AudioContext`、`CicaTavern.voice.speak` / `.stop`；`playAudio` `pauseAudio` `replaceAudioList` `appendAudioList` `setAudioSettings` `getAudioList` `getAudioSettings` `getCurrentAudio` `audioPlay` `audioImport` `audioSelect` `audioEnable` | `/audio…` | 被拦 |
| `buttons` | 在输入框上方加按钮 | 设置里的 `button.buttons`；代码里 `replaceScriptButtons` `appendInexistentScriptButtons` `getScriptButtons` `getButtonEvent` `eventOnButton` `updateScriptButtonsWith` | `/qr…` | 按钮条上不显示这个插件的按钮 |
| `send` | 自己替你发送消息 | `SillyTavern.sendMessage` `SillyTavern.generate`、带 `refresh` 的 `sendMessage(…)` / `createChatMessages(…)`、`#send_but`（酒馆的发送按钮） | `/send` `/sys` `/swipe` `/trigger` `/regenerate` `/continue` | 被拦 |
| `history` | 读这段对话的全部内容（4.0.0 起） | `CicaTavern.chat.messages` | | 被拦 |
| `memoryWrite` | 往记忆簿里加、改、删条目（4.0.0 起） | `CicaTavern.memory.add` `.update` `.remove` | | 被拦 |
| `model` | 自己调用模型（每次都计费） | `CicaTavern.model`（4.0.0 起）、`generate( `generateRaw(` `generateText(` `SillyTavern.generateQuietPrompt(` | `/gen` `/genraw` | 被拦 |
| `net` | 连接网络 | `fetch(` `XMLHttpRequest` `new WebSocket` `new EventSource` `$.ajax` `$.get` `$.post` `$.getJSON` `axios` `sendBeacon` | | 经 CicaTavern 转发被拦；浏览器直连本来就只能连声明过的主机 |
| `presets` | 新建、修改、切换和删除预设（4.0.0 起） | `CicaTavern.presets`；`createPreset` `createOrReplacePreset` `replacePreset` `updatePresetWith` `setPreset` `deletePreset` `renamePreset` `loadPreset` `importRawPreset`；酒馆自己的 `getPresetManager()`（4.0.1 起；`getPresetManager('reasoning')` 不算） | | 被拦 |
| `personas` | 新建、修改、切换和删除你的人设（4.0.0 起） | `CicaTavern.personas`；`createPersona` `createOrReplacePersona` `replacePersona` `updatePersonaWith` `deletePersona`；`getPersona(…)` 读的不是 `'current'` 时 | | 被拦 |
| `characters` | 新建、修改和删除角色卡，不删对话（4.0.0 起） | `CicaTavern.characters`；`createCharacter` `createOrReplaceCharacter` `replaceCharacter` `updateCharacterWith` `deleteCharacter` `importRawCharacter` `importRawChat`；`getCharacter(…)` 读的不是 `'current'` 时；酒馆自己的 `writeExtensionField`（4.0.1 起） | | 被拦 |
| `books` | 新建、修改和删除世界书，改哪些书在用（4.0.0 起） | `CicaTavern.books`；`deleteWorldbook` `deleteLorebook` `rebindGlobalWorldbooks` `rebindCharWorldbooks` `setCurrentCharLorebooks` `setLorebookSettings` `importRawWorldbook`；酒馆自己的 `loadWorldInfo` `saveWorldInfo`（4.0.1 起） | | 被拦 |
| `prepare` | 发送前读取输入和最近可见消息（默认 12 条，最多 50 条），临时补充资料 | `CicaTavern.sendPipeline`（4.1.0 起） | 调模型另需 model | 首次询问；拒绝不影响普通发送 |
| `transport` | 改写发给模型的请求和收到的回复 | 脚本里调用 `CicaTavern.transport.register(`（完整名字；`CicaTavern?.transport?.register?.(`、`CicaTavern['transport'].register(`、`CicaTavern?.['transport']?.['register']?.(`、模板字符串 `${…}` 里的也认）。注释、字符串、正则字面量里的，叫 `transport` 的普通变量都不算；只有插件的脚本算，卡和预设里一样的代码不算 | | 钩子不调用（第 4.4 节） |
| `system` | 读剧情存档和记忆簿 | 代码里 `CicaTavern.context`、`CicaTavern.memory`、`CicaTavern.vn`、`CicaTavern.voice.onSpeak`（3.2.0 起；只有插件的算） | | 读接口被拒、通知收不到 |
| `recall` | 读这段对话和记忆簿，决定每轮想起哪些（4.0.1 起） | 脚本里调用 `CicaTavern.memory.provideRecall(`（认法和 `transport` 一样）；同时会列出 `system` | | 不调用，用应用自己挑的（第 4.5 节） |
| `background` | 页面关着时也自己运行（每几轮，或空闲时）（4.0.1 起） | 脚本里调用 `CicaTavern.background.register(`（认法和 `transport` 一样） | | 不登记，不运行（第 4.6 节） |
| `compact` | 代替应用写剧情存档，会读到要压缩的剧情（4.0.1 起） | 代码里 `CicaTavern.compaction` | | 登记不上，由应用写（第 5.4 节） |
| `remote` | 从网上加载代码运行 | `<script src="https://…">`、`import('https://…')`、`$.getScript('https://…')` 加载的不是常见库，或者 `eval(await fetch(...))` | | 官方工坊直接退回 |
| `overlay` | 独立悬浮窗 | 带 `pages.overlay` | 开启插件 | 不创建小窗 |
| `navigationRead` | 卡片和对话摘要 | `CicaTavern.navigation.cards/chats/current/recent/avatar/onChange`（悬浮页以外 4.0.0 起） | | 不返回列表或通知 |
| `navigationSwitch` | 切换卡片或对话 | `CicaTavern.navigation.openCard/openChat`（悬浮页以外 4.0.0 起） | 要玩家刚点过 | 不跳转 |
| `appUi` | 应用提示、对话框和功能入口 | 悬浮页的 `CicaTavern.ui.toast/dialog/open`；别处只有 `ui.open`（4.0.0 起） | 除提示外要玩家刚点过 | 不弹出 |
| `libraryEdit` | 整理卡片、改对话标题 | `CicaTavern.library.updateCard/renameChat`（悬浮页以外 4.0.0 起） | 要玩家刚点过，每次由应用问玩家 | 不修改 |
| `panel` | 在右栏放一块面板 | 带 `pages.panel`，或代码里 `CicaTavern.panel` | | 没有面板 |
| `settings` | 在 设置 → 更多 → 插件 里放自己的设置页 | 带 `pages.settings`，或代码里 `CicaTavern.settingsPage` | | 没有设置页 |
| `page` | 有自己的整页，打开时占满应用（4.0.0 起） | 带 `pages.page`，或代码里 `CicaTavern.page` | | 没有整页 |
| `simBoard` | 换掉模拟经营的盘面（4.0.0 起） | 带 `pages.simBoard` | | 用自带盘面 |
| `game` | 操作这张卡的游戏和经营（4.0.0 起） | `CicaTavern.simAct`、`switchHero`、`openSlab`、`spar`（剧情切磋另要 `send`） | 打开随身册、试招和撤不回来的事要刚点过；撤不回来的事每张卡问一次 | 不执行 |
| `plugins` | 和别的插件互相发消息、要数据（4.0.0 起） | 文件里写了 `provides`，或代码里 `CicaTavern.plugins` | | 发不出、问不到，也收不到 |

斜杠命令写在 `triggerSlash('…')` 的开头、管道 `|` 后面、换行后面，都认得。

容易弄错的几条：

- `/sendas` 是替角色加一条消息，不开始新的一轮：算 `messages`，**不算** `send`。`/hideold` 也算 `messages`。
- 往输入框里写东西（`/setinput`、`/narrator`，或者用 jQuery 改酒馆的输入框 `#send_textarea`）：输入框里的内容会作为玩家的话发出去，所以要 `messages` 或 `send` 之一。代码里已经有 `send` 的写法就不再加；否则扫描记成 `messages`。
- 点酒馆的发送按钮 `#send_but` 算 `send`。
- `book` 只管这段对话读到的世界书和正则；`books` 才是玩家的世界书库。`deleteWorldbook`、`rebindCharWorldbooks` 这类名字两项都会记上。
- 四组接口先取出来再用也认得：`const { presets, books } = CicaTavern`。别的接口要写全名。
- `getVariables({ type: 'script' })` 读写的是脚本自己的变量，运行时不查；但扫描只看函数名，插件照样会显示 `vars`。

另外两条：

- **常见库按库名认，不按网站认**（`server/workshop/scan.mjs` 的 `PLAIN_LOAD`）：地址里有 jquery、lodash、vue、chart.js、three 这类库名的，或者是 `.css`，才算常见库。放在 jsdelivr、unpkg 这些网站上的**自己的代码**，照样算 `remote`。
- **联网地址**：代码里 `http(s)://`、`ws(s)://` 开头的地址，主机名记下来，就是插件「会连接」的名单（`hostsIn`）。规则：
  - 只认带域名后缀的主机名（`api.example.com`）和 IP 地址。`localhost` 这种不带点的名字不记。
  - 常用库的网站（`cdn.jsdelivr.net`、`unpkg.com`、`cdnjs.cloudflare.com`、`code.jquery.com`、`fonts.googleapis.com` 等）不记。
  - 名单只记主机，不记端口。插件的框架只能连应用自己、这些库的网站和名单里的主机（内容安全策略，`web/render.js` 的 `framePolicy`），而且只放行默认端口：`https://api.example.com:8443/…` 这种带别的端口的地址会被浏览器拦下。
  - 地址要拼出来的，先在代码里把完整地址写成一个常量。
- **卡自己的功能**插件不能用，只剩一样：用 `getPresetManager('reasoning')` 存自定义的思考标签。调用会报「没有声明『卡自己的功能』」。改预设从 4.0.0 起插件也能用（`presets`）；随身册、切磋、群像切换从 4.0.0 起能用，见 5.4 的「游戏和经营」。

读写**插件自己的**东西不会被拦：`localStorage`、`getVariables({ type: 'script' })`、弹提示（`toastr`）、读对话。

### 2.3 被拦下时会发生什么

- 页面上：调用抛出错误「插件「X」没有声明「Y」，没有执行」。同一个插件、同一种能力，第一次被拦时还会弹一次提示，并记进 设置 → 更多 → 错误日志（`web/app.js` 的 `pluginNeeds`）。
- 服务器沙盒里：调用抛出错误，记进错误日志；没声明 `vars` 时，脚本改的变量不保存（`server/card-scripts.mjs` 的 `mayDo`）。
- 两边的 `error.code` 都是 `undeclared`。声明了、但玩家在「权限…」里关掉的，是 `not-allowed`（见 2.4），那种情况不弹提示，也不记错误日志。

### 2.4 玩家在「权限…」里能管什么

设置 → 更多 → 插件 → 这个插件的「权限…」。4.0.0 起，插件声明的每一项能力都列在里面，按插件编号记，页面和服务器两边共用。

**大部分能力是一个开关**，装上就开着，不弹窗问。玩家关掉以后：

- 对应的调用抛出错误，`error.code` 是 `not-allowed`。`CicaTavern.navigation`、`library`、`ui.open` 和悬浮页自己的那几个照旧是 `NOT_ALLOWED`。
- 不弹提示、不记错误日志。没接住的 `not-allowed` 也不会报给玩家。
- 关掉 `net`，框架连不上任何主机；关掉 `panel`、`settings`、`page`、`simBoard`、`overlay`，对应的页面不出现；关掉 `inject`，加过的指示一起清掉；关掉 `vars`，脚本改的变量不保存；关掉 `messages`，改不了消息。框架里本来就有的最近几条消息和变量照样读得到。
- `CicaTavern.has()` 照样是 `true`：它说的是这一版应用有没有这个接口。要不要用，看调用的结果。

所以每个调用都要接住错误，关掉一项时其余功能照常：

```js
try {
  const { messages } = await CicaTavern.chat.messages({ limit: 50 })
  draw(messages)
} catch (error) {
  if (error.code === 'not-allowed') draw([]) // 玩家关掉了「读整段对话」：少一块内容，别反复试
  else throw error
}
```

**会花钱、替玩家说话的三项**是「用到时再问 / 允许 / 不允许」，第一次用到时问玩家一次：

| 项 | 什么时候问 | 说明 |
| --- | --- | --- |
| 自己发送 | 插件不是在玩家刚点过它之后，就要把输入框里的内容发出去 | 玩家刚在插件的框架里点过一下，算玩家自己发的，不问。两次发送至少隔 3 秒。 |
| 调用模型 | 页面框架里第一次调 `generate` / `generateRaw` / `CicaTavern.model.generate` | `CicaTavern.model.generate` 按插件算：同时 2 次、每分钟 10 次，回复正在写时也能调。`generate` / `generateRaw`：页面上同一时间只能跑一个，每分钟最多 10 次（所有卡、预设、脚本和插件合起来算），正在写回复时不能调。服务器沙盒里的脚本不问玩家：要先在「权限…」里允许「调用模型」，否则调用报错，记进错误日志。允许以后，服务器沙盒里每个插件每分钟最多 6 次、每个事件最多 3 次。有后台任务的插件，第一次发送前（或玩家点「现在跑一次」时）就问这同一个问题（第 4.6 节，4.0.1 起）。 |
| 改写请求和回复 | 有 `transport` 钩子的插件开着时，第一次发送前 | 回答记在运行酒馆的那台电脑或手机的数据目录里，多端同步不带，连到同一台酒馆的页面共用。 |

**经 CicaTavern 联网不再问。** 浏览器直接连不上（多半是对方不允许网页直接调用）时，改由应用替它连：只能连声明过的主机，玩家在「权限…」里拦掉的除外。GET/HEAD 会自动重发；其他请求这一次不重发，玩家要再点一次。写的是域名、实际却指向这台电脑或局域网时，还是问一次。

**更新不动玩家的选择。** 替换或更新插件以后，开关、回答、关掉的能力都照旧，插件也不会被关掉。新版多出来的能力默认开着，在「权限…」里标「新」；多出来的是上面三项时，第一次用到再问。卸载才会清掉全部回答。

---

## 3. 按钮

### 3.1 规则

- **按钮写进脚本设置的 `button.buttons`。** 这种写法以前能用，以后也能用。
- 代码里 `replaceScriptButtons([...])`、`appendInexistentScriptButtons([...])` 调用里**直接写出来的**按钮名，也会读出来，和设置里写的一样上按钮条（`server/helper-scripts.mjs` 的 `codeButtons`）。前面带不带脚本 id 都行。
- `button.enabled` 写成 `false`，这段脚本的按钮都不显示。
- 这是从代码文字里读的，不是运行时：这两个函数跑起来什么也不做（`web/compat.js` 里是空函数）。所以下面这些读不到：名字放在变量里、运行时拼出来的；写在注释或字符串里的调用；`visible: false` 的；代码 400,000 字以后的。运行时改名、增删按钮也不生效。这些情况把按钮写进设置。
- **按钮名照原样保留**（`web/shared/th-api.js` 的 `buttonName`、`buttonLabel`）：两个空格、长名字都不改，按下去发出的就是原名，所以 `getButtonEvent('…')` 里照抄原名就行。按钮上显示的是整理过的名字（连续空白并成一个，去掉控制文字方向的字符），最多 30 字，超了显示省略号；完整的名字在鼠标悬停的提示里。原名超过 40 字会被截到 40 字，按下去用的也是截过的名字，所以名字别超过 40 字。
- 代码用 `eventOn(getButtonEvent('按钮名'), fn)` 或 `eventOnButton('按钮名', fn)` 听按钮。这里 `getButtonEvent` 直接返回按钮名本身，两种写法等价，在酒馆助手里也能用。

### 3.2 最小例子

一段脚本，一个按钮，按一下弹个提示：

```text
"scripts": [{
  "type": "script",
  "id": "hello",
  "name": "打招呼",
  "enabled": true,
  "content": "eventOn(getButtonEvent('你好'), () => toastr.info('你好！'))\n",
  "button": { "enabled": true, "buttons": [{ "name": "你好", "visible": true }] },
  "data": {}
}]
```

完整可装的例子见第 9 节「记分板」。

### 3.3 按钮什么时候出现

全部满足才出现：

1. 插件开着，没有被锁。
2. 有对话开着。
3. 插件有 `buttons` 能力（设置里写了可见按钮就自动有）。
4. 这段脚本在页面上跑，或者在服务器沙盒里跑（两种都有按钮，见第 4 节）。
5. 是这段脚本前 6 个可见按钮之一。6 个的上限是设置里的和代码里读出来的加在一起算，设置里的排前面，同名的只算一次。

### 3.4 按下去以后

- 页面脚本：脚本的框架在打开对话约 0.8 秒后建好。按钮把事件发进这个框架，你的 `eventOn` 收到。
- 脚本往自己的页面上画了东西（往 `document.body` 里加内容），会显示成窗口：按钮刚按过就是大窗口，否则缩成右下角的小窗。什么都不画就不显示窗口。
- 玩家点「收起」收起过的窗口，这台设备记着：之后脚本再画东西也只在屏幕边上亮一个小标签，换对话、刷新都一样，直到玩家按这段脚本的按钮、点那个标签，或者在插件自己的面板、设置页里点了按钮让插件打开它（`CicaTavern.scriptWindow.open`，见 5.4）。
- 服务器沙盒脚本：按钮是服务器上的一个事件，名字就是按钮名。

---

## 4. 脚本跑在哪

### 4.1 两个地方

程序按代码决定（`server/helper-scripts.mjs` 的 `runsOnServer`）：

| | 服务器沙盒 | 页面框架 |
| --- | --- | --- |
| 什么脚本 | 听 MVU 事件（`Mvu.events…`、`mag_variable_update_ended` 等），而且不碰页面（不用 `document.`、`window.parent`、`$('…')` 之类）；同时登记斜杠命令的，命令那部分另在页面上运行 | 其他所有脚本 |
| 什么时候跑 | 每轮变量更新时，跟着事件跑 | 打开对话时启动，对话开着就一直在；切换对话会重建 |
| 环境 | QuickJS 沙盒，内存 256 MB，空闲 5 分钟关掉 | 沙盒框架（没有同源权限），插件的每段脚本各一个，代码当 `<script type="module">` 运行 |
| 代码大小 | 所有服务器脚本合计 4,000,000 字 | 每段 8,000,000 字 |
| 适合做 | 跟着变量自动算东西 | 按钮、界面、联网、和玩家互动 |

没有对话开着时，脚本都不跑。设置页和整页例外：它们不依赖对话。

另外有两种脚本在服务器上各有自己的沙盒：请求钩子和挑记忆（第 4.4、4.5 节），一轮里跑，最多几秒，没有网络；后台任务（第 4.6 节），回复存好以后跑，能联网、能调模型，页面关着也跑。

启动顺序和酒馆一样：全局脚本（包括插件的）先，然后预设的，最后卡的。

### 4.2 页面框架里的环境

- 有酒馆助手 4.x 的大部分函数、`SillyTavern`、`TavernHelper`、`Mvu`、`toastr`、`tavern_events`。jQuery、lodash 等常用库按需从 CDN 加载。
- `localStorage`、`sessionStorage` 是替身：`localStorage` 按插件存在应用的数据文件夹里（不在浏览器里），`sessionStorage` 不保存。`document.cookie` 永远是空的。
- 酒馆自己的页面（`#chat`、`.mes`、菜单、扩展面板）不存在，找这些元素的代码不起作用。
- `getScriptId()`、`getScriptName()` 返回这段脚本自己的编号和名字；在面板和设置页里是空字符串。`getScriptButtons()` 返回空数组。

### 4.3 不能用的酒馆助手函数

这些函数在对应的地方没有，调用会报错或者不存在（`web/shared/th-api.js` 的 `MISSING`，有测试核对）。

**页面框架里没有的：**

`rotateChatMessages` `installExtension` `uninstallExtension` `reinstallExtension` `updateExtension` `importRawTavernRegex` `updateTavernHelper` `updateFrontendVersion`

预设、人设、角色卡和世界书的新建、修改、删除、绑定、导入，4.0.0 起页面框架里都有，和酒馆助手不一样的地方见 5.4 的「玩家的预设、人设、角色卡、世界书」。更早的应用里没有。

**服务器沙盒里没有的：**

`getChatHistoryBrief` `getChatHistoryDetail` `createCharacter` `createOrReplaceCharacter` `replaceCharacter` `updateCharacterWith` `deleteCharacter` `retrieveDisplayedMessage` `installExtension` `uninstallExtension` `reinstallExtension` `updateExtension` `importRawCharacter` `importRawChat` `importRawPreset` `importRawWorldbook` `importRawTavernRegex` `getLorebookSettings` `setLorebookSettings` `setCurrentCharLorebooks` `deleteLorebook` `createPersona` `createOrReplacePersona` `replacePersona` `updatePersonaWith` `deletePersona` `getPresetNames` `getLoadedPresetName` `loadPreset` `getPreset` `createPreset` `createOrReplacePreset` `replacePreset` `updatePresetWith` `setPreset` `deletePreset` `renamePreset` `updateTavernHelper` `updateFrontendVersion` `rebindGlobalWorldbooks` `rebindCharWorldbooks` `deleteWorldbook`

服务器沙盒里另外还没有页面：不能碰 DOM；`fetch` 直接拒绝，不能联网。要在服务器上联网，用后台任务（第 4.6 节）。

### 发送前异步准备（4.1.0 起）

要在发消息时等一次资料模型，又不改聊天记录，用 `CicaTavern.sendPipeline.register`，见[带取消和截断处理的完整示例](../creator-kit/tutorial/05-插件.md#prepare)。原生扩展在 `ctx.sendPipeline` 上登记；不要把资料拼进 `ctx.beforeSend` 的返回值，那会改掉玩家发言。也不要放进 `transport.beforeRequest`，那是短时沙盒，同一轮可能触发多次。

独立准备阶段由页面管理。每个登记项初次处理时先说明读取条数并征求同意，停用、卸载或关闭窗口会失效。插件的普通模型授权及限流仍有效。在「权限」关闭发送前准备可以阻止登记。插件作者要说明可能发送到哪些供应商、哪些内容会发送及额外用量。跳过只放弃正在执行的那一项，取消发送保留草稿。不是所有模型都支持；会保留会话的线路跳过，不把临时资料留到下轮。

### 4.4 请求钩子：`CicaTavern.transport.register`

调用了 `CicaTavern.transport.register(...)` 的插件脚本，程序把它分到单独的一类（`server/helper-scripts.mjs` 的 `registersTransport`，kind `transport`），只在服务器上这个插件自己的 QuickJS 沙盒里跑（`server/transport.mjs`），不在页面上跑，也不跟 MVU 事件跑。按钮、面板放在别的脚本里，一个插件可以两种都有。

```js
CicaTavern.transport.register({
  priority: 100,                 // 小的先跑，默认 100；一样的按安装顺序
  beforeRequest(ctx) { /* 返回要改的部分，或 null */ },
  afterResponse(ctx) { /* 返回新的正文字符串，或 null */ },
  onInterrupted(ctx) { /* 返回 { action: 'none' | 'continue' | 'retry' } */ },
})
```

沙盒里只有 `register`、`console`（什么都不打印）和 `ctx` 上的两个只读函数：`ctx.getStorage(key)` 读这个插件 `localStorage` 的当前快照（面板、设置页存的设置），`ctx.getChatStorage(key)` 读这段对话的分批存储，没有就是 `null`。每轮开始时读一次，面板改了设置，下一轮就读到。碰不到 Key、地址、请求头、代理、文件，不能联网，不能 `import`。

沙盒按对话分开：同一段对话里连着几轮，脚本里自己的变量还在；换到别的对话，脚本重新加载，变量从头开始。要跨对话记东西，用面板或设置页存进 `localStorage`，钩子里用 `ctx.getStorage` 读。

**什么时候跑：** 只在故事的每一轮（发出、继续生成、自动续写、断流补救的续写和重发）。压缩、长期记忆整理、帮手调用、插件自己的 `generate` 不调。只适用于能发消息列表的接口（OpenAI 兼容、Anthropic、Gemini 原生接口这类供应商）。

**时限：** 每个钩子每次最多 1500 毫秒，一轮里所有插件的钩子合计最多 3000 毫秒，到点强行打断。脚本加载（第一次用、换对话、代码改了的时候跑一遍顶层代码）也算在这 3000 毫秒里，每段脚本最多 1500 毫秒；时间不够没加载上的，下一轮再加载。顶层只放 `register`，别在那里做重活。抛错、超时、返回的格式不对，这一次就跳过这个插件，用它之前那一份接着走，记进错误日志。

**看用了多久（4.0.0 起）：** 设置 → 更多 → 插件 → 展开插件 →「最近运行」，列出最近一轮的加载、读数据，和每次调用的交接（把请求放进沙盒）、计算（你的代码，连带在沙盒里解开请求）、检查（核对返回的东西），以及结果：改了、没改、超时、时间已用完、出错、格式不对。请求越大，交接越久。iPhone 上沙盒是纯 JavaScript 的，同样的代码慢几十倍，时限却一样，重活要在 iPhone 上量。玩家点「复制诊断」能把这些数字发给你，里面没有对话、插件名和报错原文。

**`beforeRequest(ctx)`：**

- 输入：`{ meta, system, messages, options }`。`meta` 是 `{ chatId, turnKind: 'story' | 'continue', attempt, providerApi, modelId, stream, hasExternalTools, isContinue, rescueContext }`；`messages` 是 `{ role, content }`（`role` 有 `system`、`user`、`assistant`、`tool`；带工具时 assistant 有 `calls: [{ id, name, input }]`，tool 有 `results: [{ id, text, ok? }]`）；`options` 是 `{ stream, maxTokens, thinkingOff, effort }`。
- 返回（都可选，不给的不变）：`{ system, messages, tools, toolChoice, options: { stream, thinkingOff, effort }, streamReplaceRules, preserveTags }`。`options` 只认这三个，值不对就忽略，供应商不支持的照样不发。`toolChoice` 是 `'auto'`、`'none'`、`'required'` 或 `{ name }`。
- 玩家发了图片的消息（4.0.0 起）多一个 `pictures: [{ id }]`，没有图就没有这个字段；`content` 照旧是文字。只列这一次会发给模型的图。`id` 只在这一次请求里有效，插件看不到图片内容，也读不到文件。规矩：
  - 不管它就行：用 `{ ...message, content }` 改文字，图跟着走。只写了 `role` 和 `content`（没有 `pictures`）的，应用替你补回：消息的数量和角色都没变，按位置补；变了，文字没改的那条按文字补。玩家这一轮刚发的图还没着落时，放到最后一条玩家消息上；历史里补不回的，这一次不发，记一笔。
  - 要去掉图，写 `pictures: []`。要挪到别的玩家消息上，把 `{ id }` 写过去。同一张图只发一次，写了两处算前面那处。
  - 不能自己编：写了没给过你的 `id`，或者放到不是 `user` 的消息上，这一次就当这个插件没改。
- 应用工具（直连对话的文件工具）的结果，插件看到的是占位「（应用工具的结果，插件看不到）」，模型照样收到真实结果；带工具调用的 assistant 消息里插件看不到模型的签名和缓存标记。
- 返回的 `messages` 要过检查：角色合法；普通消息要有 `content`（带 `calls` 的 assistant 可以没有）；内容是字符串，或者内容片段：`text` 片段随便加，别的类型（图片之类）只能是应用原来给的那些；`tool` 消息的 `results` 要对应前面某条消息的 `calls`；总长不超过原来的 2 倍加 200,000 字。不合格就当这个插件没改。
- 原样留下的消息（和收到时一模一样，顺序不变）照应用原来的那条发出，带着签名、调用 ID、缓存标记；改过的消息里没改的工具调用也拿回自己的签名，占位的结果换回真实结果。插件自己写不出这些字段。
- 这一轮有应用自带的工具循环（直连对话的文件工具、联网搜索、应用帮助）时，插件的 `tools` 不用，记一笔。模型拒绝插件的工具时，不带工具重发一次（不会因此把这个模型记成不支持工具）。
- 多个插件依次传：上一个的结果是下一个的输入。`tools` 合在一起，`toolChoice` 取最后一个，`streamReplaceRules` 按顺序接起来。
- **只改这一次发出去的那一份**，不写回聊天记录。「重新生成」时钩子再跑一遍，结果可能不同：要稳定，结果就只由输入决定。
- 改了 `system` 或历史，提示词缓存会用不上，更贵。这一轮的错误日志会写「系统提示 / 历史被插件改过」。

**`streamReplaceRules`：** `[[from, to], …]`，只做字面替换（不是正则），每个位置最长的 `from` 先。流式时跨分片切开的 `from` 也照样换（末尾留最长 `from` 减 1 个字等下一片）。`preserveTags: ['UpdateVariable', 'script', 'style']` 这些标签里面不换（从 `<名字` 到对应的 `</名字`，不分大小写；里面又开了保护标签的，要等它们先闭合；没闭合就一直保护到结尾；`<名字 … />` 自闭合的只保护它自己）。规则不会跨过保护标签的开头去换。上限：1000 条，`from` 128 字、`to` 1024 字，合计 200,000 字，标签 50 个、每个 40 字以内、只能是字母数字下划线连字符；空的 `from` 丢掉，同一个 `from` 以后一条为准，超了截掉并记一笔。替换后的回复超过原文 4 倍（开头另有 4096 字余量）或 100 万字时，这一条回复不替换，显示和存下的都是模型原文，错误日志记一笔。屏幕上显示的和存下的正文用同一套实现处理（`server/stream-replace.mjs`）；供应商最后存下的和流式发来的不一样时（比如 Anthropic 联网时删掉搜索前的几句），页面按存下的那份重新显示。直连对话里应用的文件工具调用只从模型原文里认，替换出来的「调用」不会执行。

**`afterResponse(ctx)`：** 整轮写完（自动续写、补救也拼完）、存进对话之前。输入 `{ meta, text, calls, reasoning, stopReason }`：`text` 是要存下的整段正文，继续生成时前面原有的那段也在里面（`meta.isContinue` 为 `true`）；`calls` 是最后一段请求里插件工具的调用。返回新的整段正文字符串，或者 `null` 保持原样。多个插件依次处理。改过的正文就是存下的，回复写完时页面刷新成它。

4.0.1 起，模型只写了思考、没写正文时也会调它：`text` 是空字符串，`reasoning` 是思考全文（不看玩家有没有开「显示模型的思考过程」），`stopReason` 照实。返回了正文，就是普通的一轮；都没返回，这一楼留着，标「只有思考，没有正文」，玩家可以自己从思考里取。继续生成、用过文件工具或查过资料的回合不这样，照旧报「没有返回正文」。

**插件自己的工具：** 这一轮用的是插件给的 `tools`、模型只回了调用没写正文时，不报错，也不进应用的工具循环（应用不会去执行），把 `calls` 交给 `afterResponse`。有插件返回了非空的正文，就当这一轮的回复照常显示、存下；都没给，报「模型只返回了工具调用，插件没有给出正文」。

**`onInterrupted(ctx)`：**

- 什么时候调：`dropped`（流断了、没说结束）、`halfway`（说结束了但停在半句）、`empty`（空回复）、`error`（连接断开、超时、5xx）。
- 不调：模型的内容审查拦下的（`filtered`：结束原因或报错里是 SAFETY、PROHIBITED_CONTENT、RECITATION、content_filter、refusal 这些，空回复、写了一半、报错都一样）；400、401、403 和别的请求错误；玩家点了停止；写到输出上限的（照旧走自动续写）；这一轮用工具或查资料做过事的。
- 输入：`{ meta, kind, stopReason, partialText, errorType, errorMessage, providerStatus }`。出错时 `errorType` 是 `empty`（空回复）、`timeout`（上游太久没回应）、`server`（供应商 5xx）、`network`（连接断开或别的上游错误）之一，`errorMessage` 是应用自己写的一句说明，`providerStatus` 是供应商的状态码；供应商的原始报错不给插件（里面可能有地址、请求头和 Key），只记在本机的错误日志里。没出错（`dropped`、`halfway`）时这三项是 `null`、空字符串、`null`。
- 返回：`{ action: 'none' }` 照旧；`{ action: 'continue', nudge?, rescueContext? }` 以 `partialText` 为开头接着写（`nudge` 是给模型的续写说明，不给用应用自己的）；`{ action: 'retry', rescueContext? }` 清掉屏幕上的半截重发。两种都会先再过一遍 `beforeRequest`，`meta.attempt` 加 1、`meta.rescueContext` 是你给的值（能转成 JSON，最多 16 KB）。
- 每轮最多补救 2 次。几个插件都注册了时，按 `priority` 取第一个给出不是 `none` 的。每次补救都是一次新的模型调用，照常计费（被补救的那次、补救失败的那次也都算进这一轮的用量）；页面上显示「插件「名字」正在补救断掉的回复（第 n 次）」。

**不做的：** 为了躲开服务商内容检测而改写文字（可逆编码、把正文塞进工具参数、遇到审核换写法重发）。审核会退回这样的插件。

**预览：** 「查看当前对话的提示词」不跑钩子，下面注一句哪些插件会在发送时改写。

### 4.5 挑记忆：`CicaTavern.memory.provideRecall`（4.0.1 起）

每一轮新的话发出去之前，应用从记忆簿里挑出相关的几条，放进这一轮消息的 `<往事>`。插件可以换掉这份名单，也可以放进自己存的记忆。

```js
CicaTavern.memory.provideRecall(ctx => {
  // 还没兑现的约定，这一轮提到了就排在最前面；后面照应用挑的。
  const open = ctx.getEntries().filter(one => one.story?.state === 'open' && ctx.input.includes(one.title))
  return [...open.map(one => one.id), ...ctx.picked]
}, { priority: 100 })
```

调用了它的脚本和请求钩子跑在同一个沙盒里（第 4.4 节：没有页面和网络，按对话分开，变量留着），不在页面上跑；同一段脚本两个都写也行。不问玩家，玩家能在「权限…」里关掉。`priority` 小的先跑，默认 100，一样的按安装顺序；后一个插件从 `ctx.picked` 看到前一个挑的。

**`ctx`：**

| 成员 | 内容 |
| --- | --- |
| `chatId` | 对话编号 |
| `turn` | 这是故事的第几轮，和条目的 `from`、`to` 同一种数法 |
| `compactedTurns` | 已经压缩掉几轮，没压缩过是 0 |
| `enabled` | 玩家开没开「长期记忆」 |
| `budget` | 玩家设的「每轮最多想起多少字」 |
| `input` | 玩家这一轮说的话 |
| `picked` | 到现在为止的名单：条目编号，或 `{ title, text }` |
| `getEntries()` | 整本记忆簿的副本：`{ id, kind, title, keys, text, story?, from?, to?, pinned?, edited?, source?, sent?, inContext? }`。`sent`：上次压缩以后已经带过；`inContext`：说的是还没压缩掉的剧情。标了仅留档的不在里面。长期记忆关着时是空数组 |
| `getMessages(limit = 20)` | 模型还看得到原文的最近几条 `{ role, text }`，旧的在前，不含这一轮，也没有隐藏和删除的 |
| `getLineage()` | `{ native, path, floors, first, nativeTurns }`，和请求钩子的 `ctx.memoryLineage` 一样，给自己存记忆的插件核对分支 |
| `getStorage(key)`、`getChatStorage(key)` | 和请求钩子里一样，只读 |

四个 `get…` 用到才取，不用就不花时间。

**返回：**

- `null` 或不返回：不改。
- 数组：就是这一轮的名单，前面的优先。每一项是条目编号（把 `getEntries()` 给的条目原样放进来也行），或者 `{ title, text }`，插件自己的记忆。空数组是这一轮什么都不带。
- `{ entries: 上面那种数组, viewers: ['沈砚'] }`：多说一句这一轮谁在说话。填了「知情人」的条目，只有 `viewers` 里的人全在知情人里才带；不写就不带这类条目。
- 别的形状：当这个插件没改，记进错误日志。

**应用怎么用这份名单：** 从头往后装，一条都不截断，装不下的跳过，接着试后面的；合计不超过玩家设的字数（默认 1500，最多能设 20000）。没有「最多 8 条」的限制。编号已经不在记忆簿里的跳过，一样的只带一次，仅留档的不带。`title` 去掉换行，最多 40 字；没有标题或正文的那一项跳过。带过的、原文还在的，也可以再带。

**什么时候跑：** 只在新的一轮。重新生成、继续生成用这一轮存下的那份，不再问插件；预览显示应用自己挑的；直连对话没有记忆，不跑。没压缩过、长期记忆关着时也跑：这时只有插件自己的记忆能带。

**时限：** 和请求钩子合用一轮 3000 毫秒，每次最多 1500 毫秒。抛错、超时、格式不对，就用前面那份名单，这一轮照常发。用了多久看「最近运行」。

带进去的字跟着玩家那条消息存下来，一直留在上下文里，直到下次压缩。每轮都带很多字会越来越贵：看 `sent`，带过的别反复带。回复下面的「想起」会写「由「你的插件」挑选」。

应用里有没有它，不能在页面脚本里用 `CicaTavern.has` 问（它只在服务器沙盒里有）。插件文件里写 `"requires": { "app": "4.0.1" }`，旧应用会提示先更新。

### 4.6 后台任务：`CicaTavern.background.register`（4.0.1 起）

每隔几轮，或者玩家停下来几分钟后，插件在服务器上自己做一件事：整理摘要、查资料、写记忆簿。页面关着、手机切到别的应用也照做，应用本身要开着。它在回复存好以后才开始，回复不等它。

```js
// 单独一段脚本。不要和请求钩子、斜杠命令、按钮写在同一段里。
CicaTavern.background?.register({
  id: 'digest',        // 必填：英文字母开头，字母、数字、_、-，最多 40 个字符，一个插件里不能重复
  title: '整理摘要',    // 可选，40 字以内：玩家在「后台任务」里看到的名字
  everyTurns: 5,       // 每几轮一次，1–1000 的整数
  idleMinutes: 3,      // 停下来几分钟后一次，1–120 的整数。这两个至少写一个
  async run(ctx) {
    const { messages } = await CicaTavern.chat.messages({ from: -10 })
    const { text, cut } = await CicaTavern.model.generate({ context: 'none', prompt: '用两句话记下：' + messages.map(one => one.text).join('\n') })
    if (cut) throw new Error('没写完')
    await CicaTavern.plugin.storage.write([['turn-' + ctx.turn, text]])
    await CicaTavern.plugin.post({ type: 'noted' })   // 告诉开着的面板
  },
})
```

调用了它的脚本只在服务器上这个插件自己的沙盒里跑（`server/background.mjs`，kind `background`），不在页面上跑。和 `transport.register` 写在同一段里时，那一段算请求钩子，后台任务不登记，投稿前的检查会提醒。写错了（`id` 不对、两个时间都没写……）这段脚本不加载，原因写在错误日志和「后台任务」一栏里。一个插件最多 20 个任务。完整的样板见工具包的 `templates/plugin-background`。

**`ctx`：**

| 成员 | 内容 |
| --- | --- |
| `task` | 任务的 `id` |
| `reason` | `'turns'`、`'idle'`，或 `'manual'`（玩家点了「现在跑一次」） |
| `chatId`、`nodeId` | 哪段对话；开始时最新的那条回复 |
| `turn` | 现在是第几轮 |
| `lastTurn` | 这个任务在这条分支上，上次**做完**时是第几轮，没有就是 0。要处理的是 `lastTurn + 1` 到 `turn` |
| `getStorage(key)` | 插件 `localStorage` 的快照（设置页存的设置），只读，没有就是 `null` |

**能用什么。** 名字、参数、返回值、要的能力都和页面上一样（5.4）：

| 接口 | 要的能力 |
| --- | --- |
| `CicaTavern.plugin.storage.usage / read / write / remove`（带 `scope`）、`plugin.post`、`has`、`apiVersion` | 无 |
| `CicaTavern.chat.messages` | `history` |
| `CicaTavern.chat.info`、`context.usage / archive`、`memory.list / recalled` | `system` |
| `CicaTavern.chat.addVersion` | `messages` |
| `CicaTavern.memory.add / update / remove` | `memoryWrite` |
| `CicaTavern.model.list / generate`（没有 `onText`） | `model`，而且玩家选了「允许」 |
| `fetch(url, { method, headers, body })` | `net`，而且主机在代码里写了完整地址 |
| `setTimeout`、`clearTimeout`、`URL`、`TextEncoder`、`atob` 这类 | 无 |

没有页面、`import`、酒馆助手的函数、MVU、斜杠命令。

**什么时候跑：**

- `everyTurns`：回复完整存好、边玩边整理也做完以后才看到没到。从装上后第一次见到这段对话时数起，不会一装上就对着几百轮的旧对话跑。大于 1 时，重新生成同一轮不会再跑一次；写 `1` 是每条新回复都跑，重新生成、继续生成也算。玩家退回去换一条路走，从那条分支上次做到的地方数。
- 「只有思考」的回复补上正文时不算新回复，不会触发；到下一轮，`lastTurn` 会把它带上。
- `idleMinutes`：最后一轮结束后过了这么久，期间哪段对话都没有在写，跑一次；同一轮只跑一次。手机上划掉应用、电脑上关掉页面后服务器退出，这次就没有了：不能漏的事用 `everyTurns`。
- 一个插件同时只跑一个任务，别的排队；不同的插件互不影响。
- 出错的不会马上重试，等下一次，用 `ctx.lastTurn` 把漏的补上。`lastTurn` 只记在这台设备上：最好把「做到哪一楼」（`nodeId`）和内容一起存，样板就是这么写的。

**要守的几条：**

- 每次运行是一个新的沙盒，变量不留到下一次。要留的写进 `plugin.storage`。
- 异步调用都要 `await`。`run` 一返回，没等的请求全部停下。
- 连续计算不能超过 3 秒（中间等一次应用的接口或 `setTimeout` 就重新算），整次最多 10 分钟，内存 64 MB。iPhone 上沙盒慢几十倍，重活要在 iPhone 上量。
- 写记忆簿、加版本时，如果正在写回复，应用会等它写完再写。这时玩家已经换到别的分支，就不写，抛 `changed`。

**联网：** `fetch` 和浏览器里的用法一样，返回 `ok`、`status`、`headers.get()`、`text()`、`json()`，正文只有文字。只能连代码里写了完整地址的主机，而且要是公网的：指向这台电脑、局域网的一律连不上，抛 `private-address`。请求和回答的正文分别最多 2 MB 和 4 MB，一次最多 30 秒。连不上才抛错，`error.code` 有 `undeclared`、`not-allowed`、`private-address`、`timeout`、`too-large`、`network`、`stopped`。

**调用模型：** 花钱，所以玩家要允许过。插件同时有 `background` 和 `model`、玩家还没回答过时，应用在玩家下一次发送前（或点「现在跑一次」时）问那个「调用模型」的问题，只问一次；没允许就抛 `not-allowed`，不记错误日志。同时最多 2 次、每分钟 10 次。跑的时候没有提示，所以 `about` 里要写明多久跑一次、每次调几次模型。

**告诉面板：** `CicaTavern.plugin.post(data)` 发给这个插件正开着的面板、脚本、设置页、整页和悬浮页，它们用 `plugin.onMessage` 收；只有正开着这段对话的页面收得到，一次最多 100 KB。没有页面开着、手机切走时就收不到，所以内容要存进 `plugin.storage`，面板打开时、回到前台时自己读一遍。

**玩家在哪里看：** 设置 → 更多 → 插件 → 展开插件 →「后台任务」：每个任务什么时候跑，在打开的这段对话里上次什么时候跑的、做没做完、为什么没做完、调了几次模型、连了哪些主机。「现在跑一次」不管到没到时候都跑，写插件时用它试；正在跑的可以「停下」。运行时不弹提示，出错的记进错误日志。

插件文件里写 `"requires": { "app": "4.0.1" }`，旧应用会提示先更新。页面脚本里 `CicaTavern.has('background.register')` 是 `false`：它只在服务器沙盒里有。

---

## 5. 面板、设置页、整页和独立悬浮页

### 5.1 面板（`pages.panel`）

- 在右栏「状态」下面，一个插件一块。标题用 `pages.panel.title`，没写就用插件名。
- 只在插件开着、有对话开着时出现。切换对话、插件更新、能力变了，面板重建。
- 玩家可以收起，收起状态记在这台设备上。收起后面板的代码照样在跑。
- 面板区最高约屏幕高度的六成，超出出滚动条。
- 手机和窄窗口（1180 px 以下）里，右栏是收着的抽屉。4.0.0 起顶栏有个单独的按钮（只有一个面板时写面板的标题，多个时写「插件 2」），视觉小说的「游戏」菜单里也有「插件」：竖着的手机从底部拉出一个只有插件面板的抽屉，别的情况从右边拉出来。还是同一块面板，框架不重新载入。3.x 里面板排在右栏「状态」下面，玩家要先点右上角的「状态面板」。
  - 抽屉里宽度跟着屏幕走，竖屏手机约 340 px，横过来约 290 px，按 240 px 排版就都放得下。
  - `CicaTavern.panel.open()` 只在玩家刚点过这个插件时把抽屉拉出来；`panel.close()` 关掉最后一块展开的面板时，抽屉一起收回。`panel.change` 事件说的是面板展开还是收起，抽屉开关不算。

### 5.2 设置页（`pages.settings`）

- 设置 → 更多 → 插件 → 这个插件的「设置页」按钮打开。插件关着时按钮是灰的。
- 不需要开着对话。关掉窗口，框架就销毁。
- 顶上会写一句：这一页是插件自己的，它存的设置只在它自己那里，不会改应用的设置。

### 5.3 面板、设置页、整页共同的规矩（不适用于独立悬浮页）

- 页面刚开始运行的那一瞬间，`innerHeight`、`innerWidth` 可能还是 0。要按窗口大小算排版或画布的，监听 `resize`，大小一到就会来一次；用 CSS 的 `100vh`、`100%` 不受影响。
- 都跑在插件自己的沙盒框架里，和脚本的框架同一种，身份同为 `plugin:插件编号`（见 1.5），能力和联网名单的检查也一样。
- 框架的背景是透明的，文字颜色是应用当前主题的正文颜色，所以什么都不写，深色、浅色主题下也看得清。想和应用看起来是一家，用 `--cica-*` 变量（颜色、字体、圆角，4.0.0 起每个框架都有，换主题时自己跟着变），全部名字见创作者工具包 `api/cicatavern.md` 的「主题」表；写上备用值，如 `var(--cica-ink, #222)`。想用自己的配色，就背景和文字颜色一起写，只写一样，换个主题就可能看不清。要在代码里知道深浅，用 `CicaTavern.ui.theme()` 的 `dark`（见 5.4）。不要用 `prefers-color-scheme` 判断：它跟的是系统，不是应用的主题。
- **设置存在哪：**
  - `localStorage`：一个插件的所有框架（脚本、面板、设置页）共用一份，所有对话共用，存在应用的数据文件夹里，换浏览器、用手机访问时还在。按插件编号分开存，替换旧版、改名字都不丢；另装一份、卸载后重装，从头开始。
  - 一个插件的所有框架合计最多存约 500,000 字，别的卡和插件存了多少不影响它。每次写都会检查，存不下时 `localStorage.setItem` 抛出 `QuotaExceededError`，这次的值不保存。只存设置这类小东西，几 KB 就够；可能变大的，`setItem` 外面包一层 `try … catch`。
  - 一个框架改了 `localStorage`，这个插件别的框架会收到 `storage` 事件。要传别的消息，用 `CicaTavern.plugin.post`（见下）。
  - `getVariables({ type: 'script' })` 只在脚本的框架里有，每段脚本一份。面板和设置页里没有。
  - 按对话存大量数据（比如每段对话的记忆）用分批存储 `CicaTavern.plugin.storage`（见 5.4），不要塞进 `localStorage`。
  - 插件存的东西永远不会写进应用的设置。

### 5.4 `CicaTavern` 给插件的接口

先看有没有再用：`CicaTavern.has?.('scriptWindow.open')`，规矩见这一节末尾的「接口版本和弃用」。

只在插件的框架里能用，别处调用报「只有插件能用这个」：

| 接口 | 作用 | 需要的能力 |
| --- | --- | --- |
| `CicaTavern.plugin.post(data)` | 把 `data` 发给这个插件的其他框架（不发回自己） | 无 |
| `CicaTavern.plugin.onMessage(fn)` | 收其他框架发来的数据，返回一个取消函数 | 无 |
| `CicaTavern.plugin.storage.usage()` / `.read()` / `.write()` / `.remove()` | 按对话分批存键和值（3.1.0 之后的版本才有，用前先看 `window.CicaTavern?.plugin?.storage` 在不在） | 无 |
| `CicaTavern.model.list()` / `.generate(…)` / `.stop(id)` / `.pick()` | 看能用哪几个模型、指定一个调用、停下、请玩家给插件单独选一个（4.0.0 起，见下）。除 `pick` 外卡也能用 | `model` |
| `CicaTavern.chat.info()` | 这段对话的标题、卡名、预设、正在用的文风（4.0.0 起）。卡也能用 | `system` |
| `CicaTavern.chat.messages({ from, limit })` | 分页读整段对话，一次最多 100 楼（4.0.0 起）。卡也能用 | `history` |
| `CicaTavern.chat.addVersion(text, { nodeId })` / `.showVersion(nodeId)` | 给最新的回复加一个版本 / 翻到另一个版本（4.0.0 起，见下）。卡也能用 | `messages` |
| `CicaTavern.memory.add(…)` / `.update(id, …)` / `.remove(id)` | 写记忆簿（4.0.0 起，见下） | `memoryWrite` |
| `CicaTavern.presets.…`、`.personas.…`、`.characters.…`、`.books.…` | 读、新建、修改、删除玩家的预设、人设、角色卡、世界书（4.0.0 起，见下）。卡也能用 | `presets`、`personas`、`characters`、`books` |
| `CicaTavern.changes.list()` / `.undo(id)` | 自己做过的改动，和撤销（4.0.0 起，见下）。卡也能用 | 无 |
| `CicaTavern.panel.open()` / `.close()` | 展开 / 收起自己的面板 | `panel` |
| `CicaTavern.panel.setTitle(text)` | 改面板标题，最多 30 字 | `panel` |
| `CicaTavern.settingsPage.open()` | 打开自己的设置页 | `settings` |
| `CicaTavern.page.open()` / `.close()` / `.onChange(fn)` | 打开 / 关上自己的整页，和每次开合（4.0.0 起，见下） | `page` |
| `CicaTavern.navigation.…`、`CicaTavern.library.…`、`CicaTavern.ui.open(name)` | 跨卡片、跨对话：读列表、切换、整理、打开应用的窗口（4.0.0 起，见下） | `navigationRead` 等四项 |
| `CicaTavern.sheet()` / `.onSheet(fn)`、`.sim()` / `.onSim(fn)` | 读角色表、读经营盘面 | |
| `CicaTavern.simAct(op)` / `.switchHero(name)` / `.openSlab()` / `.spar(name, options)` | 操作游戏和经营（4.0.0 起，见下） | `game`；剧情切磋另要 `send` |
| `CicaTavern.plugins.list()` / `.emit()` / `.on()` / `.request()` / `.handle()` | 和别的插件互通（4.0.0 起，见下） | `plugins` |
| `CicaTavern.scriptWindow.open({ size })` / `.close()` | 打开 / 收起这个插件自己的脚本窗（4.0.0 起，下同，见下） | 无 |
| `CicaTavern.scriptWindow.mode()` / `.onChange(fn)` | 脚本窗现在怎么显示，和每次变化 | 无 |
| `CicaTavern.ui.theme()` / `ui.onThemeChange(fn)` | 应用现在的主题 `{ dark, lang, colors, fonts, radius }`，和变了时通知（4.0.0 起；悬浮页里更早就有）。只改样式的话，用 `--cica-*` 变量就够了。卡也能用 | 无 |
| `CicaTavern.ui.menu.add(…)` / `ui.message.set(…)` | 往应用的菜单里加一项 / 在一条消息下面挂一行（4.0.0 起，下同，见下）。卡也能用 | 无 |
| `CicaTavern.ui.input.get()` / `.set(text, { at })` | 读 / 写输入框，不发送。卡也能用 | 写要 `messages` 或 `send` |
| `CicaTavern.ui.dialog(…)` / `ui.toast(text)` / `ui.scrollTo(messageId)` | 应用样式的对话框 / 提示 / 滚到某一楼。卡也能用 | 无 |
| `CicaTavern.commands.register(…)` / `.list()` | 登记一个斜杠命令，玩家在输入框里打、脚本用 `triggerSlash` 调（4.0.0 起，见下）。卡也能用 | 无 |
| `CicaTavern.events.on(kind, fn)` / `.kinds` | 应用里发生了什么：生成开始和结束、楼层增删改、面板开合、前后台（4.0.0 起，见下）。卡也能用 | 无 |
| `CicaTavern.context.usage()` | 这段对话上下文用了多少 `{ used, window, threshold, auto, source }`，和顶栏同一个数（3.2.0 起，下同） | `system` |
| `CicaTavern.context.archive()` | 当前分支最新一份剧情存档 `{ summary, turns, at, model, kept, by }`，没有是 `null`。`by` 是写它的插件的名字（4.0.1 起），应用写的是 `null` | `system` |
| `CicaTavern.memory.list({ kind?, since? })` | 当前分支生效的条目，`from`、`to` 为轮次，`story` 为可选的剧情标注；关闭长期记忆时返回空数组 | `system` |
| `CicaTavern.memory.recalled()` | 上轮想起的标题；不是条目编号，同名时不能据此认定是哪一条。先核对当前列表，列表为空时不要单独展示旧标题 | `system` |
| `CicaTavern.vn.state()` | 视觉小说开没开、当前地点、台上的人、读到第几句 | `system` |
| `CicaTavern.compaction.provide(fn)` / `.run()` | 替应用写剧情存档、现在就压缩一次（4.0.1 起，见下） | `compact`；由应用写的 `run()` 另要 `model` |
| `CicaTavern.context.onCompaction(fn)` / `memory.onChange(fn)` / `vn.onChange(fn)` | 存档、记忆簿、视觉小说变了时通知（只说变了，不带内容；返回取消函数） | `system` |
| `CicaTavern.voice.speak(text, { voice? })` / `.stop()` | 用玩家设好的音色读一段话 / 停下 | `audio` |
| `CicaTavern.voice.onSpeak(fn)` | 应用自己的朗读开始、结束 | `system` |

`data` 要能转成 JSON。

**分批处理（4.1.0 起）。** 普通页面先查 `(await CicaTavern.model?.quota?.())?.queueSupported`，再显式给 `model.generate` 传 `queue:true`。等待按本页同一插件先进先出，不占次数；额度不是供应商余额，授权、分支和目标在发出前复核。排队不会重试上游失败。准备阶段必须传当轮 signal，等待计入超时；独立悬浮页和后台任务不支持排队。旧 `generateRaw` 没有排队功能。[本地限额、取消及迁移示例](../creator-kit/tutorial/05-插件.md#model-queue)。

**选模型、改正文、写记忆（`CicaTavern.model`、`chat`、`memory`，4.0.0 起）。** 想用便宜的模型替玩家改写、总结、检查，用这一组。

```js
// 用玩家选的模型重写最新的回复，写成它的一个新版本
async function rewrite(advice) {
  const page = await CicaTavern.chat.messages({ from: -1 })
  const last = page.messages[0]
  if (last?.role !== 'assistant') return
  const ready = (await CicaTavern.model.list()).filter(one => one.ready).map(one => one.id)
  const model = ['own', 'helper', 'chat'].find(id => ready.includes(id))
  if (!model) return CicaTavern.ui.toast('还没有能用的模型')
  try {
    const answer = await CicaTavern.model.generate({ model, prompt: `按下面的意见重写这段正文，只输出正文。\n意见：${advice}\n\n${last.text}` })
    if (answer.cut) return CicaTavern.ui.toast('写到上限被截断了，没有替换')
    await CicaTavern.chat.addVersion(answer.text, { nodeId: last.nodeId })
  } catch (error) {
    if (error.code !== 'stopped') CicaTavern.ui.toast(error.message)
  }
}
```

- **模型是玩家选的**：`'chat'` 是这段对话的模型，`'helper'` 是「配图与声音」里的辅助模型，`'own'` 是玩家给你的插件单独选的。你只看得到名字，看不到供应商和密钥，也不能自己指定某个供应商的模型。玩家刚点过你的插件时调 `model.pick()`，应用会弹出选择框；玩家也能在「权限…」里改。
- **选的那个没有时报 `no-model`，不会换成别的**，免得玩家以为用的是便宜的那个。先看 `ready`，或者自己决定退到哪一个。
- `context: 'chat'`（默认）带上角色卡、世界书、文风和剧情，不用自己拼；换成别的模型时没有缓存，整段按全价算。只处理一小段文字时用 `context: 'none'`，只发你写的 `system` 和 `prompt`，便宜得多。
- **改正文优先用 `chat.addVersion`，不要用 `setChatMessage` 盖掉**：原来那版还在，玩家左右翻就能换回，变量和游戏照原来那版。正文里的变量更新块不会再执行一次，要保留就自己接在后面。例外（4.0.1 起）：最新一楼只有思考、没有正文时，加进去的就是这一轮的正文，变量更新块和模板照新回复执行一次，之后发 `MESSAGE_RECEIVED`。写上开始时的 `nodeId`，玩家中途重新生成或翻了页，就报 `changed`，不会写错地方。
- 有的回复不支持加版本，会报 `subscription`，这时才用 `setChatMessage`。
- **记忆簿**：你写的条目标着「插件写的」，玩家在「最近修改与撤销」里能撤。玩家改过、固定、限定知情的条目，和玩家删过的标题，都不能动（`protected`）。它是给模型回忆剧情用的，自己的数据放 `plugin.storage`。
- 跨对话共用的数据（名册、设置）：`plugin.storage.read({ scope: 'plugin' })`、`write(entries, revision, { scope: 'plugin' })`、`remove(keys, revision, { scope: 'plugin' })`，和按对话存的分开放，容量合着算。3.x 不认 `scope`，会存进当前对话，用前先看 `CicaTavern.has?.('model.list')`。

**整页（`pages.page`，`CicaTavern.page`，4.0.0 起）。** 通讯录、图鉴、工作台这类要大地方的界面用它：打开时占满应用，顶上一条是应用画的，有返回按钮、你的标题和插件名，下面全归你。

- 玩家从三处打开：输入框旁那个拼图形状的按钮（视觉小说里在「游戏」菜单），菜单项写的是 `pages.page.title`，没写就叫「打开页面」；设置 → 更多 → 插件 → 这个插件的「打开页面」，没开着对话也行；你自己的代码调 `page.open()`。
- 返回按钮、Esc、安卓返回键都能关，关了回到打开它之前的地方。
- **关上不销毁，再开还是原来的样子**，滚到哪、填了什么都在。换了对话、更新了插件、能力变了，才重新载入；插件关掉就没了。关着的时候代码还在跑，动画和轮询用 `page.onChange` 停掉。
- 页面自己滚动，`100vh` 就是顶条下面这块的高度，`innerHeight` 也是。不用像面板那样自己开滚动区。
- 没有打开对话时，读到的消息、变量都是空的，和设置页一样。
- `open()` 返回 `Promise<{ ok, reason? }>`。玩家刚点过这个插件：直接开。没点过也能开，只有两种情况不开、也不抛错：玩家上次自己关掉了它（`reason: 'dismissed'`，这台设备记着，直到玩家再打开一次），或者应用正开着别的对话框（`'busy'`）。
- 打开脚本窗或面板时，整页自动关上，让玩家看见它们。
- `onChange(fn)` 调用 `fn({ open, by })`，`by` 是 `'player'`、`'plugin'` 或 `'app'`（插件被关掉）。插件的每个框架都收得到，返回取消函数。

```js
// 脚本里：在消息的「⋯」里加一项，点了就打开整页
CicaTavern.ui.menu.add({ id: 'book', label: '在通讯录里看', where: 'message' }, () => CicaTavern.page.open())
```

**跨卡片、跨对话（`CicaTavern.navigation`、`library`、`ui.open`，4.0.0 起）。** 以前只有悬浮页有，现在脚本、面板、设置页和整页也能用，写法和结果相同（见 5.5 节第 3 到 6 条）。

- 四项能力装上时列出来，装好就能用，不弹窗。玩家可以在「权限…」里单独关掉哪一项，悬浮页和别的框架一起生效。
- 被拒时看 `error.code`：`NOT_ALLOWED`（玩家关掉了这一项）、`NEED_GESTURE`（切换、整理、打开窗口要玩家刚点过）、`NOT_FOUND`、`BUSY`、`STALE` 等。
- `openChat`、`openCard` 先回答 `true`，再切换。脚本、面板和整页会跟着新对话重新载入，切换之后要做的事放在新的一次运行里做。你的整页和设置页会先收起来；设置页里有没保存的内容时先问玩家。
- 悬浮页里的 `ui.dialog` 要声明 `appUi`、要玩家刚点过，别处的不用（见下面「挂到应用的界面上」）。

```js
button.onclick = async () => {
  try {
    const [last] = (await CicaTavern.navigation.recent({ limit: 2 })).filter(chat => chat.id !== here)
    if (last) await CicaTavern.navigation.openChat(last.id)
  } catch (error) {
    if (error.code !== 'NOT_ALLOWED') throw error // 玩家关掉了：别反复试
  }
}
```

**和别的插件互通（`CicaTavern.plugins`，4.0.0 起）。** 一个插件可以告诉别的插件一件事，也可以问它要东西、等它回应。比如角色工坊从通讯器取联系人名单。

先在自己的插件文件顶层写明提供什么，`about` 是给玩家看的：

```json
"provides": [
  { "type": "contacts.list", "about": "联系人" },
  { "type": "contacts.changed", "about": "联系人变了" }
],
"requires": { "app": "4.0.0" }
```

```js
// 通讯器的脚本里：回应别人的请求，变了就告诉大家
CicaTavern.plugins.handle('contacts.list', async ({ data, from }) => readContacts(data?.most ?? 50))
CicaTavern.plugins.emit('contacts.changed', { count: 12 })

// 工坊的脚本或页面里：找能回应的插件，问它
const book = (await CicaTavern.plugins.list()).find(one => one.provides.some(({ type }) => type === 'contacts.list'))
if (book) {
  try {
    const people = await CicaTavern.plugins.request(book.id, 'contacts.list', { most: 20 })
  } catch (error) {
    if (error.code === 'timeout') { /* 对方没在时限内回应 */ }
  }
}
CicaTavern.plugins.on('contacts.changed', ({ data, from }) => refresh())
```

- `emit` 和 `handle` 只能用自己 `provides` 里写了的 `type`（英文字母开头，字母、数字、点、横线、下划线，最多 40 个字符；最多 32 种）。建议写成「东西.动作」。`on` 和 `request` 不用声明对方的。
- `list()` 只列别的、开着的、也会互通的插件。`id` 是安装时随机给的，每台设备不同，不要写死。`item` 是条目编号：从工坊装的是 `作者.条目名`，由应用填，冒充不了；从文件装的是文件里自己写的 `release.id`，谁都能写。
- `request(to, …)` 的 `to` 写 `list()` 里的 `id` 或 `item`，从工坊装的也可以只写条目名。
- **自己的数据读完再回应。** 应用刚打开时，对方可能在你读完存储之前就来问。`handle` 的函数里先等数据读完，再返回，不然对方会拿到空的。
- **`handle` 写在脚本里。** 面板、整页没打开过时里面没有代码在跑，别人问不到；没有打开对话时脚本也没在跑。对方的代码还没起来时会等 3 秒。
- 默认等 10 秒。对方要问玩家或者调模型的，请求时写长一点：`request(to, type, data, { timeout: 120000 })`，最多 10 分钟。
- 数据要能转成 JSON，一次最多 100 万字符，回应也一样。`emit` 和 `request` 合计每分钟最多 600 次。
- 失败时看 `error.code`：`unavailable`（没装、没开、中途被关掉）、`not-provided`（没声明这个 type）、`ambiguous`（几个插件同一个 `item`，用 `id`）、`no-handler`（对方没有代码在听）、`timeout`、`failed`（对方的代码抛了错，`error.message` 是它的话）、`invalid`、`too-big`、`too-many`。
- 应用只转发。对方拿不到你的存储，也借不到你的权限：回应里做的事用的是**你自己**插件的权限。所以替别人发消息、调模型之前先想清楚，要不要看 `from` 是谁、要不要问玩家一句。别的插件的请求不算玩家点过你的插件。
- `emit` 不补发：对方当时没在跑就错过了。需要最新的，起来时自己 `request` 一次。

**游戏和经营（`CicaTavern.sheet`、`sim`、`simAct` 等，4.0.0 起能操作）。** 开了「游戏规则」或「模拟经营」的卡，插件可以读，也可以替玩家操作。操作的总是当前打开的对话。脚本、面板、整页和悬浮页都能用。

```js
const board = CicaTavern.sim()            // 没开模拟经营是 null
if (board?.guests.length) {
  const taken = await CicaTavern.simAct({ op: 'note', text: `留意 ${board.guests[0].name}` })
  if (!taken) CicaTavern.ui.toast('现在做不了')
}
CicaTavern.onSheet(sheet => draw(sheet))  // 角色表变了；没开游戏规则是 null
```

- **读**不用声明能力：`sheet()`、`onSheet()`、`sim()`、`onSim()`。
- **`simAct`、`switchHero`** 平常不用玩家先点。它们排进这一轮，盘面和输入框上方会写明是哪个插件排的，玩家能撤。
- **撤不回来的事**也走 `simAct`，但要玩家在你的界面里亲手点。范围是：打烊 `{ op: 'open_day' }`、接着开店 `{ op: 'continue' }`、招人、买帖子、请走、派活、救人、表白；以及出行 `trek`、哄路上遇见的留下 `tame`、给贵客上菜 `treat`、打探悬赏 `probe`；熟客会说出口味的卡里，陪来客说话 `chat` 和上菜 `serve` 也算。
  - 点一下只能做一件。脚本自己调、一次点击里调第二件，都返回 `false`。请直接在按钮的点击里调用，不要先等很久再调。
  - 每个插件第一次在一张卡上这么做时，应用会问玩家一次，写明是哪个插件、要做什么。玩家点「允许」后，这张卡不再问；点「这次不要」返回 `false`，下次点还会问。玩家可以在这个插件的「权限…」里改。
  - 打烊会发出这一轮，只要 `game`，不用声明 `send`。最后一天有人可以表白时，应用自己会问玩家选谁。
  - 能向谁表白看 `sim().hearts`（`[{ id, who }]`），用 `{ op: 'confess', eventId: id }`。

```js
closeButton.onclick = async () => {
  if (!await CicaTavern.simAct({ op: 'open_day' })) CicaTavern.ui.toast('这一天还没打烊')
}
```

- **`openSlab`、试招**（`spar(name, { practice: true })`）会盖住当前画面，要玩家刚在插件里点过。从悬浮页打开时，悬浮页自己让开。
- **剧情切磋**（`spar(name)`）会发出一轮，还要声明 `send`。玩家没点过时，应用按「自己发送」先问玩家。
- 做不了时返回 `false`；`spar` 返回 `{ ok: false, error }`。
- 卡可以不让插件操作：作者在游戏规则或经营规则的顶层写 `"plugins": false`。写在哪一份，就管哪一份。这时插件照样能读，操作都失败。

**换掉经营盘面（`pages.simBoard`，4.0.0 起）。** 开了模拟经营的卡，玩家展开盘面时，可以看到你画的整块盘面。它只用 `sim()`、`onSim()` 和 `simAct()`，和玩家在自带盘面上点的是同一家店。样板：创作者工具包的 `templates/plugin-sim-board`。

- **应用自己留着的**：收起时的那一条；你上方的一条（标题、「换盘面」「用自带盘面」「全屏」「收起」）；已安排的事和撤回；结算单、招人的动画、结局。你不用再做。
- **什么时候载入**：玩家第一次展开盘面时。收起后还留着、还在跑，用 `document.hidden` 看不出来，动画和轮询请只在 `onSim` 来时更新。换对话、插件更新、切换全屏或并列时重新载入，不要把没存的东西只放在页面里。
- **大小**：框架占满盘面的位置，`100vh` 就是它的高度，自己会滚动。手机上占满屏幕，除去上面那一条。
- **一个位置能做什么**：`sim().slots[].makes` 是能做的货的 id，`makeBy` 是要用的操作（`plant`、`craft`，按批生产的卡是 `order`）；名字、本钱、售价、天数、原料在 `sim().catalog`，按 `itemId` 找。
- **先后**：玩家自己选过的优先，按卡记在这台设备上；没选过时，卡自己的盘面在前，插件按列表的顺序在后。
- 10 秒没有载入成功，或者页面跳去了别处，应用换回自带盘面并告诉玩家。
- 卡写了 `"plugins": false` 时，插件的盘面不出现。

```js
draw(CicaTavern.sim())
CicaTavern.onSim(draw)
function plant(slot, itemId) {
  return CicaTavern.simAct({ op: slot.makeBy, slotId: slot.id, itemId })
}
```

卡也能带自己的盘面，不用做成插件：在经营规则顶层写 `"board": { "replace": { "title": "柜台", "html": "…" } }`，`html` 最多 200 万字。

**脚本窗（`CicaTavern.scriptWindow`，4.0.0 起；卡、预设、全局脚本在自己的脚本窗里 4.1.0 起也能用，写法一样）。** 插件的脚本、面板、设置页里都能调，管的是这个插件自己的脚本窗：在脚本的框架里就是这段脚本的窗口；在面板和设置页里，是插件第一段在页面上跑的脚本的窗口。

- `open({ size })` 返回 `Promise<{ ok, mode, reason? }>`，`size` 是 `'big'`（默认）、`'docked'`（右下角小窗）、`'split'`（4.1.0 起，和正文并排：屏幕宽时在左边，窄时在上面，正文照样能读能打字；视觉小说里先用小窗；更旧的应用当 `'big'`）或 `'full'`（盖住整个应用）。`'full'` 时框架没画到的地方是透明的，底下的应用会透出来：只适合自己画满整个窗口的界面（游戏画面）；工作台这类普通界面用 `'big'`。
  - 玩家刚在这个插件的任一框架里点过（面板的按钮、设置页的按钮，点完以后脚本再调也算）：照玩家按了这段脚本的按钮处理，玩家以前点「收起」记下的也一并清掉，按 `size` 打开。
  - 没点过、玩家也没收起过：照开。
  - 没点过、玩家收起过：不弹，屏幕边上的标签亮一下，返回 `{ ok: false, reason: 'dismissed' }`。插件可以据此提示玩家「点一下打开」。
  - 脚本还什么都没画：先记下，5 秒内画出来就按 `size` 打开，返回时 `mode` 还是 `'away'`。
  - 没有打开的对话返回 `reason: 'no-chat'`；插件没有在页面上跑的脚本（只有面板、设置页或服务器脚本）返回 `reason: 'no-script'`。都不抛错。
- `close()`：插件自己收起。**不算玩家收起**：输入框上方的按钮、`open()` 照常能打开，也不在屏幕边上留标签。收起后脚本的界面不变时窗口不会自己回来；脚本把界面清空再画，就照常显示。
- `mode()`：`'away'`（收着）、`'docked'`、`'big'`、`'split'`、`'full'`。面板和设置页刚载入的一瞬间可能还是 `'away'`，以 `onChange` 为准。
- `onChange(fn)` 返回取消函数。每次变化调用 `fn({ mode, by })`：`by` 是 `'player'`（玩家点收起、按 Esc、缩小、放大、点边上的标签、按输入框上方的按钮）、`'plugin'`（这个插件自己 `open`、`close`）或 `'app'`（脚本画了或清空了界面、换了对话、别的窗口顶替了它）。收到 `'away'` 时把自己界面上「工作台开着」之类的状态清掉。
- 旧版应用没有这个接口：先看 `CicaTavern.has?.('scriptWindow.open')`，没有就提示玩家去按输入框上方的按钮，插件文件里写 `"requires": { "app": "4.0.0" }`。

面板里一个「打开工作台」按钮的写法：

```js
const tip = text => { document.querySelector('#tip').textContent = text }
document.querySelector('#open').addEventListener('click', async () => {
  // 先叫脚本把工作台画出来（脚本用 CicaTavern.plugin.onMessage 收），再打开窗口
  CicaTavern.plugin.post({ type: 'show-workbench' })
  if (!CicaTavern.has?.('scriptWindow.open')) return tip('请按输入框上方的「工作台」按钮')
  const { ok, reason } = await CicaTavern.scriptWindow.open({ size: 'big' })
  if (!ok && reason === 'no-chat') tip('先打开一段对话')
})
```

**挂到应用的界面上（`CicaTavern.ui`，4.0.0 起）。** 你说挂在哪、写什么，样子由应用画，跟着主题走，应用改版也不会失效。不用再去找应用自己的页面元素。

```js
const { ui } = CicaTavern
const remove = ui.menu.add({ id: 'keep', label: '记入通讯录', hint: '把选中的人存下来', where: 'message' }, async ({ messageId, text }) => {
  const answer = await ui.dialog({ title: '新联系人', text: '叫什么名字？', input: { value: text }, buttons: ['存下', '不存'] })
  if (answer.closed || answer.button !== 0) return
  await save(answer.text)
  await ui.message.set(messageId, { badge: '已记下', note: answer.text, buttons: [{ label: '打开通讯录', onClick: () => CicaTavern.scriptWindow.open() }] })
})
```

- `menu.add` 的 `where`：`'message'` 是每条消息的「⋯」，`'chat'` 是输入框旁的插件按钮。视觉小说里，前者在「回看」每一轮的「⋯」，后者在「游戏」菜单。每处最多 8 项，按插件分组，写着插件名。
- 玩家点了你加的菜单项、按钮，**算点过这个插件**：接着调 `scriptWindow.open()`、`panel.open()` 这类要点击的接口都行，5 秒内有效。
- `message.set` 一条消息上每个插件（或卡）一行，再调用就换掉，`null` 去掉。只跟着那一个版本的回复：玩家左右翻到别的版本就看不到。
- **都不存盘，框架没了就没了**：换对话、重新载入、关掉插件时应用自动清掉。要一直在的，自己存数据，脚本启动时再挂。要给新回复挂，收 `events.on('message.added')`。
- 放在脚本里最合适：脚本一直在跑。面板、设置页、卡的界面也能用，但它们关掉或滚出去时，挂的东西会跟着没。
- 字数超了会截短加省略号，不报错。

**斜杠命令（`CicaTavern.commands`，4.0.0 起）。** 玩家在输入框里打「/名字」回车就执行，打 / 时会列出来，写着是谁的。

```js
const remove = await CicaTavern.commands.register({
  name: '记账',
  aliases: ['bill'],
  help: '记一笔账，返回现在的余额',
  args: [{ name: '类别', about: '吃饭、赶路……' }, { about: '多少钱' }],
  async run({ args, text, chatId, by }) {
    const left = await book(args['类别'] ?? '其他', Number(text))
    return left   // 只交给下一个命令，玩家看不到：/记账 类别=吃饭 12 | /echo 还剩 {{pipe}}
  },
})
```

- `args` 是写成 `名字=值` 的参数，值都是字符串；`text` 是其余的字。英文名字的参数不写在 `args` 里也收得到，中文名字的要写。参数或正文写成闭包（`{: … :}`）时，收到的是闭包里的原文，用 `triggerSlash(原文)` 执行。
- `by` 是 `'player'`（玩家打的，或者点了快捷回复）或 `'script'`。玩家打的**算点过这个插件**，里面接着 `/trigger` 不会再问。
- 命令按**登记它的插件**的能力执行，和谁调用它无关。登记本身不用声明能力。
- 自带命令的名字不能用；别人先登记的名字也不能用，等对方关掉才空出来：看 `error.code`，`taken` 或 `invalid`。只是酒馆里摆样子的（`/theme`、`/bg` 这些）可以用。
- `run` 可以等玩家、等模型，不限时。抛错时那一串命令停下，你的错误会告诉玩家。
- 框架没了命令就没了；同一个插件再登记同名的，以最后一次为准。放在脚本里最合适：回复里的卡面发出消息或改了消息之后会重画，它的命令到那里就结束，用 `|` 接在后面的不再执行。
- 命令在页面上运行。一段在服务器上跑的脚本（听 MVU 事件、不碰页面）也登记命令时，两边各跑一份：服务器那份照常处理事件、改变量，页面那份只管命令，服务器已经处理的事件和按钮它不再收。**两份不共用脚本里的变量**，命令要用的状态放进对话变量。请求钩子和命令要分成两段脚本。
- 酒馆的写法也接到同一处：`SillyTavern.getContext()` 上的 `SlashCommandParser.addCommandObject(SlashCommand.fromProps({ … }))`、`SlashCommandArgument`、`SlashCommandNamedArgument`、`ARGUMENT_TYPE`、`registerSlashCommand(…)`、`executeSlashCommandsWithOptions(…)`。回调收到 `(具名参数, 其余的字)`，闭包是 `{ rawText, execute() }`。名字用不了时没有返回值可看，写在控制台和错误日志里。`import` 酒馆自己的脚本文件（`/scripts/slash-commands/…`）在这里不行。

**写剧情存档（`CicaTavern.compaction`，4.0.1 起）。** 压缩以后，模型只读剧情存档和最近两轮原文。登记以后，存档由你的插件来写；写不成就换回应用写，对话不动。

```js
await CicaTavern.compaction?.provide(async task => {
  // task.instruction 是应用自己会发给模型的完整说明，在后面加上你的要求就行
  const { text, cut } = await CicaTavern.model.generate({ prompt: task.instruction + '\n\n伏笔单独列一段。', maxTokens: 16000 })
  if (cut) throw new Error('存档没写完') // 写到上限断了：缺的正是最新的剧情
  return text // 模型的原话，标签和记忆条目由应用取
})
```

- **在页面上跑**（脚本、面板、整页都行，独立悬浮页没有）。登记只跟着这个框架，每次加载登记一次，不存盘。和 `transport.register`、`memory.provideRecall`、`background.register` 不能写在同一段脚本里：那一段只在服务器上跑。
- **什么时候调：** 玩家点「压缩上下文」，窗口里「写存档的模型」会列出你的插件，默认就选它；换模型前压缩、「压缩后重试」、你自己调 `run()` 也是。上下文快满时的自动压缩也先问你：玩家刚发的那句话在等，最多等 180 秒，到时间、抛错、太短或者框架没了，都改由应用写，这一轮照常发出；`task.by` 这时是 `'auto'`，尽量写快一点。装了几个这样的插件，用最后装的；玩家可以在「设置 → 模型 → 上下文压缩」的「谁来写剧情存档」里指定一个，或者改回应用自己。
- **`task` 里有什么：** `turns` 只有上次压缩以后的每一轮，更早的在 `archive` 里，新的存档要把它也写进去；第一次压缩时 `archive` 是 `null`，开场在 `opening`。隐藏、删除的和思考都不在里面。`direct` 是 `true` 时是直连对话，不是故事。
- **调模型：** 这时 `context: 'chat'` 带着要压缩的全部剧情，玩家让重写一份存档时，读到的也是旧存档之前的原文。对话太长、模型一次读不下时会报错；想分段写，就用 `task.turns` 自己拼，配 `context: 'none'`。`model: 'chat'` 报 `no-model` 时，改用 `'helper'` 或 `'own'`。
- **返回什么：** 存档的文字，至少 200 字（直连对话 30 字），最多 6 万字，太短太长都不收。`null` 是这次不接，由应用写。抛错时玩家看到你写的原因。手动压缩不限时，但玩家能停：听 `task.signal`，停了就别再做。
- **写记忆：** 压缩时 `memory.add` 会报 `busy`。声明了 `memoryWrite`、玩家开着长期记忆时，`task.memory` 不是 `null`，`instruction` 里也会要记忆条目：把模型的原话整段返回就行。自己整理的，返回 `{ summary, memory: { entries: [{ kind, title, text, keys }], removed: ['标题'] } }`，没有要记的写空数组。`kind` 是 `person`、`event`、`thing`、`promise`；标题超过 40 字会截短，正文超过 600 字的那条跳过；玩家改过和固定的不动。什么都没交时，应用会再调一次模型来记。
- **写的时候剧情变了**（别的窗口或设备上改了一句、多写了一轮），这份存档不会写入，`run()` 报 `changed`。只是记忆变了不要紧。

`CicaTavern.compaction.run()` 现在就压缩一次，比如一章写完时，返回 `{ turns, chars, by }`。自己登记过就由自己写；没登记，或者这次返回了 `null`，由应用写，花的是玩家的钱，所以还要声明 `model`，第一次用时问玩家。不到 2 轮新剧情时报 `too-few`。

**事件（`CicaTavern.events`，4.0.0 起）。**

```js
const stop = CicaTavern.events?.on(['message.added', 'message.edited', 'message.removed', 'chat.branch'], event => {
  if (event.missed || event.kind === 'chat.branch') rebuild()   // 漏过，或整段换了：全部重读
  else update(event.messageId)                                  // 只看这一楼
})
```

- `on(kind, fn)` 返回取消函数。`kind` 是一种的名字、几种的数组，或 `'*'`（除了 `generation.stream` 的全部）。`CicaTavern.events.kinds` 是这个应用会发的全部名字。每种什么时候发、带什么，见创作者工具包 `api/cicatavern.md` 的「事件」表。
- 只给编号和楼层，不给内容：收到以后用 `getChatMessages(messageId)` 去读。`generation.stream` 例外，带到目前为止的全文，约每 0.2 秒一次，要点名订阅。
- 事件不问是谁改的：玩家、脚本、回滚、另一台设备，都一样发。
- 每个框架收到的事件有自己的编号 `seq`，逐个加一。框架还没载入完时发的收不到，但照样占号，所以下一个事件的 `missed` 是 `true`：把要用的重读一遍。
- 生成结束分得清：`generation.end` 的 `reason` 是 `done`、`cut`（没写完，留下了一部分）、`stopped`（玩家停了）或 `error`。别的设备在写时，只能从结果看：有新回复是 `done`，没有是 `error`。
- 换到别的对话，框架整个重新载入，没有「换了对话」的事件。载入时这段对话正在写，会补发一次 `generation.start`，`resumed` 是 `true`。
- 手机切到后台后，系统随时可能停掉页面，`app.hidden` 可能来不及收到。要保存的东西平时就存，别等它。
- 酒馆助手的 `eventOn(tavern_events.…)` 照常可用，两套互不影响。脚本窗的变化用 `scriptWindow.onChange`。独立悬浮页里有 `events`，但没有 `generation.stream`；服务器沙盒里没有 `events`。

**玩家的预设、人设、角色卡、世界书（`CicaTavern.presets`、`personas`、`characters`、`books`，4.0.0 起）。** 四组都按编号操作，返回 Promise；每次写都带回 `changeId`，记下来就能撤。

```js
// 一本世界书、一张挂着它的卡
const entries = [
  { name: '书店', content: '书店只在下雨的晚上开门。', strategy: { type: 'constant' } },
  { name: '借书', content: '借走的书要在下一场雨之前还。', strategy: { type: 'selective', keys: ['借书', '还书'] } },
]
const book = await CicaTavern.books.create('雨夜书店', entries).catch(error => {
  if (error.code !== 'taken') throw error // 重名：换个名字再建
  return CicaTavern.books.create('雨夜书店 2', entries)
})
const card = await CicaTavern.characters.create({ name: '林雨', description: '书店的店主。', first_messages: ['门没锁，进来吧。'], worldbook: book.name })
await CicaTavern.characters.update(card.id, { description: '书店的店主，二十七岁。' }) // 没写的照旧
```

- **不用问玩家。** 装插件时列出来，用的时候不弹窗。改完应用自己提示「插件『X』新建了角色卡『林雨』 · 撤销」，3 秒内的几次并成一条，你不用再提示一遍。
- **一次改完。** 要写好几样东西，一样一次调用；同一样东西的几处改动，凑成一次写。每次写都会动到文件，正在用它的对话还要重建固定前缀，下一轮会重写一次缓存。
- **先读再写。** `presets.update`、`characters.update`、`personas.update` 只写要改的部分；`books.replace`、`books.setGlobal`、`books.setCard` 是整个换掉，先用 `get`、`list` 读出现在的，加上你的再写回去，别把玩家自己加的丢了。
- **记编号，别记名字。** 名字玩家会改，编号不变，删了再还原也不变。角色卡和人设可以重名。
- `presets.use`、`personas.use` 只换当前对话的，不算改动、撤不了：要能换回去，先记下原来用的。换上的是你自己新建的，撤掉那次新建时，对话会一起换回原来的。
- **玩家正开着编辑窗**改同一样东西：他正在写的那一格不动，其余的换成你写的。
- 回复正在写时，要动到这段对话的写入报 `busy`（改它在用的预设、人设、卡、世界书），什么都没做，等写完再试；别的照常。
- 卡的头像写 `Blob`，PNG、JPG、WebP 都行。卡里的脚本、正则在 `extensions` 里，读出来改过再写回去就生效：正开着这张卡时，改过的脚本马上重新开始。
- 删角色卡不删对话。应用自带的两个预设能读能用，不能改（`builtin`）：想改就照 `presets.get` 读到的新建一个，规则都在条目里，以后应用更新时它不跟着变；最后一个人设不能删（`last`）。
- 每个函数的参数、返回值和 `error.code` 见创作者工具包的 `api/cicatavern.md`；照着改的样板是 `templates/plugin-library`。

**酒馆自己的接口**（4.0.1 起）：`SillyTavern.getContext()` 上的 `getPresetManager()`、`loadWorldInfo`、`saveWorldInfo`、`getWorldInfoNames`、`writeExtensionField` 也接到同一处，数据是酒馆文件的样子，要的能力、改动记录和撤销都一样。哪些和酒馆不同，写在创作者工具包的 `knowledge/st-compat.md`。新写的插件用上面按编号的那几组。

**酒馆助手的同名函数**也都能用，参数和返回值照酒馆助手。和酒馆里不一样的：

- `loadPreset(name)` 只换当前对话的预设；马上返回 `true` / `false`，真正换好要过一会儿，这期间 `getPreset('in_use')` 会报错，后面的 `await updatePresetWith('in_use', …)`、`generate`、`triggerSlash` 都会等它。
- `getPreset(name)` 只能读正在用的那个，而且只在脚本窗里有。读别的用 `CicaTavern.presets.get(id)`，或者在 `updatePresetWith(name, preset => …)` 里拿。
- `replacePreset` 没列进去的条目还留着，不会删。`renamePreset` 新名字被占了返回 `false`，什么都不动。
- `getPersona(name)`、`getCharacter(name)` 返回 Promise。当前人设的名字和描述不等也能直接读。人设没有头像、绑定的世界书、插入位置这几项，写了不起作用。
- `getPersonaNames()`、`getCharacterNames()` 列出全部，当前的在第一个；插件没声明 `personas`、`characters` 时只有当前的。
- `getCurrentPersonaName()` 是玩家在这段故事里的名字。卡自己给玩家起了名时，它和人设的名字不一样：改当前人设写 `'current'`，别拿它当人设名。
- `createWorldbook`、`replaceWorldbook` 写的仍是**只属于这段对话**的书。把它写进 `createCharacter({ worldbook })`、`rebindGlobalWorldbooks`、`rebindCharWorldbooks`，它就存进玩家的世界书库。直接在库里建用 `CicaTavern.books.create`。
- 世界书条目没写 `strategy.type`、也没写关键词的，算常驻；写了关键词的算关键词触发。
- `rebindGlobalWorldbooks`、`rebindCharWorldbooks` 里有一本找不到就报错，什么都不改。卡里自带的世界书一直在，摘不掉；写进 `createCharacter`、`rebindGlobalWorldbooks` 时，存一本一样的进世界书库。
- `rebindCharWorldbooks` 的 `primary`、`additional` 各管各的，没写的不动。卡没有自带世界书时，挂着的第一本就是 `primary`。
- `importRawCharacter(name, 文件)` 只按 `name` 找：有叫这个名字的卡就换成新版，没有就新建一张；下次用同一个 `name` 就是更新它。
- `getCharWorldbookNames()` 只读当前这张卡的；别的卡看 `(await getCharacter(name)).worldbook`。
- `deleteCharacter` 不管 `delete_chats` 写什么，都不删对话。`setLorebookSettings` 只有 `selected_global_lorebooks` 起作用。

**改动记录（`CicaTavern.changes`，4.0.0 起）。** 你的代码对预设、人设、角色卡、世界书做的改动，应用都先记下原样再写。玩家在改完的那条提示里、或者「设置 → 更多 → 改动和回收站」里能撤，你也能撤自己的：

```js
const [last] = await CicaTavern.changes.list()          // 只有自己的，新的在前
try {
  await CicaTavern.changes.undo(last.id)
} catch (error) {
  // 玩家后来改过同一处：什么都没动。留玩家的，把其余的撤掉：
  if (error.code === 'changed') await CicaTavern.changes.undo(last.id, { conflicts: 'mine' })
}
```

- 不用声明能力，也不用玩家点过。看不到、也撤不了别人的改动和玩家自己的删除。
- 删除也是一次改动，东西在回收站里，撤销就是还原，编号不变。
- 10 分钟内反复改同一样东西，中间没有别人改过，算一条，撤销回到第一次改之前。想让玩家能一步步撤，就一次改完，别拆成很多次。
- 撤销以后，正开着的对话用到了它，应用自己重建固定前缀；正在生成时报 `busy`。
- **消息和变量的改动不记**：写错了没有撤销，改之前自己留一份。记忆簿的改动在记忆簿自己的「最近修改与撤销」里。

读剧情存档和记忆簿（`system`）：都是只读的，装上时列给玩家看，不问。每次读，服务器都再查一遍插件开着、声明了 `system`；读的都是玩家当前这条分支。服务器沙盒里的脚本（跟着 MVU 事件的）也有同名的 `CicaTavern.context.usage/archive`、`CicaTavern.memory.list/recalled`，没有 `vn`。通知在保存成功之后才发，一件事一次，只发给这段对话这条分支里开着、有 `system` 的插件框架；`kind` 有 `compactionStarted`、`compaction`、`compactionFailed`、`compactionEdited`、`compactionDropped`、`memory`、`reload`（切了分支、回退、同步了）、`vn`。**不保证送达**：页面关着、休眠、切到别的对话时的通知不补发，插件在页面回来、换回这段对话时自己重读一遍，以读到的为准。服务器沙盒里另有 `compacted`、`memoryChanged` 两个事件（`eventOn('compacted', fn)`，只发给有 `system` 的插件脚本）。

朗读（`CicaTavern.voice`）：每个插件每分钟最多 10 次、一次最多 500 字，服务器上计数。玩家的音色走云端语音服务（要花钱）时，插件第一次用会问玩家一次，回答按插件和服务记在运行酒馆的那台电脑或手机上；浏览器音色和本地语音桥接不问。应用自己正在朗读时，插件的排在后面，不打断。

剧情标注在 `memory.list()` 条目的可选字段 `story` 里。没有标注或使用较早版本时，不要假设它存在。以下字段也都可能省略：

- `when` 是故事里的时间文字，`people` 是涉及人物的名字数组。出场不等于知情，不要从这里推断谁知道秘密。
- `basis` 为 `fact`、`rumor`、`guess`（事实、传闻、推测）；`state` 为 `open`、`done`、`cancelled`、`past`（待履行、已履行、已取消、已过时）。过往记录不代表当前情况。
- `muted: true` 表示只留档。若有 `knownBy` 数组，仅列出明确知情的人；空数组表示范围待核对，不能当作公开。字段缺失是未标注，不是所有角色已知。玩家查阅和角色视角要分开，选取参考资料时先核对所有发言人，资料或视角不明就不要自动带出受限内容，摘要和标题也一样。

旧版应用里没有这些接口：先看 `window.CicaTavern?.context` 在不在，插件文件里写 `"requires": { "app": "3.2.0" }`。

分批存储每批最多 100 对、约 64,000 字，和 `localStorage` 合计默认 5,000,000 字，玩家可以在「数据与容量」里放宽到 10,000,000 字（4.0.x 是 500,000 和 5,000,000）。删掉对话、卸载插件时一起删。参数、失败时的 `error.code` 和示例见创作者工具包的 `api/cicatavern.md`。

**多端同步（4.0.1 起）。** 两台设备都装了这个插件，它存的东西就自动同步，不用声明，接口也没变：`localStorage`、跨对话共用的（`scope: 'plugin'`）、按对话存的都在内。更早的版本里分批存储只在本机。写的时候照这几条来：

- **一条数据一个键。** 两台设备都改过时按键合：不同的键都留下，同一个键用较新的，不通知插件。一条记忆、一个联系人各用一个键，合起来谁也不丢；把整个名册塞进一个键，两台同时加人，就只剩一边的。被换下的旧数据在玩家的同步回收站里留 30 天。
- **新旧看的是这段对话的数据最后一次改动的时间**，不是每个键各看各的。所以没变的东西不要反复重写。
- **`localStorage` 不拆开合**：两边改的键有重叠，就整份用较新的一边。会在两台设备上各自增加的数据放分批存储。
- 同步写进来以后 `revision` 会变。带着旧的 `revision` 写会得到 `conflict`，重新读再写就行；不带的话，写的那几个键会盖掉刚同步来的。
- 键要两台算出来一样：用楼层的节点编号、人物的名字，不要用这台设备才有的编号。`plugins.list` 里的 `id` 每台不同。
- 刚装上或重装以后，先读再写默认值也行，直接写也不会丢：两台里早就装着的那台有同一个键，就用那台的。
- 后台任务的进度（`lastTurn`）每台各记各的，任务存进来的东西照样同步。写的键固定下来，另一台再做一遍也只是同一条。

**接口版本和弃用（4.0.0 起）。**

- `CicaTavern.has(name)`：这个应用在这里有没有某个接口，返回 `true` / `false`，不会抛错。`name` 不带 `CicaTavern.`，如 `'memory.list'`、`'scriptWindow.open'`。4.0.0 之前的应用没有 `has`，所以写成 `CicaTavern.has?.('…')`，得到 `undefined` 就当没有；3.x 就有的接口照旧看 `window.CicaTavern?.context` 这样在不在。
- `has` 只说有没有，**不说能不能用**：插件没声明要的能力、玩家没同意、没打开对话时，接口在，调用照样失败。
- `CicaTavern.apiVersion`：整数，4.0.0 是 `1`，4.0.1 是 `2`，4.1.0 是 `3`。哪一版应用加了接口或改了已有接口的行为，就加一，和应用版本分开。平时用 `has`；同一个接口多了选项时才看这个数。
- 插件和卡的框架、独立悬浮页、服务器沙盒（跟着 MVU 事件的脚本、改写请求的脚本）里都有这两个，各说各处有的接口。比如服务器沙盒里 `has('panel.open')` 是 `false`。
- 应用发布过的接口不会直接去掉。要换掉一个时先标「弃用」：创作者工具包的接口表和 `CicaTavern.help()` 里写明从哪版起、改用什么（`deprecated: { since, use }`），之后至少再留一个小版本（4.1 弃用的，最早 4.3 去掉）。现在没有弃用的接口。
- 直接找应用自己的页面元素（`parent.document` 里的按钮、类名）不算接口：能找到也不保证下一版还在。缺什么接口，提给我们加。

---

### 5.5 独立悬浮页：跨卡小工具

读 [工具包的完整接口和示例](../creator-kit/api/cicatavern.md)（在独立工具包中是 `api/cicatavern.md`）。这里是宿主入口，和 5.4 的普通框架不同：没有酒馆助手全局对象、消息正文、模型、普通联网桥或宿主 DOM；要用这些，用 `plugin.post` 请自己的脚本去做（第 8 条）。按完整函数名调用；不要把名字拆开动态拼装。

1. 启用后系统显示可拖动的入口，点开就能用，不先问权限。玩家可以在 设置 → 更多 → 插件 → 展开 → 权限… 里单独关掉哪一项，更新后照旧，所以每次操作都要能处理被拒绝的情况。
2. `CicaTavern.overlay.onOpen(fn)` 中读取最新数据。每次打开触发；`onClose(fn)` 中释放图片并移除事件监听。关闭后不再取新数据，同一个页面可以重用；停用、替换、卸载会销毁。顶部预留宿主的名称、收起和关闭按钮，不用自己重复画。页面不能自行强制弹出。
3. `navigation.cards()` 只给编号、名称、分组、置顶与收藏。已归档卡除当前卡外不列出。头像用 `avatar(id)` 按需读重绘的 96 像素缩略图；`chats({cardId})` 和 `recent({limit:32})` 只返回编号、卡编号、标题、更新时间、轮数，不含正文或预览。`recent` 默认 64，最多 512。标题相同要靠编号区分。
4. 读取和切换分开。让用户点选后直接调用 `CicaTavern.navigation.openChat(id)` 或 `openCard(id)`；成功返回表示已交给应用处理，实际导航仍遵循同步、失败重试与草稿规则，不代表对话已加载。不要在打开事件、定时器里尝试操作或自动重试写入。
5. `ui.open(name)` 仅可打开 settings、presets、worldbooks、gallery、memory、plugins；`ui.dialog({title,text,buttons})` 是标明插件名的纯文本选择框，最多五项，返回从 0 开始的选择或 -1。返回的选择不是下一次操作的点击授权。`ui.toast(text)` 有频率限制。`ui.theme()`、`ui.onThemeChange(fn)` 只提供语言和主题色。`overlay.preferences.get()/set(object)` 只在本浏览器按插件编号保存 16 KiB 以内的 JSON 对象，不是同步存档。
6. `library.updateCard(id,{favorite:true,group:'在读'})` 还支持 `pinned`；`library.renameChat(id,title)` 改对话标题。由宿主显示实际目标，用户取消返回 false。改卡的内容、删卡用 `characters`，见第 8 条。
7. 玩家关掉了这一项、缺少操作、页面已关闭时可能收到 `NOT_ALLOWED`、`NEED_GESTURE`、`OVERLAY_CLOSED` 等错误。运行时在 `web/plugin-overlays.js` 单独校验。弹窗关闭和切换会中断未完成的读取，请保留取消路径。
8. 4.0.0 起，悬浮页里还有这些普通框架的接口，写法和结果相同，按声明的能力放行：`model.…`（没有 `onText`）、`chat.…`、`presets.…`、`personas.…`、`characters.…`、`books.…`、`changes.…`（这五组 4.0.0 起）、`memory.add/update/remove`、`plugin.post/onMessage`、`plugin.storage`、`plugins.list/emit/on/request`、`events.on`（没有 `generation.stream`）、`panel`、`page.open/close`、`settingsPage.open`、`scriptWindow.open/close`、`context`、`memory`、`vn`、`voice`。用 `CicaTavern.has('plugin.post')` 查有没有。
   - 要等 `overlay.onOpen` 之后才能调用；关着时收不到任何通知。漏过的事件会让下一个事件的 `missed` 是 `true`。所以悬浮页不能用 `plugins.handle` 回应别的插件，这件事放在脚本里做。
   - 打开面板、整页、设置页或脚本窗时，悬浮页自己收起来让开，没打开成会回来；没有那一页时是 `NO_PAGE`。
   - `ui.dialog` 写了 `input` 或对象形式的按钮时，和普通框架的一样返回对象；按钮是字符串数组时照旧返回序号。

   ```js
   // 悬浮页：请脚本用模型写一句
   CicaTavern.plugin.onMessage(data => { if (data.line) show(data.line) })
   button.onclick = () => CicaTavern.plugin.post({ write: '问候' })
   // 脚本
   CicaTavern.plugin.onMessage(async data => {
     if (data.write) CicaTavern.plugin.post({ line: await generateRaw({ user_input: data.write }) })
   })
   ```

## 6. 信任和写入标记

这一节说的是玩家那边会发生什么。开发时要知道，免得以为插件坏了。

### 6.1 只对从工坊装的插件生效

从文件装的插件算玩家自己的，它写的东西不标记、不拦。所以**你在本机从文件装着测试，看不到下面这些**；发布后别人从工坊装，就会遇到。

### 6.2 玩家会看到什么

- **写过变量、消息以后：** 插件改过这段对话的变量、消息，或者开场，这段对话里卡的界面会先关掉脚本，被关的那条消息上方挂一条提示条，带「信任这个插件」和「知道了」，直到玩家信任它。
- **写过全局变量以后：** 所有对话里卡的界面都先关脚本，直到玩家信任。设置 → 更多 → 插件 的列表下面会列出这些插件。
- **写过输入框以后：** 输入框上方一行写出哪些插件往这里写过。里面的斜杠命令在玩家信任之前**不执行**，留在输入框里。信任以后，命令也只能做那个插件声明过的事。发出去的消息带标记，算那个插件的。
- **更新以后：** 信任是按插件文件的指纹记的。新版本文件变了，要重新信任。能力变多的新版本，更新前先列出多了什么；「权限…」里的选择都照旧。
- **标签：** 从官方工坊装的标「官方审核过」；从第三方源装的、从文件装的标「未审核」，打开前会多问一句。
- **不归这里管的：** 插件写进预设或角色卡的脚本和正则，按那个预设或那张卡自己的来运行，不受插件的联网名单和「信任」管。

### 6.3 玩家在哪里开关、信任

不只是消息上方的提示条，下面几处都能做，用的是同一份状态：

- **设置 → 更多 → 插件：** 每个插件一行，有开关。从工坊装的，下面还有一张信任小卡片：「工坊」徽章、一句说明、「信任这个插件」按钮；信任过的写「已信任 · 收回」。
- **工坊 → 已安装：** 插件那一行也有开关，下面是同一张信任卡片。
- **消息上方的提示条：** 见 6.2。
- **未审核的**，不管在哪里点信任（设置、工坊 → 已安装、对话里的提示条、输入框上方的提示），都先确认一次；打开开关前也会问一句。
- **被锁住的、被工坊当恶意内容下架的、来自被标为恶意的源的：** 工坊 → 已安装 里没有开关和信任按钮，只写一句为什么。被锁住的插件会被关掉；设置 → 插件 里还能自己打开，但要先确认「只有你清楚它是什么、信得过它时才这样做」。

### 6.4 写插件时怎么少给玩家添麻烦

- 只是插件自己的数据（设置、缓存、统计），存 `localStorage` 或 `getVariables({ type: 'script' })`，不写对话变量。这些不算写进对话。
- 只在真需要时写对话变量、消息、输入框。写了，就在说明里写清楚写什么、为什么。
- 不要往输入框塞斜杠命令让玩家发。

---

## 7. 本地测试

### 7.1 步骤

1. 把插件存成一个 `.json` 文件（导出的文件名是 `插件名.cicaplugin.json`，文件名随意）。
2. 设置 → 更多 → 插件 →「从文件安装…」，选这个文件。提示「装上了插件……先关着」。
3. 在列表里看「能做的事」和「会连接」，和你预期的对一对。少了，说明代码里认不出来那个调用（见 2.1）。
4. 打开插件的开关（设置 → 更多 → 插件；从工坊装的也可以在 工坊 → 已安装 里开）。没审核过的会问一句「没有经过官方审核……确定打开吗？」，选确定。
5. 打开任意一段对话：看输入框上方的按钮、右栏的面板；有设置页的，回到插件列表点「设置页」。
6. 出了问题，看 设置 → 更多 → 错误日志。

**改了代码要重装：** 再次「从文件安装…」，或者把文件拖进窗口。名字一样、去掉版本号后一样（「背包面板 0.40」和「背包面板 0.41」），或者 `release.id` 一样，就会问「替换旧的」还是「另装一份」；像的有好几个时列出来让你选。名字完全变了的，展开那个插件点「从文件更新…」：

- **替换旧的**：名字跟着新文件走，开关、设置、存的数据、脚本变量和权限回答都留着。提示条上能「撤销」，每个插件留最近 3 份旧版。新版本能做的事变多了，或者要连的地址变多了，替换前会列出来，替换后在「权限…」里标「新」。
- **另装一份**：多出一个新插件（重名的后面加 ` (2)`），设置从头开始。
- 从工坊装的插件不能用文件替换，要在工坊里更新。

卸载会一起删掉它的脚本、面板、设置页、玩家给它的权限，和它存的数据（`localStorage` 和分批存储）。

### 7.2 常见问题

**按钮不出来**

- 插件没开，或者没有对话开着。
- 按钮没写进 `button.buttons`，只在代码里用变量或拼接给了名字。
- 按钮写了 `"visible": false`。
- 一段脚本超过 6 个按钮（设置里的和代码里读出来的加起来），后面的不显示。
- 插件列表里「能做的事」没有「在输入框上方加按钮」。
- 作者在设置里写了 `button.enabled: false`。

**被拦下（提示「没有声明……」）**

- 那个函数是拼出来的、或者通过别的名字调用的，扫描认不出来。改成直接调用原名。
- 联网：要连的主机没有以完整地址出现在代码里。把 `https://主机/…` 写出来。
- 联网：地址带了非默认端口（`:8443` 之类），或者连的是 `localhost`。名单不记端口、不记 `localhost`，浏览器会拦下（见 2.2）。
- 改预设、人设、角色卡、世界书要写全名：`CicaTavern.presets.create(…)`，或者先 `const { presets } = CicaTavern`。名字拼出来的认不出。

**脚本没跑**

- 插件关着、被锁，或者没有对话开着。
- 脚本被当成服务器脚本了（它听 MVU 事件又不碰页面），而你以为它在页面上。服务器脚本只在变量更新时跑。
- 调了 4.3 里没有的函数，脚本在那里报错停了。
- 找酒馆自己的页面元素（`#chat`、`.mes` 等），这里没有。
- 脚本被当成了「从网址加载的脚本」：**1500 字以内**的脚本，只要出现 `http(s)://…/….js` 或 `.mjs` 这样的地址，**写在注释里也算**，就被当成加载器（`server/helper-scripts.mjs` 的 `describe`）。这种脚本只有玩家在 设置 → 更多 → 隐私与网络 打开「加载酒馆助手脚本库」才跑。插件别从网址加载代码；短脚本里也别写 `.js` 地址，注释里也别写。
- 语法错误：看错误日志。

**面板或设置页是空的**

- 没开对话（面板需要对话，设置页不需要）。
- `pages.*.html` 是空的，被跳过了。插件列表里没有「设置页」按钮，就是这个原因。
- 页面只写了背景色或只写了文字颜色，在某种主题下两者混在一起，看起来像空的。两个都写上，或者都不写（见 5.3）。

---

## 8. 发布到工坊

### 8.1 从哪里发

- 设置 → 更多 → 插件 → 从文件装的插件有「发布到工坊…」；或者
- 工坊顶栏「发布」→ 种类选「插件」→ 选你的插件。

从工坊装的插件不能再发布。发布要先登录，并设好作者短名（2 到 32 个小写字母、数字、连字符，不以连字符开头，不能用 admin、official、cicatavern 这类保留名）。不登录也可以「只导出文件」，得到一个 `.cicasubmit` 交给别人。

### 8.2 要填什么

照 `server/workshop/publish.mjs` 的 `itemOf` 和 `build`：

| 项 | 规则 |
| --- | --- |
| 条目名 | 小写字母、数字、连字符，以字母或数字开头，最多 48 字。条目编号是「作者短名.条目名」，定了不能改。 |
| 名字 | 必填，最多 80 字 |
| 一句话简介 | 必填，最多 200 字 |
| 详细介绍 | 最多 2000 字 |
| 版本号 | `1.0.0` 这样。新版本必须比上次发布的大。 |
| 分级 | 全年龄 / 15+ / 18+，必选 |
| 分区 | 必选，要和分级对得上：全年龄、15+ 只能选一般向；18+ 选 NSFW 分区之一 |
| 标签 | 最多 8 个，每个 20 字 |
| 许可 | 能不能转载、能不能改编、要不要署名，三项都要选；来源必填（原创、同人写原作名、获授权转载） |
| 理由 | 插件会「自己发送」「调用模型」「联网」的，每项写一句为什么需要（最多 300 字）。玩家装之前会看到。缺了不让提交。 |
| 更新说明 | 最多 600 字。`release.changes` 写了的会预填 |
| 贡献者 | 可以不填，最多 10 位：名字、做了什么、工坊短名 |
| 图片 | 缩略图一张，预览图最多 12 张；只收 PNG、JPEG、WebP，每张 2 MB 以内，不合格的直接不带 |
| 发布声明 | 必须勾选；18+ 还要看完并勾选成人投稿说明 |

出新版本：插件那一行的「发布更新…」只有一页，上次填过的都带过来。

文件最大 20 MB。插件里有从网上加载代码的部分（`remote`），提交时就会被拒：「插件里有从网上加载代码的部分，官方的工坊不收」。

### 8.3 审核看什么

官方工坊人工审核（审核脚本 `scripts/workshop-review.mjs`，能力判断同 `server/workshop/scan.mjs`）：

- 程序列出：几段脚本、几个页面、能做的事、会连接的主机，和你写的理由放在一起对。
- 审核人要**读完全部脚本和页面的代码**，才能标「脚本已读」。官方源只上架读过的版本。
- 新版本列出和上一版的代码差别，审核人重读改动的部分。
- 有 `remote` 的直接退回。

容易过审的写法：

- 代码短、可读、有注释。不要压缩、混淆，不要把代码藏在字符串里再执行。
- 能力和主机只要用得到的。每多一个，审核和玩家都要多看一眼。
- 理由写具体：「按『查天气』时从 api.example.com 取当地天气」，不要写「需要联网」。
- 在 `about` 里写清楚：加了什么按钮、面板，写不写对话变量、写什么。

审过以后，从官方工坊装的标「官方审核过」，但装上后照样先关着，由玩家自己打开（设置 → 更多 → 插件，或 工坊 → 已安装）。

---

## 9. 两个完整示例

两个都放在 `docs/plugin-examples/`，可以直接「从文件安装」。`test/plugin-guide-examples.test.mjs` 会核对：文件被安装接口接受、装上关着并标「未审核」、能力和下面写的一样、按钮出现在按钮条的数据里、页面原样保存，并且这份文档里贴的代码和文件一字不差。（还没有在真浏览器里点过。）

### 9.1 记分板：一个按钮加对话变量

能力：`vars`、`buttons`。没有页面，不联网。

做的事：输入框上方两个按钮。「加一分」把对话变量 `记分板.分数` 加 1，「看分数」弹出现在的分数。每段对话各记各的。

脚本代码：

```js
// 记分板：按「加一分」给这段对话记一分，按「看分数」看现在几分。
// 分数存在对话变量「记分板.分数」里，每段对话各记各的。
const KEY = '记分板'

function score() {
  const board = getVariables({ type: 'chat' })[KEY]
  return Number(board && board.分数) || 0
}

eventOn(getButtonEvent('加一分'), () => {
  const next = score() + 1
  insertOrAssignVariables({ [KEY]: { 分数: next } }, { type: 'chat' })
  toastr.success('现在 ' + next + ' 分')
})

eventOn(getButtonEvent('看分数'), () => {
  toastr.info('现在 ' + score() + ' 分')
})
```

完整文件 `docs/plugin-examples/scoreboard.cicaplugin.json`：

```json
{
  "format": "cicatavern-plugin",
  "version": 1,
  "name": "记分板",
  "about": "在输入框上方加「加一分」「看分数」两个按钮，给每段对话记分。分数存在这段对话的变量里。",
  "scripts": [
    {
      "type": "script",
      "id": "scoreboard-main",
      "name": "记分",
      "enabled": true,
      "content": "// 记分板：按「加一分」给这段对话记一分，按「看分数」看现在几分。\n// 分数存在对话变量「记分板.分数」里，每段对话各记各的。\nconst KEY = '记分板'\n\nfunction score() {\n  const board = getVariables({ type: 'chat' })[KEY]\n  return Number(board && board.分数) || 0\n}\n\neventOn(getButtonEvent('加一分'), () => {\n  const next = score() + 1\n  insertOrAssignVariables({ [KEY]: { 分数: next } }, { type: 'chat' })\n  toastr.success('现在 ' + next + ' 分')\n})\n\neventOn(getButtonEvent('看分数'), () => {\n  toastr.info('现在 ' + score() + ' 分')\n})\n",
      "info": "按钮写在 button.buttons 里，代码用 getButtonEvent 听按钮。",
      "button": {
        "enabled": true,
        "buttons": [
          {
            "name": "加一分",
            "visible": true
          },
          {
            "name": "看分数",
            "visible": true
          }
        ]
      },
      "data": {}
    }
  ]
}
```

要点：

- 按钮名同时出现在 `button.buttons` 和 `getButtonEvent('…')` 里，两边要一字不差。
- 分数是故事的一部分，所以存对话变量；如果只是插件自己的统计，存 `localStorage` 更好（见 6.4）。

### 9.2 掷骰：按钮 + 右栏面板 + 设置页

能力：`vars`、`buttons`、`panel`、`settings`。不联网。

做的事：

- 脚本：按「掷骰」掷一次，结果记进对话变量 `掷骰.记录`（最近 10 次），再用 `CicaTavern.plugin.post` 通知面板。
- 面板：列出记录，带「清空」按钮；收到脚本的消息就重画。
- 设置页：选几面骰，存进插件的 `localStorage`，同时通知正开着的脚本。

这里用 `updateVariablesWith` 整个替换记录，不用 `insertOrAssignVariables`：后者按位置合并数组，清空时旧记录会留下。

脚本代码：

```js
// 掷骰：按「掷骰」掷一次，结果记进对话变量「掷骰.记录」（只留最近 10 次），
// 再告诉右栏面板重画。几面骰在设置页里选，存在插件自己的 localStorage 里。
const KEY = '掷骰'
let faces = Number(localStorage.getItem('faces')) || 20

// 设置页改了面数会发消息过来：变量 faces 只在打开对话时读了一次，要跟着改。
CicaTavern.plugin.onMessage(message => {
  if (message && message.type === 'faces') faces = Number(message.faces) || 20
})

eventOn(getButtonEvent('掷骰'), () => {
  const roll = 1 + Math.floor(Math.random() * faces)
  const old = getVariables({ type: 'chat' })[KEY]
  const list = ((old && old.记录) || []).concat([{ 面数: faces, 点数: roll }]).slice(-10)
  updateVariablesWith(vars => {
    vars[KEY] = { 记录: list }
    return vars
  }, { type: 'chat' })
  toastr.info('d' + faces + ' → ' + roll)
  CicaTavern.plugin.post({ type: 'rolled', list })
})
```

面板 `pages.panel.html`：

```html
<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 8px 10px; font: 13px/1.6 system-ui, sans-serif; color: #2b2b2b; background: #f6f6f3; }
  ol { margin: 0; padding-left: 1.6em; }
  .empty { margin: 0; color: #777; }
  button { margin-top: 6px; font: inherit; }
</style>
</head>
<body>
<div id="list"></div>
<button id="clear" type="button">清空</button>
<script>
  const KEY = '掷骰'
  const box = document.getElementById('list')

  function draw(list) {
    if (!list.length) {
      box.innerHTML = '<p class="empty">还没掷过。按输入框上方的「掷骰」。</p>'
      return
    }
    const ol = document.createElement('ol')
    for (const one of list.slice().reverse()) {
      const li = document.createElement('li')
      li.textContent = 'd' + one.面数 + ' → ' + one.点数
      ol.append(li)
    }
    box.replaceChildren(ol)
  }

  const saved = getVariables({ type: 'chat' })[KEY]
  draw((saved && saved.记录) || [])

  // 脚本掷完会发消息过来。
  CicaTavern.plugin.onMessage(message => {
    if (message && message.type === 'rolled') draw(message.list)
  })

  document.getElementById('clear').onclick = () => {
    updateVariablesWith(vars => {
      vars[KEY] = { 记录: [] }
      return vars
    }, { type: 'chat' })
    draw([])
  }

  CicaTavern.panel.setTitle('掷骰记录')
</script>
</body>
</html>
```

设置页 `pages.settings.html`：

```html
<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 12px; font: 14px/1.6 system-ui, sans-serif; color: #2b2b2b; background: #f6f6f3; }
  .hint { color: #777; }
</style>
</head>
<body>
<label>几面骰：
  <select id="faces">
    <option value="6">6 面</option>
    <option value="20">20 面</option>
    <option value="100">100 面</option>
  </select>
</label>
<p id="saved" class="hint">改了马上生效，存在这个插件自己那里。</p>
<script>
  const pick = document.getElementById('faces')
  pick.value = localStorage.getItem('faces') || '20'
  pick.onchange = () => {
    localStorage.setItem('faces', pick.value)
    // 正开着的对话里，脚本已经读过面数了：发消息告诉它。
    CicaTavern.plugin.post({ type: 'faces', faces: Number(pick.value) })
    document.getElementById('saved').textContent = '已保存：' + pick.value + ' 面'
  }
</script>
</body>
</html>
```

完整文件 `docs/plugin-examples/dice-panel.cicaplugin.json`：

```json
{
  "format": "cicatavern-plugin",
  "version": 1,
  "name": "掷骰",
  "about": "输入框上方加一个「掷骰」按钮，右栏放一块面板列出最近 10 次结果；几面骰在设置页里选。",
  "scripts": [
    {
      "type": "script",
      "id": "dice-main",
      "name": "掷骰",
      "enabled": true,
      "content": "// 掷骰：按「掷骰」掷一次，结果记进对话变量「掷骰.记录」（只留最近 10 次），\n// 再告诉右栏面板重画。几面骰在设置页里选，存在插件自己的 localStorage 里。\nconst KEY = '掷骰'\nlet faces = Number(localStorage.getItem('faces')) || 20\n\n// 设置页改了面数会发消息过来：变量 faces 只在打开对话时读了一次，要跟着改。\nCicaTavern.plugin.onMessage(message => {\n  if (message && message.type === 'faces') faces = Number(message.faces) || 20\n})\n\neventOn(getButtonEvent('掷骰'), () => {\n  const roll = 1 + Math.floor(Math.random() * faces)\n  const old = getVariables({ type: 'chat' })[KEY]\n  const list = ((old && old.记录) || []).concat([{ 面数: faces, 点数: roll }]).slice(-10)\n  updateVariablesWith(vars => {\n    vars[KEY] = { 记录: list }\n    return vars\n  }, { type: 'chat' })\n  toastr.info('d' + faces + ' → ' + roll)\n  CicaTavern.plugin.post({ type: 'rolled', list })\n})\n",
      "info": "",
      "button": {
        "enabled": true,
        "buttons": [
          {
            "name": "掷骰",
            "visible": true
          }
        ]
      },
      "data": {}
    }
  ],
  "pages": {
    "panel": {
      "title": "掷骰记录",
      "html": "<!doctype html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n<style>\n  body { margin: 0; padding: 8px 10px; font: 13px/1.6 system-ui, sans-serif; color: #2b2b2b; background: #f6f6f3; }\n  ol { margin: 0; padding-left: 1.6em; }\n  .empty { margin: 0; color: #777; }\n  button { margin-top: 6px; font: inherit; }\n</style>\n</head>\n<body>\n<div id=\"list\"></div>\n<button id=\"clear\" type=\"button\">清空</button>\n<script>\n  const KEY = '掷骰'\n  const box = document.getElementById('list')\n\n  function draw(list) {\n    if (!list.length) {\n      box.innerHTML = '<p class=\"empty\">还没掷过。按输入框上方的「掷骰」。</p>'\n      return\n    }\n    const ol = document.createElement('ol')\n    for (const one of list.slice().reverse()) {\n      const li = document.createElement('li')\n      li.textContent = 'd' + one.面数 + ' → ' + one.点数\n      ol.append(li)\n    }\n    box.replaceChildren(ol)\n  }\n\n  const saved = getVariables({ type: 'chat' })[KEY]\n  draw((saved && saved.记录) || [])\n\n  // 脚本掷完会发消息过来。\n  CicaTavern.plugin.onMessage(message => {\n    if (message && message.type === 'rolled') draw(message.list)\n  })\n\n  document.getElementById('clear').onclick = () => {\n    updateVariablesWith(vars => {\n      vars[KEY] = { 记录: [] }\n      return vars\n    }, { type: 'chat' })\n    draw([])\n  }\n\n  CicaTavern.panel.setTitle('掷骰记录')\n</script>\n</body>\n</html>\n"
    },
    "settings": {
      "title": "掷骰的设置",
      "html": "<!doctype html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n<style>\n  body { margin: 0; padding: 12px; font: 14px/1.6 system-ui, sans-serif; color: #2b2b2b; background: #f6f6f3; }\n  .hint { color: #777; }\n</style>\n</head>\n<body>\n<label>几面骰：\n  <select id=\"faces\">\n    <option value=\"6\">6 面</option>\n    <option value=\"20\">20 面</option>\n    <option value=\"100\">100 面</option>\n  </select>\n</label>\n<p id=\"saved\" class=\"hint\">改了马上生效，存在这个插件自己那里。</p>\n<script>\n  const pick = document.getElementById('faces')\n  pick.value = localStorage.getItem('faces') || '20'\n  pick.onchange = () => {\n    localStorage.setItem('faces', pick.value)\n    // 正开着的对话里，脚本已经读过面数了：发消息告诉它。\n    CicaTavern.plugin.post({ type: 'faces', faces: Number(pick.value) })\n    document.getElementById('saved').textContent = '已保存：' + pick.value + ' 面'\n  }\n</script>\n</body>\n</html>\n"
    }
  }
}
```

---

## 附：给 AI 编程助手的检查单

写完插件，交给用户之前逐条对：

- [ ] `format` 是 `"cicatavern-plugin"`，`scripts` 每项都有字符串 `content`。
- [ ] 「插件名/脚本名」合起来不超过 60 字。
- [ ] 每个按钮都写进了 `button.buttons`，名字和代码里 `getButtonEvent` 的一字不差；每段脚本不超过 6 个。
- [ ] 用到的每种能力，代码里都直接调用了原名的函数；没有拼函数名。
- [ ] 联网的主机都以完整 `https://` 地址写在代码里，用默认端口，不是 `localhost`；没有从网址加载代码；1500 字以内的脚本里（连注释）没有 `.js` 地址。
- [ ] 没调第 4.3 节里那些函数，没找酒馆自己的页面元素。
- [ ] 面板和设置页的背景色和文字颜色要么都写，要么都不写。
- [ ] 跨框架的设置变化用 `CicaTavern.plugin.post` 通知，或者听 `storage` 事件。
- [ ] 插件自己的数据存 `localStorage` 或脚本变量，只有故事需要的才写对话变量。
- [ ] `about` 写清楚加了什么、写什么；用到发送、模型、联网的，准备好投稿理由。
- [ ] 按钮名不超过 40 字，最好 30 字以内（按钮上只显示 30 字）。
- [ ] 存 `localStorage` 的东西不大；可能变大的 `setItem` 包了 `try … catch`。
- [ ] 告诉用户：从文件安装、打开开关、开一段对话试；改代码后再从文件安装，选「替换旧的」。
