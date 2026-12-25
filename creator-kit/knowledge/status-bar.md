---
title: 状态栏有几种、各怎么做
summary: 应用照变量画的状态栏、卡自己的卡片界面、插件右栏面板各怎么做，怎么选，外观和配色，检查怎么报
since: 3.0.0
checked: 4.0.0
help: [mvu-status-bar, mvu-status-panel, card-edit-status-bar, status-bar-tryout, status-bar-skin, status-bar-look-library, status-bar-skin-pictures, status-bar-layout, status-bar-phone, status-bar-effect, status-bar-art, forge-status-bar, forge-status-skin, card-ui-frames, card-check-bricks, plugins-make, status-map-edit]
sources: [web/shared/status.js, web/shared/status-map.js, web/app.js, web/render.js, web/card-art.js, server/forge/status.mjs, server/forge/check.mjs, server/forge/check-apply.mjs, server/cards.mjs, server/looks.mjs]
fingerprint: 7302ac6f376e
---

# 状态栏有几种、各怎么做

## 要点

- 「状态栏」有三种，先问清作者要哪种：**应用照变量画的状态栏**（不写代码，存在卡的 `data.extensions.cicatavern.status_bar`）、**卡自己的卡片界面**（正则把一段标记换成 HTML，样子全由卡定）、**插件的右栏面板**（所有卡、所有对话都有）。
- 只想把好感、金钱、背包这些数值显示出来，用第一种：跟着浅色深色主题，手机上排得好，变量对不上时检查会报。
- 应用画的状态栏只画在**最新一条回复下面**（玩家还能在右栏「状态」里换成状态栏的样子看）。要每条回复都带一块，用卡片界面。
- `status_bar` 是一份布局：`fields` 列出显示哪些变量、怎么显示（`meter`、`number`、`rating`、`text`、`long`、`badge`、`tags`、`list`、`stats`、`table`、`flag`、`map`、`types`、`forms`、`bonds`、`flags`、`hidden`），最多 200 项；另外可以带标题、主题、三色配色、定制外观、版式、小手机、动效、顶图。
- 卡里没有 `status_bar` 时，用基础预设或视觉小说预设、「状态栏」是「自动」（默认）的对话，应用按变量自动排一个。用导入的预设时不自动排。
- 卡里开着的正则里有一条的查找表达式含 `<StatusPlaceHolderImpl/>` 时，应用在最新回复末尾放上这个占位符，交给卡的正则去画，**自己那份就不画了**。例外：`id` 以 `cicatavern-status-bar` 开头的正则是给 SillyTavern 用的，CicaTavern 不理它，照样画自己那份。
- 最稳的做法：在 CicaTavern 里「修改角色卡 → 状态栏 → 调整样式」排好再导出。这样卡里同时有一份给 SillyTavern 用的正则（`cicatavern-status-bar`）。手写的 `status_bar` 没有这一份，要自己补，照下面「手写一份给 SillyTavern 的」。
- 状态栏的外观三层：**主题**（14 种里选一种）、**按卡配色**（背景、文字、强调三个颜色）、**定制外观**（`skin`，一段只管状态栏的 CSS）。整个应用的「界面配色」（palette 文件）是另一回事，不管状态栏。
- 状态栏里写的路径在初始变量里没有时，「检查这张卡」报 `status-path-missing`（warn），能认出的改对、认不出的去掉。工具包的 `check` 也列出来，报成 `card-check-warn`，不影响投稿。例外：卡带 Zod 规则、工具包又没装 `quickjs-emscripten` 时，这一条不查（规则可能会补上那个变量，算不出来）。3.1.0 和更早的工具包不列。

## 三种怎么选

