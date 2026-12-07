# 样板：genre（题材包）

把游戏规则里的「内力」改叫「灵力」，让规则书读起来像修仙。

- 文件：`genre.json`（见 [spec/genre.md](../../spec/genre.md)）。要有 `name` 和至少一个有效的 `pack` 设置。
- `pack` 里能改的：`energyName`、`words`（别的叫法）、`skills`、`types`、`forms`、`growth` 等。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/genre --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new genre 我的文件夹`。没有 error 就能导入试；导入：卡片的「⋯」→ 游戏规则… → 快速配置 → 题材包 →「从文件读进来…」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
