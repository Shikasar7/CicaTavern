# Group chat and reading novels

Two other ways to read: show what each character says as chat bubbles, as if they were all in a group chat, or import a novel and read it chapter by chapter with sprites and backgrounds.

## Do this first

| What you want | Where to go |
| --- | --- |
| Put what each person says in a bubble with their picture | “Group chat” in the top bar |
| Let characters send stickers | “⋯” on the card → “Stickers…” |
| Read a novel as a visual novel | “Read a novel” in the left sidebar |

## Group chat: bubbles and pictures

Click “Group chat” in the top bar, and click it again to turn it off. Narration stays as normal text, and your own lines are on the right. The text itself is not changed. Each chat remembers whether it is on.

![Group chat: each person's lines have their picture, and narration stays as it is](../img/group.webp)

It suits stories with several characters in one card. The people in the group are the ones in this card's character roster. [You can't bring several cards into one group (in Chinese)](../reference/faq.md#faq-group-chat).

Two things make it work much better:

- **Fill in the roster first**. Open “⋯” on the card → “Character roster”. If nobody is there, click “Draft with helper model”, look over the result and save. The app can tell who is speaking only when the names match.
- **Give everyone a picture**. The round pictures are cropped from the sprite or the reference picture. With neither, only the first letter of the name shows. For how to add pictures, see [What characters look like](roster.md).

While it is on, the model is asked each turn to mark who says which line, so new replies are split most accurately. In older replies the app has to guess. Lines it can't place stay in the text.

## Let characters send stickers

Each person has their own set, with one slot per mood. A character sends a sticker only for moods that have a picture. Someone with no pictures at all sends none.

1. Open “Stickers…”, choose a person and click “Make a set (15 common moods)”.
2. Put pictures in the slots.
3. Turn on “Group chat” and play on. They send stickers by themselves when the mood fits.

| Where the pictures come from | Does it cost anything | When to choose it |
| --- | --- | --- |
| “Upload” your own | No | You already have some. Animated GIFs work too |
| “Make a set from the expressions” | No | You have already drawn a sprite and expressions for the visual novel. They are cropped to the head and ready to use |
| “Draw the missing” | One image generation per picture | You want a chibi style, or every mood covered |

We suggest starting with the first two, then clicking “Draw” on just the few slots you want most. Before it draws a whole set of 15, it tells you how many pictures there are and roughly how many minutes they take. When you like one, click the small lock on its slot, and “Redraw all” will leave it alone. [Drawing a sticker set, in Chinese](../reference/group-novel.md#sticker-drawing)

## Read a novel

1. Click “Read a novel” in the left sidebar, click “Pick a file…” and choose a txt, md or epub file.
2. Check that the chapters are split correctly. Leave “Read as” on the visual novel and “Prepare” on “Prepare as I read (recommended)”. For the words alone, see the section on reading just the text below.
3. Choose a cheap, fast model. The window shows roughly how many tokens the first few chapters and the whole book take.
4. If you don't want pictures drawn, untick “Draw one moment of each chapter as a CG”.
5. Click “Import and start reading”.

Choosing a file sends nothing to the model. That happens only after you start. The text of the book is never changed. Your place is kept, so next time just click the book in the left sidebar to read on.

![Reading a novel: speakers have names and sprites, and the background changes with the place](../img/novel-vn.webp)

It works the same way as the [Visual novel](visual-novel.md). There is one extra button at the bottom right of the text box, “Contents” (press T on a computer), where you can jump between chapters and change the model that prepares them.

You can only read this book, not talk in it. To step into the story and play, make a card from the novel. See [Create a card](create.md).

## Just the text

Set “Read as” to plain text, or turn off “Visual novel” in the top bar while you read. You get one chapter at a time, no model is used and it is free.

- “Contents”, the previous chapter and the next one are at the bottom. On a computer, ← and → turn the chapters.
- “Contents” searches the titles and the text. Type a number to go to that chapter.
- Your place is kept to the paragraph. Turn the visual novel on again and you are in the same chapter.
- You can still illustrate a chapter or have it read aloud. For a voice for each speaker, choose “Prepare, then read” when you start reading aloud. It tells you roughly what that costs first.
- Reading aloud stops at the end of a chapter. To go on listening, change “Stop at the end” on the player to a few more chapters, or to “Keep reading on”. Cloud voices charge by the character, so at bedtime a set number of chapters is safer. [Details, in Chinese](../reference/group-novel.md#novel-reading)

## What reading a novel costs

| What costs money | How to spend less |
| --- | --- |
| Preparing: the model reads each chapter and marks who is speaking and where | Choose a cheap model. Or choose “Don't prepare”, which is free but gets more speakers wrong |
| Sprites and backgrounds: one picture for each new character and each new place | Click ▾ next to “Illustrate” at the top right, and set “At a new place:” and “A character with no sprite speaks:” to “Don't draw” |
| One CG per chapter | Under “Contents” → “Preparing”, untick “Draw one moment of each chapter as a CG” |

A chapter is prepared only when you open it, along with the next one ahead of time. If you stop halfway through the book, the rest costs nothing. Pictures, though, are queued ahead by default: those needed later in this chapter and those for the next.

To see how the drawing is going, click “Drawing progress” in “Contents”. You can cancel what is still waiting. [All settings for reading novels](../reference/group-novel.md#novel-vn)

## Common problems

- **Group chat is on, but one reply has no bubbles**: the model didn't mark the speakers, and the app couldn't guess them. Click “Regenerate”, which usually fixes it.
- **A bubble shows the name of the card, not of a person**: the card's name was taken for a character. In the character roster, set “Who this card itself is” to “Nobody: the card's name is just a title”. [Details](../reference/roster.md#roster-card-self)
- **A sticker shows as a small dashed label**: there is no picture for that mood yet. Click the label to add one. [Details](../reference/group-novel.md#stickers)
- **The novel keeps getting the speaker wrong**: click “Prepare again” for that chapter in “Contents”. It costs one more run. If that doesn't help, switch to a better model.
- **An epub won't open**: encrypted e-books can't be read. Convert the book to txt first, then import it.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/group-novel.md)

[← Venue simulation](sim.md) · [Contents](../../guide.en.md) · [Pictures →](pictures.md)
