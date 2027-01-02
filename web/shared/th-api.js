// @ts-check
// Tavern Helper (酒馆助手 4.x) as cards' scripts see it, in one place: the events SillyTavern, MVU and Tavern Helper fire,
// and every script function by module. The page's frames (web/compat.js), the server's sandbox (server/card-scripts.mjs)
// and 检查这张卡's reading of a card's scripts (server/helper-scripts.mjs) all go by this, so one list says what there is.
// Old Android WebViews read this: nothing newer than Chrome 80.

// SillyTavern's own events, by key; their values are what scripts listen for.
const KEYS = 'APP_READY EXTRAS_CONNECTED MESSAGE_SWIPED MESSAGE_SENT MESSAGE_RECEIVED MESSAGE_EDITED MESSAGE_DELETED MESSAGE_UPDATED MESSAGE_FILE_EMBEDDED MESSAGE_REASONING_EDITED MESSAGE_REASONING_DELETED MESSAGE_SWIPE_DELETED MORE_MESSAGES_LOADED IMPERSONATE_READY GENERATION_STARTED GENERATION_STOPPED GENERATION_ENDED SD_PROMPT_PROCESSING EXTENSIONS_FIRST_LOAD EXTENSION_SETTINGS_LOADED SETTINGS_LOADED SETTINGS_UPDATED MOVABLE_PANELS_RESET SETTINGS_LOADED_BEFORE SETTINGS_LOADED_AFTER CHATCOMPLETION_SOURCE_CHANGED CHATCOMPLETION_MODEL_CHANGED OAI_PRESET_CHANGED_BEFORE OAI_PRESET_CHANGED_AFTER OAI_PRESET_EXPORT_READY OAI_PRESET_IMPORT_READY WORLDINFO_SETTINGS_UPDATED WORLDINFO_UPDATED CHARACTER_EDITOR_OPENED CHARACTER_EDITED CHARACTER_PAGE_LOADED USER_MESSAGE_RENDERED CHARACTER_MESSAGE_RENDERED FORCE_SET_BACKGROUND CHAT_DELETED CHAT_CREATED GENERATE_BEFORE_COMBINE_PROMPTS GENERATE_AFTER_COMBINE_PROMPTS GENERATE_AFTER_DATA WORLD_INFO_ACTIVATED TEXT_COMPLETION_SETTINGS_READY CHAT_COMPLETION_SETTINGS_READY CHAT_COMPLETION_PROMPT_READY CHARACTER_FIRST_MESSAGE_SELECTED CHARACTER_DUPLICATED CHARACTER_RENAMED CHARACTER_RENAMED_IN_PAST_CHAT STREAM_REASONING_DONE FILE_ATTACHMENT_DELETED WORLDINFO_FORCE_ACTIVATE OPEN_CHARACTER_LIBRARY ONLINE_STATUS_CHANGED IMAGE_SWIPED CONNECTION_PROFILE_LOADED CONNECTION_PROFILE_CREATED CONNECTION_PROFILE_DELETED CONNECTION_PROFILE_UPDATED TOOL_CALLS_PERFORMED TOOL_CALLS_RENDERED SECRET_WRITTEN SECRET_DELETED SECRET_ROTATED SECRET_EDITED PRESET_CHANGED PRESET_DELETED PRESET_RENAMED PRESET_RENAMED_BEFORE MAIN_API_CHANGED WORLDINFO_ENTRIES_LOADED WORLDINFO_SCAN_DONE MEDIA_ATTACHMENT_DELETED'.split(' ')

export const TAVERN_EVENTS = Object.freeze(Object.assign(
  Object.fromEntries(KEYS.map(key => [key, key.toLowerCase()])),
  {
    CHAT_CHANGED: 'chat_id_changed',
    STREAM_TOKEN_RECEIVED: 'stream_token_received',
    SMOOTH_STREAM_TOKEN_RECEIVED: 'stream_token_received',
    // Kept in capitals by SillyTavern itself.
    GENERATION_AFTER_COMMANDS: 'GENERATION_AFTER_COMMANDS',
  },
))

// Tavern Helper's own, around a frame's generate.
export const IFRAME_EVENTS = Object.freeze({
  MESSAGE_IFRAME_RENDER_STARTED: 'message_iframe_render_started',
  MESSAGE_IFRAME_RENDER_ENDED: 'message_iframe_render_ended',
  GENERATION_REQUESTED: 'js_generation_requested',
  GENERATION_STARTED: 'js_generation_started',
  STREAM_TOKEN_RECEIVED_FULLY: 'js_stream_token_received_fully',
  STREAM_TOKEN_RECEIVED_INCREMENTALLY: 'js_stream_token_received_incrementally',
  REASONING_TOKEN_RECEIVED_FULLY: 'js_reasoning_token_received_fully',
  REASONING_TOKEN_RECEIVED_INCREMENTALLY: 'js_reasoning_token_received_incrementally',
  GENERATION_ENDED: 'js_generation_ended',
})

// MVU's, with the spelling it has always had.
export const MVU_EVENTS = Object.freeze({
  VARIABLE_INITIALIZED: 'mag_variable_initiailized',
  VARIABLE_UPDATE_STARTED: 'mag_variable_update_started',
  COMMAND_PARSED: 'mag_command_parsed',
  VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended',
  BEFORE_MESSAGE_UPDATE: 'mag_before_message_update',
})

