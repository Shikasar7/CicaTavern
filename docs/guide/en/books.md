# Lorebooks and regex

A lorebook is a set of entries about the story's world, sent to the model when they are needed. A regex finds and replaces text by a rule. It can change what you see or what is sent to the model. Lorebooks and regexes built into a card work as soon as you import it, so you can leave them alone. Come back to this chapter when you want to add your own, or when an entry does not behave.

## Do this first

To give a card a separate lorebook:

1. Select the card in the left pane.
2. Click “Import a card, lorebook or preset” and choose the lorebook's `.json` file.
3. Open **Settings → Lorebooks & state → Attached lorebooks** and tick the book.
4. Click “Save”. If the book has constant entries and a chat is open, the app asks whether to apply them to this chat. Choose OK to use them right away.

A lorebook that is imported but not ticked does nothing.

## Blue and green lights

SillyTavern's blue and green lights are called “Constant” and “Keyword” here. You see the word after each entry's name.

| | Constant (blue) | Keyword (green) |
| --- | --- | --- |
| When it is sent | Every turn | Only when recent messages mention a keyword |
| What to put in it | The basic rules of the world, people who are always present | A person, a place, an object |
| Does it take up context | Always, and compacting does not remove it | Only when mentioned |
| When a change takes effect | At once in new chats; in a chat you are already playing, click “Apply to this chat” | Next turn |

If you are not sure, use Keyword. Keep only a few short entries constant: you pay for them every turn.

To change an entry, click “Lorebook” next to “Character card” in the left pane, choose a book, click ✎ to the right of the entry and change its “Trigger”. An entry can have several keywords, separated by commas. Include nicknames and short forms.

![The “Lorebook” window with a constant entry expanded](../img/books.webp)

## Why an entry was not sent

After a turn, look for “Lorebook: N” under your own message. Click it to see the entries added in that turn. If the line is not there, none were added. If the entry you want is missing, check these in order:

1. The book is not attached. In the lorebook window, see whether the book is marked “In use”, and whether the entry is switched on.
2. No keyword came up recently. By default the app searches only the last 4 messages and what you just typed. Anything earlier does not count.
3. It was sent a few turns ago. It is still in the history where the model can see it, so by default it is not sent again within 6 turns. This is normal.
4. The entry has “Secondary keywords”. Such an entry usually needs a word from both sets.
5. The entry has “Only triggered by other entries” ticked, and “Lorebook recursion” is off by default. Turn recursion on only if the book's author says it is needed.
6. It is a constant entry that you changed but have not applied to this chat.

To search further back, raise “Lorebook scans the last N messages” in **Settings → Lorebooks & state → Scanning & state**. To change this for one book only, set “Scan depth” in that book's “Lorebook settings”. A higher number also lets in more entries that have nothing to do with the scene.

## Use one lorebook with several cards

- With some cards: select the book in the lorebook window, expand “Cards using it” and tick the cards.
- With every card: expand “Lorebook settings” and turn on “Global: every chat uses it”.
- To use the lorebook built into a card: open it, click “Copy out as its own lorebook”, then attach it as above.

If you do not want to write entries one by one, click “Edit by chat” and say "fill in the missing keywords for the character entries". You see each change before and after, and only the ones you tick are made. If you have a novel, you can have a lorebook made from it ([Details, in Chinese](../reference/books.md#book-novel)). A long novel costs a fair amount, so check the usage estimate first.

## Which side a regex changes

Every regex has a “Changes” setting. Get this one right first:

| Changes | What you see | What the model gets | Used for |
| --- | --- | --- | --- |
| “Display only” | Changed | Not changed | Hiding a block of code, styling text |
| “Prompt only” | Not changed | Changed | Keeping status bars and the like from the model, to save context |
| “Display and prompt” | Changed | Changed | Replacing a word, removing a pet phrase |

For your own regexes, “Display only” is usually right, and it does not affect the cost. After you change either of the other two kinds, the next turn is a little slower and costs a little more. The original text of the chat is never altered: turn the regex off and everything looks as it did.

## Add your own regex

1. Open **Settings → Writing → Regex** and choose on the left where to put it. “Global” applies to every chat; a card's name applies to that card only.
2. Click “+ New regex” and fill in “Find” and “Replace with”. Leave “Replace with” empty to delete what is found.
3. Look at “Test” below. It tries the regex on the latest reply and shows how many matches there are, what you will see and what the model will get.
4. If it looks right, click “Add”.

If you cannot write regular expressions, click “Edit by chat” and say "put the text inside 【】 in small coloured boxes".

To use a regex with certain cards only, click “New” at the top left to make a regex set, then tick those cards under “Cards using it”. When an author's update replaces a card, regexes stored in the card are replaced too. Regex sets are not, so they are the safer place for your own.

![The “Regex” window. On the left: global, the preset's, the card's own, and regex sets](../img/regex.webp)

## Common problems

- **You changed a constant entry and the story did not change**: click “Apply to this chat” at the top of the lorebook window. [Details](../reference/books.md#book-constant-keyword)
- **Your edits to entries are gone after updating a card**: the card's built-in lorebook is replaced by the one in the new file. Put your own entries in a separate book and attach it. [Details](../reference/books.md#book-mount)
- **You imported regexes and nothing happens**: a regex set works only once it is attached to a card. Then check whether “Applies to” is set to “AI replies” or “Your messages”, and see in “Test” how many matches there are. [Details](../reference/books.md#regex-edit)
- **The app says the pattern is invalid**: usually a bracket is not closed, or the pattern is written for another programming language. The quickest fix is to have “Edit by chat” write it again. [Details](../reference/errors.md#err-regex-invalid)
- **A lorebook will not import**: most likely you chose a card or preset file. [Details](../reference/errors.md#err-import-worldbook)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/books.md)

[← Managing cards](cards.md) · [Contents](../../guide.en.md) · [Create a card →](create.md)
