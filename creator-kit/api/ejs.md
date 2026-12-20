<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.2.2 的代码生成（server/template.mjs 的沙箱），不要手改：改应用代码再生成。 -->

# EJS 模板能用的函数

适用：CicaTavern 1.0.0 起（装饰行 1.9.3 起补齐）。卡、世界书、预设里写在 `<% %>` 里的模板，照 SillyTavern「提示词模板」扩展（ST-Prompt-Template）的写法运行。怎么用、在哪里会执行、常见的坑见 [../knowledge/ejs.md](../knowledge/ejs.md)。

## 写法

| 标签 | 做什么 |
| --- | --- |
| `<% 代码 %>` | 运行代码，不输出 |
| `<%= 值 %>`、`<%- 值 %>` | 输出值。两种都不转义（输出的是给模型的文字，不是网页）。数组用逗号接起来，对象输出成 JSON，`undefined` 和 `null` 输出空 |
| `<%# 注释 %>` | 什么都不做 |
| `<%_`、`_%>`、`-%>` | 去掉标签前面的空白、后面的空白或换行 |
| `<%%` | 输出 `<%` 本身 |
| `print(…)` | 在代码里输出 |

模板在一个异步函数里运行，可以直接 `await`。

## 限制

- 在隔离的沙箱（QuickJS）里运行：没有文件、网络和 `fetch`，也碰不到应用和页面。`setTimeout`、`structuredClone`、`btoa`、`URL`、`TextEncoder` 这类常用的有。
- 每段模板一次运行最多约 200 毫秒，整个沙箱最多 32 MB 内存。超了这段模板算出错。
- `getChatMessages` 这类读聊天记录的，每楼最多给前 20000 字。
- 一轮里的模板共用一个沙箱：`define()` 定义的、写过的变量，后面的模板读得到；`let`、`const` 只在自己那段里。

## 函数和名字

