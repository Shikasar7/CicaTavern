<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.1.0 的代码生成（server/workshop/fields.mjs、checks.mjs），不要手改：改应用代码再生成。 -->

# 投稿时填的信息（item）

适用：CicaTavern 3.0.0 起。作者在应用里投稿时填写；工具包不做投稿。这里列出来，是让 agent 提前把介绍、标签、分级理由准备好交给作者。

- 文件：在 CicaTavern 的「发布」里填，不在作品文件里

## 字段

「必填」的缺了检查会报错；有上限的超了会被截掉或报错。没列出的字段原样保留、应用不读。

| 字段 | 类型 | 必填 | 限制 | 说明 |
| --- | --- | --- | --- | --- |
| slug | string | 必填 | 最多 48 字；格式 `^[a-z0-9][a-z0-9-]*$` | 条目名：小写字母、数字和连字符；编号是「作者短名.条目名」，定了不改 |
| name | string | 必填 | 最多 80 字 | 名字 |
| summary | string | 必填 | 最多 200 字 | 一句话简介 |
| description | string |  | 最多 2000 字 | 详细介绍 |
| version | string | 必填 | 格式 `^\d+\.\d+\.\d+` | 版本号，写成 1.0.0；更新时要比上一版大 |
| rating | string | 必填 | 之一：all、15、18 | 分级 |
| zone | string | 必填 | 之一：sfw、nsfw-all、nsfw-m、nsfw-f、abyss | 分区：全年龄和 15+ 只能是 sfw；18+ 在 nsfw-all、nsfw-m、nsfw-f 里选一个。abyss（深渊区）暂未开放，选了会报 abyss-closed |
| ratingWhy | array |  | 最多 6 项 | 分级理由 |
| ratingWhy[] | string |  | 最多 20 字 | 理由 |
| tags | array |  | 最多 8 项 | 标签 |
| tags[] | string |  | 最多 20 字 | 标签 |
| terms | object | 必填 |  | 许可 |
| terms.repost | boolean | 必填 |  | 允许转载 |
| terms.remix | boolean | 必填 |  | 允许改编（别人做 mod 要这一项） |
| terms.credit | boolean | 必填 |  | 转载、改编要署名 |
| terms.source | string | 必填 | 最多 80 字 | 来源：原创、同人（原作名）或获授权转载 |
| terms.basedOn | string |  |  | 改编自哪个工坊条目 |
| credits | array |  | 最多 10 项 | 贡献者：帮过忙的人，详情页上写「贡献者：名字（做了什么）」；不会出现在他们自己的作者主页上 |
| credits[] | object |  |  | 一位贡献者 |
| credits[].name | string | 必填 | 最多 30 字 | 名字 |
| credits[].role | string |  | 最多 30 字 | 做了什么，比如「牌堆扩充」 |
| credits[].handle | string |  | 最多 32 字；格式 `^[a-z0-9][a-z0-9-]*$` | 他在工坊的作者短名（填了，名字能点到他的作者主页，他也能给这个作品提交更新，由作者确认后发布） |
| scriptsWhy | object |  |  | 代码用到的能力各写一句为什么：send（自己发送）、model（调用模型）、net（联网）、prepare（发送前准备，只限插件）、transport（改写请求和回复，只限插件）、request（改写请求） |
| scriptsWhy.* | string |  | 最多 300 字 | 理由 |
| accessNote | string |  | 最多 600 字 | 扩展才有：给审核的人的说明，比如检查工具标出来的地方为什么要那样写。只有审核时看得到 |
| changes | string |  | 最多 600 字 | 这次改了什么（更新时） |

## 要注意

- 缩略图和预览图：每张最大 2 MB，最多 12 张预览图，一律不能有裸露。
- 种类：card、preset、style、worldbook、regex、mod、palette、theme、look、genre、plugin、extension。
