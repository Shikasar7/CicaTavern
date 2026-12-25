# 样板：extension-bubbles（换掉消息气泡）

一个扩展「便签气泡」：把每条消息画成一张便签，右上角写第几楼和字数。演示：

- `style`：整张样式表随扩展启用、停用；
- `ctx.onRender`：每条消息画好后改它的元素。

打包：`node tools/cica-workshop.mjs pack templates/extension-bubbles`，得到 `templates/extension-bubbles.cicaext`，拖进 CicaTavern 的窗口。

改成自己的：先改 `manifest.json` 的 `id`（小写字母、数字、连字符，定了就别再变，更新靠它认）、`name`、`about`。写法见 [tutorial/12](../../tutorial/12-扩展.md)。
