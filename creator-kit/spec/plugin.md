<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.1.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 插件（plugin）

适用：CicaTavern 3.0.0 起。在所有对话里运行的小程序：可以加按钮、右栏面板和自己的设置页。装上后默认关着，玩家看过能做什么再打开。至少要有一段脚本或一个页面。

- 文件：plugin.json（最大 20 MB）
- Schema：[schema/plugin.schema.json](schema/plugin.schema.json)（`node tools/cica-workshop.mjs schema plugin` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string | 必填 | 固定为 "cicatavern-plugin" | 写 cicatavern-plugin |
| version | integer |  | 固定为 1 | 格式版本，写 1 |
| name | string |  | 最多 40 字 | 插件名 |
| about | string |  | 最多 1000 字 | 一段说明 |
| scripts | array |  | 最多 10 项 | 脚本（酒馆助手脚本的格式：name、content） |
| scripts[] | object |  |  | 一段脚本 |
| scripts[].name | string |  |  | 名字 |
| scripts[].content | string |  |  | 代码 |
| pages | object |  |  | 页面 |
| pages.panel | object |  |  | 右栏的面板 |
| pages.panel.title | string |  | 最多 30 字 | 标题 |
| pages.panel.html | string | 必填 | 最多 500000 字 | 整页的 HTML（脚本写在里面） |
| pages.settings | object |  |  | 设置页 |
| pages.settings.title | string |  | 最多 30 字 | 标题 |
| pages.settings.html | string | 必填 | 最多 500000 字 | 整页的 HTML |

## 要注意

- 插件能调用的 CicaTavern.plugin、panel、settingsPage 见 api/cicatavern.md；每种能力（发消息、联网……）都会写在插件的说明里给玩家看。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `file-too-big` | error（投不了稿） | 减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。 |
| `plugin-unreadable` | error（投不了稿） | 插件文件要是 format 为 cicatavern-plugin 的 JSON，至少有一段脚本或一个页面。 |
| `remote-code` | error（投不了稿） | 把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。 |
| `scripts-why-missing` | error（投不了稿） | 在投稿时的「脚本」一步，给发消息、调模型、联网各写一句为什么需要。 |
| `plugin-code` | info（审核时人会看） | 审核时会读全部脚本和页面，和写的理由对照。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
