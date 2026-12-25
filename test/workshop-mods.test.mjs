// 工坊的 mod (plans/19 第八节 3, server/workshop/mods.mjs): put over a card installed from the workshop, turned
// off, moved, taken off, and the card always rebuilt from the file installed. Keys are made here; nothing leaves
// the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { keyPrint, newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { applyMod, cleanMod, modSummary } from '../server/workshop/mods.mjs'
import { toCicapack } from '../server/workshop/publish.mjs'
import { crcOf, zipParts } from '../server/update/zip.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()

const BOOK = [
  { id: 0, keys: ['雁回关'], content: '雁回关在北境。', comment: '地点', enabled: true },
  { id: 1, keys: ['沈将军'], content: '沈将军守关十年。', comment: '人物', enabled: true },
]
const cardPng = (version, extra = {}) => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: `第 ${version} 版的设定`, first_mes: '风沙很大。', character_book: { name: '雁回关', entries: BOOK }, extensions: {}, ...extra } })
const CARD = (version = '1.0.0', meta = {}) => ({ meta: { id: 'someone.yanhuiguan', type: 'card', name: '雁回关', version, rating: '15', terms: { remix: true, repost: false, credit: true, source: '原创' }, fileName: `someone.yanhuiguan-${version}.png`, ...meta }, bytes: cardPng(version) })

const zipOf = files => Buffer.concat(zipParts(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) }))).parts)
const modFile = (mod, files = {}) => toCicapack(zipOf({ 'mod.json': JSON.stringify({ format: 'cicatavern-mod', version: 1, for: 'someone.yanhuiguan', ...mod }), ...files }))

const MORE = {
  entries: {
    add: [{ keys: ['苏小满'], content: '苏小满是关里的厨娘。', comment: '新人物' }],
    replace: [{ uid: '0', title: '地点', entry: { keys: ['雁回关'], content: '雁回关在北境，城墙是黑石砌的。', comment: '地点' } }],
    off: [{ uid: '1', title: '人物' }],
  },
  openings: { add: ['夜里有人敲门。'] },
  fields: { description: { append: '关外来了商队。' } },
}
const MOD = async (id = 'fan.more', mod = MORE, meta = {}, files = {}) => ({ meta: { id, type: 'mod', name: '雁回关·增补', version: '1.0.0', rating: '15', for: { version: '>=1.0.0' }, fileName: `${id}-1.0.0.cicamod`, ...meta }, bytes: await modFile(mod, files) })

const source = (items, options = {}) => buildSource({ items, privateKeyPem: KEYS.privateKeyPem, serial: 1, ...options })

async function host(t, files) {
  const state = { files }
  const server = http.createServer((req, res) => {
    const body = state.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function tavern(t, base) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-mods-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }] } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const refresh = async () => (await call('/api/workshop/refresh', { method: 'POST' })).body
  await refresh()
  return { call, refresh, dataRoot }
}

const entriesOf = card => card.book.entries.map(entry => `${entry.comment}${entry.enabled ? '' : '（关）'}：${entry.content}`)

// ─── the format ─────────────────────────────────────────────────────────

