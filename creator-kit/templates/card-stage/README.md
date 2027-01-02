# 样板：card-stage（和正文并排的画面）

一张带画面的卡：按「上灯塔」，正文旁边打开一间值班室，能拆信、点灯。没有用任何引擎，画布自己画，改起来不用装东西。演示五件事：

1. **点了才启动**：脚本开头写了 `// @cica-on-demand`，打开对话时不下载也不运行。
2. **和正文并排**：`CicaTavern.scriptWindow.open({ size: 'split' })`。收起、切到后台就停下不画。
3. **附带文件**：布景 `scene.json` 和钟声 `bell.wav` 放在 `files/`，脚本按名字取。
4. **画面里的动作跟着下一句话走**：点了马上变，同时告诉模型；输入框上方看得到，能点掉；编辑重发也带着。
5. **读旧档、换分支，画面跟着变**：每次照剧情重新摆一遍。直接打字「拆信」「点灯」也算数。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `card.json` | 卡本身。脚本的内容写成 `"@file stage.js"`，打包时换成这个文件的代码 |
| `stage.js` | 画面的代码。**改画面改这个文件** |
| `files/scene.json` | 布景：每样东西的位置和颜色，不用碰代码就能改 |
| `files/bell.wav` | 点灯时的钟声 |
| `cicatavern-pack.json` | 压缩包的清单：卡文件叫什么，`files` 里有哪些附带文件 |

## 导入

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/card-stage`，得到 `templates/card-stage.cicapack`。CicaTavern 左栏「导入角色卡、世界书或预设」，选它。开始新对话，按输入框上方的「上灯塔」。

要 CicaTavern 4.1.0 或更新的版本。更旧的版本导入时会跳过附带文件，画面会提示少了布景，文字照常能玩。

## 改成自己的

1. 改 `card.json` 里的名字、描述、开场白，和常驻条目里的设定。
2. 先改 `files/scene.json`，挪一挪东西、换换颜色，感受一下改完的样子。
3. 改 `stage.js` 开头的 `ACTS`：画面里能做什么、怎么告诉模型。`id` 发布以后别再改，旧档靠它认。
4. 改 `draw()` 画你的场景，改 `build()` 里点击的位置。
5. 加文件：放进 `files/`（文件名只用英文字母、数字、点、`-` 和 `_`），在 `cicatavern-pack.json` 的 `files` 里加一行「名字: 文件名」。已经导入的卡，也可以在 ⋯ →「卡的文件…」里直接加。
6. `node tools/cica-workshop.mjs check <你的文件夹>` 查到没有 error，再 `pack`，导入打出来的 `.cicapack`（列表里已有这张卡时选「更新」），**重新打开对话**看效果。

### 换成三维

把 `draw()` 换成 Three.js 这类引擎就行，窗口、文件、动作这几段不用动。代码写在 `src/` 里，用 esbuild 打成一个文件，别忘了把开头那行注释加回去：

```
npm i three esbuild
npx esbuild src/main.js --bundle --minify --format=iife --target=chrome80,safari15 --banner:js="// @cica-on-demand" --outfile=stage.js
```

模型放 `files/`，用 `fetch(CicaTavern.assetUrl({ file: '名字' }))` 读；贴图放 `images/`（清单里是 `images`），用之前先写 `image.crossOrigin = 'anonymous'`。

带附带文件的卡暂时不能投到工坊，可以把 `.cicapack` 直接发给别人。

详见 [tutorial/03a](../../tutorial/03a-三维和游戏画面.md)。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的卡归你自己。
