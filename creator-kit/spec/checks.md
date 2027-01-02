<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.1.0 的代码生成（server/workshop/checks.mjs CHECK_CODES），不要手改：改应用代码再生成。 -->

# 检查代码

适用：CicaTavern 3.0.0 起。`node tools/cica-workshop.mjs check <路径> --json` 输出的每一条是 `{ code, level, where, message, fix }`：

- `code`：下表的代码，一旦发布就不改含义；
- `level`：`error` 投不了稿，必须改；`warn` 多半有问题，看一下；`info` 是审核时人会看的地方，不用改；
- `where`：在文件的哪里（字段、条目、文件名）；
- `message`：中文的说明；
- `fix`：一句话说怎么改（「检查这张卡」的那几条给的是它自己的修改建议）。

`--json` 的整份结果还有这几项（`check` 和 `pack` 一样）：

- `findings`：上面那样的一条条结果；`errors`、`warnings`：error 和 warn 各几条；
- `uses`：代码能做的事（能力代号，见 [api/tavern-helper.md](../api/tavern-helper.md) 的「需要声明的能力」），没有代码是空数组；`hosts`：代码里连接的地址；
- `requires`：插件才有，`{ app, file, abilities }`：`app` 是算出来最低要哪一版应用（没有要求是 null），`file` 是插件文件自己写的 `requires.app`（没写是 null），`abilities` 是用到的能力里要的版本最高的那些 `{ version, codes }`（都是老能力是 null）；别的种类是 null；
- `requiredReasons`：带 `--item <投稿信息.json>`（照 [item.md](item.md) 写的投稿信息）查时，是用到了、要写理由、`scriptsWhy` 里却没写的能力；不带是 null。

