---
title: 创作向导做的卡
summary: 向导做的卡里有什么、哪些能手改、和草稿的关系，怎么接着改和投稿
since: 3.0.0
checked: 4.0.0
help: [forge-start, forge-advanced, forge-bricks, forge-bricks-story, forge-stages-events, forge-status-bar, forge-polish, forge-save, forge-export-st, forge-front, card-check, card-check-bricks, card-edit, card-edit-talk, card-export, card-update-version, workshop-publish, forge-novel]
sources: [server/forge/write.mjs, server/forge/prompts.mjs, server/forge/configure.mjs, server/forge/bricks.mjs, server/forge/status.mjs, server/forge/creation.mjs, server/forge/st-export.mjs, server/forge/index.mjs, server/forge/check-model.mjs, server/workshop/checks.mjs, server/workshop/publish.mjs]
fingerprint: 8bd111f1c659
---

# 创作向导做的卡

左栏「创作角色卡」（下面叫向导）把作者的想法聊成方案，再按方案写出一张 SillyTavern V3 格式的卡。这篇写给拿到这样一张卡、要接着改或者拿去投稿的 agent：卡里每样东西是谁写的、怎么写的、哪些能动、哪些一动就坏，以及卡和向导草稿之间的关系。

## 要点

- **向导把几乎所有设定都写进卡自带的世界书**，`description` 只有两三行「谁是谁」，`personality`、`scenario`、`mes_example`、`system_prompt`、`post_history_instructions` 都是空的。要改人设，去改世界书条目。
- 条目名和包裹标签是程序定的（`世界设定`、`林小雨_性格调色盘`、`<character_palette character="林小雨">`……）。正文可以改，**条目名、标签、`@@if` 行、`<% %>` 分支、`[InitVar]` 和 `[mvu_update]` 这几条的名字别改**。
- 玩法积木（写前自查、随机事件、裁判表、世界动态、日程、关系网、路线与结局、建角页）的规则条目和正则是程序写的：只改里面属于这张卡的内容（要查的几条、名单、等级），**标签、`[RANDOM_EVENT_1]` 这类占位符、`cicatavern-` 开头的正则一律原样留着**。
- **草稿和卡是两份东西。** 向导里点「更新这张卡」会用草稿把卡的名字、描述、开场白、世界书、正则、状态栏等整套换回去。agent 改过的卡，作者不要再从向导点更新；向导会先问一句，点了确定 agent 的修改就没了。
- 拿卡：卡片「⋯」→「导出角色卡」→「JSON 文件」（或 PNG、「带上图片和设置…」）。改完导入，同名时选「更新这张卡」原地更新（对话、配图、名册都留着），选「另存为新卡」就是另一张卡，和草稿再无关系。
- 导出的文件是给 SillyTavern 用的样子：开了开场页的卡，`first_mes` 是 `<CoverPage/>` 加一句说明，真正的开场白都在 `alternate_greetings` 里；列表变量的初始值末尾带一个 `$__META_EXTENSIBLE__$`。这些都别删：开场页导回来程序会还原，列表的标记 CicaTavern 读变量时自己略过。
- 状态栏的样子在 `extensions.cicatavern.status_bar`，给 SillyTavern 的那份是 `cicatavern-status-bar` 正则里的一整页 HTML。**手改了 `status_bar`，SillyTavern 那份不会跟着变**：改完在「修改角色卡 → 状态栏」里调一下，程序会重写那份。
- 投稿前跑「检查这张卡」，没有「会出错」才能发。向导的卡带状态栏、MVU、建角页或开场页，或者你手加了自己画的经营盘面时，工坊检查会多一条 `scripts-present`（info，审核时人会看代码），不用改。
- 作者名是「默认人设的名字 + CicaTavern」，名字还是默认的「你」时只写 `CicaTavern`；用了别人卡的原文时只写作者自己的名字。
- 导到 SillyTavern：记录数值的卡要酒馆助手（MVU 和美化状态栏靠它），用了分阶段性格或条件事件的卡要「提示词模板」扩展（ST-Prompt-Template）。创作者备注里写着。
- 分工：从一个模糊的念头聊成一整张卡，向导最省事；按结构精确改条目、写卡片界面、写插件，交给 agent。作者自己小改，用「修改角色卡」里的「对话修改」和「检查这张卡」，这些改的是卡，不是草稿。

## 怎么认出向导做的卡

任意一条成立就是（`server/forge/st-export.mjs` 的 `madeHere` 也是这么认的）：

- `data.creator` 以 `CicaTavern` 结尾（`小明 + CicaTavern` 或 `CicaTavern`）；
- `data.extensions.tavern_helper.scripts` 里有一段 `id` 为 `6d1f4c2a-8e3b-4f5a-9c7d-c1ca7a7e5b01`、名字叫 `MVU` 的脚本（记录数值的卡才有）。

