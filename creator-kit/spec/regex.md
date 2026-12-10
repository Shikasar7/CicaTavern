<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.1.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 正则集（regex）

适用：CicaTavern 3.0.0 起。改显示或发给模型的文字。一个正则集最多 200 条；查找的表达式要能编译，不要写会回溯很久的嵌套重复。

- 文件：regex.json（SillyTavern 导出的正则，一条或一组）
- Schema：[schema/regex.schema.json](schema/regex.schema.json)（`node tools/cica-workshop.mjs schema regex` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| [] | object |  |  | 一条正则（SillyTavern 的格式） |
| [].id | string |  |  | 编号，同一个正则集里不重复 |
| [].scriptName | string |  |  | 名字，显示在正则列表里 |
| [].findRegex | string | 必填 |  | 查找的表达式，写成 /表达式/标志；能编译才算数 |
| [].replaceString | string |  |  | 换成什么；$1 是第一个括号里的内容 |
| [].placement | array |  |  | 作用在哪里：1 玩家的消息，2 回复 |
| [].placement[] | integer |  |  | 位置 |
| [].markdownOnly | boolean |  |  | 只改显示，不改发给模型的文字 |
| [].promptOnly | boolean |  |  | 只改发给模型的文字，不改显示 |
| [].disabled | boolean |  |  | 先关着 |
| [].minDepth | integer |  |  | 最浅作用到第几层（空：不限） |
| [].maxDepth | integer |  |  | 最深作用到第几层（空：不限） |

## 要注意

- 替换成 HTML 时只做样式；会运行的代码（<script>、事件）不收。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `regex-none` | error（投不了稿） | 正则集要有至少一条带 findRegex（查找的表达式）的正则。 |
| `regex-too-many` | error（投不了稿） | 一个正则集最多 200 条：拆成几个，或者合并相近的。 |
| `regex-too-long` | error（投不了稿） | 一条正则的查找表达式太长：拆开或者改短。 |
| `regex-invalid` | error（投不了稿） | 这条查找表达式写错了：写成 /表达式/标志 的样子，并确认能编译。 |
| `regex-slow` | warn（多半有问题） | 嵌套的重复（如 (a+)+、.*.*）在长回复上可能卡住：改成不回溯的写法。 |
| `regex-no-placement` | warn（多半有问题） | 这条正则没选作用在哪里（placement），装上后不会生效。 |
| `pack-runs-code` | error（投不了稿） | 预设、正则集、世界书、文风里不能带会运行的脚本或网页；要脚本的话做成卡或插件。 |
| `prompt-read` | info（审核时人会看） | 提示词里不要让模型写 <script>、onclick 之类的事件、外部地址或整页网页。 |
| `urls-inside` | info（审核时人会看） | 审核时会看这些网址；不需要的就删掉。 |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
