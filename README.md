<p align="center"><a href="https://cicatavern.com"><img src="docs/screenshots/hero.webp" alt="CicaTavern：Agent 式的 AI 角色扮演酒馆应用，让故事可以像视觉小说和 RPG 游戏一样游玩，免费开源"></a></p>

<p align="center">
  <a href="https://github.com/Shikasar7/CicaTavern/releases/latest"><img src="https://img.shields.io/github/v/release/Shikasar7/CicaTavern?label=%E4%B8%8B%E8%BD%BD&color=f2a63b&labelColor=0b323c" alt="最新版本"></a>
  <a href="https://github.com/Shikasar7/CicaTavern/releases"><img src="https://img.shields.io/github/downloads/Shikasar7/CicaTavern/total?label=%E4%B8%8B%E8%BD%BD%E6%AC%A1%E6%95%B0&color=3f8392&labelColor=0b323c" alt="下载次数"></a>
  <a href="https://github.com/Shikasar7/CicaTavern/stargazers"><img src="https://img.shields.io/github/stars/Shikasar7/CicaTavern?label=Star&color=3f8392&labelColor=0b323c" alt="Star 数"></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20Mac%20%7C%20Android%20%7C%20iOS-3f8392?labelColor=0b323c" alt="支持 Windows、Mac、安卓和 iOS">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-3f8392?labelColor=0b323c" alt="许可证 AGPL-3.0"></a>
</p>

<p align="center"><b><a href="https://cicatavern.com">官网</a></b> · <b><a href="https://github.com/Shikasar7/CicaTavern/releases/latest">下载</a></b> · <a href="https://cnb.cool/cicatavern/CicaTavern/-/releases">国内镜像</a> · <a href="#快速开始">快速开始</a> · <a href="docs/guide.md">使用指南</a> · <a href="CHANGELOG.md">更新日志</a></p>

<details>
<summary><b>English</b> · click to read this page in English</summary>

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

</details>

# CicaTavern

**Agent 式的 AI 角色扮演酒馆应用，让故事可以像视觉小说和 RPG 游戏一样游玩，免费开源。**

兼容 SillyTavern 的角色卡、世界书和预设，用**你自己的模型 API** 跑剧情，在 Windows、Mac、安卓和 iPhone 上都能玩。数据全部存在你自己的设备上。

**官网：<https://cicatavern.com>**

**qq群：1129571294 欢迎来玩~**