另外 `tags` 是 `["CicaTavern"]`，`creator_notes` 里有一句「由 CicaTavern「创作角色卡」生成。」。英文卡（写作语言是英文）对应的是 `Made with CicaTavern's card creator.`。用了别人卡的原文时这两样都没有，`creator` 也只写作者的名字。

认得出这一点有用：「检查这张卡」对向导的卡会多查几样（列表能不能加新项、事件只发生一次），导出时也只给向导的卡补列表的扩展标记。没有那段 MVU 脚本的卡只靠 `creator` 认，改它时别把结尾的 `CicaTavern` 去掉，除非作者要。

## 卡的字段：向导写了什么

照 `server/forge/write.mjs` 的 `cardJson`：

| 字段 | 内容 |
| --- | --- |
| `name` | 方案的卡名 |
| `description` | 最多 3 行：前两个核心角色各一行「名字：身份；与<user>：关系」，再一行「<user>：性别；身份」（性别没定就只写身份） |
| `personality`、`scenario`、`mes_example`、`system_prompt`、`post_history_instructions` | 空。对话示例要另写，见「检查这张卡 → 角色采访」（`#card-interview`） |
| `first_mes` | 第一段开场白；有建角页时是建角页的开头（见下） |
| `alternate_greetings` | 其余开场白；有建角页时是全部开场白 |
| `creator_notes` | 方案的简介，「由 CicaTavern「创作角色卡」生成。」，给玩家名时一句「主角名：……在 SillyTavern 里，把用户名（Persona）设成……」，用了 EJS 时一句要装提示词模板扩展，用了别人的卡时一段参考作品和声明 |
| `tags` | `["CicaTavern"]`；用了别人卡的原文时是 `[]` |
| `creator` | 见上 |
| `character_version` | `1.0` |
| `extensions.world` | 卡名 |
| `extensions.depth_prompt` | `{ prompt: '', depth: 4, role: 'system' }`（空的角色备注） |
| `extensions.regex_scripts` | 见下面「正则」 |
| `extensions.tavern_helper` | 记录数值时才有：一段 MVU 脚本（`import` jsdelivr 上的 MagVarUpdate），CicaTavern 不运行它，自带同样的功能 |
| `extensions.cicatavern` | `status_bar`（状态栏布局）、`cover`（开场页；可带 `choices` 开局选择：`[{ label: '江离', path: '故人.性别', options: ['女', '男'], who: '江离' }]`，最多 3 行、每行 2–4 项，第一项是默认，玩家在开场页上点的写进这个变量；`who` 写这是谁的性别，名册里另有「江离·男」这样的人时视觉小说的立绘、群聊气泡旁、状态栏和经营盘面的头像、CG 和特写跟着换）、`user_name`（这张卡给玩家起的名字）、`read_only`（只读变量的路径）、`game`（战斗与成长的规则）、`sim`（模拟经营，「玩法」里选了它才有）；保存后应用还会写进 `plots`、`default_plot`（剧本）。没有的项不写 |
| `character_book` | `{ name: 卡名, entries }`，见下 |

字段的完整格式见 [spec/card.md](../spec/card.md)。

## 世界书条目

条目由 `server/forge/prompts.mjs` 的 `planEntries` 按方案生成，同一份方案永远得到同样的条目；发送方式和位置由 `server/forge/configure.mjs` 按规则配，不问模型。中文卡的条目名（括号里是英文卡的）：

| 条目名 | 什么时候有 | 正文包在 | 怎么发 | 位置 |
| --- | --- | --- | --- | --- |
| `世界设定`（`World`） | 总有 | `<world_setting>` | 常驻 | 角色定义前 |
| `扮演准则`（`Roleplay rules`） | 方案有互动规则或特别要求 | `<roleplay_rules>` | 常驻 | 角色定义前 |
| `往事`（`Backstory`） | 方案有往事 | `<history>` | 常驻 | 角色定义前 |
| 地点名 | 地点有 2 个以上（只有 1 个就并进世界设定） | `<place name="…">` | 地点和势力条目合计不到 4 条时常驻，4 条起按关键词 | 角色定义前 |
| 势力名 | 势力有 2 个以上 | `<faction name="…">` | 同上 | 角色定义前 |
| `角色速览`（`Cast overview`） | 角色（核心加配角）有 5 个以上 | `<character_catalog>` | 常驻 | 角色定义后 |
| `名字_基础信息`（`_Profile`） | 每个核心角色 | `<character_basic character="名字">` | 核心角色不到 5 个时常驻，5 个起按关键词 | 角色定义后 |
| `名字_性格调色盘`（`_Personality`） | 每个核心角色 | `<character_palette character="名字">` | 只有 1 个核心角色时常驻，2 个起按关键词 | 角色定义后 |
| `名字_三面性`（`_Facets`） | 方案里这个角色 `facets` 为 true | `<character_facets character="名字">` | 同调色盘 | 角色定义后 |
| `名字_二次解释`（`_Clarifications`） | 每个核心角色 | `<character_notes character="名字">` | 同调色盘 | 深度 0，排在最后 |
| 配角名 | 每个配角 | `<npc name="…">` | 按关键词 | 角色定义后 |
| `事件_名字`（`Event_`） | 方案的事件有关键词或有效的数值条件 | `<event name="事件_名字">` | 按关键词；只有数值条件、没有关键词的常驻，靠 `@@if` 决定发不发 | 深度 0 |
| `[InitVar]请勿打开`（`[InitVar] do not open`） | 记录数值 | 无，YAML | 关着（`enabled: false`），开局时读入 | |
| `变量列表`（`Variables`） | 记录数值 | `<status_current_variable>` | 常驻 | 深度 0 |
| `[mvu_update]变量更新规则` | 记录数值 | 无，YAML | 常驻 | 深度 0 |
| `[mvu_update]变量输出格式` | 记录数值 | `<update_variable_rules>` | 常驻 | 深度 0 |
| 积木的规则条目 | 选了积木 | 见下面「玩法积木」 | 常驻（建角那条按关键词） | 深度 0 |