// What each event is here (plans/55 第三节; the creator kit's api/tavern-helper.md lists it): by its name, when it fires,
// what a listener gets, whether what a listener does changes the turn, and where (page: a card's or plugin's frames;
// server: the scripts that run in the server's sandbox). An event of the three lists above not here never fires: it is a
// name only, kept so a script that listens for it loads. NOT_FIRED says why for some of those. Words for creators: Chinese.
export const EVENT_FIRES = Object.freeze({
  chat_id_changed: { when: '切到另一段对话', args: '(chatId)', change: '', page: true, server: false }, // i18n-ignore
  message_sent: { when: '玩家发出消息、这一轮开始之前', args: '(messageId)', change: '服务器上：改变量、加指示、改设定，这一轮就用上', page: true, server: true }, // i18n-ignore
  generation_started: { when: '紧接着 message_sent', args: "('normal', {}, false)", change: '同 message_sent', page: true, server: true }, // i18n-ignore
  GENERATION_AFTER_COMMANDS: { when: '紧接着 generation_started', args: "('normal', {}, false)", change: '同 message_sent', page: false, server: true }, // i18n-ignore
  generation_stopped: { when: '页面确认本轮已停止，在 generation_ended 之后；普通失败不发', args: '()', change: '', page: true, server: false }, // i18n-ignore
  generation_ended: { when: '页面：本轮结束，失败或停止也发；参数是当前末条消息编号，不代表收到新回复。服务器：新回复的变量更新后', args: '(messageId)', change: '服务器上：改变量', page: true, server: true }, // i18n-ignore
  message_received: { when: '有新回复时才发；页面在 generation_ended 之后，服务器在它之前', args: "(messageId, 'normal')", change: '服务器上：改变量', page: true, server: true }, // i18n-ignore
  character_message_rendered: { when: '回复显示出来之后', args: '(messageId)', change: '', page: true, server: false }, // i18n-ignore
  message_edited: { when: '玩家改了一条消息', args: '(messageId)', change: '服务器上：改变量', page: true, server: true }, // i18n-ignore
  message_swiped: { when: '换到另一条回复（重新生成、左右翻）', args: '(messageId)', change: '服务器上：改变量', page: true, server: true }, // i18n-ignore
  message_deleted: { when: '删了一条消息', args: '(messageId)', change: '服务器上：改变量', page: true, server: true }, // i18n-ignore
  js_generation_requested: { when: '框架自己调 generate / generateRaw，发出之前', args: "(id, 'generate' | 'generateRaw', config)", change: '', page: true, server: false }, // i18n-ignore
  js_generation_started: { when: '框架自己的 generate 开始', args: '(id)', change: '', page: true, server: false }, // i18n-ignore
  js_stream_token_received_incrementally: { when: '框架自己的 generate 流式收到一段', args: '(delta, id)', change: '', page: true, server: false }, // i18n-ignore
  js_stream_token_received_fully: { when: '同上，给到目前为止的全文', args: '(text, id)', change: '', page: true, server: false }, // i18n-ignore
  js_generation_ended: { when: '框架自己的 generate 写完', args: '(text, id)', change: '', page: true, server: false }, // i18n-ignore
  world_info_activated: { when: '这一轮的提示拼好以后、发给模型之前（重新生成用原来那份，不发；查看提示词不发）；报的是插件改写请求之前的', args: '({ selected, included, carried })：各是 [{ book, uid, title }]，系统选中的、实际拼进去的、沿用之前发过的', change: '', page: true, server: true }, // i18n-ignore
  chat_completion_prompt_ready: { when: '每次发给模型之前（正常发、重新生成、继续生成、自动续写），玩家允许过这张卡或这个预设改请求以后才发', args: '({ chat, dryRun: false })', change: '直接改 chat 里的消息：增、删、改都行，第一条 system 是整份系统提示', page: true, server: false }, // i18n-ignore
  generate_after_data: { when: '紧接着 chat_completion_prompt_ready', args: '({ prompt }, false)', change: '同上，prompt 就是那份消息', page: true, server: false }, // i18n-ignore
  chat_completion_settings_ready: { when: '紧接着 generate_after_data，发出之前的最后一步', args: '({ messages, model, stream, max_tokens, chat_completion_source, type, … })', change: '改 messages、tools、tool_choice、stream；别的参数由供应商设置决定，改了不用', page: true, server: false }, // i18n-ignore
  mag_variable_initiailized: { when: '对话开始，变量第一次建好', args: '(variables, 0)', change: '改变量', page: false, server: true }, // i18n-ignore
  mag_variable_update_started: { when: '回复写完，开始按回复更新变量', args: '(variables, false)', change: '改变量', page: false, server: true }, // i18n-ignore
  mag_command_parsed: { when: '读出回复里的变量命令之后', args: '(variables, commands, text)', change: '改变量、增删命令', page: false, server: true }, // i18n-ignore
  mag_variable_update_ended: { when: '变量更新完', args: '(variables, oldVariables)；页面上只有 (variables)', change: '服务器上：改变量', page: true, server: true }, // i18n-ignore
  mag_before_message_update: { when: '变量更新完、存进这一楼之前', args: '({ variables, message_content })', change: '改变量', page: false, server: true }, // i18n-ignore
})
// Events that never fire, and what to use instead.
const PROMPT_EVENT = '不会触发：应用自己拼请求，不经过 SillyTavern 的这一步。卡和预设要改请求，听 chat_completion_settings_ready；插件用 transport 能力（CicaTavern.transport.register）' // i18n-ignore
export const NOT_FIRED = Object.freeze({
  generate_before_combine_prompts: PROMPT_EVENT,
  generate_after_combine_prompts: PROMPT_EVENT,
  text_completion_settings_ready: PROMPT_EVENT,
  stream_token_received: '不会触发：要看回复一段段出来，用框架自己的 generate 和 js_stream_token_received_incrementally', // i18n-ignore
})

