# AGENTS.md

给在这个仓库里干活的编程助手（Claude Code、Codex、Gemini CLI 等）。先分清是哪种活：

- **给 CicaTavern 做内容**（角色卡、卡片界面、插件、mod、预设、正则集、世界书、文风、配色、状态栏外观、题材包，要投到创意工坊的）：不在这个仓库里做。去 [创作者工具包](https://github.com/CicaTavern-Workshop/creator-kit)（国内镜像 <https://cnb.cool/cicatavern/workshop/creator-kit>），读它的 [AGENTS.md](https://github.com/CicaTavern-Workshop/creator-kit/blob/main/AGENTS.md)，照里面的规矩、样板和检查命令做。
- **改应用本身的代码**：先读 [CONTRIBUTING.md](CONTRIBUTING.md)。改完跑 `npm test`；新的代码文件第一行写 `// @ts-check` 并通过类型检查（[types/README.md](types/README.md)）；界面上的新文字用 `` t`…` ``（页面）或 `` msg`…` ``（服务器）写，英文补进 `web/i18n/en.js` 或 `server/i18n/en.mjs`，再跑 `node scripts/i18n-zh-hant.mjs`（生成繁體中文，转得不对的词写进 `scripts/zh-hant-fixes.json`）和 `node scripts/i18n-check.mjs`；用户能看到的改动同时改 `docs/help/`，跑 `node scripts/help-coverage.mjs`；新功能把小节 id 加进 `docs/guide/contents.json` 的一章，跑 `node scripts/guide-check.mjs`。`docs/guide/reference/` 是生成的，不要改。

---

For coding agents (Claude Code, Codex, Gemini CLI and the like) working in this repository. First tell which kind of work it is:

- **Making content for CicaTavern** (character cards, card interfaces, plugins, mods, presets, regex sets, world books, writing styles, palettes, status-bar looks, genre packs, for the Workshop): not done in this repository. Go to the [Creator Kit](https://github.com/CicaTavern-Workshop/creator-kit) (mirror in mainland China: <https://cnb.cool/cicatavern/workshop/creator-kit>), read its [AGENTS.en.md](https://github.com/CicaTavern-Workshop/creator-kit/blob/main/AGENTS.en.md) and follow its rules, templates and check command.
- **Changing the app's own code**: read [CONTRIBUTING.md](CONTRIBUTING.md) first. Afterwards run `npm test`. A new source file starts with `// @ts-check` and passes the type check ([types/README.md](types/README.md)). New interface text is written `` t`…` `` (pages) or `` msg`…` `` (server) in Chinese, with its English added to `web/i18n/en.js` or `server/i18n/en.mjs`; then run `node scripts/i18n-zh-hant.mjs` (it makes the Traditional Chinese; a word it gets wrong goes into `scripts/zh-hant-fixes.json`) and `node scripts/i18n-check.mjs`. Changes a user can see go into `docs/help/` too; run `node scripts/help-coverage.mjs`. A new feature's section id goes into one chapter of `docs/guide/contents.json`; run `node scripts/guide-check.mjs`. `docs/guide/reference/` is generated: do not edit it.
