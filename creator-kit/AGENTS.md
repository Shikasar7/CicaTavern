# AGENTS.md：给编程助手的第一页

本仓库：<https://github.com/CicaTavern-Workshop/creator-kit>（国内镜像 <https://cnb.cool/cicatavern/workshop/creator-kit>）。

你在帮一位作者给 CicaTavern 创意工坊做内容。照下面的顺序做。英文版：[AGENTS.en.md](AGENTS.en.md)。

## 1. 先问作者四件事

开工前问清楚，别自己猜：

1. **做哪种作品**：角色卡、带素材的卡（文件包）、带卡片界面的卡、插件、mod、预设、正则集、世界书、文风、界面配色、状态栏外观、题材包。每种都有样板和格式说明（见第 4 节）。
2. **分级和分区**：全年龄、15+（有部分轻微暴力、恐怖等描写，但不露骨）、18+。全年龄和 15+ 的分区是「一般向」；18+ 在 NSFW 全性向、NSFW 男性向、NSFW 女性向三个分区里选一个。深渊区暂未开放，不能选。
3. **要不要**卡片界面（回复里的网页界面）、脚本、游戏规则。
   - 作者说「状态栏」时问清是哪种：应用照变量画的状态栏（不用写代码，在「修改角色卡 → 状态栏」里调）、卡自己的卡片界面（只在这张卡里），还是插件的右栏面板（所有对话都有）。
   - 要显示卡里的数值（金币、好感度……）时，问卡里这个数叫什么名字。
4. **至少要哪个版本的 CicaTavern**。工坊和插件要 3.0.0 起；`@frame-ui` 和 `CicaTavern.assetUrl` 要 2.9.1 起。

## 2. 硬规矩

- **不从网上加载代码。** 卡和插件里的脚本全部写进文件。`<script src="https://...">`、`import('https://...')`、把网上取来的文字当代码运行，官方工坊都不收。jQuery、lodash、Vue 这类常见库除外（按库名认）。
- **不涉及真人。** 不用真人照片，不写真实存在的人。涉及真人的色情内容一律不收。
- **18+ 的图**：不收无码内容。卡和文件包里的图，露出性器官的地方要用不透明的码盖住（半透明、细线不算）。打码用工具包里的 `mosaic/mosaic.html`（双击在浏览器里打开，不联网）。你没法替作者判断图里有什么：请作者用这个页面自己框、自己逐张看过再导出，不要自己去认图、替作者决定哪里该打码。**缩略图和预览图不能有裸露，18+ 也一样。** 角色外观不能像未成年人。
- **只用存在的接口。** CicaTavern 对象见 [api/cicatavern.md](api/cicatavern.md)，酒馆助手的函数见 [api/tavern-helper.md](api/tavern-helper.md)（标着「不支持」的不要用），用法见 [tutorial/03](tutorial/03-卡片界面和状态栏.md)、[tutorial/05](tutorial/05-插件.md)；没写到的不要编。不确定就问作者，或者写成「没有这个接口时不报错」。
- **会发消息、调用模型、联网的**，在交给作者时写清为什么需要，投稿时作者要逐项填理由。
- **不超过上限**：每种作品的字段和上限见 [spec/](spec/README.md)（`node tools/cica-workshop.mjs schema <种类>` 打印 JSON Schema），另见 [RULES.md](RULES.md)。

完整的收录规则在 [RULES.md](RULES.md)。

## 3. 工作流

工具是 `tools/cica-workshop.mjs`，只用 Node 18 以上自带的模块，在工具包根目录运行。

