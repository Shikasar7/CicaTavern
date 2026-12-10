<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 3.1.0 的代码生成（web/compat.js 的 @api 注释），不要手改：改应用代码再生成。 -->

# CicaTavern 对象

适用：CicaTavern 3.0.0 起（插件的 plugin、panel、settingsPage 要 3.0.0 起；卡用的 frameUi、assetUrl、assetIndex 2.9.1 起就有）。卡片界面、卡脚本和插件的框架里有一个全局的 `CicaTavern`，是 CicaTavern 自己的功能（酒馆助手的函数见 [tavern-helper.md](tavern-helper.md)）。在 SillyTavern 里没有它：写成 `window.CicaTavern?.sheet?.()` 这样，两边都能用。

「谁能用」：卡 = 卡自己的框架（卡片界面、卡脚本）；插件 = 插件的框架；别处调用会失败。

| 名字 | 写法 | 谁能用 | 做什么 |
| --- | --- | --- | --- |
| `compat` | `CicaTavern.compat → { app, target, functions }` | 都可以 | 这是哪个应用；target 写明只兼容酒馆助手 4.x 的一部分；functions 是这里有的酒馆助手函数名 |
| `openSlab` | `CicaTavern.openSlab() → Promise<boolean>` | 卡 | 打开卡的随身册（养成）；只在玩家刚在这个框架里点过之后有效，返回打开了没有 |
| `spar` | `CicaTavern.spar(name, { practice?, tier? }) → Promise<{ ok, error? }>` | 卡 | 和卡的敌人图鉴里叫 name 的那个切磋；practice 为 true 是试招（不记结果，要先在框架里点一下）；tier 是 'normal'、'elite'（默认）或 'boss'；不会抛错 |
| `assetUrl` | `CicaTavern.assetUrl(ask) → string` | 卡 | 卡自己的一张图的地址，没有就是空字符串。ask 是 { sprite, expression?, outfit? }、{ scene }、{ cg, index? }、{ image }、{ avatar: true } 之一；只给一个字符串时先找人物的立绘、再找场景。卡有几种画风时，立绘和 CG 按这一条消息上的画风给（这种画风没有的退回默认那张） |
| `assetIndex` | `CicaTavern.assetIndex() → { avatar, characters, scenes, cgs, images, style, styles }` | 卡 | 卡的全部图，按人物、场景、CG、界面图列出地址，给人物志、地图、CG 画廊用；卡有几种画风时 style 是这一条消息上整体用的画风 id，styles 是卡的画风（id、name、note、samples 例图地址），立绘和 CG 都按这条消息上的画风给 |
| `frameUi` | `CicaTavern.frameUi → boolean` | 卡 | 应用有没有把卡片界面代码（标题为 @frame-ui 的世界书条目）放进这个框架；为 true 时卡自己不用再读那个条目 |
| `sheet` | `CicaTavern.sheet() → object 或 null` | 卡 | 玩家的角色表（等级、属性、技能、装备、队伍、钱），和游戏菜单里看到的一样，每次给一份拷贝；卡没开游戏规则时是 null。只读：要改就改卡的变量 |
| `onSheet` | `CicaTavern.onSheet(fn) → stop()` | 卡 | 角色表每次变了就调用 fn；返回的函数用来停止 |
| `switchHero` | `CicaTavern.switchHero(name) → Promise<boolean>` | 卡 | 群像卡：从下一轮起扮演另一位主角，和游戏菜单里的「切换」一样；name 不是主角之一就不换 |
| `plugin.post` | `CicaTavern.plugin.post(data) → Promise` | 插件 | 发给同一个插件的其他框架（脚本、面板、设置页），它们用 plugin.onMessage 收到 |
| `plugin.onMessage` | `CicaTavern.plugin.onMessage(fn) → stop()` | 插件 | 收同一个插件其他框架发来的消息；返回的函数用来停止 |
| `panel.open` | `CicaTavern.panel.open() → Promise` | 插件 | 打开插件在右栏的面板（要声明 panel） |
| `panel.close` | `CicaTavern.panel.close() → Promise` | 插件 | 关上插件的面板（要声明 panel） |
| `panel.setTitle` | `CicaTavern.panel.setTitle(text) → Promise` | 插件 | 改面板的标题，最多 30 个字（要声明 panel） |
| `settingsPage.open` | `CicaTavern.settingsPage.open() → Promise` | 插件 | 打开插件在 设置 → 更多 → 插件 里的设置页（要声明 settings） |
