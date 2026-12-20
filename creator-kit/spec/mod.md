<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.2.2 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# mod（mod）

适用：CicaTavern 3.0.0 起。给工坊里一张卡做的扩展：加条目、加开场、加正则和脚本，替换或关掉原卡的内容。装上后玩家随时能关掉，卡会回到原来的样子。

- 文件：.cicamod：一个 zip，里面有 mod.json、files.json，带图时按文件包的布局放图
- Schema：[schema/mod.schema.json](schema/mod.schema.json)（`node tools/cica-workshop.mjs schema mod` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string | 必填 | 固定为 "cicatavern-mod" | 写 cicatavern-mod |
| version | integer | 必填 | 固定为 1 | 格式版本，写 1 |
| for | string | 必填 | 格式 `^[a-z0-9][a-z0-9-]{1,31}\.[a-z0-9-]{1,48}$` | 给哪张卡：工坊里的条目编号「作者短名.条目名」 |
| id | string |  | 格式 `^[a-z0-9][a-z0-9-]{1,31}\.[a-z0-9-]{1,48}$` | 这个 mod 自己在工坊的编号「作者短名.条目名」（可选）：写了的话，「从文件装 mod」试装的和以后从工坊装的认作同一个，后装的替换前一个 |
| forVersion | string |  |  | 适用原卡的哪些版本，比如 >=1.0.0（可选）：从文件试装时只提示、不拦；投稿时在应用里再填 |
| entries | object |  |  | 世界书条目 |
| entries.add | array |  | 最多 2000 项 | 加的条目（SillyTavern 的格式） |
| entries.add[] | object |  |  | 一个条目（SillyTavern 的格式） |
| entries.add[].uid | integer |  |  | 编号，同一本书里不重复 |
| entries.add[].key | array |  |  | 关键词：对话里出现任意一个就用上这条 |
| entries.add[].key[] | string |  |  | 关键词 |
| entries.add[].keysecondary | array |  |  | 次要关键词（和 selective 一起用） |
| entries.add[].keysecondary[] | string |  |  | 关键词 |
| entries.add[].content | string |  |  | 条目的内容，用上时放进提示词 |
| entries.add[].comment | string |  |  | 标题；也会写成【标题】跟着内容发给模型，要写得模型看得懂 |
| entries.add[].constant | boolean |  |  | 常驻：不看关键词，一直用上 |
| entries.add[].disable | boolean |  |  | 先关着 |
| entries.add[].order | integer |  |  | 排在第几（小的在前） |
| entries.add[].position | integer |  |  | 放在提示词的哪里（SillyTavern 的位置编号） |
| entries.add[].depth | integer |  |  | 插入的深度（position 为 4 时） |
| entries.replace | array |  | 最多 2000 项 | 替换的条目 |
| entries.replace[] | object |  |  | 一条替换 |
| entries.replace[].uid | string | 必填 |  | 原卡条目的 uid |
| entries.replace[].title | string |  |  | 原卡条目的标题（对得上才换） |
| entries.replace[].entry | object | 必填 |  | 一个条目（SillyTavern 的格式） |
| entries.replace[].entry.uid | integer |  |  | 编号，同一本书里不重复 |
| entries.replace[].entry.key | array |  |  | 关键词：对话里出现任意一个就用上这条 |
| entries.replace[].entry.key[] | string |  |  | 关键词 |
| entries.replace[].entry.keysecondary | array |  |  | 次要关键词（和 selective 一起用） |
| entries.replace[].entry.keysecondary[] | string |  |  | 关键词 |
| entries.replace[].entry.content | string |  |  | 条目的内容，用上时放进提示词 |
| entries.replace[].entry.comment | string |  |  | 标题；也会写成【标题】跟着内容发给模型，要写得模型看得懂 |
| entries.replace[].entry.constant | boolean |  |  | 常驻：不看关键词，一直用上 |
| entries.replace[].entry.disable | boolean |  |  | 先关着 |
| entries.replace[].entry.order | integer |  |  | 排在第几（小的在前） |
| entries.replace[].entry.position | integer |  |  | 放在提示词的哪里（SillyTavern 的位置编号） |
| entries.replace[].entry.depth | integer |  |  | 插入的深度（position 为 4 时） |
| entries.off | array |  | 最多 2000 项 | 关掉的条目 |
| entries.off[] | object |  |  | 一条 |
| entries.off[].uid | string | 必填 |  | 原卡条目的 uid |
| entries.off[].title | string |  |  | 原卡条目的标题 |
| regex | object |  |  | 正则 |
| regex.add | array |  | 最多 200 项 | 加的正则 |
| regex.add[] | object |  |  | 一条正则（SillyTavern 的格式） |
| regex.add[].id | string |  |  | 编号，同一个正则集里不重复 |
| regex.add[].scriptName | string |  |  | 名字，显示在正则列表里 |
| regex.add[].findRegex | string | 必填 |  | 查找的表达式，写成 /表达式/标志；能编译才算数 |
| regex.add[].replaceString | string |  |  | 换成什么；$1 是第一个括号里的内容 |
| regex.add[].placement | array |  |  | 作用在哪里：1 玩家的消息，2 回复 |
| regex.add[].placement[] | integer |  |  | 位置 |
| regex.add[].markdownOnly | boolean |  |  | 只改显示，不改发给模型的文字 |
| regex.add[].promptOnly | boolean |  |  | 只改发给模型的文字，不改显示 |
| regex.add[].disabled | boolean |  |  | 先关着 |
| regex.add[].minDepth | integer |  |  | 最浅作用到第几层（空：不限） |
| regex.add[].maxDepth | integer |  |  | 最深作用到第几层（空：不限） |
| regex.off | array |  | 最多 200 项 | 关掉的正则：{ id } 或 { name } |
| regex.off[] | object |  |  | 一条 |
| regex.off[].id | string |  |  | 编号 |
| regex.off[].name | string |  |  | 名字 |
| scripts | object |  |  | 酒馆助手脚本 |
| scripts.add | array |  | 最多 100 项 | 加的脚本 |
| scripts.add[] | object |  |  | 一段脚本 |
| scripts.off | array |  | 最多 100 项 | 关掉的脚本：{ id } 或 { name } |
| scripts.off[] | object |  |  | 一段 |
| scripts.off[].id | string |  |  | 编号 |
| scripts.off[].name | string |  |  | 名字 |
| openings | object |  |  | 开场 |
| openings.add | array |  | 最多 50 项 | 加的开场白 |
| openings.add[] | string |  |  | 开场白 |
| fields | object |  |  | 改几段文字：description、personality、scenario、systemPrompt、postHistory、firstMes、depthPrompt，每段 { append } 或 { replace } |
| fields.description | object |  |  | description |
| fields.description.append | string |  | 最多 200000 字 | 接在后面 |
| fields.description.replace | string |  | 最多 200000 字 | 整段换掉 |
| fields.personality | object |  |  | personality |
| fields.personality.append | string |  | 最多 200000 字 | 接在后面 |
| fields.personality.replace | string |  | 最多 200000 字 | 整段换掉 |
| fields.scenario | object |  |  | scenario |
| fields.scenario.append | string |  | 最多 200000 字 | 接在后面 |
| fields.scenario.replace | string |  | 最多 200000 字 | 整段换掉 |
| fields.systemPrompt | object |  |  | systemPrompt |
| fields.systemPrompt.append | string |  | 最多 200000 字 | 接在后面 |
| fields.systemPrompt.replace | string |  | 最多 200000 字 | 整段换掉 |
| fields.postHistory | object |  |  | postHistory |
| fields.postHistory.append | string |  | 最多 200000 字 | 接在后面 |
| fields.postHistory.replace | string |  | 最多 200000 字 | 整段换掉 |
| fields.firstMes | object |  |  | firstMes |
| fields.firstMes.append | string |  | 最多 200000 字 | 接在后面 |
| fields.firstMes.replace | string |  | 最多 200000 字 | 整段换掉 |
| fields.depthPrompt | object |  |  | depthPrompt |
| fields.depthPrompt.append | string |  | 最多 200000 字 | 接在后面 |
| fields.depthPrompt.replace | string |  | 最多 200000 字 | 整段换掉 |
| statusBar | object |  |  | 换掉卡的状态栏（整个） |
| sim | object |  |  | 模拟经营 |
| sim.tune | object |  |  | 经营数值表：只写要改的几项，盖在原卡的数值上（项和范围见 sim-tune.md） |
| pack | object |  |  | 带的图和规则（文件包清单的格式） |
| pack.parts | array |  |  | 带了哪些部分 |
| pack.parts[] | string |  | 之一：roster、sprites、scenes、cgs、stickers、rules、foes、skills | 部分 |
| pack.styleVar | string |  | 最多 120 字 | 选画风的变量路径，比如「设定.画风」：值写画风的 id 或名字，变了就整张卡换过去（应用按变量取图，不进提示词） |
| pack.styles | array |  | 最多 8 项 | 卡有哪几种画风（带了 sprites、cgs 或 images 时一起带上）；第一种是默认画风，它的图就是原来的位置（写在 file、pictures，别再写进 styles），其余画风的图挂在每张图的 styles 里 |
| pack.styles[] | object |  |  | 一种画风 |
| pack.styles[].id | string | 必填 | 格式 `^[a-z0-9][\w-]{0,23}$` | 画风的 id：小写字母或数字开头，字母、数字、_、-，最多 24 个 |
| pack.styles[].name | string |  | 最多 24 字 | 给玩家看的名字（换画风、立绘页的开关上显示） |
| pack.styles[].note | string |  | 最多 80 字 | 一句说明 |
| pack.styles[].samples | array |  | 最多 6 项 | 例图：界面图（images）的名字，换画风时和 CicaTavern.assetIndex().styles 里给出地址 |
| pack.styles[].samples[] | string |  |  | 界面图名 |

