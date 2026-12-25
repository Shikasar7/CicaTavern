# 给 agent：plugin-sim-board

先读创作者工具包根目录的 `AGENTS.md`（<https://github.com/CicaTavern-Workshop/creator-kit>，国内镜像 <https://cnb.cool/cicatavern/workshop/creator-kit>）。这是一个换掉模拟经营盘面的插件样板：盘面在 `src/board.html`，只用 `CicaTavern.sim`、`onSim`、`simAct`，字段见 `api/cicatavern.md`，文件格式见 `spec/plugin.md`。

- 不要自己记钱、天数或好感：每次都从 `sim()` 画。
- 撤不回来的事（打烊、招人、表白等）把 `simAct` 直接写在点击里，点一下只能做一件。
- 改完 `node tools/cica-workshop.mjs check <文件夹>`，再 `pack`。
