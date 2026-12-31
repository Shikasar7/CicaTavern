---
title: 正则
summary: 卡自带正则每个字段在 CicaTavern 里的效果、运行顺序、深度、美化和隐藏变量块、上限、超时和检查会报的问题
since: 3.0.0
checked: 4.0.1
help: [macros, regex-window, regex-edit, regex-effect, regex-sets, regex-import-export, regex-st-compat, regex-talk, card-check, card-check-bricks, card-edit-export, card-ui-frames, err-regex-too-long, err-regex-invalid, err-chat-froze, card-ui-face-takeover]
sources: [web/shared/regex.js, server/regex.mjs, server/regex-guard.mjs, server/regex-worker.mjs, server/engine.mjs, server/prompt.mjs, web/render.js, server/forge/check.mjs, server/workshop/checks.mjs, web/shared/th-api.js]
fingerprint: a421913edd12
---

# 正则

## 要点

- 卡的正则放在 `data.extensions.regex_scripts`，格式就是 SillyTavern 的正则脚本。字段表见 [../spec/card.md](../spec/card.md)，正则集作品的格式见 [../spec/regex.md](../spec/regex.md)。
- `placement` 只认三个值：`1` 玩家输入，`2` AI 回复（开场白也算），`5` 世界书。`3`（斜杠命令）、`6`（推理）原样保留、导出带回去，但**不运行**。`placement` 空着这条永远不生效。
- 效果看两个勾：只勾 `markdownOnly` 是**只改显示**，只勾 `promptOnly` 是**只改发给模型的**，两个都勾或都不勾是**两边都改**。存下来的原文永远不变。
- 作用于世界书（`5`）的正则**必须勾 `promptOnly`** 才运行。
- 查找写成 `/表达式/标志`。**不写 `g` 只换第一处**；只写表达式（不带斜杠）也当没有标志。
- 替换里 `$0` 和 `{{match}}` 是整段匹配，`$1`、`$<名字>` 是捕获组；没有的组换成空。`$&` 不认，原样留着。
- 运行顺序：全局 → 对话的预设 → 卡自带 → 挂到这张卡的正则集；同一组从上到下，后一条拿到的是前一条的结果。
- 这里的页面**自动藏起** `<UpdateVariable>`、`<update>`、`<state>` 变量块，不用写正则；但 SillyTavern 不藏，要导出就加一条只改显示的隐藏正则（「检查这张卡」会提示）。
- 美化正则：模型写一行标记，只改显示的正则把它换成 HTML，页面放进隔离的小窗显示。HTML 的块标签单独占一行，正文才照常按 Markdown 显示。
- 改发给模型的正则，下一轮重新写一次缓存；只改显示的不影响缓存。深度限定的发送正则让最近几条每轮都变，缓存每轮多写那一段。
- 一组最多 200 条，一条的查找和替换各最多 600 万字。发给模型的正则里会卡死的写法（灾难性回溯）一条最多等 250 毫秒，超时的以后跳过；显示的正则另有一套检查（见「超时和灾难性回溯」）。

## 字段逐个看

