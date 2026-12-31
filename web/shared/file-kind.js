// @ts-check
// What a file the player gives the app is (plans/44): read before anything is imported, by the page (拖进窗口, 导入, 从文件更新…)
// and the server (/api/cards/inspect, /api/cards/import) alike, so a file that is no card never becomes an empty one.
// First its `format` (this app's own files say what they are), then its shape (SillyTavern's say nothing).
import { isRegexFile } from './regex.js'

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// This app's own files, by the `format` each carries.
const FORMATS = {
  'agent-tavern-card': 'card',
  'agent-tavern-preset': 'preset',
  'agent-tavern-story': 'story',
  'cicatavern-plugin': 'plugin',
  'cicatavern-palette': 'palette',
  'cicatavern-theme': 'theme',
  'cicatavern-look': 'look',
  'cicatavern-genre': 'genre',
  // Known, and not imported here (fileWords says where each goes).
  'cicatavern-author-key': 'author-key',
  'agent-tavern-providers': 'providers',
  'cicatavern-plugin-storage': 'plugin-storage',
  'cicatavern-submission': 'submission',
  'cicatavern-withdrawal': 'submission',
  'cicatavern-backup': 'backup',
  'cicatavern-plot': 'plot',
  'agent-tavern-chat': 'chat',
  'cicatavern-card-pack': 'part',
  'cicatavern-pack-files': 'part',
  'cicatavern-mod': 'part',
  'cicatavern-extension': 'extension',
}

/** What is imported by 导入 or by dropping it on the window (a .cicamod, a zip and the like go by their names before). */
export const IMPORTED_HERE = Object.freeze(['card', 'preset', 'story', 'plugin', 'palette', 'theme', 'look', 'genre', 'regex', 'worldbook'])

// A card's own fields, SillyTavern's V1 to V3 and the older tools' (char_name…). One is enough: an old or hand-made card
// may have a name and little else, and taking something else for a card costs less than refusing someone's card.
const CARD_FIELDS = [
  'spec', 'spec_version', 'description', 'personality', 'scenario', 'first_mes', 'mes_example', 'alternate_greetings',
  'system_prompt', 'post_history_instructions', 'creator_notes', 'creatorcomment', 'character_book', 'character_version', 'creator', 'talkativeness',
  'char_name', 'char_persona', 'char_greeting', 'world_scenario', 'example_dialogue',
]
export const looksLikeCard = json => isRecord(json) && (isRecord(json.data) || CARD_FIELDS.some(key => json[key] !== undefined))

/** Worldbooks have `entries`; a card may embed one but has card fields around it. A worldbook may have a name. */
export const looksLikeWorldbook = json => isRecord(json) && json.entries !== undefined
  && !(json.spec || json.data || json.first_mes !== undefined || json.char_name !== undefined)

/** Tavern Helper scripts on their own (one, a folder of them, or a list of either), as server/global-scripts.mjs takes them. */
function looksLikeScripts(json) {
  const list = Array.isArray(json) ? json : [json]
  return list.length > 0 && list.every(one => isRecord(one) && (one.type === 'folder' ? Array.isArray(one.scripts)
    : typeof one.content === 'string' && (one.type === 'script' || 'buttons' in one || 'button' in one)))
}

/** A 文风 file: SillyTavern's system prompt { name, content }, a list of them, or { name, text } (personas.js stylesInFile). */
function looksLikeStyle(json) {
  if (isRecord(json?.sysprompt)) return true
  const list = Array.isArray(json) ? json : [json]
  return list.length > 0 && list.every(one => isRecord(one) && typeof one.name === 'string' && (typeof one.content === 'string' || typeof one.text === 'string'))
}

/**
 * The kind of a JSON file: one of IMPORTED_HERE, another this app knows (fileWords), or 'unknown'. An editor's
 * workspace ({ kind, raw }) is looked at by its `raw` (the page and cards.mjs unwrap it before).
 */
export function fileKind(json) {
  const format = typeof json?.format === 'string' ? json.format : ''
  if (Object.hasOwn(FORMATS, format)) return FORMATS[format]
  // Ours by its name, but from a version that knows more than this one: never guessed at.
  if (/^(cicatavern|agent-tavern)-/.test(format)) return 'newer'
  if (Array.isArray(json?.prompts) || Array.isArray(json?.preset?.prompts)) return 'preset'
  if (isRegexFile(json)) return 'regex'
  if (looksLikeWorldbook(json)) return 'worldbook'
  if (looksLikeScripts(json)) return 'scripts'
  // A 文风 with a line about it ({ name, content, description }): the description alone does not make it a card.
  if (looksLikeStyle(json) && isRecord(json) && !isRecord(json.data) && CARD_FIELDS.every(key => key === 'description' || json[key] === undefined)) return 'style'
  if (looksLikeCard(json)) return 'card'
  if (isRecord(json?.personas) && isRecord(json.persona_descriptions)) return 'personas'
  if (Array.isArray(json?.qrList)) return 'quick-replies'
  if (looksLikeStyle(json)) return 'style'
  return 'unknown'
}

