# 样板：regex（正则集）

一条正则：把「」里的对白加粗。只改显示（`markdownOnly: true`），作用在回复上（`placement: [2]`）。

- 文件：`regex.json`（SillyTavern 导出的正则，一条或一组，见 [spec/regex.md](../../spec/regex.md)）。
- 查找的表达式写成 `/表达式/标志`，要能编译；不要写 `(a+)+`、`.*.*` 这类会回溯很久的写法。一个正则集最多 200 条。
- 换成 HTML 时只做样式（`<b>`、`<span style>`、表格）；会运行的代码（`<script>`、`onclick`）、外部地址都不收。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/regex --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new regex 我的文件夹`。没有 error 就能导入试；导入：设置 → 写作 → 正则 →「导入」，或者左栏「导入角色卡、世界书或预设」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
