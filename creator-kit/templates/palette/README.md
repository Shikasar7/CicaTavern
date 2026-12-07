# 样板：palette（界面配色）

一套旧书店色调的界面配色：浅色、深色各 12 个颜色。

- 文件：`palette.json`（见 [spec/palette.md](../../spec/palette.md)）。12 个颜色都要有，写成 `#rrggbb`。
- 字要看得清：检查会量每种字的颜色在它的底色上的对比度（至少 4.5），不够会报 `palette-contrast`。
- 可以带一张背景图（`backdrop`，data URL）；背景图按全年龄的标准审核。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/palette --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new palette 我的文件夹`。没有 error 就能导入试；导入：左侧栏底部 → 主题 → 我的配色 →「从文件读进来」，再点「用上」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
