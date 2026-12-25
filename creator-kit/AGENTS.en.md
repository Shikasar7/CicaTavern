# AGENTS.en.md: first page for coding agents

This repository: <https://github.com/CicaTavern-Workshop/creator-kit> (mirror in mainland China: <https://cnb.cool/cicatavern/workshop/creator-kit>).

You are helping an author make content for the CicaTavern Workshop. Work in the order below. The Chinese original is [AGENTS.md](AGENTS.md); where the two differ, the Chinese one is right. The tutorials and [RULES.md](RULES.md) are in Chinese for now.

## 1. Ask the author four things first

Ask before you start; do not guess:

1. **What kind of work**: a character card, a card with assets (a card pack), a card with a card interface, a plugin, a mod, a preset, a regex set, a world book, a writing style, a UI palette, a theme (UI and visual novel), a status-bar look or a genre pack. Each has a template and a format page (section 4).
2. **Rating and zone**: all ages, 15+ (some mild violence, horror and the like, nothing explicit), or 18+. All ages and 15+ go in the general zone (一般向); 18+ picks one of the three zones NSFW for all, NSFW male-oriented and NSFW female-oriented. The Abyss (深渊区) is not open yet and cannot be chosen.
3. **Whether it needs** a card interface (a web page inside replies), scripts, or game rules.
   - When the author says "status bar" (状态栏), ask which: the status bar the app draws from variables (no code; set up in 修改角色卡 → 状态栏), the card's own card interface (only in that card), or a plugin's panel in the right column (in every chat).
   - To show one of the card's values (gold, affection…), ask what the card calls it.
   - When changing a card that exists, ask whether it was made in the app's 「创作角色卡」 (the card wizard). If so, read [knowledge/forge-cards.md](knowledge/forge-cards.md) first: once you have changed it, the author must not press 「更新这张卡」 in the wizard again, or the wizard's draft puts back what you changed.
4. **The oldest CicaTavern version it must run on.** The Workshop and plugins need 3.0.0 or later; `@frame-ui` and `CicaTavern.assetUrl` need 2.9.1 or later. The version each interface and each ability came in is in the "从哪版起" (since) column of [api/cicatavern.md](api/cicatavern.md) and [api/tavern-helper.md](api/tavern-helper.md). A plugin that uses anything newer than 3.0.0 says so in its file: `"requires": { "app": "x.y.z" }` (see [spec/plugin.md](spec/plugin.md)).

## 2. Hard rules

- **Never load code from the network.** Every script in a card or plugin is written into the file. `<script src="https://...">`, `import('https://...')`, or running text fetched from the web as code: the official Workshop refuses all of these. Common libraries such as jQuery, lodash and Vue are the exception (recognized by library name). So are the two addresses a card with variables needs, written exactly so, with no `@version`: the MVU framework `https://testingcf.jsdelivr.net/gh/MagicalAstrogy/MagVarUpdate/artifact/bundle.js` and its variable rules `https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js` (the `card-mvu` template has both).
- **No real people.** No photos of real people, no real people in the story. Sexual content involving real people is never accepted.
- **18+ pictures**: no uncensored content. In a card or pack, any exposed genitals must be covered with an opaque censor (translucent or thin lines do not count). Censor them with the kit's `mosaic/mosaic.html` (double-click to open it in a browser; it works offline). You cannot judge the pictures for the author: ask the author to draw the boxes and check every picture themselves in that page before exporting; do not try to find or decide what needs covering yourself. **Thumbnails and previews must show no nudity, 18+ works included.** Characters must not look like minors.
- **Only use interfaces that exist.** The CicaTavern object is in [api/cicatavern.md](api/cicatavern.md), Tavern Helper's functions in [api/tavern-helper.md](api/tavern-helper.md) (do not use those marked 不支持, not supported), EJS template functions in [api/ejs.md](api/ejs.md); usage is in [tutorial/03](tutorial/03-卡片界面和状态栏.md) and [tutorial/05](tutorial/05-插件.md). Do not invent any. If unsure, ask the author, or write code that does nothing (rather than throwing) where an interface is missing.
- **Sending messages, calling the model, going online, changing requests and replies**: when you hand the work over, say why it needs each one; the author must give a reason for each when submitting.
- **Stay within the limits**: each kind's fields and limits are in [spec/](spec/README.md) (`node tools/cica-workshop.mjs schema <kind>` prints its JSON Schema); see also [RULES.md](RULES.md).