/** The events the server's sandbox gives its scripts. */
export const SERVER_HEARS = Object.freeze(Object.keys(EVENT_FIRES).filter(type => EVENT_FIRES[type].server))

const HOST_EVENTS = new Set([...Object.values(TAVERN_EVENTS), ...Object.values(IFRAME_EVENTS), ...Object.values(MVU_EVENTS)])

/** Whether an event name is one of SillyTavern's, Tavern Helper's or MVU's (a card's own is none of these). */
export const isHostEvent = type => HOST_EVENTS.has(type)

// The versions the stand-ins say they are (getTavernVersion, getTavernHelperVersion): scripts look for a newest enough one.
export const STANDS_FOR = Object.freeze({ tavern: '1.13.5', helper: '4.8.19' })

// Every script function of Tavern Helper as of that version (its @types/function; one it gets later is not here, so the
// version said goes up only with this list), by its module (JS-Slash-Runner @types/function), and the event helpers.
export const TH_FUNCTIONS = Object.freeze({
  audio: ['playAudio', 'pauseAudio', 'getAudioList', 'replaceAudioList', 'appendAudioList', 'getAudioSettings', 'setAudioSettings', 'getCurrentAudio'],
  character: ['getCharData', 'getCharAvatarPath', 'getChatHistoryBrief', 'getChatHistoryDetail', 'getCharacter', 'getCharacterNames', 'getCharacterIds', 'getCurrentCharacterName', 'getCurrentCharacterId', 'createCharacter', 'createOrReplaceCharacter', 'replaceCharacter', 'updateCharacterWith', 'deleteCharacter'],
  chat_message: ['getChatMessages', 'setChatMessages', 'setChatMessage', 'createChatMessages', 'deleteChatMessages', 'rotateChatMessages'],
  displayed_message: ['formatAsDisplayedMessage', 'retrieveDisplayedMessage', 'refreshOneMessage'],
  event: ['eventOn', 'eventOnce', 'eventMakeFirst', 'eventMakeLast', 'eventOnButton', 'eventEmit', 'eventEmitAndWait', 'eventRemoveListener', 'eventClearEvent', 'eventClearListener', 'eventClearAll'],
  extension: ['isAdmin', 'getExtensionType', 'getExtensionInstallationInfo', 'installExtension', 'uninstallExtension', 'reinstallExtension', 'updateExtension'],
  generate: ['generate', 'generateRaw', 'getModelList', 'getProxyPresetNames', 'stopGenerationById', 'stopAllGeneration'],
  global: ['initializeGlobal', 'waitGlobalInitialized'],
  import_raw: ['importRawCharacter', 'importRawChat', 'importRawPreset', 'importRawWorldbook', 'importRawTavernRegex'],
  inject: ['injectPrompts', 'uninjectPrompts'],
  lorebook: ['getLorebookSettings', 'setLorebookSettings', 'getCharLorebooks', 'setCurrentCharLorebooks', 'getLorebooks', 'createLorebook', 'deleteLorebook', 'getChatLorebook', 'setChatLorebook', 'getOrCreateChatLorebook'],
  lorebook_entry: ['getLorebookEntries', 'setLorebookEntries', 'replaceLorebookEntries', 'updateLorebookEntriesWith', 'createLorebookEntries', 'createLorebookEntry', 'deleteLorebookEntries', 'deleteLorebookEntry'],
  macro_like: ['registerMacroLike', 'unregisterMacroLike'],
  persona: ['getPersona', 'getPersonaNames', 'getPersonaIds', 'getCurrentPersonaName', 'getCurrentPersonaId', 'getPersonaAvatarPath', 'createPersona', 'createOrReplacePersona', 'replacePersona', 'updatePersonaWith', 'deletePersona'],
  preset: ['getPresetNames', 'getLoadedPresetName', 'loadPreset', 'getPreset', 'createPreset', 'createOrReplacePreset', 'replacePreset', 'updatePresetWith', 'setPreset', 'deletePreset', 'renamePreset'],
  script: ['getScriptId', 'getScriptName', 'getScriptInfo', 'replaceScriptInfo', 'getScriptButtons', 'replaceScriptButtons', 'appendInexistentScriptButtons', 'updateScriptButtonsWith', 'getButtonEvent', 'getAllEnabledScriptButtons', 'getScriptTrees'],
  slash: ['triggerSlash', 'triggerSlashWithResult'],
  tavern_regex: ['formatAsTavernRegexedString', 'isCharacterTavernRegexesEnabled', 'getTavernRegexes', 'replaceTavernRegexes', 'updateTavernRegexesWith'],
  util: ['substitudeMacros', 'getLastMessageId', 'getCurrentMessageId', 'getMessageId', 'getIframeName', 'errorCatched', 'reloadIframe'],
  variables: ['getVariables', 'replaceVariables', 'updateVariablesWith', 'insertOrAssignVariables', 'insertVariables', 'deleteVariable', 'getAllVariables', 'registerVariableSchema'],
  version: ['getTavernHelperVersion', 'getFrontendVersion', 'getTavernVersion', 'updateTavernHelper', 'updateFrontendVersion'],
  worldbook: ['getWorldbookNames', 'getGlobalWorldbookNames', 'rebindGlobalWorldbooks', 'getCharWorldbookNames', 'rebindCharWorldbooks', 'getChatWorldbookName', 'rebindChatWorldbook', 'getOrCreateChatWorldbook', 'createWorldbook', 'createOrReplaceWorldbook', 'deleteWorldbook', 'getWorldbook', 'replaceWorldbook', 'updateWorldbookWith', 'createWorldbookEntries', 'deleteWorldbookEntries'],
})

