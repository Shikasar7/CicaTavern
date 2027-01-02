<!-- 由 scripts/creator-kit.mjs build 按 CicaTavern 4.1.0 的代码生成（web/shared/th-api.js），不要手改：改应用代码再生成。 -->

# 酒馆助手兼容（Tavern Helper 4.x）

适用：CicaTavern 3.0.0 起，「备注」写着「4.0.0 起」「4.0.1 起」的除外：更早的版本里没有这些函数，脚本调用到那一步会失败。CicaTavern 有酒馆助手 4.8.19 的大部分函数，`getTavernHelperVersion()` 报的也是这个版本（4.0.0 报 4.8.0）。卡的脚本有两个地方运行：

- **页面**：卡片界面、卡脚本、插件的框架里（大部分脚本）；
- **服务器**：跟着变量走的脚本（MVU 的变量规则等），在应用的沙盒里运行，没有页面。

只用下表里「支持」的函数，不要自己编；调用「不支持」的会失败（未定义或报「不支持」）。`check` 会把卡里调用的不支持函数列出来。

| 函数 | 模块 | 页面 | 服务器 | 备注 |
| --- | --- | --- | --- | --- |
| `playAudio` | audio | 支持 | 支持 |  |
| `pauseAudio` | audio | 支持 | 支持 |  |
| `getAudioList` | audio | 支持 | 支持 |  |
| `replaceAudioList` | audio | 支持 | 支持 |  |
| `appendAudioList` | audio | 支持 | 支持 |  |
| `getAudioSettings` | audio | 支持 | 支持 |  |
| `setAudioSettings` | audio | 支持 | 支持 |  |
| `getCurrentAudio` | audio | 支持 | 支持 |  |
| `getCharData` | character | 支持 | 支持 |  |
| `getCharAvatarPath` | character | 支持 | 支持 |  |
| `getChatHistoryBrief` | character | 支持 | 不支持 | 4.0.0 起 |
| `getChatHistoryDetail` | character | 支持 | 不支持 | 4.0.0 起 |
| `getCharacter` | character | 支持 | 支持 |  |
| `getCharacterNames` | character | 支持 | 支持 |  |
| `getCharacterIds` | character | 支持 | 支持 | 服务器 4.0.1 起 |
| `getCurrentCharacterName` | character | 支持 | 支持 |  |
| `getCurrentCharacterId` | character | 支持 | 支持 | 服务器 4.0.1 起 |
| `createCharacter` | character | 支持 | 不支持 | 4.0.0 起 |
| `createOrReplaceCharacter` | character | 支持 | 不支持 | 4.0.0 起 |
| `replaceCharacter` | character | 支持 | 不支持 | 4.0.0 起 |
| `updateCharacterWith` | character | 支持 | 不支持 | 4.0.0 起 |
| `deleteCharacter` | character | 支持 | 不支持 | 4.0.0 起 |
| `getChatMessages` | chat_message | 支持 | 支持 |  |
| `setChatMessages` | chat_message | 支持 | 支持 |  |
| `setChatMessage` | chat_message | 支持 | 支持 |  |
| `createChatMessages` | chat_message | 支持 | 支持 |  |
| `deleteChatMessages` | chat_message | 支持 | 支持 |  |
| `rotateChatMessages` | chat_message | 不支持 | 支持 |  |
| `formatAsDisplayedMessage` | displayed_message | 支持 | 支持 | 页面 4.0.0 起 |
| `retrieveDisplayedMessage` | displayed_message | 支持 | 不支持 | 4.0.0 起 |
| `refreshOneMessage` | displayed_message | 支持 | 支持 | 页面 4.0.0 起 |
| `eventOn` | event | 支持 | 支持 |  |
| `eventOnce` | event | 支持 | 支持 |  |
| `eventMakeFirst` | event | 支持 | 支持 |  |
| `eventMakeLast` | event | 支持 | 支持 |  |
| `eventOnButton` | event | 支持 | 支持 |  |
| `eventEmit` | event | 支持 | 支持 |  |
| `eventEmitAndWait` | event | 支持 | 支持 |  |
| `eventRemoveListener` | event | 支持 | 支持 |  |
| `eventClearEvent` | event | 支持 | 支持 |  |
| `eventClearListener` | event | 支持 | 支持 |  |
| `eventClearAll` | event | 支持 | 支持 |  |
| `isAdmin` | extension | 支持 | 支持 | 4.0.0 起 |
| `getExtensionType` | extension | 支持 | 支持 | 4.0.0 起 |
| `getExtensionInstallationInfo` | extension | 支持 | 支持 | 4.0.0 起 |
| `installExtension` | extension | 不支持 | 不支持 |  |
| `uninstallExtension` | extension | 不支持 | 不支持 |  |
| `reinstallExtension` | extension | 不支持 | 不支持 |  |
| `updateExtension` | extension | 不支持 | 不支持 |  |
| `generate` | generate | 支持 | 支持 |  |
| `generateRaw` | generate | 支持 | 支持 |  |
| `getModelList` | generate | 支持 | 不支持 | 4.0.1 起 |
| `getProxyPresetNames` | generate | 支持 | 支持 | 4.0.1 起 |
| `stopGenerationById` | generate | 支持 | 支持 |  |
| `stopAllGeneration` | generate | 支持 | 支持 |  |
| `initializeGlobal` | global | 支持 | 支持 |  |
| `waitGlobalInitialized` | global | 支持 | 支持 |  |
| `importRawCharacter` | import_raw | 支持 | 不支持 | 4.0.0 起 |
| `importRawChat` | import_raw | 支持 | 不支持 | 4.0.0 起 |
| `importRawPreset` | import_raw | 支持 | 不支持 | 4.0.0 起 |
| `importRawWorldbook` | import_raw | 支持 | 不支持 | 4.0.0 起 |
| `importRawTavernRegex` | import_raw | 不支持 | 不支持 |  |
| `injectPrompts` | inject | 支持 | 支持 |  |
| `uninjectPrompts` | inject | 支持 | 支持 |  |
| `getLorebookSettings` | lorebook | 支持 | 不支持 | 4.0.0 起 |
| `setLorebookSettings` | lorebook | 支持 | 不支持 | 4.0.0 起 |
| `getCharLorebooks` | lorebook | 支持 | 支持 |  |
| `setCurrentCharLorebooks` | lorebook | 支持 | 不支持 | 4.0.0 起 |
| `getLorebooks` | lorebook | 支持 | 支持 |  |
| `createLorebook` | lorebook | 支持 | 支持 |  |
| `deleteLorebook` | lorebook | 支持 | 不支持 | 4.0.0 起 |
| `getChatLorebook` | lorebook | 支持 | 支持 |  |
| `setChatLorebook` | lorebook | 支持 | 支持 | 4.0.0 起 |
| `getOrCreateChatLorebook` | lorebook | 支持 | 支持 | 4.0.0 起 |
| `getLorebookEntries` | lorebook_entry | 支持 | 支持 |  |
| `setLorebookEntries` | lorebook_entry | 支持 | 支持 |  |
| `replaceLorebookEntries` | lorebook_entry | 支持 | 支持 |  |
| `updateLorebookEntriesWith` | lorebook_entry | 支持 | 支持 |  |
| `createLorebookEntries` | lorebook_entry | 支持 | 支持 |  |
| `createLorebookEntry` | lorebook_entry | 支持 | 支持 |  |
| `deleteLorebookEntries` | lorebook_entry | 支持 | 支持 |  |
| `deleteLorebookEntry` | lorebook_entry | 支持 | 支持 |  |
| `registerMacroLike` | macro_like | 支持 | 支持 |  |
| `unregisterMacroLike` | macro_like | 支持 | 支持 |  |
| `getPersona` | persona | 支持 | 支持 |  |
| `getPersonaNames` | persona | 支持 | 支持 |  |
| `getPersonaIds` | persona | 支持 | 支持 |  |
| `getCurrentPersonaName` | persona | 支持 | 支持 |  |
| `getCurrentPersonaId` | persona | 支持 | 支持 |  |
| `getPersonaAvatarPath` | persona | 支持 | 支持 |  |
| `createPersona` | persona | 支持 | 不支持 | 4.0.0 起 |
| `createOrReplacePersona` | persona | 支持 | 不支持 | 4.0.0 起 |
| `replacePersona` | persona | 支持 | 不支持 | 4.0.0 起 |
| `updatePersonaWith` | persona | 支持 | 不支持 | 4.0.0 起 |
| `deletePersona` | persona | 支持 | 不支持 | 4.0.0 起 |
| `getPresetNames` | preset | 支持 | 不支持 |  |
| `getLoadedPresetName` | preset | 支持 | 不支持 |  |
| `loadPreset` | preset | 支持 | 不支持 | 4.0.0 起 |
| `getPreset` | preset | 支持 | 不支持 |  |
| `createPreset` | preset | 支持 | 不支持 | 4.0.0 起 |
| `createOrReplacePreset` | preset | 支持 | 不支持 | 4.0.0 起 |
| `replacePreset` | preset | 支持 | 不支持 |  |
| `updatePresetWith` | preset | 支持 | 不支持 |  |
| `setPreset` | preset | 支持 | 不支持 |  |
| `deletePreset` | preset | 支持 | 不支持 | 4.0.0 起 |
| `renamePreset` | preset | 支持 | 不支持 | 4.0.0 起 |
| `getScriptId` | script | 支持 | 支持 |  |
| `getScriptName` | script | 支持 | 支持 |  |
| `getScriptInfo` | script | 支持 | 支持 |  |
| `replaceScriptInfo` | script | 支持 | 支持 |  |
| `getScriptButtons` | script | 支持 | 支持 |  |
| `replaceScriptButtons` | script | 支持 | 支持 |  |
| `appendInexistentScriptButtons` | script | 支持 | 支持 |  |
| `updateScriptButtonsWith` | script | 支持 | 支持 |  |
| `getButtonEvent` | script | 支持 | 支持 |  |
| `getAllEnabledScriptButtons` | script | 支持 | 支持 | 服务器 4.0.0 起 |
| `getScriptTrees` | script | 支持 | 支持 | 服务器 4.0.0 起 |
| `triggerSlash` | slash | 支持 | 支持 |  |
| `triggerSlashWithResult` | slash | 支持 | 支持 |  |
| `formatAsTavernRegexedString` | tavern_regex | 支持 | 支持 |  |
| `isCharacterTavernRegexesEnabled` | tavern_regex | 支持 | 支持 |  |
| `getTavernRegexes` | tavern_regex | 支持 | 支持 |  |
| `replaceTavernRegexes` | tavern_regex | 支持 | 支持 |  |
| `updateTavernRegexesWith` | tavern_regex | 支持 | 支持 |  |
| `substitudeMacros` | util | 支持 | 支持 |  |
| `getLastMessageId` | util | 支持 | 支持 |  |
| `getCurrentMessageId` | util | 支持 | 支持 |  |
| `getMessageId` | util | 支持 | 支持 |  |
| `getIframeName` | util | 支持 | 支持 |  |
| `errorCatched` | util | 支持 | 支持 |  |
| `reloadIframe` | util | 支持 | 支持 |  |
| `getVariables` | variables | 支持 | 支持 |  |
| `replaceVariables` | variables | 支持 | 支持 |  |
| `updateVariablesWith` | variables | 支持 | 支持 |  |
| `insertOrAssignVariables` | variables | 支持 | 支持 |  |
| `insertVariables` | variables | 支持 | 支持 |  |
| `deleteVariable` | variables | 支持 | 支持 |  |
| `getAllVariables` | variables | 支持 | 支持 |  |
| `registerVariableSchema` | variables | 支持 | 支持 |  |
| `getTavernHelperVersion` | version | 支持 | 支持 | 页面 4.0.0 起 |
| `getFrontendVersion` | version | 支持 | 支持 | 4.0.0 起 |
| `getTavernVersion` | version | 支持 | 支持 | 4.0.0 起 |
| `updateTavernHelper` | version | 不支持 | 不支持 |  |
| `updateFrontendVersion` | version | 不支持 | 不支持 |  |
| `getWorldbookNames` | worldbook | 支持 | 支持 |  |
| `getGlobalWorldbookNames` | worldbook | 支持 | 支持 |  |
| `rebindGlobalWorldbooks` | worldbook | 支持 | 不支持 | 4.0.0 起 |
| `getCharWorldbookNames` | worldbook | 支持 | 支持 |  |
| `rebindCharWorldbooks` | worldbook | 支持 | 不支持 | 4.0.0 起 |
| `getChatWorldbookName` | worldbook | 支持 | 支持 |  |
| `rebindChatWorldbook` | worldbook | 支持 | 支持 | 服务器 4.0.0 起 |
| `getOrCreateChatWorldbook` | worldbook | 支持 | 支持 | 4.0.0 起 |
| `createWorldbook` | worldbook | 支持 | 支持 |  |
| `createOrReplaceWorldbook` | worldbook | 支持 | 支持 |  |
| `deleteWorldbook` | worldbook | 支持 | 不支持 | 4.0.0 起 |
| `getWorldbook` | worldbook | 支持 | 支持 |  |
| `replaceWorldbook` | worldbook | 支持 | 支持 |  |
| `updateWorldbookWith` | worldbook | 支持 | 支持 |  |
| `createWorldbookEntries` | worldbook | 支持 | 支持 |  |
| `deleteWorldbookEntries` | worldbook | 支持 | 支持 |  |

