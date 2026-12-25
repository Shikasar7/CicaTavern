# Moving from SillyTavern

You can bring your character cards, presets, lorebooks, chats and personas. Most cards are ready to play once imported. This chapter covers where to find the files, what order to import them in, and what can't be brought over.

## Do this first

1. Click “Import a card, lorebook or preset” in the left pane and select your card, preset and lorebook files together.
2. After a preset is imported, the “Presets” window opens by itself. Select the one you normally use and click “Set as default for new chats”.
3. Go to **Settings → Writing → Your persona**, click “Import” and choose your SillyTavern persona backup. Then select the persona you use most and click “Make default”.
4. A lorebook you imported on its own has to be attached to a card. Select the card in the left pane, go to **Settings → Lorebooks & state → Attached lorebooks**, tick the lorebook and click “Save”. Lorebooks built into a card need nothing.
5. Bring your chats last. Select the card in the left pane, click “Import archive” next to “Chat”, and choose the `.jsonl` file.

Chats come last because an imported chat also counts as a new start. It uses the default preset, your persona and the attached lorebooks as they are at that moment.

## Where the files are

The default user's files are all in SillyTavern's `data/default-user` folder. You can also export them from its interface.

| What to bring | File | Where to import it |
| --- | --- | --- |
| Cards | PNG files in `characters` | “Import a card, lorebook or preset” in the left pane |
| Presets | JSON files in `OpenAI Settings` | Same as above |
| Lorebooks | JSON files in `worlds` | Same as above, then attach them to a card |
| Regex | JSON files exported from the Regex extension | Same as above. They go into the global regex scripts |
| Chats | `.jsonl` files in `chats`, one folder per character | Select the card, then click “Import archive” |
| Personas | The JSON file you get from "Backup" in Persona Management | **Settings → Writing → Your persona** |
| System prompts | JSON files exported from "Advanced Formatting" | **Settings → Writing → Style** |
| Global Tavern Helper scripts | JSON files exported from Tavern Helper | **Settings → Writing → Tavern Helper scripts**. They are off after importing: look through them before you turn them on |

On a computer you can also drag files straight into the window. It recognizes cards, presets, lorebooks, regex scripts and chats.

## What works and what doesn't

| | Works | Doesn't work |
| --- | --- | --- |
| Cards | Description, multiple greetings, built-in lorebook and regex, MVU variables (values that change, such as affection or money), status bars, most Tavern Helper scripts | Parts that rely on SillyTavern extensions |
| Presets | Entries, switches, order and built-in regex of Chat Completion presets | Text Completion presets (instruct and context templates); sampling parameters such as temperature |
| Lorebooks | Constant and keyword entries, secondary keywords, probability, order, insertion at depth, EJS templates | Groups, sticky, cooldown, delay, vectorized entries |
| Regex | Changing your input, changing replies, display only, prompt only | Scripts that act on slash commands or reasoning |
| Chats | Every turn, the other versions of each reply, variables, turns hidden with `/hide` | Reasoning, pictures, author's notes |
| Personas | Name and description | Avatar, insertion position and depth |

SillyTavern extensions can't be installed, and Quick Reply files aren't read. You can add the lines you use often again in **Settings → Writing → Quick replies**. There is also no group chat that brings several cards into one chat. If a single card contains several characters, see [Group chat and reading novels](group-novel.md).

Parameters such as temperature use the model's own defaults. To change them, fill them in under “Advanced” in the provider's settings.

## What feels different from SillyTavern

When you change a preset, a persona or a constant lorebook entry, chats already under way don't follow by themselves. You have to click to apply the change. This keeps the start of every request the same, so the part the model has already read is charged at the cheaper cache price. For what needs applying and where to click, see [Your persona, styles and presets](writing.md).

To carry on in SillyTavern, click ⇩ on the chat's row and choose “SillyTavern chat (.jsonl)”. It exports the branch you are looking at, including the other versions of its replies. [Details, in Chinese](../reference/from-sillytavern.md#chat-export-sillytavern)

## Common problems

- **A preset is marked “Partial support”**: some of its steps need an external extension and won't run here. Open the preset to see at the top which steps are missing. [Details](../reference/from-sillytavern.md#preset-import)
- **The same preset works less well here**: in the preset window, find “Entries after Chat History”, choose “Like SillyTavern”, then click “Apply to this chat”. [Details](../reference/writing.md#preset-post-mode)
- **Importing a long chat asks whether to compact it first**: it's best to agree. The model reads the whole chat once and writes a story summary. After that, each turn sends only the summary and the last two turns. You can still scroll up to the original text. [Details](../reference/from-sillytavern.md#chat-import-sillytavern)
- **It says you already have a card with the same name**: if this is a newer version, choose “Update this card”, and your chats are kept. To keep both, choose “Save as a new card”.
- **RisuAI cards**: you can import `.charx`, PNG and JSON files. Their built-in regex works, but trigger scripts and Lua don't run. [Details](../reference/from-sillytavern.md#risu-cards)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/from-sillytavern.md)

[← Start your first story](first-story.md) · [Contents](../../guide.en.md) · [Read, write, retry →](chat.md)
