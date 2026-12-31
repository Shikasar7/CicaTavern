---
title: MVU 变量
summary: 记数值的卡在 CicaTavern 里怎么运作：初始变量、每轮更新、存在哪、变量规则、补写和修好
since: 3.0.0
checked: 4.0.1
help: [mvu-variables, mvu-status-panel, mvu-fill-variables, mvu-turn-issues, card-helper-scripts, card-script-hooks, forge-var-templates, book-state-refresh, book-state-present, book-variable-macros, card-newcomer, chat-edit-message, card-check]
sources: [server/mvu.mjs, server/state.mjs, server/turn-vars.mjs, server/schema.mjs, server/schema-z.mjs, web/shared/vars.js, server/worldbook.mjs, server/chats.mjs, server/engine.mjs, server/forge/check.mjs, server/turn-commit.mjs, server/turn-side.mjs]
fingerprint: 1be62f3949d8
---

# MVU 变量

## 要点

- CicaTavern **自带** MVU（MagVarUpdate）的变量更新，不运行卡里的 MVU 脚本，也不用装酒馆助手。卡照 SillyTavern 的 MVU 写法写就能用。
- 初始变量写在世界书里**标题含 `initvar`、`初始变量` 或 `[init`** 的条目里（或者内容开头写 `@@initial_variables`），正文是 YAML 或 JSON，最外层要是「名字: 值」。这种条目**从不发给模型**，开着关着都会读。几条按顺序深合并。
- 开场白里的 `<initvar>…</initvar>` 是这个开场自己的开局数值，**整个换掉**世界书里的初始变量（不合并），所以要写全。
- 模型每轮在回复末尾写 `<UpdateVariable>…</UpdateVariable>`：里面放 `<JSONPatch>[…]</JSONPatch>`（replace、add、insert、remove、delta、move、copy），或旧写法 `_.set(…);`、`_.add(…);`、`_.insert(…);`、`_.remove(…);`（也认 `_.assign`、`_.unset`、`_.delete`）。**旧写法每条要以 `;` 结尾**，没有分号的读不到。
- 更新只当数据读（JSON、YAML 和一个小的字面量解析器），**从不执行**。路径可以写 `林小雨.好感度`、`/林小雨/好感度`，前面带不带 `stat_data` 都行。
- 每一楼存着那一刻的全部变量。重新生成、切换回复版本时，每个版本从上一楼的变量重新算；在「修改」里改回复原文**不会重算变量**（4.0.1 起，给只有思考、没有正文的最新一楼放进正文是例外，见「变量存在哪一层」）。
- 卡带 MVU 的 Zod 变量结构脚本（`registerMvuSchema`）时，每轮更新后按它钳值、补字段、去掉规则外的字段。**数值范围要用 `.transform(v => _.clamp(v, 0, 100))` 钳**；`.min()`、`.max()` 是校验，超了会让**这一轮的规则整个不生效**。
- 规则最外层没写到的变量，只要这段对话本来就有、或者挂着的世界书的初始变量里有，就原样留着；模型新造的最外层名字照规则去掉。
- 要让应用认出这是 MVU 卡（「补写变量」「修好」都靠这个），卡的系统提示、历史后指令、开着的世界书条目或预设里，要出现 `UpdateVariable`、`JSONPatch` 或 `_.set(` 其中之一。
- 卡有初始变量、却没写 MVU 规则时，应用自己加一段「状态记录」，让模型用 `<state>{…}</state>` 写变化，但模型不知道每个变量什么时候变：要写更新规则条目。
- 在 SillyTavern 里，要装酒馆助手和 MVU 脚本；`<UpdateVariable>` 块要靠卡自己的正则藏起来（CicaTavern 会自动藏）。

## 初始变量从哪来

### 世界书里的初始变量条目

判断一条是不是初始变量（`server/worldbook.mjs`）：

- 标题（`comment`）匹配 `/initvar|初始变量|\[init/i`：`[InitVar]初始变量`、`[InitVar]请勿打开`、`[InitialVariables]` 都算。
- 或者内容里有 `@@initial_variables` 这一行装饰。

这种条目：

- 不发给模型，开着（`disable: false`）关着都会读。习惯上关着，SillyTavern 那边关着的条目不会发出去。
- 正文按 YAML 读（JSON 是 YAML 的一种，也能读）。读不出来，或最外层不是「名字: 值」，这一条整条不算，开局时它里面的变量都没有。
- 里面的 EJS 模板（`<% %>`）在开新对话时跑一次再读，可以写随机开局。
- MVU 用来标「可以加新项」的记号 `$meta`（对象里）和 `$__META_EXTENSIBLE__$`（列表里）读的时候去掉，不进变量；开场白自己的 `<initvar>` 里写的也一样。CicaTavern 不限制加新项，这些记号是给 SillyTavern 的。

