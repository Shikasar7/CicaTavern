# 样板：extension-dice（斜杠命令和设置页）

一个扩展「桌上的骰子」：输入框打 `/掷 2d6+1`，或从输入框旁边的菜单里掷，结果写进输入框。演示：

- `ctx.command`：登记一个斜杠命令；
- `ctx.ui.settingsPage`：自己的一页设置，在 设置 → 更多 → 扩展 里点「设置页」；
- 直接用页面上的元素：`#input` 在稳定元素名单里，下一版还在。

打包：`node tools/cica-workshop.mjs pack templates/extension-dice`。写法见 [tutorial/12](../../tutorial/12-扩展.md)。
