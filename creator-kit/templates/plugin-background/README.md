# 样板：plugin-background（在后台做事的插件）

一个插件「剧情速记」：每 5 轮在后台把新的剧情记成一两句话，右栏的面板列出来。回复照常写完、存好，它才开始，不占玩家的回复。

演示：

- 脚本调用 `CicaTavern.background?.register({ id, title, everyTurns, run })`。这样的脚本只在 CicaTavern 服务器上插件自己的沙盒里跑，页面关着、手机切走也跑（应用本身要开着）；
- `run` 里读对话（`CicaTavern.chat.messages`）、调模型（`CicaTavern.model.generate`）、写插件存储（`CicaTavern.plugin.storage`），写法和页面上一样；
- 「记到哪一楼」和内容存在一起，玩家退回去换一条路时，从还在这条分支上的那一笔接着；
- 做完用 `CicaTavern.plugin.post` 告诉开着的面板，面板自己再读一遍存储。

应用读代码认出它能做的事：「页面关着时也自己运行」「读这段对话的全部内容」「自己调用模型」「在右栏放一块面板」。后台运行不问玩家；调用模型花钱，玩家下一次发送前会问一次。投稿时「调用模型」要写一句理由。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `plugin.json` | 插件的骨架。代码的位置写成 `"@file src/background.js"`，打包时换成文件内容 |
| `src/background.js` | 后台任务 |
| `src/panel.html` | 右栏面板 |

## 装上

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/plugin-background`，得到 `templates/plugin-background.json`。设置 → 更多 → 插件 →「从文件安装…」，选它，看过能做什么再打开。

看效果不用等 5 轮：开一段聊过几轮的对话，设置 → 更多 → 插件 → 展开「剧情速记」→「后台任务」→「现在跑一次」。上次什么时候跑的、成没成、为什么没成，也在这里看。

要 4.0.1 起的 CicaTavern。

## 改成自己的

1. 改 `plugin.json` 的 `name`、`about`、脚本的 `id` 和 `name`；`release` 里的 `id` 改成你打算用的条目名。`about` 里写明多久跑一次、每次调几次模型。
2. 改 `src/background.js`。`everyTurns` 是每几轮，`idleMinutes` 是玩家停下来几分钟后，两个可以都写。任务的 `id` 发布以后别改：轮数按它记，改了等于重新数。
3. 要联网就在 `run` 里用 `fetch`，地址写完整，只能连公网上的。全部接口见 [api/cicatavern.md](../../api/cicatavern.md)。
4. `node tools/cica-workshop.mjs check <你的文件夹>` 查到没有 error，再 `pack`，拖进 CicaTavern 的窗口选「替换」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的插件归你自己。