test('a mod puts its entries, openings and texts over a card; what it names and the card lacks is skipped and said', () => {
  const raw = { spec: 'chara_card_v2', data: { name: '雁回关', description: '原设定', character_book: { entries: structuredClone(BOOK) }, extensions: { regex_scripts: [{ id: 'r1', scriptName: '去星号', findRegex: '/\\*/g', replaceString: '' }] } } }
  const mod = cleanMod({ format: 'cicatavern-mod', version: 1, for: 'someone.yanhuiguan', ...MORE, regex: { off: [{ name: '去星号' }, { name: '没有这条' }] }, scripts: { add: [{ name: '传闻', content: 'eventOn(tavern_events.MESSAGE_RECEIVED, () => {})' }] }, statusBar: { fields: [] }, entries: { ...MORE.entries, off: [...MORE.entries.off, { uid: '9', title: '不存在' }] } })
  const { raw: out, notes } = applyMod(raw, mod, 'fan.more')
  const entries = out.data.character_book.entries
  assert.equal(entries.length, 3)
  assert.equal(entries[0].content, '雁回关在北境，城墙是黑石砌的。')
  assert.equal(entries[0].id, 0, 'a replaced entry keeps its place and id')
  assert.equal(entries[1].enabled, false)
  assert.equal(entries[2].extensions.cicatavern_mod, 'fan.more')
  assert.equal(out.data.description, '原设定\n\n关外来了商队。')
  assert.deepEqual(out.data.alternate_greetings, ['夜里有人敲门。'])
  assert.equal(out.data.extensions.regex_scripts[0].disabled, true)
  assert.equal(out.data.extensions.tavern_helper.scripts[0].name, '传闻')
  assert.ok(out.data.extensions.cicatavern.status_bar)
  assert.deepEqual(notes.map(note => `${note.kind}:${note.title}`), ['entry:不存在', 'regex:没有这条'])
  assert.equal(raw.data.character_book.entries[1].enabled, true, 'the card given is not changed')
  // An entry named by its uid but with another title is not the one meant.
  const wrong = applyMod(raw, cleanMod({ format: 'cicatavern-mod', version: 1, for: 'someone.yanhuiguan', entries: { off: [{ uid: '0', title: '人物' }] } }))
  assert.equal(wrong.raw.data.character_book.entries[0].enabled, true)
  assert.equal(wrong.notes.length, 1)
  const summary = modSummary(mod)
  assert.deepEqual([summary.add, summary.replace, summary.off, summary.scripts], [1, ['地点'], ['人物', '不存在'], 1])
  assert.throws(() => cleanMod({ format: 'cicatavern-mod', version: 1 }), /给哪张卡/)
  assert.throws(() => cleanMod({ format: 'cicatavern-mod', version: 2, for: 'a.b' }), /更新应用/)
})

// ─── installing ─────────────────────────────────────────────────────────

test('a mod installs with its card, goes off and on, and comes off: the card is always the file installed with the mods on over it', async t => {
  const served = await host(t, source([CARD(), await MOD()]))
  const { call, dataRoot } = await tavern(t, served.base)
  const detail = (await call('/api/workshop/items/fan.more')).body
  assert.equal(detail.type, 'mod')
  assert.equal(detail.for.id, 'someone.yanhuiguan')
  assert.deepEqual(detail.modChanges.replace, ['地点'])
  assert.equal(detail.deps[0].id, 'someone.yanhuiguan', 'its card is a 依赖 to install first')

  const done = (await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })).body
  assert.deepEqual(done.installed.map(one => one.id).sort(), ['fan.more', 'someone.yanhuiguan'])
  const cardId = done.installed.find(one => one.id === 'someone.yanhuiguan').localId
  const edit = async () => JSON.parse(await readFile(path.join(dataRoot, 'cards', cardId, 'card.json'), 'utf8'))
  let card = await edit()
  assert.deepEqual(entriesOf(card), ['地点：雁回关在北境，城墙是黑石砌的。', '人物（关）：沈将军守关十年。', '新人物：苏小满是关里的厨娘。'])
  assert.deepEqual(card.alternateGreetings, ['夜里有人敲门。'])
  assert.equal(card.description, '第 1.0.0 版的设定\n\n关外来了商队。')

  const list = (await call('/api/workshop/installed')).body.items
  const mod = list.find(one => one.id === 'fan.more')
  assert.equal(mod.enabled, true)
  assert.equal(mod.fits, true)
  assert.equal(mod.status, 'latest')
  assert.equal(list.find(one => one.id === 'someone.yanhuiguan').status, 'latest', 'a card with a mod on is not 本地改过')

  // 关: the card as it was installed.
  assert.equal((await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: false } })).status, 200)
  card = await edit()
  assert.deepEqual(entriesOf(card), ['地点：雁回关在北境。', '人物：沈将军守关十年。'])
  assert.deepEqual(card.alternateGreetings, [])
  // 开 again.
  await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: true } })
  assert.equal((await edit()).book.entries.length, 3)

  // Changed here since: asked first, only 覆盖 goes on.
  await call(`/api/cards/${cardId}/edit`, { method: 'PUT', body: { description: '我自己改的' } })
  const asked = await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: false } })
  assert.equal(asked.status, 409)
  assert.equal(asked.body.needsChoice, true)
  assert.equal(asked.body.modsOnly, true)
  assert.equal((await edit()).description, '我自己改的', 'nothing changed while asking')
  assert.equal((await call('/api/workshop/installed')).body.items.find(one => one.id === 'fan.more').enabled, true)
  assert.equal((await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: false, choice: 'overwrite' } })).status, 200)
  assert.equal((await edit()).description, '第 1.0.0 版的设定')

  // 卸载: the card stays, as installed.
  await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: true } })
  assert.equal((await call('/api/workshop/installed/fan.more', { method: 'DELETE', body: {} })).status, 200)
  card = await edit()
  assert.equal(card.book.entries.length, 2)
  assert.equal(card.name, '雁回关')
  assert.equal((await call('/api/workshop/installed')).body.items.length, 1)
})