| 字段 | 取值 | 在 CicaTavern 里的效果 |
| --- | --- | --- |
| `id` | 文字 | 编号。缺了或重复时，导入卡时补成 `script-<第几条>`，在正则窗口保存时换成新的随机编号。编号最长 64 字，长的截掉。卡的正则集导出再导入时，同编号的只运行一次 |
| `scriptName` | 文字 | 显示在正则列表里。空着时列表里显示查找表达式；导出给 SillyTavern 时用前 80 字当名字（SillyTavern 不收没名字的） |
| `findRegex` | `/表达式/标志` 或纯表达式 | 必填，空的整条丢掉。写错（编译不了）的这条什么也不做 |
| `replaceString` | 文字 | 换成什么。空着就是删掉匹配到的部分 |
| `trimStrings` | 文字列表 | 替换前，从每个捕获组（包括 `$0`、`{{match}}`）的内容里删掉这些字。里面的宏先展开 |
| `placement` | 数字列表 | 见下一节 |
| `disabled` | `true` / 不写 | `true` 关着。只有 `true` 算关 |
| `markdownOnly` | `true` / 不写 | 见「效果」一节。只有 `true` 算勾上 |
| `promptOnly` | `true` / 不写 | 同上 |
| `minDepth` | 数字或 `null` | 比这浅的消息不改。`null`、负数、不是数字（比如字符串 `"2"`）都算不限 |
| `maxDepth` | 数字或 `null` | 比这深的消息不改。同上 |
| `substituteRegex` | `0` / `1` / `2` | 查找表达式里的宏：`0` 不换，`1` 换成原样的文字，`2` 换成转义过的文字（名字里有 `.`、`(` 这类符号时用 `2`） |
| `runOnEdit` | `true` / `false` | 不用，原样保留，导出时带回去。改玩家消息时，用户输入的发送正则本来就会重跑 |

不在表里的字段应用不读：卡里的原样保留，导出时带回去；正则集导出时只有表里的字段。

## `placement`：作用于哪里

| 值 | 作用于 | 说明 |
| --- | --- | --- |
| `1` | 玩家输入 | 显示：每次画这条消息时跑。发给模型：**只在发送那一刻按深度 0 跑一次**，结果存进这一轮，之后不重跑 |
| `2` | AI 回复 | 包括开场白。显示每次画都跑；发给模型时，历史里每条回复每轮按它当时的深度重跑 |
| `5` | 世界书 | 只有勾了 `promptOnly` 的运行，改的是发给模型的条目内容。只有「聊天中 @深度」的条目有深度，其余条目的深度限制不起作用 |
| `3`、`6` | 斜杠命令、推理 | 不运行 |
| 其他 | | 不运行 |

一条可以同时写 `[1, 2]`。

## 效果：只改显示、只改发给模型

| `markdownOnly` | `promptOnly` | 效果 |
| --- | --- | --- |
| `true` | 不写 | 只改显示：玩家看到的变了，模型读到的还是原文 |
| 不写 | `true` | 只改发给模型的：玩家看到原文，模型读到改过的 |
| 都写 `true` 或都不写 | | 两边都改 |

- 美化、藏块一般只改显示。在正则窗口新建的正则默认就是只改显示。
- 只改发给模型的常用来：把历史里旧回复的长块删掉省上下文、给世界书里的占位抽签。
- 两个勾都不勾的正则在 SillyTavern 里会改掉消息原文；这里不改原文，只在显示和发送时换。

## 深度：`minDepth`、`maxDepth`

深度从最新往前数，两边数法不同：

- 显示：屏幕上最后一条消息是 0，往上一条是 1。
- 发给模型：这一轮玩家的新输入是 0，上一条回复是 1，它前面的玩家消息是 2，再前一条回复是 3……

只看回复的话，发送时最新回复在 1、上上条在 3。所以「只留最近两条回复里的块」写 `minDepth: 4`：深度 1、3 的不动，4 以后的删。

```json
{
  "id": "drop-old-hud",
  "scriptName": "旧回复的 HUD 不发给模型",
  "findRegex": "/<hud>[\\s\\S]*?<\\/hud>/g",
  "replaceString": "",
  "placement": [2],
  "promptOnly": true,
  "minDepth": 4
}
```

- 玩家输入的发送正则只在深度 0 跑一次，所以给它设 `minDepth: 1` 以上永远不生效。
- 显示一侧，带深度限制的正则让消息越往上画法越不同，对话变长时最近几条会重画。
- 发送一侧，深度窗口里的回复每轮都可能变，缓存从窗口最深那条往后每轮重写；窗口外的不再变，照常命中缓存。窗口越小越省。

## 查找表达式

