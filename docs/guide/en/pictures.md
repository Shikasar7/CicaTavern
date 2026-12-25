# Pictures

Add illustrations to the story. This chapter covers what to draw with, how to get your first picture, and what to change first when it doesn't look right.

## Do this first

1. Choose a way to draw from the table below, and get the account or the software ready.
2. Open **Settings → Pictures & voice → Illustrate** and click “Image backend”. Choose your way under “Draw with”, fill in the fields below it and click “Save”.
3. Go back to the chat and click the picture icon below a reply.
4. Wait for the helper model to write the prompt. The “Illustrate” window then opens. Look the prompt over and click “Draw”.
5. The picture appears in that reply. If you don't like it, click “Redraw” on the picture.

> **Phone:** buttons that don't fit below a reply are under “⋯”.

## What to draw with

| Your situation | Choose | What you need |
| --- | --- | --- |
| No graphics card, you want anime | “NovelAI (best for anime; needs a VPN in mainland China)” | A NovelAI subscription and a persistent token |
| No graphics card, you want both realistic and anime, with characters who keep their looks | “Gemini's own image models (Nano Banana, can follow reference pictures; needs a VPN in mainland China)” | A Google API key, pay as you go |
| You are in mainland China and don't want to use a proxy | “OpenAI-compatible images API (gpt-image and others)” with the MOSS open platform | A key from MOSS, pay as you go. It can't follow reference pictures |
| You already have a relay service or an OpenAI key | “OpenAI-compatible images API (gpt-image and others)” as well | Choose the provider and enter an image model |
| You have a graphics card and don't want to pay per picture | “ComfyUI workflow (local)” or “SD WebUI / Forge (local)” | Install the software and download a model yourself |
| You subscribe to ChatGPT and play on a computer | “Codex (this PC)” | Codex installed and signed in. A picture takes one to three minutes |
| You use the Android app on a phone with a Snapdragon 8 series chip and don't want to pay per picture | “On this phone (another app)” | Install Metheus or Nightmare Mobile on the phone and download a model in it |

Still undecided? If you have a good graphics card, draw locally. The model you download decides the style, realistic or anime. If you don't, choose between NovelAI and Gemini by the style you like.

OpenAI and Codex refuse explicit pictures. Use NovelAI or a local model for those.

![“Image backend”: choose a way to draw, then the provider and the model](../img/draw-methods.webp)

## How to fill in each one

- **NovelAI**: create a persistent token on its website. It starts with `pst-` and is not your password. Paste it in and click “Check” to see the state of your account.
- **Gemini**: first add a provider in “Manage providers” with the “Gemini API” template, then come back and choose it. Most ordinary relay services won't work.
- **Images API**: choose a provider and click “Fetch” to pick an image model. If you haven't added a provider, choose “Enter address and key” and enter the address up to and including `/v1`. For MOSS the address is `https://api.mosi.cn/v1`.
- **ComfyUI**: start ComfyUI first. If you have no workflow of your own, choose “Simple mode: pick a model and draw, nothing to import”, click “Read models” and pick one.
- **SD WebUI / Forge**: add `--api` to its launch options, or the app can't connect.
- **On this phone**: Android app only. Draw one picture in Metheus or Nightmare Mobile first, turn on the API in its settings, then come back and tap “Check again”. For Nightmare Mobile, paste its token here too.

> **Android:** ComfyUI and WebUI run on your computer, so enter the computer's address on your local network, not `127.0.0.1`. Codex works only in the desktop version.

## When it doesn't look right

Try these in order. The first ones take the least effort:

1. **Redraw it first**. The same prompt gives a different picture every time. The old pictures are kept, and one click brings one back.
2. **Edit the prompt**. “Edit prompt” is under “⋯” on the picture. Delete what shouldn't be there and add what is missing.
3. **Check that the prompt style suits the model**. “Prompt style”, under “Image prompt”, has to match the model that draws. Choose tags for models such as SD and SDXL, and natural language for the rest.
4. **A character's face keeps changing**: describe their looks in the character roster and add a reference picture. See [What characters look like](roster.md).
5. **The art style keeps changing**: click “⋯” on the card → “Picture settings”, and set an art style for this card under “Art style & LoRA”.

To try the same picture with another model, click “Draw differently…” in the “Illustrate” window. It applies to this picture only and doesn't change your settings.

## Automatic pictures and what they cost

“Illustrate new replies automatically” is off by default. With it on, every new reply adds one call to the helper model and one image generation, so if you pay per picture the cost adds up quickly. We suggest clicking by hand and drawing only the moments you want to keep.

If your relay service charges by the pixel, setting “Size” to “All within 1 MP” saves some money.

The prompts are written by the helper model, which by default is the same model as the chat. If that is too expensive, choose a cheaper one under “Image prompt”.

## Common problems

- **It says the picture was refused**: it didn't pass the service's content check. Change the sensitive parts of the description, or draw another way. [Details, in Chinese](../reference/errors.md#err-image-refused)
- **Gemini gives a 404**: the provider wasn't made from the Gemini template, or the model name is wrong. [Details](../reference/errors.md#err-gemini-404)
- **Can't connect to ComfyUI**: first check that its web page opens, then enter that same address. [Details](../reference/errors.md#err-comfy-unreachable)
- **NovelAI asks for payment**: your subscription has run out, or this picture is outside the free range and you don't have enough Anlas. [Details](../reference/errors.md#err-novelai)
- **The clothes in the picture are wrong**: click “⋯” on the latest reply → “Dressing room…”, see which outfit they are wearing, change it, and draw again. [Details](../reference/roster.md#wear-change)
- **You don't want to pay, only to add a picture you already have**: click the small arrow next to the picture icon, choose “Pick a picture”, and take one from the gallery or upload one. [Details](../reference/pictures.md#reply-pick-picture)

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/pictures.md)

[← Group chat and reading novels](group-novel.md) · [Contents](../../guide.en.md) · [What characters look like →](roster.md)
