# 样板：extension-tidy-send（拦截发送并改字）

一个扩展「发送前整理」：发送前把英文引号换成中文引号，多余的空行收成一行。演示：

- `ctx.beforeSend`：改玩家要发的文字，或者不让它发；
- `ctx.ui.menu`：输入框旁边的菜单里加一项；
- `ctx.storage`：记住开关；
- 一个包里分几个文件。

打包：`node tools/cica-workshop.mjs pack templates/extension-tidy-send`。写法见 [tutorial/12](../../tutorial/12-扩展.md)。
