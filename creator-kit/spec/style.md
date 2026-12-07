<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.0.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 文风（style）

适用：CicaTavern 3.0.0 起。一段写作要求，玩家选上后放进提示词。

- 文件：style.json（或一段纯文字的 .txt）
- Schema：[schema/style.schema.json](schema/style.schema.json)（`node tools/cica-workshop.mjs schema style` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| name | string |  |  | 文风名 |
| content | string | 必填 |  | 写作要求的正文（也可以叫 text） |

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `style-none` | error（投不了稿） | 文风文件要是有 name 和 content（或 text）的 JSON，或者一段纯文字。 |
| `style-empty` | error（投不了稿） | 文风的正文是空的。 |
| `pack-runs-code` | error（投不了稿） | 预设、正则集、世界书、文风里不能带会运行的脚本或网页；要脚本的话做成卡或插件。 |
| `prompt-read` | info（审核时人会看） | 提示词里不要让模型写 <script>、onclick 之类的事件、外部地址或整页网页。 |