test('two mods go on in order; moving one changes which wins', async t => {
  const first = await MOD('fan.first', { fields: { scenario: { replace: '春天。' } } }, { name: '春' })
  const second = await MOD('fan.second', { fields: { scenario: { replace: '冬天。' } } }, { name: '冬' })
  const served = await host(t, source([CARD(), first, second]))
  const { call } = await tavern(t, served.base)
  const cardId = (await call('/api/workshop/items/fan.first/install', { method: 'POST', body: {} })).body.installed.find(one => one.type === 'card').localId
  await call('/api/workshop/items/fan.second/install', { method: 'POST', body: {} })
  const scenario = async () => (await call(`/api/cards/${cardId}/edit`)).body.scenario
  assert.equal(await scenario(), '冬天。', 'the one installed later goes on later')
  await call('/api/workshop/mods/fan.second', { method: 'POST', body: { move: -1 } })
  assert.equal(await scenario(), '春天。')
})

test('a card that takes no mods, or may not be adapted, gets none from others; its own author may still make one', async t => {
  const refused = CARD('1.0.0', { mods: false })
  const served = await host(t, source([refused, await MOD('fan.more'), await MOD('someone.extra', MORE, { name: '作者自己的增补' })]))
  const { call } = await tavern(t, served.base)
  const other = (await call('/api/workshop/items/fan.more')).body
  assert.deepEqual(other.blocks.map(block => block.code), ['mods-refused'])
  assert.equal((await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })).status, 400)
  assert.equal((await call('/api/workshop/items/someone.extra')).body.installable, true)

  served.files = source([CARD('1.0.0', { terms: { remix: false, repost: false, credit: true, source: '原创' } }), await MOD('fan.more')], { serial: 2 })
  await call('/api/workshop/refresh', { method: 'POST' })
  assert.deepEqual((await call('/api/workshop/items/fan.more')).body.blocks.map(block => block.code), ['no-remix'])
})

