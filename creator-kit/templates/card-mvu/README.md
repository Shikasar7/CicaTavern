# 样板：card-mvu（带变量的卡，看格式用）

一张能跑的小卡，演示变量、清单、状态栏和 EJS 条目**怎么写才对**。内容是为了演示凑的：旧书店、好感、三段态度、四分之一的几率，都不是推荐做法。

**先想好你的卡怎么玩，再来这里对格式。** 可以复制它当骨架，把里面的变量、条目和文字全换掉；也可以从 `card-basic` 开始，只把要用的写法搬过去。

## 照着写的（格式，错了就不工作）

| 要做的 | 看 `card.json` 的哪里 | 讲解 |
| --- | --- | --- |
| 开局的变量 | 世界书条目「[InitVar]初始变量」；开场白想要自己的开局，末尾写 `<initvar>`，**要写全** | [mvu.md](../../knowledge/mvu.md) |
| 模型每轮改变量 | 条目「[mvu_update]变量更新规则」里的块格式；条目「现在的变量」把当前值发给它 | 同上 |
| 值不越界、缺了有默认 | `extensions.tavern_helper.scripts` 里的「变量结构」 | 同上 |
| 能增能减的清单 | `借出`：一样东西一个键，`add` 加、`remove` 删 | 同上 |
| 每轮按变量算出来的条目 | 三条 EJS 条目：常驻、`position: 4`、`depth: 0` | [ejs.md](../../knowledge/ejs.md) |
| CicaTavern 里的状态栏 | `extensions.cicatavern.status_bar` | [status-bar.md](../../knowledge/status-bar.md) |
| SillyTavern 里的状态栏 | 编号 `cicatavern-status-bar`、`cicatavern-status-bar-hide` 的两条正则 | 同上 |
| SillyTavern 里世界书能挂上 | `extensions.world`，和 `character_book.name` 一字不差；少了它，那边变量和 EJS 全不生效 | [st-compat.md](../../knowledge/st-compat.md) |
| SillyTavern 用的变量框架 | 名叫「MVU」的脚本，地址照抄；CicaTavern 自带，不运行它 | [st-compat.md](../../knowledge/st-compat.md) |

- 变量名在这些地方要一字不差：初始变量、每个 `<initvar>`、更新规则、变量结构、EJS 条目、`status_bar` 的 `path`、SillyTavern 那份状态栏。
- `借出` 能加新键是「变量结构」里的 `z.record` 说了算。去掉「变量结构」脚本的话，要在初始变量和每个开场的 `借出` 里都写上 `"$meta": { "extensible": true }`，不然 SillyTavern 的 MVU 不让往里加。

## 别照搬的（设计，由你的卡决定）

记哪些变量、要不要好感、分几段、段与段怎么分、几率多大、随机什么、有几个开场、条目怎么拆、状态栏长什么样。不需要的整块删掉，样板里有不等于你的卡要有。

样板没演示、但应用做得到的，举几个，不是清单：

- **变量不必是数值**：谁知道什么、谁站在哪边、东西在谁手里、说过哪句谎，都能记，都能让条目跟着变。
- **变化不必按好感分段**：可以按地点、时辰、季节、线索齐没齐、两个变量合起来看；可以来回变，也可以一旦发生就回不去。
- **模型不知道的先别告诉它**：谜底放进 EJS 条目，条件到了才发（[ejs.md](../../knowledge/ejs.md)）。
- **随机可以有记性**：几率跟着变量涨，抽过的记进列表不再抽，不同地点抽不同的一组。
- **要算准的交给代码**：结算、连锁反应、到点触发，写成后台脚本，不靠模型算（[scripts.md](../../knowledge/scripts.md)）。
- **界面可以是玩法的一部分**：地图、信件、账本、小游戏做成卡片界面（[教程 03](../../tutorial/03-卡片界面和状态栏.md)）；要检定、背包、战斗就用游戏规则（[教程 04](../../tutorial/04-游戏规则.md)）。
- **不同的开场可以是不同的故事**：换身份、换时间、换立场，不只是换几个开局的数。

## 检查和导入

- 在工具包根目录 `node tools/cica-workshop.mjs check templates/card-mvu --json`（换成你的文件夹）。`scripts-present` 是提示，不用改。
- 两边都直接导入 `card.json`。SillyTavern 要装酒馆助手和提示词模板扩展，第一次打开卡会依次问要不要启用正则、启用脚本、导入世界书，都点「是」。
- 在 SillyTavern 1.18.0（酒馆助手 4.12.1、提示词模板 1.17.10.1）里实测过：两个开场、变量更新和钳值、分段、到期提醒、状态栏都正常。
- 要 CicaTavern 3.0.0 起。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的卡归你自己。