## 需要声明的能力

卡和插件的代码能做什么，应用都会读出来写给玩家看；插件只能做声明过的事。投稿时`send`、`model`、`net`、`prepare`、`transport`、`request`各要写一句理由（`scriptsWhy`）。「从哪版起」之前的应用不认得这项能力：插件用到了，就在插件文件里写 `requires.app`（见 spec/plugin.md）。

| 能力 | 说明 | 只限 | 在哪能用 | 第一次用时问玩家 | 投稿要写理由 | 从哪版起 |
| --- | --- | --- | --- | --- | --- | --- |
| `vars` | 读写这段故事的状态数值（变量） |  | 页面、服务器 |  |  | 3.0.0 |
| `messages` | 读和修改最近的几条消息 |  | 页面、服务器 |  |  | 3.0.0 |
| `book` | 修改这段故事用的设定和正则（不影响别的对话） |  | 页面、服务器 |  |  | 3.0.0 |
| `preset` | 卡改预设（4.0.0 起不问玩家，改完给一条能撤销的提示） | 只限卡 | 页面 |  |  | 3.0.0 |
| `inject` | 给模型加额外的指示 |  | 页面、服务器 |  |  | 3.0.0 |
| `audio` | 播放声音 |  | 页面、服务器 |  |  | 3.0.0 |
| `buttons` | 添加快捷按钮 |  | 页面 |  |  | 3.0.0 |
| `send` | 自己替玩家发送消息 |  | 页面 | 是 | 是 | 3.0.0 |
| `model` | 自己调用模型，每次都计费 |  | 页面、服务器 | 是 | 是 | 3.0.0 |
| `net` | 连接网络 |  | 页面、服务器 | 是 | 是 | 3.0.0 |
| `prepare` | 玩家发送前读取输入和最近可见消息（默认 12 条，最多 50 条），补充本轮参考资料（自动调用模型还要 model） | 只限插件 | 页面 | 是 | 是 | 4.1.0 |
| `transport` | 改写发给模型的请求和收到的回复（玩家在每台酒馆，就是运行它的电脑或手机上，第一次用时同意） | 只限插件 | 服务器 | 是 | 是 | 3.2.0 |
| `request` | 用 SillyTavern 的事件在发送前读到并改写请求（CHAT_COMPLETION_PROMPT_READY、GENERATE_AFTER_DATA、CHAT_COMPLETION_SETTINGS_READY；玩家第一次用时同意）。插件用 transport | 只限卡 | 页面 | 是 | 是 | 4.0.0 |
| `system` | 读应用为这段故事记下的东西：上下文用量、剧情存档、记忆簿、视觉小说的状态，收它们变了的通知（只读） | 只限插件 | 页面、服务器 |  |  | 3.2.0 |
| `recall` | 读这段对话和记忆簿，决定每轮想起哪些（CicaTavern.memory.provideRecall，在服务器的沙盒里跑）；不问玩家 | 只限插件 | 服务器 |  |  | 4.0.1 |
| `background` | 页面关着时也自己运行：每几轮，或空闲时（CicaTavern.background.register，在服务器的沙盒里跑）；不问玩家 | 只限插件 | 服务器 |  |  | 4.0.1 |
| `compact` | 代替应用写剧情存档：会读到要压缩的剧情（CicaTavern.compaction.provide、run）；不问玩家 | 只限插件 | 页面 |  |  | 4.0.1 |
| `remote` | 从网上加载代码运行（官方的工坊不收） |  | 页面 |  |  | 3.0.0 |
| `panel` | 在右栏放一块面板 | 只限插件 | 页面 |  |  | 3.0.0 |
| `settings` | 在设置里放自己的一页 | 只限插件 | 页面 |  |  | 3.0.0 |
| `page` | 有自己的整页，打开时占满应用（pages.page） | 只限插件 | 页面 |  |  | 4.0.0 |
| `simBoard` | 换掉模拟经营的盘面（pages.simBoard）；在上面操作另要 game | 只限插件 | 页面 |  |  | 4.0.0 |
| `plugins` | 和别的插件互相发消息、要数据（CicaTavern.plugins，或文件里写了 provides） | 只限插件 | 页面 |  |  | 4.0.0 |
| `game` | 操作这张卡的游戏和经营（CicaTavern.simAct、switchHero、openSlab、spar）；只读不用 | 只限插件 | 页面 |  |  | 4.0.0 |
| `history` | 读这段对话的全部内容（CicaTavern.chat.messages）；最近几楼用 messages 就够 | 只限插件 | 页面、服务器 |  |  | 4.0.0 |
| `memoryWrite` | 往记忆簿里加、改、删条目（CicaTavern.memory.add、update、remove）；玩家改过和固定的不能动 | 只限插件 | 页面、服务器 |  |  | 4.0.0 |
| `presets` | 新建、修改、切换和删除预设（CicaTavern.presets，和酒馆助手的 createPreset、replacePreset 这类） | 只限插件 | 页面 |  |  | 4.0.0 |
| `personas` | 新建、修改、切换和删除玩家的人设（CicaTavern.personas，和 createPersona、replacePersona 这类；读别的人设也算） | 只限插件 | 页面 |  |  | 4.0.0 |
| `characters` | 新建、修改和删除角色卡，不删对话（CicaTavern.characters，和 createCharacter、updateCharacterWith 这类；读别的卡也算） | 只限插件 | 页面 |  |  | 4.0.0 |
| `books` | 新建、修改和删除世界书，改哪些书在用（CicaTavern.books，和 deleteWorldbook、rebindGlobalWorldbooks 这类）；只改这段对话的用 book | 只限插件 | 页面 |  |  | 4.0.0 |
| `overlay` | 在宿主管理的浮窗里展示独立页面（仅 pages.overlay） | 只限插件 | 页面 |  |  | 3.2.1 |
| `navigationRead` | 读角色卡名字、头像和对话列表，不含消息正文（CicaTavern.navigation） | 只限插件 | 页面 |  |  | 3.2.1 |
| `navigationSwitch` | 玩家点过插件后切换卡片或对话（CicaTavern.navigation.openCard、openChat） | 只限插件 | 页面 |  |  | 3.2.1 |
| `appUi` | 在悬浮页显示应用的提示和选择框；玩家点过后打开应用的功能页（CicaTavern.ui.open） | 只限插件 | 页面 |  |  | 3.2.1 |
| `libraryEdit` | 改卡的收藏、置顶、分组，或重命名对话；每次由应用问玩家（CicaTavern.library） | 只限插件 | 页面 |  |  | 3.2.1 |