**Discord：[CicaTavern 小酒馆](https://discord.gg/kMdJJCKA5u)**

| | |
| --- | --- |
| 💰 **长对话省钱** | 前缀固定、每轮只追加，缓存命中九成以上 |
| 🎭 **三种玩法** | 读文字、视觉小说、回合制战斗，随时切换 |
| 🧩 **兼容酒馆** | 卡、世界书、预设、正则、MVU、状态栏、酒馆助手脚本，导进来就能玩 |
| 🏮 **创意工坊** | 在应用里找卡、装预设和插件，自己做的也能发上去 |
| 🔄 **多端同步** | 电脑上写几轮，拿起手机接着玩，只在你家的网络里传 |
| 🖌️ **画图和配音** | 立绘、表情、场景、CG 在应用里画，对白和旁白各用一种音色 |

<p align="center"><sub>截图都是真实界面。画面里的角色卡是作者的《红尘剑心录》《云栖灵兽录》等，应用里不附带。</sub></p>

## 能做什么

### 同一段故事，三种玩法

像小说一样读；一键切成视觉小说，说话的人站到前面，一句一句点下去；动起手来就是回合制战斗。同一段对话，随时换。

<p align="center"><img src="docs/screenshots/play-watch.webp" alt="视觉小说模式：三位角色同时在台上，说话的温若素站在中间" width="880"></p>

<table>
<tr>
<td width="50%"><img src="docs/screenshots/play-read.webp" alt="文字模式：醉红楼的雨夜，正文下面是卡自带的状态栏"></td>
<td width="50%"><img src="docs/screenshots/play-fight.webp" alt="三对三的回合制战斗，撞色界面"></td>
</tr>
</table>

### 聊得越久，越省

角色卡、世界书和预设放在固定的前缀里，每轮只往后追加，长对话每轮的缓存命中在九成以上。便宜，出字也快。

<p align="center"><img src="docs/screenshots/cache.png" alt="前缀固定、每轮只追加，所以长对话每轮都能命中缓存；常见的每轮重新拼装提示词的做法会让缓存失效" width="880"></p>

**长期记忆（Beta）**：压缩掉的旧剧情记成一条条人物、事件和约定，故事再提到时会想起来。

<p align="center"><img src="web/whatsnew/2.3.0-memory.webp" alt="长期记忆：提到「码头」时想起第 5–6 轮许下的看灯之约；记忆簿把人物、事件、约定记成一条条" width="880"></p>

### 什么故事，配什么规则

游戏规则按卡开启，默认关。选一个题材包，数值、技能、装备的叫法和玩法一起换：武侠、修仙、西幻、现代、科幻、克苏鲁、怪兽养成、网游、变身机甲、末日求生、日常，也能自己做一个。**成败由程序算，模型只负责把结果写好。**

<p align="center"><img src="docs/screenshots/genres.webp" alt="同一套规则，四种题材：武侠、怪兽养成、科幻和克苏鲁的战斗" width="880"></p>

<table>
<tr>
<td width="50%"><img src="docs/screenshots/dice.webp" alt="掷骰动画：二十面骰滚出结果，加上属性，和难度比"><br><b>掷骰子</b>：成不成，二十面骰说了算。</td>
<td width="50%"><img src="docs/screenshots/play-qte.webp" alt="战斗里的一次 QTE，古风界面"><br><b>见招拆招</b>：被缠住了限时挣脱，打破护体也能反过来压住对手。</td>
</tr>
</table>

<p align="center"><img src="docs/screenshots/companions.webp" alt="手机上的灵兽册：出战的三只，和一只灵兽的属性、技能、进化路线" width="440"><br><b>支持宠物养成进化玩法</b>：收服、组队、升级、进化。</p>

### 模拟经营：在故事旁边开一家店

角色卡可以带一家店，你来当掌柜。

每天给后厨、大堂各定一张单子，派伙计照着做。点「打烊」，客人一位位进门结账：哪道菜卖断了、谁没吃上，一眼就看得见，这一天的故事接着写出来。

日子长了，要招人、给伙计升星，和各家势力处好关系，过完春夏秋冬，还得赶在期限前把地契一张张赎回来。结局不止一种。

示例卡「红尘客栈」在创意工坊里就能装；想开自己的店，在卡的编辑器里写。

<p align="center"><img src="docs/screenshots/sim.webp" alt="电脑上是冬天的红尘客栈，右边翻开伙计白缨的一页；手机上是春天的后院，菜畦、酒窖，还有几处等着扩建" width="880"></p>

### 画出来，还会动

一键给剧情配图。立绘、表情、衣服、场景和 CG 都能在应用里画，支持 OpenAI 兼容接口、Gemini、NovelAI、ComfyUI 和 SD WebUI。立绘会呼吸、眨眼、看向鼠标；一张卡还能带几种画风，玩家自己选。

<p align="center"><img src="docs/screenshots/art-styles.webp" alt="同一张脸的两种画风：左半边水墨丹青，右半边浮光掠影" width="880"></p>

**朗读**：点一句对白就念一句，也能整段连着听。旁白和每个角色各用一种音色，支持云端音色、浏览器音色和本机模型；也能语音输入。官网上有一段[能翻能听的故事](https://cicatavern.com/#modes)。

### 更多玩法

<table>
<tr>
<td width="50%"><img src="web/whatsnew/2.7.0-plot.webp" alt="剧本模式"><br><b>剧本</b>：写好大纲，或者让向导写。走到哪一幕、错过哪条支线，路线图上都看得到。</td>
<td width="50%"><img src="web/whatsnew/2.9.0-novel.webp" alt="读小说"><br><b>读小说</b>：导入一本小说，按章节放成视觉小说，人物和场景边读边画；也能不开视觉小说，一屏一章地读。</td>
</tr>
<tr>
<td><img src="web/whatsnew/2.9.0-group.webp" alt="群聊"><br><b>群聊</b>：几个角色坐一桌，各说各的，还会发表情包。</td>
<td><img src="web/whatsnew/2.7.0-themes.webp" alt="状态栏主题"><br><b>换外观</b>：状态栏有十几种主题，战斗和掷骰能换成古风、怀旧游戏机和酷炫。</td>
</tr>
</table>

### 引导式创作角色卡

说不清想要什么也没关系，向导一轮轮问你，定好方案后写出世界书、开场白和状态栏。也能从一本小说开始，或者把几本小说串成穿书。导出的 PNG 在 SillyTavern 里也能用。

<p align="center"><img src="docs/screenshots/forge-talk.png" alt="创作向导：每个选项附一句试读，文风用几段试写来挑，右侧的设定草图随选择更新" width="880"></p>

### 创意工坊

角色卡、预设、文风、世界书、正则集、插件、mod 和扩展，在应用里一键安装，有新版就更新，不合适能退回去。浏览和安装不用登录。自己做的直接发上去，发作品升创作者等级、拿徽章。

<p align="center"><img src="docs/screenshots/workshop.webp" alt="创意工坊的浏览页（作者和数字是演示数据）" width="880"></p>

### 电脑和手机都能玩

<img src="docs/screenshots/phones.webp" alt="手机上的文字模式和视觉小说" width="380" align="right">

- **多端同步**：同一个局域网里的电脑、Mac、安卓手机、iPhone 和 iPad 配对一次，角色卡、对话和设置自动保持一致；手机、平板之间也能直接同步，不用电脑。两边都改过的会问你，能撤销、能找回。内容加密，不经过任何服务器。
- **手机独立玩**：装安卓版，或者用 iPhone、iPad 的[测试版](https://testflight.apple.com/join/wsT7kT4b)，不用开电脑。
- **手机当屏幕**：电脑开着时，手机浏览器扫码打开就能玩。
- 界面专门适配了手机屏幕，有简体中文、繁体中文和英文。

<br clear="right">

<details>
<summary><b>还有这些</b></summary>

- **发图片**：把照片、截图发给角色看，一条消息最多 4 张（要用能看图的模型）
- **插件**：加按钮、面板、整页和悬浮窗，还能换掉经营的盘面；能做什么装之前就列出来，要紧的事先问你
- **扩展**：直接在应用页面里运行，能换整个界面；它能读你的聊天和密钥，工坊里的每一版都有人读过代码，别处来的只装信得过的人写的（iPhone 和 iPad 上没有）
- **换装间**：给角色换衣服，先看再穿；衣服、表情和动作都能自己加
- **回收站和撤销**：删掉的角色卡、预设、世界书、人设和文风留 30 天；插件和脚本对卡、预设、世界书和人设的改动，也能撤回
- **写作**：行动选项、分支和重写、剧情向导、多种文风、去人机感、屏蔽词、快捷回复、隐藏楼层
- **兼容**：MVU 和 MVU Zod、EJS 模板、正则、酒馆助手脚本、RisuAI 卡，SillyTavern 对话记录导入导出
- **修改角色卡**：对着卡说怎么改，逐处比对再采用；「检查这张卡」帮你找毛病
- **视觉小说**：自动播放、存档读档、回看、CG 回廊、背景音乐、战斗音效
- **直连对话**：不用角色卡，直接和模型聊，能联网搜索、读写你指定的文件夹
- **备份**：打包换设备，看每张卡占多少空间，应用内更新和退回上一版

每一项怎么用，见[功能详解](docs/guide/reference/README.md)。

</details>

## 快速开始

| 平台 | 下载 | 怎么装 |
| --- | --- | --- |
| **Windows** 10、11 | [`win-x64.zip`](https://github.com/Shikasar7/CicaTavern/releases/latest) | 解压到任意位置，双击 **CicaTavern.exe** |
| **安卓**（arm64） | [`android-arm64.apk`](https://github.com/Shikasar7/CicaTavern/releases/latest) | 直接安装 |
| **Mac**（测试版） | [`mac-arm64.dmg` / `mac-x64.dmg`](https://github.com/Shikasar7/CicaTavern/releases/latest) | 拖进「应用程序」 |
| **iPhone、iPad**（测试版） | [TestFlight](https://testflight.apple.com/join/wsT7kT4b) | iOS 16 以上 |

GitHub 下载慢的话，用[国内镜像](https://cnb.cool/cicatavern/CicaTavern/-/releases)。

1. 顶栏模型选择最下面的「管理模型供应商…」→「添加」→「从模板开始」，选一家，粘贴 API Key。
2. 左上「导入角色卡、世界书或预设」，选一张 SillyTavern 的角色卡；或者打开「创意工坊」装一张。
3. 点「新对话」开始。

> [!NOTE]
> Windows 第一次打开时可能提示「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」。

每个功能怎么用、报错怎么办，看 **[使用指南](docs/guide.md)**：26 章，按你想做的事来分。应用里也有，点左栏最下面的「指南」。

### 能接什么

| | |
| --- | --- |
| **模型** | DeepSeek、OpenRouter、Anthropic、OpenAI、Gemini、Vertex AI、本机 Ollama，以及任何 OpenAI 或 Anthropic 兼容接口；电脑上还能登录 ChatGPT 会员，用会员额度聊 |
| **画图** | OpenAI 兼容接口、Gemini、NovelAI、ComfyUI、SD WebUI；安卓上还能用手机里的 Metheus 或 Nightmare Mobile |
| **朗读** | 云端音色、浏览器自带音色、本机语音模型 |

## 做内容 / 交给 AI 做

想给 CicaTavern 做角色卡、卡片界面、插件、mod，投到创意工坊：看 **[创作者工具包](https://github.com/CicaTavern-Workshop/creator-kit)**（[国内镜像](https://cnb.cool/cicatavern/workshop/creator-kit)）。里面有教程、样板和检查打包命令；用 Claude Code、Codex 这类编程助手的话，把工具包交给它，它会先读 [AGENTS.md](https://github.com/CicaTavern-Workshop/creator-kit/blob/main/AGENTS.md)。

## 隐私

没有账号也能玩。聊天不经过我们的服务器：角色卡、对话和密钥都在你自己的设备上，内容只发给你填的模型、画图和朗读服务。只有创意工坊的登录、评论和投稿会用到工坊的服务器。

## 支持

本项目开发至今已花费 500 亿 + token，从 10 月开始几十天里更新了 60+ 个版本w

<p align="center"><img src="docs/screenshots/support-usage.png" alt="开发用量统计：10 月 1 日到 12 月 19 日共 547 亿 token、17 万次请求" width="720"></p>

如果您玩得开心，也想支持一下作者的话，可以请作者喝杯奶茶回回血嘿嘿，万分感谢！有了您的支持，作者一定小皮鞭抽自己加速更新 (ง •̀_•́)ง

<p align="center"><img src="docs/screenshots/support-qr.webp" alt="赞赏码：微信和支付宝都能扫" width="280"></p>

感谢大家一直以来的喜爱和反馈，你们就是我持续努力的最大动力~

## 许可证

[GNU AGPL-3.0](LICENSE)，版权归 Shikasar7 所有。免费使用。如修改后再发布要同样开源。提交代码前请看 [CONTRIBUTING.md](CONTRIBUTING.md)。

本项目与 Anthropic、OpenAI、Google 等模型服务商没有关联，无商业推广。费用按你自己添加的供应商账号计费。角色卡、世界书、预设的版权归原作者所有。