| | 应用画的状态栏 | 卡片界面 | 插件右栏面板 |
| --- | --- | --- | --- |
| 在哪 | 最新一条回复下面；右栏「状态」也能看 | 回复里，正则放在哪就在哪，可以每条都有 | 右栏「状态」下面，一个插件一块；手机上从顶栏的插件按钮拉出来（4.0.0 起） |
| 跟着谁 | 这张卡 | 这张卡 | 装了插件的所有对话 |
| 要写代码吗 | 不用 | HTML，多半还有 JavaScript | HTML 和 JavaScript |
| 存在哪 | `data.extensions.cicatavern.status_bar` | 卡的正则（`data.extensions.regex_scripts`）和世界书里的 `@frame-ui` 条目 | 插件文件的 `pages.panel` |
| 样子 | 应用的，换主题、配色、定制外观 | 完全自己定；想跟着应用的主题走，用 `--cica-*` 变量（4.0.0 起） | 同左 |
| 按钮、交互 | 收起、分页、小手机 | 随便做 | 随便做 |
| 检查 | 对不上变量会报 | 不查和变量对不对得上 | 不查 |
| 到 SillyTavern | 带一份正则过去（要酒馆助手和 MVU） | 要酒馆助手，`CicaTavern` 对象没有 | 没有 |

选法：

- 只显示数值：应用画的。
- 地图、战斗、人物页、开局页这类要交互、要独特样子的：卡片界面。可以和应用画的状态栏一起用：数值交给应用画，界面只做它特有的部分。
- 和哪张卡都没关系的工具（计数、记录、全局设置）：插件面板，见 [../tutorial/05-插件.md](../tutorial/05-插件.md)。
- 只想在某条消息下面挂一个短标签或一句说明：卡的界面和插件都能用 `CicaTavern.ui.message.set`，由应用来画（4.0.0 起），见 [../api/cicatavern.md](../api/cicatavern.md)。
- 模拟经营的盘面不是状态栏。要自己画整块盘面，用经营规则里的 `board.replace` 或插件的 `pages.simBoard`（4.0.0 起），见 [../tutorial/04a-模拟经营.md](../tutorial/04a-模拟经营.md)。

## 应用画的状态栏

### 什么时候画哪一份

`web/app.js` 的判断：

1. 卡有 `status_bar`：画这一份。故事里后来多出来的人，只要和布局里的人并排、有同样的变量，按同样的样子补进来。
2. 卡没有 `status_bar`：对话用的是基础预设或视觉小说预设，并且预设的「状态栏」不是「关」，按这一楼的变量自动排一个；变量是空的就不画。
3. 不管上面哪种，卡里开着的正则有一条查找 `StatusPlaceHolderImpl` 时，应用不画，留给那条正则。卡有 `status_bar` 时，应用自己写进卡的那份 SillyTavern 正则（编号以 `cicatavern-status-bar` 开头）在 CicaTavern 里不用，不算这种。

画的永远是**最新一条回复**这一楼的变量。往上翻的回复下面没有。

### `status_bar` 怎么写

```json
"extensions": {
  "cicatavern": {
    "status_bar": {
      "title": "雨巷",
      "theme": "daybreak",
      "fields": [
        { "path": "林小雨.好感度", "label": "好感", "show": "meter", "min": 0, "max": 100, "page": "她" },
        { "path": "林小雨.心情", "label": "心情", "show": "badge", "page": "她" },
        { "path": "主角.金钱", "label": "金钱", "show": "number", "page": "我" },
        { "path": "主角.背包", "label": "背包", "show": "table", "page": "我" }
      ]
    }
  }
}
```

应用读卡时这样整理（`web/shared/status.js` 的 `cleanStatusSpec`）：