框架里的请求要什么能力：

| 请求 | 能力 |
| --- | --- |
| `chatHistory` | `history` |
| `state` | `vars` |
| `chatVars` | `vars` |
| `editMessage` | `messages` |
| `createMessages` | `messages` |
| `deleteMessages` | `messages` |
| `opening` | `messages` |
| `compactSet` | `compact` |
| `compactAnswer` | `compact` |
| `compactRun` | `compact` |
| `worldbook` | `book` |
| `regex` | `book` |
| `inject` | `inject` |
| `audio` | `audio` |
| `generate` | `model` |
| `fetch` | `net` |
| `fetchAllow` | `net` |
| `send` | `send` |
| `pluginPanel` | `panel` |
| `pluginSettings` | `settings` |
| `pluginPage` | `page` |
| `pluginsList` | `plugins` |
| `pluginsEmit` | `plugins` |
| `pluginsHandle` | `plugins` |
| `pluginsAsk` | `plugins` |
| `pluginRead` | `system` |
| `vnState` | `system` |
| `voiceSpeak` | `audio` |
| `voiceStop` | `audio` |
| `reasoningTag` | 只有卡自己能用（插件不行） |
| `macroLike` | `inject` |
| `openSlab` | `game` |
| `spar` | `game` |
| `switchHero` | `game` |
| `simAct` | `game` |

