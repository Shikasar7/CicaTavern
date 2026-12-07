<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.0.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 题材包（genre）

适用：CicaTavern 3.0.0 起。换掉游戏规则里的叫法和设置，让武侠以外的题材（修仙、科幻、养成……）读起来顺。

- 文件：genre.json
- Schema：[schema/genre.schema.json](schema/genre.schema.json)（`node tools/cica-workshop.mjs schema genre` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string | 必填 | 固定为 "cicatavern-genre" | 写 cicatavern-genre |
| version | integer | 必填 | 固定为 1 | 格式版本，写 1 |
| name | string | 必填 | 最多 80 字 | 题材包的名字 |
| about | string |  | 最多 600 字 | 说明 |
| pack | object | 必填 |  | 改哪些设置（至少一个有效的） |
| pack.energyName | string |  |  | 「内力」改叫什么 |
| pack.words | object |  |  | 其他叫法：原来的说法 → 新的说法 |
| pack.skills | object |  |  | 开局的技能：技能名 → 种类 |
| pack.types | object |  |  | 属性克制 |
| pack.forms | object |  |  | 形态 |
| pack.growth | object |  |  | 养成 |
| pack.look | string |  |  | 外观风格 |
| pack.lead | string |  | 之一：self、command | 谁带队：self 或 command |
| pack.tame | boolean |  |  | 能不能收服 |
| pack.level | string |  |  | 规则的完整程度 |

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `genre-invalid` | error（投不了稿） | 题材包要有名字和至少一个有效的 pack 键：看 spec/genre.md。 |
| `genre-summary` | info（审核时人会看） | 审核时会读说明和改了哪些叫法。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
