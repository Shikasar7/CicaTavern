# 样板：look（状态栏外观）

一套状态栏的样式：虚线边框，标题前加「№」，像一张借书卡。

- 文件：`look.json`（见 [spec/look.md](../../spec/look.md)）。`skin.css` 只写状态栏里的样式。
- 网上的图和字体、固定定位、状态栏以外的选择器都会被去掉（检查会报 `look-trimmed`）。装饰图放进 `pictures`（名字写成 `--pic-decor-…`，值是 data URL，每张 2 MB 以内），在 CSS 里用 `var(--pic-decor-…)` 引用。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/look --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new look 我的文件夹`。没有 error 就能导入试；导入：卡片的「⋯」→ 修改角色卡 → 状态栏 → 调整样式 → 定制外观 → 外观库 →「从文件读进来」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
