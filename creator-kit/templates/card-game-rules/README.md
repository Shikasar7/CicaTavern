# 样板：card-game-rules（带游戏规则的卡）

一张矿洞探险的卡，带一份游戏规则：检定、背包、回合制战斗、两个开局技能、三样开局物品、两种敌人。规则写在 `card.json` 的 `data.extensions.cicatavern.game` 里，跟着卡走。

- 文件：`card.json`（卡的字段见 [spec/card.md](../../spec/card.md)）。规则的写法见 [教程 04](../../tutorial/04-游戏规则.md)。
- `level`：`off`（关）、`light`（轻度：检定、背包、任务）、`full`（完整：再加战斗和等级）。
- `words`：这张卡的叫法。样板把「生命」叫「体力」、「首领」叫「巢母」。
- `start`：开局技能和开局物品；`skills` 给每个技能定种类，`items` 给物品定用处；`foes` 是敌人图鉴。
- 规则写不准时，在应用的规则窗口里设好再导出，最稳（见教程 04）。

## 检查和打包

在工具包根目录：

```
node tools/cica-workshop.mjs check templates/card-game-rules --json
```

复制成自己的再改：`node tools/cica-workshop.mjs new card-game-rules 我的文件夹`。没有 error 就能导入试：左栏「导入角色卡、世界书或预设」选 `card.json`。要带敌人的图，照教程 04 加 `foes/` 和 `cicatavern-pack.json`，再 `pack` 打成 `.cicapack`。

**改了规则再导入时**：卡已经在应用里的话，导入会保留应用里那份规则，文件里的新规则不会生效。先删掉旧卡再导入，或者直接在规则窗口里改。

授权：MIT（见 [../LICENSE](../LICENSE)）。照它做出来的作品归你自己。
