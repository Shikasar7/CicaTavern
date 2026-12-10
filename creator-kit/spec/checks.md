<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.1.0 的代码生成（server/workshop/checks.mjs CHECK_CODES），不要手改：改应用代码再生成。 -->

# 检查代码

适用：CicaTavern 3.0.0 起。`node tools/cica-workshop.mjs check <路径> --json` 输出的每一条是 `{ code, level, where, message, fix }`：

- `code`：下表的代码，一旦发布就不改含义；
- `level`：`error` 投不了稿，必须改；`warn` 多半有问题，看一下；`info` 是审核时人会看的地方，不用改；
- `where`：在文件的哪里（字段、条目、文件名）；
- `message`：中文的说明；
- `fix`：一句话说怎么改（「检查这张卡」的那几条给的是它自己的修改建议）。

有 error 时命令的退出码是 1，没有是 0，命令本身出错是 2。应用投稿前和工坊审核用的是同一套检查，所以 check 没有 error，投稿前的程序检查也会过；但审核时人还会看图片、分级、真人、搬运和代码的用途。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
| `abyss-closed` | error（投不了稿） | 深渊区暂未开放：18+ 的作品在 NSFW 全性向、NSFW 男性向、NSFW 女性向三个分区里选一个。 |
| `type-unknown` | error（投不了稿） | 种类只能是 card、mod、plugin、palette、look、genre、preset、regex、worldbook、style 之一。 |
| `file-too-big` | error（投不了稿） | 减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。 |
| `card-unreadable` | error（投不了稿） | 角色卡要是带 chara 或 ccv3 数据的 PNG、角色卡 JSON，或者用 pack 打出来的 .cicapack。 |
| `pack-manifest` | error（投不了稿） | 文件包里要有 cicatavern-pack.json，format 写 cicatavern-card-pack，card 写 card.json 或 card.png：pack 会补一个最小的。 |
| `card-check-error` | error（投不了稿） | 照这一条的说明改卡；在 CicaTavern 里「检查这张卡」能看到同样的结果和修改建议。 |
| `remote-code` | error（投不了稿） | 把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。 |
| `scripts-why-missing` | error（投不了稿） | 在投稿时的「脚本」一步，给发消息、调模型、联网各写一句为什么需要。 |
| `scripts-present` | info（审核时人会看） | 审核时会读代码，和写的理由对照：只做写明的事。 |
| `mod-unreadable` | error（投不了稿） | mod 要是用 pack 打出来的 .cicamod：里面有 mod.json 和 files.json，指纹由 pack 计算。 |
| `mod-for-mismatch` | error（投不了稿） | mod.json 的 for 要和投稿时选的卡是同一个编号。 |
| `urls-inside` | info（审核时人会看） | 审核时会看这些网址；不需要的就删掉。 |
| `plugin-unreadable` | error（投不了稿） | 插件文件要是 format 为 cicatavern-plugin 的 JSON，至少有一段脚本或一个页面。 |
| `plugin-code` | info（审核时人会看） | 审核时会读全部脚本和页面，和写的理由对照。 |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `pack-runs-code` | error（投不了稿） | 预设、正则集、世界书、文风里不能带会运行的脚本或网页；要脚本的话做成卡或插件。 |
| `preset-invalid` | error（投不了稿） | 预设要是 SillyTavern 导出的预设 JSON（有 prompts），或 CicaTavern 导出的预设文件。 |
| `preset-empty` | warn（多半有问题） | 预设里没有一段有内容的提示词：导进去什么也不会改。 |
| `regex-none` | error（投不了稿） | 正则集要有至少一条带 findRegex（查找的表达式）的正则。 |
| `regex-too-many` | error（投不了稿） | 一个正则集最多 200 条：拆成几个，或者合并相近的。 |
| `regex-too-long` | error（投不了稿） | 一条正则的查找表达式太长：拆开或者改短。 |
| `regex-invalid` | error（投不了稿） | 这条查找表达式写错了：写成 /表达式/标志 的样子，并确认能编译。 |
| `regex-slow` | warn（多半有问题） | 嵌套的重复（如 (a+)+、.*.*）在长回复上可能卡住：改成不回溯的写法。 |
| `regex-no-placement` | warn（多半有问题） | 这条正则没选作用在哪里（placement），装上后不会生效。 |
| `worldbook-invalid` | error（投不了稿） | 世界书要是 SillyTavern 导出的世界书 JSON（有 entries）。 |
| `worldbook-empty` | error（投不了稿） | 世界书里没有条目。 |
| `worldbook-never` | warn（多半有问题） | 这些条目没有关键词、也不是常驻，永远不会被用到：加关键词或设成常驻。 |
| `worldbook-template` | info（审核时人会看） | 审核时会看模板代码在做什么。 |
| `style-none` | error（投不了稿） | 文风文件要是有 name 和 content（或 text）的 JSON，或者一段纯文字。 |
| `style-empty` | error（投不了稿） | 文风的正文是空的。 |
| `prompt-read` | info（审核时人会看） | 提示词里不要让模型写 <script>、onclick 之类的事件、外部地址或整页网页。 |
| `prompt-code` | info（审核时人会看） | 提示词里像脚本的文字可能让模型写出带脚本的界面：不需要就删掉。 |
| `look-trimmed` | warn（多半有问题） | 样式里网上的图和字体、固定层、状态栏以外的选择器会被去掉：只写状态栏里的样式，图放进文件。 |
| `look-pictures` | info（审核时人会看） | 装饰图按全年龄的标准审核。 |
| `look-invalid` | error（投不了稿） | 外观文件要是 format 为 cicatavern-look 的 JSON：看 spec/look.md。 |
| `genre-invalid` | error（投不了稿） | 题材包要有名字和至少一个有效的 pack 键：看 spec/genre.md。 |
| `genre-summary` | info（审核时人会看） | 审核时会读说明和改了哪些叫法。 |
| `palette-contrast` | warn（多半有问题） | 这些颜色在它的底色上不好认：拉开明暗，对比度至少 4.5。 |
| `palette-picture` | info（审核时人会看） | 背景图按全年龄的标准审核。 |
| `palette-invalid` | error（投不了稿） | 配色文件要是 format 为 cicatavern-palette 的 JSON，浅色、深色的 12 个颜色都要有。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
| `schema-skipped` | info（审核时人会看） | 要查卡里 MVU 变量规则，在工具旁边运行 npm i quickjs-emscripten 再查；不装的话导入 CicaTavern 后用「检查这张卡」。 |
