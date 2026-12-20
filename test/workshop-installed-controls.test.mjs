// 工坊 → 已安装 opens and trusts what it lists (the player's ask, 2026-12-06: 「我希望在已安装列表里能快速开启和信任安装的内容」):
// a plugin's switch is 设置 → 插件's own (one state, one way of switching), the trust card is the one 设置 → 正则 / 预设 /
// 插件 draw, what nobody reviewed asks first, what is marked malicious gets neither, and taking trust back holds its pages
// again. The page's code is run here with just enough of a page for it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'

const web = new URL('../web/', import.meta.url)
const T = 'data:text/javascript,export const locale = "zh"; export const lang = "zh"; export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), ""); export const msg = t; export const zh = t'
register(`data:text/javascript,${encodeURIComponent(`
  const web = ${JSON.stringify(web.href)}
  export function resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(web) && specifier.startsWith('/')) {
      if (specifier === '/i18n.js') return { shortCircuit: true, url: ${JSON.stringify(T)} }
      if (specifier === '/books.js') return { shortCircuit: true, url: 'data:text/javascript,export const matchesTerms = () => true; export const searchTerms = () => []' }
      if (specifier === '/workshop-community.js') return { shortCircuit: true, url: 'data:text/javascript,export const initCommunity = () => {}; export const avatarEl = () => null; export const authorName = (n, h) => n || h; export const when = x => x' }
      if (specifier === '/workshop-downloads.js') return { shortCircuit: true, url: 'data:text/javascript,export const initDownloads = () => ({ activeOf: () => null, keep: () => () => {}, panel: () => null, closePanel: () => {}, watch: async () => {}, started: () => {}, look: async () => ({ downloads: [] }), toolbarButton: () => null })' }
      if (specifier === '/workshop-proposals.js') return { shortCircuit: true, url: 'data:text/javascript,export const initProposals = () => ({ readCount: async () => null, detailBlock: () => null, minePanel: async () => null })' }
      if (specifier === '/workshop-badges.js') return { shortCircuit: true, url: 'data:text/javascript,export const initBadges = () => ({}); export const isBadge = code => !String(code).startsWith(%22level:%22); export const badgeWords = (code, one) => ({ name: one?.name, about: one?.about })' }
      return { shortCircuit: true, url: new URL(specifier.slice(1), web).href }
    }
    return next(specifier, context)
  }
`)}`)

// Just enough page: a frame's document is a string, the trust is kept in this device's storage.
const kept = new Map()
globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) }
globalThis.location ??= { origin: 'http://127.0.0.1:8791' }
globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' })
globalThis.document ??= { documentElement: {}, createElement: () => ({ dataset: {}, style: {}, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, addEventListener() {}, isConnected: true }) }

const { installedControls, trustOptions, untrustMarked } = await import(new URL('workshop.js', web).href)
const { unreviewedTrustQuestion, workshopTrustRow } = await import(new URL('regex.js', web).href)
const { switchPlugin } = await import(new URL('plugins.js', web).href)
const { regexTrust } = await import(new URL('render.js', web).href)
// The server's marks (/api/workshop/trust-marks): these files are official ones, none taken down.
const OFFICIAL_PRINTS = ['a'.repeat(64), 'e'.repeat(64), 'f'.repeat(64), 'p1', 'p2', 'p3', 'p9']
regexTrust.setMarks({ blocked: [], reviewed: OFFICIAL_PRINTS })

/** A stand-in for the page's el(): nodes as plain objects, children without the nulls. */
function el(tag, props = {}, children = []) {
  const node = { tag, ...props, children: children.filter(Boolean), classes: new Set(String(props.class ?? '').split(' ').filter(Boolean)) }
  node.classList = { toggle: (name, on) => (on ? node.classes.add(name) : node.classes.delete(name)) }
  node.replaceChildren = (...list) => (node.children = list.filter(Boolean))
  return node
}
const all = node => [node, ...(node.children ?? []).flatMap(all)]
const button = (row, text) => all(row).find(node => node.tag === 'button' && node.text === text)
const texts = row => all(row).map(node => node.text).filter(Boolean).join('|')

