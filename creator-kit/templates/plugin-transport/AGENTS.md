# 给 agent：plugin-transport

先读创作者工具包根目录的 `AGENTS.md`（<https://github.com/CicaTavern-Workshop/creator-kit>，国内镜像 <https://cnb.cool/cicatavern/workshop/creator-kit>）。

- 这是一个只有请求钩子的插件：`src/hooks.js` 调用 `CicaTavern.transport.register({ beforeRequest, afterResponse, onInterrupted })`，在 CicaTavern 服务器的沙盒里跑。
- 钩子拿到的是副本：`ctx.system`、`ctx.messages`、`ctx.meta`，读设置用 `ctx.getStorage(key)`、`ctx.getChatStorage(key)`（只读）。没有 Key、地址、网络、文件，不能 `import`，不要用 `fetch`、`document`。
- 每个钩子每次最多 1500 毫秒，一轮合计 3000 毫秒。返回值要能转成 JSON。不改就返回 `null`。
- 结果只由输入决定：重新生成时钩子会再跑一遍。
- 按钮、面板放在别的脚本里；不要在这段脚本里调用酒馆助手的函数。
- 不写躲开服务商内容检测的东西。
- `plugin.json` 的 `requires.app` 写着 3.2.0：请求钩子从这一版起才有，别删。
- 改完：`node tools/cica-workshop.mjs check templates/plugin-transport`，再 `pack`。细节见 `tutorial/05-插件.md`「改写请求和回复」。
