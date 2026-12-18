---
name: cicatavern-workshop
description: 为 CicaTavern 写卡、做创意工坊作品时用：角色卡（世界书、MVU 变量、EJS 模板、正则、状态栏、卡片界面、游戏规则、酒馆助手脚本、带素材的文件包，也包括接着改创作向导做的卡）、插件、mod、预设、正则集、世界书、文风、界面配色、主题、状态栏外观、题材包。用户说「给 CicaTavern 做一张卡」「改这张卡」「做个工坊插件」「给这张卡做 mod」「检查能不能投工坊」时用。
---

# CicaTavern 创意工坊

先读创作者工具包的 `AGENTS.md`，照里面的工作流做：先问作者，先定这件作品自己的设计，再从 `templates/` 复制样板（样板只教格式，不要照搬它的设计），照 `spec/` 改，用 `node tools/cica-workshop.mjs check <路径> --json` 查到没有 error，再用 `pack` 打包，最后交给作者在 CicaTavern 里试玩、由作者本人投稿。

写卡要的知识（内容怎么拼给模型、世界书、宏、MVU 变量、EJS、正则、状态栏、脚本、向导做的卡、和 SillyTavern 的差别）在 `knowledge/`：先看 `knowledge/README.md` 的目录，读和这次有关的几篇。

规矩、格式和接口都以工具包里的文件为准，这里不重复。工具包不在手边时，先下载它：`git clone https://github.com/CicaTavern-Workshop/creator-kit.git`（国内镜像 `git clone https://cnb.cool/cicatavern/workshop/creator-kit.git`）。
