# 样板：plugin-panel（带右栏面板的插件）

一个插件「回合计数」：每收到一条回复记一回合，右栏的面板显示这段对话聊了几回合，可以清零。

演示：

- 脚本听 `tavern_events.MESSAGE_RECEIVED`，把数字存进对话变量（`insertOrAssignVariables(…, { type: 'chat' })`）；
- 面板打开时读一次变量，之后用 `CicaTavern.plugin.onMessage` 听脚本发来的新数字；
- 面板上的按钮用 `CicaTavern.plugin.post` 告诉脚本清零；
- 面板不写背景和文字颜色（跟着应用的主题），边框和次要文字的颜色从文字颜色混出来。

应用读代码认出它能做的事：「读写这段故事的状态数值」「在右栏放一块面板」。不联网、不发消息、不调模型，投稿时不用写理由。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `plugin.json` | 插件的骨架。代码的位置写成 `"@file src/script.js"`，打包时换成文件内容 |
| `src/script.js` | 脚本 |
| `src/panel.html` | 右栏面板 |

## 装上

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/plugin-panel`，得到 `templates/plugin-panel.json`。设置 → 更多 → 插件 →「从文件安装…」，选它。装上先关着，看过它能做什么再打开。开一段对话，右栏「状态」下面有「回合计数」。

要 CicaTavern 3.0.0 起。

## 改成自己的

1. 改 `plugin.json` 的 `name`、`about`、脚本的 `id` 和 `name`、面板的 `title`。`release` 里的 `id` 改成你打算用的条目名；每出一版把 `version` 加一，在 `changes` 里写改了什么（不想写就把整个 `release` 删掉）。
2. 改 `src/` 里的代码。要设置页的话，加一个 `src/settings.html`，在 `pages` 里加 `"settings": { "title": "…", "html": "@file src/settings.html" }`。
3. 要按钮的话，在脚本里加 `"button": { "enabled": true, "buttons": [{ "name": "按钮名", "visible": true }] }`，代码里 `eventOn(getButtonEvent('按钮名'), fn)`。
4. `node tools/cica-workshop.mjs check <你的文件夹>` 查到没有 error，再 `pack`，把打出来的文件拖进 CicaTavern 的窗口（或者「从文件安装…」），选「替换」，设置都留着。

详见 [tutorial/05](../../tutorial/05-插件.md)。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的插件归你自己。
