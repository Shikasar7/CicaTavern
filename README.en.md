<p align="center"><a href="https://cicatavern.com/en/"><img src="docs/screenshots/hero-en.webp" alt="CicaTavern: an agent-style tavern for AI roleplay. Play your stories like a visual novel or an RPG. Free and open source"></a></p>

<p align="center"><a href="README.md">简体中文</a> | English</p>

# CicaTavern

**An agent-style tavern for AI roleplay. Play your stories like a visual novel or an RPG. Free and open source.**

It works with the SillyTavern character cards, world books and presets you already use and with **your own model API**, on Windows, Mac, Android and iPhone. Everything stays on your own devices.

**Website: <https://cicatavern.com/en/>**

**Discord: [join the server](https://discord.gg/kMdJJCKA5u)**

<p align="center"><b><a href="https://cicatavern.com/en/">Website</a></b> · <b><a href="https://github.com/Shikasar7/CicaTavern/releases/latest">Download</a></b> · <a href="docs/guide.en.md">User guide</a> · <a href="CHANGELOG.md">Changelog (Chinese)</a></p>

| | |
| --- | --- |
| 💰 **Long chats stay cheap** | A fixed prefix that each turn only adds to: over nine tenths of it comes from the cache |
| 🎭 **Three ways to play** | Text, visual novel or turn-based fights, switched at any time |
| 🧩 **SillyTavern-compatible** | Cards, world books, presets, regex, MVU, status bars and Tavern Helper scripts work as imported |
| 🏮 **Workshop** | Find cards, presets and plugins inside the app, and publish your own |
| 🔄 **Device sync** | A few turns at the desk, the rest on your phone, all inside your own network |
| 🖌️ **Pictures and sounds** | Draw sprites, expressions, scenes and CGs in the app; dialogue and narration each get a voice |

<p align="center"><sub>The screenshots are the real app, shown in Chinese; it also comes in English. The cards in them are the author's own and are not bundled.</sub></p>

## What it does

### One story, three ways to play

Read it like a novel. Switch to a visual novel, where the speaker steps forward and you click on line by line. When it comes to blows, fight it turn by turn. It is the same chat throughout.

<p align="center"><img src="docs/screenshots/play-watch.webp" alt="Visual novel mode: three characters on stage, the one speaking in the middle" width="880"></p>

<table>
<tr>
<td width="50%"><img src="docs/screenshots/play-read.webp" alt="Text mode: a rainy night in a music house, with the card's own status bar under the story"></td>
<td width="50%"><img src="docs/screenshots/play-fight.webp" alt="A three-on-three turn-based fight in the bold look"></td>
</tr>
</table>

### The longer you play, the more you save

The card, its world book and the preset sit in a fixed prefix, and each turn only appends to it, so long chats hit the cache for over nine tenths of every turn. That is cheaper, and replies start sooner.

<p align="center"><img src="docs/screenshots/cache.png" alt="The prefix stays fixed and each turn only appends, so long chats hit the cache every turn; rebuilding the prompt each turn breaks it" width="880"></p>

**Long-term memory (Beta)**: older story that was compacted away is noted down as people, events and promises, and comes back when the story touches it.

### Rules that suit the story

Game rules are switched on per card and are off by default. Pick a genre pack, and the names of stats, skills and gear change with the way it plays: martial arts, cultivation, western fantasy, modern, sci-fi, cosmic horror, monster raising, online game, mecha, apocalypse, everyday life, or one of your own. **The program decides what succeeds; the model only tells it well.**

<p align="center"><img src="docs/screenshots/genres.webp" alt="One set of rules, four kinds of story: martial arts, monster raising, sci-fi and cosmic horror" width="880"></p>

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dice.webp" alt="A d20 rolling, its result added to a stat and set against the difficulty"><br><b>Roll for it</b>: a d20 decides.</td>
<td width="50%"><img src="docs/screenshots/play-qte.webp" alt="A quick-time moment in a fight, in the ink-painting look"><br><b>Break the hold</b>: act in time to get free, or break a guard and pin the foe.</td>
</tr>
</table>

<p align="center"><img src="docs/screenshots/companions.webp" alt="The beast book on a phone: the team of three, and one beast with its stats, skills and forms" width="440"><br><b>Companions to raise and evolve</b>: tame them, team them up, level and evolve them.</p>

### Venue simulation: run a shop beside the story

A card can come with a shop, and you run it.

Each day, give the kitchen and the hall a standing order and send someone to keep to it. Press Close for the day and the guests come in one by one to pay: you see at a glance what sold out and who went without, and then the day is written as story.

Over time you hire staff and rank them up, keep the factions on your side, see the four seasons through, and buy back the deeds one by one before time runs out. There is more than one ending.

The demo card, an inn on an old road, is in the Workshop; to open your own shop, write it in the card editor.

<p align="center"><img src="docs/screenshots/sim.webp" alt="The inn on a computer in winter, with a staff member's page open on the right; on a phone in spring, the back garden with its vegetable beds and wine cellar" width="880"></p>

### Drawn, and alive

Illustrate a scene with one click. Draw sprites, expressions, outfits, scenes and CGs in the app with any OpenAI-compatible service, Gemini, NovelAI, ComfyUI or SD WebUI. Sprites breathe, blink and follow your cursor, and a card can carry several art styles for the player to choose from.

<p align="center"><img src="docs/screenshots/art-styles.webp" alt="One face in two art styles: ink and wash on the left, dramatic light on the right" width="880"></p>

**Read aloud**: click a line to hear it, or let it read on. The narrator and each character have their own voice, from the cloud, the browser or a local model. Voice input works too. There is a [story to turn and hear](https://cicatavern.com/en/#modes) on the website.

### More to play

- **Plots**: write an outline or have the guide write it; a map shows the act you are in and the branches you missed.
- **Novels**: import a book and play it chapter by chapter as a visual novel, drawn as you read, or just read it a chapter a page.
- **Group chats**: several characters at one table, stickers included.
- **Pictures in chat**: show a character a photo or a screenshot, up to 4 a message, with a model that can read images.
- **Plugins**: buttons, panels, full pages and floating windows, even a new board for your shop. What one can do is listed before you install it.
- **Extensions**: code that runs in the app's own page and can change the whole interface. It can read your chats and keys: every version in the Workshop has had its code read by a person, and from elsewhere install only ones you trust. Not on iPhone and iPad.
- **Dressing room**: see an outfit on a character before they wear it, and add outfits, expressions and poses of your own.
- **Recycle bin and undo**: deleted cards, presets, world books, personas and styles stay for 30 days. Changes plugins and scripts make to cards, presets, world books and personas can be undone.
- **Looks**: a dozen status bar themes; fights and dice in an ink-painting, retro console or bold look.
- **Guided card creator**: not sure what you want? It asks, round by round, then writes the world book, greetings and status bar. The exported PNG works in SillyTavern too.

<p align="center"><img src="docs/screenshots/forge-talk.png" alt="The card creator: every option comes with a sample line, and the sketch on the right updates with each choice" width="880"></p>

### Workshop

Cards, presets, styles, world books, regex sets, plugins, mods and extensions, installed in one go inside the app, updated when there is a new version and rolled back when you change your mind. No account is needed to browse or install. Publish your own there and earn creator levels and badges.

<p align="center"><img src="docs/screenshots/workshop.webp" alt="Browsing the Workshop (the authors and numbers are made up for the demo)" width="880"></p>

### On your computer and your phone

<img src="docs/screenshots/phones.webp" alt="Text mode and the visual novel on a phone" width="380" align="right">

- **Device sync**: pair computers, Macs, Android phones, iPhones and iPads on one local network once, and cards, chats and settings stay the same on all of them; phones and tablets can also sync with each other directly, no computer needed. What changed on both sides asks you, and can be undone. It is encrypted and passes through no server.
- **On the phone alone**: install the Android app, or the iPhone and iPad [beta](https://testflight.apple.com/join/wsT7kT4b).
- **The phone as a screen**: with the computer on, scan a code and play in the phone's browser.
- The interface is laid out for phone screens, in English, Simplified and Traditional Chinese.

<br clear="right">

## Getting started

| Platform | Download | Install |
| --- | --- | --- |
| **Windows** 10, 11 | [`win-x64.zip`](https://github.com/Shikasar7/CicaTavern/releases/latest) | Unzip anywhere, open **CicaTavern.exe** |
| **Android** (arm64) | [`android-arm64.apk`](https://github.com/Shikasar7/CicaTavern/releases/latest) | Install it |
| **Mac** (beta) | [`mac-arm64.dmg` / `mac-x64.dmg`](https://github.com/Shikasar7/CicaTavern/releases/latest) | Drag it into Applications |
| **iPhone, iPad** (beta) | [TestFlight](https://testflight.apple.com/join/wsT7kT4b) | iOS 16 or later |

1. At the bottom of the model picker in the top bar, open the provider manager, add one from a template and paste your API key.
2. Top left, import a SillyTavern card, or open the Workshop and install one.
3. Start a new chat.

If Windows says "Windows protected your PC" the first time, click **More info → Run anyway**. How to use each feature and what to do about errors is in the **[user guide](docs/guide.en.md)**: 26 chapters, by what you want to do. It is in the app too, under **Guide** at the bottom of the left panel.

### What it connects to

| | |
| --- | --- |
| **Models** | DeepSeek, OpenRouter, Anthropic, OpenAI, Gemini, Vertex AI, a local Ollama, and anything OpenAI- or Anthropic-compatible; on a computer you can also sign in with a ChatGPT plan |
| **Pictures** | OpenAI-compatible services, Gemini, NovelAI, ComfyUI, SD WebUI; on Android also Metheus or Nightmare Mobile on the same phone |
| **Voices** | Cloud voices, the browser's own, local speech models |

## Making content / letting an AI make it

To make character cards, card interfaces, plugins or mods for CicaTavern and submit them to the Workshop, see the **[Creator Kit](https://github.com/CicaTavern-Workshop/creator-kit)** ([mirror in mainland China](https://cnb.cool/cicatavern/workshop/creator-kit)): tutorials, templates and a check-and-pack command. If you use a coding agent such as Claude Code or Codex, hand it the kit; it reads [AGENTS.md](https://github.com/CicaTavern-Workshop/creator-kit/blob/main/AGENTS.en.md) first.

## Privacy

You can play without an account. Your chats never pass through a server of ours: cards, chats and keys stay on your devices, and go only to the model, picture and voice services you set up. Only signing in, commenting and publishing in the Workshop use the Workshop's server.

## Support the project

Building CicaTavern has taken over 50 billion tokens so far, and since October it has shipped 60+ versions in under three months.

<p align="center"><img src="docs/screenshots/support-usage.png" alt="Development usage: 54.7 billion tokens and 170,000 requests from October 1 to December 19" width="720"></p>

If you're having fun and would like to support the author, you can buy them a bubble tea. Thank you so much! With your support the updates will come even faster (ง •̀_•́)ง

<p align="center"><img src="docs/screenshots/support-qr.webp" alt="Tip code: scan with WeChat or Alipay" width="280"></p>

Thank you all for your love and feedback; you are what keeps me going~

## License

[GNU AGPL-3.0](LICENSE), copyright Shikasar7. Free to use, commercial use included; a modified version you distribute must be open source too. Before contributing code, please read [CONTRIBUTING.md](CONTRIBUTING.md).

This project is not affiliated with Anthropic, OpenAI, Google or any other model provider; costs are billed to your own account. Character cards, world books and presets belong to their original authors.