test('已安装: a switch for a plugin, a trust card for what has one there, nothing for what is marked malicious', () => {
  const plugin = { id: 'p1', name: '骰子', on: false, unreviewed: false, workshopPrint: 'a'.repeat(64) }
  const row = item => ({ id: 'someone.x', status: 'latest', thirdParty: false, revoked: null, badSource: null, ...item })

  // Official and reviewed: the switch, and its trust card; trusting it asks nothing.
  const official = installedControls(row({ type: 'plugin', localId: 'p1' }), plugin)
  assert.equal(official.plugin, plugin)
  assert.deepEqual(official.trust, { key: 'plugin:p1', print: plugin.workshopPrint, plugin: true, scripts: null, unreviewed: false })
  assert.equal(official.closed, null)
  // A plugin its scan did not pass as reviewed, or from a third-party source: asked first.
  assert.equal(installedControls(row({ type: 'plugin', localId: 'p1' }), { ...plugin, unreviewed: true }).trust.unreviewed, true)
  assert.equal(installedControls(row({ type: 'plugin', localId: 'p1', thirdParty: true }), plugin).trust.unreviewed, true)

  // A 正则集: its card (with its scripts, which say whether it only styles text); from a third-party source, asked first.
  const set = { id: 's1', workshop: true, workshopPrint: 'b'.repeat(64), scripts: [{ replaceString: '<b>$1</b>' }] }
  const third = installedControls(row({ type: 'regex', localId: 's1', thirdParty: true }), set)
  assert.deepEqual(third.trust, { key: 'set:s1', print: set.workshopPrint, plugin: false, scripts: set.scripts, unreviewed: true })
  assert.equal(third.plugin, null)
  // A preset: a card only when it brings regex.
  const preset = { id: 'r1', workshop: true, workshopPrint: 'c'.repeat(64), regexScripts: 2 }
  assert.equal(installedControls(row({ type: 'preset', localId: 'r1' }), preset).trust.key, 'preset:r1')
  assert.equal(installedControls(row({ type: 'preset', localId: 'r1' }), { ...preset, regexScripts: 0 }).trust, null)
  // A card, a 世界书, one deleted here: nothing new.
  for (const item of [row({ type: 'card', localId: 'c1' }), row({ type: 'worldbook', localId: 'w1' }), row({ type: 'plugin', localId: 'p1', status: 'missing' })]) {
    assert.deepEqual(installedControls(item, item.type === 'plugin' ? plugin : { id: item.localId }), { plugin: null, trust: null, closed: null, held: null })
  }

  // Taken down as malicious, from a source named malicious, or locked: no switch, no trust, and a line says why.
  for (const marked of [{ revoked: { reason: 'malicious', note: '' } }, { badSource: { note: '偷钥匙' } }]) {
    const p = installedControls(row({ type: 'plugin', localId: 'p1', ...marked }), plugin)
    assert.equal(p.plugin, null)
    assert.equal(p.trust, null)
    assert.match(p.closed, /被标为恶意.*不给开关/)
    const s = installedControls(row({ type: 'regex', localId: 's1', ...marked }), set)
    assert.equal(s.trust, null)
    assert.match(s.closed, /被标为恶意.*不给信任/)
  }
  assert.equal(installedControls(row({ type: 'plugin', localId: 'p1' }), { ...plugin, locked: 'malicious' }).plugin, null)
  // Taken down for another reason: still the player's to use.
  assert.equal(installedControls(row({ type: 'plugin', localId: 'p1', revoked: { reason: 'author', note: '' } }), plugin).plugin, plugin)

  // One at a time: no 全部打开 / 全部信任 in the list.
  const page = readFileSync(new URL('workshop.js', web), 'utf8')
  assert.doesNotMatch(page, /全部(打开|信任|开启)/)
})

