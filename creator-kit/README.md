# CicaTavern 创作者工具包

给想为 CicaTavern 创意工坊做东西的人：角色卡、带图的卡、卡片界面、游戏规则、插件、mod、预设、正则集、世界书、文风、界面配色、主题、状态栏外观、题材包。

这里有四样东西：

- **教程**：一步一步做出来，在自己的 CicaTavern 里试，再投稿。
- **资料库**：写卡要用到的知识：CicaTavern 实际怎么处理卡里的世界书、变量、模板、正则、脚本，内容怎么写，常见的坑。每篇对照应用代码核对过，跟着应用版本更新。
- **样板**：能直接导入的最小例子，复制一份改成自己的。
- **给 agent 的说明**：如果你用 Claude Code、Codex、Gemini 这类编程助手，把这个文件夹交给它，它会先读 [AGENTS.md](AGENTS.md)，照里面的规矩做。

要求：CicaTavern 3.0.0 或更新的版本（工坊、插件从 3.0.0 起才有）。

## 获取

- GitHub：`git clone https://github.com/CicaTavern-Workshop/creator-kit.git`，或者在 <https://github.com/CicaTavern-Workshop/creator-kit> 点「Code → Download ZIP」。
- 国内镜像：`git clone https://cnb.cool/cicatavern/workshop/creator-kit.git`，或者在 <https://cnb.cool/cicatavern/workshop/creator-kit> 下载压缩包。

检查和打包命令 `tools/cica-workshop.mjs` 在仓库里，装了 Node 18 或更新的版本就能跑。

## 从哪开始

- 第一次做：读 [00 开始之前](tutorial/00-开始之前.md)，再照 [01 第一张角色卡](tutorial/01-第一张角色卡.md) 做，15 分钟能做完。
- 想让 agent 做：读 [11 让你的 agent 来做](tutorial/11-让你的%20agent%20来做.md)。
- 想知道某样东西在 CicaTavern 里到底怎么运作（世界书怎么触发、EJS 什么时候执行、向导做的卡能不能改）：查 [资料库](knowledge/README.md)。
- 投稿前：读 [收录规则](RULES.md)。不合规矩的会被退回。
- 已经发了、想改或撤回：读 [10 投稿和更新](tutorial/10-投稿和更新.md) 的「改和撤回」。

## 教程

| 篇 | 讲什么 |
| --- | --- |
| [00 开始之前](tutorial/00-开始之前.md) | 工坊收什么、要准备什么、做东西的大致流程 |
| [01 第一张角色卡](tutorial/01-第一张角色卡.md) | 从样板改出一张卡，导入，开一段对话 |
| [02 带素材的卡（文件包）](tutorial/02-带素材的卡（文件包）.md) | 立绘、场景、CG、界面图怎么跟着卡走 |
| [03 卡片界面和状态栏](tutorial/03-卡片界面和状态栏.md) | 回复里的网页界面；代码只放一份；按名字取卡里的图 |
| [03a 三维和游戏画面](tutorial/03a-三维和游戏画面.md) | 和正文并排的三维场景、桌游、地图；点了才启动；模型跟着文件包走；画面里的动作写进剧情 |
| [04 游戏规则](tutorial/04-游戏规则.md) | 检定、背包、战斗、敌人图鉴写进卡里；敌人的图跟着文件包走 |
| [04a 模拟经营](tutorial/04a-模拟经营.md) | 一家店的场地、伙计、阵营、事件和结局写进卡里，程序算账，模型写故事 |
| [05 插件](tutorial/05-插件.md) | 不属于哪张卡、在所有对话里运行的小程序 |
| [06 给工坊里的卡做 mod](tutorial/06-给工坊里的卡做%20mod.md) | 加设定、开场、图，替换或关掉原卡的内容；从文件装 mod 试 |
| [07 预设、正则集、世界书、文风](tutorial/07-预设、正则集、世界书、文风.md) | 四种 SillyTavern 也认得的 JSON：怎么写、导到哪里试、怎么发 |
| [08 界面配色和状态栏外观](tutorial/08-界面配色和状态栏外观.md) | 应用的颜色、状态栏的样式和装饰图 |
| [08a 主题](tutorial/08a-主题.md) | 一整套样子：界面的颜色、材质、字体和背景，视觉小说的对话框、名牌和选项 |
| [09 题材包](tutorial/09-题材包.md) | 换掉游戏规则的叫法和设置，让别的题材读起来顺 |
| [10 投稿和更新](tutorial/10-投稿和更新.md) | 在应用里发布、填信息；发新版本、撤回、申诉、换设备 |
| [11 让你的 agent 来做](tutorial/11-让你的%20agent%20来做.md) | 把工具包交给编程助手，人只做三件事 |
| [12 扩展](tutorial/12-扩展.md) | 直接在应用页面里运行、能改应用本身的代码；4.0.1 起能投到工坊（每一版有人读完代码才上架），也可以自己发给人 |

## 资料库

[knowledge/](knowledge/README.md) 里每篇一个专题，开头写着「要点」，给 agent 读也给人读。