The full rules for what the Workshop accepts are in [RULES.md](RULES.md).

## 3. Workflow

The tool is `tools/cica-workshop.mjs`. It uses only modules built into Node 18 or later; run it from the kit's root.

1. **Read the knowledge base first**: open [knowledge/README.md](knowledge/README.md) and read the pages that bear on the job (for a card, at least [prompt-assembly](knowledge/prompt-assembly.md), [worldbook](knowledge/worldbook.md) and [writing](knowledge/writing.md); [mvu](knowledge/mvu.md) when it tracks values, [ejs](knowledge/ejs.md) for stages and conditions, [status-bar](knowledge/status-bar.md) for a status bar, [st-compat](knowledge/st-compat.md) when it is played in SillyTavern too). Each is two to four hundred lines: read one at a time, its 「要点」 (key points) at the top and 「常见错误」 (common mistakes) near the end first, the rest by heading. It says how CicaTavern really handles what a card holds; where that differs from SillyTavern, it wins. The pages are in Chinese.
2. **Settle this card's own design before touching a template**: write a few lines on what the player does each turn, what changes, what the story does differently once it has, and where it surprises. What to track, whether there are stages, whether anything is random, all follow from that; leave out what it does not need, and a card with no values at all can be a fine one. Show it to the author when they are there.
   **Templates teach format only**: where a field goes and what makes it run. Their variables, number of stages, odds, split into entries and looks were made up to show the format; they are neither advice nor a ceiling, and neither are the examples in the knowledge base. The app can do far more than the templates show: when something would suit the card better, look in the knowledge base and `api/` for a way to do it.
