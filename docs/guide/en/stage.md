# Pictures for the visual novel

Give your characters sprites that change expression, and give every place its own background. You can have everything drawn automatically, or use your own pictures and spend no quota.

## Start here

1. Set up a way to draw first, and make sure it has drawn at least one picture. If you haven't done that yet, see [Pictures](pictures.md).
2. Click “⋯” on the card → “Make a visual novel”. It starts a new chat and enters visual novel mode. It may ask you to choose a greeting and a preset on the way.
3. Choose what to draw with and click “Next”.
4. If the character roster has no looks written yet, it asks whether the helper model should read the card and draft a list. Confirm.
5. Check how many sprites and expressions will be drawn, then confirm.

You don't need to restart a chat you are already playing. In the visual novel, click the ▾ next to “Illustrate” at the top right → “Sprites” → “Fill in everything”. Tick the places that need a background first. The remaining steps are the same.

Pictures are drawn one at a time, and you can keep reading meanwhile.

## How many pictures it takes

Do the sum before you start. Every picture counts as one image, whether you use a paid API or a subscription quota.

| What you make | Images used |
| --- | --- |
| One character's sprite | 1 |
| One character's full set of expressions | 7 |
| One outfit in the wardrobe | 1 |
| One expression in one outfit | 1 |
| The background of one place | 1 |
| Making one sprite blink | 2 picture edits |
| Uploading, importing an expression pack, cutting out a reference image, using your own background | 0 |

Sprites and expressions for three characters come to 24 pictures. To save, start with the one or two characters who appear most: click “Draw a sprite” in their box in the “Sprites” window, and click “Draw a set of expressions” once you like the result.

**You can spend images without clicking anything.** In visual novel mode, a background is drawn when you reach a new place, and a sprite is drawn when a character without one speaks. Both are on by default. In the ▾ next to “Illustrate”, set “At a new place:” and “A character with no sprite speaks:” to “Ask first”, and each picture waits for your OK. Choose “Don't draw” and nothing is drawn.

## Where sprites come from

The app looks in this order and uses the first one it finds:

1. A sprite drawn or uploaded in the “Sprites” window.
2. A reference image on a white background in the character roster. The background is cut away automatically.
3. If the card has no roster, a card avatar on a white or transparent background.
4. If there is none of these, it draws one from the looks written in the roster.

So the cheapest way is to give each character in the roster a reference image on white, or to “Upload” a picture on a white or transparent background. A busy background can't be cut away.

If the result doesn't look like the same person, the cause is usually the looks in the roster. Fix those first, then draw again, see [What characters look like](roster.md). If the size or position is off, drag “Sprite size” and “Sprite height” in the ▾ next to “Illustrate”. There is no need to redraw.

## Expressions

An expression changes only the face on a sprite, so get a sprite you like first. If you replace the sprite, its expressions don't change with it and have to be drawn again.

| How you draw | How to get expressions |
| --- | --- |
| OpenAI-compatible, Gemini, NovelAI, Codex on this computer | Click “Draw a set of expressions” |
| ComfyUI with a reference image in the workflow | Click “Draw a set of expressions” |
| ComfyUI simple mode, SD WebUI | These can't edit a sprite, and a new drawing would look like someone else. Use “Import an expression pack”, or draw another way |

SillyTavern expression packs work as they are: pick a zip, check which picture goes with which expression, and import it. Tick any left over to keep them as this person's own expressions. Importing an expression pack: [Details, in Chinese](../reference/stage.md#vn-expression-pack)

If the seven built-in ones aren't enough, add expressions and poses of your own: see [Visual novel](visual-novel.md).

If the expressions don't fit the lines, turn on “Mark speakers” in the “Sprites” window, so the model marks the expression for each line.

## Backgrounds

Backgrounds are saved by place. Once one is drawn, it is used every time you return there. Day and night, rain and snow are effects laid on top, so nothing is redrawn.

- **To draw them ahead of time**: click “Draw all places” in the “Scenario” window. It lists the places in the story first, and only draws the ones you tick.
- **To use your own picture**: pick one under “Own background” and use it for “Every scene” or “Scenes with no background yet”. With “Every scene”, new places are no longer drawn automatically either.
- **If you play on a phone held upright**: leave “Draw backgrounds:” on “As the screen” and they are drawn tall.

![“Draw all places” lists the places first and draws only the ones you tick](../img/draw-places.webp)

## Make sprites move

“Living sprites” is on by default. Any sprite breathes gently, and you don't have to do anything. For more, click “Living” under that sprite in the “Sprites” window:

| What you want | What it takes |
| --- | --- |
| Breathing | Nothing |
| Head turns, hair and sashes swaying, a sense of depth | Choose “No blinking” and click “Make (no blinking)”. It is worked out on your device in a few seconds and costs nothing |
| All that plus blinking | Choose “Blink” and click “Make (with blinking)”. It takes 2 picture edits, and your way of drawing must be able to edit a picture |

OpenAI-compatible, Gemini, a ComfyUI workflow with a reference image, and Codex on this computer can edit the eyes. NovelAI and SD WebUI can't. With those, you can close the eyes in another program and upload the closed-eyes picture yourself: [Details](../reference/stage.md#vn-live-eyes-upload)

If nothing moves at all, check whether your system is set to reduce motion. If it moves too much, turn each motion down under “Living sprite details”. Living sprites: [Details](../reference/stage.md#vn-live-sprites)

## Common problems

- **The top left says a picture wasn't drawn**: the reason comes after it. Usually the way of drawing isn't set up properly. Get one picture drawn with the [Pictures](pictures.md) chapter first, then click “Retry”.
- **It says a sprite can't be used**: the background couldn't be cut away, usually because it isn't one plain color or the character fills the whole picture. Draw it again, or upload a picture on white. [Details](../reference/stage.md#vn-cutout)
- **A character has a sprite but doesn't appear**: the story calls them by another name that isn't in the roster. Click “Open the character roster”, then “Add from the chat”. Look it over and save.
- **You can't see your own sprite**: you are off stage by default. In the ▾ next to “Illustrate”, pick the one marked “You” under “Fixed characters”, or turn on “You step on when you speak”. [Details](../reference/stage.md#vn-sprites)
- **Too many pictures are waiting and you've changed your mind**: click “Progress” at the top left and cancel the ones you don't want. Leaving the visual novel also stops the rest.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/stage.md)

[← Visual novel](visual-novel.md) · [Contents](../../guide.en.md) · [Game rules and battles →](battle.md)