test('the card updated to a version a mod is not for: the mod waits, said so, and comes back with a version it fits', async t => {
  const served = await host(t, source([CARD('1.0.0'), await MOD('fan.more', MORE, { for: { version: '<1.1.0' } })]))
  const { call, refresh, dataRoot } = await tavern(t, served.base)
  const cardId = (await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })).body.installed.find(one => one.type === 'card').localId
  const edit = async () => JSON.parse(await readFile(path.join(dataRoot, 'cards', cardId, 'card.json'), 'utf8'))
  served.files = source([{ ...CARD('1.1.0'), older: [{ version: '1.0.0', name: 'someone.yanhuiguan-1.0.0.png', bytes: cardPng('1.0.0') }] }, await MOD('fan.more', MORE, { for: { version: '<1.1.0' } })], { serial: 2 })
  await refresh()
  const updated = (await call('/api/workshop/items/someone.yanhuiguan/update', { method: 'POST', body: {} })).body
  assert.deepEqual(updated.paused, ['雁回关·增补'])
  let card = await edit()
  assert.equal(card.description, '第 1.1.0 版的设定')
  assert.equal(card.book.entries.length, 2)
  const mod = (await call('/api/workshop/installed')).body.items.find(one => one.id === 'fan.more')
  assert.equal(mod.fits, false)
  assert.equal(mod.enabled, true, 'not turned off, only waiting')
  // 退回上一版: it fits again and is on.
  await call('/api/workshop/items/someone.yanhuiguan/rollback', { method: 'POST', body: {} })
  card = await edit()
  assert.equal(card.book.entries.length, 3)
  assert.match(card.description, /第 1\.0\.0 版的设定\n\n关外来了商队/)
})

test('a mod\'s pictures go on over the card\'s own and come off again; the cast it brought goes with them', async t => {
  const pack = {
    parts: ['roster', 'sprites'],
    roster: [{ id: 'xiaoman01', name: '苏小满', kind: 'girl' }],
    sprites: { xiaoman01: { file: 'xiaoman.png' } },
  }
  const served = await host(t, source([CARD(), await MOD('fan.more', { pack }, {}, { 'sprites/xiaoman.png': PNG })]))
  const { call, dataRoot } = await tavern(t, served.base)
  const cardId = (await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })).body.installed.find(one => one.type === 'card').localId
  const folder = path.join(dataRoot, 'cards', cardId)
  const sprites = JSON.parse(await readFile(path.join(folder, 'sprites.json'), 'utf8'))
  assert.equal(sprites.sprites.xiaoman01.file, 'xiaoman.png')
  assert.ok(await stat(path.join(folder, 'sprites', 'xiaoman.png')))
  const roster = async () => (await call(`/api/cards/${cardId}/media`)).body.roster.map(entry => entry.name)
  assert.deepEqual(await roster(), ['苏小满'])

  await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: false } })
  assert.equal(await stat(path.join(folder, 'sprites', 'xiaoman.png')).catch(() => null), null)
  assert.equal(await stat(path.join(folder, 'sprites.json')).catch(() => null), null)
  assert.deepEqual(await roster(), [])

  await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: true } })
  assert.deepEqual(await roster(), ['苏小满'])
  // Pictures changed by the player since: asked before they are put back.
  await call(`/api/cards/${cardId}/media`, { method: 'PUT', body: { roster: [{ id: 'xiaoman01', name: '苏小满', kind: 'girl' }, { name: '老周', kind: 'boy' }] } })
  const asked = await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: false } })
  assert.equal(asked.status, 409, 'the cast was changed since the mods put theirs in')
})

test('a 画风包 mod (plans/37): its styles and pictures in another style go on with it and come off with it', async t => {
  const pack = {
    parts: ['cgs'],
    styleVar: '设定.画风',
    styles: [{ id: 'c4', name: '水墨丹青' }, { id: 'aurora', name: '极光旧梦' }],
    cgs: [{ name: '雨夜', pictures: ['rain.png'], styles: { aurora: ['rain-aurora.png'] } }],
  }
  const served = await host(t, source([CARD(), await MOD('fan.aurora', { pack }, {}, { 'cgs/rain.png': PNG, 'cgs/rain-aurora.png': PNG })]))
  const { call, dataRoot } = await tavern(t, served.base)
  const cardId = (await call('/api/workshop/items/fan.aurora/install', { method: 'POST', body: {} })).body.installed.find(one => one.type === 'card').localId
  const folder = path.join(dataRoot, 'cards', cardId)
  const art = JSON.parse(await readFile(path.join(folder, 'art-styles.json'), 'utf8'))
  assert.deepEqual(art.styles.map(style => style.id), ['c4', 'aurora'])
  const { groups } = (await call(`/api/cards/${cardId}/cgs`)).body
  assert.equal(groups[0].styles.aurora.length, 1)

  await call('/api/workshop/mods/fan.aurora', { method: 'POST', body: { enabled: false } })
  assert.equal(await stat(path.join(folder, 'art-styles.json')).catch(() => null), null, 'the styles came off with the mod')
  assert.deepEqual((await call(`/api/cards/${cardId}/cgs`)).body.groups, [])
  await call('/api/workshop/mods/fan.aurora', { method: 'POST', body: { enabled: true } })
  assert.ok(await stat(path.join(folder, 'art-styles.json')))
})

