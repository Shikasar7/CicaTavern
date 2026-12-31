# 给 agent：plugin-recall

先读创作者工具包根目录的 `AGENTS.md`（<https://github.com/CicaTavern-Workshop/creator-kit>，国内镜像 <https://cnb.cool/cicatavern/workshop/creator-kit>）。

- 这是一个只挑记忆的插件：`src/recall.js` 调用 `CicaTavern.memory.provideRecall(ctx => 名单)`，在 CicaTavern 服务器的沙盒里跑。
- 拿到的是副本。没有 Key、网络、文件、页面，不能 `import`，不要用 `fetch`、`document`，也不要在这段脚本里调用酒馆助手的函数。
- 返回数组（条目编号，或插件自己的 `{ title, text }`）、`{ entries, viewers }`，或 `null`（不改）。要能转成 JSON。
- 每次最多 1500 毫秒，和请求钩子合计每轮 3000 毫秒。
- 带进去的字留在上下文里直到下次压缩：标着 `sent` 的条目已经带过，别每轮重复带。
- 按钮、面板放在别的脚本里。
- `plugin.json` 的 `requires.app` 写着 4.0.1：这个接口从这一版起才有，别删。
- 改完：`node tools/cica-workshop.mjs check templates/plugin-recall`，再 `pack`。细节见 `tutorial/05-插件.md`「决定每轮想起哪些记忆」。
