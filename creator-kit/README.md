# CicaTavern 创作者工具包

给想为 CicaTavern 创意工坊做东西的人：角色卡、带图的卡、卡片界面、插件。

这里有三样东西：

- **教程**：一步一步做出来，在自己的 CicaTavern 里试，再投稿。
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
- 投稿前：读 [收录规则](RULES.md)。不合规矩的会被退回。

## 教程

| 篇 | 讲什么 |
| --- | --- |
| [00 开始之前](tutorial/00-开始之前.md) | 工坊收什么、要准备什么、做东西的大致流程 |
| [01 第一张角色卡](tutorial/01-第一张角色卡.md) | 从样板改出一张卡，导入，开一段对话 |
| [02 带素材的卡（文件包）](tutorial/02-带素材的卡（文件包）.md) | 立绘、场景、CG、界面图怎么跟着卡走 |
| [03 卡片界面和状态栏](tutorial/03-卡片界面和状态栏.md) | 回复里的网页界面；代码只放一份；按名字取卡里的图 |
| [05 插件](tutorial/05-插件.md) | 不属于哪张卡、在所有对话里运行的小程序 |
| [10 投稿和更新](tutorial/10-投稿和更新.md) | 在应用里发布、填信息、发新版本 |
| [11 让你的 agent 来做](tutorial/11-让你的%20agent%20来做.md) | 把工具包交给编程助手，人只做三件事 |

04（游戏规则）、06（mod）、07（预设、正则集、世界书、文风）、08（界面配色和状态栏外观）、09（题材包）以后补；这几种现在已经有样板和格式说明（下面两节）。

## 样板

| 文件夹 | 是什么 | 怎么导入 |
| --- | --- | --- |
| [templates/card-basic](templates/card-basic) | 一张普通的卡：描述、两个开场白、两条世界书 | 「导入角色卡、世界书或预设」选 `card.json` |
| [templates/card-frame-ui](templates/card-frame-ui) | 带卡片界面的卡：界面代码只放一份（`@frame-ui`），用 `CicaTavern.assetUrl` 显示卡包里的一张图 | 先 `pack`，「导入角色卡、世界书或预设」选打出来的 `.cicapack` |
| [templates/plugin-panel](templates/plugin-panel) | 一个插件：脚本加右栏面板，数这段对话聊了几回合 | 先 `pack`，设置 → 更多 → 插件 → 从文件安装… 选打出来的 `.json` |
| [templates/mod-basic](templates/mod-basic) | 给工坊里一张卡做的 mod：加一条设定、一个开场 | 先 `pack`，创意工坊 → 已安装 → 从文件装 mod… |
| [templates/preset](templates/preset) | 预设：一段系统提示词 | 设置 → 写作 → 预设 →「导入」 |
| [templates/regex](templates/regex) | 正则集：对白加粗 | 设置 → 写作 → 正则 →「导入」 |
| [templates/worldbook](templates/worldbook) | 世界书：一个关键词条目 | 「导入角色卡、世界书或预设」 |
| [templates/style](templates/style) | 文风：一段写作要求 | 设置 → 写作 → 文风 →「导入」 |
| [templates/palette](templates/palette) | 界面配色：浅色、深色各 12 个颜色 | 主题 → 我的配色 →「从文件读进来」 |
| [templates/look](templates/look) | 状态栏外观：一套样式 | 定制外观 → 外观库 →「从文件读进来」 |
| [templates/genre](templates/genre) | 题材包：改规则书的叫法 | 游戏规则… → 快速配置 → 题材包 →「从文件读进来…」 |

每个样板文件夹里都有一份 README，写着改哪里。

## 检查、打包和格式

- [tools/cica-workshop.mjs](tools/cica-workshop.mjs)：检查和打包命令，装了 Node 18 以上就能跑。`new`（复制样板）、`check`（检查，和应用投稿前、工坊审核用同一份代码）、`pack`（打成能导入、能投稿的文件）、`schema`、`version`。
- [spec/](spec/README.md)：每种作品的格式说明、上限和 JSON Schema；[spec/checks.md](spec/checks.md) 是检查结果的代码表。
- [api/](api/cicatavern.md)：卡片界面、脚本、插件能调用的接口：[CicaTavern 对象](api/cicatavern.md)、[酒馆助手兼容](api/tavern-helper.md)。
- [skills/](skills/)：装进 Claude Code 或 Codex 的技能包，见 [教程 11](tutorial/11-让你的%20agent%20来做.md)。

## 其他

- [收录规则](RULES.md)：分级、打码、真人、授权、不收的东西、审核会看什么。
- [llms.txt](llms.txt)：全部文档的索引，给会读它的工具。
- 应用自带的帮助资料讲的是「怎么用」，教程里遇到时会链接过去。帮助资料在 CicaTavern 仓库的 [docs/help/features.md](https://github.com/Shikasar7/CicaTavern/blob/main/docs/help/features.md)，每一条标题后面有一个编号（比如 `{#card-ui-frames}`），在文件里搜这个编号就能找到。在应用里也可以打开「直连对话」，点输入框左边的问号图标，直接问。

## 以后会有

工具包分三期做。第一期（教程、规矩、样板）和第二期（检查和打包命令、格式说明和 Schema、接口参考、技能包）已经有了；第三期的「mod 从文件装」也已经在应用里（3.0.0 起）。

- 还没写的教程：04（游戏规则）、06（mod）、07（预设、正则集、世界书、文风）、08（界面配色和状态栏外观）、09（题材包）。在那之前看样板的 README 和 `spec/`。
- 第三期还要做：改了文件自动重新载入、agent 能看到界面的报错和截图。

## 授权

详见 [LICENSE.md](LICENSE.md)。

- 检查和打包命令（`tools/`）：[AGPL-3.0](tools/LICENSE)，和 CicaTavern 应用一样，因为它是用应用的代码打出来的。
- 样板（`templates/` 里的全部文件）：[MIT](templates/LICENSE)。
- 文档（教程、说明、规则、`spec/`、`api/`、`skills/`）：[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)。可以转载、改写，要署名。

用工具和样板做出来的作品完全归你自己，不受这几个授权约束。
