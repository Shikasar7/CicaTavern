// What a card's or plugin's code may do (plans/55 第一节): one table, read by the workshop's scan (server/workshop/scan.mjs),
// the plugin sandbox's refusals (server/card-scripts.mjs), the frame's answers (frame-permissions.js), the plugin window
// and the workshop's pages (web/plugins.js, web/workshop.js, web/workshop-publish.js), the review script and the creator
// kit (scripts/). An ability added here is known to all of them; test/abilities.test.mjs keeps them in step.
//
// Each row:
//   code            its name in code, an item's `scripts.uses` and a plugin's `uses` (^\w+$)
//   asked           asked of the player the first time it is used (a frame's question, or a plugin's on each device)
//   reason          the author writes a line why it is needed when publishing (scriptsWhy)
//   reaskOnUpgrade  an update that brings it anew forgets the answers given, so it is asked again
//   pluginOnly      only a plugin's code has it (a card's same call is not this ability)
//   cardOnly        only a card's code has it (a plugin's same call is not this ability)
//   page / server   it is a thing code in a page's frame / in the server's sandbox can do
//   since           the app version that first had it (an older app does not know it): a plugin using it needs that app
//   grant           what the frame's answers keep for it (frame-permissions.js), or null
// Words, as the player reads them, are abilityWords({ t }): the page gives its t, the server pageMsg (server/i18n.mjs).
// The kit's longer words for creators are in scripts/creator-kit-spec.mjs (ABILITY_WORDS), one for each code here.

const OVERLAY_SINCE = '3.2.1'

/** The abilities, in the order the page lists them. */
// `transport` (plans/53) has no app out yet: its `since` is the next version, set to the real one when it is released.
export const ABILITY_TABLE = Object.freeze([
  { code: 'vars', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'messages', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'book', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'preset', asked: true, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: true, page: true, server: false, since: '3.0.0', grant: 'preset' },
  { code: 'inject', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'audio', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: null },
  { code: 'buttons', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'send', asked: true, reason: true, reaskOnUpgrade: true, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: 'send' },
  { code: 'model', asked: true, reason: true, reaskOnUpgrade: true, pluginOnly: false, cardOnly: false, page: true, server: true, since: '3.0.0', grant: 'generate' },
  { code: 'net', asked: true, reason: true, reaskOnUpgrade: true, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: 'relay' },
  { code: 'transport', asked: true, reason: true, reaskOnUpgrade: true, pluginOnly: true, cardOnly: false, page: false, server: true, since: '3.2.0', grant: null },
  // `system` (plans/56): what the app keeps of a story beyond its messages, read only: the context used, the story
  // archive, the 记忆簿, the visual novel's state; and the notices that one of them changed. Listed on install, not asked.
  { code: 'system', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: true, since: '3.2.0', grant: null },
  { code: 'remote', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: false, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'panel', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  { code: 'settings', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '3.0.0', grant: null },
  // Isolated plugin overlay only. The host controls access separately, not via frame grants.
  { code: 'overlay', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'navigationRead', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'navigationSwitch', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'appUi', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
  { code: 'libraryEdit', asked: false, reason: false, reaskOnUpgrade: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: OVERLAY_SINCE, grant: null },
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
/** Brought anew by an update: the answers given are forgotten. */
export const REASK_ON_UPGRADE = codesWhere(row => row.reaskOnUpgrade)
/** What the frame's answers keep: the kinds asked once (one answer each) and those asked per address. */
export const GRANT_KINDS = Object.freeze([...new Set(ABILITY_TABLE.map(row => row.grant).filter(Boolean))])

/** One ability's row, or null. */
export const abilityOf = (code, table = ABILITY_TABLE) => table.find(row => row.code === code) ?? null

/** Whether code of this kind ('card', 'plugin', 'preset') can have the ability at all. */
export function abilityFor(code, kind, table = ABILITY_TABLE) {
  const row = abilityOf(code, table)
  if (!row) return false
  if (row.pluginOnly) return kind === 'plugin'
  if (row.cardOnly) return kind === 'card'
  return true
}

/** `codes` that are abilities, in the table's order, each once. */
export const knownAbilities = (codes, table = ABILITY_TABLE) => {
  const given = new Set(Array.isArray(codes) ? codes : [])
  return table.filter(row => given.has(row.code)).map(row => row.code)
}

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
    const since = abilityOf(code, table).since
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
  transport: { words: t`改写发给模型的请求和收到的回复`, short: t`改写请求和回复`, tag: t`改写请求` },
  system: { words: t`读剧情存档和记忆簿`, short: t`读存档和记忆` },
  remote: { words: t`从网上加载代码运行`, short: t`远程代码`, tag: t`远程代码` },
  panel: { words: t`在右栏放一块面板`, short: t`右栏面板` },
  settings: { words: t`在 设置 → 更多 → 插件 里放自己的设置页`, short: t`设置页` },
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
