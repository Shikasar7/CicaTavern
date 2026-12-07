# 样板：card-basic（普通角色卡）

一张最普通的卡：描述、性格、场景、两个开场白、一段对话示例、两条世界书（一条常驻、一条关键词）。

- 文件：`card.json`（SillyTavern 的 V3 格式，`data` 里的字段和 V2 一样）。
- 导入：CicaTavern 左栏「导入角色卡、世界书或预设」，选 `card.json`。
- 改哪里：见 [tutorial/01](../../tutorial/01-第一张角色卡.md)。最少改 `name`、`description`、`first_mes`。
- 检查：在工具包根目录 `node tools/cica-workshop.mjs check templates/card-basic --json`（换成你的文件夹）。要带立绘等素材就照 [tutorial/02](../../tutorial/02-带素材的卡（文件包）.md) 加清单，再 `pack` 成 `.cicapack`。
- 要 CicaTavern 1.0.0 起（导入 JSON 卡）；投稿要 3.0.0 起。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的卡归你自己。