const MODULE_OF = new Map(Object.entries(TH_FUNCTIONS).flatMap(([module, names]) => names.map(name => [name, module])))
const CALLED = new RegExp(`\\b(${[...MODULE_OF.keys()].join('|')})\\s*\\(`, 'g')

/** The Tavern Helper functions a script's code calls, each once, in the order first met. */
export function calledFunctions(code) {
  return [...new Set([...String(code ?? '').matchAll(CALLED)].map(match => match[1]))]
}

/** The module a Tavern Helper function belongs to ('' for one it does not have). */
export const moduleOf = name => MODULE_OF.get(name) ?? ''

/**
 * Tavern Helper's older lorebook functions (getLorebookEntries and the rest) over today's worldbook ones, for a card
 * frame (web/compat.js) and the server's sandbox (server/card-scripts.mjs) alike. Both put it in as source text, so it
 * uses nothing from outside itself.
 * @param world - { getWorldbook, replaceWorldbook, updateWorldbookWith, createWorldbookEntries, deleteWorldbookEntries,
 *   createWorldbook, names(): the chat's book names, charBooks(): { primary, additional }, chatBook(): the chat's own or
 *   null, bindChatBook(name or null), getOrCreateChatBook(name) } as each has them
 */
export function olderLorebooks(world) {
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))
  const deepMerge = (base, change) => {
    const out = clone(base)
    for (const [key, value] of Object.entries(change || {})) out[key] = isObject(value) && isObject(out[key]) ? deepMerge(out[key], value) : clone(value)
    return out
  }
  // The older entry shape ⇄ today's.
  const legacyOf = (e, index) => ({
    uid: e.uid, display_index: index, comment: e.name, enabled: e.enabled, type: e.strategy?.type ?? 'selective',
    position: e.position?.type ?? 'before_character_definition', depth: e.position?.type === 'at_depth' ? e.position.depth : null, order: e.position?.order ?? 100,
    probability: e.probability ?? 100, keys: e.strategy?.keys ?? [], logic: e.strategy?.keys_secondary?.logic ?? 'and_any', filters: e.strategy?.keys_secondary?.keys ?? [],
    scan_depth: e.strategy?.scan_depth ?? 'same_as_global', case_sensitive: 'same_as_global', match_whole_words: 'same_as_global', use_group_scoring: 'same_as_global',
    automation_id: null, exclude_recursion: Boolean(e.recursion?.prevent_incoming), prevent_recursion: Boolean(e.recursion?.prevent_outgoing), delay_until_recursion: e.recursion?.delay_until ?? false,
    content: e.content ?? '', group: '', group_prioritized: false, group_weight: 100, sticky: e.effect?.sticky ?? null, cooldown: e.effect?.cooldown ?? null, delay: e.effect?.delay ?? null,
  })
  const fromLegacy = l => {
    const out = {}
    if (l.uid !== undefined) out.uid = Number(l.uid)
    if (l.comment !== undefined) out.name = l.comment
    if (l.enabled !== undefined) out.enabled = l.enabled
    if (l.content !== undefined) out.content = l.content
    if (l.probability !== undefined) out.probability = l.probability
    const strategy = {}
    if (l.type !== undefined) strategy.type = l.type
    if (l.keys !== undefined) strategy.keys = l.keys
    if (l.scan_depth !== undefined) strategy.scan_depth = l.scan_depth
    if (l.logic !== undefined || l.filters !== undefined) strategy.keys_secondary = { ...(l.logic !== undefined ? { logic: l.logic } : {}), ...(l.filters !== undefined ? { keys: l.filters } : {}) }
    if (Object.keys(strategy).length) out.strategy = strategy
    const position = {}
    if (l.position !== undefined) position.type = l.position
    if (l.depth !== undefined && l.depth !== null) position.depth = l.depth
    if (l.order !== undefined) position.order = l.order
    if (Object.keys(position).length) out.position = position
    return out
  }
  // A new entry that says no type goes by keywords, as these made it (today's functions make one without keywords 常驻).
  const byKeys = entry => ({ ...entry, strategy: { ...entry.strategy, type: (entry.strategy && entry.strategy.type) || 'selective' } })
  /** Entries written over `list`, the book's. */
  const written = (entries, list) => {
    const had = new Set(list.map(e => e.uid))
    return (entries || []).map(l => {
      const entry = fromLegacy(l)
      return had.delete(entry.uid) ? entry : byKeys(entry)
    })
  }
  return {
    getLorebooks: () => world.names(),
    createLorebook: name => world.createWorldbook(name),
    getCharLorebooks: () => world.charBooks(),
    getCurrentCharPrimaryLorebook: () => world.charBooks().primary,
    getChatLorebook: () => world.chatBook(),
    setChatLorebook: async name => void (await world.bindChatBook(name ?? null)),
    getOrCreateChatLorebook: async name => world.getOrCreateChatBook(name),
    getLorebookEntries: async name => (await world.getWorldbook(name)).map(legacyOf),
    replaceLorebookEntries: async (name, entries) => void (await world.replaceWorldbook(name, written(entries, await world.getWorldbook(name)))),
    updateLorebookEntriesWith: async (name, updater) => {
      await world.updateWorldbookWith(name, async list => written(await updater(list.map(legacyOf)), list))
      return (await world.getWorldbook(name)).map(legacyOf)
    },
    setLorebookEntries: async (name, entries) => {
      const changes = new Map((entries || []).filter(e => e && e.uid !== undefined).map(e => [Number(e.uid), fromLegacy(e)]))
      await world.updateWorldbookWith(name, list => list.map(e => (changes.has(e.uid) ? deepMerge(e, changes.get(e.uid)) : e)))
    },
    createLorebookEntries: async (name, entries) => {
      const { worldbook, new_entries } = await world.createWorldbookEntries(name, written(entries, []))
      return { entries: worldbook.map(legacyOf), new_uids: new_entries.map(e => e.uid) }
    },
    createLorebookEntry: async (name, entry) => {
      const { new_entries } = await world.createWorldbookEntries(name, written([entry || {}], []))
      return new_entries[0]?.uid
    },
    deleteLorebookEntries: async (name, uids) => {
      const drop = new Set((uids || []).map(Number))
      const { worldbook, deleted_entries } = await world.deleteWorldbookEntries(name, e => drop.has(e.uid))
      return { entries: worldbook.map(legacyOf), delete_occurred: deleted_entries.length > 0 }
    },
    deleteLorebookEntry: async (name, uid) => {
      const { deleted_entries } = await world.deleteWorldbookEntries(name, e => e.uid === Number(uid))
      return deleted_entries.length > 0
    },
  }
}

