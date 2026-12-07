<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.0.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 界面配色（palette）

适用：CicaTavern 3.0.0 起。应用界面的一套颜色：浅色、深色各 12 个，都要有。字要看得清：审核会量对比度。

- 文件：palette.json
- Schema：[schema/palette.schema.json](schema/palette.schema.json)（`node tools/cica-workshop.mjs schema palette` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string |  | 固定为 "cicatavern-palette" | 写 cicatavern-palette |
| version | integer |  | 固定为 1 | 格式版本，写 1 |
| name | string |  |  | 配色名 |
| light | object | 必填 |  | 浅色 |
| light.bg | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 bg，写成 #rrggbb |
| light.pane | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 pane，写成 #rrggbb |
| light.surface | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 surface，写成 #rrggbb |
| light.raised | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 raised，写成 #rrggbb |
| light.line | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 line，写成 #rrggbb |
| light.line-soft | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 line-soft，写成 #rrggbb |
| light.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 ink，写成 #rrggbb |
| light.muted | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 muted，写成 #rrggbb |
| light.faint | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 faint，写成 #rrggbb |
| light.accent | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 accent，写成 #rrggbb |
| light.accent-ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 accent-ink，写成 #rrggbb |
| light.lamp | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 lamp，写成 #rrggbb |
| dark | object | 必填 |  | 深色 |
| dark.bg | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 bg，写成 #rrggbb |
| dark.pane | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 pane，写成 #rrggbb |
| dark.surface | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 surface，写成 #rrggbb |
| dark.raised | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 raised，写成 #rrggbb |
| dark.line | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 line，写成 #rrggbb |
| dark.line-soft | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 line-soft，写成 #rrggbb |
| dark.ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 ink，写成 #rrggbb |
| dark.muted | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 muted，写成 #rrggbb |
| dark.faint | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 faint，写成 #rrggbb |
| dark.accent | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 accent，写成 #rrggbb |
| dark.accent-ink | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 accent-ink，写成 #rrggbb |
| dark.lamp | string | 必填 | 格式 `^#[0-9a-fA-F]{6}$` | 颜色 lamp，写成 #rrggbb |
| backdrop | string |  | 格式 `^data:image/(png\|jpeg\|webp);base64,` | 背景图，data URL（最大 12 MB） |
| backdropOpacity | number |  | 最大 1；最小 0 | 背景图的不透明度，0 到 1 |

## 要注意

- bg、pane、surface、raised、line、line-soft、ink、muted、faint、accent、accent-ink、lamp：bg 是底色，ink 是正文，muted、faint 是次要的字，accent 是强调色，accent-ink 是强调色上的字。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `palette-invalid` | error（投不了稿） | 配色文件要是 format 为 cicatavern-palette 的 JSON，浅色、深色的 12 个颜色都要有。 |
| `palette-contrast` | warn（多半有问题） | 这些颜色在它的底色上不好认：拉开明暗，对比度至少 4.5。 |
| `palette-picture` | info（审核时人会看） | 背景图按全年龄的标准审核。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
