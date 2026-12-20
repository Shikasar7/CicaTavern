<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.2.2 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 世界书（worldbook）

适用：CicaTavern 3.0.0 起。设定条目：对话里出现关键词时放进提示词。每个条目要有关键词或者设成常驻，不然永远用不上。

- 文件：worldbook.json（SillyTavern 导出的世界书）
- Schema：[schema/worldbook.schema.json](schema/worldbook.schema.json)（`node tools/cica-workshop.mjs schema worldbook` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| name | string |  |  | 书名 |
| entries | object | 必填 |  | 条目：编号 → 条目 |
| entries.* | object |  |  | 一个条目（SillyTavern 的格式） |
| entries.*.uid | integer |  |  | 编号，同一本书里不重复 |
| entries.*.key | array |  |  | 关键词：对话里出现任意一个就用上这条 |
| entries.*.key[] | string |  |  | 关键词 |
| entries.*.keysecondary | array |  |  | 次要关键词（和 selective 一起用） |
| entries.*.keysecondary[] | string |  |  | 关键词 |
| entries.*.content | string |  |  | 条目的内容，用上时放进提示词 |
| entries.*.comment | string |  |  | 标题；也会写成【标题】跟着内容发给模型，要写得模型看得懂 |
| entries.*.constant | boolean |  |  | 常驻：不看关键词，一直用上 |
| entries.*.disable | boolean |  |  | 先关着 |
| entries.*.order | integer |  |  | 排在第几（小的在前） |
| entries.*.position | integer |  |  | 放在提示词的哪里（SillyTavern 的位置编号） |
| entries.*.depth | integer |  |  | 插入的深度（position 为 4 时） |

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `worldbook-invalid` | error（投不了稿） | 世界书要是 SillyTavern 导出的世界书 JSON（有 entries）。 |
| `worldbook-empty` | error（投不了稿） | 世界书里没有条目。 |
| `worldbook-never` | warn（多半有问题） | 这些条目没有关键词、也不是常驻，永远不会被用到：加关键词或设成常驻。 |
| `worldbook-template` | info（审核时人会看） | 审核时会看模板代码在做什么。 |
| `pack-runs-code` | error（投不了稿） | 预设、正则集、世界书、文风里不能带会运行的脚本或网页；要脚本的话做成卡或插件。 |
| `prompt-code` | info（审核时人会看） | 提示词里像脚本的文字可能让模型写出带脚本的界面：不需要就删掉。 |
| `urls-inside` | info（审核时人会看） | 审核时会看这些网址；不需要的就删掉。 |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