// What the stand-ins do not have, of TH_FUNCTIONS: a call fails there (not defined, or "不支持"). The page's is a card
// frame's (web/compat.js), the server's the sandbox of scripts that follow the variables (server/card-scripts.mjs).
// test/th-api.test.mjs runs both and checks these against what they define.
const words = text => Object.freeze(text.trim().split(/\s+/))
export const MISSING = Object.freeze({
  page: words(`
    rotateChatMessages
    installExtension uninstallExtension reinstallExtension updateExtension
    importRawTavernRegex
    updateTavernHelper updateFrontendVersion`),
  server: words(`
    getChatHistoryBrief getChatHistoryDetail createCharacter createOrReplaceCharacter replaceCharacter updateCharacterWith deleteCharacter retrieveDisplayedMessage
    installExtension uninstallExtension reinstallExtension updateExtension
    getModelList
    importRawCharacter importRawChat importRawPreset importRawWorldbook importRawTavernRegex
    getLorebookSettings setLorebookSettings setCurrentCharLorebooks deleteLorebook
    createPersona createOrReplacePersona replacePersona updatePersonaWith deletePersona
    getPresetNames getLoadedPresetName loadPreset getPreset createPreset createOrReplacePreset replacePreset updatePresetWith setPreset deletePreset renamePreset
    updateTavernHelper updateFrontendVersion
    rebindGlobalWorldbooks rebindCharWorldbooks deleteWorldbook`),
})

/** Those 3.2.2 did not have yet, by where they came in 4.0.0: a card for older apps cannot count on them (the kit's table says so). */
export const NEW_IN_4 = Object.freeze({
  page: words(`
    getChatHistoryBrief getChatHistoryDetail createCharacter createOrReplaceCharacter replaceCharacter updateCharacterWith deleteCharacter
    formatAsDisplayedMessage retrieveDisplayedMessage refreshOneMessage
    isAdmin getExtensionType getExtensionInstallationInfo
    importRawCharacter importRawChat importRawPreset importRawWorldbook
    getLorebookSettings setLorebookSettings setCurrentCharLorebooks deleteLorebook setChatLorebook getOrCreateChatLorebook
    createPersona createOrReplacePersona replacePersona updatePersonaWith deletePersona
    loadPreset createPreset createOrReplacePreset deletePreset renamePreset
    getTavernHelperVersion getFrontendVersion getTavernVersion
    rebindGlobalWorldbooks rebindCharWorldbooks getOrCreateChatWorldbook deleteWorldbook`),
  server: words(`
    isAdmin getExtensionType getExtensionInstallationInfo setChatLorebook getOrCreateChatLorebook
    getAllEnabledScriptButtons getScriptTrees getFrontendVersion getTavernVersion rebindChatWorldbook getOrCreateChatWorldbook`),
})