斜杠命令（`triggerSlash`）要什么能力：

| 命令 | 能力 |
| --- | --- |
| /sendas | `messages` |
| /cut | `messages` |
| /del | `messages` |
| /hide | `messages` |
| /unhide | `messages` |
| /hideold | `messages` |
| /gen | `model` |
| /genraw | `model` |
| /setentryfield | `book` |
| /getentryfield | `book` |
| /findentry | `book` |
| /trigger | 开始一轮对话：`send` |
| /regenerate | 开始一轮对话：`send` |
| /continue | 开始一轮对话：`send` |
| /send | 写进输入框：`messages` 或 `send` |
| /sys | 写进输入框：`messages` 或 `send` |
| /narrator | 写进输入框：`messages` 或 `send` |
| /setinput | 写进输入框：`messages` 或 `send` |

服务器沙盒里的请求：

| 请求 | 能力 |
| --- | --- |
| `regex.replace` | `book` |
| `book.replace` | `book` |
| `book.create` | `book` |
| `book.chat` | `book` |
| `book.bind` | `book` |
| `inject` | `inject` |
| `uninject` | `inject` |
| `generate` | `model` |
| `read` | `system` |

## 事件

`eventOn(名字, fn)` 能听的事件：SillyTavern 的（`tavern_events`）、酒馆助手的（`iframe_events`）和 MVU 的。卡自己起的事件名不要和它们重名。

