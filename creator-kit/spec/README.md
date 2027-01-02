<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.1.0 的代码生成（server/workshop/fields.mjs），不要手改：改应用代码再生成。 -->

# 格式说明

适用：CicaTavern 3.0.0 起（工坊和所有种类的作品都是 3.0.0 起）。每种作品的文件说明。每页有字段表、上限和检查会报的代码；同名的 `schema/*.schema.json` 是 JSON Schema。

| 种类 | 页面 | 文件 |
| --- | --- | --- |
| 角色卡 | [card.md](card.md) | .png（卡的数据写在 PNG 里，最大 20 MB）或 card.json；带素材时打成 .cicapack（见 cicapack） |
| 文件包（带素材的卡） | [cicapack.md](cicapack.md) | .cicapack：一个 zip。投到官方工坊最大 500 MB（在线提交和「只导出文件」一样），第三方源最大 100 MB；最多 4000 个文件，单张图最大 12 MB |
| mod | [mod.md](mod.md) | .cicamod：一个 zip，里面有 mod.json、files.json，带图时按文件包的布局放图 |
| 插件 | [plugin.md](plugin.md) | plugin.json（最大 20 MiB） |
| 界面配色 | [palette.md](palette.md) | palette.json |
| 主题 | [theme.md](theme.md) | theme.json |
| 状态栏外观 | [look.md](look.md) | look.json |
| 题材包 | [genre.md](genre.md) | genre.json |
| 预设 | [preset.md](preset.md) | preset.json（SillyTavern 导出的预设，或 CicaTavern 导出的预设文件） |
| 正则集 | [regex.md](regex.md) | regex.json（SillyTavern 导出的正则，一条或一组） |
| 世界书 | [worldbook.md](worldbook.md) | worldbook.json（SillyTavern 导出的世界书） |
| 扩展 | [extension.md](extension.md) | .cicaext（一个 zip，最大 20 MB，解开后最大 100 MB、5000 个文件），最外面是 manifest.json |
| 文风 | [style.md](style.md) | style.json（或一段纯文字的 .txt） |
| 投稿时填的信息 | [item.md](item.md) | 在 CicaTavern 的「发布」里填，不在作品文件里 |

共同的上限：单个文件 20 MB；文件包和 mod 投到官方工坊 500 MB（在线提交和「只导出文件」一样；第三方源 100 MB）；缩略图和预览图每张 2 MB、最多 12 张。

检查代码：[checks.md](checks.md)。预设、正则集、世界书、文风这四种也合在 [json-packs.md](json-packs.md) 里列出。