test('a mod with code: an official one must have been read; what it can do joins the card\'s, and more in an update is asked about', async t => {
  const script = { name: '传闻', content: "eventOn(tavern_events.MESSAGE_RECEIVED, async () => { await generate({ user_input: '写一段传闻' }) })" }
  const unread = await MOD('fan.more', { scripts: { add: [script] } })
  const served = await host(t, source([CARD(), unread]))
  const { call, refresh } = await tavern(t, served.base)
  assert.deepEqual((await call('/api/workshop/items/fan.more')).body.blocks.map(block => block.code), ['unread'])

  served.files = source([CARD(), await MOD('fan.more', { scripts: { add: [script] } }, { scripts: { read: true } })], { serial: 2 })
  await refresh()
  const cardId = (await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })).body.installed.find(one => one.type === 'card').localId
  const card = (await call('/api/cards')).body.find(one => one.id === cardId)
  assert.deepEqual(card.workshopHosts ?? [], [])
  const listed = (await call('/api/workshop/installed')).body.items.find(one => one.id === 'someone.yanhuiguan')
  assert.equal(listed.status, 'latest')

  // A new version of the mod that connects somewhere: asked first.
  const more = { name: '传闻', content: "eventOn(tavern_events.MESSAGE_RECEIVED, async () => { await fetch('https://rumors.example.com/x') })" }
  served.files = source([CARD(), { ...(await MOD('fan.more', { scripts: { add: [more] } }, { version: '1.1.0', scripts: { read: true } })) }], { serial: 3 })
  await refresh()
  const asked = await call('/api/workshop/items/fan.more/update', { method: 'POST', body: {} })
  assert.equal(asked.status, 409)
  assert.equal(asked.body.needsConfirm, true)
  assert.deepEqual(asked.body.more.hosts, ['rumors.example.com'])
  assert.equal((await call('/api/workshop/installed')).body.items.find(one => one.id === 'fan.more').version, '1.0.0', 'nothing changed while asking')
  assert.equal((await call('/api/workshop/items/fan.more/update', { method: 'POST', body: { confirmMore: true } })).status, 200)
  const after = (await call('/api/cards')).body.find(one => one.id === cardId)
  assert.deepEqual(after.workshopHosts, ['rumors.example.com'])
})

