<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.2.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 主题（theme）

适用：CicaTavern 3.2.0 起。一整套样子，分「界面」（ui）和「视觉小说」（vn）两部分，可以只做一部分。只有数值、颜色和图片，没有 CSS，也没有代码。

- 文件：theme.json
- Schema：[schema/theme.schema.json](schema/theme.schema.json)（`node tools/cica-workshop.mjs schema theme` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string | 必填 | 固定为 "cicatavern-theme" | 写 cicatavern-theme |
| version | integer | 必填 | 固定为 1 | 格式版本，写 1 |
| name | string |  | 最多 30 字 | 主题名 |
| ui | object |  |  | 界面（不做就不写） |
| ui.light | object | 必填 |  | 浅色的 12 个颜色 |
| ui.light.bg | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 页面底色，写成 #rrggbb |
| ui.light.pane | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 两侧的栏，写成 #rrggbb |
| ui.light.surface | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 卡片和状态栏，写成 #rrggbb |
| ui.light.raised | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 窗口、菜单和输入框，写成 #rrggbb |
| ui.light.line | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 分隔线，写成 #rrggbb |
| ui.light.line-soft | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 更淡的分隔线，写成 #rrggbb |
| ui.light.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 正文文字，写成 #rrggbb |
| ui.light.muted | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 次要文字，写成 #rrggbb |
| ui.light.faint | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 提示文字，写成 #rrggbb |
| ui.light.accent | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 强调色：按钮、链接、选中，写成 #rrggbb |
| ui.light.accent-ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 写在强调色上的字，写成 #rrggbb |
| ui.light.lamp | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 正文里的对白，写成 #rrggbb |
| ui.dark | object | 必填 |  | 深色的 12 个颜色 |
| ui.dark.bg | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 页面底色，写成 #rrggbb |
| ui.dark.pane | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 两侧的栏，写成 #rrggbb |
| ui.dark.surface | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 卡片和状态栏，写成 #rrggbb |
| ui.dark.raised | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 窗口、菜单和输入框，写成 #rrggbb |
| ui.dark.line | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 分隔线，写成 #rrggbb |
| ui.dark.line-soft | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 更淡的分隔线，写成 #rrggbb |
| ui.dark.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 正文文字，写成 #rrggbb |
| ui.dark.muted | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 次要文字，写成 #rrggbb |
| ui.dark.faint | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 提示文字，写成 #rrggbb |
| ui.dark.accent | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 强调色：按钮、链接、选中，写成 #rrggbb |
| ui.dark.accent-ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 写在强调色上的字，写成 #rrggbb |
| ui.dark.lamp | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 正文里的对白，写成 #rrggbb |
| ui.float | boolean |  |  | 两侧的栏做成浮起来的卡片，离窗口边一点距离 |
| ui.solid | integer |  | 最大 100；最小 30 | 面板的不透明度，百分比。太透、字看不清时应用会自动加厚（不写是 100） |
| ui.blur | integer |  | 最大 40；最小 0 | 面板背后的模糊，像素（不写是 0） |
| ui.round | integer |  | 最大 220；最小 0 | 圆角，原来大小的百分之几；0 是直角（不写是 100） |
| ui.line | integer |  | 最大 3；最小 0 | 边线粗细，像素（不写是 1） |
| ui.shadow | integer |  | 最大 200；最小 0 | 阴影深浅，原来的百分之几（不写是 100） |
| ui.gloss | integer |  | 最大 100；最小 0 | 面板上沿的高光，百分比（不写是 0） |
| ui.font | string |  | 之一：song、hei、kai、fang | 界面的字体，不写就是应用原来的 |
| ui.story | string |  | 之一：song、hei、kai、fang | 正文的字体；玩家在自己设备上选过字体的，以玩家选的为准 |
| ui.wall | object |  |  | 背景图，浅色、深色各一张，可以只放一张或不放 |
| ui.wall.light | string |  |  | 图片名：pictures 里的一个 |
| ui.wall.dark | string |  |  | 图片名：pictures 里的一个 |
| ui.wall.opacity | integer |  | 最大 100；最小 5 | 背景图的不透明度，百分比 |
| vn | object |  |  | 视觉小说（不做就不写） |
| vn.base | string | 必填 | 之一：plain、ink、console、bold、glass | 底子：排法、字体和战斗界面照它来 |
| vn.palette | string |  |  | 底子自己的配色：ink 有 ink、qing；console 有 blue、teal、plum；bold 有 gold、ice、night |
| vn.nameAt | string |  | 之一：side、out | 底子是 glass 时，角色名放在哪：side 左边一栏，out 框外，不写是框内上方 |
| vn.bar | boolean |  |  | 对话框贴着底边，从左铺到右 |
| vn.quote | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 对白的颜色，写成 #rrggbb；不写用对话框的强调色 |
| vn.font | string |  | 之一：song、hei、kai、fang | 对话框正文的字体 |
| vn.motion | string |  | 之一：none、soft、spring | 选项出现的动效：none 没有，soft 柔和，spring 回弹；不写照底子 |
| vn.box | object |  |  | 对话框（不写就照底子） |
| vn.box.fill | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 底色，写成 #rrggbb |
| vn.box.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 字的颜色 |
| vn.box.accent | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 强调色：选中、数值条、小标记 |
| vn.box.edge | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 边线的颜色 |
| vn.box.solid | integer |  | 最大 100；最小 0 | 底色的不透明度，百分比。后面是什么图都要看得清字，不够时应用会自动加厚（不写是 88） |
| vn.box.blur | integer |  | 最大 40；最小 0 | 背后的模糊，像素（不写是 10） |
| vn.box.round | integer |  | 最大 40；最小 0 | 圆角，像素（不写是 14） |
| vn.box.line | integer |  | 最大 6；最小 0 | 边线粗细，像素（不写是 1） |
| vn.box.shadow | integer |  | 最大 100；最小 0 | 阴影，百分比（不写是 40） |
| vn.box.frame | object |  |  | 边框图，按九宫格切 |
| vn.box.frame.picture | string | 必填 |  | 图片名：pictures 里的一个 |
| vn.box.frame.slice | integer |  | 最大 50；最小 1 | 从图的四边各切进去百分之几当边框（不写是 30） |
| vn.box.frame.size | integer |  | 最大 80；最小 4 | 边框画多宽，像素（不写是 24） |
| vn.box.frame.under | integer |  | 最大 100；最小 0 | 底色伸进边框底下多深，边框宽度的百分之几（不写是 60） |
| vn.box.frame.repeat | string |  | 之一：stretch、round | 四边怎么铺：stretch 拉伸，round 重复 |
| vn.name | object |  |  | 名牌（不写就照底子） |
| vn.name.fill | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 底色，写成 #rrggbb |
| vn.name.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 字的颜色 |
| vn.name.accent | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 强调色：选中、数值条、小标记 |
| vn.name.edge | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 边线的颜色 |
| vn.name.solid | integer |  | 最大 100；最小 0 | 底色的不透明度，百分比。后面是什么图都要看得清字，不够时应用会自动加厚（不写是 88） |
| vn.name.blur | integer |  | 最大 40；最小 0 | 背后的模糊，像素（不写是 10） |
| vn.name.round | integer |  | 最大 40；最小 0 | 圆角，像素（不写是 14） |
| vn.name.line | integer |  | 最大 6；最小 0 | 边线粗细，像素（不写是 1） |
| vn.name.shadow | integer |  | 最大 100；最小 0 | 阴影，百分比（不写是 40） |
| vn.name.frame | object |  |  | 边框图，按九宫格切 |
| vn.name.frame.picture | string | 必填 |  | 图片名：pictures 里的一个 |
| vn.name.frame.slice | integer |  | 最大 50；最小 1 | 从图的四边各切进去百分之几当边框（不写是 30） |
| vn.name.frame.size | integer |  | 最大 80；最小 4 | 边框画多宽，像素（不写是 24） |
| vn.name.frame.under | integer |  | 最大 100；最小 0 | 底色伸进边框底下多深，边框宽度的百分之几（不写是 60） |
| vn.name.frame.repeat | string |  | 之一：stretch、round | 四边怎么铺：stretch 拉伸，round 重复 |
| vn.choice | object |  |  | 行动选项（不写就照底子） |
| vn.choice.fill | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 底色，写成 #rrggbb |
| vn.choice.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 字的颜色 |
| vn.choice.accent | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 强调色：选中、数值条、小标记 |
| vn.choice.edge | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 边线的颜色 |
| vn.choice.solid | integer |  | 最大 100；最小 0 | 底色的不透明度，百分比。后面是什么图都要看得清字，不够时应用会自动加厚（不写是 88） |
| vn.choice.blur | integer |  | 最大 40；最小 0 | 背后的模糊，像素（不写是 10） |
| vn.choice.round | integer |  | 最大 40；最小 0 | 圆角，像素（不写是 14） |
| vn.choice.line | integer |  | 最大 6；最小 0 | 边线粗细，像素（不写是 1） |
| vn.choice.shadow | integer |  | 最大 100；最小 0 | 阴影，百分比（不写是 40） |
| vn.choice.frame | object |  |  | 边框图，按九宫格切 |
| vn.choice.frame.picture | string | 必填 |  | 图片名：pictures 里的一个 |
| vn.choice.frame.slice | integer |  | 最大 50；最小 1 | 从图的四边各切进去百分之几当边框（不写是 30） |
| vn.choice.frame.size | integer |  | 最大 80；最小 4 | 边框画多宽，像素（不写是 24） |
| vn.choice.frame.under | integer |  | 最大 100；最小 0 | 底色伸进边框底下多深，边框宽度的百分之几（不写是 60） |
| vn.choice.frame.repeat | string |  | 之一：stretch、round | 四边怎么铺：stretch 拉伸，round 重复 |
| vn.hud | object |  |  | 数值卡、时间和右上角的按钮（不写就照底子） |
| vn.hud.fill | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 底色，写成 #rrggbb |
| vn.hud.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 字的颜色 |
| vn.hud.accent | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 强调色：选中、数值条、小标记 |
| vn.hud.edge | string |  | 格式 `^#[0-9a-fA-F]{6}$` | 边线的颜色 |
| vn.hud.solid | integer |  | 最大 100；最小 0 | 底色的不透明度，百分比。后面是什么图都要看得清字，不够时应用会自动加厚（不写是 88） |
| vn.hud.blur | integer |  | 最大 40；最小 0 | 背后的模糊，像素（不写是 10） |
| vn.hud.round | integer |  | 最大 40；最小 0 | 圆角，像素（不写是 14） |
| vn.hud.line | integer |  | 最大 6；最小 0 | 边线粗细，像素（不写是 1） |
| vn.hud.shadow | integer |  | 最大 100；最小 0 | 阴影，百分比（不写是 40） |
| vn.hud.frame | object |  |  | 边框图，按九宫格切 |
| vn.hud.frame.picture | string | 必填 |  | 图片名：pictures 里的一个 |
| vn.hud.frame.slice | integer |  | 最大 50；最小 1 | 从图的四边各切进去百分之几当边框（不写是 30） |
| vn.hud.frame.size | integer |  | 最大 80；最小 4 | 边框画多宽，像素（不写是 24） |
| vn.hud.frame.under | integer |  | 最大 100；最小 0 | 底色伸进边框底下多深，边框宽度的百分之几（不写是 60） |
| vn.hud.frame.repeat | string |  | 之一：stretch、round | 四边怎么铺：stretch 拉伸，round 重复 |
| pictures | object |  |  | 图片：名字自己起，值是 data URL。背景图每张最大 5 MB，边框图每张最大 1 MB，加起来最大 14 MB |
| pictures.* | string |  | 格式 `^data:image/(png\|jpeg\|webp);base64,` | data URL |

## 要注意

- ui 和 vn 至少要有一个。视觉小说不分浅色深色。
- 边框图（frame）按九宫格切：四角不变形，四边拉伸或重复，中间不画，垫的是这一块自己的底色，所以字总在检查过的颜色上。
- 图片按全年龄的标准审核。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `theme-invalid` | error（投不了稿） | 主题文件要是 format 为 cicatavern-theme 的 JSON，ui（界面）和 vn（视觉小说）至少有一个，图片写在 pictures 里。 |
| `theme-contrast` | warn（多半有问题） | 这些字在自己的底色上不好认：拉开明暗，对比度至少 4.5。视觉小说里不好认的字，应用会自动换成黑或白。 |
| `theme-pictures` | info（审核时人会看） | 主题里的背景图和边框图按全年龄的标准审核。 |
| `theme-unused` | warn（多半有问题） | pictures 里有图没被用到，应用装上时会去掉：删掉它，或者在 wall、frame 里写上它的名字。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