「会触发」是「否」的只是个名字：在这里听它，代码能加载，但它永远不会来。「能改什么」是听的代码在这一刻能影响这一轮的：页面上的事件只是通知，改不了正在进行的那一轮；服务器沙盒里的（跟着变量走的脚本）能改。

| 常量 | 事件名 | 会触发 | 什么时候 | 参数 | 能改什么 | 页面 | 服务器 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `tavern_events.APP_READY` | `app_ready` | 否 |  |  |  |  |  |
| `tavern_events.EXTRAS_CONNECTED` | `extras_connected` | 否 |  |  |  |  |  |
| `tavern_events.MESSAGE_SWIPED` | `message_swiped` | 是 | 换到另一条回复（重新生成、左右翻） | `(messageId)` | 服务器上：改变量 | 发 | 发 |
| `tavern_events.MESSAGE_SENT` | `message_sent` | 是 | 玩家发出消息、这一轮开始之前 | `(messageId)` | 服务器上：改变量、加指示、改设定，这一轮就用上 | 发 | 发 |
| `tavern_events.MESSAGE_RECEIVED` | `message_received` | 是 | 有新回复时才发；页面在 generation_ended 之后，服务器在它之前 | `(messageId, 'normal')` | 服务器上：改变量 | 发 | 发 |
| `tavern_events.MESSAGE_EDITED` | `message_edited` | 是 | 玩家改了一条消息 | `(messageId)` | 服务器上：改变量 | 发 | 发 |
| `tavern_events.MESSAGE_DELETED` | `message_deleted` | 是 | 删了一条消息 | `(messageId)` | 服务器上：改变量 | 发 | 发 |
| `tavern_events.MESSAGE_UPDATED` | `message_updated` | 否 |  |  |  |  |  |
| `tavern_events.MESSAGE_FILE_EMBEDDED` | `message_file_embedded` | 否 |  |  |  |  |  |
| `tavern_events.MESSAGE_REASONING_EDITED` | `message_reasoning_edited` | 否 |  |  |  |  |  |
| `tavern_events.MESSAGE_REASONING_DELETED` | `message_reasoning_deleted` | 否 |  |  |  |  |  |
| `tavern_events.MESSAGE_SWIPE_DELETED` | `message_swipe_deleted` | 否 |  |  |  |  |  |
| `tavern_events.MORE_MESSAGES_LOADED` | `more_messages_loaded` | 否 |  |  |  |  |  |
| `tavern_events.IMPERSONATE_READY` | `impersonate_ready` | 否 |  |  |  |  |  |
| `tavern_events.GENERATION_STARTED` | `generation_started` | 是 | 紧接着 message_sent | `('normal', {}, false)` | 同 message_sent | 发 | 发 |
| `tavern_events.GENERATION_STOPPED` | `generation_stopped` | 是 | 页面确认本轮已停止，在 generation_ended 之后；普通失败不发 | `()` | 不能 | 发 |  |
| `tavern_events.GENERATION_ENDED` | `generation_ended` | 是 | 页面：本轮结束，失败或停止也发；参数是当前末条消息编号，不代表收到新回复。服务器：新回复的变量更新后 | `(messageId)` | 服务器上：改变量 | 发 | 发 |
| `tavern_events.SD_PROMPT_PROCESSING` | `sd_prompt_processing` | 否 |  |  |  |  |  |
| `tavern_events.EXTENSIONS_FIRST_LOAD` | `extensions_first_load` | 否 |  |  |  |  |  |
| `tavern_events.EXTENSION_SETTINGS_LOADED` | `extension_settings_loaded` | 否 |  |  |  |  |  |
| `tavern_events.SETTINGS_LOADED` | `settings_loaded` | 否 |  |  |  |  |  |
| `tavern_events.SETTINGS_UPDATED` | `settings_updated` | 否 |  |  |  |  |  |
| `tavern_events.MOVABLE_PANELS_RESET` | `movable_panels_reset` | 否 |  |  |  |  |  |
| `tavern_events.SETTINGS_LOADED_BEFORE` | `settings_loaded_before` | 否 |  |  |  |  |  |
| `tavern_events.SETTINGS_LOADED_AFTER` | `settings_loaded_after` | 否 |  |  |  |  |  |
| `tavern_events.CHATCOMPLETION_SOURCE_CHANGED` | `chatcompletion_source_changed` | 否 |  |  |  |  |  |
| `tavern_events.CHATCOMPLETION_MODEL_CHANGED` | `chatcompletion_model_changed` | 否 |  |  |  |  |  |
| `tavern_events.OAI_PRESET_CHANGED_BEFORE` | `oai_preset_changed_before` | 否 |  |  |  |  |  |
| `tavern_events.OAI_PRESET_CHANGED_AFTER` | `oai_preset_changed_after` | 否 |  |  |  |  |  |
| `tavern_events.OAI_PRESET_EXPORT_READY` | `oai_preset_export_ready` | 否 |  |  |  |  |  |
| `tavern_events.OAI_PRESET_IMPORT_READY` | `oai_preset_import_ready` | 否 |  |  |  |  |  |
| `tavern_events.WORLDINFO_SETTINGS_UPDATED` | `worldinfo_settings_updated` | 否 |  |  |  |  |  |
| `tavern_events.WORLDINFO_UPDATED` | `worldinfo_updated` | 否 |  |  |  |  |  |
| `tavern_events.CHARACTER_EDITOR_OPENED` | `character_editor_opened` | 否 |  |  |  |  |  |
| `tavern_events.CHARACTER_EDITED` | `character_edited` | 否 |  |  |  |  |  |
| `tavern_events.CHARACTER_PAGE_LOADED` | `character_page_loaded` | 否 |  |  |  |  |  |
| `tavern_events.USER_MESSAGE_RENDERED` | `user_message_rendered` | 否 |  |  |  |  |  |
| `tavern_events.CHARACTER_MESSAGE_RENDERED` | `character_message_rendered` | 是 | 回复显示出来之后 | `(messageId)` | 不能 | 发 |  |
| `tavern_events.FORCE_SET_BACKGROUND` | `force_set_background` | 否 |  |  |  |  |  |
| `tavern_events.CHAT_DELETED` | `chat_deleted` | 否 |  |  |  |  |  |
| `tavern_events.CHAT_CREATED` | `chat_created` | 否 |  |  |  |  |  |
| `tavern_events.GENERATE_BEFORE_COMBINE_PROMPTS` | `generate_before_combine_prompts` | 否 | 不会触发：应用自己拼请求，不经过 SillyTavern 的这一步。卡和预设要改请求，听 chat_completion_settings_ready；插件用 transport 能力（CicaTavern.transport.register） |  |  |  |  |
| `tavern_events.GENERATE_AFTER_COMBINE_PROMPTS` | `generate_after_combine_prompts` | 否 | 不会触发：应用自己拼请求，不经过 SillyTavern 的这一步。卡和预设要改请求，听 chat_completion_settings_ready；插件用 transport 能力（CicaTavern.transport.register） |  |  |  |  |
| `tavern_events.GENERATE_AFTER_DATA` | `generate_after_data` | 是 | 紧接着 chat_completion_prompt_ready | `({ prompt }, false)` | 同上，prompt 就是那份消息 | 发 |  |
| `tavern_events.WORLD_INFO_ACTIVATED` | `world_info_activated` | 是 | 这一轮的提示拼好以后、发给模型之前（重新生成用原来那份，不发；查看提示词不发）；报的是插件改写请求之前的 | `({ selected, included, carried })：各是 [{ book, uid, title }]，系统选中的、实际拼进去的、沿用之前发过的` | 不能 | 发 | 发 |
| `tavern_events.TEXT_COMPLETION_SETTINGS_READY` | `text_completion_settings_ready` | 否 | 不会触发：应用自己拼请求，不经过 SillyTavern 的这一步。卡和预设要改请求，听 chat_completion_settings_ready；插件用 transport 能力（CicaTavern.transport.register） |  |  |  |  |
| `tavern_events.CHAT_COMPLETION_SETTINGS_READY` | `chat_completion_settings_ready` | 是 | 紧接着 generate_after_data，发出之前的最后一步 | `({ messages, model, stream, max_tokens, chat_completion_source, type, … })` | 改 messages、tools、tool_choice、stream；别的参数由供应商设置决定，改了不用 | 发 |  |
| `tavern_events.CHAT_COMPLETION_PROMPT_READY` | `chat_completion_prompt_ready` | 是 | 每次发给模型之前（正常发、重新生成、继续生成、自动续写），玩家允许过这张卡或这个预设改请求以后才发 | `({ chat, dryRun: false })` | 直接改 chat 里的消息：增、删、改都行，第一条 system 是整份系统提示 | 发 |  |
| `tavern_events.CHARACTER_FIRST_MESSAGE_SELECTED` | `character_first_message_selected` | 否 |  |  |  |  |  |
| `tavern_events.CHARACTER_DUPLICATED` | `character_duplicated` | 否 |  |  |  |  |  |
| `tavern_events.CHARACTER_RENAMED` | `character_renamed` | 否 |  |  |  |  |  |
| `tavern_events.CHARACTER_RENAMED_IN_PAST_CHAT` | `character_renamed_in_past_chat` | 否 |  |  |  |  |  |
| `tavern_events.STREAM_REASONING_DONE` | `stream_reasoning_done` | 否 |  |  |  |  |  |
| `tavern_events.FILE_ATTACHMENT_DELETED` | `file_attachment_deleted` | 否 |  |  |  |  |  |
| `tavern_events.WORLDINFO_FORCE_ACTIVATE` | `worldinfo_force_activate` | 否 |  |  |  |  |  |
| `tavern_events.OPEN_CHARACTER_LIBRARY` | `open_character_library` | 否 |  |  |  |  |  |
| `tavern_events.ONLINE_STATUS_CHANGED` | `online_status_changed` | 否 |  |  |  |  |  |
| `tavern_events.IMAGE_SWIPED` | `image_swiped` | 否 |  |  |  |  |  |
| `tavern_events.CONNECTION_PROFILE_LOADED` | `connection_profile_loaded` | 否 |  |  |  |  |  |
| `tavern_events.CONNECTION_PROFILE_CREATED` | `connection_profile_created` | 否 |  |  |  |  |  |
| `tavern_events.CONNECTION_PROFILE_DELETED` | `connection_profile_deleted` | 否 |  |  |  |  |  |
| `tavern_events.CONNECTION_PROFILE_UPDATED` | `connection_profile_updated` | 否 |  |  |  |  |  |
| `tavern_events.TOOL_CALLS_PERFORMED` | `tool_calls_performed` | 否 |  |  |  |  |  |
| `tavern_events.TOOL_CALLS_RENDERED` | `tool_calls_rendered` | 否 |  |  |  |  |  |
| `tavern_events.SECRET_WRITTEN` | `secret_written` | 否 |  |  |  |  |  |
| `tavern_events.SECRET_DELETED` | `secret_deleted` | 否 |  |  |  |  |  |
| `tavern_events.SECRET_ROTATED` | `secret_rotated` | 否 |  |  |  |  |  |
| `tavern_events.SECRET_EDITED` | `secret_edited` | 否 |  |  |  |  |  |
| `tavern_events.PRESET_CHANGED` | `preset_changed` | 否 |  |  |  |  |  |
| `tavern_events.PRESET_DELETED` | `preset_deleted` | 否 |  |  |  |  |  |
| `tavern_events.PRESET_RENAMED` | `preset_renamed` | 否 |  |  |  |  |  |
| `tavern_events.PRESET_RENAMED_BEFORE` | `preset_renamed_before` | 否 |  |  |  |  |  |
| `tavern_events.MAIN_API_CHANGED` | `main_api_changed` | 否 |  |  |  |  |  |
| `tavern_events.WORLDINFO_ENTRIES_LOADED` | `worldinfo_entries_loaded` | 否 |  |  |  |  |  |
| `tavern_events.WORLDINFO_SCAN_DONE` | `worldinfo_scan_done` | 否 |  |  |  |  |  |
| `tavern_events.MEDIA_ATTACHMENT_DELETED` | `media_attachment_deleted` | 否 |  |  |  |  |  |
| `tavern_events.CHAT_CHANGED` | `chat_id_changed` | 是 | 切到另一段对话 | `(chatId)` | 不能 | 发 |  |
| `tavern_events.STREAM_TOKEN_RECEIVED` | `stream_token_received` | 否 | 不会触发：要看回复一段段出来，用框架自己的 generate 和 js_stream_token_received_incrementally |  |  |  |  |
| `tavern_events.SMOOTH_STREAM_TOKEN_RECEIVED` | `stream_token_received` | 否 | 不会触发：要看回复一段段出来，用框架自己的 generate 和 js_stream_token_received_incrementally |  |  |  |  |
| `tavern_events.GENERATION_AFTER_COMMANDS` | `GENERATION_AFTER_COMMANDS` | 是 | 紧接着 generation_started | `('normal', {}, false)` | 同 message_sent |  | 发 |
| `iframe_events.MESSAGE_IFRAME_RENDER_STARTED` | `message_iframe_render_started` | 否 |  |  |  |  |  |
| `iframe_events.MESSAGE_IFRAME_RENDER_ENDED` | `message_iframe_render_ended` | 否 |  |  |  |  |  |
| `iframe_events.GENERATION_REQUESTED` | `js_generation_requested` | 是 | 框架自己调 generate / generateRaw，发出之前 | `(id, 'generate' \| 'generateRaw', config)` | 不能 | 发 |  |
| `iframe_events.GENERATION_STARTED` | `js_generation_started` | 是 | 框架自己的 generate 开始 | `(id)` | 不能 | 发 |  |
| `iframe_events.STREAM_TOKEN_RECEIVED_FULLY` | `js_stream_token_received_fully` | 是 | 同上，给到目前为止的全文 | `(text, id)` | 不能 | 发 |  |
| `iframe_events.STREAM_TOKEN_RECEIVED_INCREMENTALLY` | `js_stream_token_received_incrementally` | 是 | 框架自己的 generate 流式收到一段 | `(delta, id)` | 不能 | 发 |  |
| `iframe_events.REASONING_TOKEN_RECEIVED_FULLY` | `js_reasoning_token_received_fully` | 否 |  |  |  |  |  |
| `iframe_events.REASONING_TOKEN_RECEIVED_INCREMENTALLY` | `js_reasoning_token_received_incrementally` | 否 |  |  |  |  |  |
| `iframe_events.GENERATION_ENDED` | `js_generation_ended` | 是 | 框架自己的 generate 写完 | `(text, id)` | 不能 | 发 |  |
| `Mvu.events.VARIABLE_INITIALIZED` | `mag_variable_initiailized` | 是 | 对话开始，变量第一次建好 | `(variables, 0)` | 改变量 |  | 发 |
| `Mvu.events.VARIABLE_UPDATE_STARTED` | `mag_variable_update_started` | 是 | 回复写完，开始按回复更新变量 | `(variables, false)` | 改变量 |  | 发 |
| `Mvu.events.COMMAND_PARSED` | `mag_command_parsed` | 是 | 读出回复里的变量命令之后 | `(variables, commands, text)` | 改变量、增删命令 |  | 发 |
| `Mvu.events.VARIABLE_UPDATE_ENDED` | `mag_variable_update_ended` | 是 | 变量更新完 | `(variables, oldVariables)；页面上只有 (variables)` | 服务器上：改变量 | 发 | 发 |
| `Mvu.events.BEFORE_MESSAGE_UPDATE` | `mag_before_message_update` | 是 | 变量更新完、存进这一楼之前 | `({ variables, message_content })` | 改变量 |  | 发 |