几条初始变量条目时，按世界书的顺序读：先卡自己的世界书，再卡挂着的世界书，再全局世界书；同一本书里按条目排列的先后（不看「顺序」order 值）。后读的**深合并**进先读的：对象逐层合并，同名的普通值后面的盖前面的。所以可以一个角色一条：

```yaml
# 条目「[InitVar]林小雨」
林小雨:
  好感度: 20
  心情: 平静
```

```yaml
# 条目「[InitVar]主角」
主角:
  金钱: 50
```

对话开始后才挂上的世界书：它的最外层变量名对话里一个都没有时，下一轮把它的初始变量补进对话；有任何一个已经在了，就当它已经在用，不补。

`[InitialVariables]` 和 `@@initial_variables` 的条目同时也是 EJS 里 `initial` 那一层的值，见 [./ejs.md](./ejs.md)。

### 开场白自己的开局数值

开场白里写一个 `<initvar>` 块，这个开场就从它开始：

```text
雨下得正紧，她撑着伞站在茶馆门口。

<UpdateVariable>
<initvar>
林小雨:
  好感度: 60
  心情: 惊喜
主角:
  金钱: 50
</initvar>
</UpdateVariable>
```

- `<initvar>` 里的值**替换**世界书的初始变量，不是合并：上面没写的变量在这个开场里就没有。
- 块里读不出来时，退回世界书的初始变量。
- `<initvar>` 之外，开场白里另外的 `<UpdateVariable>` 更新块接着在上面算。
- 像上面这样包在 `<UpdateVariable>` 里，块会和更新块一起藏起来（「创作角色卡」写的卡就是这样）。只写裸的 `<initvar>` 时，照样读，但显示时不藏，玩家看得到。
- 玩家在第一句话之前换开场，变量跟着换成那个开场的。

### 中途变成 MVU 卡

对话开的时候卡还没有变量，后来在「修改角色卡」里加了初始变量：下次重建前缀时（比如「应用到当前对话」），变量从初始值开始，补到开场和最新一条回复上。已经有变量的对话不会再补新加的初始变量（见帮助资料 `#card-newcomer`）。

## 模型每轮怎么写更新

### `<UpdateVariable>` 块

- 标签也可以写成 `<update>`（4.0.0 以前，数值照样更新，但会误报漏写、多补一次）。结尾标签写错（比如 `<state>…</UpdateVariable>`）、回复被截断没写完的块，也能读到写完了的部分。
- 一条回复里可以有几个块，按顺序都算。
- 块在显示时藏起来，不进摘要和配图用的正文。
- 块里可以先写分析（比如 `<Analysis>…</Analysis>`），不影响读。

### JSONPatch 写法

```text
<UpdateVariable>
<JSONPatch>
[
  { "op": "replace", "path": "/林小雨/好感度", "value": 23 },
  { "op": "delta", "path": "/主角/金钱", "value": -5 },
  { "op": "add", "path": "/主角/背包/伞", "value": { "数量": 1 } },
  { "op": "remove", "path": "/主角/背包/钥匙" }
]
</JSONPatch>
</UpdateVariable>
```

| op | 做什么 |
| --- | --- |
| `replace` | 把这个路径设成 `value`（路径上缺的对象会补上） |
| `add`、`insert` | 对象：加这个键；列表：在这个位置插入，路径末尾写 `-` 是加到最后 |
| `remove` | 删掉这个键或这一项；本来就没有的什么也不做 |
| `delta` | 原来的数加上 `value`；原来没有时从 0 加，原来不是数字时不改 |
| `move`、`copy` | 把 `from` 的值搬到（拷到）`path` |

- 其他 op（比如 `test`）跳过。
- 没有 `<JSONPatch>` 标签、块里直接是一个 `[…]` 数组的，也当 JSONPatch 读。
- 数组整体读不出来时（多一个括号、字符串里的引号没转义、换行没写成 `\n`），**一条一条地救**：能读的照常生效，只丢坏掉的那条。被截断的最后一条不猜，直接不要。

### 旧写法（函数调用）

```text
<UpdateVariable>
_.set('林小雨.好感度', 20, 23);//真心道谢
_.add('主角.金钱', -5);
_.insert('主角.背包', '伞');
_.insert('主角.物品', '火把', { 数量: 1 });
_.remove('主角.背包', '伞');
_.remove('主角.物品', '火把');
</UpdateVariable>
```