test('做成 mod: regex changed, openings added and removed, a script turned off; what is left out stays out', async () => {
  const { diffCard, emptyMod } = await import('../server/workshop/make-mod.mjs')
  const { normalizeCard } = await import('../server/cards.mjs')
  const baseRaw = { spec: 'chara_card_v2', data: { name: '雁回关', description: '原设定', first_mes: '风沙。', alternate_greetings: ['旧开场'], extensions: { regex_scripts: [{ id: 'r1', scriptName: '去星号', findRegex: '/\*/g', replaceString: '' }], tavern_helper: { scripts: [{ id: 's1', name: '传闻', content: 'console.log(1)', enabled: true }] } } } }
  const currentRaw = structuredClone(baseRaw)
  currentRaw.data.alternate_greetings = ['新开场']
  currentRaw.data.extensions.regex_scripts[0].replaceString = '·'
  currentRaw.data.extensions.tavern_helper.scripts[0].enabled = false
  const current = normalizeCard(currentRaw)
  const all = diffCard({ baseRaw, currentRaw, current, forId: 'someone.yanhuiguan' })
  assert.deepEqual(all.changes.map(change => change.kind).sort(), ['opening', 'regex-replace', 'script-off'])
  assert.deepEqual(all.notes, ['opening-removed'])
  assert.deepEqual(all.mod.regex.off, [{ id: 'r1', name: '去星号' }])
  assert.equal(all.mod.regex.add[0].replaceString, '·')
  assert.deepEqual(all.mod.scripts.off, [{ id: 's1', name: '传闻' }])
  // Put over the card installed, it gives the card as changed (the regex as edited, the script off, the opening added).
  const { raw } = applyMod(baseRaw, cleanMod(all.mod))
  const after = normalizeCard(raw)
  assert.deepEqual(after.regexScripts.filter(script => !script.disabled).map(script => script.replaceString), ['·'])
  assert.equal(raw.data.extensions.tavern_helper.scripts[0].enabled, false)
  assert.deepEqual(after.alternateGreetings, ['旧开场', '新开场'])
  const none = diffCard({ baseRaw, currentRaw, current, forId: 'someone.yanhuiguan', leave: all.changes.map(change => change.key) })
  assert.equal(emptyMod(none.mod), true)
})

test('a mod for a card imported by hand, byte for byte a reviewed version: put on that card, no second one; 撤销 gives it back as it was', async t => {
  const served = await host(t, source([CARD(), await MOD()]))
  const { call, dataRoot } = await tavern(t, served.base)
  const own = (await call('/api/cards/import', { method: 'POST', body: { filename: 'someone.yanhuiguan-1.0.0.png', data: cardPng('1.0.0').toString('base64') } })).body
  const preview = (await call('/api/workshop/items/fan.more/preview')).body
  assert.deepEqual(preview.deps, [], 'nothing to download for the card')
  assert.equal(preview.changes.find(change => change.kind === 'adopt').name, '雁回关')
  const done = (await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })).body
  assert.equal(done.installed.find(one => one.type === 'card').localId, own.id)
  assert.equal((await call('/api/cards')).body.filter(card => card.name === '雁回关').length, 1)
  const edit = async () => JSON.parse(await readFile(path.join(dataRoot, 'cards', own.id, 'card.json'), 'utf8'))
  assert.equal((await edit()).book.entries.length, 3)
  await call('/api/workshop/undo', { method: 'POST' })
  const card = await edit()
  assert.deepEqual(entriesOf(card), ['地点：雁回关在北境。', '人物：沈将军守关十年。'], 'the player\'s card, as it was')
  assert.equal((await call('/api/workshop/installed')).body.items.length, 0)
})

test('全部更新: what needs no question is updated; a card changed here is left, said why', async t => {
  const book = (name, version) => ({ meta: { id: `another.${name}`, type: 'worldbook', name, version, rating: 'all', fileName: `another.${name}-${version}.json` }, bytes: Buffer.from(JSON.stringify({ name, entries: { 0: { uid: 0, key: ['k'], content: `${name} ${version}` } } })) })
  const served = await host(t, source([CARD('1.0.0'), book('north', '1.0.0')]))
  const { call, refresh } = await tavern(t, served.base)
  const cardId = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0].localId
  await call('/api/workshop/items/another.north/install', { method: 'POST', body: {} })
  await call(`/api/cards/${cardId}/edit`, { method: 'PUT', body: { description: '我改过' } })
  served.files = source([CARD('1.1.0'), book('north', '1.1.0')], { serial: 2 })
  await refresh()
  const result = (await call('/api/workshop/update-all', { method: 'POST' })).body
  assert.deepEqual(result.updated.map(one => one.id), ['another.north'])
  assert.deepEqual(result.skipped.map(one => [one.id, one.why]), [['someone.yanhuiguan', 'modified']])
})

