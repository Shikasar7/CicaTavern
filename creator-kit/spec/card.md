<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.0.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 角色卡（card）

适用：CicaTavern 3.0.0 起。SillyTavern 的角色卡格式（V2、V3 都认，data 里的字段一样；样板用 V3），CicaTavern 自己的设置放在 data.extensions.cicatavern 里。下表是应用会读的字段；没列出的字段原样保留。

- 文件：.png（卡的数据写在 PNG 里，最大 20 MB）或 card.json；带素材时打成 .cicapack（见 cicapack）
- Schema：[schema/card.schema.json](schema/card.schema.json)（`node tools/cica-workshop.mjs schema card` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| spec | string |  | 之一：chara_card_v3、chara_card_v2 | chara_card_v3（spec_version 写 3.0）或 chara_card_v2（写 2.0） |
| spec_version | string |  |  | 3.0 或 2.0，和 spec 对上 |
| data | object | 必填 |  | 卡的内容 |
| data.name | string | 必填 |  | 角色名 |
| data.description | string |  |  | 角色描述 |
| data.personality | string |  |  | 性格 |
| data.scenario | string |  |  | 场景 |
| data.first_mes | string |  |  | 第一条开场白 |
| data.alternate_greetings | array |  |  | 其他开场白，玩家开新对话时可以选 |
| data.alternate_greetings[] | string |  |  | 开场白 |
| data.mes_example | string |  |  | 对话示例 |
| data.system_prompt | string |  |  | 系统提示（覆盖预设里的） |
| data.post_history_instructions | string |  |  | 历史后指令 |
| data.creator_notes | string |  |  | 给玩家看的说明 |
| data.tags | array |  |  | 标签 |
| data.tags[] | string |  |  | 标签 |
| data.creator | string |  |  | 作者 |
| data.character_version | string |  |  | 卡的版本 |
| data.character_book | object |  |  | 卡里的世界书。条目的字段两套名字都认：下面这套（世界书文件的），和角色卡格式的 keys、secondary_keys、enabled、insertion_order、position 写 before_char / after_char（样板用的这套） |
| data.character_book.name | string |  |  | 书名 |
| data.character_book.entries | array |  |  | 条目 |
| data.character_book.entries[] | object |  |  | 一个条目（SillyTavern 的格式） |
| data.character_book.entries[].uid | integer |  |  | 编号，同一本书里不重复 |
| data.character_book.entries[].key | array |  |  | 关键词：对话里出现任意一个就用上这条 |
| data.character_book.entries[].key[] | string |  |  | 关键词 |
| data.character_book.entries[].keysecondary | array |  |  | 次要关键词（和 selective 一起用） |
| data.character_book.entries[].keysecondary[] | string |  |  | 关键词 |
| data.character_book.entries[].content | string |  |  | 条目的内容，用上时放进提示词 |
| data.character_book.entries[].comment | string |  |  | 标题；也会写成【标题】跟着内容发给模型，要写得模型看得懂 |
| data.character_book.entries[].constant | boolean |  |  | 常驻：不看关键词，一直用上 |
| data.character_book.entries[].disable | boolean |  |  | 先关着 |
| data.character_book.entries[].order | integer |  |  | 排在第几（小的在前） |
| data.character_book.entries[].position | integer |  |  | 放在提示词的哪里（SillyTavern 的位置编号） |
| data.character_book.entries[].depth | integer |  |  | 插入的深度（position 为 4 时） |
| data.extensions | object |  |  | 扩展数据 |
| data.extensions.regex_scripts | array |  |  | 卡自带的正则 |
| data.extensions.regex_scripts[] | object |  |  | 一条正则（SillyTavern 的格式） |
| data.extensions.regex_scripts[].id | string |  |  | 编号，同一个正则集里不重复 |
| data.extensions.regex_scripts[].scriptName | string |  |  | 名字，显示在正则列表里 |
| data.extensions.regex_scripts[].findRegex | string | 必填 |  | 查找的表达式，写成 /表达式/标志；能编译才算数 |
| data.extensions.regex_scripts[].replaceString | string |  |  | 换成什么；$1 是第一个括号里的内容 |
| data.extensions.regex_scripts[].placement | array |  |  | 作用在哪里：1 玩家的消息，2 回复 |
| data.extensions.regex_scripts[].placement[] | integer |  |  | 位置 |
| data.extensions.regex_scripts[].markdownOnly | boolean |  |  | 只改显示，不改发给模型的文字 |
| data.extensions.regex_scripts[].promptOnly | boolean |  |  | 只改发给模型的文字，不改显示 |
| data.extensions.regex_scripts[].disabled | boolean |  |  | 先关着 |
| data.extensions.regex_scripts[].minDepth | integer |  |  | 最浅作用到第几层（空：不限） |
| data.extensions.regex_scripts[].maxDepth | integer |  |  | 最深作用到第几层（空：不限） |
| data.extensions.tavern_helper | object |  |  | 酒馆助手脚本（scripts 列表；能调用的函数见 api/tavern-helper.md） |
| data.extensions.cicatavern | object |  |  | CicaTavern 自己的设置 |
| data.extensions.cicatavern.status_bar | object |  |  | 状态栏：显示哪些变量、怎么显示（spec 里没展开，用应用里的状态栏编辑器做好再导出最稳） |
| data.extensions.cicatavern.cover | object |  |  | 开场页 |
| data.extensions.cicatavern.user_name | string |  | 最多 24 字 | 建议玩家用的名字 |
| data.extensions.cicatavern.read_only | array |  |  | 只读的变量：变量路径的列表（如「角色.林.身份」），模型写的改动不生效；每项最多 60 字，最多 200 项 |
| data.extensions.cicatavern.read_only[] | string |  |  | 变量路径 |
| data.extensions.cicatavern.plots | array |  |  | 剧本 |
| data.extensions.cicatavern.plots[] | object |  |  | 一个剧本 |
| data.extensions.cicatavern.default_plot | string |  |  | 默认的剧本 |
| data.extensions.cicatavern.game | object |  |  | 游戏规则（规则书） |
| data.extensions.cicatavern.sim | object |  |  | 模拟经营（经营配置，写法见 tutorial/04a-模拟经营.md） |