| 名字 | 类 | 做什么 |
| --- | --- | --- |
| `variables` | 变量 | 这一刻能读到的全部变量（全局、初始、对话、这一楼和这次运行写过的合在一起），只读着用。 |
| `stat_data` | 变量 | 和 `variables` 是同一份：MVU 卡的数值在最上层，也在 `stat_data` 下面。 |
| `getvar` | 变量 | `getvar(路径, 选项)` 读变量。路径写 `'好感度'` 或 `'角色.林.好感'`；选项 `{ defaults: 默认值, scope: 'local' \| 'global' \| 'message' \| 'initial', index }`。没有时返回 `defaults`（不给就是 `undefined`）。 |
| `setvar` | 变量 | `setvar(路径, 值, 选项)` 写变量，默认写这一楼（`message`）；`scope: 'local'` 写这段对话，`'global'` 写全局。`flags: 'nx'` 只在没有时写，`'xx'` 只在有时写；`merge: true` 合并对象和数组。 |
| `incvar` | 变量 | `incvar(路径, 加多少 = 1, 选项)` 加上一个数，可给 `min`、`max` 钳住。 |
| `decvar` | 变量 | `decvar(路径, 减多少 = 1, 选项)` 减去一个数。 |
| `delvar` | 变量 | `delvar(路径)` 删掉变量；`delvar(路径, 元素)` 从数组、对象或字符串里删掉一项。 |
| `insvar` | 变量 | `insvar(路径, 值, 位置)` 往数组里插一项（不给位置就加在最后），或往对象里加一个键、往字符串里插字。 |
| `getLocalVar` | 变量 | 只读这段对话的变量（`getvar` 加 `scope: 'local'`）。 |
| `getGlobalVar` | 变量 | 只读全局变量。 |
| `getMessageVar` | 变量 | 只读这一楼的变量。 |
| `getChatVariable` | 变量 | 同 `getLocalVar`。 |
| `getGlobalVariable` | 变量 | 同 `getGlobalVar`。 |
| `getMessageVariable` | 变量 | 同 `getMessageVar`。 |
| `setLocalVar` | 变量 | 写这段对话的变量。 |
| `setGlobalVar` | 变量 | 写全局变量。 |
| `setMessageVar` | 变量 | 写这一楼的变量。 |
| `setChatVariable` | 变量 | 同 `setLocalVar`。 |
| `setGlobalVariable` | 变量 | 同 `setGlobalVar`。 |
| `setMessageVariable` | 变量 | 同 `setMessageVar`。 |
| `incLocalVar` | 变量 | 给对话变量加数。 |
| `incGlobalVar` | 变量 | 给全局变量加数。 |
| `incMessageVar` | 变量 | 给这一楼的变量加数。 |
| `decLocalVar` | 变量 | 给对话变量减数。 |
| `decGlobalVar` | 变量 | 给全局变量减数。 |
| `decMessageVar` | 变量 | 给这一楼的变量减数。 |
| `delLocalVar` | 变量 | 删对话变量。 |
| `delGlobalVar` | 变量 | 删全局变量。 |
| `delMessageVar` | 变量 | 删这一楼的变量。 |
| `insertLocalVar` | 变量 | 往对话变量里插一项。 |
| `insertGlobalVar` | 变量 | 往全局变量里插一项。 |
| `insertMessageVar` | 变量 | 往这一楼的变量里插一项。 |
| `findVariables` | 变量 | `findVariables(路径)` 返回这一楼的变量（这一楼有这个路径时），否则返回初始变量。 |
| `patchVariables` | 变量 | `patchVariables(路径, 补丁)` 用 JSON Patch（RFC 6902）改一个变量；补丁可以是数组，也可以是 JSON 文字。 |
| `jsonPatch` | 变量 | `jsonPatch(对象, 补丁)` 对一份拷贝打 JSON Patch，返回结果，不写变量。支持 add、replace、remove、move、copy、test（test 不过时原样返回）。 |
| `parseJSON` | 变量 | `parseJSON(文字)` 宽松地读 JSON：注释、单引号、不带引号的键、多余的逗号、True/False/None、代码块包着的都能读。 |
| `define` | 模板 | `define(名字, 值, merge)` 定义一个全局名字（常是函数），这一轮后面的模板都能用。函数里的 `this` 是模板的全局（`this.getvar`、`this._`）。 |
| `evalTemplate` | 模板 | `await evalTemplate(文字, 数据)` 把一段文字当模板渲染，`数据` 里的键成为模板里的名字。 |
| `_` | 模板 | lodash 的常用部分（`_.get`、`_.set`、`_.sum`、`_.sample`、`_.random`、`_.clamp`、`_.sortBy`、`_.groupBy`……）。`_.random(1, 4)` 是 1 到 4 的整数，两头都包含；`_.sample(列表)` 取一个。不是完整的 lodash，没写到的函数不要用。 |
| `getwi` | 世界书 | `await getwi(条目名)` 或 `await getwi(世界书名, 条目名)` 读一个条目的内容（内容里的模板也会渲染），没找到返回空字符串。条目名先精确匹配标题或编号，再当成文字或正则去匹配标题。 |
| `getWorldInfo` | 世界书 | 同 `getwi`。 |
| `activewi` | 世界书 | `await activewi(条目名, force)` 让一个条目这一轮也发出去（像被关键词触发一样）；`force` 为 `true` 时连 `@@dont_activate` 的条目也发。 |
| `activateWorldInfo` | 世界书 | 同 `activewi`。 |
| `activateWorldInfoByKeywords` | 世界书 | `await activateWorldInfoByKeywords(关键词或数组)` 用这些词去匹配关键词，匹配上的条目这一轮发出去。 |
| `injectPrompt` | 注入 | `injectPrompt(键, 文字, 顺序 = 100)` 把一段文字记在一个键下面，按顺序排；放到用了 `getPromptsInjected(键)` 的地方。 |
| `getPromptsInjected` | 注入 | `getPromptsInjected(键)` 在这里放下那个键下的全部文字（等这一轮所有模板渲染完再填进来）。 |
| `hasPromptsInjected` | 注入 | `hasPromptsInjected(键)` 这一轮有没有往那个键下放过文字。 |
| `getchar` | 卡和预设 | `await getchar(名字, 模板)` 按 SillyTavern 提示词模板的默认格式写出卡的设定（名字、性格、描述、示例），可以给自己的模板。只认当前这张卡。 |
| `getChara` | 卡和预设 | 同 `getchar`。 |
| `getchr` | 卡和预设 | 同 `getchar`。 |
| `getCharData` | 卡和预设 | `getCharData()` 当前这张卡的字段（SillyTavern 的格式：`name`、`description`、`data.creator_notes`……）的拷贝。 |
| `getCharaData` | 卡和预设 | 同 `getCharData`。 |
| `getpreset` | 卡和预设 | `await getpreset(条目名)` 渲染并返回当前预设里一个条目的内容，没有返回空字符串。 |
| `getPresetPrompt` | 卡和预设 | 同 `getpreset`。 |
| `getprp` | 卡和预设 | 同 `getpreset`。 |
| `getChatMessages` | 聊天记录 | `getChatMessages(n)` 几楼的文字：n 为负取最后 n 楼（`getChatMessages(-3)`），为正取最前面 n 楼，不给取全部；`getChatMessages(条数, 'user' \| 'assistant')` 只要一方的；`getChatMessages(起, 止, 角色)` 取一段。每楼最多给前 20000 字。开场白是第 0 楼。 |
| `getChatMessage` | 聊天记录 | `getChatMessage(第几条, 角色)` 一楼的文字，负数从后数。 |
| `matchChatMessages` | 聊天记录 | `matchChatMessages(文字或正则, { start: -2, end, role, and })` 最近几楼里有没有出现；给数组时默认出现任一个就算，`and: true` 要全部出现。 |
| `lastMessageId` | 聊天记录 | 最后一楼的编号。 |
| `lastUserMessageId` | 聊天记录 | 玩家最后一条消息的编号（没有是 -1）。 |
| `lastCharMessageId` | 聊天记录 | 角色最后一条回复的编号（没有是 -1）。 |
| `lastUserMessage` | 聊天记录 | 玩家最后一条消息的文字。 |
| `lastCharMessage` | 聊天记录 | 角色最后一条回复的文字。 |
| `char` | 名字和场合 | 角色的名字。 |
| `user` | 名字和场合 | 玩家的名字。 |
| `charName` | 名字和场合 | 同 `char`。 |
| `assistantName` | 名字和场合 | 同 `char`。 |
| `userName` | 名字和场合 | 同 `user`。 |
| `generateType` | 名字和场合 | 这里总是 `'normal'`（重新生成、继续写也是）。 |
| `runType` | 名字和场合 | 这次在哪儿渲染：`'generate'` 拼这一轮要发的内容；`'preparation'` 建固定前缀；`'render_permanent'` 开场白、回复写完时渲染一次并存下；`'render'` 只为显示（显示正则里的模板）。 |
| `getqr` | 留着不做事（兼容用） | 快速回复：返回空字符串。 |
| `getQuickReply` | 留着不做事（兼容用） | 同 `getqr`。 |
| `execute` | 留着不做事（兼容用） | 斜杠命令：不执行，返回空字符串。 |
| `activateRegex` | 留着不做事（兼容用） | 开关正则：不做事。 |
| `setVariableSchema` | 留着不做事（兼容用） | 不做事。 |
| `toastr` | 留着不做事（兼容用） | 弹提示：不显示。 |