1. **复制样板**：`node tools/cica-workshop.mjs new <样板名> <新文件夹>`（样板名见第 4 节的表；不给样板名给种类也行，比如 `new card`）。
2. **改**：照 `spec/` 里这种作品的格式说明和对应的教程改，样板里的 README 写着改哪里。代码可以分开写成 `.js`、`.html`，在 JSON 里写 `"@file 相对路径"`，打包时会放进去。
3. **检查**：`node tools/cica-workshop.mjs check <文件夹或文件> --json`。每条结果是 `{ code, level, where, message, fix }`：有 `error` 就照 `fix` 改，再查，直到没有 `error`；`warn` 多半有问题，看一下；`info` 是审核时人会看的地方，交给作者时转告。代码表见 [spec/checks.md](spec/checks.md)。和应用投稿前、工坊审核用的是同一份检查代码。装了 `quickjs-emscripten`（在工具旁边 `npm i quickjs-emscripten`）还会查卡里 MVU 变量规则。
4. **打包**：`node tools/cica-workshop.mjs pack <文件夹>`：卡打成 `.cicapack`，mod 打成 `.cicamod`，插件等单文件作品打成一个 `.json`。`@file` 放进去，`files.json` 自动算，打完会再查一遍。
5. **在应用里试**：check 没有 error 以后，导入 CicaTavern 看效果和报错。
   - **mod** 只能试装到**从工坊装过的**那张卡上（「创意工坊 → 已安装 → 从文件装 mod…」）；作者自己导入的卡装不了。没有那张卡时，请作者先从工坊装上原卡再试。你自己试不了（没有工坊源、没有那张卡）就只跑 check 和 pack，把 `.cicamod` 交给作者去试。手写的 `.cicamod` 现在还不能直接投稿：应用只从「做成 mod…」投 mod，那是作者在应用里对卡做的改动，交给作者时要说清（见教程 06）。
   - 自己能跑 CicaTavern 的：导入，开一段对话看效果，再打开「检查这张卡」（卡的「⋯」里）看有没有「会出错」。
   - 跑不了的：把文件交给作者，请作者导入，把提示条和「设置 → 更多 → 错误日志」里的报错原样发回来，你再改。
   - 插件：装上后「设置 → 更多 → 插件」里列着应用读出来的「能做的事」。告诉作者你预期是哪几项，请他对一对；多出来的说明代码里用了你没想到的函数。
6. 交给作者：写明文件在哪、怎么导入、用到了哪些要写理由的能力（发消息、调用模型、联网）、作者要自己看的地方（图片和分级）。投稿由作者本人在应用的「发布」里做，见 [tutorial/10](tutorial/10-投稿和更新.md)。

## 4. 去哪找