| 字段 | 规则 |
| --- | --- |
| `fields[].path` | 变量路径，`林小雨.好感度` 或 `/林小雨/好感度`；前面的 `stat_data` 去掉。没有路径的、重复的丢掉 |
| `fields[].label` | 状态栏上的短名，最多 24 字；空着用路径最后一段 |
| `fields[].show` | 下表之一；写错的当 `text` |
| `min`、`max` | `meter` 用，默认 0 和 100；`max` 不大于 `min` 时也是 0 到 100 |
| `max` | `rating` 用，1 到 10 颗星，默认 5 |
| `fields[].page` | 分页名，最多 8 字。**至少有两个不同的页名才分页**；没写页名的项放在第一页 |
| `title` | 标题，最多 40 字，可空 |
| `theme` | 主题，见下面「外观」；`plain` 等于不写 |
| `palette` | `{ "bg", "ink", "accent" }`，三个都要是 `#rrggbb`，缺一个整个不算 |
| `skin` | 定制外观，见下面 |
| `layout` | 版式：`card`（卡片式）、`rail`（侧栏式）、`scroll`（卷轴式）；不写是简洁的 |
| `phone` | `true`：列表、表格、长文、数值表、地图、克制图、形态链和第二页起的各页，收成下面一排「小手机」图标 |
| `effect` | 动效：`rain`、`snow`、`petals`、`embers`、`fireflies`、`stars`、`dust` |
| `portrait`、`scene` | `true`：顶上放立绘、当前地点的场景图（图是应用里这张卡已有的；角色名册里另有「江离·男」这样的一套、变量说这个人是男的时，立绘和头像用那一套，名字和表情变量照旧是「江离」的）。立绘跟着状态栏里「心情」「表情」这类项的值换表情；4.0.0 起，值里的词和玩家给这个人自己加的表情或动作同名时，用那一张。这里总是平时那套衣服，不跟着换装走 |
| `map` | 有 `show: "map"` 的项时才留：`{ "places": [{ "name", "short", "zone", "x", "y", "locked", "aliases" }], "here": "记玩家在哪的变量路径", "scene": "画在哪张场景图上" }`，最多 40 个地点，`x`、`y` 是 0 到 100。地点在应用里用「编辑地图…」摆最省事（`#status-map-edit`）。`locked: true` 的地点在「编辑地图」里不会被挪动；`aliases` 是地点改名前的名字（最多 4 个），变量里还写着旧名字时照样认得；`scene` 是这张卡一张场景图的 id，写 `"none"` 是不用图 |

最多 200 项。所有项都是 `hidden` 时，这份布局不算数，当没有状态栏。

| `show` | 显示成 | 适合的值 |
| --- | --- | --- |
| `meter` | 进度条，带这一轮的涨跌 | 有范围的数；也认 `"80/100"`、`"45%"` 这样的文字 |
| `number` | 数字 | 没范围的数（金钱、天数） |
| `rating` | 星级 | 0 到 `max` 的整数 |
| `flag` | 是或否 | `true`/`false` |
| `text` | 一行文字 | 短文字 |
| `badge` | 醒目的短词 | 阶段、关系、心情 |
| `long` | 长段文字，太长时「展开全文」 | 内心独白、近况 |
| `tags` | 一排标签，这一轮新加的带框 | 短词列表 |
| `list` | 一行一条 | 记录、线索 |
| `stats` | 小格子 | 全是数的对象（力量、敏捷） |
| `table` | 表格，一样东西一行 | 对象里每项也是对象（背包、任务）、对象的列表 |
| `map` | 地图（布局里 `map.scene` 选的那张场景图，没选时用「配图与朗读 → 场景」里叫「地图」的图） | 一个地点一行的对象；没图时按片区排 |
| `types` | 克制图 | 要开卡的游戏规则，记出战同伴的那一项 |
| `forms` | 形态链 | 要开游戏规则，记同伴的那本册子 |
| `bonds` | 红线：人按数排在一条线上，越往右越近，可以标出分档 | 「名字 → 数」的对象（好感），每项也可以是对象，用 `key` 说取哪个数 |
| `flags` | 挂旗：各方按数挂旗，越高越友善，不友善的挂在下面 | 「名字 → 数」的对象（声望），同上 |
| `hidden` | 不显示 | 留在布局里、不画 |

`bonds`、`flags` 的项还可以写：`min`、`max`（不写时 `bonds` 是 0 到 100，`flags` 是 -100 到 100）；`key`（每项是对象时取哪个键的数）；`steps`（分档，最多 7 个，`{ "name": "知己", "at": 60 }`，名字最多 8 字，`at` 要在范围内）。没有一项有数时显示成空文字。

变量里没有的项不画；一页全没有时写「这一页要显示的变量现在还没有」。

### 不写布局时自动怎么排

自动排（`autoStatusSpec`）按名字和值猜，写卡时起名字顺着它，不写布局也排得好：