## 世界书条目开头的装饰行

写在条目内容最前面、以 `@@` 开头的行。别的 `@@` 开头的行（比如 `@@private`）从内容里去掉，不起作用。

| 写法 | 做什么 |
| --- | --- |
| `@@if 条件` | 条件为真时这条才有内容（整条包进 `if`）。条件是 JS 表达式，比如 `@@if getvar('好感度') >= 60`。几行 `@@if` 要全部为真。关键词条目的 `@@if` 不成立时，这条不算发过。 |
| `@@activate` | 每轮都发，像常驻条目（不看关键词）。 |
| `@@dont_activate` | 永远不自己发出去；`getwi` 还能读它，`activewi(名, true)` 能让它发。 |
| `@@preprocessing` | 先渲染这条的内容和关键词，再做关键词匹配：关键词可以写成模板。标题里写 `[Preprocessing]` 也一样。 |
| `@@preload` | 每轮先运行这条（输出丢掉），让它 `define()` 的函数这一轮其余模板都能用；条目要开着。 |
| `@@only_preload` | 同 `@@preload`，条目关着也运行，而且它自己从不作为条目发出去。 |
| `@@dont_preload` | 不预先运行。 |
| `@@initial_variables` | 这条是初始变量（YAML 或 JSON），不发给模型。标题里写 `[InitialVariables]` 也一样，见 MVU 变量。 |
| `@@@` | 以 `@@@` 开头的行结束装饰行，自己少一个 `@` 留在正文里（正文第一行真要以 `@@` 开头时用）。 |
