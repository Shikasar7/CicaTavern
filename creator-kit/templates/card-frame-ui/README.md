# 样板：card-frame-ui（带卡片界面的卡）

一张带卡片界面的卡，打成带一张界面图的压缩包。演示三件事：

1. **界面代码只放一份**：代码在世界书里标题叫 `@frame-ui` 的条目里（条目关着，模型读不到），每条回复里只放一个小壳。
2. **小壳从哪来**：常驻条目让模型在回复最后写 `<hud>地点|心情</hud>`，一条只改显示的正则把它换成 `<div class="hud" data-place="$1" data-mood="$2"><!-- @frame-ui --></div>`。
3. **按名字取卡里的图**：界面用 `CicaTavern.assetUrl({ image: '横幅' })` 显示卡包带来的界面图，没有就用卡的头像。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `card.json` | 卡本身。`@frame-ui` 条目的内容写成 `"@file frame-ui.js"`，打包时换成这个文件的代码 |
| `frame-ui.js` | 界面代码。**改界面改这个文件** |
| `cicatavern-pack.json` | 压缩包的清单：卡文件叫什么、带了哪些界面图 |
| `images/banner.png` | 界面图「横幅」（960×160） |

## 导入

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/card-frame-ui`，得到 `templates/card-frame-ui.cicapack`。CicaTavern 左栏「导入角色卡、世界书或预设」，选它。开始新对话，开场白下面有一块界面：一条横幅，写着「地点 茶馆楼下　心情 好奇」。

要 CicaTavern 2.9.1 起（`@frame-ui`、`CicaTavern.assetUrl`）；投稿要 3.0.0 起。

## 改成自己的

1. 改 `card.json` 里的名字、描述、开场白，和教模型写状态行的那条常驻条目。
2. 改 `frame-ui.js` 画你的界面。记住：代码在小壳出来之前就运行，要等 `DOMContentLoaded`。
3. 换图：把图放进 `images/`（文件名只用英文字母、数字、`-`、`_`），在 `cicatavern-pack.json` 的 `images` 里加一行「名字: 文件名」。
4. 卡名改了的话，`cicatavern-pack.json` 的 `name` 也改。
5. `node tools/cica-workshop.mjs check <你的文件夹>` 查到没有 error，再 `pack`，导入打出来的 `.cicapack`（列表里已有这张卡时选「更新」），**重新打开对话**看效果。

详见 [tutorial/03](../../tutorial/03-卡片界面和状态栏.md) 和 [tutorial/02](../../tutorial/02-带素材的卡（文件包）.md)。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的卡归你自己。
