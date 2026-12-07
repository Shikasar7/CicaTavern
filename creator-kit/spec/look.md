<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.0.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 状态栏外观（look）

适用：CicaTavern 3.0.0 起。状态栏的样式（CSS）和装饰图。网上的图和字体、固定定位、状态栏以外的选择器都会被去掉。

- 文件：look.json
- Schema：[schema/look.schema.json](schema/look.schema.json)（`node tools/cica-workshop.mjs schema look` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string |  | 固定为 "cicatavern-look" | 写 cicatavern-look |
| version | integer |  | 固定为 1 | 格式版本，写 1 |
| name | string |  |  | 外观名 |
| skin | object | 必填 |  | 样式 |
| skin.name | string |  |  | 样式名 |
| skin.css | string | 必填 |  | 只写状态栏里的样式；装饰图用 var(--pic-…) 引用 |
| palette | object |  |  | 状态栏的配色 |
| pictures | object |  |  | 装饰图：名字写成 --pic-decor-…，值是 data URL（每张最大 2 MB） |
| pictures.* | string |  | 格式 `^data:image/(png\|jpeg\|webp);base64,` | data URL |

## 要注意

- 装饰图按全年龄的标准审核。

## 检查会报的

全部代码见 [checks.md](checks.md)。

| 代码 | 级别 | 怎么改 |
| --- | --- | --- |
| `json-unreadable` | error（投不了稿） | 这种作品的文件要是 UTF-8 的 JSON。 |
| `look-invalid` | error（投不了稿） | 外观文件要是 format 为 cicatavern-look 的 JSON：看 spec/look.md。 |
| `look-trimmed` | warn（多半有问题） | 样式里网上的图和字体、固定层、状态栏以外的选择器会被去掉：只写状态栏里的样式，图放进文件。 |
| `look-pictures` | info（审核时人会看） | 装饰图按全年龄的标准审核。 |
| `kit-outdated` | warn（多半有问题） | 这个检查工具比文件的格式旧：下载最新的创作者工具包再查。 |
