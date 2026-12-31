# 给 agent：plugin-background

先读创作者工具包根目录的 `AGENTS.md`（<https://github.com/CicaTavern-Workshop/creator-kit>，国内镜像 <https://cnb.cool/cicatavern/workshop/creator-kit>）。

- 后台任务在 `src/background.js`：`CicaTavern.background?.register({ id, title, everyTurns, idleMinutes, run })`，在 CicaTavern 服务器的沙盒里跑。面板在 `src/panel.html`，在页面上跑。
- 后台任务单独一段脚本：不要和请求钩子、斜杠命令、按钮写在一起。没有 DOM、`import` 和酒馆助手的函数。
- 每次运行是新的沙盒，变量不留。要留的写进 `CicaTavern.plugin.storage`，「做到哪」和内容存在一起，用楼层的 `nodeId` 记，玩家换分支时才不会错。
- 异步调用都要 `await`：`run` 一返回，没等的请求就停下。连续计算不能超过 3 秒，一次运行最多 10 分钟。
- 调用模型要玩家允许过；没允许、出错就让它抛出去，下一次用 `ctx.lastTurn` 或自己存的进度补上，不要在里面反复重试。
- 联网只能连代码里写出完整地址的公网主机。
- `plugin.json` 的 `requires.app` 写着 4.0.1：这个接口从这一版起才有，别删。
- 改完：`node tools/cica-workshop.mjs check templates/plugin-background`，再 `pack`。细节见 `tutorial/05-插件.md`「后台任务」。
