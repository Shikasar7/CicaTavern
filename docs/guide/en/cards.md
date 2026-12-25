# Managing cards

This chapter covers sorting a large collection of character cards, switching to an author's new version, and where to look first when the status bar or the numbers go wrong. Most of it is in the “⋯” menu to the right of each card in the left pane.

## What you want to do, and where to click

| What you want to do | Where |
| --- | --- |
| Keep the cards you play most at the top | “⋯” → “Pin to top” |
| Sort cards into groups | “⋯” → pick a group under “Move to group”, or “New group…” |
| See only your favourites | “⋯” → “Star”, then click ☆ to the right of the search box |
| Sort by name, last played or size | The sort button at the far right of the “Character card” heading |
| Put a card away for now | “⋯” → “Archive” |
| Switch to the author's new version | Import the new file and choose “Update this card” |
| Send a card to someone, or keep a copy | “⋯” → one of the formats under “Export card” |

![The “⋯” menu of a card](../img/card-menu.webp)

## Tidy up the list

To arrange cards by dragging, first set the sort order to “Manual”. On a computer, press on a card and drag it. On a phone, press and hold first, then drag. To move a card to another group, use “Move to group”.

If you no longer play a card, use “Archive” instead of deleting it. It goes under “Archived” at the bottom of the list with its chats and settings intact. “Restore to list” brings it back at any time. If you delete a card by mistake, click “Undo” in the message, or restore it within 30 days in **Settings → More → Changes and recycle bin**. Its sprites, saves and chats come back with it.

## Update a card and keep your chats

1. If you have edited this card yourself, export a copy first. Updating replaces the card's text, its built-in lorebook and its regexes with those in the new file.
2. Click “Import a card, lorebook or preset” in the left pane and choose the new version's file.
3. When “… is here already” appears, click “Update this card”. Your chats, picture and voice settings, character roster and groups are all kept.
4. Open an earlier chat and click **Settings → More → Rebuild this chat's prefix**.

A card's setting is written into a chat when the chat starts. If you skip step 4, old chats keep following the old setting. Rebuilding does not change the history; the next turn is a little slower and costs a little more. New chats need nothing.

If that window did not appear, the two cards' names do not match and the file was imported as a new card. A `v1.6` or `v1.7` at the end of the name does not count.

## What an asset pack is

Some authors keep large pictures and videos online. Only their cards have “Download or update asset pack…” in the “⋯” menu.

Click it and the app first tells you which site it downloads from and how big the download is. Nothing starts until you confirm. The download then runs in the background, and “Asset downloads” shows its progress. When it is done, open the chat again and the pictures appear.

Cards with animated CGs offer two items. To use less data, choose “Use still images only (remove cached videos)…”; you can add the videos later. Downloads connect straight to the author's site and do not use the proxy set in the app.

## Which export format to choose

| Format | When to use it |
| --- | --- |
| “PNG image” | Works almost everywhere, SillyTavern included. The card needs a picture |
| “JSON file” | When the card has no picture |
| “With pictures and settings…” | For another CicaTavern. Takes the sprites, scene pictures and roster along. Recommended for changing devices |
| “.charx file” | To give SillyTavern or RisuAI the card and the main character's sprites in one go |

None of these include chats. To move your chats as well, see [Phone and computer together](devices.md).

## The status bar does not show

First look at “State” at the top of the right pane. On a phone, tap the icon at the far right of the top bar to open it.

- It says “(This card has no state variables)”: this card has no numbers to show. Nothing is broken.
- There are numbers, but no status bar under the reply: click “Status bar” in the right pane to see it. If “Don't repeat the status bar under replies” is ticked below, untick it. With an imported preset, no status bar is laid out under replies automatically; switch to the Basic preset for that.
- The card's own status bar is blank or does not respond: open “⋯” → “Card UI permissions…” and check whether scripts are turned off. Then check that “Load the Tavern Helper libraries” is ticked in **Settings → More → Privacy & network**, and open the chat again. This also happens when something the card loads from the internet cannot be reached.

## The numbers do not change, or are wrong

Affection, money, location and similar values are called variables. The model updates them at the end of each turn, and sometimes it forgets one or gets it wrong.

- The update is missing: by default the app asks for it again right away. If that fails, “Write variables” appears under the reply. Click it.
- It says “… didn't update this round”: click “Fix”. The model rewrites only the variables and leaves the story alone. If you do not like the result, click “Undo”.
- No warning, but the numbers do not match the story: click “⋯” → “Check this round's variables” on the latest reply.
- Only one number is off: click “Edit” under “State” in the right pane, change it and click “Save”. This is free.

The first three each send one request, and they only work on the latest turn. If you see a warning, fix it before you play on.

![When variables did not update, “Fix” appears under the reply; afterwards you can “Undo”](../img/vars.webp)

## A card's scripts do not work

Some cards come with scripts for SillyTavern's Tavern Helper. Their buttons, small windows and opening pages depend on them, and most work as they are. If something is wrong, click “⋯” → “Check this card” and expand “Tavern Helper scripts (N)”. It lists the features that are not available here.

- You need a missing feature: click “Redo by talking” next to that script and have the guide make something similar.
- A script gets in the way, or you do not trust it: click “Turn scripts off” in “Card UI permissions…”. Your chats are not affected. If you clicked the wrong answer when the app asked for permission, change it here too.

## Common problems

- **A PNG will not import, and the app says it has no card data in it**: a chat app or website compressed the picture and the card data was lost. Download the original from where the author published it. [Details, in Chinese](../reference/errors.md#err-import-card)
- **You deleted a card and its chats disappeared**: the chats still exist. Import the card again, then go to **Settings → More → Storage** and attach the chats to it. [Details](../reference/cards.md#card-delete-chats)
- **An asset pack fails to download**: check that your browser can open that site, then click download again. Files you already have are not downloaded twice. [Details](../reference/errors.md#err-card-asset-pack)
- **You changed something in “Edit card” but an old chat stays the same**: click “Apply to this chat” at the top of the window. [Details](../reference/cards.md#card-edit-prefix)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/cards.md)

[← Appearance and reading](looks.md) · [Contents](../../guide.en.md) · [Lorebooks and regex →](books.md)