| 写法 | 做什么 |
| --- | --- |
| `_.set(路径, 新值)`、`_.set(路径, 旧值, 新值)` | 设成新值（三个参数时取最后一个） |
| `_.add(路径, 数)` | 加上这个数（原来没有时从 0 加）；**只管数字**，不往列表里加 |
| `_.insert(路径, 值)`、`_.assign(…)` | 列表：加到最后；对象且值也是对象：把值的键并进去；否则把路径设成值 |
| `_.insert(路径, 键, 值)` | 在对象里加这个键（列表里按位置插入） |
| `_.remove(路径)`、`_.unset`、`_.delete` | 删掉这一项 |
| `_.remove(路径, 值或位置)` | 列表：删掉等于这个值的那一项，或这个位置的那一项；对象：删掉这个键 |

- 参数是 JS 字面量：单引号、双引号、反引号字符串，数字，`true`/`false`/`null`，数组和对象（键可以不加引号）。数字可以写成算式（`20 + 3`、`(10 - 2) * 1.5`，认 `+ - * / %` 和括号），照算出来的写。不能写变量和函数：写了的那条读不出来，不会写进半个值。3.1.0 和更早的版本不算算式，`20 + 3` 只写进 `20`。
- **每条后面要有 `;`**。少了分号那条不算；整块一条都读不到时，回复下方标「⚠ 变量更新读不出来」。
- `//` 后面到行尾是注释，可以写理由；引号里的 `//`（比如网址）是内容，不算注释。

### `<state>` 写法

`<state>{"林小雨": {"心情": "开心"}, "主角": {"金钱": null}}</state>` 是 JSON 合并补丁：只写变了的键，对象逐层合并，`null` 是删除。卡里没有 MVU 规则、却有初始变量时，应用让模型用的就是这种（见下面「模型怎么知道现在的值」）。MVU 卡不用写它。

## 变量存在哪一层

| 层 | 是什么 | 怎么读写 |
| --- | --- | --- |
| 楼层变量 | 每条消息上存着那一刻的**全部**故事变量（玩家的消息和它前面那条回复一样） | 更新块、EJS 的 `getvar`/`setvar` 默认、酒馆助手 `getVariables({ type: 'message' })` |
| 对话变量 | 这段对话自己的一份，不跟楼层 | `{{setvar}}`/`{{getvar}}`、EJS 的 `scope: 'local'`、酒馆助手 `type: 'chat'` |
| 全局变量 | 所有对话共用 | `{{setglobalvar}}`/`{{getglobalvar}}`、EJS 的 `scope: 'global'`、酒馆助手 `type: 'global'` |

MVU 卡说的「变量」是楼层变量。几处要知道：

- 故事变量在 MVU 的 `stat_data` 下面，也直接在最上层，是同一份：卡片界面和脚本里 `v.stat_data.好感度` 和 `v.好感度` 都能读；EJS 里 `getvar('好感度')` 和 `getvar('stat_data.好感度')` 一样。
- **宏要写 `stat_data.`**：`{{getvar::stat_data.林小雨.好感度}}`、`{{get_message_variable::stat_data.林小雨}}`、`{{format_message_variable::stat_data}}`（整份写成缩进的 YAML 样子）。`{{getvar::林小雨.好感度}}` 先找对话变量，找不到再按这个路径从 `stat_data` 那一层往下找，不带 `stat_data.` 前缀就找不到，写出来是空的。宏的细节见 [./macros.md](./macros.md)。
- 酒馆助手的 `display_data` 和 `stat_data` 一样，`delta_data` 是空的。
- 重新生成、切换回复版本：每个版本从它上一楼的变量算起，切回哪个版本变量就是哪个版本的。例外是插件或卡片界面用 `CicaTavern.chat.addVersion`（4.0.0 起）加的版本：变量照原来那一版，正文里的更新块不再算（4.0.1 起，给只有思考、没有正文的最新一楼加的，就是这一轮的正文，更新块照常算一次）。对话变量和全局变量不跟楼层，不会退回（见 [./ejs.md](./ejs.md)）。
- 3.2.1 起，后台脚本在发送时改了对话变量，页面又在等待回复时保存了别的字段，回复写完后会保留两边的修改。两边都改了同一个值时用脚本的结果。变量里的数组按一个值处理，别让两边同时往同一个数组里追加。
- 在「修改」里改回复原文、删掉里面的更新块，**不会退回已经算好的变量**；要改数值用右栏「状态」的「编辑」。4.0.1 起有一个例外：模型只写了思考、没写正文的最新一楼，玩家点「从思考里取正文」存下的，或脚本用 `setChatMessages` 放进去的，就是这一轮的正文，更新块照常算一次。已经接着往下玩了的，只补文字，不算变量。

## 每一轮按什么顺序算

