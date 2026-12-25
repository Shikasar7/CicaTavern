// 批量卸载 (工坊 → 已安装, plans/86): what uses each item is told before anything goes, and nothing changed by asking; those
// picked go in one request, one that cannot go stays with why and the rest go on; in the window what is in use starts
// without a tick.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const b64 = json => Buffer.from(typeof json === 'string' ? json : JSON.stringify(json)).toString('base64')
const cardJson = name => ({ spec: 'chara_card_v2', data: { name, first_mes: '门开着。', extensions: {} } })
const pluginFile = name => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: 'let a = 1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })
const NOTHING = { chats: 0, cards: [], global: false, default: false }

/** The app with one thing of each kind the workshop put in, in use and not, as its record lists them. */
async function stocked(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-uninstall-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (p, method = 'GET', body = undefined) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const ok = async (...args) => {
    const { status, body } = await call(...args)
    assert.equal(status, 200, `${args[0]}: ${body.error}`)
    return body
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = async name => (await ok('/api/cards/import', 'POST', { filename: 'c.json', data: b64(cardJson(name)) })).id
  const [inn, shop, mine] = [await card('客栈'), await card('当铺'), await card('我自己的卡')]
  const preset = async name => (await app.store.savePreset({ id: name === '在用的预设' ? 'p-used' : 'p-free', name, prompts: [], options: {}, regexScripts: [] })).id
  const [used, free] = [await preset('在用的预设'), await preset('没用的预设')]
  await app.store.saveBook({ id: 'b-on', name: '挂着的书', entries: [] })
  await app.store.saveBook({ id: 'b-all', name: '全局的书', entries: [] })
  await app.store.saveCard({ ...(await app.store.getCard(mine)), worldbookIds: ['b-on'] })
  await app.store.saveSettings({ globalBookIds: ['b-all'], presetId: used })
  await app.store.updateRegexSets(() => [{ id: 'r-on', name: '挂着的正则', description: '', cardIds: [shop], scripts: [], createdAt: '' }])
  await app.store.updateList('style', list => ({ ...list, items: [...list.items, { id: 's-default', name: '默认文风', text: '一' }, { id: 's-free', name: '闲着的文风', text: '二' }], defaultId: 's-default' }))
  const plugin = async (name, on) => {
    const { id } = await ok('/api/plugins/import', 'POST', { filename: 'x.json', data: b64(pluginFile(name)) })
    if (on) await ok(`/api/plugins/${id}`, 'PUT', { on: true })
    return id
  }
  const [running, idle] = [await plugin('开着的插件', true), await plugin('关着的插件', false)]
  // Two chats of the inn, one of the player's own card; none of the pawnshop.
  for (const id of [inn, inn, mine]) await ok('/api/chats', 'POST', { cardId: id })
  const record = (id, type, localId, name, more = {}) => ({ id, source: 'official', type, name, label: name, localId, version: '1.0.0', serial: 1, fileSha256: 'a'.repeat(64), rating: 'all', installedAt: '2026-12-01T00:00:00.000Z', history: [], ...more })
  const records = [
    record('w.inn', 'card', inn, '客栈'), record('w.shop', 'card', shop, '当铺'),
    record('w.used', 'preset', used, '在用的预设'), record('w.free', 'preset', free, '没用的预设'),
    record('w.book', 'worldbook', 'b-on', '挂着的书'), record('w.all', 'worldbook', 'b-all', '全局的书'),
    record('w.regex', 'regex', 'r-on', '挂着的正则'),
    record('w.default', 'style', 's-default', '默认文风'), record('w.style', 'style', 's-free', '闲着的文风'),
    record('w.running', 'plugin', running, '开着的插件'), record('w.idle', 'plugin', idle, '关着的插件'),
    record('w.kept', 'worldbook', 'b-on', '原来就有的', { adopted: true }),
    record('w.gone', 'preset', 'nowhere', '已经删掉的'),
    record('w.mod', 'mod', null, '客栈加料', { for: 'w.inn', forVersion: '', enabled: true, order: 1 }),
    record('w.mod2', 'mod', null, '当铺加料', { for: 'w.shop', forVersion: '', enabled: true, order: 1 }),
  ]
  const file = path.join(root, 'workshop', 'installed.json')
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify({ items: Object.fromEntries(records.map(one => [one.id, one])), undo: { ids: ['w.free'] } }))
  await writeFile(path.join(root, 'workshop', 'sources.json'), JSON.stringify({ agreed: true, checkAtStart: false }))
  const kept = async () => Object.keys(JSON.parse(await readFile(file, 'utf8')).items)
  return { app, base, call, ok, kept, file, ids: records.map(one => one.id), local: { inn, shop, mine, used, free, running, idle } }
}