test('the switch in 已安装 is 设置 → 插件\'s: one state on the server, and what nobody reviewed asks first', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-installed-controls-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const api = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error ?? res.status)
    return json
  }
  // A plugin read in from a file: nobody reviewed it.
  const file = { format: PLUGIN_FORMAT, version: 1, name: '骰子', about: '掷骰子', scripts: [{ type: 'script', enabled: true, name: '骰子', id: '骰子', content: 'console.log(1)', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} }
  const put = await api('/api/plugins/import', { method: 'POST', body: { filename: 'dice.json', data: Buffer.from(JSON.stringify(file)).toString('base64') } })
  const listed = async () => (await api('/api/plugins')).find(one => one.id === put.id)
  assert.equal((await listed()).on, false)
  assert.equal((await listed()).unreviewed, true)

  // Said no: nothing switched.
  const asked = []
  assert.equal(await switchPlugin(api, await listed(), true, text => (asked.push(text), false)), false)
  assert.match(asked[0], /没有经过官方审核/)
  assert.equal((await listed()).on, false)
  // Said yes: on, and both places read it from the one list.
  assert.equal(await switchPlugin(api, await listed(), true, text => (asked.push(text), true)), true)
  assert.equal((await listed()).on, true)
  assert.equal(installedControls({ id: 'x', type: 'plugin', localId: put.id, status: 'latest' }, { ...(await listed()), workshopPrint: 'd'.repeat(64) }).plugin.on, true)
  // Off asks nothing.
  assert.equal(await switchPlugin(api, await listed(), false, () => assert.fail('asked to turn off')), true)
  assert.equal((await listed()).on, false)

  // The plugins window switches the same way (one function, not a copy of it).
  const plugins = readFileSync(new URL('plugins.js', web), 'utf8')
  assert.match(plugins, /await switchPlugin\(api, plugin, on\)/)
  assert.equal(plugins.match(/method: 'PUT', body: \{ on, knowingly \}/g)?.length, 1)
  assert.match(readFileSync(new URL('workshop.js', web), 'utf8'), /switchPlugin\(api, plugin, on\)/)
})

test('the trust card in 已安装: asks first for what nobody reviewed; 收回 holds its pages again', () => {
  kept.clear()
  const print = 'e'.repeat(64)
  let changes = 0
  let answer = false
  const questions = []
  const ask = () => (questions.push(unreviewedTrustQuestion('第三方正则', false)), answer)
  const row = workshopTrustRow(el, 'set:s9', print, () => changes++, { scripts: [{ replaceString: '```html\n<div>x</div>\n```' }], ask })

  // Asked, said no: not trusted, nothing told.
  button(row, '信任这个正则集').onclick()
  assert.equal(questions.length, 1)
  assert.match(questions[0], /没有经过官方审核.*会运行脚本/)
  assert.equal(regexTrust.trusted('set:s9', print), false)
  assert.equal(changes, 0)
  // Said yes: trusted, and the chat, the settings card and the bars are told (agentTavernTrustChanged in the page).
  answer = true
  button(row, '信任这个正则集').onclick()
  assert.equal(regexTrust.trusted('set:s9', print), true)
  assert.equal(changes, 1)
  assert.match(texts(row), /已信任/)
  // 收回 asks nothing; its pages run with their scripts off again.
  button(row, '收回').onclick()
  assert.equal(questions.length, 2)
  assert.equal(regexTrust.trusted('set:s9', print), false)
  assert.equal(changes, 2)
  assert.match(texts(row), /先不运行脚本/)

  // The settings card reads the same record: trusted in one place, trusted in the other.
  const there = workshopTrustRow(el, 'set:s9', print, () => {}, {})
  assert.ok(button(there, '信任这个正则集'))
  button(row, '信任这个正则集').onclick()
  assert.ok(button(workshopTrustRow(el, 'set:s9', print, () => {}, {}), '收回'))

  // Reviewed (no question): one click.
  const plain = workshopTrustRow(el, 'plugin:p9', print, () => {}, { plugin: true })
  button(plain, '信任这个插件').onclick()
  assert.equal(regexTrust.trusted('plugin:p9', print), true)

  // Only styles text: said so, and still offered for trust, as the chat holds a page it changed (the reviewer's 2 on the
  // 3.0.0 screenshots: never 「不用信任」 while the chat holds the page).
  const styles = workshopTrustRow(el, 'set:s10', print, () => {}, { scripts: [{ replaceString: '<span style="color:red">$1</span>' }], ask })
  assert.doesNotMatch(texts(styles), /不用信任/)
  assert.match(texts(styles), /主要改文字的样式.*改到卡的界面里时，那个界面先不运行脚本/)
  assert.ok(button(styles, '信任这个正则集'))
})

