# Read aloud, music and voice input

CicaTavern can read replies out loud and play your own background music, and you can talk instead of typing. Reading and talking both have a free option. Start with that, and switch if the voice is not good enough.

## Do this first

1. Open a chat and click the speaker icon under a reply (“Read aloud”). On a computer there is nothing to set up: the dialogue is read in the Chinese voice built into your device.
2. To change the voice, click “⋯” → “Voice settings” on the card in the left pane. Pick a voice under “Dialogue voice” and click “Preview” next to it.
3. Narration is not read by default. If you want to hear it too, pick a voice under “Narrator voice”.
4. Click “Save”, go back to the chat and click the speaker icon again.

To hear a single line, click that line of dialogue inside its quotation marks. Click again to stop. If you open CicaTavern in Edge, the voices marked “(online)” sound more natural.

To have every new reply read automatically, open **Settings → Pictures & sound → Read aloud** and turn on “Read new replies aloud automatically”, to the right of the heading. With a cloud voice, every turn then costs money.

> **Android:** the app usually has no built-in voices. Set up a cloud service first, as described below.

## What costs money

| Source | Cost | Good for |
| --- | --- | --- |
| Built into the browser | Free | Getting started; less natural than a cloud voice |
| MiniMax China site, MOSS, Qwen | Billed by usage; works from mainland China without a proxy | A natural voice, or use on Android |
| Fish Audio | Free with the model `s3-pro-free`, otherwise billed per character; needs a proxy from mainland China | Voices shared by others or cloned by you; you paste in the link yourself |
| Gemini speech | Billed by usage; needs a proxy from mainland China | You already have a Google key |
| A provider's speech API | Depends on the provider | You already use OpenAI or SiliconFlow |
| Local voice bridge | Free, but you install the speech model and keep it running yourself | You have a powerful enough computer and like to tinker |

If you have no special needs, we recommend the MiniMax China site. Once the key is in, you get a set of ready-made voices and do not have to look for any.

1. Open **Settings → Pictures & sound → Read aloud → Voice sources** and expand MiniMax.
2. In the “MiniMax China site” row, click “Create an API key”. Create one on the website and paste it into “API Key”. It is saved as soon as you leave the box.
3. Click “Preview”. If you hear a voice, it works.
4. When you leave this page, the app asks “Set a voice as the default dialogue voice?”. Click “Yes, pick a voice”. Every card without a voice of its own will use it.

![“Voice sources”: cloud services, the browser and the local voice bridge](../img/tts-sources.webp)

Narration is long. To save money, use a cloud voice for dialogue and a browser voice for narration, or leave narration unread. Reading the same passage again costs nothing.

When lines are read one by one in the visual novel, the next line is made while the current one is read, so there is less waiting. If the next lines are very short, a few more are made. With a cloud voice, lines made ahead are billed even if you never hear them. If you do not want this, click ▾ next to “Read aloud” at the top right and set “Prepare the next:” to “Off”. If you still wait between lines, turn on “Make at once:” in the same place. Some services limit how many lines can be made at a time, so turn it off if you often see errors.

## Give each character a voice

First add the characters to the [character roster](roster.md). Then open **Settings → Pictures & sound → Read aloud → Voices** and pick a voice for each one under “Each character's voice”. This is how lines are assigned:

| Whose line it is | Voice used |
| --- | --- |
| Someone in the roster with a voice picked | Their own |
| Someone in the roster with no voice picked | “Dialogue voice” |
| A passer-by, or someone the app cannot identify | “Others (not in the cast)”; choose “Not read” to skip them |
| Narration outside the quotation marks | “Narrator voice” |

The app works out the speaker from the text, so it is sometimes wrong. You can also set volume and tone for each character: see [A voice for each character, in Chinese](../reference/voice.md#tts-cast-voices).

## Talk instead of typing

Click the microphone to the right of the message box. The first time, this opens “Who turns recordings into text”. Choose one under “Voice input with” and click “Save”:

| Choice | Cost | Notes |
| --- | --- | --- |
| A provider's API, with SiliconFlow | Free | Recommended. Works from mainland China without a proxy, and on phones |
| The browser's own speech recognition | Free | Works in Edge and Chrome on a computer. In mainland China, Chrome usually cannot reach Google |
| Your own whisper server | Free | You install it and keep it running yourself |

To use SiliconFlow, first go to **Settings → Model → Model providers**, add a provider from the “SiliconFlow” template and enter its key. Then come back, choose “A provider's transcription API (cloud, nothing to install)”, select it under “Provider” and leave “Model” empty.

After that, click the microphone, speak, and click “Done” when you finish. The text goes into the message box and is not sent automatically, so you can correct it first.

> **Phone browser:** if you opened CicaTavern from the “Phone access” link, the microphone opens the phone's own recorder instead. Record, then tap OK.

## Play background music

Open **Settings → Pictures & sound → Music & effects** and click “Upload music” to choose your own files. You can choose several at once. “Music for every card” plays in any card; the card's own list plays in that card only.

Once uploaded, music plays in the visual novel. To hear it in plain chats as well, turn on “Music in plain chats too”. A “Music” button then appears in the top bar, where you can change the track or the volume, or turn it off.

Give a track a place and it starts when the story gets there. See [Music & effects](../reference/voice.md#game-sound).

## Common problems

- **The app says “This browser can't read aloud”**: most common in the Android app. Set up a cloud service. On a computer you can also open CicaTavern in Edge or Chrome. [Details](../reference/errors.md#err-browser-tts)
- **Dialogue is read but narration is not**: this card has no “Narrator voice” yet.
- **Fish Audio or Gemini cannot connect**: both are outside mainland China. If you are connecting from there, set a proxy in **Settings → Connection → Network proxy** on a computer, or turn on the VPN app on an Android phone. [Details](../reference/errors.md#err-cloud-voice-unreachable)
- **MiniMax says the key is wrong**: a key only works on the site where it was created. Check whether “Site” is set to the China site or the international site. [Details](../reference/errors.md#err-minimax)
- **You do not want the microphone button**: choose “Off (no microphone button)” in **Settings → Pictures & sound → Voice input**.

<!-- nav -->

---

[Features of this chapter (in Chinese)](../reference/voice.md)

[← What characters look like](roster.md) · [Contents](../../guide.en.md) · [Appearance and reading →](looks.md)
