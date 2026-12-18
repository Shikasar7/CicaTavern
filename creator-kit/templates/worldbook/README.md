# 样板：worldbook（世界书）

一本只有一个条目的世界书：对话里提到「北境」时，把北境的设定放进提示词。

- 文件：`worldbook.json`（SillyTavern 导出的世界书，见 [spec/worldbook.md](../../spec/worldbook.md)）。
- 每个条目要有关键词（`key`），或者设成常驻（`constant: true`），不然永远用不上。`comment` 是标题，也会写成【标题】跟着内容发给模型，起一个模型看得懂的名字（「青石城」，不要「条目 3」）。
- 不能带脚本和卡片界面代码（`@frame-ui` 只放在卡自己的世界书里）。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/worldbook --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new worldbook 我的文件夹`。没有 error 就能导入试；导入：左栏「导入角色卡、世界书或预设」，或者世界书窗口的「导入」。导入后在卡上挂上它才会用到。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
