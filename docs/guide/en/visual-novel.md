# Visual novel

Turn the chat you are playing into a game screen, with a background, sprites and a name box. You read it line by line, and choices appear when it is your turn. You can switch back to text at any time. The story is the same one.

## Start here

1. Open a chat and click “Visual novel” in the top bar.
2. When it asks “Switch to the visual novel preset?”, click “Use the visual novel preset” if you are on the Basic preset. You get more dialogue and shorter narration. If you are using a preset you like, click “Not now”.
3. When it asks “Turn on game rules?”, click “Not now” if you just want to read. You can turn them on later, see [Game rules and battles](battle.md).
4. Click the picture to read the next line.
5. At the end of the turn, pick a choice or click “✎ Write my own”.

![Visual novel mode: a character stands in front of the scene, with the common buttons at the lower right of the text box](../img/play-watch.webp)

From now on, a background is drawn automatically when you reach a new place, and a sprite is drawn when a character without one speaks. Each picture uses your image quota. If you don't want this, click the ▾ next to “Illustrate” at the top right now, and set both “At a new place:” and “A character with no sprite speaks:” to “Don't draw”. To get all the pictures ready, see [Pictures for the visual novel](stage.md).

## Controls

The common buttons are at the lower right of the text box: “Backlog”, “Auto”, “Skip”, “Skip read”, “Save” and “Load”. At the top right, “Game” holds the choices, actions, memory and CGs, and “View” holds the theme, text box, speed and exit.

| What you want | Computer | Phone |
| --- | --- | --- |
| Next line | Click the picture, or press Space, Enter or → | Tap the picture |
| Previous line | ← | Tap “Backlog”, then tap that line |
| Read earlier dialogue | L, or scroll the wheel up | “Backlog” |
| Read this turn's full text | R, or click “All text” | Swipe up on the text box |
| Move quickly through what you have read | Hold Ctrl | “Skip read” |
| Pick a choice | Click it, or press its number | Tap it. If the text is too long, tap “Details” first |
| See only the picture | H | “View” → “Hide” |
| Full screen | F, and Esc to leave | “View” → “Full screen” |

“Skip read” only passes over what you have already read. “Skip” goes straight to the latest line.

If one line at a time feels too choppy, go to “View” → “Text box” and change “Shows” to “Keep going”. You can also set the height of the text box and the text size there.

> **Phone on its side:** characters stand in the middle by default, with the text box at the bottom. To put the text box on the right, set “Phone on its side” to “People on the left” in “Text box”.

## Save and load

- “Save” keeps the line you are on. Each card has 18 slots. Click one to save there.
- “Load” takes you back to that line of that turn, and you play on from there. What was written later is not deleted. It is folded away as a branch.
- After every turn there is also an automatic save. The last ten are kept under “Auto saves” in the load window.
- On a computer, F5 is quick save and F9 loads it back.

So choose boldly. If it goes wrong, just load. You can't save while a reply is being written, so wait for the turn to finish. Saving and loading: [Details, in Chinese](../reference/visual-novel.md#vn-saves)

## CGs and the CG gallery

The big pictures in the story come from two places:

| Kind | Where they come from | Do they use quota? |
| --- | --- | --- |
| Illustrations | While “Illustrate” at the top right is on, one is drawn for each new reply. Or click “Draw CG” at the top left when you reach a moment you like | One image each, plus one small helper model call |
| The card's CGs | Put in the card by its author, and shown full screen when the story reaches that moment | No |

“Illustrate” is off by default. Finished pictures are at the top left. Click one to see it full screen. To have a picture fill the screen by itself when its line comes up, open the ▾ next to “Illustrate” and turn on “Show pictures in the story”.

The CG gallery holds every picture that has appeared on this story line. Press G on a computer, or tap “Game” → “CG” on a phone. Click a picture to enlarge it. You can “Export” that one, or “Export all” as a zip. The CG gallery: [Details](../reference/visual-novel.md#vn-cg-gallery)

## Expressions and poses of your own

Sprites come with a calm face and seven expressions. If you want more, such as a smirk, crossed arms or a drawn sword, add them yourself:

1. Click the ▾ next to “Illustrate” → “Sprites”, and click “Add” after this character's expressions.
2. Give it a name and choose “Expression” or “Pose”. An expression changes only the face. A pose changes the body too.
3. Describe how it should look in your own words, and click “Add and draw one”. If you already have a picture, click “Upload a picture”.

Once “Mark speakers” is on, the model can use it in dialogue: when it writes “smirk”, this picture is shown. The model isn't told about one that has no picture, so draw it after adding it. Each character can have up to 24.

**Expressions can follow a change of clothes.** Click “Dressing room” at the top left, choose the outfit, click “Add expressions…” and tick the ones you want. Each takes one image, and the total is shown before drawing starts. Where one is missing, the sprite of that outfit is shown.

**When you import a SillyTavern expression pack**, tick the pictures that match none of the built-in expressions, change their names if you like, and they become this character's own.

To add outfits and change clothes, see [What characters look like](roster.md).

## Change the look

“View” → “Theme” has five looks: “Simple”, “Classical”, “Retro console”, “Color block” and “Glass”. They also change battles and dice rolls, but not the chat page. What each one looks like: [Details](../reference/visual-novel.md#vn-look)

The values that stay at the top left of the picture are called the HUD. If it covers a face or takes up too much room, click “View” → “HUD”. You can move it, resize it, and choose which values it shows.

## Back to text

Click “Visual novel” in the top bar again, or “View” → “Exit”. In full screen or with a phone on its side, the top bar is hidden, and “✕ Leave” appears at the top right instead.

When you leave, backgrounds and sprites that aren't finished stop drawing. They are drawn the next time you come in. If you switched presets on the way in, it asks “Switch back to the earlier preset?”. Click the button to switch back if you want to. Each switch either way writes the cache again, so the next turn costs a little more.

You don't have to leave just to see the full text, a table or the status bar: “All text” shows the text, and “View” → “State” shows the status bar.

## Common problems

- **A line has the wrong name, or a passer-by's line is given to the main character**: click the ▾ next to “Illustrate” → “Sprites” and turn on “Mark speakers”, so the model marks who is speaking. It is off by default with an imported preset. [Details](../reference/visual-novel.md#vn-speaker)
- **An expression you added never appears in the story**: check that it has a picture, then that “Mark speakers” is on. In another outfit, that outfit needs a picture of it too. [Details](../reference/stage.md#vn-expressions)
- **No choices appear**: this reply has none. If the text box shows “Write choices”, click it. If not, click “✎ Act” and write your own.
- **There is dialogue but nobody on screen**: this character has no sprite yet. See [Pictures for the visual novel](stage.md).
- **A whole panel pops up and interrupts your reading**: the preset or the card drew it. In the “Sprites” window, set “Panels in a reply” to “Into Status”. [Details](../reference/visual-novel.md#vn-reply-panels)
- **You would rather listen**: turn on “Read aloud” at the top right. It reads each line as it appears. Choose the voice in the ▾ next to it, see [Read aloud, music and voice input](voice.md).

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/visual-novel.md)

[← Steer the story](steer.md) · [Contents](../../guide.en.md) · [Pictures for the visual novel →](stage.md)