test('what nobody reviewed asks before it is trusted, in 已安装 and in the settings alike, by its name', () => {
  kept.clear()
  const asked = []
  let answer = false
  globalThis.confirm = text => (asked.push(text), answer)
  const set = { id: 's7', workshop: true, workshopPrint: 'f'.repeat(64), scripts: [{ replaceString: '```html\n<b>x</b>\n```' }] }
  const item = { id: 'tp.rules', type: 'regex', localId: 's7', name: '第三方正则', status: 'latest', thirdParty: true, revoked: null, badSource: null }
  // 已安装: the options its row hands the card, the card itself run.
  const control = installedControls(item, set).trust
  const listed = workshopTrustRow(el, control.key, control.print, () => {}, trustOptions(item, control))
  button(listed, '信任这个正则集').onclick()
  assert.equal(asked.length, 1)
  assert.match(asked[0], /「第三方正则」没有经过官方审核/)
  assert.equal(regexTrust.trusted('set:s7', set.workshopPrint), false, 'said no: not trusted')
  // The settings' card (设置 → 正则, 预设, 插件 pass unreviewed and the name the same way).
  const settings = workshopTrustRow(el, 'set:s7', set.workshopPrint, () => {}, { scripts: set.scripts, unreviewed: true, name: '第三方正则' })
  answer = true
  button(settings, '信任这个正则集').onclick()
  assert.equal(asked.length, 2)
  assert.equal(regexTrust.trusted('set:s7', set.workshopPrint), true)
  // The same from the official source: no question.
  kept.clear()
  const official = installedControls({ ...item, thirdParty: false }, set).trust
  button(workshopTrustRow(el, official.key, official.print, () => {}, trustOptions({ ...item, thirdParty: false }, official)), '信任这个正则集').onclick()
  assert.equal(asked.length, 2)
  assert.equal(regexTrust.trusted('set:s7', set.workshopPrint), true)
  delete globalThis.confirm
})

test('named malicious: its trust is taken back (its 正则集, preset or plugin, and copies of its file); a 收回 stays for one trusted again', () => {
  kept.clear()
  regexTrust.trust('set:s1', 'p1')
  regexTrust.trust('copy:p1', 'p1')
  regexTrust.trust('preset:r1', 'p2')
  regexTrust.trust('plugin:g1', 'p3')
  regexTrust.trust('set:other', 'p9')
  const items = [
    { id: 'a.rules', type: 'regex', localId: 's1', filePrint: 'p1', revoked: { reason: 'malicious', note: '' }, badSource: null },
    { id: 'b.preset', type: 'preset', localId: 'r1', filePrint: 'p2', revoked: null, badSource: { note: '偷钥匙' } },
    { id: 'c.plugin', type: 'plugin', localId: 'g1', filePrint: 'p3', revoked: { reason: 'author', note: '' }, badSource: null },
  ]
  assert.equal(untrustMarked(items, regexTrust), 3)
  assert.deepEqual(Object.keys(regexTrust.all()).sort(), ['plugin:g1', 'set:other'], 'taken down by its author: still trusted; another: untouched')
  assert.equal(untrustMarked(items, regexTrust), 0, 'once')

  // Trusted again in the settings: 已安装 keeps a 收回 for it (`held`), no 信任.
  const set = { id: 's1', workshop: true, workshopPrint: 'p1', scripts: [{ replaceString: '<iframe></iframe>' }] }
  const marked = installedControls({ ...items[0], status: 'revoked' }, set)
  assert.equal(marked.trust, null)
  assert.deepEqual([marked.held.key, marked.held.print], ['set:s1', 'p1'])
  assert.match(marked.closed, /被标为恶意/)
})

