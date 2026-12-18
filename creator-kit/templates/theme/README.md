# 样板：theme（主题）

一套旧书店色调的主题，两部分都有：界面（浅色、深色各 12 个颜色，浮起来的侧栏，楷体正文）和视觉小说（以「简约」为底子，换了对话框、名牌、行动选项和数值卡，对话框带一张金色边框图）。

- 文件：`theme.json`（见 [spec/theme.md](../../spec/theme.md)）。`ui` 和 `vn` 可以只留一个。
- 图片都在 `pictures` 里，写成 data URL；`ui.wall` 和各部分的 `frame.picture` 写的是图片的名字。
- 主题只有颜色、数值和图片，不能带 CSS 和代码。
- 字要看得清：界面的颜色和配色一样量对比度；视觉小说每一块的字和底色至少要 4.5，不够会报 `theme-contrast`。
- 图片按全年龄的标准审核。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/theme --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new theme 我的文件夹`。没有 error 就能导入试；导入：左侧栏底部 → 主题 → 我的主题 →「从文件读进来」，再点「用上」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