| 篇 | 讲什么 |
| --- | --- |
| [发给模型的内容怎么拼](knowledge/prompt-assembly.md) | 卡的字段、世界书、预设、聊天记录按什么顺序拼起来；固定前缀和每轮变的部分；预设「同酒馆」的条目怎么发 |
| [世界书](knowledge/worldbook.md) | 条目什么时候发出去、关键词怎么匹配、常驻放什么 |
| [宏](knowledge/macros.md) | `{{char}}`、`{{user}}`、`{{getvar}}` 这类宏有哪些、在哪展开 |
| [MVU 变量](knowledge/mvu.md) | 记数值的卡：初始变量、模型怎么更新、变量规则 |
| [EJS 模板](knowledge/ejs.md) | `<% %>` 在哪里、什么时候执行；分阶段、条件事件、只发生一次的事件 |
| [正则](knowledge/regex.md) | 卡的正则怎么写：只改显示、只改发给模型的、美化 |
| [状态栏](knowledge/status-bar.md) | 应用画的、卡自己的、插件的三种状态栏，各怎么做 |
| [酒馆助手脚本](knowledge/scripts.md) | 卡里的脚本在 CicaTavern 里在哪运行、能做什么；怎么读模型的思考、推理格式 |
| [创作向导做的卡](knowledge/forge-cards.md) | 向导做的卡里有什么、哪些能改、接着改和投稿要注意什么 |
| [卡的内容怎么写](knowledge/writing.md) | 角色设定、开场白、条目怎么写，程序查哪些套话 |
| [和 SillyTavern 的差别](knowledge/st-compat.md) | 同一张卡在两边有什么不同，怎么写两边都能玩 |

## 样板

