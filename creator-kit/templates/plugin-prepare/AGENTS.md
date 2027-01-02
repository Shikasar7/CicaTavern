# 给 agent：plugin-prepare

先读创作者工具包根目录的 `AGENTS.md`（<https://github.com/CicaTavern-Workshop/creator-kit>，国内镜像 <https://cnb.cool/cicatavern/workshop/creator-kit>）。

- 这是一个发送前先问一次模型的插件：`src/prepare.js` 调用 `CicaTavern.sendPipeline.register({ id, priority, timeoutMs, historyLimit, prepare })`，在页面的常驻脚本里跑。
- 单独一段脚本：不要和请求钩子、后台任务写在一起，也不要在每轮回复里重新登记。
- `prepare` 拿到 `{ chatId, turnId, input, messages, signal, reportProgress }`。`messages` 只有可见消息的 `role` 和 `text`，条数由 `historyLimit` 定（0–50）。
- 返回 `{ context: '参考文字' }`，或 `null`（这一轮不带）。文字只进这一轮的请求，不存进聊天记录；各插件合计最多 32000 字。
- 调用模型要把 `signal` 传给 `generate`，玩家点「跳过」「取消发送」或超时才停得下来。每次都可能计费，失败不要重试。
- 换了读的消息、用的模型或调用次数，`plugin.json` 的 `about` 和 `README.md` 要一起改：玩家靠它决定开不开。
- `reportProgress(current, total)` 只收整数，不要传剧情或模型写的字。
- `plugin.json` 的 `requires.app` 写着 4.1.0：这个接口从这一版起才有，别删。
- 改完：`node tools/cica-workshop.mjs check templates/plugin-prepare`，再 `pack`。细节见 `tutorial/05-插件.md`「发送前问资料模型」。