// ─── 第二次复核 R6: a mod from a third-party source over a card from the official one ───────
async function withThirdParty(t, cardMeta = {}) {
  const official = await host(t, source([CARD('1.0.0', cardMeta)]))
  const app = await tavern(t, official.base)
  const third = newKeyPair()
  // A mod that changes only words: no code the scan would find in it.
  const mod = await MOD('fan.more', { entries: { add: [{ keys: ['北境'], content: '北境很冷。', comment: '北境' }] } })
  const files = buildSource({ items: [mod], privateKeyPem: third.privateKeyPem, ratings: ['all', '15'], id: 'fan-source', name: '饭的源' })
  const thirdHost = await host(t, files)
  const added = await app.call('/api/workshop/sources', { method: 'POST', body: { link: `${thirdHost.base}/source.json#key=${keyPrint(third.publicKey)}` } })
  assert.equal(added.status, 200, JSON.stringify(added.body))
  await app.refresh()
  return app
}

test('第二次复核 R6: a third-party mod with no code found still holds the official card it goes on', async t => {
  const { call } = await withThirdParty(t)
  const card = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0]
  const before = (await call('/api/cards')).body.find(one => one.id === card.localId)
  assert.deepEqual([before.scriptsOff, before.workshopHosts], [false, null], 'an official card with no code: as the scan says')
  const put = await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })
  assert.equal(put.status, 200, JSON.stringify(put.body))
  const after = (await call('/api/cards')).body.find(one => one.id === card.localId)
  assert.deepEqual([after.scriptsOff, after.workshopHosts], [true, []], 'with a third-party mod on it: held as a third-party card')
})

test('第二次复核 R6: whether the card takes mods is read from its own source when the mod comes from another', async t => {
  const { call } = await withThirdParty(t, { mods: false })
  await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  const put = await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })
  assert.equal(put.status, 400, JSON.stringify(put.body))
  assert.match(put.body.error, /mod/)
})

test('a mod with pictures put on before closet.json: 覆盖 takes the player\'s own 表情 with the pictures, not the pictures alone', async t => {
  const pack = { parts: ['roster', 'sprites'], roster: [{ id: 'xiaoman01', name: '苏小满', kind: 'girl' }], sprites: { xiaoman01: { file: 'xiaoman.png' } } }
  const served = await host(t, source([CARD(), await MOD('fan.more', { pack }, {}, { 'sprites/xiaoman.png': PNG })]))
  const { call, dataRoot } = await tavern(t, served.base)
  const cardId = (await call('/api/workshop/items/fan.more/install', { method: 'POST', body: {} })).body.installed.find(one => one.type === 'card').localId
  // As an app before 4.0.0 kept it.
  const folders = await readdir(dataRoot, { recursive: true })
  const stateFile = path.join(dataRoot, folders.find(file => file.endsWith(path.join('base', cardId, 'state.json'))))
  const state = JSON.parse(await readFile(stateFile, 'utf8'))
  assert.ok(state.paths.includes('closet.json'))
  await writeFile(stateFile, JSON.stringify({ ...state, paths: state.paths.filter(file => file !== 'closet.json') }))
  // A mood without a picture is a change too: asked first.
  await call(`/api/cards/${cardId}/closet/xiaoman01/moods`, { method: 'POST', body: { name: '抱臂' } })
  assert.equal((await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: false } })).status, 409)
  await call(`/api/cards/${cardId}/closet/xiaoman01/moods`, { method: 'POST', body: { name: '坏笑', image: `data:image/png;base64,${PNG.toString('base64')}` } })
  assert.equal((await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: false, choice: 'overwrite' } })).status, 200)
  const folder = path.join(dataRoot, 'cards', cardId)
  assert.equal(await stat(path.join(folder, 'closet.json')).catch(() => null), null)
  assert.equal((await call('/api/workshop/mods/fan.more', { method: 'POST', body: { enabled: true, choice: 'overwrite' } })).status, 200)
  assert.deepEqual((await call(`/api/cards/${cardId}/sprites`)).body.closet, { moods: {}, own: {}, dressed: {} })
  assert.ok(JSON.parse(await readFile(stateFile, 'utf8')).paths.includes('closet.json'), 'listed from now on')
})
