# 样板：plugin-recall（决定每轮想起哪些记忆的插件）

一个插件「记着约定」：玩家这一轮的话提到了还没兑现的约定，就让模型先想起它，别的照应用挑的来。

演示：

- 脚本调用 `CicaTavern.memory.provideRecall(ctx => 名单)`。这样的脚本只在 CicaTavern 服务器上插件自己的沙盒里跑，不在页面上跑；
- `ctx.input` 是玩家这一轮说的话，`ctx.picked` 是应用挑的，`ctx.getEntries()` 是整本记忆簿；
- 返回的数组就是这一轮的名单，前面的优先；返回 `null` 不改。

应用读代码认出它能做的事：「读这段对话和记忆簿，决定每轮想起哪些」，另外会列出「读剧情存档和记忆簿」。都只在装上时列给玩家看，不问，投稿也不用写理由。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `plugin.json` | 插件的骨架。代码的位置写成 `"@file src/recall.js"`，打包时换成文件内容 |
| `src/recall.js` | 挑记忆的函数 |

## 装上

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/plugin-recall`，得到 `templates/plugin-recall.json`。设置 → 更多 → 插件 →「从文件安装…」，选它，看过能做什么再打开。

看效果：打开「长期记忆」，在记忆簿里新增一条「约定与伏笔」，展开「剧情标注」把状态选成「待办」，压缩一次上下文，然后说一句提到它的话。回复下面的「想起」会写「由「记着约定」挑选」。用了多久在插件的「最近运行」里看。

要 4.0.1 起的 CicaTavern。

## 改成自己的

1. 改 `plugin.json` 的 `name`、`about`、脚本的 `id` 和 `name`；`release` 里的 `id` 改成你打算用的条目名。
2. 改 `src/recall.js`。自己存记忆的插件，用 `ctx.getChatStorage(key)` 读出来，放成 `{ title, text }`。`ctx` 的全部成员和返回的写法见 [api/cicatavern.md](../../api/cicatavern.md)。
3. 要按钮、面板、设置页，放在另一段脚本和 `pages` 里（照 [plugin-panel](../plugin-panel)）。
4. `node tools/cica-workshop.mjs check <你的文件夹>` 查到没有 error，再 `pack`，拖进 CicaTavern 的窗口选「替换」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的插件归你自己。