/** What each kind is called. `t`: the page's (web/i18n.js). */
export const kindNames = ({ t }) => ({
  card: t`角色卡`, preset: t`预设`, story: t`剧情存档`, plugin: t`插件`, palette: t`界面配色`, theme: t`主题`, look: t`状态栏外观`, genre: t`题材包`, regex: t`正则`,
  worldbook: t`世界书`, style: t`文风`, mod: t`mod`, 'author-key': t`作者钥匙`, providers: t`供应商文件`, 'plugin-storage': t`插件数据`, submission: t`投稿文件`, extension: t`扩展`,
  backup: t`备份`, plot: t`剧本`, chat: t`对话包`, scripts: t`酒馆助手脚本`, personas: t`角色备份`, 'quick-replies': t`快速回复`,
})

/**
 * Why a file is not imported here, in a sentence that says what it is and where it goes. Never anything of what is in
 * it (an author key, a provider's API key).
 */
export function notHere({ t, kind, name }) {
  return ({
    'author-key': () => t`「${name}」是作者钥匙，没有导入：到 工坊 → 我的发布 → 导入钥匙 里用它`,
    providers: () => t`「${name}」是供应商文件，没有导入：到 设置 → 模型 → 模型供应商 里点「导入」`,
    'plugin-storage': () => t`「${name}」是插件导出的数据，只能留作备份，应用不会把它装回去`,
    submission: () => t`「${name}」是投稿文件，没有导入：它是交给工坊站长的`,
    backup: () => t`「${name}」是备份，没有导入：到 设置 → 更多 → 备份与换设备 → 从备份导入`,
    plot: () => t`「${name}」是剧本，没有导入：在角色卡的「⋯」→「剧本」里导入`,
    chat: () => t`「${name}」是对话包里的一部分，没有导入：选整个 .tavernchat 文件`,
    part: () => t`「${name}」是文件包里的一部分，没有导入：选整个 .cicapack 或 .cicamod 文件`,
    extension: () => t`「${name}」是扩展里的 manifest.json，没有导入：选整个 .cicaext 文件`,
    scripts: () => t`「${name}」是酒馆助手脚本，没有导入：到 设置 → 写作 → 酒馆助手脚本 里导入`,
    personas: () => t`「${name}」是 SillyTavern 的角色备份，没有导入：到 设置 → 写作 → 你的角色 里导入`,
    'quick-replies': () => t`「${name}」是 SillyTavern 的快速回复，没有导入：应用不读这种文件`,
    style: () => t`「${name}」像是文风，没有导入：到 设置 → 写作 → 文风 里导入`,
    newer: () => t`「${name}」是新版 CicaTavern 的文件，这个版本还不认识：先更新应用`,
  })[kind]?.() ?? t`认不出「${name}」是什么文件，没有导入`
}

// A version at the end of a name: 「背包面板 0.41」「背包面板-v1.2.0」「背包面板（新版）」「背包面板 (2)」「BagV1.2.0」. A bare
// whole number is part of the name (「骰子 20」「D20」「Web3」); with a v, or a dot in it, or in brackets, it is a version.
// Right after a letter it takes both, a v and a dot (「BagV1.2」, not 「Dev3」).
const BEFORE = '[\\s_\\-·]*'
const VERSION = 'v\\s*\\d+(?:\\.\\d+)*|\\d+(?:\\.\\d+)+'
const WORDS = '新版|旧版|最新版|正式版|测试版|修复版|beta|new' // i18n-ignore: matched, not shown
const TAIL = new RegExp(`(?:${BEFORE}[(（\\[【]\\s*(?:${VERSION}|\\d{1,3}|${WORDS})\\s*[)）\\]】]|[\\s_\\-·]+(?:${VERSION}|${WORDS})|(?<=[^\\x00-\\x7f])(?:${VERSION})|(?<=[a-z])v\\d+(?:\\.\\d+)+)\\s*$`, 'iu') // i18n-ignore: matched, not shown

/** A plugin's name without its version, to tell a new version of it (a card's: server/cards.mjs baseName). */
export function pluginBase(name) {
  let left = String(name ?? '').trim()
  for (let i = 0; i < 4; i++) {
    const next = left.replace(TAIL, '').trim()
    // All of it a version (「0.41」): nothing left to go by.
    if (!next) return i ? left.toLowerCase() : ''
    if (next === left) break
    left = next
  }
  return left.toLowerCase()
}

/** The version written in a name or a file's name (「背包面板 v0.41.json」), as x.y.z; '' for none. */
export function versionIn(name) {
  const text = String(name ?? '').replace(/(\.cicaplugin)?\.(json|png|cicapack|cicamod|txt|md)$/i, '')
  const found = [...text.matchAll(/(?<![\d.])v?\s*(\d{1,5})\.(\d{1,5})(?:\.(\d{1,5}))?(?![\d.])/gi)].at(-1)
    ?? /(?<![a-z0-9])v\s*(\d{1,5})(?:\D*)$/i.exec(text)
  return found ? [found[1], found[2] ?? 0, found[3] ?? 0].map(Number).join('.') : ''
}
