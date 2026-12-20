<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.2.1 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 预设（preset）

适用：CicaTavern 3.0.0 起。发给模型的提示词怎么排。至少要有一段有内容的提示词；不能带脚本。

- 文件：preset.json（SillyTavern 导出的预设，或 CicaTavern 导出的预设文件）
- Schema：[schema/preset.schema.json](schema/preset.schema.json)（`node tools/cica-workshop.mjs schema preset` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| prompts | array | 必填 |  | 提示词 |
| prompts[] | object |  |  | 一段提示词 |
| prompts[].identifier | string | 必填 |  | 编号 |
| prompts[].name | string |  |  | 名字 |
| prompts[].role | string |  | 之一：system、user、assistant | system、user 或 assistant |
| prompts[].content | string |  |  | 内容 |
| uses | object |  |  | 条目的用途（可以不写，CicaTavern 3.2.0 起认，SillyTavern 不看）：标了的条目不进每一轮的提示，只在压缩时用 |
| uses.compact | array |  | 最多 10 项 | 写剧情存档时照着做的条目编号（identifier），最多 10 个 |
| uses.compact[] | string |  |  | 编号 |
| uses.memory | array |  | 最多 10 项 | 写记忆条目时照着做的条目编号，最多 10 个 |
| uses.memory[] | string |  |  | 编号 |
| uses.replace | object |  |  | true：用这些条目代替应用讲「写什么」的那段说明（输出格式照旧）；不写是追加在后面 |
| uses.replace.compact | boolean |  |  | 压缩要求是替换 |
| uses.replace.memory | boolean |  |  | 记忆要求是替换 |
| prompt_order | array |  |  | 顺序和开关 |
| prompt_order[] | object |  |  | 一组顺序 |
| prompt_order[].character_id | integer |  |  | 100001 是 SillyTavern 通用的那组 |
| prompt_order[].order | array |  |  | 顺序 |
| prompt_order[].order[] | object |  |  | 一项 |
| prompt_order[].order[].identifier | string |  |  | 编号 |
| prompt_order[].order[].enabled | boolean |  |  | 开着 |

## 要注意

- 提示词里不要让模型写 <script>、onclick 或整页网页：审核时人会读。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `preset-invalid` | error（投不了稿） | 预设要是 SillyTavern 导出的预设 JSON（有 prompts），或 CicaTavern 导出的预设文件。 |
| `preset-empty` | warn（多半有问题） | 预设里没有一段有内容的提示词：导进去什么也不会改。 |
| `pack-runs-code` | error（投不了稿） | 预设、正则集、世界书、文风里不能带会运行的脚本或网页；要脚本的话做成卡或插件。 |
| `prompt-read` | info（审核时人会看） | 提示词里不要让模型写 <script>、onclick 之类的事件、外部地址或整页网页。 |
| `prompt-code` | info（审核时人会看） | 提示词里像脚本的文字可能让模型写出带脚本的界面：不需要就删掉。 |
| `urls-inside` | info（审核时人会看） | 审核时会看这些网址；不需要的就删掉。 |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