test('the reviewer\'s 第 2、8 条: copies out of a third-party file ask too, and so does every trust card for a file that is not an official one, whatever its caller passes', () => {
  kept.clear()
  const asked = []
  globalThis.confirm = text => (asked.push(text), false)
  const third = 'c'.repeat(64)
  // Regex copied or moved out of a third-party 正则集 or card pack (copy:<its file's print>): asked, said no: not trusted.
  const copies = workshopTrustRow(el, `copy:${third}`, third, () => {}, { copies: 2 })
  button(copies, '信任这些正则').onclick()
  assert.equal(asked.length, 1)
  assert.match(asked[0], /「这些正则」没有经过官方审核/)
  assert.equal(regexTrust.trusted(`copy:${third}`, third), false)
  // A 正则集, preset or plugin card drawn by a caller that passes nothing: its file decides.
  for (const [key, options, label] of [[`set:x`, {}, '信任这个正则集'], [`preset:x`, {}, '信任这个预设的正则'], [`plugin:x`, { plugin: true, name: '插件甲' }, '信任这个插件']]) {
    button(workshopTrustRow(el, key, third, () => {}, options), label).onclick()
  }
  assert.equal(asked.length, 4)
  assert.match(asked[3], /「插件甲」没有经过官方审核.*写进对话的内容/)
  // Copies of an official file: one click.
  const official = 'a'.repeat(64)
  button(workshopTrustRow(el, `copy:${official}`, official, () => {}, { copies: 1 }), '信任这些正则').onclick()
  assert.equal(asked.length, 4)
  assert.equal(regexTrust.trusted(`copy:${official}`, official), true)
  delete globalThis.confirm
})

test('the reviewer\'s 第 4 条: a file taken down as malicious has no trust card to click, and kept trust for it counts for nothing; marks not read: nothing trusted', () => {
  kept.clear()
  const bad = 'b'.repeat(64)
  regexTrust.trust(`set:bad`, bad)
  regexTrust.setMarks({ blocked: [bad], reviewed: OFFICIAL_PRINTS })
  assert.equal(regexTrust.trusted('set:bad', bad), false)
  const row = workshopTrustRow(el, 'set:bad', bad, () => {}, {})
  assert.match(texts(row), /标为恶意，不能信任/)
  assert.equal(all(row).some(node => node.tag === 'button'), false)
  // The server's marks could not be read: fails closed, said so.
  regexTrust.setMarks(null)
  assert.equal(regexTrust.trusted('set:bad', bad), false)
  assert.match(texts(workshopTrustRow(el, 'set:ok', 'a'.repeat(64), () => {}, {})), /没能读到工坊的下架记录/)
  regexTrust.setMarks({ blocked: [], reviewed: OFFICIAL_PRINTS })
})

test('the reviewer\'s 第 5 条 on 5233e11: a script\'s buttons listed in the settings show whole up to 30 characters, each its own', async () => {
  const { buttonLabels } = await import('../web/shared/th-api.js')
  const long = '把名字写到最长' + '长'.repeat(30)
  // list.map(buttonLabel) handed each its index as the length to cut at: 「掷」 and 「…」.
  const shown = buttonLabels(['掷骰', '查看状态', long])
  assert.deepEqual(shown.slice(0, 2), ['掷骰', '查看状态'])
  assert.equal([...shown[2]].length, 30)
  assert.ok(shown[2].endsWith('…'))
  // The settings' line (web/presets.js scriptWhere, which needs a whole page to load) goes by it.
  assert.match(readFileSync(new URL('presets.js', web), 'utf8'), /buttonLabels\(item\.buttons\)\.join/)
})

