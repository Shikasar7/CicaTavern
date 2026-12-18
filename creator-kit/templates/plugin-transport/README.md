# 样板：plugin-transport（改写请求和回复的插件）

一个插件「回复整理」：每一轮发给模型之前，在玩家的话后面加一句要求；回复存进对话之前，去掉模型写的 `<草稿>…</草稿>`。

演示：

- 脚本调用 `CicaTavern.transport.register({ beforeRequest, afterResponse })`。这样的脚本只在 CicaTavern 服务器上插件自己的沙盒里跑，不在页面上跑；
- `beforeRequest` 拿到这一轮的 `system`、`messages`，返回要改的部分。只改发出去的那一份，聊天记录里的那一楼不变；
- `afterResponse` 拿到写完的回复 `text`，返回新的正文（或 `null` 保持原样），存下的就是它；
- `ctx.getStorage('要求')` 读插件自己 `localStorage` 的当前快照，有设置页的话就从那里存。

应用读代码认出它能做的事：「改写发给模型的请求和收到的回复」。这一项只有插件能有，每台酒馆（运行它的电脑或手机）第一次发送前会问玩家一次；投稿时要写一句为什么需要。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `plugin.json` | 插件的骨架。代码的位置写成 `"@file src/hooks.js"`，打包时换成文件内容 |
| `src/hooks.js` | 请求钩子 |

## 装上

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/plugin-transport`，得到 `templates/plugin-transport.json`。设置 → 更多 → 插件 →「从文件安装…」，选它，看过能做什么再打开。在对话里发一句话，会问「插件要改写请求」，选「允许」。

要 3.1.0 之后的 CicaTavern（3.1.0 和更早的版本不认这个写法，脚本在页面上跑，会报错）。

## 改成自己的

1. 改 `plugin.json` 的 `name`、`about`、脚本的 `id` 和 `name`；`release` 里的 `id` 改成你打算用的条目名。
2. 改 `src/hooks.js`。三个钩子的输入和返回、时限、流式替换、断流补救，见 [tutorial/05](../../tutorial/05-插件.md) 的「改写请求和回复」和 [knowledge/scripts.md](../../knowledge/scripts.md)。
3. 要按钮、面板、设置页，放在另一段脚本和 `pages` 里（照 [plugin-panel](../plugin-panel)），请求钩子的脚本只放钩子。
4. `node tools/cica-workshop.mjs check <你的文件夹>` 查到没有 error，再 `pack`，拖进 CicaTavern 的窗口选「替换」。

不要用它躲开服务商的内容检测（改写文字、把正文塞进工具参数、被拦了换个写法重发）：官方工坊不收。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的插件归你自己。