回复写完后（`server/turn-commit.mjs`）：

1. 从上一楼的变量开始，先放上这一轮玩家消息里模板、游戏规则和模拟经营写的变量。
2. 卡有跟着 MVU 事件走的脚本时，由脚本照 MVU 的方式处理更新命令（见 [./scripts.md](./scripts.md)）；没有时照上面的写法读更新块。
3. 只读变量改回原值（见下面「只读变量」）。
4. 回复里的 EJS 模板跑一次，它们写的变量放在更新块之后。
5. 卡的变量规则（Zod）最后过一遍。
6. 程序查一遍这一轮的更新（「这轮变量没更新上」），记在回复上。

## 模型怎么知道现在的值

- 卡自己有一条常驻的动态条目、内容里提到 `stat_data`（比如 `{{format_message_variable::stat_data}}`）时，模型每轮从这条读当前值，应用**不另外发**。
- 没有这种条目时，应用在需要时把全部变量放进 `<当前状态>` 发一次：对话第一轮、上下文压缩后、你在「状态」里手动改过之后、新挂了带初始变量的世界书之后，以及每隔几轮（「设置 → 世界书与状态 → 扫描与状态 → 每几轮重发一次完整状态」，默认 5，0 是只在需要时发）。其余轮模型靠历史里写过的更新块。
- 状态较长（约 2000 字以上）时，重发时没出场的角色那几组可以不发，见帮助资料 `#book-state-present`。卡自己用动态条目发的不受这一项影响。
- 「创作角色卡」做的卡：对模型藏起所有更新块，另有一条常驻「变量列表」条目每轮发 `{{format_message_variable::stat_data}}`。这样历史短，但变量多时每轮都发一整份。

## 变量更新规则条目

规则写在一条**常驻**世界书条目里，告诉模型三件事：块的格式、每个变量什么时候怎么变、没有变化时写什么。

- 标题里带「变量」「mvu」「UpdateVariable」之类，或内容里有 `UpdateVariable`、`JSONPatch`：「补写变量」「修好」交给辅助模型时，只带这种常驻条目当规则（最多 24000 字），标题和内容都不像的不带。
- 位置放「作者注释后」（`position` 是 3，要写在卡文件里，应用的条目编辑里没有这一项），或「聊天中 @深度」的小深度。放在 @深度 的，4.0.0 以前模型常当成参考资料，漏写更新块；4.0.0 起应用写明这类要求每轮都要照做，每轮也提醒写更新块。以前开的对话要「应用到当前对话」才换上。要兼顾旧版，放「作者注释后」。
- 每个变量写清楚：范围、什么事加多少减多少、换成什么词。「好感度：0~100。真心相待、记得她说过的话 +1~3；敷衍、失约 -2~5」比「随剧情变化」好用得多。
- 写明「这一轮没有变化就写 `[]`」，模型就不会为了凑数乱改。
- 路径要和初始变量**一字不差**。规则里出现、初始变量里没有的路径，「检查这张卡」会报 `rule-path-missing`。
- 要往里加东西的对象和列表（背包、已知地点），在初始变量里先放好（空的也行），并写明加法：对象用 `add` 加键，列表用 `add` 加到 `/-`。
- `remove` 按位置删列表项要知道下标，模型常写错。会增删的东西做成「一个名字一个键」的对象（`背包: { 伞: { 数量: 1 } }`）更稳，增删都按名字。

「检查这张卡」给没写规则的卡搭的架子就是这个样子（`server/forge/check.mjs`）：

```text
<update_variable_rules>
每次回复的末尾写这一轮变了的变量，格式如下：
<UpdateVariable>
<JSONPatch>
[{ "op": "replace", "path": "/林小雨/好感度", "value": 21 }]
</JSONPatch>
</UpdateVariable>
这一轮没有变化就写 []。要记的变量：
- 林小雨.好感度: （什么时候变、怎么变）
</update_variable_rules>
```

## 变量规则（Zod 变量结构脚本）

卡的酒馆助手脚本里，**开着的**、内容里有 `registerMvuSchema` 的那一个是变量规则（`server/schema.mjs`）。脚本放在 `data.extensions.tavern_helper.scripts` 里（也认 `[["scripts", [...]]]` 和旧的 `TavernHelper_scripts`）。

### 怎么运行

