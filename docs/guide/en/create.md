# Create a card

Tell the app your idea. Its guide talks it through with you, then writes it up as a character card you can play. One sentence is enough to start, and so is a whole novel.

## Do this first

1. Click “Create a card” in the left pane, write a sentence about what you want and click “Start talking”. If nothing comes to mind, click “Give me ideas”.
2. Answer the guide's questions. Pick an option for each one, or click “None of these…” and write your own. The “Sketch” on the right fills in as you go.
3. When you feel it is about right, click “Good enough, make the plan”. Read the plan, and click “Add feedback” on any part that is off.
4. Click “Write it now” and wait while it works through the steps.
5. You end up at “Polish & avatar”. Look over the greeting, click “Save as character card”, then “Start a chat”.

![Talking an idea through: on the left, the writing samples the guide offers; on the right, the sketch taking shape](../img/forge-talk.webp)

## Where to put your effort

- **Talk it through**: this step deserves the most time. Options often come with a short sample passage. Pick the one you enjoy reading; you do not have to reason about it. You can edit the sketch on the right directly. Lock an item you are happy with and the guide will leave it alone.
- **Plan**: your last chance for big changes before the writing starts. If a relationship or a rule of the world is wrong, fixing it here takes far less than fixing it afterwards. You can add, edit and delete places, factions, characters and events yourself, without the model.
- **Status bar & front**: to adjust how the status bar looks, click “Next: status bar & front”. Otherwise skip it; you can change it later.
- **Write**: the world and characters come first, then the greetings. At the end the guide checks its own work for clichés and contradictions.
- **Polish & avatar**: for small flaws, click “Edit” and fix them yourself for free. If a whole passage is wrong, click “Rewrite with feedback”. You can have an avatar drawn or upload one. If you do neither, the app makes one with the name on it.

The sketch shows how far along it is (“N% complete”). At 75% the button for making the plan lights up. You can click it sooner, but the guide then has more to fill in for you.

## Which model to use, and how many requests

Write the card with the strongest model you have. You change it at the top right of the window. Weaker models tend to write clichés and miss parts of the format. You write a card once and play it for a long time, so the money is well spent.

| What you do | Requests, roughly |
| --- | --- |
| Talk it through | One per round |
| Make the plan | 1, plus 1 for each revision with your feedback |
| Write | About 5–7 for a card with one main character, plus 1 for each further core character |
| Rewrite a passage with feedback | 1 |

Choosing a larger card size under “Advanced options” in “About the card” adds a good many requests to the writing. Stay with the default for your first card. All of it is recorded in “Usage” at the bottom left, under names like “Card creator: …”. [Models and cost, in Chinese](../reference/create.md#forge-model)

## Make a card from a novel

Do not add a whole novel with “Attach file”: it reads only the first 60,000 characters. Click “Start from a novel” on the start page instead:

1. Click “Pick a file…” and choose a txt or md file. Save Word and PDF files as txt first. At this point the app only splits the text and estimates the cost; nothing has been sent.
2. Under “Model to read with”, pick a cheap, fast model. Extracting means noting down the people, places and events in each part, which does not need your strongest model.
3. Check the estimate in tokens, the unit models are billed in. It counts both what is sent and what comes back. If it is too much, lower the number after “Read only the first”.
4. Click “Start extracting”. A part is about 12,000 characters, and each part takes one request.
5. Click “Write the synopsis” and correct it directly where it is wrong. Then click “Start talking from this novel”. From here it is the same as making any other card, using the model at the top right, so switch that to a strong one.

![On the left, a novel that has been read and its synopsis; on the right, the plan page, where you choose how far into the book the card goes](../img/forge-novel.webp)

If you have not finished the book yourself, set “How far into the book this card goes” on the plan page to the point you have reached. Later events are then kept out of the card. Keep a card made from someone else's novel to yourself; ask the author before you publish it. [All the steps](../reference/create.md#forge-novel)

If you want only a lorebook (background material sent to the model when needed) and no card, see [Lorebooks and regex](books.md).

## Will I lose my work if I leave?

No. The draft is saved automatically all the time.

- **You close the window**: the model keeps writing. A small window at the bottom right shows its progress; click it to come back.
- **You quit the whole app**: finished steps are kept. Only the step being written is lost.
- **Find a draft again**: click “Create a card” and choose it under “Pick up a draft” on the start page. If it stopped halfway, click “Keep going”.

The draft stays after you save it as a card. Later changes reach the card only when you click “Update this card”, and all your existing chats are kept. If you have edited the card somewhere else, updating replaces the whole card, those edits included. The app asks you first. [Drafts](../reference/create.md#forge-drafts)

## Common problems

- **The app says the reply came back incomplete and the questions could not be read**: click “New questions”. If it keeps happening, switch to a stronger model. [Details](../reference/errors.md#err-forge-unreadable)
- **The writing stopped halfway**: read the reason shown, then click “Keep going” to continue from there. If it always stops at the same step, click “Another model…”; the model you pick is used for that step only.
- **Your attached material was too long and only the beginning was read**: split it into several files, or cut what you do not need and attach it again. For a whole novel, use “Start from a novel”. [Details](../reference/errors.md#err-reference-cut-short)
- **You cannot tell whether the card is fun to play**: after saving, click “Trial run”. A model plays a few rounds for you and then points out the flaws. See [Edit and check a card](edit.md).

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/create.md)

[← Lorebooks and regex](books.md) · [Contents](../../guide.en.md) · [Edit and check a card →](edit.md)