- 关键词是名字和别名，一个字的不要，最长 24 字。同一个角色的几条用同一组关键词。
- 「深度 0」在卡里写成 `position: after_char` 加 `extensions.position: 4`、`extensions.depth: 0`、`role: 0`（系统）。
- 每条都是 `use_regex: true`、`exclude_recursion: true`、`prevent_recursion: true`、`probability: 100`。
- 顺序（`insertion_order`）从 10 起，每一类（同一个角色的几条算一组）占一段十个号；二次解释排在所有条目后面，倒着排，第一个核心角色的离末尾最近。
- 从小说开始、用已有的世界书、穿书、以一张已有的卡为底做的卡，书（或原卡世界书）里其余的条目排在向导写的条目后面：「详细」原样带上，「精简」「标准」只带一部分、长的截短；穿书的每条前面多一行「【出自《书名》】」。

条目正文是写给模型看的设定，YAML 风格，每条只装一类信息。各类写什么、写多长见 [卡的内容怎么写](./writing.md)。世界书本身怎么触发、怎么排见 [./worldbook.md](./worldbook.md)。

## 状态记录的四条

记录数值的卡，这四条在向导里由程序写，不经模型（`write.mjs` 的 `stateContent`）。照一张记好感和银两的卡，它们长这样：

```yaml
# [InitVar]请勿打开
林小雨:
  好感度: 20
主角:
  银两: 5
已发生事件:
  - $__META_EXTENSIBLE__$
```

```yaml
# [mvu_update]变量更新规则
变量更新规则:
  林小雨:
    好感度:
      type: number
      range: 0~100
      check:
        - 帮忙+2
  主角:
    银两: 只读：故事里不会变，不要写进更新
  已发生事件:
    type: list
    check:
      - 事件条目里的事真正写进故事的那一轮，把事件名加进来；加过的不删
```

`变量列表` 的正文是 `<status_current_variable>\n{{format_message_variable::stat_data}}\n</status_current_variable>`。`变量输出格式` 让模型在每条回复末尾写 `<UpdateVariable>`，里面一段不超过 80 词的英文 `<Analysis>` 和一个 `<JSONPatch>` 数组，只用 `replace`、`add`、`remove`。

- 玩家自己的数值一律在 `主角.`（英文卡 `Protagonist.`）下面，不用玩家的名字、`<user>` 或 `{{user}}` 当键。
- 列表变量的初始值末尾都带 `$__META_EXTENSIBLE__$`，没有它 SillyTavern 的 MVU 不让往里加新项。
- 有事件、又记录数值时多一个 `已发生事件`（英文卡 `PastEvents`）列表，状态栏不显示。
- 「只读」的变量写在 `extensions.cicatavern.read_only` 里，规则里只写一句「只读」。

变量和 MVU 的一般写法见 [./mvu.md](./mvu.md)。

## 分阶段的性格和事件：EJS

方案里核心角色的性格随某个数值分阶段时，`性格调色盘` 和 `二次解释` 两条按阶段包成 EJS。向导写的时候正文用独占一行的「【阶段：阶段名】」分段，保存成卡时换成这样（`write.mjs` 的 `stagedText`）：

```
<character_palette character="林小雨">
所有阶段都一样的部分（底色等）

<%_ if (getvar("stat_data.林小雨.好感度", { defaults: 20 }) < 40) { _%>
「戒备」阶段的部分
<%_ } else { _%>
「依赖」阶段的部分
<%_ } _%>
</character_palette>
```

- `defaults` 是这个变量的初始值，变量还没有时按它算。方案要的是 2 到 4 个阶段（程序最多认 5 个），最后一个没有上限，写成 `else`。
- 用来分阶段的变量必须是记录着的数字；对不上时不分阶段，正文原样（「【阶段】」标记去掉）。

事件条目的第一行是 `@@if`，后面才是标签：