- 在后台一个隔离的沙箱里跑：没有网络、文件和页面对象。全局有 `z`（应用自己的精简版 Zod）、`_`（lodash）、`$`（`$(fn)` 直接调用 `fn`）、`window`。
- `import` 只认三样：MVU 的 `mvu_zod`（提供 `registerMvuSchema`）、`zod`、`lodash`，按地址里的名字认。导入别的东西，脚本跑不起来。
- 每轮在变量更新之后跑一次，手动改「状态」之后也跑（用来提示哪些会被去掉）。**开局不跑**：开场时的变量就是初始变量本身。
- 限制：脚本最长 8000000 字，变量 JSON 超过 2000000 字时不查；沙箱 64 MB 内存，载入 5 秒、每次检查 10 秒；连续出错或超时 3 次，这次运行里不再查这张卡；闲 5 分钟关掉沙箱。
- 以 TypeScript 源码贴进去的脚本（带 `: number` 这类类型），读不了时去掉类型再读一次（Node 22.13 起有这个功能）。SillyTavern 里这样的脚本跑不了。
- 跑不起来（语法错、没注册规则、用了不支持的写法）：变量照模型写的留着，原因记进错误日志。

### 结果怎么用

- 通过：变量换成规则给的结果：钳过的数、补上的默认值、去掉规则外的字段、`transform` 算出来的值。
- 不通过（某一项类型不对、`.min()` 超了）：**这一轮规则整个不生效**，变量照模型写的留着（没钳值、没补字段）；回复下方标出是哪一条不合规则，点「修好」可以让模型重写这一轮（见帮助资料 `#mvu-turn-issues`）。
- 最外层没写进规则的变量：这段对话这一轮之前就有的、或卡和挂着的世界书的初始变量里有的，绕过规则原样留着；手动在「状态」里加的也算。其余（多半是模型写错的名字）照规则去掉。规则里某一项下面的新字段仍然照规则处理（`z.object` 默认去掉没写的字段）。
- 规则写死了人名时，故事里新出场的人会在下一条回复后被去掉（见帮助资料 `#card-newcomer`）。要能加人，用 `z.record(z.string(), …)`。

### 支持的写法

`z` 是照 Zod 4 写的一个子集（`server/schema-z.mjs`），没有的方法一调用就出错，整份规则不生效。

| 类别 | 有的 |
| --- | --- |
| 类型 | `string`、`number`、`boolean`、`int`、`any`、`unknown`、`never`、`null`、`undefined`、`literal`、`enum`、`object`、`looseObject`、`strictObject`、`array`、`record`、`partialRecord`、`union`、`discriminatedUnion`、`tuple`、`transform`、`preprocess`、`coerce.string/number/boolean`、`NEVER` |
| 校验 | `min`、`max`、`gte`、`lte`、`gt`、`lt`、`positive`、`negative`、`nonnegative`、`nonpositive`、`int`、`finite`、`length`、`nonempty`、`regex`、`refine`、`superRefine` |
| 改值 | `trim`、`toLowerCase`、`toUpperCase`、`transform`、`pipe`、`default`、`prefault`、`catch`、`optional`、`nullable`、`nullish`、`or`、`array` |
| 对象 | `passthrough`、`loose`、`strict`、`strip`、`catchall`、`extend`、`merge`、`pick`、`omit`、`partial` |
| 只是标注 | `describe`、`meta`、`readonly`、`brand`（不影响值） |

没有的举例：`email`、`url` 这类字符串格式，`z.date`、`z.lazy`、`z.intersection`、`z.map`、`z.set`。

校验不通过时的说法是中文（「林小雨.好感度: 至多 100」「主角.背包: 要是列表」），这些话会显示在回复下面，也交给修好变量的模型。

### 一份能用的规则

```js
import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';

export const Schema = z.object({
  林小雨: z.object({
    好感度: z.coerce.number().transform(v => _.clamp(v, 0, 100)).prefault(20),
    心情: z.string().prefault('平静'),
  }).prefault({}),
  主角: z.object({
    金钱: z.coerce.number().transform(v => Math.max(0, v)).prefault(50),
    背包: z.record(z.string(), z.object({ 数量: z.coerce.number().prefault(1) })).prefault({}),
  }).prefault({}),
});

$(() => { registerMvuSchema(Schema); });
```

- `z.coerce.number()` 把模型写成字符串的 `"60"` 变回数字。
- `.transform(v => _.clamp(v, 0, 100))` 把 130 钳成 100，`-5` 的金钱变成 0。
- `.prefault(…)` 在缺这一项时补上。
- 导入地址用不带版本号的 `…/tavern_resource/dist/util/mvu_zod.js`。带 `@版本` 的地址（`tavern_resource@a796a5d/…`）在应用里照样能用，但工坊检查会把它当成从网上加载代码，报 `remote-code`，投不了稿。

## 只读变量和变量模板