/** And those that came in 4.0.1. */
export const NEW_IN_401 = Object.freeze({
  page: words('getModelList getProxyPresetNames'),
  server: words('getCharacterIds getCurrentCharacterId getProxyPresetNames'),
})

/** The Tavern Helper functions `code` calls that do not work `where` ('page' or 'server'), each once. */
export function missingCalls(code, where) {
  const missing = MISSING[where] ?? []
  return calledFunctions(code).filter(name => missing.includes(name))
}

/**
 * Whether the page runs a script, by what server/helper-scripts.mjs says of it: one of its own (kind 'custom'), and a
 * schema that is the card's whole program too (it draws on the page and follows the chat's events, as 魂穿古代当神豪's
 * does, or registers slash commands), its rules read on the server as well. One of the server's ('hooks') that registers
 * slash commands or writes the story archive (CicaTavern.compaction) is in both: here for those, deaf to every event the
 * server gives it (SERVER_HEARS).
 */
export const runsOnPage = item => {
  const asked = Boolean(item?.uses?.includes('commands') || item?.uses?.includes('compaction'))
  return item?.kind === 'custom' || (item?.kind === 'hooks' && asked) || (item?.kind === 'schema' && !item.remote && (asked || Boolean(item.uses?.includes('page') && item.uses.includes('events'))))
}

/**
 * Whether the page has to ask for a list's scripts because of this one. The lists are kept from when each was read in, the
 * scripts are read again when they run: one listed as the server's ('hooks') may be the page's too by now (it registers a slash
 * command: since plans/86; it writes the story archive: since plans/91).
 */
export const mayRunOnPage = item => runsOnPage(item) || item?.kind === 'hooks'

/**
 * What a page script's author asks of its window (plans/97), in the line comments the script begins with: `// @cica-window`,
 * a window of its own, not the one its card's (or preset's) other scripts share; `// @cica-on-demand`, that too, and it
 * starts only when one of its buttons is pressed (a 3D stage: megabytes nobody who came to read should wait for).
 * SillyTavern and an app before 4.1.0 pass the comments over: there it starts with the chat, in the shared window.
 * → { own, onDemand }
 */
export function windowMarks(code) {
  const marks = { own: false, onDemand: false }
  for (const line of String(code ?? '').slice(0, 2000).split('\n')) {
    const text = line.trim()
    if (!text) continue
    if (text.slice(0, 2) !== '//') break
    const said = /^\/\/\s*@cica-(window|on-demand)$/.exec(text)
    if (!said) continue
    marks.own = true
    if (said[1] === 'on-demand') marks.onDemand = true
  }
  return marks
}

// ── What a plugin must have declared (plans/19 第八节 5) for each request its code makes, in one place: the page's
// frames (web/app.js pluginGate, runFrameSlash), the server's sandbox (server/card-scripts.mjs hostCall) and the
// workshop's scan of what code can do (server/workshop/scan.mjs) all go by these, so what is checked when it runs is
// what the scan finds (test/plugin-needs-scan.test.mjs runs every function and command and compares).