## 可选：远程素材包

两种方式选一种。工坊与 Discord 可以发布同一张 PNG。旧客户端可能不支持素材包，请保留无图模式。

- 独立更新时，在 `data.extensions.cicatavern.asset_manifest_url` 填固定地址，例如 `https://assets.example/story/manifest.json`。服务器放下面的 UTF-8 JSON（最多 4 MiB），素材必须与清单同源。先上传带版本或内容摘要的素材文件，保留旧文件，再替换清单并刷新清单缓存。保持素材名称不变即可换图，无需重发卡。更换清单地址仍须更新卡。
- 随卡更新时，把下面的对象直接写进 `data.extensions.cicatavern.asset_pack`。素材变动后重新发卡。

双端单 PNG 可在同层加 `asset_bindings`（version 为 1），按卡包原有的 roster、sprites、expressions、outfits、scenes、cgs、images、skills、foes、cover 建立配图关系。图片的 name 写包内完整路径，含扩展名，例如 images/port.webp。选用动态 CG 时在远端 JSON 另列 videoFiles，用相同字段，格式 mp4、名称 cgs/文件名.mp4，组内同时保留静图。总容量和文件数合并计算。旧客户端忽略视频。换内容保持文件名不变，改映射须重发 PNG。

示例中的大小和摘要必须替换成文件的实际值：

```json
{"version":"1.0","files":[{"name":"港口","url":"https://assets.example/port.webp","format":"webp","size":12345,"sha256":"填原文件的64位小写十六进制摘要"}]}
```

版本用 1–48 个英文字母、数字、点、下划线或短横线。名称唯一、首尾无空格、最长 96 字符。格式 png、jpg、webp、wav、ogg 或 mp3；size 按字节。最多 4096 份、单份 64 MiB、合计 4 GiB。卡内清单最多 8 个公网 HTTPS 主机，默认端口，无重定向，不带密钥。用 `node -e "const b=require('fs').readFileSync('port.webp');console.log(b.length,require('crypto').createHash('sha256').update(b).digest('hex'))"` 计算大小和摘要。
玩家在卡菜单选「下载或更新素材包」，重新打开对话后用 `window.CicaTavern?.assetUrl?.({asset:"港口"}) || ""` 获取本地地址（没有时返回空串）；`CicaTavern.assetIndex().cached` 是已下载列表，可能不存在。不保存本地地址。玩家主动检查后确认更新，只下载缺失或损坏的文件。服务器清单更新中断时仍可使用上次安装的版本。不会授权卡脚本联网，官方工坊不收远程执行的代码。

## 要注意

- 卡片界面（回复里的网页界面）的代码放在世界书里标题以 @frame-ui 开头的条目里；能调用的函数见 api/cicatavern.md 和 api/tavern-helper.md。
- 立绘、场景图、CG、表情包、规则书的图是文件包的一部分，不在卡里：见 cicapack。
- 脚本不从网上加载代码；用到发消息、调模型、联网时，投稿时要写理由。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `file-too-big` | error（投不了稿） | 减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。 |
| `card-unreadable` | error（投不了稿） | 角色卡要是带 chara 或 ccv3 数据的 PNG、角色卡 JSON，或者用 pack 打出来的 .cicapack。 |
| `pack-manifest` | error（投不了稿） | 文件包里要有 cicatavern-pack.json，format 写 cicatavern-card-pack，card 写 card.json 或 card.png：pack 会补一个最小的。 |
| `card-check-error` | error（投不了稿） | 照这一条的说明改卡；在 CicaTavern 里「检查这张卡」能看到同样的结果和修改建议。 |
| `remote-code` | error（投不了稿） | 把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。 |
| `scripts-why-missing` | error（投不了稿） | 在投稿时的「脚本」一步，给发消息、调模型、联网各写一句为什么需要。 |
| `scripts-present` | info（审核时人会看） | 审核时会读代码，和写的理由对照：只做写明的事。 |
| `prompt-code` | info（审核时人会看） | 提示词里像脚本的文字可能让模型写出带脚本的界面：不需要就删掉。 |
| `schema-skipped` | info（审核时人会看） | 要查卡里 MVU 变量规则，在工具旁边运行 npm i quickjs-emscripten 再查；不装的话导入 CicaTavern 后用「检查这张卡」。 |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
