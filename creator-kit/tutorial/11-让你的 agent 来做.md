# 11 让你的 agent 来做

Claude Code、Codex、Gemini CLI 这类编程助手（下面叫 agent）能替你写卡、写界面、写插件。这个工具包就是给它们准备的：里面的 [AGENTS.md](../AGENTS.md) 写着规矩和工作流，agent 读了就知道怎么做、什么不能做。

你要做的只有三件事：**说清楚要什么、导入试玩、自己投稿。**

## 做出来

### 1. 把工具包交给 agent

把整个工具包文件夹放在 agent 能读到的地方：

- 下载或克隆工具包（`git clone https://github.com/CicaTavern-Workshop/creator-kit.git`；打不开 GitHub 用国内镜像 `git clone https://cnb.cool/cicatavern/workshop/creator-kit.git`），在这个文件夹里打开 agent；
- 或者把它复制进你自己的项目文件夹里。

agent 一般会自己先读 `AGENTS.md`（Claude Code 读 `CLAUDE.md`，Gemini CLI 读 `GEMINI.md`，这两个文件都只有一句话：去读 `AGENTS.md`）。没读的话，开场时让它读。

### 2. 跟它说要什么

可以直接贴这段开场话，把括号里的换成你的：

```
先读这个文件夹里的 AGENTS.md，照里面的规矩和工作流做。

我想做：（一个在右栏显示金币的插件，卡里的金币叫「金币」 / 一张古风茶馆的角色卡 / ……）
分级：（全年龄 / 15+ / 18+）
要不要卡片界面、脚本或游戏规则：（……）
我的 CicaTavern 版本：（比如 3.0.0）

做完告诉我：文件在哪、怎么导入、用到了哪些要写理由的能力，还有哪些地方要我自己看。
```

AGENTS.md 里要 agent 先问你四件事（做哪种、分级、要不要界面和脚本、版本），你在开场话里写清楚了，它就不用再问。

### 3. 它会怎么做

照 AGENTS.md，agent 会：

1. 用 `node tools/cica-workshop.mjs new` 复制最接近的样板；
2. 照 `spec/` 里的格式说明和教程改；
3. 跑 `node tools/cica-workshop.mjs check <文件夹> --json`，有错误就照提示改，查到没有错误为止（和应用投稿前、工坊审核用的是同一份检查代码）；
4. 跑 `pack` 打出能导入的文件，交给你，请你导入试试。

工具只要装了 Node（18 或更新）就能跑，不用装别的。

## 在本机试

agent 做完以后，人要做三件事：

1. **导入试玩。** 照它说的导入（卡：「导入角色卡、世界书或预设」；插件：设置 → 更多 → 插件 →「从文件安装…」），开一段对话玩几轮。
   - 有报错：把提示条上的字，和「设置 → 更多 → 错误日志」里的内容复制给 agent，让它改。
   - 卡再打开「检查这张卡」，把「会出错」的结果也发给它。
2. **看一眼图片和分级。** agent 不能替你判断这些：
   - 缩略图和预览图有没有裸露（18+ 也不能有）；
   - 18+ 的图露出的地方有没有用不透明的码盖住；
   - 角色像不像未成年人，有没有用真人；
   - 分级标得对不对。
   见 [收录规则](../RULES.md)。
3. **看它说用到了哪些能力。** 会「自己发送」「调用模型」「联网」的，问问它为什么要，投稿时你要写理由。

## 投稿

**投稿由你本人在应用里做，不交给 agent。** 投稿要用你的作者钥匙签名，18+ 要你本人逐条勾说明，这两步只能在应用里、由你来做。也不要把作者钥匙交给 agent。

步骤见 [10 投稿和更新](10-投稿和更新.md)。

## 以后会有

- **本地试用更方便**（第三期）：改了文件自动重新载入，agent 能看到界面的报错和截图。

## 技能包

想在任何项目里说「给 CicaTavern 工坊做一个……」agent 都知道去读工具包：

- Claude Code：把 [skills/claude-code/cicatavern-workshop](../skills/claude-code/cicatavern-workshop) 文件夹复制到 `~/.claude/skills/`（或项目里的 `.claude/skills/`）。
- Codex：把 [skills/codex/AGENTS.snippet.md](../skills/codex/AGENTS.snippet.md) 的内容贴进项目的 `AGENTS.md`。

技能包只让 agent 去读工具包的 AGENTS.md，规矩都以工具包为准。
