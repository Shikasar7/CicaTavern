<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.1.0 的代码生成（server/workshop/fields.mjs），不要手改：改应用代码再生成。 -->

# 预设、正则集、世界书、文风

这四种都是 SillyTavern 导出的 JSON，CicaTavern 按导入时的方式读。都不能带会运行的脚本（`pack-runs-code`）。

- [预设](preset.md)：发给模型的提示词怎么排。至少要有一段有内容的提示词；不能带脚本。
- [正则集](regex.md)：改显示或发给模型的文字。一个正则集最多 200 条；查找的表达式要能编译，不要写会回溯很久的嵌套重复。
- [世界书](worldbook.md)：设定条目：对话里出现关键词时放进提示词。每个条目要有关键词或者设成常驻，不然永远用不上。
- [文风](style.md)：一段写作要求，玩家选上后放进提示词。