```
@@if getvar("stat_data.林小雨.好感度", { defaults: 20 }) >= 80 && !JSON.stringify(getvar("stat_data.已发生事件", { defaults: [] })).includes("\"告白\"")
<event name="事件_告白">
只发生一次：这件事真正写进故事的那一轮，在变量更新的 JSONPatch 里加上 { "op": "add", "path": "/已发生事件/-", "value": "告白" }，之后这一条就不再出现。前文已经写过这件事的，当作发生过的事，不再重演，也照样加上。
事件正文
</event>
```

- 条件最多三个，要同时满足；几个条件开局就全都满足的，程序不把它们当条件（这时只剩关键词，没有关键词的事件不写进卡）。
- 不记录数值的卡没有 `已发生事件`，事件开头只有一句「只发生一次：前文已经写过这件事，就把它当作发生过的事，不再重演。」。
- 以前做的记录数值的卡事件只靠这句话，「检查这张卡」会建议换成变量记录（`event-once`，tip）。

改这两类条目时，分支里的文字随便改，`<%_ … _%>` 这几行和 `@@if` 行原样留着，`@@if` 必须是第一行。语法见 [./ejs.md](./ejs.md)。在「打磨与头像 → 数值预览」里拖滑块能看到每个数值下实际发给模型的样子。

## 开场白

- 每段开场白在方案里有自己的起点；默认 2 段，最多 6 段。
- 记录数值、某段开场的开局数值和默认不同时，那一段末尾跟着整份初始状态：

  ```
  开场白正文

  <UpdateVariable>
  <initvar>
  林小雨:
    好感度: 60
  主角:
    银两: 5
  已发生事件:
    - $__META_EXTENSIBLE__$
  </initvar>
  </UpdateVariable>
  ```

  这一块对玩家和模型都藏着（下面的两条隐藏正则）。改开场白时连它一起留着，数值改了要和正文对得上。没有这一块的开场从 `[InitVar]` 开局。
- 有建角页（积木）时，`first_mes` 是「方案里的开场前一句话」，空一行再写 `<CreationPage/>`，由正则 `cicatavern-creation-page` 画成一张表；写好的开场白全在 `alternate_greetings` 里，给不填表的玩家用。玩家填完发出的消息以 `【建角】` 开头，触发条目 `[开局]建角`。

## 正则

`extensions.regex_scripts` 里向导写的（`placement: [2]` 是作用于回复，`[5]` 是作用于世界书）：

| `id` / 名字 | 做什么 | 什么时候有 |
| --- | --- | --- |
| `对模型隐藏变量更新` | 发给模型时去掉 `<UpdateVariable>`（只改提示词） | 记录数值 |
| `对玩家隐藏变量更新` | 显示时去掉 `<UpdateVariable>`（只改显示） | 记录数值 |
| `cicatavern-status-bar-hide` | 发给模型时去掉 `<StatusPlaceHolderImpl/>` | 美化状态栏 |
| `cicatavern-status-bar` | 显示时把 `<StatusPlaceHolderImpl/>` 换成整页 HTML 的状态栏（给 SillyTavern 用，CicaTavern 不用这条，自己画） | 美化状态栏 |
| `cicatavern-self-check-prompt`、`-display` | 藏起 `<self_check>`；对模型的那条 `minDepth: 4`，留最近两条回复当样子 | 写前自查 |
| `cicatavern-event-1`…`-4` | 把规则里的 `[RANDOM_EVENT_n]` 换成 `{{random::事一::事二::无::…}}`（`[5]`，只给模型） | 随机事件 |
| `cicatavern-event-echo-prompt`、`-display` | 去掉模型抄回来的 `<random_event_rules>` | 随机事件 |
| `cicatavern-judge-dice` | 把 `[JUDGE_DICE]` 换成 `{{roll:1d20}}` | 裁判表看骰子时 |
| `cicatavern-judge-prompt`、`-display`、`-hide` | 对模型藏起 `<judge>`；对玩家只留一行「〔判定：结果〕」 | 裁判表 |
| `cicatavern-world-move` | 把 `[WORLD_MOVE]` 换成抽哪件事的 `{{random}}` | 世界动态 |
| `cicatavern-creation-page`、`-hide` | 画建角页的表；对模型藏起 `<CreationPage/>` | 建角页 |

导出时（PNG、JSON、文件包）开了开场页的卡还会多两条 `cicatavern-cover`、`cicatavern-cover-hide`，导回来会自动去掉。随机事件的名单是 `{{random::}}` 里的那一串：「无」的个数是事件数乘以（多常发生 - 1），偶尔、常见、频繁分别约八轮、五轮、三轮一次。正则的一般写法见 [./regex.md](./regex.md)。

## 状态栏

```json
"cicatavern": {
  "status_bar": {
    "title": "",
    "fields": [
      { "path": "林小雨.好感度", "label": "好感", "show": "meter", "min": 0, "max": 100 },
      { "path": "主角.银两", "label": "银两", "show": "number" }
    ]
  },
  "read_only": ["主角.银两"]
}
```

