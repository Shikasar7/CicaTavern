// @ts-check
// What a card's or plugin's code may do (plans/55 第一节): one table, read by the workshop's scan (server/workshop/scan.mjs),
// the plugin sandbox's refusals (server/card-scripts.mjs), the frame's answers (frame-permissions.js), the plugin window
// and the workshop's pages (web/plugins.js, web/workshop.js, web/workshop-publish.js), the review script and the creator
// kit (scripts/). An ability added here is known to all of them; test/abilities.test.mjs keeps them in step.
//
// Each row:
//   code            its name in code, an item's `scripts.uses` and a plugin's `uses` (^\w+$)
//   asked           asked of the player the first time it is used (a frame's question, or a plugin's on each device)
//   reason          the author writes a line why it is needed when publishing (scriptsWhy)
//   pluginOnly      only a plugin's code has it (a card's same call is not this ability)
//   cardOnly        only a card's code has it (a plugin's same call is not this ability); `inPresets`: a preset's too
//   page / server   it is a thing code in a page's frame / in the server's sandbox can do
//   since           the app version that first had it (an older app does not know it): a plugin using it needs that app
//   grant           what the frame's answers keep for it (frame-permissions.js), or null
// Words, as the player reads them, are abilityWords({ t }): the page gives its t, the server pageMsg (server/i18n.mjs).
// The kit's longer words for creators are in scripts/creator-kit-spec.mjs (ABILITY_WORDS), one for each code here.

import { EXTEND_SINCE, SINCE_4_0_1 } from './plugin-api.js'

const OVERLAY_SINCE = '3.2.1'