- 0 到 100 的数、名字以 `度`、`值`、`率`、`感`、`欲`、`力`、`HP`、`MP`、`SP`、`进度` 结尾：进度条。别的数：数字。名字以 `星级`、`星数`、`评级` 结尾的 0 到 5 整数：星级。
- 字符串：`"80/100"`、`"45%"` 是进度条；超过 48 字或有换行是长文字；12 字以内、名字以 `阶段`、`状态`、`关系`、`身份`、`称号`、`境界`、`职业`、`种族`、`阵营`、`等级`、`段位`、`心情`、`情绪` 结尾是徽章；其余是文字。
- 列表：全是对象是表格；有超过 10 字的项是列表；其余是标签。
- 对象：全是数是数值表；每项都是对象是表格；名字像背包、物品、装备、任务、技能、线索的是标签。
- 几个并排、键有重叠的对象（`林雪`、`苏晚` 各有 `好感度`）各是一组，`林雪.好感度` 和 `角色.林雪.好感度` 都认得。
- `$` 开头的键不显示；「创作角色卡」记已发生事件的 `已发生事件` 不显示。

### 在应用里做

- 「修改角色卡 → 状态栏 → 调整样式」：主题或按卡配色、标题、每项的名字和显示方式、分页、去掉或加回某一项、版式、小手机、动效、顶上放立绘或场景图、地图上的图钉，边改边看预览，「保存」（见帮助资料 `#card-edit-status-bar`）。卡还没有状态栏时，先按变量排一个给你改。
- 地图上点「拆开重叠」只挪压在一起的图钉。「全部重排」按片区重排没锁定的图钉。底图太宽时，自动排列可能放不下地名，可以手动挪图钉或换一张高些的图。见 `#status-map-edit`。
- 「按意见改」：在「对话修改」里用说的改。
- 「试数值」：看进度条满了、标签空了是什么样（`#status-bar-tryout`）。
- 「创作角色卡 → 状态栏与门面」：方案里每个变量直接带显示方式和范围（`#forge-status-bar`）。

在这里**第一次**给卡排状态栏（卡原来没有 `status_bar`）时，应用同时往卡里写两条正则：`cicatavern-status-bar`（只改显示，把 `<StatusPlaceHolderImpl/>` 换成同一个状态栏）和 `cicatavern-status-bar-hide`（不让模型看到占位符）。以后改布局，这两条跟着改。手写进 `card.json` 的 `status_bar` 不会补出这两条。

### 手写一份给 SillyTavern 的

不经过应用、直接写 `card.json` 时，自己把那两条正则写上。完整的在样板 [../templates/card-mvu](../templates/card-mvu)，要点是：

