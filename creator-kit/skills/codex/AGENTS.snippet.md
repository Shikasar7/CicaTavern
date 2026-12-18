<!-- 贴进项目的 AGENTS.md：让 Codex 为 CicaTavern 创意工坊做作品。 -->
## CicaTavern 创意工坊

为 CicaTavern 创意工坊做作品（角色卡、插件、mod、预设、正则集、世界书、文风、界面配色、主题、状态栏外观、题材包）时，先读创作者工具包（https://github.com/CicaTavern-Workshop/creator-kit，国内镜像 https://cnb.cool/cicatavern/workshop/creator-kit）的 `AGENTS.md`，写卡要的知识查 `knowledge/README.md` 的目录，照工作流做：从 `templates/` 复制样板，照 `spec/` 改，用 `node tools/cica-workshop.mjs check <路径> --json` 查到没有 error，再 `pack`，最后交给作者在 CicaTavern 里试玩、由作者本人投稿。不要替作者投稿，不要生成或读取作者钥匙。