/** The abilities, in the order the page lists them. */
// `transport` (plans/53) has no app out yet: its `since` is the next version, set to the real one when it is released.
export const ABILITY_TABLE = Object.freeze([
  { code: 'vars', asked: false, reason: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'messages', asked: false, reason: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'book', asked: false, reason: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'preset', asked: false, reason: false, pluginOnly: false, cardOnly: true, page: true, server: false, since: '3.0.0', grant: 'preset' },
  { code: 'inject', asked: false, reason: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'audio', asked: false, reason: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'buttons', asked: false, reason: false, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'send', asked: true, reason: true, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: 'send' },
  { code: 'model', asked: true, reason: true, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: 'generate' },
  { code: 'net', asked: true, reason: true, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: 'relay' },
  { code: 'prepare', asked: true, reason: true, pluginOnly: true, cardOnly: false, page: true, server: false, since: '4.1.0', grant: null },
  { code: 'transport', asked: true, reason: true, pluginOnly: true, cardOnly: false, page: false, server: true, since: '3.2.0', grant: null },
  // A card's, a preset's or a global script's own way to change the request: SillyTavern's events around it (server/page-request.mjs).
  { code: 'request', asked: true, reason: true, pluginOnly: false, cardOnly: true, inPresets: true, page: true, server: false, since: '4.0.0', grant: 'request' },
  // `system` (plans/56): what the app keeps of a story beyond its messages, read only: the context used, the story
  // archive, the 记忆簿, the visual novel's state; and the notices that one of them changed. Listed on install, not asked.
  { code: 'system', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: true, since: '3.2.0', grant: null },
  // Plans/91: which memories a turn brings back (CicaTavern.memory.provideRecall, server/transport.mjs). Not `transport`: it
  // cannot send a request again, and how many characters go is the player's.
  { code: 'recall', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: false, server: true, since: SINCE_4_0_1, grant: null },
  // Plans/91: tasks that run with no page open (CicaTavern.background.register, server/background.mjs).
  { code: 'background', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: false, server: true, since: SINCE_4_0_1, grant: null },
  // Plans/91: writes the story archive in the app's place (CicaTavern.compaction, web/plugin-compaction.js).
  { code: 'compact', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: SINCE_4_0_1, grant: null },
  { code: 'remote', asked: false, reason: false, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'panel', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'settings', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'page', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '4.0.0', grant: null },
  { code: 'simBoard', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '4.0.0', grant: null },
  // `plugins` (plans/80): CicaTavern.plugins, and a file's `provides`.
  { code: 'plugins', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '4.0.0', grant: null },
  // `game` (plans/81): what a card's own pages do on its game and its venue; reading them needs nothing.
  // What cannot be taken back takes the player's press, and once per plugin and card their word (kept as `play`).
  { code: 'game', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '4.0.0', grant: 'play' },
  // Plans/84: the open chat whole (CicaTavern.chat.messages; the last floors are `messages`), and entries of the 记忆簿,
  // which the player sees and undoes there.
  { code: 'history', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: true, since: '4.0.0', grant: null },
  { code: 'memoryWrite', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: true, since: '4.0.0', grant: null },
  // Plans/86: the player's own things, written by a plugin (CicaTavern.presets, .personas, .characters, .books and the Tavern
  // Helper functions that do the same). Listed on install, not asked: each write is in 改动和回收站, to be taken back.
  // `preset` above is a card's, not asked either since then (`grant` keeps an earlier 不允许); `book` is the open chat's lorebooks only, `books` the library's.
  { code: 'presets', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: EXTEND_SINCE, grant: null },
  { code: 'personas', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: EXTEND_SINCE, grant: null },
  { code: 'characters', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: EXTEND_SINCE, grant: null },
  { code: 'books', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: EXTEND_SINCE, grant: null },
  // Isolated plugin overlay only. The host controls access separately, not via frame grants.
  { code: 'overlay', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'navigationRead', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'navigationSwitch', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'appUi', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'libraryEdit', asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
].map(row => Object.freeze(row)))

/** The first app with abilities at all (the workshop's, server/workshop/fields.mjs WORKSHOP_SINCE): none needs less. */
export const ABILITIES_SINCE = '3.0.0'

const codesWhere = (test, table = ABILITY_TABLE) => Object.freeze(table.filter(test).map(row => row.code))

/** Every code, in the table's order. */
export const ABILITIES = codesWhere(() => true)
/** Asked of the player the first time it is used. */
export const ASKED = codesWhere(row => row.asked)
/** The author writes why when publishing. */
export const REASONED = codesWhere(row => row.reason)
/** What the frame's answers keep: the kinds asked once (one answer each) and those asked per address. */
export const GRANT_KINDS = Object.freeze([...new Set(ABILITY_TABLE.map(row => row.grant).filter(Boolean))])

/** One ability's row, or null. */
export const abilityOf = (code, table = ABILITY_TABLE) => table.find(row => row.code === code) ?? null

/** Whether code of this kind ('card', 'plugin', 'preset') can have the ability at all. */
export function abilityFor(code, kind, table = ABILITY_TABLE) {
  const row = abilityOf(code, table)
  if (!row) return false
  if (row.pluginOnly) return kind === 'plugin'
  if (row.cardOnly) return kind === 'card' || (kind === 'preset' && row.inPresets === true)
  return true
}

/** `codes` that are abilities, in the table's order, each once. */
export const knownAbilities = (codes, table = ABILITY_TABLE) => {
  const given = new Set(Array.isArray(codes) ? codes : [])
  return table.filter(row => given.has(row.code)).map(row => row.code)
}

/** Which are answered three ways in 权限 (用到时再问, 允许, 不允许), their 不允许 kept where the answer is; the rest are switches. */
export const CHOSEN = Object.freeze(['send', 'model', 'transport'])
/** Whether a plugin's ability has a switch in its 权限: not one of CHOSEN, nor `remote`, which nothing here can hold back. */
export const switchable = code => abilityFor(code, 'plugin') && !CHOSEN.includes(code) && code !== 'remote'

/** Of a plugin's abilities, those the player turned off (`off`: its answers' list, frame-permissions.js), in the table's order. */
export const turnedOffOf = (plugin, off) => (Array.isArray(off) ? (plugin?.uses ?? []).filter(code => switchable(code) && off.includes(code)) : [])

/**
 * A plugin's record as it runs now: `uses` without what the player turned off (said in `off`), no hosts while 联网 is off
 * (they are in `offHosts`), and no page whose own ability is off. What checks a call, sets a frame's policy or lists its pages reads this one; what
 * writes a record, exports it, publishes it or works out its print reads the record itself.
 */
export function pluginNow(record, off) {
  const without = turnedOffOf(record, off)
  if (!without.length) return record
  return {
    ...record,
    uses: record.uses.filter(code => !without.includes(code)),
    ...(without.includes('net') ? { hosts: [], offHosts: record.hosts ?? [] } : {}),
    ...(record.pages ? { pages: Object.fromEntries(Object.entries(record.pages).filter(([which]) => !without.includes(which))) } : {}),
    off: without,
  }
}
/** Every ability a plugin declared, off or not, from its record or from pluginNow's view of it. */
export const declaredBy = plugin => knownAbilities([...(plugin?.uses ?? []), ...(plugin?.off ?? [])])

const stringsOf = value => (Array.isArray(value) ? value.filter(one => typeof one === 'string') : [])
const diffOf = (before, after) => ({ added: after.filter(one => !before.includes(one)), removed: before.filter(one => !after.includes(one)) })
/**
 * What a new version's code can do against the old one's ({ uses, hosts } each: a scan, a plugin's record, a listing's
 * `scripts`), in the one place an install, an update, 发布 and the review ask: { uses: { added, removed }, hosts: { added,
 * removed }, code, more }. `code`: it brings code where there was none (`old` null: code the scan names no ability of is
 * still code). `more`: it can do something the old one could not.
 */
export function upgradeDiff(old, next) {
  const uses = diffOf(stringsOf(old?.uses), stringsOf(next?.uses))
  const hosts = diffOf(stringsOf(old?.hosts), stringsOf(next?.hosts))
  const code = !old && Boolean(next)
  return { uses, hosts, code, more: Boolean(uses.added.length || hosts.added.length || code) }
}
/** What was added, as the pages are told it: { uses, hosts, code }. */
export const addedBy = diff => ({ uses: diff.uses.added, hosts: diff.hosts.added, code: diff.code })

const parts = version => String(version ?? '').split(/[.+-]/).slice(0, 3).map(part => Number.parseInt(part, 10) || 0)
/** Compares two x.y.z versions (what follows a - or + is not read): <0, 0 or >0. */
export function compareAppVersions(a, b) {
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]
  return 0
}