test('before it: each with the chats, cards and defaults on it, an adopted or missing one with none; asking changes nothing', async t => {
  const { ok, ids, file } = await stocked(t)
  const before = await readFile(file, 'utf8')
  const { items } = await ok('/api/workshop/installed/check', 'POST', { ids: [...ids, 'w.inn', 'nothing', '__proto__'] })
  assert.deepEqual(items.map(one => one.id), ids, 'each once, in the order asked; what is not installed left out')
  const of = id => items.find(one => one.id === id)
  assert.deepEqual(Object.fromEntries(items.map(one => [one.id, one.uses])), {
    'w.inn': { ...NOTHING, chats: 2 },
    'w.shop': NOTHING,
    'w.used': { chats: 3, cards: [], global: false, default: true },
    'w.free': NOTHING,
    'w.book': { ...NOTHING, chats: 1, cards: ['我自己的卡'] },
    'w.all': { ...NOTHING, chats: 3, global: true },
    'w.regex': { ...NOTHING, cards: ['当铺'] },
    'w.default': { chats: 3, cards: [], global: false, default: true },
    'w.style': NOTHING,
    'w.running': { ...NOTHING, global: true },
    'w.idle': NOTHING,
    'w.kept': NOTHING,
    'w.gone': NOTHING,
    'w.mod': { ...NOTHING, chats: 2 },
    'w.mod2': NOTHING,
  })
  assert.deepEqual([of('w.inn').mods, of('w.mod').cardLabel, of('w.kept').adopted, of('w.gone').missing], [['客栈加料'], '客栈', true, true])
  assert.equal(await readFile(file, 'utf8'), before)
  assert.deepEqual((await ok('/api/workshop/installed/check', 'POST', {})).items, [])
})

test('uninstalled in one go: the picked ones and the mods with their card, chats kept; one that cannot go stays and the rest go on', async t => {
  const { app, ok, kept, local } = await stocked(t)
  const { removed, failed } = await ok('/api/workshop/installed/remove', 'POST', { ids: ['w.default', 'w.mod2', 'w.mod', 'w.free', 'w.inn', 'w.running', 'w.kept', 'w.gone', 'w.regex', 'nothing'] })
  // The inn's mod went with it; the pawnshop's cannot be taken off (its card's file is not here), and the default 文风 stays.
  assert.deepEqual(removed.sort(), ['w.free', 'w.gone', 'w.inn', 'w.kept', 'w.mod', 'w.regex', 'w.running'])
  assert.deepEqual(failed.map(one => [one.id, one.name]).sort(), [['w.default', '默认文风'], ['w.mod2', '当铺加料']])
  assert.match(failed.find(one => one.id === 'w.default').error, /默认的不能删/)
  assert.deepEqual((await kept()).sort(), ['w.all', 'w.book', 'w.default', 'w.idle', 'w.mod2', 'w.shop', 'w.style', 'w.used'])
  const cards = (await ok('/api/cards')).map(one => one.id)
  assert.ok(!cards.includes(local.inn) && cards.includes(local.shop))
  assert.equal((await app.store.chatHeads(null, chat => chat.cardId)).filter(head => head.cardId === local.inn).length, 2, 'its chats are there')
  assert.deepEqual((await ok('/api/plugins')).map(one => one.name), ['关着的插件'])
  await assert.rejects(app.store.getPreset(local.free))
  assert.equal((await app.store.getBook('b-on')).name, '挂着的书', 'the player\'s own: only the record goes')
  assert.deepEqual(await app.store.getRegexSets(), [])
  // The last install's 撤销 was of one of them.
  assert.equal((await ok('/api/workshop/installed')).undo, null)
  // Again: nothing left to take out of these.
  assert.deepEqual(await ok('/api/workshop/installed/remove', 'POST', { ids: ['w.free', 'w.inn'] }), { removed: [], failed: [] })
})