- 只读变量记在卡的 `data.extensions.cicatavern.read_only` 里：一个路径一项（`林小雨.好感上限`，前面的 `stat_data` 会去掉），超过 60 字的截掉，最多 200 个。
- 模型在回复里改了只读变量，应用改回上一楼的值，状态栏上也不算它变过。变量在上一楼还没有时，允许写一次。
- 你在右栏「状态」里手动改不受限制。
- 规则条目里也要写明「只读：故事里不会变，不要写进更新」，让模型别写；导到 SillyTavern 后只剩这句话约束。
- 「创作角色卡」里状态栏每项后面的「只读」勾选写的就是这个；册子（表格）不能设成只读。
- 变量模板是「创作角色卡 → 状态栏与门面 → 状态栏 → ＋ 加一套模板…」：恋爱日常、冒险闯荡、悬疑调查、荒野求生、修炼成长、经营养成六套，每套 4 到 5 项，带显示方式、初始值、范围和「怎么变」，只在创作角色卡里有（见帮助资料 `#forge-var-templates`）。

## 模型漏写或写错时

### 补写变量

- 卡被认成 MVU 卡（见「要点」最后几条）、最新一条回复没有能读的 `<UpdateVariable>`（或 `<update>`）块时，回复下方标「⚠ 这轮没写变量更新」，旁边有「补写变量」。
- 默认会自动补一次（「设置 → 世界书与状态」里的「模型漏写变量更新时自动补写」）。回复被上游断在半句时先不补。4.0.1 起，只有思考、没有正文的一楼不标也不补；放进正文后还是没有更新块，才标出来，要自己点「补写变量」。
- 回复是供应商的模型写的，或者这段对话现在选的是供应商的模型：把这个对话原样发给它，加一句「你上一条回复漏写了结尾的变量更新块……只输出这一个块」，几乎全中缓存。放在「聊天中（按深度）」的规则条目不在历史里，会跟着这一句一起发（4.0.1 起；之前没有带上）。认规则条目的办法和交给辅助模型时一样，见上面「变量更新规则条目」。
- 都不是的话：交给辅助模型，带上卡的规则条目（见上面「变量更新规则条目」）、本轮之前的变量（最多 16000 字）和这段剧情（最多 12000 字）。卡里没有像规则的条目时，只告诉它按 JSONPatch 写。
- 只能补最新一条，补的块接在回复末尾，正文不动。

### 这轮变量没更新上、修好

每轮写完程序会查一遍（`server/turn-vars.mjs`，不花额度），最多列 20 处：

| 种类 | 什么时候报 |
| --- | --- |
| 读不出来 | 一条格式写错了 |
| 没起作用 | 要删的那项本来没有；往不是数字的值上 `delta`；`move`/`copy` 的来源不存在 |
| 卡里没有这个变量 | 有规则时：规则去掉的新名字。没规则时：只报和已有名字只差一两个字的（`好感` 和 `好感度`、大小写不同），会写「应该是「好感度」」 |
| 不符合规则 | 规则不通过时，逐条试出是哪一条（最多试 40 条、2 秒）；上一轮就已经不合规则时另外说明 |

点「修好」，模型照规则把这一轮的更新块整个重写、换掉原来那个；「撤销」换回去。剧情给了钱、金钱却没变这种程序查不出的，用最新回复的「⋯ → 核对这轮变量」。卡用自己的脚本处理更新时，只查格式和规则。

## 在「状态」里手动改

- 右栏「状态」→「编辑」，直接改 JSON，「保存」。要写成合法的 JSON，生成中不能改。
- 改的是最新一条回复（还没有回复时是开场）的变量，之后从这里接着算。只读不拦这里。
- 保存时规则过一遍，只是为了提示：规则写死了名字、下一条回复后会被去掉的新项，会列出来。保存下来的是你写的原样。
- 下一轮把完整状态重发给模型（除非卡用自己的动态条目发）。

## 一张最小可用的例子

下面是最小的一份，只为讲清格式；记什么变量按你的卡来定。能直接导入、对格式用的完整一张是样板 [../templates/card-mvu](../templates/card-mvu)。

三样东西：一条初始变量、一条常驻规则、一条藏更新块的正则（给 SillyTavern 用；CicaTavern 自己会藏）。写进 `card.json` 时内容里的换行写成 `\n`。

**1. 初始变量条目**（`data.character_book.entries[]`）

| 字段 | 值 |
| --- | --- |
| `comment` | `[InitVar]初始变量` |
| `key` | `[]` |
| `constant` | `false` |
| `disable` | `true` |

```yaml
林小雨:
  好感度: 20
  心情: 平静
主角:
  金钱: 50
  背包:
    $meta:
      extensible: true
```

