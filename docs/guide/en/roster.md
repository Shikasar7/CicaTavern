# What characters look like

Keep the same face and the same clothes on a character in every picture. To do that, describe their looks in the character roster and add a reference picture.

## Do this first

1. Set up a way to draw and get a first picture out of it. If you haven't yet, see [Pictures](pictures.md).
2. Click “⋯” on the card in the left sidebar and choose “Character roster”.
3. Click “Draft with helper model”. It reads the card and writes down the looks and clothes of the main characters.
4. Go through them one by one, correct what is wrong and click “Save”. Nothing counts until you save.
5. For the main characters, click “Draw one” or “Upload reference image”, then save again.

From then on, whoever is in a picture is drawn from their entry in the roster.

## What to write in the roster

| Field | What to write |
| --- | --- |
| Name and other names | Everything the story calls them. This is how the app knows who is in the picture |
| “Looks (what never changes: hairstyle and hair color, eyes, build, marks)” | Only what never changes, in short English phrases, such as `long silver hair, red eyes, scar on left cheek` |
| “Usual outfit (the helper model works out what they're wearing now from this)” | What they normally wear, also in English |

Don't put clothes, expressions or actions under looks, or they will show up in every picture. Put the most recognizable features first. Three to five are enough. With too many, some get left out of the picture.

The “Protagonist” is the person you play. Add yourself with “Add protagonist”.

For people who aren't in the card and only turn up in the story, use “Add from the chat”. Open one of this card's chats first.

## Preparing a reference picture

A reference picture is a photo for the image model to look at. It works much better than words. Choose one with:

- One person, facing forward, from the waist up or full length.
- A plain background, ideally pure white.
- Their usual outfit and a calm expression.

“Draw one” draws from the looks in the roster. Draw a few and keep the one that fits best. You can still go back to the ones you replaced. If the card's avatar already shows this person, just click “Use card avatar”.

Not every way of drawing uses reference pictures, though:

| Way of drawing | Does it follow the reference picture? |
| --- | --- |
| Gemini | Yes, for up to three people in one picture |
| NovelAI | Yes, but only when there is one person in the picture. Each picture costs a little extra Anlas |
| Codex | Yes |
| OpenAI-compatible images API | Tick “Use this card's avatar as a reference image (via /images/edits, for a steadier look)”. It follows one person only, and the model has to support editing pictures |
| ComfyUI, SD WebUI | Depends on the workflow. A LoRA for the character is more reliable |

If you often draw two or three people together, Gemini is the safest choice. A LoRA is a small model trained on one particular person or art style. You need one only if you draw locally.

## The dressing room

If you fill in only the usual outfit, the helper model decides from the story what they wear in each picture, and the details will vary. In the dressing room you give each character a few outfits and look at them before you choose, like picking a skin in a game.

1. Click “⋯” on the latest reply → “Dressing room…”. Each card is one outfit. Choose who to dress at the top.
2. Click an outfit, and the large picture changes to it at once. You are only looking, and the story isn't affected.
3. When you like it, click “Wear”. From the latest message on, pictures and sprites use that outfit.

![The dressing room: the character large on the left, a card for each outfit on the right](../img/wardrobe.webp)

You can also click an outfit that has no picture yet. The usual one is shown for now, with “Draw” and “Upload” below it.

When the story says they change clothes, the pictures follow by themselves.

**Adding an outfit**: click “New outfit”, give it a name, describe the clothes in your own words, and click “Write in English”. You can correct the English the helper model writes. Every picture from then on follows it. If you would rather not write, pick one of the “Common outfits”, or choose one under “Start from one of theirs”. If you have a picture, click “Upload a picture”. That costs no quota, but describe the clothes anyway, or the pictures in the story will get them wrong.

**Changing an outfit**: click “Edit outfit”. To have future new chats begin in it, tick “New chats start in this outfit” there.

There is room for 30 outfits besides the usual one, but two or three they often wear are enough. Each outfit takes one sprite. If their expression should change in that outfit too, click “Add expressions…”, see [Visual novel](visual-novel.md).

## Settle on an art style too

Even with the right face, a character looks like someone else if the art style changes every time. Click “⋯” on the card → “Picture settings”, choose one from “Art style preset” under “Art style & LoRA”, and save.

Once you have settled on one, don't change it often. If you do, it is best to redraw the reference picture too, or new pictures may keep some of the old style.

If the card comes with several art styles, “Change art style…” under “⋯” on the latest reply is a quicker way to switch.

## Common problems

- **It still doesn't look like them**: first check that you saved the roster, then that all their other names are listed. If both are fine, use a clearer reference picture. [Details, in Chinese](../reference/roster.md#roster-ref-picture)
- **Two people's faces get mixed up**: the more people in a picture, the more often this happens. Draw them one at a time first. If they have to be together, switch to Gemini. [Details](../reference/roster.md#roster-looks)
- **They keep wearing the wrong clothes**: open “Dressing room…” and see which card is marked “Wearing”. [Details](../reference/roster.md#wear-change)
- **There is no “Dressing room…” under “⋯”**: the character roster is still empty. Write down who is in it first. [Details](../reference/roster.md#roster)
- **You changed the clothes, but the sprite looks the same**: a picture only changes when it is drawn again. Click that outfit in the dressing room, then “Redraw”.
- **The card is about a world, not a person**: set “Who this card itself is” in the roster, so that the card's name isn't taken for a person. [Details](../reference/roster.md#roster-card-self)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/roster.md)

[← Pictures](pictures.md) · [Contents](../../guide.en.md) · [Read aloud, music and voice input →](voice.md)