const skip = browserPath() ? false : 'needs Chrome or Edge'
for (const [where, size] of [['on a computer', { width: 1280, height: 860 }], ['on a phone', { width: 390, height: 844 }]]) test(`多选 in 已安装, ${where}: what is in use starts without a tick; what stayed is said with why`, { skip, timeout: 120_000 }, async t => {
  const { base, kept } = await stocked(t)
  const page = await openPage(`${base}/?mute`, size)
  t.after(() => page.close())
  await page.clickWhen("document.querySelector('#workshop-open')")
  await page.clickWhen("document.querySelector('.workshop-dialog [data-tab=\"installed\"]')")
  await page.clickWhen("document.querySelector('.ws-pick-start')")
  const row = name => `[...document.querySelectorAll('.ws-pick-row')].find(one => one.querySelector('strong').textContent === ${JSON.stringify(name)})`
  await page.until(row('客栈'))
  assert.equal(await page.evaluate("document.querySelector('.ws-pick-go').disabled"), true)
  for (const name of ['客栈', '没用的预设', '默认文风', '闲着的文风']) await page.evaluate(`${row(name)}.click()`)
  assert.equal(await page.evaluate("document.querySelector('.ws-pick-count').textContent"), '选了 4 项')
  // In sight and in reach wherever the list is.
  // (On a phone once the window has slid in.)
  await page.until("(() => { const box = document.querySelector('.ws-pick-bar').getBoundingClientRect(); return box.top > 0 && box.bottom <= innerHeight && box.right <= innerWidth })()", 5000)
  await page.click('.ws-pick-go')
  const BOX = "document.querySelector('.ws-uninstall[open]')"
  await page.until(BOX)
  const rows = await page.evaluate(`[...${BOX}.querySelectorAll('.ws-uninstall-row')].map(one => [one.querySelector('strong').textContent, one.querySelector('input').checked, one.querySelector('.warn')?.textContent ?? ''])`)
  assert.deepEqual(rows, [
    ['没用的预设', true, ''], ['闲着的文风', true, ''],
    ['客栈', false, '有 2 段对话：先收起来，卡还原了就回来'], ['默认文风', false, '3 段对话在用'],
  ])
  assert.ok(await page.evaluate(`${BOX}.scrollWidth <= ${BOX}.clientWidth`), 'nothing cut at the side')
  // The player ticks the default one all the same: it cannot go, and says so.
  await page.evaluate(`[...${BOX}.querySelectorAll('.ws-uninstall-row')].at(-1).click()`)
  assert.equal(await page.evaluate(`${BOX}.querySelector('.btn.danger').textContent`), '卸载 3 项')
  await page.evaluate(`${BOX}.querySelector('.btn.danger').click()`)
  await page.until(`${BOX}?.querySelector('.ws-updated-row')`)
  assert.match(await page.evaluate(`${BOX}.textContent`), /1 项没有卸载另外 2 项已经卸载。默认文风默认的不能删/)
  const left = await kept()
  assert.ok(!left.includes('w.free') && !left.includes('w.style') && left.includes('w.default') && left.includes('w.inn'))
  // Its row, picking over.
  await page.evaluate(`${BOX}.querySelector('.ws-updated-row').click()`)
  await page.until("document.querySelector('.ws-fold.open[data-item=\"w.default\"]') && !document.querySelector('.ws-pick-bar')")
})

test('删除 in one row: what goes to the bin is not asked about and comes back by 撤销; a plugin, whose data goes for good, is', { skip, timeout: 120_000 }, async t => {
  const { app, base, kept, local } = await stocked(t)
  const page = await openPage(`${base}/?mute`, { width: 1280, height: 860 })
  t.after(() => page.close())
  await page.evaluate("window.asked = []; window.confirm = text => (asked.push(text), false)")
  await page.clickWhen("document.querySelector('#workshop-open')")
  await page.clickWhen("document.querySelector('.workshop-dialog [data-tab=\"installed\"]')")
  const press = async id => {
    await page.clickWhen(`document.querySelector('.ws-fold[data-item="${id}"] .ws-fold-toggle')`)
    await page.clickWhen(`[...document.querySelectorAll('.ws-fold.open[data-item="${id}"] button')].find(one => one.textContent === '删除')`)
  }
  await press('w.idle')
  await page.until('asked.length === 1')
  assert.ok((await kept()).includes('w.idle'))
  for (const [id, name, back] of [['w.shop', '当铺', () => app.store.getCard(local.shop)], ['w.style', '闲着的文风', async () => assert.ok((await app.store.getList('style')).items.some(item => item.id === 's-free'))]]) {
    await press(id)
    await page.until(`document.querySelector('.toast:not([hidden])')?.textContent.includes('已删除「${name}」')`)
    assert.ok(!(await kept()).includes(id))
    await page.clickWhen("[...document.querySelectorAll('.toast button')].find(one => one.textContent === '撤销')")
    await page.until("document.querySelector('.toast:not([hidden])')?.textContent.includes('已还原')")
    await back()
  }
  assert.equal(await page.evaluate('asked.length'), 1)
})
