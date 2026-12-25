# 授权

这个工具包分三种授权：

- **检查和打包命令**（`tools/` 里的 `cica-workshop.mjs`）：[GNU AGPL-3.0](tools/LICENSE)（只限这一版，AGPL-3.0-only），和 CicaTavern 应用一样。它是用应用的代码打包出来的；源代码在 CicaTavern 仓库（<https://github.com/Shikasar7/CicaTavern>）的 `scripts/creator-kit-cli.mjs`、`scripts/creator-kit.mjs` 和 `server/`。
- **样板**（`templates/` 和 `examples/` 里的全部文件）：MIT，全文见 [templates/LICENSE](templates/LICENSE)。
- **打码页**（`mosaic/mosaic.html`）：MIT，和样板同一份授权（全文见 [templates/LICENSE](templates/LICENSE)）。它是单独写的网页，不含应用的代码。
- **文档**（`README.md`、`AGENTS.md`、`AGENTS.en.md`、`RULES.md`、`llms.txt`、`tutorial/` 里的教程，`spec/`、`api/`、`skills/` 里生成的说明）：[知识共享 署名 4.0 国际（CC BY 4.0）](https://creativecommons.org/licenses/by/4.0/legalcode.zh-hans)。可以转载、改写、用于任何用途，要署名「CicaTavern 创作者工具包」并附上授权链接。

用工具和样板做出来、投到工坊的作品，归你自己，用什么授权由你在投稿时选，不受这几个授权约束：用 `check`、`pack` 处理你的文件，不会让你的作品变成 AGPL。

## License (English)

- **The check and pack command** (`tools/cica-workshop.mjs`): [GNU AGPL-3.0](tools/LICENSE) (this version only, AGPL-3.0-only), as the CicaTavern app is. It is bundled from the app's code; the source is in the CicaTavern repository (<https://github.com/Shikasar7/CicaTavern>): `scripts/creator-kit-cli.mjs`, `scripts/creator-kit.mjs` and `server/`.
- **Templates** (everything in `templates/` and `examples/`): MIT, see [templates/LICENSE](templates/LICENSE).
- **The mosaic page** (`mosaic/mosaic.html`): MIT, the same license as the templates (see [templates/LICENSE](templates/LICENSE)). It is a page written on its own and contains none of the app's code.
- **Documentation** (`README.md`, `AGENTS.md`, `AGENTS.en.md`, `RULES.md`, `llms.txt`, the tutorials in `tutorial/`, and the generated `spec/`, `api/` and `skills/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit "CicaTavern 创作者工具包" (CicaTavern Creator Kit) with a link to the license.

What you make with the tool and the templates and submit to the Workshop is yours, under whatever license you choose when you submit it; none of these licenses applies to it. Running `check` or `pack` on your files does not make your work AGPL.
