<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.0.1 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 扩展（extension）

适用：CicaTavern 4.0.1 起。直接在应用页面里运行的代码。没有隔离，所以工坊里的每一版都有人读完代码才上架。怎么写、收什么、不收什么见 tutorial/12-扩展.md。只发文件给别人用时，access、hosts、source 可以不写；投稿必须写 access。应用 4.0.0 能装这种文件，工坊里的扩展要 4.0.1 起。

- 文件：.cicaext（一个 zip，最大 20 MB，解开后最大 100 MB、5000 个文件），最外面是 manifest.json
- Schema：[schema/extension.schema.json](schema/extension.schema.json)（`node tools/cica-workshop.mjs schema extension` 也能打印）
- 检查：`node tools/cica-workshop.mjs check <文件或文件夹> --json`

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| format | string | 必填 | 固定为 "cicatavern-extension" | 写 cicatavern-extension |
| version | integer | 必填 | 固定为 1 | 格式版本，写 1 |
| id | string | 必填 | 格式 `^[a-z0-9][a-z0-9-]{1,63}$` | 更新、存的设置都靠它认，定了别改。工坊里一个 id 只属于一个条目 |
| name | string | 必填 | 最多 60 字 | 名字 |
| about | string |  | 最多 2000 字 | 安装窗口里的说明：做什么、会改哪里 |
| release | string |  | 最多 30 字 | 你的版本号，写成 1.0.0 这样；投稿时和条目的版本要一样 |
| main | string |  |  | 入口，标准的 ES 模块，不写是 index.js |
| style | string |  |  | 一张样式表，启用时加上，停用时拿掉 |
| app | object |  |  | 应用的版本 |
| app.min | string |  |  | 最低要哪一版 |
| app.tested | string |  |  | 在哪一版上测过 |
| access | object |  |  | 用到什么，各写一句为什么。玩家装之前看得到，审核时对着代码核实 |
| access.keys | string |  | 最多 300 字 | 用到你的 API 密钥 |
| access.net | string |  | 最多 300 字 | 联网，连接下面这些地址 |
| access.data | string |  | 最多 300 字 | 导出或恢复整机数据 |
| access.look | string |  | 最多 300 字 | 改界面和消息的样子 |
| access.chats | string |  | 最多 300 字 | 读你的聊天和角色卡 |
| access.edit | string |  | 最多 300 字 | 改聊天、卡、世界书或预设 |
| access.send | string |  | 最多 300 字 | 改你发出去的话，或替你发送 |
| access.model | string |  | 最多 300 字 | 调用模型，会花你的额度 |
| access.settings | string |  | 最多 300 字 | 改应用的设置 |
| hosts | array |  | 最多 50 项 | 连接哪些地址，写成 example.com 这样，*.example.com 表示它下面的所有名字。写了 access.net 就要写它 |
| hosts[] | string |  |  | 地址 |
| source | string |  | 最多 300 字 | 源代码在哪，https 开头 |

## 要注意

- `access` 只列出会用到什么，应用不靠它限制扩展：页面上写的是「审核时确认它会用到这些」。
- 更新时 `access` 或 `hosts` 多了东西，玩家要先看过才更新。
