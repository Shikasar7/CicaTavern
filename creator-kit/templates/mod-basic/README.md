# 样板：mod-basic（给工坊里一张卡做的 mod）

给工坊里的一张卡加一个地点：一条世界书条目「茶馆」，再加一个开场白。不改原卡别的地方。

- 文件：`mod.json`（格式见 [spec/mod.md](../../spec/mod.md)）。
- `for`：给哪张卡，写工坊里的条目编号「作者短名.条目名」。**一定要改成真实的编号**，样板里的 `your-handle.target-card` 只是占位。
- `id`：这个 mod 自己以后在工坊的编号（可选）。写了的话，本地试装的和以后从工坊装的认作同一个，后装的替换前一个。
- `forVersion`：适用原卡的哪些版本（可选），比如 `>=1.0.0`。本地试装时只提示、不拦。
- 要带立绘、场景图等，照文件包的布局放进 `sprites/`、`scenes/` 等文件夹，并在 `mod.json` 的 `pack` 里写明（见 [spec/mod.md](../../spec/mod.md)）。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/mod-basic --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new mod-basic 我的文件夹`。没有 error 就能导入试；要交出去的文件：`node tools/cica-workshop.mjs pack templates/mod-basic`，得到 `mod-basic.cicamod`。

## 在本机试

先从工坊装上 `for` 写的那张卡，再到 CicaTavern 的「创意工坊 → 已安装 → 从文件装 mod…」选 `.cicamod`。装上的标「本地 · 未审核」，在那张卡下面能开关、卸载；改了再装一次就替换。要 CicaTavern 3.0.0 起。

做 mod 要原卡的许可允许改编，且原作者没有关掉「接受 mod」。投稿在应用里那张卡的「做成 mod…」里做，它只认你在卡上直接做的改动：手写的 `.cicamod` 现在只能用来本机试，投稿前要把同样的改动在应用里做到卡上（见 [教程 06](../../tutorial/06-给工坊里的卡做%20mod.md)）。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