## 要注意

- 要替换、关掉的条目按 uid 找，标题也写上：对不上的会跳过，不会猜。
- 做 mod 要原卡的许可允许改编，且原作者没有关掉「接受 mod」。
- 在本机试：pack 打成 .cicamod，在 CicaTavern 的「创意工坊 → 已安装 → 从文件装 mod…」装到它写的那张卡上；装上的标「本地 · 未审核」，再装一次就替换。
- 只能试装到**从工坊装过的**那张卡上（手动导入、和工坊审核版一模一样的卡也算）；作者自己导入、和审核版不一样的卡装不了（在本机改过的工坊卡可以，装的时候会先问要不要覆盖改动）。没有那张卡时，先请作者从工坊装上原卡。
- agent 自己试不了的时候（没有工坊源、没有那张卡），只跑 check 和 pack，把 .cicamod 交给作者去试。
- 画风包 mod：pack 的 parts 写 sprites 或 cgs，styles 声明这种画风，图只写在 styles 里（见 cicapack 的说明）。原卡已经有几种画风的，只声明新加的那种就行；原卡没声明过的，应用把卡原来的图列成第一种「原来的画风」，也可以自己在 styles 的第一个写上它的 id 和名字；关掉 mod 时这种画风和它的图一起拿掉。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `file-too-big` | error（投不了稿） | 减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。 |
| `mod-unreadable` | error（投不了稿） | mod 要是用 pack 打出来的 .cicamod：里面有 mod.json 和 files.json，指纹由 pack 计算。 |
| `mod-for-mismatch` | error（投不了稿） | mod.json 的 for 要和投稿时选的卡是同一个编号。 |
| `remote-code` | error（投不了稿） | 把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。 |
| `scripts-why-missing` | error（投不了稿） | 在投稿时的「脚本」一步，给发消息、调模型、联网各写一句为什么需要。 |
| `scripts-present` | info（审核时人会看） | 审核时会读代码，和写的理由对照：只做写明的事。 |
| `urls-inside` | info（审核时人会看） | 审核时会看这些网址；不需要的就删掉。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