有 error 时命令的退出码是 1，没有是 0，命令本身出错是 2。应用投稿前和工坊审核用的是同一套检查，所以 check 没有 error，投稿前的程序检查也会过；但审核时人还会看图片、分级、真人、搬运和代码的用途。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
| `abyss-closed` | error（投不了稿） | 深渊区暂未开放：18+ 的作品在 NSFW 全性向、NSFW 男性向、NSFW 女性向三个分区里选一个。 |
| `type-unknown` | error（投不了稿） | 种类只能是 card、mod、plugin、extension、palette、theme、look、genre、preset、regex、worldbook、style 之一。 |
| `file-too-big` | error（投不了稿） | 减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。 |
| `card-unreadable` | error（投不了稿） | 角色卡要是带 chara 或 ccv3 数据的 PNG、角色卡 JSON，或者用 pack 打出来的 .cicapack。 |
| `pack-manifest` | error（投不了稿） | 文件包里要有 cicatavern-pack.json，format 写 cicatavern-card-pack，card 写 card.json 或 card.png：pack 会补一个最小的。 |
| `pack-files-wrong` | error（投不了稿） | 清单（cicatavern-pack.json）的 files 里每一行，左边是名字，右边是 files/ 文件夹里的文件名，只用英文字母、数字、点、- 和 _。文件要真的在那里，大小写也要一样。 |
| `pack-files` | warn（多半有问题） | 带附带文件（清单里的 files）的包暂时不能投到官方工坊：可以把文件包直接发给别人；要投稿就去掉这一项，或者把小的内容写进脚本。 |
| `card-check-error` | error（投不了稿） | 照这一条的说明改卡；在 CicaTavern 里「检查这张卡」能看到同样的结果和修改建议。 |
| `card-check-warn` | warn（多半有问题） | 照这一条的说明看看要不要改：不影响投稿；在 CicaTavern 里「检查这张卡」的「可能有问题」是同样的结果，多数能一键修复。 |
| `remote-code` | error（投不了稿） | 把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。 |
| `scripts-why-missing` | error（投不了稿） | 在投稿时的「脚本」一步，给发消息、调模型、联网各写一句为什么需要。 |
| `scripts-present` | info（审核时人会看） | 审核时会读代码，和写的理由对照：只做写明的事。 |
| `mod-unreadable` | error（投不了稿） | mod 要是用 pack 打出来的 .cicamod：里面有 mod.json 和 files.json，指纹由 pack 计算。 |
| `mod-for-mismatch` | error（投不了稿） | mod.json 的 for 要和投稿时选的卡是同一个编号。 |
| `urls-inside` | info（审核时人会看） | 审核时会看这些网址；不需要的就删掉。 |
| `plugin-unreadable` | error（投不了稿） | 插件文件要是 format 为 cicatavern-plugin 的 JSON，至少有一段脚本或一个页面。 |
| `plugin-release` | warn（多半有问题） | release 可以不写；要写就照 spec/plugin.md：id 是条目名（不带作者短名），version 写成 1.0.0 这样，changes 最多 600 字。写错的那一项会被忽略，不影响安装。 |
| `plugin-requires` | warn（多半有问题） | 在插件文件顶层写 "requires": { "app": "x.y.z" }：比它旧的应用（认得这个字段的）不装这个插件，工坊也照它挡住旧版应用。不写也能装，只是在旧版应用里用到新能力的地方会失败。 |
| `plugin-provides` | warn（多半有问题） | provides 写成 [{ "type": "contacts.list", "about": "给玩家看的一句话" }]，最多 32 项。写错的那一项会被忽略，别的插件就问不到它。 |
| `plugin-compaction-mixed` | warn（多半有问题） | 把 CicaTavern.compaction 单独放一段脚本：和 transport.register、memory.provideRecall 或 background.register 写在同一段里，那一段只在服务器上运行，页面找不到它来写剧情存档。 |
| `plugin-prepare-mixed` | warn（多半有问题） | 把 CicaTavern.sendPipeline.register 单独放在页面常驻脚本里，不能和服务器钩子或后台任务写在同一段里。 |
| `plugin-background-mixed` | warn（多半有问题） | 把 CicaTavern.background.register 单独放一段脚本：和 transport.register 或 memory.provideRecall 写在同一段里，后台任务不会登记。 |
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
| `theme-contrast` | warn（多半有问题） | 这些字在自己的底色上不好认：拉开明暗，对比度至少 4.5。视觉小说里不好认的字，应用会自动换成黑或白。 |
| `theme-pictures` | info（审核时人会看） | 主题里的背景图和边框图按全年龄的标准审核。 |
| `theme-invalid` | error（投不了稿） | 主题文件要是 format 为 cicatavern-theme 的 JSON，ui（界面）和 vn（视觉小说）至少有一个，图片写在 pictures 里。 |
| `theme-unused` | warn（多半有问题） | pictures 里有图没被用到，应用装上时会去掉：删掉它，或者在 wall、frame 里写上它的名字。 |
| `palette-invalid` | error（投不了稿） | 配色文件要是 format 为 cicatavern-palette 的 JSON，浅色、深色的 12 个颜色都要有。 |
| `extension-unreadable` | error（投不了稿） | 照 tutorial/12-扩展.md 的「文件」一节改，再用 pack 打包。 |
| `extension-remote-code` | error（投不了稿） | 代码要全部放在包里：把从网上加载的脚本下载下来放进包，不要取回文字再执行。取数据和图片可以。 |
| `extension-access` | error（投不了稿） | 在 manifest.json 里写 access（用到什么、为什么）、hosts（连接哪些地址）和 release：看 tutorial/12-扩展.md 的「投到工坊」一节。 |
| `extension-access-local` | warn（多半有问题） | 只发文件给别人用不写也行；要投工坊就得写：看 tutorial/12-扩展.md 的「投到工坊」一节。 |
| `extension-use-unsaid` | warn（多半有问题） | 真的用到就在 access 里补上这一项和原因；没用到的话，投稿时写一句说明。 |
| `extension-host-unsaid` | warn（多半有问题） | 真的会连就写进 hosts；只是给人看的网址不用管，投稿时写一句说明。 |
| `extension-code-dynamic` | warn（多半有问题） | 能不用就不用：把代码写成包里的文件，用固定的地址 import。一定要用的，投稿时说明为什么。 |
| `extension-guarded` | warn（多半有问题） | 不要动安全模式、扩展管理页、工坊的源和下架提示，也不要替玩家安装、更新或打开别的扩展。 |
| `extension-opaque` | warn（多半有问题） | 投打包前的源码：不混淆，不把代码或数据藏在长字符串里。一定要打包的，在 source 写源码地址，投稿时写明对应的提交。 |
| `extension-library-unknown` | warn（多半有问题） | 是第三方库就保留开头写着名字和版本的注释，或者把版本写进文件名；是自己写的就放没压缩过的源码。 |
| `extension-no-activate` | warn（多半有问题） | 写 export function activate(ctx) { … }；从别的文件转出来的话不用管。 |
| `extension-not-tested` | warn（多半有问题） | 写上 app.tested，比如 "tested": "4.0"。应用出了更高的大版本后，会先停用没在上面测过的扩展。 |
| `extension-no-about` | warn（多半有问题） | 写一两句它做什么、会改哪里。 |
| `extension-long` | warn（多半有问题） | 工坊开头只收自己写的代码不超过 5000 行的扩展，为的是审核时读得完。超过的先来问。 |
| `extension-code` | info（审核时人会看） | 审核时会读完自己写的全部代码，和 access 对照。 |
| `extension-address-built` | info（审核时人会看） | 审核时会看这个地址从哪来；能写成固定的地址就写成固定的。 |
| `extension-library` | info（审核时人会看） | 审核时会拿它和公开发布的文件对指纹：用原样的文件，不要改。 |
| `extension-carrier` | info（审核时人会看） | 审核时会读里面的代码；不需要就去掉。 |
| `extension-unseen` | info（审核时人会看） | access 和 hosts 只写真的用到的。 |
| `extension-note` | info（审核时人会看） | 作者写给审核的人的说明。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
| `schema-skipped` | info（审核时人会看） | 要查卡里 MVU 变量规则，在工具旁边运行 npm i quickjs-emscripten 再查；不装的话导入 CicaTavern 后用「检查这张卡」。 |