| 作品 | 样板 | 格式 | 教程 | 应用帮助资料里的条目 |
| --- | --- | --- | --- | --- |
| 角色卡 | `templates/card-basic` | [spec/card.md](spec/card.md) | [01](tutorial/01-第一张角色卡.md) | `#card-import`、`#card-edit`、`#card-check` |
| 带素材的卡 | `templates/card-frame-ui`（带一张界面图） | [spec/cicapack.md](spec/cicapack.md) | [02](tutorial/02-带素材的卡（文件包）.md) | `#card-export-pack`、`#card-import-zip` |
| 卡片界面 | `templates/card-frame-ui` | [api/cicatavern.md](api/cicatavern.md) | [03](tutorial/03-卡片界面和状态栏.md) | `#card-ui-frames`、`#card-ui-permissions`、`#card-ui-sheet` |
| 游戏规则 | `templates/card-game-rules` | [spec/card.md](spec/card.md)（`data.extensions.cicatavern.game`） | [04](tutorial/04-游戏规则.md) | `#game-rules`、`#game-skill-adds`、`#game-skill-free` |
| 插件 | `templates/plugin-panel` | [spec/plugin.md](spec/plugin.md) | [05](tutorial/05-插件.md) | `#plugins`、`#plugins-make`、`#card-script-buttons` |
| mod | `templates/mod-basic` | [spec/mod.md](spec/mod.md) | [06](tutorial/06-给工坊里的卡做%20mod.md) | `#workshop-make-mod`、`#workshop-mod-file` |
| 预设 | `templates/preset` | [spec/preset.md](spec/preset.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#preset-import` |
| 正则集 | `templates/regex` | [spec/regex.md](spec/regex.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#regex-import-export` |
| 世界书 | `templates/worldbook` | [spec/worldbook.md](spec/worldbook.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#book-import` |
| 文风 | `templates/style` | [spec/style.md](spec/style.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#writing-style` |
| 界面配色 | `templates/palette` | [spec/palette.md](spec/palette.md) | [08](tutorial/08-界面配色和状态栏外观.md) | `#theme-my-palettes` |
| 状态栏外观 | `templates/look` | [spec/look.md](spec/look.md) | [08](tutorial/08-界面配色和状态栏外观.md) | `#status-bar-look-library` |
| 题材包 | `templates/genre` | [spec/genre.md](spec/genre.md) | [09](tutorial/09-题材包.md) | `#game-packs` |
| 投稿 | | [spec/item.md](spec/item.md)（投稿时填的信息） | [10](tutorial/10-投稿和更新.md)（也讲发新版本、撤回、申诉、换设备） | `#workshop-publish`、`#workshop-update-withdraw`、`#workshop-account`、`#workshop-adult` |

接口：[api/cicatavern.md](api/cicatavern.md)（CicaTavern 对象）、[api/tavern-helper.md](api/tavern-helper.md)（酒馆助手的函数，页面和服务器两边各支持哪些，要什么能力）。检查代码：[spec/checks.md](spec/checks.md)。

帮助资料是 CicaTavern 仓库里的 `docs/help/features.md`（原始文件：<https://raw.githubusercontent.com/Shikasar7/CicaTavern/main/docs/help/features.md>），在里面搜 `{#条目编号}`。全部文档的索引在 [llms.txt](llms.txt)。

## 5. 不要做的事

- 不要替作者投稿，也不要去点应用里的「提交审核」。
- 不要生成、读取或导出作者钥匙。
- 不要手改 `files.json` 的大小和指纹（`pack` 会算）。
- 不要把 18+ 的东西标成全年龄或 15+，不要把成人向的内容放进一般向的分区。
- 不要用别人的作品当素材，除非作者说明有授权；借思路可以，文字和图自己做。

## 格式速查

只列样板用到的，数字都照应用代码。每种作品完整的字段表在 [spec/](spec/README.md)。

**角色卡（JSON）**：SillyTavern 的 V2/V3 格式，`data.name` 必填。世界书在 `data.character_book.entries`，正则在 `data.extensions.regex_scripts`。导入时卡里已有同名的卡会问「更新还是另存」。

**游戏规则**：在 `data.extensions.cicatavern.game`。`level` 是 `off` / `light` / `full`；`words` 改叫法；`start.skills`、`start.things` 是开局技能和物品；`skills` 给技能定种类（`strike`、`sweep`、`heal`……），`items` 给物品定用处，`foes` 是敌人图鉴。写法见 [tutorial/04](tutorial/04-游戏规则.md)。**卡已经在应用里时，重新导入（更新或另存）都沿用应用里的旧规则**：试新规则要先删掉旧卡再导入。敌人的图放 `foes/`，在 `cicatavern-pack.json` 里写 `"parts": ["foes"]` 和 `"foes": { "敌人名": "文件名" }`。

**卡片界面代码（`@frame-ui`）**：

- 写进卡自己的世界书里一个标题（`comment`）叫 `@frame-ui` 的条目，条目 `enabled: false`（模型就读不到）。太长可以拆成几条，标题都以 `@frame-ui` 开头，按顺序接起来。
- 回复里的 HTML 写上 `@frame-ui`（比如 `<!-- @frame-ui -->`）才会载入这段代码。HTML 一般由卡的正则把模型写的标记换出来（`markdownOnly: true`，`placement: [2]`）。
- 这段代码**在回复里的 HTML 出来之前就运行**：找元素要等 `DOMContentLoaded`。
- `CicaTavern.frameUi` 为 true 表示代码已载入。只有 CicaTavern 有这个对象，写 `window.CicaTavern?.assetUrl` 先判断。

**按名字取卡里的图**：`CicaTavern.assetUrl({ image: '名字' })`（卡包的界面图）、`{ avatar: true }`（卡的头像）、`{ sprite: '人名', expression: '微笑' }`、`{ scene: '地名' }`、`{ cg: '组名', index: 0 }`。没有这张图时返回空字符串。地址每次启动都会变，不要存进变量。

**文件包（zip）**：根目录放 `card.json`（或 `card.png`）和 `cicatavern-pack.json`：`{ "format": "cicatavern-card-pack", "version": 1, "name": "卡名", "card": "card.json", "parts": ["images"], "images": { "图的名字": "banner.png" } }`，图放在 `images/` 下。图的文件名只能用英文字母、数字、`-`、`_`，后缀 png、jpg、webp，每张 12 MB 以内，最多 100 张；图的名字最多 40 字。整个包最多 500 MB、4000 个文件。

**插件（JSON）**：

- `{ "format": "cicatavern-plugin", "version": 1, "name", "about", "scripts": [...], "pages": { "panel": { "title", "html" }, "settings": { "title", "html" } } }`。脚本和页面至少要有一样。
- 每段脚本：`{ "type": "script", "id", "name", "enabled": true, "content": "代码", "info", "button": { "enabled": true, "buttons": [{ "name": "按钮名", "visible": true }] }, "data": {} }`。按钮写在 `button.buttons` 里，代码用 `eventOn(getButtonEvent('按钮名'), fn)` 听。
- 上限：名字 40 字，`about` 1000 字，最多 10 段脚本，每个页面 50 万字，页面标题 30 字。
- **能力不用写**：应用读代码认出它用了哪些函数（改变量、改消息、联网……）。只能用原名直接调用，拼出来的函数名认不出，运行时会被拦。联网只能连代码里写出完整地址的主机。**照字面找，注释和字符串也算**：注释里写 `fetch(` 会多列「连接网络」，自己的函数叫 `generate` 会多列「调用模型」。
- 插件的脚本、面板、设置页之间传消息：`CicaTavern.plugin.post(数据)`、`CicaTavern.plugin.onMessage(fn)`。面板：`CicaTavern.panel.open()` / `close()` / `setTitle(文字)`。
- 插件自己的数（卡里没有的）：`getVariables({ type: 'chat' })`、`insertOrAssignVariables({ 键: 值 }, { type: 'chat' })`，每段对话各存各的。
- **卡的数值**（状态栏上显示的那些，比如金币、好感度；MVU 卡的 `stat_data`）见下面「故事的数值」。**往对话变量里写同名的键不会改到它们，会被丢掉。**
- 脚本在打开对话约 0.8 秒后才起来，每次切换对话都重建：**起来时就当作对话刚打开**，不要等 `CHAT_CHANGED`。面板在切换对话、插件更新时会重建，打开时自己读一次。设置页不依赖对话，里面没有对话变量，也不要读卡的数值。脚本和面板里都能直接用 `eventOn`、`Mvu`。
- 按钮只有脚本收得到（面板要靠脚本 `plugin.post` 转告）；**按钮在运行时改不了**，名字一开始就写进 `button.buttons`。
- `eventOn`、`CicaTavern.plugin.*` 不算能做的事；只读变量也会列成「读写这段故事的状态数值」。
- `insertOrAssignVariables` 是深层合并：只改你给的键，别的留着。`getVariables({ type: 'chat' })` 读出来也带着卡的数值：插件的东西放在自己起名的一个键下面。不要写 `type: 'global'`（会让所有对话的卡界面先关掉脚本）。
- `localStorage`：插件的所有小窗共用一份，不分对话，重启还在，卸载时删掉，最多 50 万字。存设置用它，每段对话的东西存对话变量。
- **给模型加指示**：`injectPrompts([{ id, position: 'in_chat', depth: 0, role: 'system', content }], { once: true })`。注入的话放进这一轮玩家的消息里（包在 `<卡脚本提示>` 里），存在这段对话里。`once` 只跟下一个新的一轮。关掉或卸载插件时会清掉它的注入；仍然建议用 `once`，要每轮都带的就在每轮写完（`GENERATION_ENDED`）再注入一次；正在写回复时注入的 `once` 会随这一轮一起删掉，先存着等写完再注入。
- **调模型**：`generate` / `generateRaw` 只返回文字，不写进对话。要开着对话、没在写回复，同一时间一个，每分钟最多 10 次；第一次会问玩家同不同意。失败会抛错，要 `try/catch`，不要自动重试。
- 页面里 `alert` / `confirm` 不弹（`confirm` 返回 `false`），不能下载文件，`navigator.clipboard` 不能用；复制用 `textarea.select()` + `document.execCommand('copy')`。

**故事的数值**（卡片界面、卡脚本、插件都一样）：

- 读：`getVariables({ type: 'message', message_id: 'latest' })`。数值在最上层（`v.金币`），也在 `v.stat_data` 下面（`v.stat_data.金币`），两种都能读。卡没有这个数时是 `undefined`，要自己处理。
- 改：

  ```js
  const data = Mvu.getMvuData({ type: 'message', message_id: 'latest' })
  data.stat_data.金币 = (Number(data.stat_data.金币) || 0) + 10
  await Mvu.replaceMvuData(data, { type: 'message', message_id: 'latest' })
  ```

  只有最新一楼的改动会保存。
- 变了就知道：`eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, fn)`。回复写完、玩家在「状态」里改、切换回复、卡或插件自己改，都会触发。不用定时去读。
- 卡用什么名字存，问作者，或者让作者打开右栏「状态」看一眼。不同的卡叫法不同（金币、银两、灵石……），插件可以在设置页里让玩家填名字。
- 其他事件：`tavern_events.MESSAGE_RECEIVED`（收到回复）、`MESSAGE_SENT`、`MESSAGE_EDITED`、`MESSAGE_SWIPED`、`MESSAGE_DELETED`、`CHAT_CHANGED`、`GENERATION_STARTED`、`GENERATION_ENDED`。
- 小窗的背景是透明的，文字是应用当前主题的正文颜色（玩家换主题时跟着变）。插件面板照这个来，其他颜色用 `color-mix(in srgb, currentColor …%, transparent)` 混出来；要用自己的配色，就背景和文字颜色一起写。不要靠 `prefers-color-scheme` 判断深浅（它跟系统，不跟应用）。
- 面板按 240 px 宽排版。小窗跟内容一样高，外面的面板框才滚，所以 `position: sticky` 没用：长列表放进自己按 px 定高的滚动区（配上滚动条颜色），主按钮放在列表上面或紧跟着它。
- 装上后先关着，作者在「设置 → 更多 → 插件」里看过它能做什么，自己打开。
