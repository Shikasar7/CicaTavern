# How it works, privacy and source

<p><a href="guide.en.md">← User guide</a> · <a href="how-it-works.md">简体中文</a> | English</p>

For readers who want to know what happens inside: why the cache hits so often, how long-term memory finds old events again, what the app connects to, where the packages come from, and how to run it from source. For how to use it, see the [user guide](guide.en.md).

## Agent-style: more than a chat box

The model takes care of several jobs in the background while you play:

- **Generation runs in the background**: switch to another chat or reload the page, and the turn still finishes.
- **Models share the work**: for a picture, a helper model reads the scene and writes the image prompt from the character roster; "compress context" (压缩上下文) has the model write the story so far into a save (characters, events, foreshadowing, style) and carry on in a clean context; the card creator plans, drafts, reviews and revises.
- **State updates itself**: variable updates at the end of a reply (MVU format) are parsed and shown in a status bar under the latest reply (numbers as bars, with this turn's change); you can also edit them by hand in the right panel.

## High cache hit rates: long stories stay cheap and fast

<p align="center"><img src="screenshots/cache.png" alt="The prefix stays the same and turns are only added, so every turn hits the cache" width="720"></p>

The card, the always-on world book entries and the preset go into a fixed prefix when a chat starts; after that, each turn only appends to the end. Everything that changes (triggered world book entries, state variables, the per-turn reminder) goes last, so the cached part in front is never touched. The Anthropic API gets cache breakpoints automatically; DeepSeek, OpenAI and similar APIs cache an identical prefix on their own.

From the author's own long chats (October 2026):

| Model | Average context | Turns counted | Cache hit per turn (median) |
|---|---|---|---|
| Claude Opus 5.5 | about 150k tokens | 84 | 97% |
| Claude Sonnet 5.5 | about 60k tokens | 51 | 93% |
| DeepSeek V4.1 Flash (Volcano Engine Ark API) | about 70k tokens | 13 | 97% |

<sub>The two Claude rows come from the author's personal build, which sends the same prompt structure through Claude Code; with the Anthropic API, CicaTavern sets cache breakpoints the same way. Real hit rates also depend on the provider: some third-party relays count caching differently and hit less. Every turn's cache hit and cost are shown in the right panel and in the usage panel (用量).</sub>

## Long-term memory (Beta): what was compacted comes back when it matters

<p align="center"><img src="../web/whatsnew/3.2.1-memory.webp" alt="The memory book, and the story notes on an entry" width="720"></p>

A long story has to compact its context sooner or later: the story so far becomes a story archive, and after a few rounds of that the oldest details blur. A promise made long ago, a side character's name, where some object came from: the model no longer knows. Long-term memory writes those details down as separate entries and puts them back in front of the model when the story brings them up again.

```mermaid
flowchart LR
  A["Compacting the context"] -->|"written in the same call"| M[("Memory book<br>people · events · things & places · promises & foreshadowing")]
  B["Tidy while playing<br>every few rounds, in the background"] --> M
  U["You, in the memory book<br>edit · pin · delete · add"] --> M
  M -->|"who and what this round mentions"| R{"Recall<br>keywords · aliases · rare character pairs"}
  R -->|"up to 8 entries, about 1500 characters"| T["Past events in this round's message<br>the reply says Recalled: …"]
```

- **Writing it costs next to nothing**: the entries are written by the same call that writes the story archive, so the input is still read from the cache and only a thousand or two output tokens are added; when they don't come, they are asked for once on their own, and failing that the compaction still goes ahead. They are plain lines, not JSON, so cheap models write them reliably.
- **The cache stays intact**: recalled entries are only appended to this round's message; the fixed prefix doesn't change by a character, so the cache keeps hitting. Only what has been compacted away is recalled: what is still in the context the model can already see.
- **No vector database, no embedding API**: entries are found by title, keyword and alias first; when the wording differs, rare pairs of Chinese characters fill in: only pairs that few entries share count, and enough of them must match. It is all plain JavaScript with no new dependencies, so it works with a single provider and on Android too.
- **Recall limits**: up to eight entries per turn, with an adjustable budget of about 1,500 characters by default. Pinned entries come first, followed by people and events you mention in your current message. An entry already sent since compaction usually stays out, but a correction can bring it back when relevant.
- **Branch-specific edits**: if two branches share an earlier memory book, an edit stays on the branch you are playing. If you rolled back and later turns are still folded, restore them or continue the story before editing.
- **Find and edit entries**: open Memory in the top bar to search, filter, follow a source round or add an entry. Automatic updates leave your edits alone. At 1,000 entries, new notes cannot displace existing ones; Merge entries has the model combine related old ones down to about the number you enter. Deleting an entry also blocks automatic notes under that title on this branch. Recent changes and undo lets you undo eligible changes or allow that title again. Original messages and existing archives stay intact.
- **Separate hearsay from fact**: record a story date, people involved, who knows, or whether a promise has been kept. Entries marked for reference only or restricted to named characters stay out of automatic recall. They are disabled in lorebook exports, but the exported file still contains their text. The chat, archive or other lorebooks may contain the same information.
- **Variables keep the numbers**: affection, money and item counts stay with MVU variables; memory keeps what happened and who was there.

Turn it on in Settings → Model → Long-term memory (Beta); it is off by default. Tidy while playing can use the helper model (only the latest rounds, cheaper) or the chat model (the whole story in view, more accurate).

## Privacy

<p align="center"><img src="guide/img/privacy.webp" alt="What the app connects to" width="720"></p>

CicaTavern collects no usage data and sends nothing to the developer. Your data stays on your own device. So does the error log: the developer only sees it if you copy or save it and send it yourself.

What it connects to:

- **Services you add yourself**: model providers (with web search on, they also run the searches), image backends (OpenAI-compatible APIs, Gemini, NovelAI, ComfyUI, SD WebUI), voice services (Fish Audio, MiniMax, Gemini and others) and voice input transcription. They are contacted only after you set them up, and what goes to them is your chat content and the related settings; how each one handles data is covered by its own privacy policy.
- **Voice input**: nothing is recorded until you click the microphone. The recording, with the character names in the chat, goes to the one you picked under 语音输入 (Voice input) to be turned into text: a provider's transcription API, or your own whisper server (the recording stays in your network). With the browser's built-in speech recognition, the recording doesn't pass through CicaTavern: the browser sends it straight to its own recognition service. Chrome sends it to Google, Edge to Microsoft, Safari to Apple. CicaTavern doesn't keep recordings.
- **Connections made without being configured.** They are listed at the first start, where each can be switched off; later, change them under 设置 → 更多 → 隐私与网络 (Privacy and network) and 更新 (Update). Nothing on this list happens before you confirm:
  - Update check: GitHub (api.github.com) at most every 6 hours, and the mirror in mainland China, cnb.cool (Tencent), when GitHub hasn't answered within a few seconds. Only the version number is sent; they can see your IP address. The Android app does the same.
  - Tavern Helper libraries: jQuery, Vue, Tailwind and similar libraries from public CDNs such as jsDelivr, loaded when a card's Tavern Helper UI uses them.
- **Workshop**: only after you open the Workshop, read its notice and agree. Its list, pictures and item files are on GitHub (raw.githubusercontent.com, github.com) and the mirror cnb.cool, both tried at once; the app connects itself, through 设置 → 连接 → 网络代理 (Network proxy). Browsing uploads nothing and needs no sign-in; they can see your IP address. After you install an item from an official source, the app tells the Workshop backend once, anonymously, that it was installed (only the item ID), to show install counts; switch it off under 隐私与网络 (Privacy and network) or on the Workshop's first page. Refreshing also fetches the daily install and like counts from the backend. Once something is installed from it, the app checks for takedowns at start at most once a day; switch it off under 隐私与网络. When you turn on adult content, the app asks the Workshop backend where the adult source is and connects there (hosted abroad). Third-party sources you add yourself are reached at their own addresses. Your email (kept only as a digest) and what you do are sent to the backend only when you log in, like, comment, follow, vote or publish; comments are public, with your nickname.
- **A card's own assets**: when a card comes with an asset list, the app connects to the author's site only after you agree, to check the list and download the files. It connects directly, not through the app's proxy setting; the site can see your IP address. If a proxy in TUN mode (such as Clash) hides the site's real address, the app looks it up with public DNS services at the same time (Cloudflare 1.1.1.1, Alibaba 223.5.5.5, Tencent 1.12.12.12, Google 8.8.8.8), sending only the site's domain name.
- **Web content inside cards and presets** may load pictures or fonts from addresses the card's author wrote into it. When a card's UI wants to call the model, each card asks you first; once you agree, its requests go to the model provider of that chat. When a card's UI has its own API settings and the browser can't reach the address you entered, you're asked whether CicaTavern should connect for it instead (once per card and address); once you agree, what it sends goes to that address through CicaTavern. These answers are kept on your device; change them under Card UI permissions… in the card's menu.

## Code signing

CicaTavern.exe is not code-signed at the moment. The Windows package, including CicaTavern.exe, is built automatically from this repository's source by GitHub Actions (`.github/workflows/windows-release.yml`; the build logs are on the Actions page). Every release page lists the zip's SHA-256, which the in-app updater checks too; use it to verify a package you downloaded by hand.

The Android APK is signed locally by the author with their own key; the certificate fingerprint is on every release page.

## Running from source

Needs Node 24 or later.

```
npm install
npm start          # start and open http://127.0.0.1:8790/
npm test
npm run package    # build the Windows package into dist/ (with the current node.exe; CicaTavern.exe is compiled with MSVC, which needs the Visual Studio Build Tools C++ workload)
```