| 文件夹 | 是什么 | 怎么导入 |
| --- | --- | --- |
| [templates/card-basic](templates/card-basic) | 一张普通的卡：描述、两个开场白、两条世界书 | 「导入角色卡、世界书或预设」选 `card.json` |
| [templates/card-mvu](templates/card-mvu) | 带变量的卡，看格式用：变量、清单、两端的状态栏、EJS 条目怎么写才能跑；玩法按自己的卡来定 | 「导入角色卡、世界书或预设」选 `card.json` |
| [templates/card-game-rules](templates/card-game-rules) | 带游戏规则的卡：检定、背包、战斗、两个开局技能、两种敌人 | 「导入角色卡、世界书或预设」选 `card.json` |
| [templates/card-frame-ui](templates/card-frame-ui) | 带卡片界面的卡：界面代码只放一份（`@frame-ui`），用 `CicaTavern.assetUrl` 显示卡包里的一张图 | 先 `pack`，「导入角色卡、世界书或预设」选打出来的 `.cicapack` |
| [templates/card-stage](templates/card-stage) | 带画面的卡：和正文并排的一间值班室，能拆信、点灯，不用引擎。布景和声音是附带文件，画面里的动作写进剧情（4.1.0 起） | 先 `pack`，「导入角色卡、世界书或预设」选打出来的 `.cicapack`，按「上灯塔」 |
| [templates/plugin-panel](templates/plugin-panel) | 一个插件：脚本加右栏面板，数这段对话聊了几回合 | 先 `pack`，设置 → 更多 → 插件 → 从文件安装… 选打出来的 `.json` |
| [templates/plugin-library](templates/plugin-library) | 一个插件：点一下装好一张卡、一本世界书、一个人设、一个预设，能改，也能整套收回 | 先 `pack`，设置 → 更多 → 插件 → 从文件安装… 选打出来的 `.json` |
| [templates/plugin-sim-board](templates/plugin-sim-board) | 一个插件：把模拟经营的盘面换成一页账本，能完整玩一天 | 先 `pack`，设置 → 更多 → 插件 → 从文件安装… 选打出来的 `.json`，开一张有模拟经营的卡 |
| [templates/plugin-prepare](templates/plugin-prepare) | 发送前等待资料模型，补充本轮参考（4.1.0 起，额外调用可能计费）。不是改写请求的短钩子，也不在后台跑 | `node tools/cica-workshop.mjs new plugin-prepare scene`，检查后打包，见[教程](tutorial/05-插件.md#prepare) |
| [templates/plugin-transport](templates/plugin-transport) | 一个插件：发给模型前给这一轮加一句要求，存下前去掉一个标签（请求钩子） | 先 `pack`，设置 → 更多 → 插件 → 从文件安装… 选打出来的 `.json` |
| [templates/plugin-recall](templates/plugin-recall) | 一个插件：这一轮提到了还没兑现的约定，就让模型先想起它（挑记忆，4.0.1 起） | 先 `pack`，设置 → 更多 → 插件 → 从文件安装… 选打出来的 `.json` |
| [templates/plugin-background](templates/plugin-background) | 一个插件：每 5 轮在后台把新的剧情记成一两句话，面板里列出来（后台任务，4.0.1 起） | 先 `pack`，设置 → 更多 → 插件 → 从文件安装… 选打出来的 `.json` |
| [templates/mod-basic](templates/mod-basic) | 给工坊里一张卡做的 mod：加一条设定、一个开场 | 先 `pack`，创意工坊 → 已安装 → 从文件装 mod… |
| [templates/preset](templates/preset) | 预设：一段系统提示词 | 设置 → 写作 → 预设 →「导入」 |
| [templates/regex](templates/regex) | 正则集：对白加粗 | 设置 → 写作 → 正则 →「导入」 |
| [templates/worldbook](templates/worldbook) | 世界书：一个关键词条目 | 「导入角色卡、世界书或预设」 |
| [templates/style](templates/style) | 文风：一段写作要求 | 设置 → 写作 → 文风 →「导入」 |
| [templates/palette](templates/palette) | 界面配色：浅色、深色各 12 个颜色 | 主题 → 我的配色 →「从文件读进来」 |
| [templates/theme](templates/theme) | 主题：界面加视觉小说，对话框带边框图 | 主题 → 我的主题 →「从文件读进来」 |
| [templates/look](templates/look) | 状态栏外观：一套样式 | 定制外观 → 外观库 →「从文件读进来」 |
| [templates/genre](templates/genre) | 题材包：改规则书的叫法 | 游戏规则… → 快速配置 → 题材包 →「从文件读进来…」 |
| [templates/extension-bubbles](templates/extension-bubbles) | 扩展：换掉消息气泡 | 先 `pack`，把 `.cicaext` 拖进窗口 |
| [templates/extension-tidy-send](templates/extension-tidy-send) | 扩展：发送前改文字，带菜单和自己的设置 | 先 `pack`，把 `.cicaext` 拖进窗口 |
| [templates/extension-dice](templates/extension-dice) | 扩展：斜杠命令和设置页 | 先 `pack`，把 `.cicaext` 拖进窗口 |

每个样板文件夹里都有一份 README，写着改哪里。[examples/extension-broken](examples/extension-broken) 是三个故意写坏的扩展，用来看应用怎么自救。

## 检查、打包和格式

- [tools/cica-workshop.mjs](tools/cica-workshop.mjs)：检查和打包命令，装了 Node 18 以上就能跑。`new`（复制样板）、`check`（检查，和应用投稿前、工坊审核用同一份代码）、`pack`（打成能导入、能投稿的文件）、`schema`、`version`。
- [spec/](spec/README.md)：每种作品的格式说明、上限和 JSON Schema；[spec/checks.md](spec/checks.md) 是检查结果的代码表。
- [api/](api/cicatavern.md)：卡片界面、脚本、插件能调用的接口：[CicaTavern 对象](api/cicatavern.md)（编辑器补全用的[类型声明](api/cicatavern.d.ts)）、[酒馆助手兼容](api/tavern-helper.md)、[EJS 模板的函数](api/ejs.md)。
- [skills/](skills/)：装进 Claude Code 或 Codex 的技能包，见 [教程 11](tutorial/11-让你的%20agent%20来做.md)。
- [mosaic/mosaic.html](mosaic/mosaic.html)：给 18+ 作品的图打码的网页，双击用浏览器打开就能用，不用安装、不联网。框出来、逐张看、导出，打出来的码合收录规则（不透明的方块）。用法见 [教程 02](tutorial/02-带素材的卡（文件包）.md) 的「18+ 的图先打码」。

## 其他

- [收录规则](RULES.md)：分级、打码、真人、授权、不收的东西、审核会看什么。
- [llms.txt](llms.txt)：全部文档的索引，给会读它的工具。
- 应用自带的帮助资料讲的是「怎么用」，教程里遇到时会链接过去。帮助资料在 CicaTavern 仓库的 [docs/help/features.md](https://github.com/Shikasar7/CicaTavern/blob/main/docs/help/features.md)，每一条标题后面有一个编号（比如 `{#card-ui-frames}`），在文件里搜这个编号就能找到。在应用里也可以打开「直连对话」，点输入框左边的问号图标，直接问。

## 以后会有

工具包分三期做。第一期（教程、规矩、样板）和第二期（检查和打包命令、格式说明和 Schema、接口参考、技能包）已经有了，00 到 11 的教程都写完了；第三期的「mod 从文件装」也已经在应用里（3.0.0 起）。

第三期还要做：

- 改了文件自动重新载入（开发模式）；
- agent 能看到卡片界面的报错和截图。

现在的限制：手写的 `.cicamod` 只能在本机试，投稿要在应用里「做成 mod…」（见 [06](tutorial/06-给工坊里的卡做%20mod.md)）。

## 授权

详见 [LICENSE.md](LICENSE.md)。

- 检查和打包命令（`tools/`）：[AGPL-3.0](tools/LICENSE)，和 CicaTavern 应用一样，因为它是用应用的代码打出来的。
- 样板（`templates/` 里的全部文件）：[MIT](templates/LICENSE)。
- 文档（教程、说明、规则、`spec/`、`api/`、`skills/`）：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)。可以转载、改写，要署名。

用工具和样板做出来的作品完全归你自己，不受这几个授权约束。