- `/表达式/标志`：标志只认 `d g i m s u v y`。别的字母（比如 `/abc/x`）整串都当成普通表达式，连斜杠一起去找，基本永远匹配不上。
- 纯表达式（不带斜杠）：没有标志，只换第一处。要全换就写成 `/…/g`。
- 跨行用 `[\s\S]*?`，或加 `s` 标志用 `.*?`。在 JSON 里反斜杠要写两个：`"/<hud>[\\s\\S]*?<\\/hud>/g"`。
- 查找里的宏只在 `substituteRegex` 是 `1` 或 `2` 时换。发给模型时认 `{{char}}`、`{{user}}`、`{{random}}`、`{{roll}}` 这类基本宏（3.2.0 起新开的对话里还有时间日期、`{{lastMessage}}` 一族、卡字段宏），显示时认 `{{char}}`、`{{user}}` 和读变量的宏（各处认哪些见 [./macros.md](./macros.md)）。
- **不跨出思考块**：一处匹配从模型的思考块（`<think>…</think>` 这类）或 ``` 代码块里开始、一直延伸到块外时，块里那一段保持原样，正则从块后面接着找。模型在思考里提到「结尾输出 <side_tip>」时，`<side_tip>[\s\S]*?</side_tip>` 不会把正文一起吞掉。

## 替换内容

| 写法 | 换成 |
| --- | --- |
| `$0`、`{{match}}` | 整段匹配 |
| `$1`、`$2`…… | 第几个捕获组；`$10` 是第十组，不是 `$1` 加 `0` |
| `$<名字>` | 命名捕获组 `(?<名字>…)` |
| 没有的组、没匹配上的组 | 空 |
| `$&`、`` $` ``、`$'` | 不认，原样留着 |
| `$$1` | 一个 `$` 加第一组（`$$` 不是转义） |

- 组的值先删掉 `trimStrings`，再填进去；填进去的文字不会再被当成 `$n` 读一遍（匹配里写着「花了 $10」不会出事）。
- 填完以后整段再展开宏：发给模型的用基本宏（`{{user}}`、`{{random}}`、`{{roll}}` 都行，3.2.0 起新开的对话里 `{{time}}`、`{{lastUserMessage}}`、`{{description}}` 这些也行，只读；**变量宏不展开**，`{{setvar}}` 不写变量）；显示的用显示宏（`{{user}}`、`{{getvar::stat_data.好感度}}` 都行，**`{{random}}`、`{{roll}}` 不展开**）。
- 替换出来的 HTML 进了显示，见下一节。

## 美化正则：把标记换成 HTML

做法：世界书里让模型每条回复末尾写一行标记，一条只改显示的正则把它换成卡片。模型和历史里始终是那一行短标记，不占上下文。

规则条目里写：

```text
每次回复的最后单独一行写：<hud>地点|心情</hud>
```

正则：

```json
{
  "id": "hud-card",
  "scriptName": "HUD 卡片",
  "findRegex": "/<hud>([^|<]*)\\|([^<]*)<\\/hud>/g",
  "replaceString": "<div style=\"border:1px solid #b9a;border-radius:8px;padding:6px 10px\">地点：$1　心情：$2</div>",
  "placement": [2],
  "markdownOnly": true
}
```