test('the reviewer\'s 第 2 条 on 5233e11: a file from a source not read now is held, and its card says why', () => {
  kept.clear()
  const unread = '9'.repeat(64)
  regexTrust.trust('set:far', unread)
  regexTrust.setMarks({ blocked: [], reviewed: OFFICIAL_PRINTS, unread: [unread] })
  assert.equal(regexTrust.trusted('set:far', unread), false)
  const row = workshopTrustRow(el, 'set:far', unread, () => {}, {})
  assert.match(texts(row), /清单没读到，先关着/)
  assert.equal(all(row).some(node => node.tag === 'button'), false)
  // Read again: trusted as it was kept.
  regexTrust.setMarks({ blocked: [], reviewed: OFFICIAL_PRINTS, unread: [] })
  assert.equal(regexTrust.trusted('set:far', unread), true)
})

test('the reviewer\'s 第 2、4 条 on 838d06d: each reason a file is held is said as itself; a removed source asks in its own words; a broken record holds everything and offers 重新整理', () => {
  kept.clear()
  const asked = []
  globalThis.confirm = text => (asked.push(text), false)
  const [adult, gone, other] = ['1'.repeat(64), '2'.repeat(64), '3'.repeat(64)]
  regexTrust.setMarks({ blocked: [], reviewed: OFFICIAL_PRINTS, unread: [], adultOff: [adult], abyssOff: [other], gone: [gone] })
  assert.match(texts(workshopTrustRow(el, 'set:adult', adult, () => {}, {})), /成人内容已关闭/)
  // From 深渊区 while it is not open: its own words, nothing to trust.
  const deep = workshopTrustRow(el, 'set:deep', other, () => {}, {})
  assert.match(texts(deep), /深渊区已关闭/)
  assert.equal(all(deep).some(node => node.tag === 'button'), false)
  assert.equal(regexTrust.why(other), 'abyss')
  // Removed by the player: not held, asked about with what that means.
  button(workshopTrustRow(el, 'set:gone', gone, () => {}, { name: '饭的敲门' }), '信任这个正则集').onclick()
  assert.match(asked[0], /这个源已删除，信任前请确认：「饭的敲门」/)
  // The record does not read: every file from the workshop held, an official one too, and 重新整理 offered.
  regexTrust.setMarks({ blocked: [], reviewed: OFFICIAL_PRINTS, broken: true })
  for (const print of [other, OFFICIAL_PRINTS[0]]) {
    const row = workshopTrustRow(el, 'set:x', print, () => {}, {})
    assert.match(texts(row), /安全记录损坏，工坊装的正则集、预设和插件先不能信任/)
    assert.ok(button(row, '重新整理'))
  }
  regexTrust.setMarks({ blocked: [], reviewed: OFFICIAL_PRINTS })
  delete globalThis.confirm
})

test('phone trust: a late migration failure cannot undo a fresh read, and automatic revocation holds immediately', async () => {
  const { regexTrust: trust } = await import(new URL('render.js?phone', web).href)
  const key = 'plugin:abc'
  const print = 'a'.repeat(64)
  const previous = { revision: 1, choices: { [key]: print } }
  let rejectOld, finish, done
  const old = new Promise((resolve, reject) => { rejectOld = reject })
  const writing = new Promise(resolve => { finish = resolve })
  const redrawn = new Promise(resolve => { done = resolve })
  trust.setMarks({ blocked: [], reviewed: [print] })
  trust.useDevice(body => body.migrate ? old : writing, () => assert.fail('unexpected save error'))
  let current = true
  const pending = trust.restoreDevice({ revision: 0 }, () => current)
  current = false
  await trust.restoreDevice(previous)
  rejectOld(new Error('offline'))
  await pending
  assert.equal(trust.trusted(key, print), true)
  assert.equal(trust.trusted(key, 'b'.repeat(64)), false)
  const removed = [{ type: 'plugin', localId: 'abc', filePrint: print, revoked: { reason: 'malicious' } }]
  assert.equal(untrustMarked(removed, trust, done), 1)
  assert.equal(trust.trusted(key, print), false, 'held even before the write starts')
  await trust.restoreDevice(previous)
  assert.equal(trust.all()[key], undefined, 'still held during a refresh')
  finish({ revision: 2, choices: {} })
  await redrawn
  await trust.restoreDevice(previous)
  assert.equal(trust.trusted(key, print), false, 'late read after save')
})