// A frame's requests (compat.js call/post `op`); one not here needs nothing (its own storage, a toast, reading the
// chat). 'card': the card's own (a thinking tag kept with its preset), never a plugin's. 'game' (plans/81): done on the open chat's game.
export const FRAME_OP_NEEDS = Object.freeze({
  chatHistory: 'history',
  state: 'vars', chatVars: 'vars', editMessage: 'messages', createMessages: 'messages', deleteMessages: 'messages', opening: 'messages',
  compactSet: 'compact', compactAnswer: 'compact', compactRun: 'compact',
  worldbook: 'book', regex: 'book', inject: 'inject', audio: 'audio', generate: 'model', fetch: 'net', fetchAllow: 'net', send: 'send',
  pluginPanel: 'panel', pluginSettings: 'settings', pluginPage: 'page', pluginsList: 'plugins', pluginsEmit: 'plugins', pluginsHandle: 'plugins', pluginsAsk: 'plugins', pluginRead: 'system', vnState: 'system', voiceSpeak: 'audio', voiceStop: 'audio', reasoningTag: 'card', macroLike: 'inject', openSlab: 'game', spar: 'game', switchHero: 'game', simAct: 'game',
})
// What a plugin reaches across cards and chats (web/plugin-library.js), by its method: CicaTavern.navigation, .library and
// .ui.open, in its overlay and in its other frames (their `pluginReach`).
export const REACH_NEEDS = Object.freeze({
  cards: 'navigationRead', chats: 'navigationRead', recent: 'navigationRead', current: 'navigationRead', avatar: 'navigationRead',
  openCard: 'navigationSwitch', openChat: 'navigationSwitch', screen: 'appUi', updateCard: 'libraryEdit', renameChat: 'libraryEdit',
})
// The player's library (server/library-writes.mjs), by the name each call has there: CicaTavern's four groups and the Tavern
// Helper functions that do the same, each with the ability it needs; and what SillyTavern's own functions ask for
// (compat.js presetManager, loadWorldInfo…). Read, and written.
const LIBRARY_CALLS = {
  presets: ['list get', 'create update rename remove use', 'getPreset getCompletionPresetByName', 'createPreset createOrReplacePreset replacePreset deletePreset renamePreset loadPreset importRawPreset savePreset'],
  personas: ['list get', 'create update remove use setDefault', 'getPersona', 'createPersona createOrReplacePersona replacePersona deletePersona'],
  characters: ['list get', 'create update remove', 'getCharacter', 'createCharacter createOrReplaceCharacter replaceCharacter deleteCharacter importRawCharacter importRawChat writeExtensionField'],
  books: ['list get', 'create replace remove setGlobal setCard', 'loadWorldInfo', 'deleteWorldbook rebindGlobalWorldbooks rebindCharWorldbooks importRawWorldbook saveWorldInfo'],
}
const libraryNames = (own, helper) => Object.entries(LIBRARY_CALLS).flatMap(([need, names]) => [
  ...words(names[own]).map(name => [`${need}.${name}`, need]), ...words(names[helper]).filter(Boolean).map(name => [name, need]),
])
const LIBRARY_NEEDS = Object.fromEntries([...libraryNames(0, 2), ...libraryNames(1, 3)])
export const LIBRARY_READS = Object.freeze(libraryNames(0, 2).map(([name]) => name))
export const LIBRARY_WRITES = Object.freeze(libraryNames(1, 3).map(([name]) => name))
// What the open chat itself goes by is read with no ability, as a frame is given it anyway.
const OWN_READS = { getPreset: 'in_use', getCompletionPresetByName: 'in_use', getPersona: 'current', getCharacter: 'current' }

// CicaTavern.model, .chat and the writing half of .memory (web/frame-api.js), by their names; and the library's.
export const API_NEEDS = Object.freeze({
  ...LIBRARY_NEEDS,
  'sendPipeline.register': 'prepare',
  'model.list': 'model', 'model.budget': 'model', 'model.quota': 'model', 'model.pick': 'model', 'model.generate': 'model', 'model.stop': 'model',
  'chat.info': 'system', 'chat.messages': 'history', 'chat.injections': 'inject', 'chat.addVersion': 'messages', 'chat.showVersion': 'messages',
  'memory.add': 'memoryWrite', 'memory.update': 'memoryWrite', 'memory.remove': 'memoryWrite',
})
/** CicaTavern.changes needs no ability: a frame sees and takes back what its own owner wrote, nothing else (server/routes/changes.mjs). */
/** What a frame's request needs: an ability, a list any one of which will do, or null. */
export function frameNeed(op, args) {
  // The input box: what is in it goes out as the player's message (第十一次复核 Z2): 改消息 or 自己发送.
  if (op === 'input') return ['messages', 'send']
  // A script's own variables are its own; the chat's, the global and the rest are the story's.
  if (op === 'vars') return args && args.type === 'script' ? null : 'vars'
  if (op === 'appApi') return (args && !(OWN_READS[args.method] && Array.isArray(args.args) && args.args[0] === OWN_READS[args.method]) && API_NEEDS[args.method]) || null
  if (op === 'pluginReach') return (args && REACH_NEEDS[args.method]) || null
  return FRAME_OP_NEEDS[op] || null
}

// Slash commands (web/stscript.js): what each needs before it runs. Writing a variable (/setvar, /setglobalvar,
// /addvar, /incvar, /flushvar…) needs 'vars', checked where it writes; reading a world book (/getentryfield, /findentry)
// needs 'book' as a frame's reading one does; these three start a turn and are checked where
// they send (app.js frameSend, frameMaySend); these four put text in the input box (app.js putDraft), as frameNeed's input.
export const SLASH_NEEDS = Object.freeze({ sendas: 'messages', cut: 'messages', del: 'messages', hide: 'messages', unhide: 'messages', hideold: 'messages', gen: 'model', genraw: 'model', setentryfield: 'book', getentryfield: 'book', findentry: 'book' })
export const SLASH_SENDS = Object.freeze(['trigger', 'regenerate', 'continue'])
export const SLASH_INPUT = Object.freeze(['send', 'sys', 'narrator', 'setinput'])

// The server sandbox's requests (card-scripts.mjs `host(op)`); a note that plays audio needs 'audio'.
export const SANDBOX_NEEDS = Object.freeze({ 'regex.replace': 'book', 'book.replace': 'book', 'book.create': 'book', 'book.chat': 'book', 'book.bind': 'book', inject: 'inject', uninject: 'inject', generate: 'model', read: 'system' })
export const sandboxNeed = (op, data) => (op === 'note' ? (data && data.audio && typeof data.audio === 'object' && !Array.isArray(data.audio) ? 'audio' : null) : SANDBOX_NEEDS[op] || null)