/** The newest `since` among `codes` (the app they need), and which of them needs it: { version, codes } or null. */
export function abilitiesSince(codes, table = ABILITY_TABLE) {
  let version = ''
  let which = []
  for (const code of knownAbilities(codes, table)) {
    const since = /** @type {typeof ABILITY_TABLE[number]} */ (abilityOf(code, table)).since
    const order = version ? compareAppVersions(since, version) : 1
    if (order > 0) {
      version = since
      which = [code]
    } else if (order === 0) which.push(code)
  }
  return version ? { version, codes: which } : null
}

/**
 * The words for each ability, as the player reads them: `words` what it does (the plugin window, a card's install), `short`
 * as a refusal names it, `tag` on the workshop's grid (only those worth seeing at a glance). An ability without words here
 * is named by its code.
 * @param t - the page's t, or the server's pageMsg
 */
export const abilityWords = ({ t }) => ({
  vars: { words: t`读写这段故事的状态数值`, short: t`改变量` },
  messages: { words: t`读和修改最近的几条消息`, short: t`改消息` },
  book: { words: t`修改这段故事用的设定和正则（不影响别的对话）`, short: t`改设定和正则` },
  preset: { words: t`会改预设`, short: t`改预设` },
  inject: { words: t`给模型加额外的指示`, short: t`给模型加指示` },
  audio: { words: t`播放声音`, short: t`播放声音` },
  buttons: { words: t`在输入框上方加按钮`, short: t`加按钮` },
  send: { words: t`自己替你发送消息`, short: t`自己发送`, tag: t`会自己发送` },
  model: { words: t`自己调用模型（每次都计费）`, short: t`调用模型`, tag: t`会调用模型` },
  net: { words: t`连接网络`, short: t`联网`, tag: t`联网` },
  prepare: { words: t`发送前读取最近的对话并给本轮补充资料`, short: t`发送前准备`, tag: t`发送前准备` },
  transport: { words: t`改写发给模型的请求和收到的回复`, short: t`改写请求和回复`, tag: t`改写请求` },
  request: { words: t`在发送前读到并改写发给模型的请求`, short: t`改写请求`, tag: t`改写请求` },
  system: { words: t`读剧情存档和记忆簿`, short: t`读存档和记忆` },
  recall: { words: t`读这段对话和记忆簿，决定每轮想起哪些`, short: t`挑记忆` },
  background: { words: t`页面关着时也自己运行（每几轮，或空闲时）`, short: t`后台任务`, tag: t`后台运行` },
  compact: { words: t`代替应用写剧情存档（会读到要压缩的剧情）`, short: t`写剧情存档` },
  remote: { words: t`从网上加载代码运行`, short: t`远程代码`, tag: t`远程代码` },
  panel: { words: t`在右栏放一块面板`, short: t`右栏面板` },
  settings: { words: t`在 设置 → 更多 → 插件 里放自己的设置页`, short: t`设置页` },
  page: { words: t`有自己的整页，打开时占满应用`, short: t`整页` },
  simBoard: { words: t`换掉模拟经营的盘面`, short: t`经营盘面` },
  plugins: { words: t`和别的插件互相发消息、要数据`, short: t`和别的插件互通` },
  game: { words: t`操作这张卡的游戏和经营`, short: t`操作游戏和经营` },
  history: { words: t`读这段对话的全部内容`, short: t`读整段对话` },
  memoryWrite: { words: t`往记忆簿里加、改、删条目（你改过和固定的不动）`, short: t`写记忆簿` },
  presets: { words: t`新建、修改、切换和删除预设`, short: t`改预设` },
  personas: { words: t`新建、修改、切换和删除你的人设`, short: t`改人设` },
  characters: { words: t`新建、修改和删除角色卡（不删对话）`, short: t`改角色卡` },
  books: { words: t`新建、修改和删除世界书，改哪些书在用`, short: t`改世界书` },
  overlay: { words: t`在应用上方显示独立浮窗`, short: t`悬浮窗` },
  navigationRead: { words: t`读取角色卡名称、头像和对话列表（不含消息正文）`, short: t`读卡片和对话列表` },
  navigationSwitch: { words: t`替你切换角色卡或对话`, short: t`切换卡片和对话` },
  appUi: { words: t`显示应用提示、选择框并打开指定功能页`, short: t`使用应用界面` },
  libraryEdit: { words: t`经你确认后调整角色卡收藏、置顶、分组或重命名对话`, short: t`整理卡片和对话` },
})

/** One ability's words, out of `all` (abilityWords' answer); its code for each it has none of. */
export function wordsOf(code, all) {
  const own = all[code] ?? {}
  return { words: own.words ?? code, short: own.short ?? own.words ?? code, tag: own.tag ?? null }
}