`$meta: { extensible: true }` 是告诉 SillyTavern 的 MVU 这个对象能加新键；CicaTavern 读的时候去掉它，开局的 `背包` 是空对象。

**2. 变量更新规则条目**

| 字段 | 值 |
| --- | --- |
| `comment` | `[mvu_update]变量更新规则` |
| `key` | `[]` |
| `constant` | `true` |

```text
<update_variable_rules>
每次回复的末尾写这一轮变了的变量，格式如下：
<UpdateVariable>
<JSONPatch>
[{ "op": "replace", "path": "/林小雨/好感度", "value": 22 }, { "op": "add", "path": "/主角/背包/伞", "value": { "数量": 1 } }]
</JSONPatch>
</UpdateVariable>
- 只用三种操作：replace 改已有的值；add 给对象加新键；remove 删除。
- JSONPatch 必须是合法的 JSON 数组；这一轮没有变化就写 []。
要记的变量：
- 林小雨.好感度：0~100。真心相待、记得她说过的话 +1~3；敷衍、失约 -2~5。
- 林小雨.心情：每轮按她这一刻的心情写一个词。
- 主角.金钱：买卖和报酬照实增减，不会小于 0。
- 主角.背包：一样东西一个键，值是 {"数量": n}。得到新东西用 add，路径写到 /主角/背包/物品名；数量变了用 replace 改 /主角/背包/物品名/数量；用完用 remove 删 /主角/背包/物品名。
</update_variable_rules>
```

**3. 藏更新块的正则**（`data.extensions.regex_scripts[]`）

```json
{
  "id": "hide-update-variable",
  "scriptName": "对玩家隐藏变量更新",
  "findRegex": "/<(update(?:variable)?)>[\\s\\S]*?<\\/\\1>/gi",
  "replaceString": "",
  "placement": [2],
  "markdownOnly": true,
  "promptOnly": false,
  "disabled": false
}
```

想让模型每轮都看到当前值，再加一条常驻条目，内容 `<status_current_variable>\n{{format_message_variable::stat_data}}\n</status_current_variable>`；加了它，应用就不再自己发 `<当前状态>`。

做完用 `node tools/cica-workshop.mjs check <文件夹> --json` 查；「检查这张卡」里「可能有问题」的几条（下面「常见错误」里的 warn）它也会列，报成 `card-check-warn`；「可以更好」的（tip）要导进 CicaTavern 看。

## 常见错误

- **旧写法少了分号**：`_.set('好感度', 25)` 读不到，整块都这样时标「变量更新读不出来」。规则里的示例就要写成 `_.set('好感度', 25);`，或者改用 JSONPatch。
- **用 `_.add` 往列表里加东西**：`_.add` 只加数字，列表不动。用 `_.insert('背包', '伞');` 或 JSONPatch `add` 到 `/背包/-`。
- **规则里的路径和初始变量对不上**：`好感` 和 `好感度`、`主角.钱` 和 `主角.金钱`。没有 Zod 规则时，模型写出来的就成了一个新变量，状态栏多一项、原来那项不动。检查报 `rule-path-missing`（warn）；聊天里标「卡里没有这个变量」。
- **标题里带「初始变量」的说明条目**：比如「初始变量说明」，也被当成初始变量，**永远不发给模型**。说明性的条目标题别用这几个字。
- **开场的 `<initvar>` 只写了几个变化的值**：它整个换掉初始变量，没写的就没了。要写全，或者不用 `<initvar>`、改在开场白末尾写一个普通的 `<UpdateVariable>` 更新块（它在初始变量上算）。
- **Zod 里用 `.min(0).max(100)` 想钳值**：超出时不是钳住，是这一轮整份规则不生效。用 `.transform(v => _.clamp(v, 0, 100))`。
- **Zod 里的枚举和必填项**：`z.enum(['清晨', '午间', '傍晚'])` 遇到模型写的「午后」、清单里的东西少写一个字段，都算不合规则，**这一轮整份规则不生效**，别的数值也跟着不钳了。会随剧情写的词用 `z.string()`，选项写在更新规则里；清单每一项的字段都加 `.prefault(…)`。`z.enum([...]).catch('清晨')` 也不会失败，但写错时会跳回「清晨」，只适合错了退回默认也没关系的项。
- **是 / 否的变量**：模型有时写成文字 `"true"`，`z.boolean()` 会当成不合规则，这一轮整份规则不生效。写成 `z.preprocess(v => v === true || v === 'true', z.boolean())`，两种都认，没写的当 `false`。不要用 `z.coerce.boolean()`：文字 `"false"` 会变成 `true`。
- **规则用了不支持的方法**（`z.string().email()`、`z.lazy`）：脚本跑不起来，规则完全不生效，只在错误日志里有一行。照上面的表写。
- **有 Zod 规则就不写初始变量**：规则开局不跑，开场时没有变量，状态栏是空的，第一轮也不会发 `<当前状态>`。初始变量照样写全。
- **有初始变量、却没写 MVU 规则条目**：模型看得到数值，但不知道每个什么时候该变，很可能一直停在开局的值。检查报 `initvar-no-rules`（warn），能一键搭规则架子。
- **写了规则、没有初始变量（也没 Zod 规则）**：检查报 `rules-no-initvar`（error），工具包的检查报成 `card-check-error`，投不了稿。
- **初始变量 YAML 写错**（缩进不齐、冒号后少空格、最外层是列表）：整条不算，开局空白。检查报 `initvar-broken`（error）。
- **在「修改」里删掉更新块想撤回变量**：变量不会退回。用右栏「状态」的「编辑」改。
- **宏里不写 `stat_data.`**：`{{getvar::好感度}}` 读的是对话变量，读不到 MVU 的值。写 `{{getvar::stat_data.好感度}}`。
- **Zod 脚本的导入地址带版本号**：应用里能用，但工坊检查报 `remote-code`。用不带 `@版本` 的地址。
- **只靠规则里一句话保护上限这类值**：模型还是可能改。在 `read_only` 里列上，应用会改回去。