- CicaTavern 照 `status_bar` 自己画状态栏，`cicatavern-status-bar` 那条正则只给 SillyTavern。
- 「格式」选「MVU 变量卡」（不美化）时没有 `status_bar` 和那两条状态栏正则，「检查这张卡」会给一条「有变量，但没有自己的状态栏」（tip），可以按变量排一个。
- 布局里还可能有 `theme`、`palette`、`skin`（定制外观）、`portrait`、`scene`、`phone`、`effect`、`layout`、`map`、分页的 `page`。改布局最稳的是在「修改角色卡 → 状态栏」里改，程序会同时重写 SillyTavern 那份。字段和显示方式见 [./status-bar.md](./status-bar.md)。

## 玩法积木

积木在「卡的设定 → 高级选项」里选。程序写架子，模型只填这张卡的内容（`server/forge/bricks.mjs`）。规则条目都是常驻、深度 0：

| 积木 | 条目名 | 规则标签 | 占位符 / 回复里的块 | 程序加的变量 |
| --- | --- | --- | --- | --- |
| 写前自查 | `[每轮]写前自查` | `<self_check_rules>` | 回复开头的 `<self_check>` | 无 |
| 随机事件 | `[每轮]随机事件` | `<random_event_rules>` | `[RANDOM_EVENT_1]` 起，一组一个 | 无 |
| 裁判表 | `[规则]裁判表` | `<judge_rules>` | `[JUDGE_DICE]`、回复开头的 `<judge>` | `主角.<比的东西>` |
| 世界动态 | `[每轮]世界动向` | `<world_move_rules>` | `[WORLD_MOVE]` | `世界.<事的名字>` |
| 日程 | `[规则]日程` | `<schedule_rules>` | 无 | `世界.第几天`、`世界.时段` |
| 关系网 | `[规则]关系网` | `<relation_rules>` | 无 | `关系.甲和乙` |
| 路线与结局 | `[规则]路线与结局` | `<route_rules>` | 结局那条回复末尾的「〔结局：路线名〕」 | `路线.当前`、`路线.进度`（不显示） |
| 建角页 | `[开局]建角` | `<creation_rules>` | 开场白里的 `<CreationPage/>`，关键词 `【建角】` | 表上每一项一个 |
| 背包和册子 | 无单独条目 | 无 | 无 | `主角.背包` 这类 `book` 变量 |

英文卡的条目名是 `[Each turn] Self-check`、`[Each turn] Random events`、`[Rule] Judge table`、`[Each turn] World moves`、`[Rule] Schedule`、`[Rule] Bonds`、`[Rule] Routes and endings`、`[Opening] Character sheet`。

规则的文字是实测调出来的（比如裁判表的等级带序号，是因为模型照没有序号的表数差距常常数错），不要顺手重写。这些可以改：

- 写前自查「要查的」那几条；
- 随机事件的名单（正则 `cicatavern-event-n` 的 `{{random::}}` 里）和多常发生；
- 裁判表的等级、已知等级、差距对应的结果（等级要带序号，从 1 排到底，已知等级和结果跟着对上）；
- 世界动态每件事第一步以后的步骤和多常动（不改名、不加新的事、不改第一步：名字连着变量和抽取，第一步是变量的初始值）；
- 日程、关系网、路线的内容文字；
- 建角页单选项的选项、每一项的说明、分点数的总点数（项的名字和种类连着变量，别改）。

「检查这张卡」认积木靠的就是这些标签和占位符：规则条目里的标签被删掉，或者 `cicatavern-` 开头的正则被改得不起作用，积木就坏了，检查会报「抽不出来」「一直留在历史里」「玩家会看到」这类问题（见 `#card-check-bricks`）。「检查这张卡」里模型给的建议要是动了这些，会标成不能采用，agent 手改时也照这个标准。已有的卡想加写前自查、随机事件、裁判表，用「检查这张卡 → 加玩法积木」（`#card-brick-add`），不用自己写。

## 角色名册、头像和配图

这些不在卡的 JSON 里，在应用的配图设置里：

- 保存时，方案里写了外貌标签的角色建进「角色名册」（名字、别名、男女、长相、衣着、要换的几套衣服）；方案的画风写进卡的配图画风（卡已经设了画风的不改）。
- PNG 和 JSON 都不带名册、立绘、场景图；要带用「带上图片和设置…」导出（`#card-export-pack`）。4.0.0 起，勾了立绘时，自己加的表情和动作、每套衣服的表情也一起带；旧版应用导入时跳过这些。
- 在向导里「更新这张卡」时，名册里新的角色加进去，已有的人在配图里改过的长相、音色、LoRA 不覆盖。

## 哪些能手改，哪些别动

