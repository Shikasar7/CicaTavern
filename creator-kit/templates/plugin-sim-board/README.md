# 样板：plugin-sim-board（换掉经营盘面的插件）

一个插件「账本盘面」：开了模拟经营的卡，展开盘面时看到的是一页账本，不是应用自带的店面图。看钱和客人、种东西做东西、派人、招待、拿主意、打烊都能在这一页上做。

演示：

- `pages.simBoard`：放在自带盘面的位置，展开盘面时才载入；
- 只读 `CicaTavern.sim()`，听 `CicaTavern.onSim`，用 `CicaTavern.simAct` 操作，做完不用自己改界面；
- `slot.makes` 和 `sim.catalog`：一个位置能做什么，`slot.makeBy` 是要用的操作；
- 打烊、接着开店撤不回来，直接写在按钮的点击里。

应用自己留着的：收起时的那一条、已安排的事和撤回、「用自带盘面」「换盘面」「收起」这几个按钮、结算单、招人的动画、结局。你不用再做一遍。

应用读代码认出它能做的事：「换掉模拟经营的盘面」「操作这张卡的游戏和经营」。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `plugin.json` | 插件的骨架。页面的位置写成 `"@file src/board.html"`，打包时换成文件内容 |
| `src/board.html` | 盘面 |

## 装上

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/plugin-sim-board`，得到 `templates/plugin-sim-board.json`。设置 → 更多 → 插件 →「从文件安装…」，选它，再打开。开一段有模拟经营的对话，展开盘面。

要 CicaTavern 4.0.0 起。

## 给一张卡单独做盘面

不用做成插件：把同一页写进卡的经营规则，`"board": { "replace": { "title": "账本", "html": "@file src/board.html" } }`。玩家没有自己选过时，卡的盘面排在插件前面。详见 [tutorial/04a](../../tutorial/04a-模拟经营.md)。

详见 [tutorial/05](../../tutorial/05-插件.md)。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的插件归你自己。
