# Your persona, styles and presets

This is where you say who you are in the story, choose the voice it is written in, and set the rules it follows. If you changed something and nothing happened, read the second section below first.

## Start here

| What you want | Where to go |
| --- | --- |
| Write your own name and description | **Settings → Writing → Your persona** |
| Change the prose or point of view, stop the model acting for you or repeating itself | “Quick toggles”, to the left of the input box |
| Use style instructions you wrote yourself | **Settings → Writing → Style** |
| Switch to another preset, or edit its entries | “Presets” at the bottom of the left pane |
| Get longer or shorter replies, or a story in another language | **Settings → Writing → Language & length** |
| Keep certain words out | **Settings → Writing → Blocked words** |

A preset is a set of rules that tells the model how to write. The built-in “Basic preset” is good enough, so there is no rush to find another.

## Why a change has no effect yet

When you start a chat, the card, your persona, the style, the preset and the constant lorebook entries are put together and written at the very start of that chat. The app calls this the fixed prefix. Every turn after that sends the same beginning, which is what gets you the cheap cache price (text the model has already read costs less when it is read again).

So when you change any of these, **new chats use the new version right away, but a chat you are already playing keeps the one it started with** until you click to switch it:

| What you changed | How to use it in the chat you are playing |
| --- | --- |
| Picked another persona or style | Select it in its window and click “Use in this chat” |
| Edited the text of the persona or style in use | “Apply to this chat” appears at the top of the window. Click it |
| Picked another preset | Select it in the preset window and click “Use in this chat” |
| Changed an option of the Basic preset, or an entry marked “Prefix” | Click “Apply to this chat” at the top of the preset window |
| Changed something in “Quick toggles” | Just click “Apply”. This chat and all new chats use it |
| Changed the writing language | Click “Save”, then **Settings → More → Rebuild this chat's prefix** |
| Changed the card's description or a constant lorebook entry | Click “Apply to this chat” in the window where you edited it |

Open the chat before you click, and wait until no reply is being written. What is already written stays the same. Only the next turn is a little slower and costs a little more. “Make default” and “Set as default for new chats” do not change a chat you are already playing.

These need no applying:

- From the next turn: reply length, model and thinking, preset entries marked “Each turn”, and lorebook entries triggered by keywords.
- Right away: “Status bar” in the Basic preset, and blocked words that only change what you see.

“Apply to this chat” only appears if that chat was open while you made the change, and it is gone after you refresh the page. If you don't see it, or can't tell which kind of change you made, use **Settings → More → Rebuild this chat's prefix**. It rewrites the beginning from the current card, settings and preset. It does not change which persona, style and preset the chat uses. To switch those, you still click “Use in this chat”.

## Describe yourself

In “Your persona”, fill in “Name” and “Persona description”: who you are, what you look like, how you know the character. A few sentences will do. It saves by itself when you leave the box.

To be a different person on different cards, click “New” and write a few more personas. Then open “Cards that pick it” and tick the cards for each one. Cards with no persona picked use the one marked “Default”. Styles are assigned to cards the same way.

## Choose a style

“Style” in the Basic preset offers Cinematic, Classical, Light novel, Earthy and more. Rest the mouse on a button to see a sample. On a phone, tap it. Once you pick one, the model stops following the tone of the greeting.

These buttons do nothing when you use an imported preset. Go to **Settings → Writing → Style** instead, click “Built-in styles”, and click “Add to list” on the ones you like. Then click “Make default” or assign it to a card. For a chat you are already playing, click “Use in this chat”. Styles set here work with any preset, so set the buttons in the Basic preset to “None”, or the two sets of instructions will compete.

![The Basic preset in the preset window: buttons such as “Save as snapshot” at the top, options such as point of view and style below](../img/presets.webp)

## Which preset to use

| Your situation | Which one |
| --- | --- |
| Just starting | “Basic preset”, the default for new chats |
| Mostly playing in visual novel mode | “Visual novel preset”: more dialogue, shorter paragraphs |
| You have a SillyTavern preset you like | Click “Import”, then “Set as default for new chats” |
| You want a different one for a single card | Open a chat with that card and click “Use for new chats on …” in the preset window |

If you want to try big changes without breaking anything, click “Save as snapshot” first and edit that copy.

## Common problems

- **You wrote a persona, but the story ignores it**: some cards name the player themselves, and then your description is left out. Open “Cards that pick it”, tick this card, and start a new chat. For a chat you are already playing, click “Duplicate”, then click “Use in this chat” on the new copy. [Details, in Chinese](../reference/writing.md#writing-persona)
- **You changed the reply length and nothing changed**: if “Story length” in the Basic preset has a range, that range wins. The length is a request, not a hard limit, and the model may not follow it. [Details](../reference/writing.md#writing-reply-length)
- **“Quick toggles” is missing**: with an imported preset, first click “Quick” to the right of an entry in the preset window to add the ones you use often. [Details](../reference/writing.md#preset-quick)
- **You changed the interface language, but the story is still in Chinese**: the interface and the story are set separately. “Writing language” decides what the story is written in. [Details](../reference/writing.md#writing-language)
- **The model keeps speaking for you**: set “Don't act for you” to “Strict”, then click “Apply”. [Details](../reference/writing.md#preset-basic-options)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/writing.md)

[← Read, write, retry](chat.md) · [Contents](../../guide.en.md) · [Keeping long stories in order →](memory.md)