| 东西 | 能不能手改 | 要留意 |
| --- | --- | --- |
| 世界设定、扮演准则、往事、地点、势力、角色各条、配角、事件的正文 | 能 | 条目名和外面那层标签留着；名字改了，别的条目、变量路径、事件条件里的同一个名字一起改 |
| 分阶段条目 | 能改分支里的字 | `<%_ if … _%>` 这几行原样 |
| 事件条目 | 能改正文 | 第一行 `@@if` 原样；不记数值的卡的「只发生一次」那句留着 |
| 关键词、常驻 / 关键词 | 能 | 至少两个字；人物、地点、物品用关键词，规则常驻 |
| `[InitVar]请勿打开` | 能，要会 YAML | 条目名里的 `InitVar` 是应用认初始变量的记号；列表末尾的 `$__META_EXTENSIBLE__$` 留着 |
| `[mvu_update]` 两条 | 能 | 加了变量就同时加进初始变量、更新规则和状态栏；路径对不上「检查这张卡」会报 |
| 开场白 | 能 | 末尾的 `<UpdateVariable><initvar>` 块留着；建角页的 `<CreationPage/>` 留着 |
| 积木的规则条目 | 只改内容 | 见上一节 |
| `cicatavern-` 开头的正则、两条隐藏变量更新的正则 | 别动 | 名单除外（`cicatavern-event-n`、`cicatavern-world-move` 的替换内容） |
| `extensions.cicatavern.status_bar` | 在应用里改 | 手改不会更新 SillyTavern 那份 |
| `extensions.tavern_helper` 的 MVU 脚本 | 别动 | 删了 SillyTavern 里变量不更新 |
| `description` | 能 | 「<user>：女性；……」这一行是向导写的，向导里改了玩家性别会只换这一行开头 |

## 草稿和卡的关系

向导的草稿（方案、写好的条目和开场白、门面设置）和保存出来的卡是两份。

- 「保存为角色卡」第一次存出一张卡，之后按钮变成「更新这张卡」：原地更新，已有的对话都保留。
- 更新时，卡上这些会换成草稿里的：名字、描述、性格、场景、开场白（含备选）、对话示例、系统提示、每轮都要遵守、创作者备注、作者、标签、自带世界书、正则、角色备注、状态栏、玩家名（`server/forge/index.mjs` 的 `WRITTEN`），还有开场页、只读变量、卡里的酒馆助手脚本（只剩向导写的 MVU）。头像也换成草稿的。战斗与成长的规则换成方案里的，玩出来的敌人图鉴留着；模拟经营也换成方案里的。
- 留着不动的：配图设置和名册里已有的人、挂载的世界书、分组和归档、在别处另加的剧本、「关掉脚本」的开关、建角页选项的图、经营规则里手加、向导自己不写的项（数值表 `sim.tune`、`sim.plugins`、4.0.0 起的经营盘面 `sim.board`）；在「修改角色卡」里给状态栏穿的定制外观（草稿自己没有外观时）。
- 手加的远程素材包（`asset_manifest_url`、`asset_pack`）不在草稿里，更新后就没了，要重新写进卡。
- **所以在「修改角色卡」「对话修改」「检查这张卡」里改的，或者 agent 改完导回来的，都会被换回草稿的样子。** 包括「角色采访」写的对话示例（草稿里 `mes_example` 是空的）。
- 保存后卡在别处改过（文字或头像），点「更新这张卡」会先问；取消就不更新，确定才覆盖，被换下的头像收进「旧图」。

给作者的建议，交接时照这个说：

- 先在向导里做到满意、保存，再交给 agent。交出去以后，**这张卡以卡为准**，作者不要再从向导点「更新这张卡」。
- 之后想让向导大改（重写方案、加角色），在向导里改好、更新，再把 agent 的改动重新做一遍；或者另存一张新卡。
- 小改直接在卡上改：「修改角色卡」手改、右边的「对话修改」说一句就改、「检查这张卡」查错。这些都改卡，不碰草稿。

## agent 怎么拿到卡、改完怎么交回

1. 作者导出：卡片「⋯」→「导出角色卡」→「JSON 文件」最好改；「PNG 图片」里也是同一份；要连图一起，用「带上图片和设置…」导出 zip（`#card-export`、`#card-export-pack`）。
2. 读 JSON 时留意它已经是给 SillyTavern 的样子：
   - 开了开场页且没取消「导出到 SillyTavern 时带上开场页」的，`first_mes` 是 `<CoverPage/>` 和一句说明，开场白全在 `alternate_greetings`，正则多了 `cicatavern-cover` 两条。改开场白就改 `alternate_greetings`，`first_mes` 别动。
   - 列表变量多了 `$__META_EXTENSIBLE__$`，留着。
