<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.0.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 插件（plugin）

适用：CicaTavern 3.0.0 起。在所有对话里运行的小程序：可以加按钮、右栏面板、自己的设置页、占满应用的整页和跨对话的悬浮页。装上后默认关着，玩家看过能做什么再打开。至少要有一段脚本或一个页面。

- 文件：plugin.json（最大 20 MiB）
- Schema：[schema/plugin.schema.json](schema/plugin.schema.json)（`node tools/cica-workshop.mjs schema plugin` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| $schema | string |  |  | 这份文件的 schema 地址（可以不写）。应用导出、投稿和工具包 pack 时都会重写在最前面，装的时候不看 |
| $comment | string |  |  | 给编程助手的一句话：这是 CicaTavern 插件，改之前先读工具包的 AGENTS.md（可以不写，导出和 pack 时重写，装的时候不看） |
| format | string | 必填 | 固定为 "cicatavern-plugin" | 写 cicatavern-plugin |
| version | integer |  | 固定为 1 | 格式版本，写 1 |
| name | string |  | 最多 40 字 | 插件名 |
| about | string |  | 最多 1000 字 | 一段说明 |
| release | object |  |  | 发布信息（可以不写）：导入新版时用来认出旧的那份，发布更新时预填。写错的一项会被忽略并提醒，旧版应用不看它 |
| release.id | string |  | 格式 `^[a-z0-9][a-z0-9-]{0,47}$` | 条目名，和投稿时填的一样，不带作者短名。小写字母、数字和连字符 |
| release.version | string |  | 格式 `^\d{1,9}\.\d{1,9}\.\d{1,9}(-[0-9A-Za-z.-]{1,20})?$` | 作品的版本，比如 0.41.0（上面的 version 是格式版本，不要改） |
| release.changes | string |  | 最多 600 字 | 这一版改了什么，发布更新时填进「这次改了什么」 |
| requires | object |  |  | 最低要哪一版应用（可以不写）。和 release.version（作品版本）、version（格式版本）是三回事 |
| requires.app | string |  | 格式 `^\d{1,9}\.\d{1,9}\.\d{1,9}(-[0-9A-Za-z.-]{1,20})?$` | CicaTavern 的版本，比如 3.2.0：比它旧的应用不装这个插件，从工坊装时也照它挡。3.2.0 以前的应用不认得这个字段，从文件装挡不住，只有工坊能挡 |
| provides | array |  | 最多 32 项 | 告诉别的插件、或能回应它们的事（可以不写，4.0.0 起）：CicaTavern.plugins 的 emit 和 handle 只能用这里写了的 type |
| provides[] | object |  |  | 一种 |
| provides[].type | string | 必填 | 格式 `^[A-Za-z][A-Za-z0-9._-]{0,39}$` | 短名字，比如 contacts.list |
| provides[].about | string |  | 最多 200 字 | 给玩家看的一句话，比如「联系人」 |
| scripts | array |  | 最多 20 项 | 脚本（酒馆助手脚本的格式：name、content） |
| scripts[] | object |  |  | 一段脚本 |
| scripts[].name | string |  |  | 名字 |
| scripts[].content | string |  |  | 代码 |
| pages | object |  |  | 页面 |
| pages.panel | object |  |  | 右栏的面板 |
| pages.panel.title | string |  | 最多 30 字 | 标题 |
| pages.panel.html | string | 必填 | 最多 2000000 字 | 整页的 HTML（脚本写在里面） |
| pages.page | object |  |  | 整页，打开时占满应用（4.0.0 起） |
| pages.page.title | string |  | 最多 30 字 | 标题 |
| pages.page.html | string | 必填 | 最多 2000000 字 | 整页的 HTML（脚本写在里面） |
| pages.simBoard | object |  |  | 模拟经营的盘面，代替应用自带的那块（4.0.0 起） |
| pages.simBoard.title | string |  | 最多 30 字 | 标题 |
| pages.simBoard.html | string | 必填 | 最多 2000000 字 | 整页的 HTML（脚本写在里面） |
| pages.overlay | object |  |  | 悬浮页（跨对话保留，3.2.1 起） |
| pages.overlay.title | string |  | 最多 30 字 | 标题 |
| pages.overlay.html | string | 必填 | 最多 2000000 字 | 整页的 HTML（脚本写在里面） |
| pages.settings | object |  |  | 设置页 |
| pages.settings.title | string |  | 最多 30 字 | 标题 |
| pages.settings.html | string | 必填 | 最多 2000000 字 | 整页的 HTML |

## 要注意

- 用到某个能力从哪版起才有（api/tavern-helper.md「需要声明的能力」的「从哪版起」），就把 requires.app 写到那一版：check 发现用了新能力却没写（或写低了）会提醒。工坊取条目写的、插件文件写的、能力要的三者里最高的一个。
- release 只用来认旧版和预填，不当作身份：替换前照样会问，投稿照样用作者钥匙签名。发布过的插件，在应用里「导出」会自动带上 id 和版本。
- 页面各 2000000、独立脚本正文合计 8000000，按 UTF-16 单位计；脚本最多 20 段。超限整件拒绝。页面超过 500000 或脚本超过 10 段需支持 pluginCapacityV2 的应用。
- 带悬浮页的插件还需要 pluginOverlayV1。用到 memory.lineage、memory.turns 或 memoryLineage 的插件需要声明 requires.app 至少 3.2.2，工坊还要求 pluginMemoryV1。插件能调用的 CicaTavern.plugin、panel、settingsPage、overlay、navigation、ui、library 见 api/cicatavern.md；每种能力（发消息、联网……）都会写在插件的说明里给玩家看。
- 分批存储（CicaTavern.plugin.storage，按对话存大量数据）的用法、上限和失败时的 error.code（conflict、quota、unavailable、chat-gone、chat-changed、damaged、invalid、failed）见 api/cicatavern.md。分批数据只在本机：有意不随多端同步走；降级到没有这个接口的旧版时，这部分数据不会被读取，也不会被删除。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `file-too-big` | error（投不了稿） | 减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。 |
| `plugin-unreadable` | error（投不了稿） | 插件文件要是 format 为 cicatavern-plugin 的 JSON，至少有一段脚本或一个页面。 |
| `plugin-release` | warn（多半有问题） | release 可以不写；要写就照 spec/plugin.md：id 是条目名（不带作者短名），version 写成 1.0.0 这样，changes 最多 600 字。写错的那一项会被忽略，不影响安装。 |
| `plugin-requires` | warn（多半有问题） | 在插件文件顶层写 "requires": { "app": "x.y.z" }：比它旧的应用（认得这个字段的）不装这个插件，工坊也照它挡住旧版应用。不写也能装，只是在旧版应用里用到新能力的地方会失败。 |
| `plugin-provides` | warn（多半有问题） | provides 写成 [{ "type": "contacts.list", "about": "给玩家看的一句话" }]，最多 32 项。写错的那一项会被忽略，别的插件就问不到它。 |
| `remote-code` | error（投不了稿） | 把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。 |
| `scripts-why-missing` | error（投不了稿） | 在投稿时的「脚本」一步，给发消息、调模型、联网各写一句为什么需要。 |
| `plugin-code` | info（审核时人会看） | 审核时会读全部脚本和页面，和写的理由对照。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
