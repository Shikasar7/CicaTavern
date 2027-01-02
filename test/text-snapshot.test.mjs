// The text snapshot (server/backup.mjs exportText, restoreText), what an extension's 退回 goes by: every word back as it
// was, no picture, sound or avatar touched, nothing made since taken away, no key in it; and no snapshot lost to one
// chat that cannot be read.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBackup } from '../server/backup.mjs'
import { zipEntries } from '../server/update/zip.mjs'
import { openZipFile } from '../server/backup-zip.mjs'
import { rawOfPicture, writeCardPng } from '../server/cards.mjs'
import { createFrameStorage } from '../server/frame-storage.mjs'
import { createStore } from '../server/store.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const raw = { spec: 'chara_card_v3', spec_version: '3.0', data: { name: '雨宿', extensions: { tavern_helper: { scripts: [{ name: '天气', content: 'let a = 1' }] } } } }
const CARD = id => ({ id, name: '雨宿', importedAt: '2026-11-01T00:00:00.000Z', description: '雨夜便利店', creatorNotes: '', firstMes: '雨下起来了。', alternateGreetings: [], worldbookIds: ['bk1'], hasAvatar: true, coverArt: 5 })
const CHAT = (id, text) => ({ id, title: `夜 ${id}`, cardId: 'c1', createdAt: '2026-11-02T00:00:00.000Z', updatedAt: '2026-11-03T00:00:00.000Z', presetId: 'p1', bookIds: ['bk1'], leafId: 'n1', nodes: { root: { id: 'root', parent: null, role: 'system' }, n1: { id: 'n1', parent: 'root', role: 'assistant', text, media: { images: [{ file: 'a.png', history: [{ file: 'old.png' }] }] } } } })
const json = value => JSON.stringify(value, null, 1)

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'text-snapshot-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const at = rel => path.join(root, ...rel.split('/'))
  const put = async (rel, data) => {
    await mkdir(path.dirname(at(rel)), { recursive: true })
    await writeFile(at(rel), typeof data === 'string' || Buffer.isBuffer(data) ? data : json(data))
  }
  const read = async rel => JSON.parse(await readFile(at(rel), 'utf8'))
  const has = rel => readFile(at(rel)).then(() => true, () => false)
  let busy = false
  const store = createStore(root)
  await store.init()
  const backup = createBackup(store, { version: '4.0.0', edition: 'release', chatBusy: () => busy })
  await put('cards/c1/card.json', CARD('c1'))
  await put('cards/c1/avatar.png', writeCardPng(PNG, raw))
  await put('cards/c1/cover.jpg', Buffer.from('cover'))
  await put('cards/c1/sprites.json', { sprites: [{ id: 's1', file: 's1.png' }] })
  await put('cards/c1/sprites/s1.png', Buffer.from('sprite'))
  await put('cards/c1/history.json', { pictures: ['h1'] })
  await put('cards/c1/history/h1.png', Buffer.from('old look'))
  await put('chats/t1.json', CHAT('t1', '从前'))
  await put('chats/t2.json', CHAT('t2', '另一段'))
  await put('media/t1/a.png', Buffer.from('picture'))
  await put('media/t1/old.png', Buffer.from('old picture'))
  await put('guides/t1.json', { chatId: 't1', turns: [{ role: 'user', text: '接下来呢' }] })
  await put('worldbooks/bk1.json', { id: 'bk1', name: '街区', entries: [{ uid: '1', content: '便利店' }] })
  await put('presets/p1.json', { id: 'p1', name: '细雨', importedAt: '2026-11-01T00:00:00.000Z', prompts: [] })
  await put('preset-scripts/p1.json', { scripts: [{ id: 'x', name: 'x', content: '1' }] })
  await put('personas.json', { defaultId: 'a', items: [{ id: 'a', name: '阿青', description: '学生' }, { id: 'b', name: '小满', description: '' }], cards: { c1: 'b' } })
  await put('regex.json', { scripts: [{ id: 'r1', scriptName: '一', findRegex: 'a', replaceString: 'b' }, { id: 'r2', scriptName: '二', findRegex: 'c', replaceString: 'd' }] })
  await put('global-scripts.json', { helperList: [{ name: '甲', on: true }, { name: '管家', plugin: 'butler', on: true }], helperReadAt: 'x', plugins: [{ id: 'butler', name: '管家', uses: [] }], scriptPermissions: { byPlugin: { butler: { send: 'allow' } }, byScript: {} } })
  await put('global-scripts-text.json', { scripts: [{ id: 'g1', name: '甲', content: 'one' }, { id: 'g2', name: '管家', plugin: 'butler', content: 'two' }] })
  await put('plugin-pages.json', { butler: { panel: '<p>管家</p>' } })
  await put('providers.json', { providers: [{ id: 'one', name: '一号', api: 'openai-completions', baseURL: 'https://one.example/v1', apiKey: 'sk-one', headers: { 'x-api-key': 'hdr', 'x-title': 'cica' }, models: [{ id: 'm' }] }, { id: 'near', name: '本机', api: 'openai-completions', baseURL: 'http://127.0.0.1:1234/v1', apiKey: '', headers: {}, models: [{ id: 'q' }] }] })
  await put('voice-keys.json', { openai: 'sk-voice' })
  await store.saveSettings({ replyLength: 300, model: 'one/m', globalVars: { gold: 3 }, globalBookIds: ['bk1'], presetId: 'p1' })
  return { root, at, put, read, has, store, backup, setBusy: value => { busy = value } }
}
/** Every file under `dir`: { rel: contents as hex }. */
async function tree(dir, prefix = '') {
  const out = {}
  for (const entry of await readdir(path.join(dir, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) Object.assign(out, await tree(dir, rel))
    else out[rel] = (await readFile(path.join(dir, rel))).toString('hex')
  }
  return out
}

test('what a snapshot holds: words, no picture, no key', async t => {
  const { at, backup } = await setup(t)
  const seen = []
  const made = await backup.exportText(at('snap/before.zip'), { step: state => seen.push(state) })
  assert.deepEqual(made.skipped, [])
  assert.equal(seen.at(-1).done, seen.at(-1).total)
  const zip = await openZipFile(at('snap/before.zip'))
  const names = zip.entries.map(entry => entry.name)
  assert.ok(names.every(name => /\.json$/.test(name)), names.join(' '))
  for (const name of ['data/cards/c1/card.json', 'data/cards/c1/sprites.json', 'data/cards/c1/history.json', 'data/card-text/c1.json', 'data/chats/t1.json', 'data/guides/t1.json', 'data/preset-scripts/p1.json', 'data/plugin-pages.json', 'data/settings.json']) assert.ok(names.includes(name), name)
  let all = ''
  for (const entry of zip.entries) all += (await zip.read(entry)).toString('utf8')
  await zip.close()
  for (const secret of ['sk-one', 'sk-voice', '"hdr"']) assert.ok(!all.includes(secret), secret)
  assert.match(all, /old\.png/, 'the chat complete, its old pictures named')
})

test('going back: the words as they were, every picture still there', async t => {
  const { root, at, put, read, has, store, backup } = await setup(t)
  const before = await tree(root)
  await backup.exportText(at('snap/before.zip'))

  // What a bad extension may have done, all of it at once.
  await put('cards/c1/card.json', { ...CARD('c1'), name: '坏了', firstMes: '' })
  await put('cards/c1/avatar.png', writeCardPng(PNG, { data: { name: '坏了' } }))
  await put('cards/c1/sprites.json', { sprites: [] })
  await put('cards/c1/history.json', { pictures: [] })
  const spoiled = CHAT('t1', '坏了')
  spoiled.nodes.n1.media = {}
  await put('chats/t1.json', spoiled)
  await store.deleteChat('t2')
  await put('guides/t1.json', { chatId: 't1', turns: [] })
  await store.deleteBook('bk1')
  await store.deletePreset('p1')
  await put('personas.json', { defaultId: 'c', items: [{ id: 'a', name: '坏', description: '' }, { id: 'c', name: '新来的', description: '' }], cards: {} })
  await store.saveRegex([{ id: 'r2', scriptName: '二', findRegex: 'zzz', replaceString: '' }, { id: 'r3', scriptName: '三', findRegex: 'e', replaceString: '' }])
  await put('global-scripts.json', { helperList: [{ name: '管家', plugin: 'butler', on: false }, { name: '新插件', plugin: 'later', on: true }], helperReadAt: 'x', plugins: [{ id: 'butler', name: '管家改', uses: [] }, { id: 'later', name: '新插件', uses: [] }], scriptPermissions: { byPlugin: { later: { model: 'allow' } } } })
  await put('global-scripts-text.json', { scripts: [{ id: 'g2', name: '管家', plugin: 'butler', content: 'broken' }, { id: 'g3', name: '新插件', plugin: 'later', content: 'three' }] })
  await put('plugin-pages.json', { later: { panel: 'later' } })
  await store.saveSettings({ replyLength: 0, globalVars: {}, globalBookIds: [], presetId: '' })
  // Made since: stays.
  await put('cards/c2/card.json', { ...CARD('c2'), name: '后来的卡', worldbookIds: [] })
  await put('chats/t3.json', { ...CHAT('t3', '后来的故事'), presetId: null })
  await put('media/t1/b.png', Buffer.from('later picture'))
  await put('cards/c1/sprites/s2.png', Buffer.from('later sprite'))

  const report = await backup.restoreText(at('snap/before.zip'))
  assert.deepEqual(report.failed, [])
  const after = await tree(root)
  // Byte for byte: what is not rewritten by a cleaner of its own (settings, personas, regex, globals).
  for (const rel of ['cards/c1/card.json', 'cards/c1/avatar.png', 'cards/c1/cover.jpg', 'cards/c1/sprites.json', 'cards/c1/sprites/s1.png', 'cards/c1/history.json', 'cards/c1/history/h1.png', 'media/t1/a.png', 'media/t1/old.png']) assert.equal(after[rel], before[rel], rel)
  for (const rel of ['chats/t1.json', 'chats/t2.json', 'worldbooks/bk1.json', 'presets/p1.json', 'preset-scripts/p1.json']) assert.deepEqual(await read(rel), JSON.parse(Buffer.from(before[rel], 'hex').toString('utf8')), rel)
  assert.equal((await read('guides/t1.json')).turns.length, 1)
  assert.deepEqual(rawOfPicture(await readFile(at('cards/c1/avatar.png'))), raw)
  const personas = await store.getPersonas()
  assert.deepEqual(personas.items.map(item => item.name), ['阿青', '小满', '新来的'])
  assert.equal(personas.defaultId, 'a')
  assert.equal(personas.cards.c1, 'b')
  assert.deepEqual((await store.getRegex()).map(script => [script.id, script.findRegex]), [['r1', 'a'], ['r2', 'c'], ['r3', 'e']])
  const globals = await store.getGlobalScripts()
  const texts = await store.getGlobalScriptTexts()
  assert.deepEqual(texts.map((script, i) => [script.name, script.content, globals.helperList[i].on]), [['甲', 'one', true], ['管家', 'two', true], ['新插件', 'three', true]])
  assert.deepEqual(globals.plugins.map(plugin => plugin.name), ['管家', '新插件'])
  assert.deepEqual(Object.keys(globals.scriptPermissions.byPlugin).sort(), ['butler', 'later'])
  assert.deepEqual(await read('plugin-pages.json'), { later: { panel: 'later' }, butler: { panel: '<p>管家</p>' } })
  const settings = await store.getSettings()
  assert.deepEqual([settings.replyLength, settings.globalVars, settings.globalBookIds, settings.presetId], [300, { gold: 3 }, ['bk1'], 'p1'])
  for (const rel of ['cards/c2/card.json', 'chats/t3.json', 'media/t1/b.png', 'cards/c1/sprites/s2.png']) assert.equal(await has(rel), true, `${rel} made since stays`)
  assert.equal(backup.status().state, 'idle', 'the backup window has no import to tell of')
})

test('keys: kept where the address is the same, named where one has to be typed again', async t => {
  const { at, put, store, backup } = await setup(t)
  await backup.exportText(at('snap/a.zip'))
  const list = await store.getProviders()
  await store.saveProviders([{ ...list[0], name: '改名', headers: { 'x-api-key': 'hdr' } }, { ...list[1], name: '本机改' }])
  let report = await backup.restoreText(at('snap/a.zip'))
  let [one, near] = await store.getProviders()
  assert.deepEqual([one.name, one.apiKey, one.headers['x-api-key'], one.headers['x-title'], near.name], ['一号', 'sk-one', 'hdr', 'cica', '本机'])
  assert.equal(report.keyless, undefined)
  await store.saveProviders([{ ...list[0], baseURL: 'https://elsewhere.example/v1' }])
  report = await backup.restoreText(at('snap/a.zip'))
  one = (await store.getProviders())[0]
  assert.deepEqual([one.baseURL, one.apiKey, one.headers['x-api-key']], ['https://one.example/v1', '', undefined], 'a key given to another address is not sent to this one')
  assert.deepEqual(report.keyless, ['一号'])
  await store.saveProviders([])
  report = await backup.restoreText(at('snap/a.zip'))
  assert.deepEqual(report.keyless, ['一号'], 'deleted since: back without its key; the one that never had any is not named')
  await put('providers.json', { providers: [] })
})

test('a chat that cannot be read is named and does not stop the snapshot; a damaged one now comes back', async t => {
  const { at, put, read, backup, root } = await setup(t)
  await put('chats/t2.json', '{"id":"t2","nodes":')
  const made = await backup.exportText(at('snap/a.zip'))
  assert.deepEqual(made.skipped, [{ kind: 'chats', id: 't2', title: '', reason: 'unreadable' }])
  await put('chats/t1.json', '{"broken')
  const report = await backup.restoreText(at('snap/a.zip'))
  assert.deepEqual(report.failed, [])
  assert.equal((await read('chats/t1.json')).nodes.n1.text, '从前')
  assert.equal(await readFile(at('chats/t2.json'), 'utf8'), '{"id":"t2","nodes":', 'left as it was')
  assert.ok((await readdir(path.join(root, 'chats'))).some(name => name.startsWith('t1.json.bad-')), 'the damaged one kept')
  assert.equal((await readdir(path.join(root, 'media', 't1'))).length, 2)
})

test('a deleted card comes back with its words; a chat as it is already is not written again', async t => {
  const { at, read, has, store, backup } = await setup(t)
  await backup.exportText(at('snap/a.zip'))
  const same = await readFile(at('chats/t1.json'))
  await store.deleteCard('c1')
  const report = await backup.restoreText(at('snap/a.zip'))
  assert.deepEqual(report.failed, [])
  const card = await read('cards/c1/card.json')
  assert.deepEqual([card.name, card.hasAvatar, card.coverArt], ['雨宿', false, undefined], 'no picture is promised that is gone')
  assert.deepEqual(await read('cards/c1/source.json'), raw, 'its scripts, which were in the picture, kept beside it')
  assert.equal(await has('cards/c1/avatar.png'), false)
  assert.deepEqual(await readFile(at('chats/t1.json')), same)
  assert.equal(report.kept.chats, 2)
})

test('a chat being written is left alone and said; a backup zip and a snapshot are not taken for each other', async t => {
  const { at, put, read, backup, setBusy } = await setup(t)
  await backup.exportText(at('snap/a.zip'))
  await put('chats/t1.json', CHAT('t1', '新的'))
  setBusy(true)
  const report = await backup.restoreText(at('snap/a.zip'))
  assert.deepEqual(report.failed.map(one => [one.kind, one.what]), [['chats', 't1']])
  assert.equal((await read('chats/t1.json')).nodes.n1.text, '新的')
  const parts = []
  await backup.exportTo(['books'], async buffer => { parts.push(buffer) })
  await writeFile(at('snap/plain.zip'), Buffer.concat(parts))
  await assert.rejects(backup.restoreText(at('snap/plain.zip')), { code: 'NOT_BACKUP' })
})

test('no room or a name taken: nothing half written stays', async t => {
  const { at, put, has, backup } = await setup(t)
  await put('snap', 'a file where the folder should be')
  await assert.rejects(backup.exportText(at('snap/a.zip')))
  assert.equal(await has('snap/a.zip'), false)
})

test('what a plugin keeps in batches: across chats too, the later chats\' with them, and the room the player gave it', async t => {
  const { at, put, backup } = await setup(t)
  const kept = createFrameStorage(at('frame-storage'))
  const write = (chat, key, value) => kept.plugin('butler', chat, { op: 'write', entries: [[key, value]] })
  await write('t1', 'mood', '从前')
  await write('*', 'names', '从前')
  await kept.plugin('butler', '', { op: 'grant', expanded: true }, { admin: true })
  await backup.exportText(at('snap/a.zip'))
  await write('t1', 'mood', '坏了')
  await write('*', 'names', '坏了')
  await put('chats/t3.json', { ...CHAT('t3', '后来的故事'), presetId: null })
  await write('t3', 'mood', '后来的')
  const report = await backup.restoreText(at('snap/a.zip'))
  assert.deepEqual(report.failed, [])
  const all = await kept.plugin('butler', '', { op: 'export' }, { admin: true })
  assert.deepEqual([...all.rows].sort(), [['*', 'names', '从前'], ['t1', 'mood', '从前'], ['t3', 'mood', '后来的']])
  assert.equal(all.expanded, true)
})

test('a text snapshot leaves card files and pictures with their lists, even when an older snapshot holds them', async t => {
  const { at, backup, put } = await setup(t)
  const names = ['files.json', 'files/table.json', 'files/note.txt', 'images.json', 'images/sign.png']
  for (const name of names) await put('cards/c1/' + name, '{}')
  await backup.exportText(at('snap/new.zip'))
  const zip = await openZipFile(at('snap/new.zip'))
  const saved = zip.entries.map(one => one.name)
  await zip.close()
  for (const name of names) assert.ok(!saved.includes('data/cards/c1/' + name), name)
  const old = [
    ['cicatavern-backup.json', json({ format: 'cicatavern-backup', version: 1, text: true })],
    ['data/cards/c1/card.json', json(CARD('c1'))],
    ...names.map(name => ['data/cards/c1/' + name, '{"old":true}']),
  ]
  await put('snap/old.zip', zipEntries(old.map(([name, data]) => ({ name, data: Buffer.from(data) }))))
  const report = await backup.restoreText(at('snap/old.zip'))
  assert.deepEqual(report.failed, [])
  for (const name of names) assert.equal(await readFile(at('cards/c1/' + name), 'utf8'), '{}', name)
})