3. 改完让作者导入：左栏「导入角色卡、世界书或预设」。名字和已有的卡相同时会问（`#card-update-version`）：
   - 「更新这张卡」：原地更新，对话、配图、名册、分组都留着，卡自带的世界书换成文件里的。开场页的卡会还原成原来的开场白。草稿还连着这张卡，所以上面那条「别再从向导更新」照样要说。
   - 「另存为新卡」：一张新卡，和草稿没有关系，向导更新的是旧的那张。
   - 带战斗与成长规则（`game`）或模拟经营（`sim`，包括 4.0.0 起的 `board.replace`）的卡，重新导入时不管选哪个，都沿用应用里的旧规则；要试新规则，先删旧卡再导入（见 [AGENTS.md](../AGENTS.md) 的格式速查）。例外是用「带上图片和设置…」导出、勾了「游戏规则设置」的 zip：导入后用的是包里 `cicatavern-pack.json` 的 `rules` 和 `sim`，要改就改那里，只改卡文件里的不起作用。
4. 导入后打开「检查这张卡」，把「会出错」的修完；进行中的对话要在「修改角色卡」顶上点「应用到当前对话」，或者在「设置 → 更多」里重建当前对话的前缀，才用上新的固定前缀（`#card-edit-prefix`）。

## 投稿到工坊

照 [tutorial/10](../tutorial/10-投稿和更新.md) 投。向导的卡多出来的几处：

- **检查**：投稿第一步跑的是「检查这张卡」的程序检查，有 error 不让发。向导刚做好的卡通常没有问题；agent 手改过的，常见的是 `template-syntax`（EJS 改坏）、`initvar-broken`（YAML 改坏）、`draw-missing`（随机事件的正则改坏）。
- **工坊的文件检查**（和 `node tools/cica-workshop.mjs check` 同一套，见 [spec/checks.md](../spec/checks.md)）：带状态栏、MVU、建角页或开场页的卡，和手加了经营盘面的卡（4.0.0 起），有一条 `scripts-present`（info），写着「带脚本：几段」，审核时人会读代码。向导写的这些代码不发消息、不调模型、不联网，「脚本」一步不用写理由。MVU 从 jsdelivr 加载，按库名认，不算「从网上加载代码」。纯文本卡没有这一条。`worldbook-template` 只查单独投的世界书，卡里的 EJS 不报它。
- **模拟经营**：手改过 `sim.tune` 时先看检查结果。认不出的名字或写错格式的值会用默认值，超过范围的数会按最接近的上限或下限算。可用的名字和范围见 [经营数值表](../spec/sim-tune.md)。
- **预览图**：一个作品最多放 12 张。可以一次选多张，再逐张裁切、调顺序。旧版只显示前 6 张，建议先放最能说明玩法的图。
- **作者**：卡里的 `creator` 是「默认人设的名字 + CicaTavern」，名字取「设置 → 写作 → 你的角色」里默认人设的；工坊显示的作者是投稿的账号，两者不必一样。
- **分级**：向导不定分级，投稿时作者自己选，按 [RULES.md](../RULES.md) 第一节。向导能写成人向内容，标准由作者负责。
- **来源**：从小说开始、穿书做的卡是同人，要原作允许才公开发布；以别人的卡为底做的衍生卡，公开发布前先问过原作者；用了别人卡的原文的，卡的简介末尾已经写着参考作品和声明，「来源」照实填。
- **以后更新**：作者在工坊发新版本，卡要先在本机改好。agent 改完导回（选更新），再从卡的「⋯」→「发布到工坊…」发新版本，版本号要变大（`#workshop-update-withdraw`）。
- 别人想给这张卡做 mod，要卡的许可写「可以改编」并接受 mod，见 [tutorial/06](../tutorial/06-给工坊里的卡做%20mod.md)。

## 向导和 agent 怎么分工

| 交给向导 | 交给 agent |
| --- | --- |
| 从一句话、一份写好的人设、一本小说、几本书聊成整张卡（人设可以整段贴，4.0.0 起一次最多 3 万字，以前只读前 4000 字） | 按结构精确改某几条、批量改名、合并拆分条目 |
| 出三版方案挑、按意见改方案 | 写卡片界面（`@frame-ui`）、自己画的状态栏、卡脚本 |
| 状态栏的变量、主题、开场页、立绘、动效（不用写代码） | 写插件、mod、文件包，跑工具包的 `check` 和 `pack` |
| 套话检查、按意见重写某一段、画头像 | 在卡里加向导没有的玩法（自己的 MVU 结构、复杂的 EJS） |

作者自己接着改：「修改角色卡」右边的「对话修改」（`#card-edit-talk`）说一句就改，改前改后对照着采用；「检查这张卡」（`#card-check`）程序查格式不花钱，「让模型再看看」查玩法、省上下文、美化和文笔；「角色采访」补对话示例；「试玩体检」（在「检查这张卡」窗口里）让模型先替你玩几回合。

## 常见错误