## 在 SillyTavern 里

- 要装酒馆助手，并且卡里带 MVU 脚本（「创作角色卡」做的卡自带一个从 jsDelivr 加载 MagVarUpdate 的脚本；CicaTavern 不运行它）。没有 MVU，更新块就是一段文字，数值不变。
- `<UpdateVariable>` 块要靠卡自己的显示正则藏起来，否则玩家看得到。CicaTavern 自动藏；卡里没有这种正则时「检查这张卡」给 `no-hide-regex`（tip）。
- 没有 Zod 规则时，能加新项的对象和列表要带 `$meta: { extensible: true }` 或 `$__META_EXTENSIBLE__$`，否则 MVU 不让加；开场白有自己的 `<initvar>` 时，那里面也要带（它整个换掉初始变量）。有 Zod 规则时不用写，`z.record(…)`、`z.array(…)` 本来就能加。CicaTavern 不管这个；「检查这张卡」报 `extensible`（warn），能一键补上。导出到 SillyTavern 时，「创作角色卡」做的卡会自动给列表和册子补上记号。
- 下面这些只在 CicaTavern 里有：只读变量的自动改回、「补写变量」「修好」、坏掉的 JSONPatch 逐条救、规则外最外层变量的保留、TypeScript 写的规则脚本。
- Zod 规则在 SillyTavern 里用的是真正的 Zod，CicaTavern 只实现了常用的一部分；两边都要能用，就照上面「支持的写法」写。
- 开场 `<initvar>` 在 SillyTavern 里切换开场时是否跟着换，由那边的 MVU 决定。
- `{{get_message_variable}}`、`{{format_message_variable}}` 要装酒馆助手；EJS 要装「提示词模板」扩展（ST-Prompt-Template）才生效，见 [./macros.md](./macros.md)、[./ejs.md](./ejs.md)。

## 相关

- [./status-bar.md](./status-bar.md)：把变量显示出来
- [./worldbook.md](./worldbook.md)：世界书条目怎么触发、常驻条目放在哪
- [./prompt-assembly.md](./prompt-assembly.md)：`<当前状态>` 和各条目在发给模型的内容里的位置
- [./ejs.md](./ejs.md)：按变量分阶段、模板里读写变量
- [./macros.md](./macros.md)：`{{getvar}}`、`{{setvar}}` 一类宏
- [./regex.md](./regex.md)：藏更新块的正则怎么写
- [./scripts.md](./scripts.md)：跟着 MVU 事件的卡脚本
- [./st-compat.md](./st-compat.md)：和 SillyTavern 不一样的地方
- [../api/tavern-helper.md](../api/tavern-helper.md)：卡片界面和脚本里读写变量的函数
- [../spec/card.md](../spec/card.md)：`extensions.cicatavern.read_only` 等字段
- [../tutorial/03-卡片界面和状态栏.md](../tutorial/03-卡片界面和状态栏.md)：卡片界面里读写数值
- 帮助资料（CicaTavern 仓库 docs/help/features.md）：`#mvu-variables`、`#mvu-status-panel`、`#mvu-fill-variables`、`#mvu-turn-issues`、`#card-helper-scripts`、`#card-script-hooks`、`#forge-var-templates`、`#book-state-refresh`、`#book-state-present`、`#book-variable-macros`、`#card-newcomer`、`#chat-edit-message`、`#card-check`
