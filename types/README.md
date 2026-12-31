# 类型检查

代码是 JavaScript，类型写在注释和这里的 `.d.ts` 里，由 TypeScript 检查，应用运行时不读。检查：`node --test test/types.test.mjs`（几秒）。

- `tsconfig.server.json`：`server/`，按 Node 18（安卓应用自带的版本）的函数检查。
- `tsconfig.shared.json`：`web/shared/`，网页和服务器共用，两边独有的东西都不能用。
- `tsconfig.page.json`：`web/` 其余，按 Chrome 80 的函数检查，加上 `web/index.html` 替旧手机补上的（写在 `runtime-page.d.ts`）。
- `tsconfig.strict.json`：每个参数都要写类型的文件，逐个列出；这里的 `.d.ts` 自己有没有写错也由它查。
- 数据：`usage`（用量）、`settings`（设置和供应商）、`chat`（对话、楼层、记忆）、`card`、`worldbook`、`plot`（角色卡、世界书、剧本）。`plugin-api.d.ts` 是给插件和卡的作者看的 `CicaTavern` 对象，工具包里的 `api/cicatavern.d.ts` 从它生成。
- `unchecked.txt`：还没检查过的旧文件。**只减不增**，新文件不进这里。

规矩：

1. 一个文件要么整个检查，要么不检查：第一行写 `// @ts-check`。不用 `@ts-nocheck`。
2. 不知道是什么就写 `unknown`，用之前先判断。卡、插件和模型给的内容都是这样。不要为了通过到处写 `any`。
3. 类型不代替运行时的检查。读旧存档、导入卡片时的清洗函数都要留着。
4. 补类型的提交不改行为。发现 bug 另开提交，并配测试。

给旧文件补类型：`node scripts/types.mjs check <文件>` 看它的报错，改到没有；第一行加 `// @ts-check`；`node scripts/types.mjs settle` 把它从名单里划掉；`node scripts/types.mjs same` 确认除了注释，代码没有变。`left` 按报错数列出还没检查的文件。

---

The code is JavaScript; its types are in comments and in the `.d.ts` files here, checked by TypeScript and never read by the running app. Check with `node --test test/types.test.mjs` (seconds). A file is checked when its first line is `// @ts-check`; `unchecked.txt` names the old ones that are not yet, and only gets shorter. Write `unknown` for what a card, a plugin or a model hands over, and look before using it. Types never replace the checks made at run time, and a commit that adds types changes no behaviour. To go through an old file: `node scripts/types.mjs check <file>`, put the marker on its first line, `settle`, and `same` to see that nothing but comments changed.