- **改完让作者在向导里点「更新这张卡」。** 卡被换回草稿，agent 的修改全没了。交接时写明：以后别从向导更新，小改用「修改角色卡」。
- **导入时选了「另存为新卡」，又让作者在向导里更新。** 向导更新的是旧卡，新卡不变，两张卡越来越不一样。要么选「更新这张卡」，要么以后只用新卡。
- **把 `first_mes` 里的 `<CoverPage/>` 换成了开场白。** 导回来程序认不出这是开场页的卡，开场白和开场页都乱了。改 `alternate_greetings`。
- **改人设去改 `description`。** 描述只有两三行，人设在世界书的 `_基础信息`、`_性格调色盘`、`_二次解释` 里；只改描述，模型读到的还是旧的那几条，前后矛盾。
- **改了角色名，只改了一处。** 条目名、`character="…"`、关键词、变量路径（`林小雨.好感度`）、`@@if` 里的 `stat_data.林小雨.好感度`、状态栏的 `path` 都要一起改，不然变量和事件对不上。
- **把分阶段条目的 `<%_ … _%>` 删掉或改了半行。** 模板读不出来，`template-syntax` 报错、投不了稿。只改分支里的字。
- **在 `@@if` 前面加了一行说明。** `@@if` 不在第一行就不算条件，事件开局就一直发。
- **删掉开场白末尾的 `<UpdateVariable><initvar>` 块。** 那一段开场的开局数值变回默认，和正文对不上。
- **重写积木规则时删了标签或占位符。** 检查认不出积木，`[RANDOM_EVENT_1]` 原样发给模型，或者自查块露给玩家。只改内容。
- **手改 `status_bar` 加了一项。** CicaTavern 里显示了，SillyTavern 里那份没有；初始变量里没有这一项时还会报 `status-path-missing`。在「修改角色卡 → 状态栏」里加，并在初始变量和更新规则里加上这个变量。
- **删了 MVU 脚本或列表的 `$__META_EXTENSIBLE__$`，觉得 CicaTavern 里没用。** 在 CicaTavern 里确实不用，导到 SillyTavern 变量就不更新、列表加不了新项。
- **把 `creator` 改成别的。** 卡里没有向导那段 MVU 脚本时，应用就不再认它是向导做的卡，「检查这张卡」少查几样，导出也不再补列表标记（脚本还在就照样认得）。要改作者名，保留结尾的 `CicaTavern`，或者告诉作者这个影响。

## 在 SillyTavern 里

- 导出用「导出 PNG」或「导出角色卡 → PNG / JSON」，都是 V3 格式，SillyTavern 直接导入（`#forge-export-st`）。
- 记录数值的卡带一段 MVU 脚本和状态栏正则：要装酒馆助手，MVU 才更新变量、状态栏才显示成面板。开场页、建角页的表也要酒馆助手才显示；没装时开场页那条消息左右切换就能选开场白。
- 用了 EJS（分阶段的性格、按数值触发或只发生一次的事件）的卡，要装「提示词模板」扩展（ST-Prompt-Template），否则这几条原样发出去。创作者备注里写着这句。
- 随机事件、裁判表的骰子、世界动态靠正则把占位符换成 `{{random::}}`、`{{roll:1d20}}`，SillyTavern 自带这两个宏。
- 只读变量在 SillyTavern 里只靠规则里那句话约束，不会被改回去。战斗与成长的规则（`extensions.cicatavern.game`）、模拟经营（`extensions.cicatavern.sim`）、`status_bar`、开场页数据是 CicaTavern 自己的，SillyTavern 不读。
- 卡里称呼玩家写的是 `<user>`；给这张卡另起了名字的，创作者备注里写着把用户名设成什么。
- 别的差别见 [./st-compat.md](./st-compat.md)。

## 相关

- [卡的内容怎么写](./writing.md)：向导的写卡标准和套话清单
- [./worldbook.md](./worldbook.md)、[./ejs.md](./ejs.md)、[./mvu.md](./mvu.md)、[./regex.md](./regex.md)、[./status-bar.md](./status-bar.md)、[./macros.md](./macros.md)、[./prompt-assembly.md](./prompt-assembly.md)、[./st-compat.md](./st-compat.md)
- 工具包：[AGENTS.md](../AGENTS.md)、[spec/card.md](../spec/card.md)、[spec/checks.md](../spec/checks.md)、[tutorial/10 投稿和更新](../tutorial/10-投稿和更新.md)、[tutorial/06 给工坊里的卡做 mod](../tutorial/06-给工坊里的卡做%20mod.md)、[tutorial/11 让你的 agent 来做](../tutorial/11-让你的%20agent%20来做.md)、[RULES.md](../RULES.md)
- 帮助资料（CicaTavern 仓库 `docs/help/features.md`，搜 `{#编号}`）：`#forge-start`、`#forge-advanced`、`#forge-bricks`、`#forge-bricks-story`、`#forge-stages-events`、`#forge-status-bar`、`#forge-polish`、`#forge-save`、`#forge-export-st`、`#forge-front`、`#card-check`、`#card-check-bricks`、`#card-brick-add`、`#card-interview`、`#card-edit`、`#card-edit-talk`、`#card-edit-prefix`、`#card-export`、`#card-export-pack`、`#card-update-version`、`#workshop-publish`、`#forge-novel`、`#workshop-update-withdraw`
