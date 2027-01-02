<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.1.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 文件包（带素材的卡）（cicapack）

适用：CicaTavern 3.0.0 起。zip 里有：card.png 或 card.json（卡本身）、cicatavern-pack.json（清单：带了哪些部分）、files.json（每个文件的大小和 SHA-256），以及各部分的图（roster/、sprites/、scenes/、cgs/、stickers/、foes/、skills/、look/、images/）。files.json 由 pack 命令计算，不要手写。

- 文件：.cicapack：一个 zip。投到官方工坊最大 500 MB（在线提交和「只导出文件」一样），第三方源最大 100 MB；最多 4000 个文件，单张图最大 12 MB
- Schema：[schema/cicapack.schema.json](schema/cicapack.schema.json)（`node tools/cica-workshop.mjs schema cicapack` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string | 必填 | 固定为 "cicatavern-card-pack" | 写 cicatavern-card-pack |
| version | integer |  | 固定为 1 | 格式版本，写 1 |
| name | string |  |  | 卡名 |
| card | string |  | 之一：card.png、card.json | 卡的文件：card.png 或 card.json |
| parts | array |  |  | 带了哪些部分 |
| parts[] | string |  | 之一：roster、sprites、scenes、cgs、stickers、cover、look、images、files、rules、foes、skills、regex、settings | 部分 |
| sprites | object |  |  | 立绘和表情（parts 里有 sprites 时）；每张图的记录可以有 styles：{ 画风id: { file, live? } }，是同一张图的别的画风 |
| closet | object |  |  | 换装间里的东西（4.0.0 起，parts 里有 sprites 时）：自己加的表情和动作，每套衣服自己的表情。更旧的应用跳过这一项，别的照装 |
| closet.moods | object |  |  | 人物 id → 这个人自己加的表情和动作 |
| closet.moods.* | array |  | 最多 24 项 | 按显示的顺序 |
| closet.moods.*[] | object |  |  | 一个表情或动作 |
| closet.moods.*[].id | string |  | 格式 `^x[a-z]{9}$` | 编号：x 加 9 个小写字母，自己编，同一个人不重复；没有编号的这一项会被跳过 |
| closet.moods.*[].name | string |  | 最多 20 字 | 名字，剧情里写【人名\|名字】时用这张图；没有名字的这一项会被跳过 |
| closet.moods.*[].kind | string |  | 之一：face、pose | face 只改脸，pose 连姿势一起改 |
| closet.moods.*[].tags | string |  | 最多 400 字 | 画成什么样，英文 tag；可以不写 |
| closet.own | object |  |  | 人物 id → { 编号: 图 }：穿平时衣服的图，记录和 expressions 里的一样 |
| closet.dressed | object |  |  | 人物 id → { 衣柜里这套的 id: { 表情: 图 } }：这套衣服的表情图；表情写 smile 这类英文名，或者上面的编号 |
| scenes | array |  |  | 场景图（parts 里有 scenes 时） |
| scenes[] | object |  |  | 一张场景图 |
| cgs | array |  |  | CG 分组（parts 里有 cgs 时）；一组可以有 styles：{ 画风id: [文件名…] }，是这组的别的画风 |
| cgs[] | object |  |  | 一组 CG |
| cgs[].when | object |  |  | 出现条件（3.1.0 起）：满足时才把这组列给模型。写法同剧本出口的 needs |
| cgs[].when.vars | array |  |  | 变量条件，全部满足才算（最多 4 条） |
| cgs[].when.vars[] | object |  |  | 一条变量条件 |
| cgs[].when.vars[].path | string |  |  | 变量路径，如 主角.出身 |
| cgs[].when.vars[].op | string |  | 之一：>=、>、<=、<、=、!= | 比较 |
| cgs[].when.vars[].value | string |  |  | 比较的值（数字或文字） |
| cgs[].when.plot | string |  |  | 这个剧本（剧本的 id）正在跑时才列；seen、unseen 说的是这个剧本里的幕 |
| cgs[].when.seen | string |  |  | 剧本里走过这一幕（幕的 id）之后才列 |
| cgs[].when.unseen | string |  |  | 剧本走到这一幕（幕的 id）之前才列 |
| cgs[].keys | array |  |  | 关键词（3.1.0 起，最多 12 个）：最近两轮或玩家这一轮的话里提到其中一个才列，并排在前面 |
| cgs[].keys[] | string |  |  | 一个词，最多 20 字 |
| images | object |  |  | 界面图：名字 → 文件名（parts 里有 images 时）；卡片界面用 CicaTavern.assetUrl({ image }) 取 |
| files | object |  |  | 附带文件（4.1.0 起，parts 里有 files 时）：名字 → files/ 里的文件名，什么格式都行，每个最多 64 MB，合计 256 MB、200 个。卡的脚本用 CicaTavern.assetUrl({ file }) 取。更旧的应用跳过这一项，别的照装 |
| styleVar | string |  | 最多 120 字 | 选画风的变量路径，比如「设定.画风」：值写画风的 id 或名字，变了就整张卡换过去（应用按变量取图，不进提示词） |
| styles | array |  | 最多 8 项 | 卡有哪几种画风（带了 sprites、cgs 或 images 时一起带上）；第一种是默认画风，它的图就是原来的位置（写在 file、pictures，别再写进 styles），其余画风的图挂在每张图的 styles 里 |
| styles[] | object |  |  | 一种画风 |
| styles[].id | string | 必填 | 格式 `^[a-z0-9][\w-]{0,23}$` | 画风的 id：小写字母或数字开头，字母、数字、_、-，最多 24 个 |
| styles[].name | string |  | 最多 24 字 | 给玩家看的名字（换画风、立绘页的开关上显示） |
| styles[].note | string |  | 最多 80 字 | 一句说明 |
| styles[].samples | array |  | 最多 6 项 | 例图：界面图（images）的名字，换画风时和 CicaTavern.assetIndex().styles 里给出地址 |
| styles[].samples[] | string |  |  | 界面图名 |