3. **Copy a template**: `node tools/cica-workshop.mjs new <template> <new folder>` (template names in the table in section 4; a kind works too, e.g. `new card`).
4. **Change it** following the kind's page in `spec/` and the matching tutorial; each template's README says what to change. Code can live in its own `.js` and `.html` files: write `"@file relative/path"` in the JSON and packing puts the file in.
5. **Check**: `node tools/cica-workshop.mjs check <folder or file> --json`. Each finding is `{ code, level, where, message, fix }`: fix every `error` as `fix` says and check again until none is left; `warn` is likely a problem, look at it; `info` is what a person looks at in review, pass it on to the author. The codes are in [spec/checks.md](spec/checks.md). These are the same checks the app runs before a submission and the Workshop's review runs. The whole report also has `uses` (what the code can do), `hosts` (the addresses it connects to), `requires` (a plugin's oldest app, worked out) and `requiredReasons` (with `--item <submission info.json>`: the abilities still without a reason; null without it). With `quickjs-emscripten` installed beside the tool (`npm i quickjs-emscripten`) it also checks a card's MVU variable rules.
6. **Pack**: `node tools/cica-workshop.mjs pack <folder>`: a card becomes a `.cicapack`, a mod a `.cicamod`, a plugin or other single-file work one `.json`. `@file` is put in, `files.json` worked out, and the result checked again.
6. **Try it in the app**: once check shows no error, import it into CicaTavern and look at it and at any errors.
   - A **mod** can only be tried on the card it is for **as installed from the Workshop** (创意工坊 → 已安装 → 从文件装 mod…, Workshop → Installed → Install a mod from a file); a card the author imported themselves will not take it. Without that card, ask the author to install the original card from the Workshop first. If you cannot try it yourself (no Workshop source, no such card), only run check and pack, and hand the `.cicamod` to the author to try. A hand-written `.cicamod` cannot be submitted as it is yet: the app submits a mod only through 「做成 mod…」 (Make into a mod…), from changes made to the card in the app, so tell the author that (tutorial 06).
   - If you can run CicaTavern yourself: import, open a chat and look, then open 「检查这张卡」 (Check this card, in the card's "⋯" menu) and look for 「会出错」 (will break).
   - If you cannot: give the file to the author, ask them to import it and to send back the toast text and any errors from Settings → More → Error log (设置 → 更多 → 错误日志), then fix.
   - Plugins: once installed, Settings → More → Plugins lists what the app read the code may do. Tell the author which items you expect and ask them to compare; an extra one means the code calls something you did not mean to.
   - A plugin file's `$schema` (where its format is described) and `$comment` (one line pointing back to this AGENTS.md) at its top are written by the app's 导出 (Export) and by `pack`, anew each time, and ignored on install. Given a plugin file, read those two lines first. The author's 「复制给 AI 的说明」 (Copy a note for your AI) button on a plugin gives you its name, the app version, its abilities, its `requires.app` and this kit's address. In a plugin's code, `CicaTavern.help?.()` (3.2.0 or later) returns the app's interfaces, abilities and this kit's address.
7. Hand over to the author: where the file is, how to import it, which abilities that need a reason it uses (sending messages, calling the model, going online, changing requests and replies), and what the author must look at themselves (pictures and rating). The author submits it in the app's 「发布」 (Publish) page; see [tutorial/10](tutorial/10-投稿和更新.md).

## 4. Where to look

| Work | Template | Format | Tutorial | Help entries |
| --- | --- | --- | --- | --- |
| Character card | `templates/card-basic` | [spec/card.md](spec/card.md) | [01](tutorial/01-第一张角色卡.md) | `#card-import`, `#card-edit`, `#card-check` |
| Card with variables | `templates/card-mvu` (for the format) | [spec/card.md](spec/card.md) | [mvu](knowledge/mvu.md), [ejs](knowledge/ejs.md), [status-bar](knowledge/status-bar.md) | `#mvu-variables`, `#mvu-status-bar`, `#card-ejs-template` |
| Card with assets | `templates/card-frame-ui` (one interface picture) | [spec/cicapack.md](spec/cicapack.md) | [02](tutorial/02-带素材的卡（文件包）.md) | `#card-export-pack`, `#card-import-zip` |
| Card interface | `templates/card-frame-ui` | [api/cicatavern.md](api/cicatavern.md) | [03](tutorial/03-卡片界面和状态栏.md) | `#card-ui-frames`, `#card-ui-permissions`, `#card-ui-sheet` |
| Game rules | `templates/card-game-rules` | [spec/card.md](spec/card.md) (`data.extensions.cicatavern.game`) | [04](tutorial/04-游戏规则.md) | `#game-rules`, `#game-skill-adds`, `#game-skill-free` |
| Plugin | `templates/plugin-panel`; one that changes requests and replies: `templates/plugin-transport`; one that draws the management board: `templates/plugin-sim-board`; one that makes and edits presets, personas, cards and lorebooks: `templates/plugin-library` | [spec/plugin.md](spec/plugin.md) | [05](tutorial/05-插件.md) | `#plugins`, `#plugins-make`, `#plugins-transport`, `#card-script-buttons` |
| Mod | `templates/mod-basic` | [spec/mod.md](spec/mod.md) | [06](tutorial/06-给工坊里的卡做%20mod.md) | `#workshop-make-mod`, `#workshop-mod-file` |
| Preset | `templates/preset` | [spec/preset.md](spec/preset.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#preset-import` |
| Regex set | `templates/regex` | [spec/regex.md](spec/regex.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#regex-import-export` |
| World book | `templates/worldbook` | [spec/worldbook.md](spec/worldbook.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#book-import` |
| Writing style | `templates/style` | [spec/style.md](spec/style.md) | [07](tutorial/07-预设、正则集、世界书、文风.md) | `#writing-style` |
| UI palette | `templates/palette` | [spec/palette.md](spec/palette.md) | [08](tutorial/08-界面配色和状态栏外观.md) | `#theme-my-palettes` |
| Theme | `templates/theme` | [spec/theme.md](spec/theme.md) | [08a](tutorial/08a-主题.md) | `#theme-packs` |
| Status-bar look | `templates/look` | [spec/look.md](spec/look.md) | [08](tutorial/08-界面配色和状态栏外观.md) | `#status-bar-look-library` |
| Venue (management play) | none; follow the example in the tutorial | [spec/card.md](spec/card.md) (`data.extensions.cicatavern.sim`) | [04a](tutorial/04a-模拟经营.md) | `#sim-gameplay`, `#sim-events`, `#sim-endings`, `#sim-edit` |
| Genre pack | `templates/genre` | [spec/genre.md](spec/genre.md) | [09](tutorial/09-题材包.md) | `#game-packs` |
| Extension (changes the app itself; not for the Workshop) | `templates/extension-bubbles`, `extension-tidy-send`, `extension-dice` | [12](tutorial/12-扩展.md), "文件" | [12](tutorial/12-扩展.md) | `#extensions`, `#extensions-make`, `#extensions-safe` |
| Submitting | | [spec/item.md](spec/item.md) (what the author fills in) | [10](tutorial/10-投稿和更新.md) (also new versions, withdrawing, appeals, the author key on a new device) | `#workshop-publish`, `#workshop-update-withdraw`, `#workshop-account`, `#workshop-adult` |

Interfaces: [api/cicatavern.md](api/cicatavern.md) (the CicaTavern object), [api/tavern-helper.md](api/tavern-helper.md) (Tavern Helper functions, which work on the page and on the server, and what each needs). [api/ejs.md](api/ejs.md) (what an EJS template can call, and the `@@` lines). Check codes: [spec/checks.md](spec/checks.md). The spec and api pages are in Chinese.

The knowledge base, [knowledge/](knowledge/README.md), holds what writing a card takes: how the card's fields, world book and preset become what the model reads, and how a preset's 「同酒馆」 entries are sent (prompt-assembly), world book entries (worldbook), macros, MVU variables (mvu), EJS templates (ejs), regex, status bars (status-bar), Tavern Helper scripts, and reading the model's thinking and the reasoning settings (scripts), cards made by the in-app card wizard (forge-cards), what to write and the stock phrases the app flags (writing), and SillyTavern differences (st-compat). Each page was checked against the app's code and says at which version.

The help file is `docs/help/features.md` in the CicaTavern repository (raw file: <https://raw.githubusercontent.com/Shikasar7/CicaTavern/main/docs/help/features.md>); search it for `{#entry-id}`. An index of every document is in [llms.txt](llms.txt).

## 5. Do not

- Do not submit for the author, and do not press 「提交审核」 (Submit for review) in the app.
- Do not create, read or export the author key.
- Do not edit the sizes and hashes in `files.json` by hand (`pack` works them out).
- Do not label 18+ work as all ages or 15+, and do not put adult content in the general zone.
- Do not use other people's work as material unless the author says they have permission. Borrowing ideas is fine; write the text and make the pictures yourself.

## Format cheat sheet

Only what the templates use; every number is taken from the app's code. **For a card, read only** "Character card", "Game rules", "Card interface code", "The card's pictures by name" and "Card pack", plus "Story values" at the end when it has variables; the long part in between is for plugins. The full field tables for each kind are in [spec/](spec/README.md).

**Character card (JSON)**: SillyTavern's V2/V3 format; `data.name` is required. The world book is `data.character_book.entries` (either set of field names is read: the card format's `keys`, `secondary_keys`, `enabled`, `insertion_order`, or a world book file's `key`, `keysecondary`, `disable`, `order`; the templates use the first). **A card with a world book needs `data.extensions.world`, exactly the same as `data.character_book.name`**: without it SillyTavern does not attach the book to the card when a player imports it, and no variable or EJS entry works there (CicaTavern does not read it, so trying the card here will not show it). Regex scripts are `data.extensions.regex_scripts`. When a card of the same name is already in the list, the import asks whether to update it or keep both.

**Game rules**: in `data.extensions.cicatavern.game`. `level` is `off` / `light` / `full`; `words` renames things; `start.skills` and `start.things` are the starting skills and items; `skills` gives each skill its kind (`strike`, `sweep`, `heal`…), `items` what each item does, `foes` is the bestiary. See [tutorial/04](tutorial/04-游戏规则.md). **When the card is already in the app, importing it again (update or keep both) keeps the rules the app has**: delete the old card before importing to try new rules. Foe pictures go in `foes/`, with `"parts": ["foes"]` and `"foes": { "foe name": "file name" }` in `cicatavern-pack.json`.

**Card interface code (`@frame-ui`)**:

- Put it in an entry of the card's own world book whose title (`comment`) is `@frame-ui`, with `enabled: false` (so the model never reads it). Long code may be split over several entries whose titles all start with `@frame-ui`; they are joined in order.
- A reply's HTML loads this code only if it contains `@frame-ui` (for example `<!-- @frame-ui -->`). That HTML usually comes from one of the card's regex scripts replacing a marker the model writes (`markdownOnly: true`, `placement: [2]`).
- The code **runs before the reply's HTML exists**: wait for `DOMContentLoaded` before looking for elements.
- `CicaTavern.frameUi` is true once the code is loaded. Only CicaTavern has this object; test `window.CicaTavern?.assetUrl` first.

**The card's pictures by name**: `CicaTavern.assetUrl({ image: 'name' })` (an interface picture from the pack), `{ avatar: true }` (the card's avatar), `{ sprite: 'character', expression: 'smile' }`, `{ scene: 'place' }`, `{ cg: 'group', index: 0 }`. An empty string when there is no such picture. The address changes at every start of the app: do not store it in variables.

**Card pack (zip)**: at the root, `card.json` (or `card.png`) and `cicatavern-pack.json`: `{ "format": "cicatavern-card-pack", "version": 1, "name": "card name", "card": "card.json", "parts": ["images"], "images": { "picture name": "banner.png" } }`, with the pictures under `images/`. Picture file names use only ASCII letters, digits, `-` and `_`, end in png, jpg or webp, are at most 12 MB each, at most 300 interface pictures; a picture's name is at most 40 characters. The whole pack is at most 500 MB and 4000 files.

**Plugin (JSON)**:

- `{ "format": "cicatavern-plugin", "version": 1, "name", "about", "scripts": [...], "pages": { "panel": { "title", "html" }, "settings": { "title", "html" }, "overlay": { "title", "html" } } }`. At least one script or one page.
- Set `requires.app` to 3.2.1 or later for `pages.overlay`. This host-managed page has no network, message bodies or regular frame APIs. Use the [isolated overlay API](api/cicatavern.md#overlay); reading lists, switching, invoking app UI and organizing cards or chats require separate permission.
- Optional `"release": { "id": "item-slug", "version": "0.2.0", "changes": "what changed" }`: the app uses it to recognize an installed older version and to fill in the update page. `id` is the item slug the author publishes under (without the author handle; ask the author, do not invent one). After each change raise `version` and say in `changes` what is new (at most 600 characters). The outer `version` is the format's and stays 1.
- Each script: `{ "type": "script", "id", "name", "enabled": true, "content": "code", "info", "button": { "enabled": true, "buttons": [{ "name": "button name", "visible": true }] }, "data": {} }`. Buttons go in `button.buttons`; the code hears one with `eventOn(getButtonEvent('button name'), fn)`.
- Limits: name 40 characters, `about` 1000, at most 20 scripts (8,000,000 characters of code in all), each page 2,000,000 characters, page title 30. A plugin with a panel or settings page over 500,000 characters, or more than 10 scripts, does not install whole on 3.1.0 and earlier.
- **Abilities are not declared**: the app reads the code and finds which functions it calls (changing variables, changing messages, going online…). Call them by their plain names; a name built at run time is not recognized and the call is blocked. Network access only reaches hosts whose full address is written in the code. **The app matches the text, comments and strings included**: `fetch(` in a comment adds 连接网络 (going online), and a function of your own named `generate` adds 调用模型 (calling the model).
- **Changing requests and replies** (ability `transport`, plugins only): a script calls `CicaTavern.transport.register({ priority, beforeRequest, afterResponse, onInterrupted })`. That script runs only on the server, in the plugin's own sandbox: no Tavern Helper functions, no page, no network; it reads its settings with `ctx.getStorage` / `ctx.getChatStorage` (read only). Each hook has 1.5 s per call and 3 s per turn in all; one that fails is skipped. It changes only what goes out this once, runs again on a regenerate, and a changed system prompt or history misses the prompt cache. The player agrees once per running app (the computer or phone it runs on; pages connected to it share the answer) before the first send. Fields and limits: [knowledge/scripts.md](knowledge/scripts.md), 「插件的请求钩子」; template `templates/plugin-transport`. Never use it to get around a provider's content checks.
- Messages between the plugin's scripts, panel and settings page: `CicaTavern.plugin.post(data)`, `CicaTavern.plugin.onMessage(fn)`. The panel: `CicaTavern.panel.open()` / `close()` / `setTitle(text)`. A page over the whole app (`pages.page` in the file, from 4.0.0: write `requires.app`): `CicaTavern.page.open()` / `close()` / `onChange(fn)`; closed, it is kept as it was, and it loads anew only for another chat.
- With other plugins (from 4.0.0: write `requires.app`): put `"provides": [{ "type": "contacts.list", "about": "联系人" }]` at the top level of the file; its script answers with `CicaTavern.plugins.handle(type, fn)` and tells the others with `emit(type, data)`. The other side finds it by `provides` in `list()`, then calls `request(id, type, data)` and `on(type, fn)`. An `id` differs on every device, so never write one into the code; always catch a failed `request` (`error.code`).
- The plugin's own numbers (ones the card does not have): `getVariables({ type: 'chat' })`, `insertOrAssignVariables({ key: value }, { type: 'chat' })`, kept per chat.
- **The card's values** (what its status bar shows, such as gold or affection; an MVU card's `stat_data`): see "Story values" below. **Writing a key of the same name into the chat's variables does not change them; the write is dropped.**
- A script starts about 0.8 seconds after a chat opens and is made anew each time the chat changes: **treat its start as "the chat just opened"**; do not wait for `CHAT_CHANGED`. The panel is rebuilt when the chat changes or the plugin is updated: it reads once itself when it opens. The settings page does not depend on a chat: it has no chat variables, and must not read the card's values. Scripts and the panel can both use `eventOn` and `Mvu` directly.
- Only the script hears its buttons (the panel learns of a click through the script's `plugin.post`). **Buttons cannot change at run time**: write their names in `button.buttons` from the start.
- `eventOn` and `CicaTavern.plugin.*` are not abilities; only reading variables is still listed as 读写这段故事的状态数值 (reads and changes the story's values).
- `insertOrAssignVariables` merges deeply: only the keys you give change. `getVariables({ type: 'chat' })` also holds the card's values: keep the plugin's things under one key of its own. Do not write `type: 'global'` (card interfaces in every chat then start with their scripts off).
- `localStorage`: one copy shared by all the plugin's windows, not per chat, kept across restarts, deleted on uninstall, at most 500,000 characters. Keep settings there and each chat's things in the chat's variables.
- **Telling the model something**: `injectPrompts([{ id, position: 'in_chat', depth: 0, role: 'system', content }], { once: true })`. The text goes into this turn's player message (inside `<卡脚本提示>`) and is kept in this chat. `once` goes with the next new turn only. Switching a plugin off or uninstalling it clears its injections from every chat; `once` is still the better choice: for something every turn needs, inject a `once` one again after each turn (`GENERATION_ENDED`). A `once` injection made while a reply is being written goes with the next turn (since 4.0.0; in 3.x it is removed with the turn being written, so hold it until the reply is done if you support 3.x).
- **Calling the model**: `generate` / `generateRaw` return text only and write nothing to the chat. A chat must be open and no reply being written; one at a time, at most 10 a minute; the player is asked the first time. A failure throws: use `try/catch` and do not retry by itself.
- **Choosing the model, rewriting a reply (4.0.0+)**: `CicaTavern.model.generate({ model, prompt, context })` uses a model the player picked: `'chat'`, `'helper'` (the helper model) or `'own'` (one the player gives this plugin; `model.pick()` opens the choice). Check `ready` in `model.list()` first; a missing one fails with `no-model` and is never swapped for another. A plugin never sees providers or keys: do not ask players for an API key or to install a modified app. To rewrite the latest reply use `CicaTavern.chat.addVersion(text, { nodeId })`: a new version the player can swipe back from. `chat.messages` reads the whole chat, `chat.info().style` the writing style, `memory.add/update/remove` write the memory book. Check `CicaTavern.has?.('model.generate')` first.
- In pages `alert` / `confirm` do not show (`confirm` returns `false`), files cannot be downloaded, and `navigator.clipboard` does not work; copy with `textarea.select()` + `document.execCommand('copy')`.

**Story values** (the same for card interfaces, card scripts and plugins):

- Read: `getVariables({ type: 'message', message_id: 'latest' })`. A value is at the top (`v.金币`) and under `v.stat_data` (`v.stat_data.金币`); either works. It is `undefined` when the card has no such value: handle that.
- Change:

  ```js
  const data = Mvu.getMvuData({ type: 'message', message_id: 'latest' })
  data.stat_data.金币 = (Number(data.stat_data.金币) || 0) + 10
  await Mvu.replaceMvuData(data, { type: 'message', message_id: 'latest' })
  ```

  Only changes to the latest floor are saved.
- Hearing changes: `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, fn)` fires when a reply is done, when the player edits values in 状态 (State), on a swipe, and when a card or plugin changes them. No need to poll.
- Ask the author what the card calls the value, or ask them to look at 状态 in the right column. Cards name things differently (金币, 银两, 灵石…); a plugin can let the player type the name in its settings page.
- Other events: `tavern_events.MESSAGE_RECEIVED` (a reply arrived), `MESSAGE_SENT`, `MESSAGE_EDITED`, `MESSAGE_SWIPED`, `MESSAGE_DELETED`, `CHAT_CHANGED`, `GENERATION_STARTED`, `GENERATION_ENDED`.
- A window's background is transparent and its text has the app theme's text colour (it follows when the player changes the theme). A plugin panel goes with that and mixes its other colours from it with `color-mix(in srgb, currentColor …%, transparent)`; for colours of your own, set the background and the text colour together. Do not use `prefers-color-scheme` to tell dark from light (it follows the system, not the app).
- Lay a panel out for 240 px wide. The window is as tall as its content and the panel box around it scrolls, so `position: sticky` does nothing: put a long list in its own scroll area with a height in px (and a scrollbar colour), and the main button above the list or right after it.
- A plugin arrives switched off; the author looks at what it may do in Settings → More → Plugins (设置 → 更多 → 插件) and turns it on.
