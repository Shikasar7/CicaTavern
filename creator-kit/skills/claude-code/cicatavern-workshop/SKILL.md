---
name: cicatavern-workshop
description: 为 CicaTavern 创意工坊做作品时用：角色卡（含卡片界面、状态栏、游戏规则、带素材的文件包）、插件、mod、预设、正则集、世界书、文风、界面配色、状态栏外观、题材包。用户说「给 CicaTavern 做一张卡」「做个工坊插件」「给这张卡做 mod」「检查能不能投工坊」时用。
---

# CicaTavern 创意工坊

先读创作者工具包的 `AGENTS.md`，照里面的工作流做：先问作者，从 `templates/` 复制样板，照 `spec/` 改，用 `node tools/cica-workshop.mjs check <路径> --json` 查到没有 error，再用 `pack` 打包，最后交给作者在 CicaTavern 里试玩、由作者本人投稿。

规矩、格式和接口都以工具包里的文件为准，这里不重复。工具包不在手边时，先下载它：`git clone https://github.com/CicaTavern-Workshop/creator-kit.git`（国内镜像 `git clone https://cnb.cool/cicatavern/workshop/creator-kit.git`）。