// ── A script button's name (replaceScriptButtons, a script's settings) ──
// Kept as written, for its press is the event its script listens for (getButtonEvent('…') is the name itself): two
// spaces, a long name, a direction mark all stay. At most BUTTON_CHARS characters (a name past that is cut there); one
// of spaces only is none. Shown cleaned and cut short (buttonLabel).
export const BUTTON_CHARS = 40
export function buttonName(name) {
  const text = typeof name === 'string' ? name : name === null || name === undefined ? '' : String(name)
  return text.trim() ? Array.from(text).slice(0, BUTTON_CHARS).join('') : ''
}
// Bidirectional control characters: a name shown must not turn the text around it.
const BIDI = /[؜‎‏‪-‮⁦-⁩]/g
/** A button's name as it is shown: direction marks out, runs of spaces as one, past `max` characters cut with an ellipsis. */
export function buttonLabel(name, max = 30) {
  const chars = Array.from(String(name === null || name === undefined ? '' : name).replace(BIDI, '').replace(/\s+/g, ' ').trim())
  return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('')
}
/** Buttons' names as they are shown, each one whole up to 30 (never `list.map(buttonLabel)`: its index would be the length). */
export const buttonLabels = list => (Array.isArray(list) ? list : []).map(name => buttonLabel(name))

// ── 回复里的卡面由卡脚本接管 (plans/63) ──
// In SillyTavern a display regex puts its HTML straight into the floor's .mes_text, its scripts taken out, and the card's
// Tavern Helper script finds it on the page (`$('[data-dpc="cover"]')`, `.closest('#chat > .mes')`) to bind its buttons.
// Here that HTML is in a frame of its own and the script in another: the script's window gets a copy of it in its
// stand-in chat (compat.js frameMirror). What is copied: the elements of the card's own regex output and openings (those
// with no script of their own) that its scripts name: a data attribute in a selector, a class or an id written as one.
// Names any page has (row, close, data-id…) are left out: a script's own panel would take the card's for its own.
const ANCHOR_COMMON = new Set(['row', 'col', 'tag', 'tags', 'close', 'body', 'grid', 'title', 'name', 'item', 'items', 'text', 'icon', 'btn', 'button', 'active', 'open', 'show', 'hide', 'hidden', 'content', 'header', 'footer', 'wrap', 'wrapper', 'container', 'box', 'card', 'list', 'tab', 'tabs', 'label', 'value', 'modal', 'overlay', 'panel', 'main', 'left', 'right', 'top', 'bottom', 'line', 'selected', 'disabled', 'section', 'avatar', 'img', 'image', 'link', 'menu', 'page', 'mes', 'mes_text', 'mes_block', 'last_mes', 'name_text', 'ch_name', 'chat', 'json', 'code',
  'data-id', 'data-name', 'data-type', 'data-index', 'data-key', 'data-value', 'data-action', 'data-tab', 'data-act', 'data-op', 'data-close', 'data-open', 'data-role', 'data-state', 'data-mode', 'data-page', 'data-target', 'data-theme'])
// The most selectors one card gets: each frame of it tries them all once.
const ANCHOR_MOST = 40

/**
 * The selectors of a card's own markup its scripts look for (plans/63): `codes` its enabled page scripts' code, `pages`
 * the HTML its display regex puts in and its openings. → ['[data-dpc]', '.jx-history-panel', …], [] for nearly every card.
 */
export function mirrorAnchors(codes, pages) {
  const code = (Array.isArray(codes) ? codes : []).filter(text => typeof text === 'string').join('\n')
  if (!code) return []
  // Only markup with no script of its own: one with a script binds itself.
  const html = (Array.isArray(pages) ? pages : []).filter(page => typeof page === 'string' && /<[a-z]/i.test(page) && !/<script\b/i.test(page)).join('\n')
  if (!html) return []
  const found = new Set()
  // [data-x] anywhere (a selector); .class and #id where one starts a selector: after a quote, a space, a combinator or
  // a bracket, never after a name (`el.value`, `a.b`), and a class only with `custom-` taken off (SillyTavern adds it).
  for (const m of code.matchAll(/\[\s*(data-[A-Za-z0-9_-]+)/g)) found.add(m[1])
  for (const m of code.matchAll(/(?<![\w$\])}.])\.(?:custom-)?([A-Za-z_][\w-]{2,})/g)) found.add(`.${m[1]}`)
  for (const m of code.matchAll(/(?<![\w$&\])}])#([A-Za-z_][\w-]{2,})/g)) found.add(`#${m[1]}`)
  const has = new Set()
  for (const m of html.matchAll(/\s(data-[A-Za-z0-9_-]+)(?=[\s=>/])/g)) has.add(m[1])
  for (const m of html.matchAll(/\sclass\s*=\s*(["'])([^"']*)\1/gi)) for (const name of m[2].split(/\s+/)) if (name) has.add(`.${name.replace(/^custom-/, '')}`)
  for (const m of html.matchAll(/\sid\s*=\s*(["'])([^"']*)\1/gi)) has.add(`#${m[2]}`)
  const out = []
  for (const token of found) {
    if (!has.has(token) || ANCHOR_COMMON.has(token.replace(/^[.#]/, ''))) continue
    out.push(token.startsWith('data-') ? `[${token}]` : token)
    if (out.length >= ANCHOR_MOST) break
  }
  return out.sort()
}