- 替换结果里有 `<div>`、`<table>`、`<details>`、`<style>`、`<script>`、`<svg>`、`<iframe>` 这类标签的那一块，页面放进一个隔离的小窗里显示：样式照留，脚本能运行，但读不到 CicaTavern 的页面和数据（`#card-ui-frames`）。
- 页面按行分：一行里出现块标签，就从这一整行起到标签配平为止算一块界面，前后的行仍是正文，照常按 Markdown 显示。所以**让标记单独占一行**，替换内容以块标签开头。
- 替换里用 ` ```html ` 代码块包着界面也行。开头的 ` ```html ` 和结尾的 ` ``` ` 各自单独一行。4.0.0 起，界面自己的脚本里有三个反引号，一般也不会被切断；还会切断的是写在行首的（前面只有三个以内的空格也算），和紧跟在结束标签（如 `</div>`）后面的，以 `<!DOCTYPE html>` 或 `<html>` 开头的整页只有 `</html>` 后面的才算。更早的版本在第一个三反引号处就断开；要兼顾旧版，外面用四个反引号包。
- 4.0.0 起，小窗里的界面可以用 `--cica-*` 变量跟着应用的主题换颜色和字体，比如 `color:var(--cica-ink, #222)`；旧版没有这些变量，要写备用值。变量表见 [../api/cicatavern.md](../api/cicatavern.md)。
- 整套界面代码不必塞进每条替换：代码放进世界书的 `@frame-ui` 条目，替换里只放一个小壳。写法和图片怎么拿见 [../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md) 和 [./status-bar.md](./status-bar.md)。
- MVU 状态栏的老做法：正则查找 `<StatusPlaceHolderImpl/>`、换成整页状态栏。只要有一条开着的正则的查找里写了 `StatusPlaceHolderImpl`，页面就在最新一条回复末尾自动补上这个占位，模型没写也行；正文里别处的占位挪到正文之后。
- 美化正则改的是显示，旧回复也会按新正则重画；要旧回复保持原样，用 `maxDepth` 限定。
- 从 3.2.0 起，显示正则画出的按钮可以交给这张卡自己的页面脚本处理。卡面本身不带脚本，用特有的 `data-…` 属性标出按钮，让脚本用同一个选择器找到它。检查卡时看有没有「这张卡的脚本会接管回复里的卡面」提示，详见 [页面脚本](./scripts.md) 和 `#card-ui-face-takeover`。
- 从工坊装来的正则集、预设里的正则拼出或改过的界面，在玩家信任它之前不运行脚本（`#err-workshop-trust-blocked`，在 CicaTavern 仓库 docs/help/errors.md）。正则集作品里本来就不能带会运行的代码（`pack-runs-code`）。

## 对玩家藏起变量块

- 这里的页面画消息时，正则跑完后自动删掉 `<UpdateVariable>…</UpdateVariable>`、`<update>…</update>`、`<state>…</state>`（没闭合的、被截断在末尾的也删），还有 `<StatusPlaceHolderImpl/>` 占位、内置预设的时间框和选项块。代码块和 `<script>` 里写着的不删；一个代码块里只有这些块时，整个代码块去掉。
- 正则先跑：想把变量块画成卡片，写一条只改显示、查找 `<UpdateVariable>` 的正则就行，没被正则换掉的才被藏起来。
- 发给模型的历史里变量块**不自动删**。要省上下文，自己加只改发给模型、带 `minDepth` 的正则；删得太狠模型在历史里看不到格式，容易漏写（MVU 的取舍见 [./mvu.md](./mvu.md)）。
- 导到 SillyTavern 要玩家看不到变量块，卡里要有这条正则（「检查这张卡」的 `no-hide-regex` 给的就是它）：

```json
{
  "id": "hide-update",
  "scriptName": "对玩家隐藏变量更新",
  "findRegex": "/<UpdateVariable>[\\s\\S]*?<\\/UpdateVariable>/gi",
  "replaceString": "",
  "placement": [2],
  "markdownOnly": true
}
```

- 查找写成 `/<(update(?:variable)?)>[\s\S]*?<\/\1>/gi` 也行，`<update>` 一起藏（[./mvu.md](./mvu.md) 的例子就是这样）。检查认的是：开着、作用于 AI 回复、不是只改发给模型的、查找里有 `update`（不分大小写）的正则。
- 两种写法都不藏 `<state>` 块。

## 作用于世界书：抽签和占位

规则条目里写一个占位，作用于世界书、只改发给模型的正则把它换成随机结果：

```json
{
  "id": "weather-draw",
  "scriptName": "每轮抽天气",
  "findRegex": "/\\[WEATHER\\]/g",
  "replaceString": "{{random::晴::小雨::大风::起雾}}",
  "placement": [5],
  "promptOnly": true
}
```

- 替换里有 `{{random}}`、`{{pick}}`、`{{roll}}` 的世界书正则：常驻条目照原文留在固定前缀里，每轮另把抽到结果的那几行随消息发送，所以每轮都会变，缓存也不坏。不抽签的世界书正则在开局时就改进前缀。
- `{{pick}}` 和 `{{random}}` 一样每轮重抽（SillyTavern 里同一处的结果固定）。3.1.0 和更早的版本这里不认 `{{pick}}`，要兼顾旧版就用 `{{random}}`。
- 创作向导的随机事件、裁判表骰子、世界动态都是这种正则（`[RANDOM_EVENT_1]`、`[JUDGE_DICE]`、`[WORLD_MOVE]`），「检查这张卡」会查它们配不配套（`#card-check-bricks`）。

## 正则集、卡正则、预设正则

| 在哪 | 对谁生效 | 跟着什么走 |
| --- | --- | --- |
| 全局 | 所有对话，最先跑 | 只在本机 |
| 预设自带 | 用这个预设的对话 | 跟着预设导入导出 |
| 卡自带（`regex_scripts`） | 这张卡的对话 | 跟着卡。重新导入卡来更新时换回文件里的版本，玩家在正则窗口的修改不保留 |
| 正则集 | 挂到的那几张卡，排在卡自带的后面 | 独立的作品，可以投到工坊；没挂到卡上就不生效 |

- 导出角色卡时可以勾「导出时带上挂在这张卡上的正则集」，正则集写进卡的 `regex_scripts`，排在卡自带的后面（`#card-edit-export`）。
- 卡脚本用酒馆助手的 `replaceTavernRegexes`、`updateTavernRegexesWith` 开关或改正则时，只改这段对话，不改卡、不改设置；它加的正则排在最后（见 [../api/tavern-helper.md](../api/tavern-helper.md)、[./scripts.md](./scripts.md)）。4.0.0 起要改卡或预设本身的正则，用 `replaceCharacter`、`replacePreset`，或者 `CicaTavern.characters.update`、`presets.update`，写在 `extensions.regex_scripts` 里，玩家能撤销。4.0.1 起，页面脚本和卡片界面也能用 SillyTavern 自己的写法：卡用 `writeExtensionField(characterId, 'regex_scripts', 列表)`，预设用 `getPresetManager().savePreset`（见 [./st-compat.md](./st-compat.md)）。哪种写法，这个列表都要写整份：先读出来再改，没列进去的正则会被删掉。
- 内置的基础预设、视觉小说预设自带正则：一条让 2.1.0 及以前的回复里的行动选项不发给模型；开了「写前自查」时再加两条（更早的写前自查不发给模型、写前自查不显示）。这些不能改也不能关，玩家可以在下面加自己的。这两个预设存成的快照各带一份玩家自己加的正则，改快照的不影响原来的。
- 一张卡要不要做成正则集：只这张卡用、离了卡没意义的（这张卡的标记、状态栏）放卡里；能给很多卡用的美化、换词做成正则集（[../tutorial/07-预设、正则集、世界书、文风.md](../tutorial/07-预设、正则集、世界书、文风.md)）。

## 上限

| 项 | 上限 | 超了 |
| --- | --- | --- |
| 一组正则（全局、一个预设、一张卡、一个正则集）在应用里保存 | 200 条 | 「正则太多（最多 200 条）」 |
| 一条的查找、替换 | 各 6,000,000 字 | 「「名字」太长了」 |
| 正则集个数 | 200 个 | 「正则集太多（最多 200 个）」 |
| 正则集名字 / 备注 | 80 字 / 4000 字 | 截掉 |
| 工坊投稿的正则集 | 200 条；查找表达式 2,000,000 字 | `regex-too-many`、`regex-too-long`，投不了稿 |
| mod 加的正则、关掉原卡的正则 | 各 200 条 | 见 [../tutorial/06-给工坊里的卡做%20mod.md](../tutorial/06-给工坊里的卡做%20mod.md) |
| 一条正则一次匹配（服务端） | 250 毫秒 | 这条以后跳过 |

## 超时和灾难性回溯

- 发给模型的正则在服务端跑。能用线性引擎的写法直接跑；用了大小写不敏感、`u`、前后断言、反向引用、大计数这类的，放到单独的线程里跑，**最多等 250 毫秒**。超时的这条这次不改文字，之后一直跳过（应用重启前），并记进「设置 → 更多 → 错误日志」。
- 显示的正则在页面里跑，跑起来停不下。某段对话的显示正则卡住了页面，下次启动不自动打开这段对话，先在后台逐条试（每条每条消息最多 3 秒，总共 90 秒），找到跑不完的那条，这台设备上显示时跳过它（`#err-chat-froze`，在 CicaTavern 仓库 docs/help/errors.md）。改过表达式的会重新启用。
- 会出事的写法：嵌套重复 `(a+)+`、`(\w+\s?)*`，两个贪婪的 `.*.*`，在没有对应结尾的长回复上回溯指数级变多。改法：用否定字符集代替 `.*`（`<hud>([^<]*)</hud>`），用非贪婪 `*?` 并写明结尾，别让两个重复能匹配同样的字。
- 正则窗口的「测试」框和「对话修改」会先拿最新回复试跑，卡住的标出来，不建议采用。

## 检查会报的正则问题

「检查这张卡」（`#card-check`，也是 `node tools/cica-workshop.mjs check` 对卡做的检查，其中「会出错」的报成 `card-check-error`，投不了稿；「可能有问题」的报成 `card-check-warn`，不影响投稿；「可以更好」的不报）：

| 代码 | 级别 | 意思 |
| --- | --- | --- |
| `regex-invalid` | 会出错 | 查找表达式编译不了，多半括号没配对 |
| `regex-group` | 可能有问题 | 替换里写了 `$3`，查找只有两组括号，那一处会变成空 |
| `no-hide-regex` | 可以更好 | MVU 卡没有只改显示、藏 `<UpdateVariable>` 的正则，导到 SillyTavern 玩家会看到变量块 |
| `self-check-read` / `self-check-shown` | 可能有问题 | 写前自查块没有从发给模型的历史里删 / 在 SillyTavern 里会露给玩家 |
| `self-check-depth` | 可能有问题 | 删写前自查的发送正则不是从深度 4 起（该留最近两条回复） |
| `judge-read` / `judge-shown` | 可能有问题 | 裁判表的判定块，同上 |
| `draw-missing` | 会出错 | 规则里的 `[RANDOM_EVENT_1]` 这类占位没有能用的抽签正则（要开着、作用于世界书、只改发给模型、查找对得上整个占位、替换不空） |
| `draw-unread` | 可能有问题 | 有抽签正则，规则里却没有那个占位了 |
| `creation-page` | 会出错 | 开场白里有 `<CreationPage/>`，显示它的正则没了或关着 |

关着的正则不查。投稿正则集时另有 `regex-none`、`regex-too-many`、`regex-too-long`、`regex-invalid`、`regex-slow`、`regex-no-placement`、`pack-runs-code`，见 [../spec/regex.md](../spec/regex.md)；全部代码在 [../spec/checks.md](../spec/checks.md)。

## 常见错误

- **查找没写 `g`**：一条回复里有三个标记只换了第一个。写成 `/…/g`。
- **写成 `/…/x` 这类不认的标志**：整串当普通文字去找，永远不生效。标志只用 `dgimsuvy`。
- **`placement` 空着或只写了 `3`、`6`**：装上后什么也不做。回复写 `[2]`，玩家输入写 `[1]`。
- **作用于世界书却没勾 `promptOnly`**：不运行。世界书正则一定只改发给模型的。
- **美化正则两边都改**：模型读到的是一大段 HTML，白占上下文，还会照着学写 HTML。美化只改显示。
- **把规则需要的块用两边都改的正则删掉**：模型在历史里看不到格式，越写越漏。删发给模型的要带 `minDepth`，留最近一两条。
- **替换里用 `$&`**：原样显示 `$&`。整段匹配写 `$0` 或 `{{match}}`。
- **显示正则的替换里写 `{{random}}`**：显示的是原样的 `{{random…}}`。随机放到发送一侧或卡片界面脚本里做。
- **发送正则的替换里写 `{{getvar}}`**：模型读到原样的宏。要变量写进世界书条目。
- **给玩家输入的发送正则设 `minDepth`**：玩家输入只在深度 0 处理一次，深度限制永远不满足。
- **标记和正文写在同一行，替换成 `<div>`**：整行进了界面小窗，正文那半句跟着变成网页样式。让模型把标记单独写一行。
- **`.*` 套 `.*`、`(…+)+`**：长回复上卡住，服务端 250 毫秒后跳过这条，显示一侧可能卡住页面。改成否定字符集或写明结尾。
- **以为玩家看不到变量块就够了**：这里自动藏，SillyTavern 不藏。要导出就加隐藏正则。
- **在 JSON 里反斜杠只写一个**：`"\s"` 不是合法的 JSON 转义，卡读不出来或变了样。写 `"\\s"`。

## 在 SillyTavern 里

- 正则是 SillyTavern 自带的扩展，卡里的 `regex_scripts` 导入时一般会问要不要启用卡的正则；玩家不同意就都不生效。
- SillyTavern 不自动藏 `<UpdateVariable>`、写前自查这类块，靠卡里只改显示的正则。
- SillyTavern 里作用于斜杠命令、推理的正则会运行，`runOnEdit` 也生效；这里不运行，导出时这些字段照样带回去。
- 两个勾都不勾的正则在 SillyTavern 里会直接改掉消息原文；这里只在显示和发送时换，原文不变。
- 替换出来的 HTML 在 SillyTavern 里按它的 Markdown 规则显示，脚本要装酒馆助手才在消息里运行；`CicaTavern.assetUrl` 这类接口那边没有，先判断 `window.CicaTavern` 在不在。
- 超时防护是这里才有的：SillyTavern 里灾难性回溯的正则会卡住页面。
- 正则集在 SillyTavern 里没有对应物：导出卡时勾「带上正则集」，它们就变成卡的局部正则。
- 其他差别见 [./st-compat.md](./st-compat.md)。

## 相关

- [./macros.md](./macros.md)：替换和查找里各认哪些宏。
- [./status-bar.md](./status-bar.md)、[../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md)：状态栏和卡片界面。
- [./mvu.md](./mvu.md)：变量块要不要从历史里删。
- [./worldbook.md](./worldbook.md)、[./prompt-assembly.md](./prompt-assembly.md)：世界书正则改的是什么、缓存怎么算。
- [./scripts.md](./scripts.md)、[../api/tavern-helper.md](../api/tavern-helper.md)：卡脚本里读写正则。
- [./forge-cards.md](./forge-cards.md)：创作向导的积木和它们配套的正则。
- [../spec/regex.md](../spec/regex.md)、[../spec/card.md](../spec/card.md)、[../spec/checks.md](../spec/checks.md)、[../tutorial/07-预设、正则集、世界书、文风.md](../tutorial/07-预设、正则集、世界书、文风.md)。
- 帮助资料（CicaTavern 仓库 docs/help/features.md）：`#regex-window`（运行顺序）、`#regex-edit`、`#regex-effect`、`#regex-sets`、`#regex-import-export`、`#regex-st-compat`、`#regex-talk`、`#card-check`、`#card-check-bricks`、`#card-edit-export`、`#card-ui-frames`；docs/help/errors.md：`#err-regex-too-long`、`#err-regex-invalid`、`#err-chat-froze`、`#err-workshop-trust-blocked`。