## 要注意

- 最方便的做法：在 CicaTavern 里把卡做好，用「导出角色卡 → 带上图片和设置」导出，再照这个清单改。
- files.json 列出包里每个文件；多一个、少一个或者指纹对不上，都装不上。
- 带附带文件（files）的包暂时不能投到官方工坊，可以把文件包直接发给别人。写法见 tutorial/03a-三维和游戏画面.md。
- 自己加的表情和动作：closet.moods.<人物id> 写 [{ id: "xabcdefghi", name: "坏笑", kind: "face", tags: "smirk" }]，图写在 closet.own.<人物id>.xabcdefghi，文件放在 sprites/。装到已有的卡上时，同一个人同名的算同一个，换成包里的图。衣柜里有、包里没有的那几套衣服会留着。
- 口型图（4.0.0 起）：立绘记录里写 live: { mouth: "文件名", mouthBox: [左, 上, 右, 下] }，文件放在 sprites/。mouthBox 是在原图上的比例（0 到 1），宽不超过 0.2、高不超过 0.1。口型图横排三格、每格一样宽，从左到右是微张、张开、圆唇；每格的宽高比和框在原图上的实际像素一致，总宽能被 3 整除，整张不超过 3072×1024。框的上面三分之一不会变，嘴要画在下面。格式不对时嘴不动，也不报错。
- 几种画风：sprites.<人物id> 写 { file, styles: { aurora: { file } } }，outfits、expressions 里的每张图也一样；cgs 里一组写 { name, pictures: [...], styles: { aurora: [...] } }。某种画风没有的图，玩家看到的是默认画风那张。立绘页每人一个画风开关，聊天页 ⋯ 里有「换画风…」。
- 只带别的画风的图（画风包）：立绘记录不写 file、只写 styles，CG 组不写 pictures、只写 styles，就只给卡里已有的那张图、那组 CG 补上这种画风；卡里没有的跳过。原卡没声明过 styles 的，应用在前面补一种「原来的画风」（id 是 default），就是卡原来的图；想自己给它起名，就把它写在 styles 的第一个，比如 [{ id: "ink", name: "水墨" }, { id: "aurora", name: "极光" }]。以后原卡更新时声明了自己的画风，就换成原卡写的。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `file-too-big` | error（投不了稿） | 减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。 |
| `card-unreadable` | error（投不了稿） | 角色卡要是带 chara 或 ccv3 数据的 PNG、角色卡 JSON，或者用 pack 打出来的 .cicapack。 |
| `pack-manifest` | error（投不了稿） | 文件包里要有 cicatavern-pack.json，format 写 cicatavern-card-pack，card 写 card.json 或 card.png：pack 会补一个最小的。 |
| `card-check-error` | error（投不了稿） | 照这一条的说明改卡；在 CicaTavern 里「检查这张卡」能看到同样的结果和修改建议。 |
| `remote-code` | error（投不了稿） | 把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。 |
| `scripts-present` | info（审核时人会看） | 审核时会读代码，和写的理由对照：只做写明的事。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
| `file-ref-unpacked` | error（投不了稿） | 用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。 |
