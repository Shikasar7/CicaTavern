# 样板：style（文风）

一段写作要求：短句、多写动作，少用形容词。

- 文件：`style.json`：`{ "name": "文风名", "content": "写作要求" }`（见 [spec/style.md](../../spec/style.md)）。也可以是一段纯文字的 `.txt`。
- 写成给模型的要求，具体到能照着做；不要让模型写 `<script>` 或整页网页。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/style --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new style 我的文件夹`。没有 error 就能导入试；导入：设置 → 写作 → 文风 →「导入」。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