| 正则 | `id` | 查找 | 替换 | 勾选 |
| --- | --- | --- | --- | --- |
| 画状态栏 | `cicatavern-status-bar` | `/<StatusPlaceHolderImpl\/>/g` | ```` ```html ```` 代码块里的一整页 | `markdownOnly: true`，`placement: [2]` |
| 占位符不发给模型 | `cicatavern-status-bar-hide` | 同上 | 空 | `promptOnly: true`，`placement: [2]` |

- **`id` 必须以 `cicatavern-status-bar` 开头**：CicaTavern 看到这个开头就知道是给 SillyTavern 的，不用它，照 `status_bar` 自己画。换成别的 `id`，CicaTavern 里会改用你的正则，`status_bar` 就不画了。
- 占位符 `<StatusPlaceHolderImpl/>` 不用模型写：SillyTavern 里由 MVU 加在回复末尾。
- 那边每条回复下面都有一份（开场白下面没有，MVU 只给回复加占位符）。读这一楼自己的数值用 `getVariables({ type: 'message', message_id: getCurrentMessageId() }).stat_data`；写 `'latest'` 的话，往上翻每一楼都显示最新的数。先判断有没有（没装酒馆助手时 `getVariables` 不存在），再 `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, 重画)`。文字用 `textContent` 写，不要拼 HTML。
- 不加载外面的库和字体，断网也能显示。
- 以后在应用里「调整样式」保存过，这两条会被应用生成的换掉。
- 这一份只有在 SillyTavern 里才看得到，发布前在那边开一局看看。什么都不出来时先看 [./st-compat.md](./st-compat.md) 的「常见错误」第一条。

## 卡自己的卡片界面

做法在 [../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md)，能调用的函数在 [../api/cicatavern.md](../api/cicatavern.md) 和 [../api/tavern-helper.md](../api/tavern-helper.md)，正则见 [./regex.md](./regex.md)。和状态栏有关的几处：

- **标记式**：规则让模型每轮写一行标记（`<hud>茶馆二楼|高兴</hud>`），一条只改显示的正则换成 HTML。值来自回复本身，不依赖变量。
- **占位符式**（MVU 卡在 SillyTavern 里常见的写法）：正则查找 `<StatusPlaceHolderImpl/>`，换成一段读变量的界面。应用在最新一条回复末尾放占位符，**同时不画自己的状态栏**。界面里读数值：`getVariables({ type: 'message', message_id: 'latest' })`，数值在最上层，也在 `stat_data` 下面。要读界面所在那一楼的值，`message_id` 写 `getCurrentMessageId()`。
- 标记式的卡、又没有 `status_bar`：用基础预设时应用还会按变量自动排一个，回复下面就有两块。不想要两块，改成占位符式，或在卡里排一个 `status_bar`、界面只做别的。
- 界面代码只放一份用 `@frame-ui` 条目（2.9.1 起），见教程 03。
- 颜色想和应用一致，CSS 里写 `var(--cica-ink, #222)`、`var(--cica-raised, #fff)` 这样的变量（4.0.0 起），玩家换主题时自己跟着变。后面的备用值要写：旧版应用和 SillyTavern 里没有这些变量。全部名字见 [../api/cicatavern.md](../api/cicatavern.md) 的「主题」。

## 插件的右栏面板

插件文件里写 `pages.panel`（标题最多 30 字，整页 HTML 最多 2000000 字）。面板在右栏「状态」下面，有对话开着、插件开着时才出现，右栏窄的时候只有约 240 px 宽。手机和窄窗口里右栏是收着的：4.0.0 起玩家点顶栏的插件按钮拉出面板，`CicaTavern.panel.open()` 只有在玩家刚点过这个插件时才会把它拉出来。面板里同样能用 `--cica-*` 变量。读写卡的数值和卡片界面一样（`getVariables`、`Mvu`）。做法见 [../tutorial/05-插件.md](../tutorial/05-插件.md)，字段见 [../spec/plugin.md](../spec/plugin.md)。每张卡的数值叫法不同，插件要让玩家填名字，或者只读 `getVariables` 给的、自己判断。

手机应用从 3.2.1 起会在本机记住对同一份工坊插件文件的信任选择。回到前台看到安全记录还没读到的提示时，先等应用重新读取，再检查面板。插件文件换过后需要重新确认。这说的是信不信任插件写进对话的内容，和插件的开关是两回事：4.0.0 起更新插件不会把它关掉。

## 外观和配色

### 主题

`theme` 可选（`STATUS_THEMES`）：`plain` 朴素、`editorial` 文艺杂志、`meadow` 晴野、`sigil` 夜曜纹章、`daybreak` 晨笺、`aquarelle` 天光云影、`cobalt` 钴蓝、`afterschool` 放课后、`lineart` 线稿、`signal` 信号、`mercury` 流银、`redink` 赤墨、`kaleido` 万华、`seasons` 四时。以前的纸张、霓虹、水墨已经去掉，写着旧名字的卡显示成朴素的。

- `aquarelle` 顶上的天空随故事时间变：状态栏里名字带「时间」「时辰」「时段」「天色」这类的一项，按里面的词（清晨、黄昏、深夜……）或钟点换成黎明、白天、黄昏、夜晚；没有这一项是白天。
- `seasons` 按季节换颜色：状态栏里标题或路径带「季」「日期」「时间」「天气」「节气」的一项，里面写着春、夏、秋、冬（或「雪」）就换成那一季；没有这样的项是春天。
- 主题管颜色和字体，版式管东西摆在哪，两样可以随便搭（`#status-bar-layout`）。

### 按卡配色

`palette` 三个颜色：`bg` 背景、`ink` 文字、`accent` 强调，其余（线、次要字、轨道、涨跌的红绿）从这三个算出来。

- 文字和背景对比不到 4.5 时，文字换成近黑或近白；强调色和背景对比不到 3 时，往近黑或近白那边混。所以写了看不清的颜色，应用会替你改掉，未必是你要的那个。
- 三个颜色写进状态栏的颜色变量。主题里有些颜色是写死的，和 `palette` 一起写时不一定都跟着变；应用的「调整样式」里也是主题和按卡配色二选一。

### 定制外观

`skin` 是 `{ "name", "css", "base", "decor" }`：

- `css` 只写状态栏里面的样式，应用把规则都限定在这一个状态栏里，网上的图和字体、`position: fixed`、状态栏以外的选择器都去掉。整理后最长 40000 字，超出的最后几条规则不用。能用的类名、装饰图、去掉什么，见 [../tutorial/08-界面配色和状态栏外观.md](../tutorial/08-界面配色和状态栏外观.md) 和 [../spec/look.md](../spec/look.md)，这里不重复。
- `base` 是叠在哪个主题上（不写是从零做）。有 `base` 时状态栏的主题就是它。
- 外观里用卡自己的图只写程序给的名字（`--pic-avatar`、`--pic-cover`、`--pic-scene-…`、`--pic-sprite-…`、`--pic-decor-…`），不写地址。
- 外观只管样子不管位置：标题、分页、顶图、内容、小手机始终从上到下排。
- 最省事是让应用的模型写（「调整样式 → 定制外观」，`#status-bar-skin`），满意后「存进外观库」再「导出」成 `cicatavern-look` 文件（`#status-bar-look-library`），别的卡也能换上。

几样别弄混：

| 东西 | 管什么 | 文件 |
| --- | --- | --- |
| 状态栏主题、按卡配色、定制外观 | 这张卡的状态栏（和开场页） | 卡里的 `status_bar` |
| 状态栏外观（外观库） | 一套能换到别的卡上的定制外观 | `look.json`（`format: cicatavern-look`） |
| 界面配色 | 整个应用的颜色 | `palette.json`（`format: cicatavern-palette`） |
| 视觉小说的界面主题 | 视觉小说、战斗、掷骰的样子 | 应用设置，不在卡里 |

## 状态栏和变量对不上时

| 在哪 | 报什么 | 级别 |
| --- | --- | --- |
| 「检查这张卡」 | `status-path-missing`「状态栏有 N 项对不上变量」：显示的项在初始变量里没有（卡有 Zod 规则时，先用规则补全初始变量再比）。修法：路径最后一段在变量里只出现一次的改成那个路径，其余去掉 | warn |
| 「检查这张卡」 | `status-none`「有变量，但没有自己的状态栏」：有初始变量、没有 `status_bar`、卡也没有自己画状态栏的正则。修法：按变量排一个，连同 SillyTavern 那份正则 | tip |
| 「检查这张卡」 | `no-hide-regex`「在 SillyTavern 里玩家会看到变量块」 | tip |
| 「修改角色卡 → 状态栏」 | 对不上的几项列在这里，「修好」照检查的改法改 | |
| 聊天里 | 变量里没有的项不画；一页全没有时写「这一页要显示的变量现在还没有」 | |
| 工具包 `check` | `status-path-missing` 报成 `card-check-warn`；两条 tip 不报。卡有 Zod 规则而工具旁边没装 `quickjs-emscripten` 时算不出规则补的变量，这一条也不报 | warn |

「卡自己画状态栏」的判断（`drawsOwnBar`）：卡里有一条开着的正则，查找表达式或名字里有 `StatusPlaceHolderImpl`、`状态栏` 或 `status`。这样的卡不提示 `status-none`，「调整状态栏」也调不了它，会写明。

老对话常见的对不上：卡后来改了变量名或加了项，老对话的变量还是开局时那些。新开对话就好；或者在右栏「状态」里把变量改成状态栏要的名字。

## 常见错误

- **状态栏的路径和初始变量差一个字**：`好感` 对 `好感度`。那一项不画。路径照初始变量抄，导进应用跑一次「检查这张卡」，或看工具包的 `card-check-warn` 提示。
- **只写了一个 `page`**：分页要至少两个不同的页名，只有一个时等于没分页。
- **`meter` 不写范围、值又不在 0 到 100**：金钱 5000 的进度条永远是满的。没范围的数用 `number`，或者写对 `min`、`max`。
- **手写 `status_bar` 就以为 SillyTavern 那边也有**：手写的没有 `cicatavern-status-bar` 正则。要两边都有，`card.json` 里先不写 `status_bar`，导进 CicaTavern 后在「修改角色卡 → 状态栏」里排（卡原来没有 `status_bar` 时才会写那两条正则，已经有的再改也不补），或者自己写一条占位符式的正则。
- **卡用标记式正则画了状态栏，回复下面又多一块应用画的**：基础预设会按变量自动排。改成占位符式，或者排一个 `status_bar` 让应用画数值。
- **在定制外观的 CSS 里加载网上的字体或图片、用 `position: fixed`**：会被去掉，导入别人的卡时也一样。装饰图放进外观，见教程 08。
- **把界面配色（palette 文件）当成状态栏配色**：那是整个应用的颜色。状态栏的三色写在 `status_bar.palette`。
- **配色挑了对比太低的文字色**：应用会自动换成近黑或近白。要自己的颜色，先保证对比够。
- **期望每条回复下面都有应用画的状态栏**：只有最新一条有。要每条都有，用卡片界面。
- **插件面板里写死某张卡的变量名**：别的卡没有这个名字，读到 `undefined`。先判断有没有。

## 在 SillyTavern 里

- 应用画的状态栏到了那边，是卡里那条 `cicatavern-status-bar` 正则画的：要装酒馆助手和 MVU（`<StatusPlaceHolderImpl/>` 一般由 MVU 放在回复末尾）。卡里没有这条正则（手写的 `status_bar`）就没有状态栏。
- 带定制外观、动效、版式或小手机的状态栏在那边是一整页，只给最近三条消息画；外观在那边也在。立绘、场景图不带，地图不带图、按片区排，头像、克制图和形态链不带，版式的毛笔字换成宋体。
- 自动排的状态栏（卡里没有 `status_bar`）只在 CicaTavern 里有。
- 卡片界面要装酒馆助手；`CicaTavern` 对象（`assetUrl`、`frameUi`）没有，`@frame-ui` 不会自动载入，写法见教程 03。
- 插件右栏面板只在 CicaTavern 里有。

## 相关

- [./mvu.md](./mvu.md)：状态栏读的变量从哪来、怎么更新
- [./regex.md](./regex.md)：卡片界面和藏块用的正则
- [./st-compat.md](./st-compat.md)：和 SillyTavern 不一样的地方
- [../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md)：卡片界面怎么做
- [../tutorial/05-插件.md](../tutorial/05-插件.md)：插件和右栏面板
- [../tutorial/08-界面配色和状态栏外观.md](../tutorial/08-界面配色和状态栏外观.md)：外观文件和界面配色
- [../api/cicatavern.md](../api/cicatavern.md)、[../api/tavern-helper.md](../api/tavern-helper.md)：界面里能调用的函数
- [../spec/card.md](../spec/card.md)、[../spec/look.md](../spec/look.md)、[../spec/plugin.md](../spec/plugin.md)
- 帮助资料（CicaTavern 仓库 docs/help/features.md）：`#mvu-status-bar`、`#mvu-status-panel`、`#card-edit-status-bar`、`#status-bar-tryout`、`#status-bar-skin`、`#status-bar-look-library`、`#status-bar-skin-pictures`、`#status-bar-layout`、`#status-bar-phone`、`#status-bar-effect`、`#status-bar-art`、`#forge-status-bar`、`#forge-status-skin`、`#card-ui-frames`、`#card-check-bricks`、`#plugins-make`、`#status-map-edit`
