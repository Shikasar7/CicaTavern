# 样板：preset（预设）

一份最小的 SillyTavern 预设：一段系统提示词。

- 文件：`preset.json`（SillyTavern 导出的预设格式：`prompts` 和 `prompt_order`，见 [spec/preset.md](../../spec/preset.md)）。
- 改哪里：`prompts` 里每段的 `content`；要加一段就在 `prompts` 里加一项，再在 `prompt_order` 的 `order` 里按顺序列上它的 `identifier`。
- 不能带脚本（预设里的酒馆助手脚本暂时不能发布到工坊）。提示词里不要让模型写 `<script>`、`onclick` 或整页网页：审核时人会读。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/preset --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new preset 我的文件夹`。没有 error 就能导入试；导入：设置 → 写作 → 预设 →「导入」，或者左栏「导入角色卡、世界书或预设」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
