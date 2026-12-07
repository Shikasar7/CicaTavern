<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.0.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 文件包（带素材的卡）（cicapack）

适用：CicaTavern 3.0.0 起。zip 里有：card.png 或 card.json（卡本身）、cicatavern-pack.json（清单：带了哪些部分）、files.json（每个文件的大小和 SHA-256），以及各部分的图（roster/、sprites/、scenes/、cgs/、stickers/、foes/、skills/、look/、images/）。files.json 由 pack 命令计算，不要手写。

- 文件：.cicapack：一个 zip。投到工坊的服务器最大 100 MB，官方源最大 500 MB；最多 4000 个文件，单张图最大 12 MB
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
| parts[] | string |  | 之一：roster、sprites、scenes、cgs、stickers、cover、look、images、rules、foes、skills、regex、settings | 部分 |
| sprites | object |  |  | 立绘和表情（parts 里有 sprites 时） |
| scenes | array |  |  | 场景图（parts 里有 scenes 时） |
| scenes[] | object |  |  | 一张场景图 |
| cgs | array |  |  | CG 分组（parts 里有 cgs 时） |
| cgs[] | object |  |  | 一组 CG |
| images | object |  |  | 界面图：名字 → 文件名（parts 里有 images 时）；卡片界面用 CicaTavern.assetUrl({ image }) 取 |

## 要注意

- 最方便的做法：在 CicaTavern 里把卡做好，用「导出角色卡 → 带上图片和设置」导出，再照这个清单改。
- files.json 列出包里每个文件；多一个、少一个或者指纹对不上，都装不上。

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
