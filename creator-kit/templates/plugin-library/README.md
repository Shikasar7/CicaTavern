# 样板：plugin-library（新建和修改角色卡、世界书、人设、预设的插件）

一个插件「雨夜书店」：在右栏放一块面板，点一下装好一套故事：一本世界书、一张挂着它的角色卡、你在里面的人设、一个加了文风的预设。能改店名，也能整套收回。

演示：

- `CicaTavern.books.create`、`characters.create`、`personas.create`、`presets.create`：新建四样东西。角色卡的 `worldbook` 写世界书的名字，建好就挂上了；
- `presets.get` 读出这段对话正在用的预设，加一条再存成新的，原来那个不动；
- `presets.use`、`personas.use`：只换这段对话用的，别的对话不变。换用不算改动，先记下原来用的，收回时再换回去；
- `characters.update`、`books.get`、`books.replace`：改自己做的东西，玩家自己加的条目留着；
- 每次写都给一个 `changeId`，记下来，「整套收回」用 `CicaTavern.changes.undo` 一个个撤销；写 `conflicts: 'mine'`，玩家后来改过的地方不动；
- 没做成时看 `error.code`：`taken` 是重名，`busy` 是回复正在写。

应用读代码认出它能做的事：「新建、修改、切换和删除预设」「新建、修改、切换和删除你的人设」「新建、修改和删除角色卡（不删对话）」「新建、修改和删除世界书，改哪些书在用」「在右栏放一块面板」。这些装时列出来，用的时候不问；玩家能在插件的「权限」里一项项关掉，也能在提示里或「改动和回收站」里撤销。投稿时不用写理由。

## 文件

| 文件 | 是什么 |
| --- | --- |
| `plugin.json` | 插件的骨架。页面的位置写成 `"@file src/panel.html"`，打包时换成文件内容 |
| `src/panel.html` | 右栏面板，故事的内容和代码都在里面 |

## 装上

先在工具包根目录打包：`node tools/cica-workshop.mjs pack templates/plugin-library`，得到 `templates/plugin-library.json`。设置 → 更多 → 插件 →「从文件安装…」，选它，再打开。开一段对话，右栏「状态」下面有「雨夜书店」。

这四组接口是 4.0.0 起才有的，更早的应用装不上它。

## 改成自己的

1. 故事的内容在 `src/panel.html` 开头的 `story`、`PERSONA`、`STYLE` 里，换成你的。
2. 改 `plugin.json` 的 `name`、`about` 和面板的 `title`，`release` 里的 `id` 改成你打算用的条目名。
3. 要给角色卡带头像：把图片取成 `Blob`，写在 `characters.create` 的 `avatar` 里，PNG、JPG、WebP 都行。
4. `node tools/cica-workshop.mjs check <你的文件夹>` 查到没有 error，再 `pack`。

详见 [tutorial/05](../../tutorial/05-插件.md)。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的插件归你自己。
