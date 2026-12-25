// 改动和回收站 (server/changes.mjs): a change recorded before it is written and taken back around what the player did
// since, a deletion that moves files and brings them back byte for byte, whichever moment the app closed at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cardRaw, pngChunk, writeCardPng } from '../server/cards.mjs'
import { createChanges } from '../server/changes.mjs'
import { createFrameStorage, frameStorageName } from '../server/frame-storage.mjs'
import { createStore } from '../server/store.mjs'
import { card as cardOf } from './sync-helpers.mjs'

const PLUGIN = { kind: 'plugin', id: 'p1', name: '插件甲' }
const OTHER = { kind: 'plugin', id: 'p2', name: '插件乙' }
const picture = shade => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IDAT', Buffer.from([shade])), pngChunk('IEND', Buffer.alloc(0))])
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

/** What a data folder holds: { path: its content's hash }, the records apart. */
async function contents(root, dir = '') {
  const out = {}
  for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name
    if (rel === 'changes') continue
    if (entry.isDirectory()) Object.assign(out, await contents(root, rel))
    else out[rel] = createHash('sha1').update(await readFile(path.join(root, rel))).digest('hex').slice(0, 10)
  }
  return out
}

/** A folder with a card, a preset, a book, personas, all picked by something, and what is kept beside them. */
async function setup(t, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'changes-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const open = (more = {}) => {
    const store = createStore(root)
    const frames = createFrameStorage(path.join(root, 'frame-storage'))
    const beside = key => {
      const [type, id] = key.split(':')
      const owner = type === 'card' ? id : type === 'preset' ? key : ''
      return { files: [path.join(root, 'forge', 'edits', `edit-${type}-${id}.json`), path.join(root, 'asset-cache', id)], ...(owner ? { owner, storage: path.join(root, 'frame-storage', frameStorageName(owner)) } : {}) }
    }
    return { store, frames, changes: createChanges(store, { beside, frames, ...options, ...more }) }
  }
  const { store, frames, changes } = open()
  await store.init()
  await store.saveCard(cardOf('card1', '阿青', { worldbookIds: ['w0', 'book1', 'w2'], book: { name: '自带', entries: [{ uid: '1', keys: ['灯'], content: '灯会' }] } }), writeCardPng(picture(1), { spec: 'chara_card_v3', data: { name: '阿青', extensions: { other: 1 } } }))
  await store.saveCard(cardOf('card2', '白芷', { worldbookIds: ['book1'], hasAvatar: false }))
  await mkdir(path.join(root, 'cards', 'card1', 'sprites'), { recursive: true })
  await writeFile(path.join(root, 'cards', 'card1', 'sprites', '笑.png'), 'smile')
  await store.saveBook({ id: 'book1', name: '江湖', description: '', entries: [{ uid: '1', content: '一' }, { uid: '2', content: '二' }], importedAt: '2026-01-01' })
  await store.savePreset({ id: 'preset1', name: '细写', prompts: [{ id: 'main', name: '主提示', content: '你是叙述者。' }, { id: 'style', name: '文风', content: '写得短。' }], params: { temperature: 1 }, regexScripts: [], importedAt: '2026-01-01' })
  await store.savePresetScripts('preset1', [{ id: 's1', name: '脚本', content: '1' }])
  await store.updateList('persona', () => ({ defaultId: 'a', items: [{ id: 'a', name: '甲' }, { id: 'b', name: '阿青', title: '剑客', description: '佩剑' }, { id: 'c', name: '丙' }], cards: { card1: 'b', card2: 'a' } }))
  await store.updateList('style', () => ({ defaultId: 'x', items: [{ id: 'x', text: '白描' }, { id: 'y', text: '文言' }], cards: { card1: 'y' } }))
  await store.updateRegexSets(() => [{ id: 'r1', name: '一', cardIds: ['card2', 'card1'], scripts: [] }, { id: 'r2', name: '二', cardIds: ['card1'], scripts: [] }])
  await store.saveSettings({ globalBookIds: ['g', 'book1'], presetId: 'preset1', cardPresets: { card1: 'preset1', card2: 'q' } })
  for (const name of ['edit-card-card1', 'edit-preset-preset1', 'edit-book-book1']) {
    await mkdir(path.join(root, 'forge', 'edits'), { recursive: true })
    await writeFile(path.join(root, 'forge', 'edits', `${name}.json`), name)
  }
  await mkdir(path.join(root, 'asset-cache', 'card1'), { recursive: true })
  await writeFile(path.join(root, 'asset-cache', 'card1', 'a.webp'), 'pack')
  for (const owner of ['card1', 'preset:preset1']) await frames.change(owner, [{ key: 'k', value: owner }])
  return { root, store, frames, changes, open }
}
const editPersona = (changes, by, description, id = 'b') => changes.run({ by }, op => op.edit(`persona:${id}`, item => ({ ...item, description })))
const personaNow = async (store, id = 'b') => (await store.getPersonas()).items.find(item => item.id === id)

test('a change is recorded with its writer and taken back; the undoing is a change too, and can be taken back', async t => {
  const { root, store, changes } = await setup(t)
  const before = await contents(root)
  const { value, changeId, change } = await editPersona(changes, PLUGIN, '佩刀')
  assert.equal(value.description, '佩刀')
  assert.deepEqual([change.by, change.items], [PLUGIN, [{ key: 'persona:b', op: 'edit', label: '阿青（剑客）' }]])
  const undone = await changes.undo(changeId)
  assert.deepEqual(await contents(root), before)
  assert.deepEqual((await changes.list()).map(one => [one.id, one.by.kind, Boolean(one.undone)]), [[undone.changeId, 'undo', false], [changeId, 'plugin', true]])
  await assert.rejects(changes.undo(changeId), error => error.apiCode === 'gone')
  await changes.undo(undone.changeId)
  assert.equal((await personaNow(store)).description, '佩刀')
  // Done again, it can be taken back again.
  await changes.undo(changeId)
  assert.deepEqual(await contents(root), before)
  await assert.rejects(changes.undo('nosuch'), error => error.apiCode === 'gone' && error.status === 404)
})

test('nothing changed is no record; what a run throws leaves nothing done', async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  assert.equal((await editPersona(changes, PLUGIN, '佩剑')).changeId, null)
  await assert.rejects(changes.run({ by: PLUGIN }, async op => {
    await op.edit('persona:b', item => ({ ...item, name: '别人' }))
    await op.remove('book:book1')
    throw new Error('坏了')
  }), /坏了/)
  await assert.rejects(changes.run({ by: PLUGIN }, op => op.edit('preset:none', doc => doc)), error => error.apiCode === 'not-found')
  assert.deepEqual(await contents(root), before)
  assert.deepEqual(await changes.list(), [])
})

test('the same one writing on: one record from before the first, unless the player wrote in between', async t => {
  const { store, changes } = await setup(t)
  for (let i = 0; i < 20; i++) await editPersona(changes, PLUGIN, `第 ${i} 稿`)
  assert.equal((await changes.list()).length, 1)
  await changes.undo((await changes.list())[0].id)
  assert.equal((await personaNow(store)).description, '佩剑')
  await editPersona(changes, PLUGIN, '插件一')
  await store.updateList('persona', list => ({ ...list, items: list.items.map(item => (item.id === 'b' ? { ...item, description: '玩家' } : item)) }))
  await editPersona(changes, PLUGIN, '插件二')
  assert.equal((await changes.list({ by: PLUGIN })).filter(one => !one.undone).length, 2)
  // All of it back: the player's text stays, and is said.
  const all = await changes.undoAll(PLUGIN)
  assert.equal((await personaNow(store)).description, '玩家')
  assert.deepEqual(all.left, [{ key: 'persona:b', label: '阿青（剑客）', part: '描述', why: 'changed' }])
  // Another plugin's write is a record of its own.
  await editPersona(changes, PLUGIN, '一')
  await editPersona(changes, OTHER, '二')
  await editPersona(changes, PLUGIN, '三')
  assert.deepEqual((await changes.list()).filter(one => !one.undone && one.by.kind === 'plugin').map(one => one.by.id), ['p1', 'p2', 'p1'])
})

test('changed again by the player: nothing is written until they choose, and both texts are given', async t => {
  const { root, store, changes } = await setup(t)
  const { changeId } = await changes.run({ by: PLUGIN }, op => op.edit('preset:preset1', doc => {
    doc.preset.prompts[0].content = '插件写的'
    doc.preset.prompts[1].content = '插件也改了'
    doc.scripts = []
  }))
  const preset = await store.getPreset('preset1')
  preset.prompts[1].content = '玩家写的'
  preset.prompts.push({ id: 'new', name: '新的', content: '玩家加的' })
  await store.savePreset(preset)
  const before = await contents(root)
  await assert.rejects(changes.undo(changeId), error => {
    assert.deepEqual([error.status, error.apiCode, error.conflicts], [409, 'changed', [{ key: 'preset:preset1', label: '细写', part: '条目「文风」', now: '玩家写的', before: '写得短。' }]])
    return true
  })
  assert.deepEqual(await contents(root), before)
  const { changeId: again, left } = await changes.undo(changeId, { conflicts: 'mine' })
  assert.deepEqual((await store.getPreset('preset1')).prompts.map(p => p.content), ['你是叙述者。', '玩家写的', '玩家加的'])
  assert.deepEqual([left.length, (await store.getPresetScripts('preset1')).length], [1, 1])
  await changes.undo(again)
  await changes.undo(changeId, { conflicts: 'before' })
  assert.deepEqual((await store.getPreset('preset1')).prompts.map(p => p.content), ['你是叙述者。', '写得短。', '玩家加的'])
})

test('made by a plugin: undone it goes to the bin, not away; changed by the player since, they are asked', async t => {
  const { store, changes } = await setup(t)
  const make = id => changes.run({ by: PLUGIN }, async op => {
    await op.create(`book:${id}`, { name: '新书', entries: [] })
    await op.edit('picks', picks => ({ ...picks, globalBookIds: [...picks.globalBookIds, id] }))
  })
  const { changeId } = await make('made')
  await assert.rejects(changes.run({ by: PLUGIN }, op => op.create('book:made', { name: '又一本', entries: [] })), error => error.apiCode === 'taken')
  await changes.undo(changeId)
  await assert.rejects(store.getBook('made'))
  assert.deepEqual((await store.getSettings()).globalBookIds, ['g', 'book1'])
  const [bin] = await changes.trash()
  assert.deepEqual(bin.items, [{ key: 'book:made', label: '新书' }])
  await changes.restore(bin.id)
  assert.equal((await store.getBook('made')).name, '新书')
  const second = await make('made2')
  await store.saveBook({ ...await store.getBook('made2'), name: '玩家改了名' })
  await assert.rejects(changes.undo(second.changeId), error => error.apiCode === 'changed' && error.conflicts[0].whole)
  await changes.undo(second.changeId, { conflicts: 'mine' })
  assert.equal((await store.getBook('made2')).name, '玩家改了名')
})

test('a card\'s own file: its JSON is recorded, the picture only when it changed', async t => {
  const { root, store, changes } = await setup(t)
  const before = await contents(root)
  const { changeId } = await changes.run({ by: PLUGIN }, op => op.edit('card:card1', doc => {
    doc.raw.data.extensions.added = '插件的设置'
    doc.card.description = '改过'
  }, { raw: true }))
  const files = await contents(path.join(root, 'changes', changeId))
  assert.deepEqual(Object.keys(files).sort(), ['before.json', 'change.json'])
  await changes.undo(changeId)
  assert.deepEqual(await contents(root), before)
  const drawn = await changes.run({ by: PLUGIN }, op => op.edit('card:card1', () => {}, { pictures: { 'avatar.png': picture(9) } }))
  assert.deepEqual((await changes.run({ by: PLUGIN }, op => op.read('card:card1', { raw: true }))).value.raw.data.extensions, { other: 1 }, 'the new picture carries the card')
  assert.ok(existsSync(path.join(root, 'changes', drawn.changeId, 'files', 'replaced', 'card-card1', 'avatar.png')))
  await changes.undo(drawn.changeId)
  assert.deepEqual(await contents(root), before)
  // A card without a picture gets one, and loses it again.
  const given = await changes.run({ by: PLUGIN }, op => op.edit('card:card2', () => {}, { pictures: { 'avatar.png': picture(5) } }))
  assert.equal((await store.getCard('card2')).hasAvatar, true)
  await changes.undo(given.changeId)
  assert.deepEqual(await contents(root), before)
})

test('a picture replaced twice, all taken back: the first one stands again', async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  for (const shade of [7, 8]) await changes.run({ by: PLUGIN }, op => op.edit('card:card1', () => {}, { pictures: { 'avatar.png': picture(shade) } }))
  const { undone, left } = await changes.undoAll(PLUGIN)
  assert.deepEqual([undone, left], [2, []])
  assert.deepEqual(await contents(root), before)
})

test('a card made with a file of its own and no picture; undone it is in the bin with both', async t => {
  const { root, store, changes } = await setup(t)
  const before = await contents(root)
  const raw = { spec: 'chara_card_v3', data: { name: '新卡', extensions: { other: 2 } } }
  const { changeId } = await changes.run({ by: PLUGIN }, op => op.create('card:new1', { card: cardOf('new1', '新卡'), raw }))
  assert.deepEqual(JSON.parse(await readFile(store.sourcePath('new1'), 'utf8')), raw)
  await changes.undo(changeId)
  assert.deepEqual(await contents(root), before)
  assert.equal((await changes.trash())[0].items[0].key, 'card:new1')
})

test('a run that deletes one thing and changes another: the other one is asked about like any change', async t => {
  const { root, store, changes } = await setup(t)
  const { changeId } = await changes.run({ by: PLUGIN }, async op => {
    await op.remove('book:book1')
    await op.edit('persona:b', item => ({ ...item, description: '插件写的' }))
  })
  // A mount changed since is not: the book just comes back to where it still can.
  await store.saveCard({ ...await store.getCard('card2'), worldbookIds: ['w9'] })
  await editPersona(changes, OTHER, '玩家写的')
  const now = await contents(root)
  const asked = await changes.undo(changeId).catch(error => error)
  assert.deepEqual([asked.apiCode, asked.conflicts.map(one => one.key)], ['changed', ['persona:b']])
  assert.deepEqual(await contents(root), now)
  const { restored, left } = await changes.undo(changeId, { conflicts: 'mine' })
  assert.deepEqual([restored.map(one => one.key), left.map(one => [one.key, one.why])], [['book:book1'], [['persona:b', 'changed']]])
  assert.equal((await personaNow(store)).description, '玩家写的')
})

test('what was changed is in the bin now: the change is not counted as undone, and can be once it is back', async t => {
  const { store, changes } = await setup(t)
  const { changeId } = await changes.run({ by: PLUGIN }, op => op.edit('book:book1', book => { book.entries[0].content = '插件写的' }))
  const bin = await changes.run({ by: { kind: 'player' } }, op => op.remove('book:book1'))
  await assert.rejects(changes.undo(changeId), error => error.apiCode === 'gone')
  await editPersona(changes, PLUGIN, '改了')
  const all = await changes.undoAll(PLUGIN)
  assert.deepEqual([all.undone, all.left.map(one => one.key)], [1, ['book:book1']])
  await changes.restore(bin.changeId)
  await changes.undo(changeId)
  assert.equal((await store.getBook('book1')).entries[0].content, '一')
})

test('a card made with its own lorebook, and a preset picked at once: undone without a question', async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  const { changeId } = await changes.run({ by: PLUGIN }, async op => {
    await op.edit('picks', picks => ({ ...picks, presetId: 'p9' }))
    await op.create('card:new1', { card: cardOf('new1', '新卡', { worldbookIds: ['b9'] }) })
    await op.create('book:b9', { name: '新书', entries: [] })
    await op.create('preset:p9', { preset: { name: '新预设', prompts: [] }, scripts: [] })
  })
  const { left } = await changes.undo(changeId)
  assert.deepEqual(left, [])
  assert.deepEqual(await contents(root), before)
})

test('a card whose picture and file a plugin changed, and which it then deleted: all taken back', async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  await changes.run({ by: PLUGIN }, op => op.edit('card:card1', doc => { doc.raw.data.extensions.added = 1 }, { raw: true }))
  await changes.run({ by: PLUGIN }, op => op.edit('card:card1', () => {}, { pictures: { 'avatar.png': picture(8) } }))
  await changes.run({ by: PLUGIN }, op => op.remove('card:card1'))
  const { undone, left } = await changes.undoAll(PLUGIN)
  assert.deepEqual([undone, left], [3, []])
  assert.deepEqual(await contents(root), before)
})

const KEYS = ['card:card1', 'preset:preset1', 'book:book1', 'persona:b', 'persona:a', 'style:y']
for (const key of KEYS) {
  test(`deleted and brought back, every file as it was: ${key}`, async t => {
    const { root, store, frames, changes } = await setup(t)
    const before = await contents(root)
    const { changeId } = await changes.run({ by: { kind: 'player' }, what: 'delete' }, op => op.remove(key))
    const after = await contents(root)
    assert.notDeepEqual(after, before)
    const [type, id] = key.split(':')
    assert.equal(Object.keys(after).some(rel => rel.includes(id) && type !== 'persona' && type !== 'style' && !rel.startsWith('chats/')), false, 'nothing of it is left behind')
    assert.equal(JSON.stringify(await store.getSettings()).includes(`"${id}"`), false)
    const owner = type === 'card' ? id : key
    if (type === 'card' || type === 'preset') await frames.change(owner, [{ key: 'late', value: '1' }])
    const [bin] = await changes.trash()
    assert.deepEqual([bin.id, bin.items[0].key], [changeId, key])
    const { changeId: back, restored } = await changes.restore(changeId)
    assert.deepEqual([restored.length, restored[0].key], [1, key])
    assert.deepEqual(await contents(root), before)
    assert.deepEqual(await changes.trash(), [])
    if (type === 'card') assert.deepEqual((await frames.change(owner, [{ key: 'late', value: '1' }])).gone, undefined)
    if (type === 'card') await frames.change(owner, [{ key: 'late', value: null }])
    // The bringing back taken back: in the bin again, and back once more.
    await changes.undo(back)
    assert.deepEqual(await contents(root), after)
    await changes.restore((await changes.trash())[0].id)
    assert.deepEqual(await contents(root), before)
  })
}

test('what was picked instead since stays so; an id taken meanwhile: beside it, as one of its own', async t => {
  const { store, changes } = await setup(t)
  const { changeId } = await changes.run({ by: { kind: 'player' } }, op => op.remove('preset:preset1'))
  await store.updateSettings(current => ({ presetId: 'z', cardPresets: { ...current.cardPresets, card1: 'z' } }))
  await changes.restore(changeId)
  const { presetId, cardPresets } = await store.getSettings()
  assert.deepEqual([presetId, cardPresets], ['z', { card1: 'z', card2: 'q' }])
  const gone = await changes.run({ by: { kind: 'player' } }, op => op.remove('card:card1'))
  await store.saveCard(cardOf('card1', '同步回来的', { hasAvatar: false }))
  const { restored } = await changes.restore(gone.changeId)
  assert.equal(restored[0].copy, true)
  const id = restored[0].key.slice(5)
  assert.deepEqual([(await store.getCard('card1')).name, (await store.getCard(id)).name, (await store.getCard(id)).id], ['同步回来的', '阿青', id])
  assert.equal(existsSync(path.join(store.dirs.cards, id, 'sprites', '笑.png')), true)
})

test('the last persona is not deleted; the default gone, the next one is it, and comes back as it', async t => {
  const { store, changes } = await setup(t)
  const { changeId } = await changes.run({ by: PLUGIN }, op => op.remove('persona:a'))
  assert.equal((await store.getPersonas()).defaultId, 'b')
  await changes.undo(changeId)
  assert.deepEqual([(await store.getPersonas()).defaultId, (await store.getPersonas()).items.map(item => item.id)], ['a', ['a', 'b', 'c']])
  await assert.rejects(changes.run({ by: PLUGIN }, async op => {
    for (const id of ['a', 'b', 'c']) await op.remove(`persona:${id}`)
  }), error => error.apiCode === 'last')
  assert.equal((await store.getPersonas()).items.length, 3)
})

test('everything a plugin did taken back at once, as one record, newest first', async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  await changes.run({ by: PLUGIN }, op => op.create('persona:n', { name: '新人', title: '', description: '' }))
  await changes.run({ by: PLUGIN }, op => op.edit('persona:n', item => ({ ...item, description: '写了' })))
  await changes.run({ by: PLUGIN }, op => op.remove('book:book1'))
  await changes.run({ by: PLUGIN }, op => op.remove('persona:b'))
  await changes.run({ by: PLUGIN }, op => op.edit('picks', picks => ({ ...picks, presetId: '' })))
  await editPersona(changes, OTHER, '乙写的', 'c')
  const kept = (await contents(root))['personas.json']
  const done = await changes.undoAll(PLUGIN)
  assert.deepEqual([done.undone, done.left], [4, []])
  const now = await contents(root)
  assert.deepEqual({ ...now, 'personas.json': '' }, { ...before, 'personas.json': '' })
  assert.match(await readFile(path.join(root, 'personas.json'), 'utf8'), /乙写的/)
  assert.notEqual(now['personas.json'], kept)
  await changes.undo(done.changeId)
  assert.equal((await contents(root))['personas.json'], kept)
  assert.equal((await contents(root))['worldbooks/book1.json'], undefined)
})

/** All a plugin did taken back: its card in the bin, the persona and the other card it changed as they were. */
async function madeAndUndone(changes) {
  await changes.run({ by: PLUGIN }, op => op.create('card:made', { card: cardOf('made', '插件的卡', { hasAvatar: false }) }))
  await changes.run({ by: PLUGIN }, op => op.edit('picks', picks => ({ ...picks, cardPresets: { ...picks.cardPresets, made: 'preset1' }, globalBookIds: ['g'] })))
  await editPersona(changes, PLUGIN, '插件改的')
  await changes.run({ by: PLUGIN }, op => op.edit('card:card2', doc => { doc.card.description = '插件改的卡' }))
  return changes.undoAll(PLUGIN)
}
const cardNow = async (store, id) => (await store.getCard(id)).description ?? ''

test('全部撤销, then its card alone taken out of the bin: the rest stays taken back, and can still be done again', async t => {
  const { store, changes } = await setup(t)
  const plain = await cardNow(store, 'card2')
  const { changeId } = await madeAndUndone(changes)
  const back = await changes.restore(changeId)
  assert.deepEqual([back.restored.map(one => one.label), back.left], [['插件的卡'], []])
  assert.equal((await store.getCard('made')).name, '插件的卡')
  assert.deepEqual([(await personaNow(store)).description, await cardNow(store, 'card2')], ['佩剑', plain])
  // What picked for the card is back with it; what else the plugin picked is not.
  const { cardPresets, globalBookIds } = await store.getSettings()
  assert.deepEqual([cardPresets.made, globalBookIds], ['preset1', ['g', 'book1']])
  assert.deepEqual(await changes.trash(), [])
  assert.deepEqual((await changes.list({ by: PLUGIN })).map(one => Boolean(one.undone)), [true, true, true, true])
  // 重做 what is left of it.
  await changes.undo(changeId)
  assert.deepEqual([(await personaNow(store)).description, await cardNow(store, 'card2'), (await store.getSettings()).globalBookIds], ['插件改的', '插件改的卡', ['g']])
  assert.deepEqual((await changes.list({ by: PLUGIN })).map(one => Boolean(one.undone)), [false, false, false, false])
  // Taken back first, 重做 does all of it.
  const other = await setup(t)
  const all = await madeAndUndone(other.changes)
  await other.changes.undo(all.changeId)
  assert.deepEqual([(await personaNow(other.store)).description, await cardNow(other.store, 'card2'), (await other.store.getCard('made')).name], ['插件改的', '插件改的卡', '插件的卡'])
})

test('a lorebook a card mounts and a preset it uses, deleted before the card and back before it: the card has them again', async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  const gone = []
  for (const key of ['book:book1', 'preset:preset1', 'persona:b', 'card:card1']) gone.push((await changes.run({ by: { kind: 'player' } }, op => op.remove(key))).changeId)
  for (const id of gone) assert.deepEqual((await changes.restore(id)).left, [])
  assert.deepEqual(await contents(root), before)
})

test('a card that had no SillyTavern JSON has none again once a script\'s write to it is undone', async t => {
  const { root, store, changes } = await setup(t)
  for (const id of ['card1', 'card2']) {
    if (id === 'card1') await writeFile(store.avatarPath(id), picture(1))
    const before = await contents(root)
    const { changeId } = await changes.run({ by: PLUGIN }, op => op.edit(`card:${id}`, doc => {
      doc.raw = { spec: 'chara_card_v3', data: { character_version: '9.9', extensions: { tavern_helper: { variables: { x: 1 } } } } }
    }, { raw: true }))
    assert.equal((await cardRaw(store, await store.getCard(id))).data.character_version, '9.9')
    await changes.undo(changeId)
    assert.equal(await cardRaw(store, await store.getCard(id)), null)
    assert.deepEqual(await contents(root), before, id)
  }
})

test('a card a plugin made and later gave another picture: all taken back, whatever else its record holds', async t => {
  let clock = Date.parse('2026-12-25T00:00:00Z')
  const { root, changes } = await setup(t, { now: () => clock })
  const before = await contents(root)
  const raw = { spec: 'chara_card_v3', data: { name: '新卡', extensions: {} } }
  // With a lorebook of its own, or its picture set much later: the picture is a record of its own.
  for (const [book, later] of [[true, 0], [false, 11 * 60 * 1000]]) {
    await editPersona(changes, PLUGIN, '插件改的')
    await changes.run({ by: PLUGIN }, async op => {
      if (book) await op.create('book:b9', { name: '新书', entries: [] })
      await op.create('card:new1', { card: cardOf('new1', '新卡', { worldbookIds: book ? ['b9'] : [] }), raw }, { pictures: { 'avatar.png': writeCardPng(picture(5), raw) } })
    })
    clock += later
    await changes.run({ by: PLUGIN }, op => op.edit('card:new1', () => {}, { pictures: { 'avatar.png': picture(6) } }))
    const { undone, left } = await changes.undoAll(PLUGIN)
    assert.deepEqual([undone, left], [3, []])
    assert.deepEqual(await contents(root), before)
    clock += 60 * 60 * 1000
  }
})

test('a card made without a file of its own, its picture set much later: all taken back, not said to be changed since', async t => {
  let clock = Date.parse('2026-12-25T00:00:00Z')
  const { root, changes } = await setup(t, { now: () => clock })
  const before = await contents(root)
  const make = () => changes.run({ by: PLUGIN }, op => op.create('card:new1', { card: cardOf('new1', '新卡', { hasAvatar: false }) }))
  const paint = () => changes.run({ by: PLUGIN }, op => op.edit('card:new1', () => {}, { pictures: { 'avatar.png': picture(6) } }))
  await make()
  clock += 11 * 60 * 1000
  await paint()
  assert.deepEqual((await changes.undoAll(PLUGIN)).left, [])
  assert.deepEqual(await contents(root), before)
  // Changed by someone else since, it is.
  await make()
  await changes.run({ by: OTHER }, op => op.edit('card:new1', doc => { doc.card.description = '别人写的' }))
  clock += 11 * 60 * 1000
  await paint()
  assert.deepEqual((await changes.undoAll(PLUGIN)).left.map(one => [one.key, one.why]), [['card:new1', 'changed']])
})

test('a card, then the persona and the style it had, deleted, and back in any order: it has them again', async t => {
  const { root, store, changes } = await setup(t)
  const before = await contents(root)
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]
  for (const order of orders) {
    const gone = []
    for (const key of ['card:card1', 'persona:b', 'style:y']) gone.push((await changes.run({ by: { kind: 'player' } }, op => op.remove(key))).changeId)
    for (const n of order) assert.deepEqual((await changes.restore(gone[n])).left, [])
    assert.deepEqual(await contents(root), before, order.join())
  }
  // Another one picked for the card meanwhile stays.
  const gone = []
  for (const key of ['card:card1', 'persona:b']) gone.push((await changes.run({ by: { kind: 'player' } }, op => op.remove(key))).changeId)
  await changes.restore(gone[0])
  await changes.run({ by: { kind: 'player' } }, op => op.edit('picks', picks => ({ ...picks, personaCards: { ...picks.personaCards, card1: 'c' } })))
  await changes.restore(gone[1])
  assert.deepEqual((await store.getPersonas()).cards, { card1: 'c', card2: 'a' })
})

test('a lorebook restored out of 全部撤销 while its card is in the bin: the card has it when it comes back, whatever else was undone', async t => {
  for (const more of [false, true]) {
    const { store, changes } = await setup(t)
    await changes.run({ by: PLUGIN }, op => op.create('book:nb', { name: '新书', entries: [] }))
    await changes.run({ by: PLUGIN }, op => op.edit('card:card2', doc => { doc.card.worldbookIds.push('nb') }))
    if (more) await editPersona(changes, PLUGIN, '插件改的')
    const all = await changes.undoAll(PLUGIN)
    const gone = await changes.run({ by: { kind: 'player' } }, op => op.remove('card:card2'))
    await changes.restore(all.changeId)
    await changes.restore(gone.changeId)
    assert.deepEqual((await store.getCard('card2')).worldbookIds, ['book1', 'nb'], String(more))
    assert.equal((await personaNow(store)).description, '佩剑')
  }
})

test('the SillyTavern JSON a plugin gave a card that had none goes too when the plugin also deleted the card', async t => {
  const told = []
  const { root, store, changes } = await setup(t, { after: async (key, { raw }) => { told.push([key, raw]) } })
  await writeFile(store.avatarPath('card1'), picture(1))
  const before = await contents(root)
  for (const id of ['card1', 'card2']) {
    await changes.run({ by: PLUGIN }, op => op.edit(`card:${id}`, doc => { doc.raw = { data: { name: 'r', extensions: { v: 1 } } } }, { raw: true }))
    await changes.run({ by: PLUGIN }, op => op.remove(`card:${id}`))
    told.length = 0
    const { undone, left } = await changes.undoAll(PLUGIN)
    assert.deepEqual([undone, left], [2, []])
    assert.equal(await cardRaw(store, await store.getCard(id)), null)
    assert.deepEqual(await contents(root), before, id)
    assert.deepEqual(told.find(([key]) => key === `card:${id}`), [`card:${id}`, null])
  }
})

// ─── The app closed in the middle ───────────────────────────────────

test('closed at any moment of several deleted things coming back: each is back or still in the bin', async t => {
  const keys = ['book:book1', 'persona:b', 'card:card1', 'preset:preset1']
  const removed = async (changes, together) => {
    if (together) return changes.run({ by: PLUGIN }, async op => { for (const key of keys) await op.remove(key) })
    for (const key of keys) await changes.run({ by: PLUGIN }, op => op.remove(key))
  }
  for (const together of [false, true]) {
    let n = 1
    for (; ; n++) {
      let deleted = false
      const killed = await killedAt(t, n, async changes => {
        await removed(changes, together)
        deleted = true
        return changes.undoAll(PLUGIN)
      })
      if (!killed) break
      if (!deleted) continue
      const { root, changes, before, step } = killed
      for (const bin of await changes.trash()) assert.deepEqual((await changes.restore(bin.id)).left, [])
      assert.deepEqual(await contents(root), before, `closed at: ${step} (${n}, ${together})`)
      assert.deepEqual(await changes.trash(), [])
    }
    assert.ok(n > 10)
  }
})

test('closed while two cards 全部撤销 put in the bin are coming back out of it: neither is lost', async t => {
  for (let n = 1; ; n++) {
    let binned = false
    const killed = await killedAt(t, n, async changes => {
      for (const id of ['new1', 'new2']) await changes.run({ by: PLUGIN }, op => op.create(`card:${id}`, { card: cardOf(id, id, { hasAvatar: false }) }))
      await editPersona(changes, PLUGIN, '插件改的')
      const { changeId } = await changes.undoAll(PLUGIN)
      binned = true
      return changes.restore(changeId)
    })
    if (!killed) return assert.ok(n > 10)
    if (!binned) continue
    const { store, changes, step } = killed
    for (const bin of await changes.trash()) await changes.restore(bin.id)
    for (const id of ['new1', 'new2']) assert.equal((await store.getCard(id)).name, id, step)
    assert.equal((await personaNow(store)).description, '佩剑', step)
  }
})

test('closed at any moment of 还原 after 全部撤销: the card is back or still in the bin, the rest stays taken back', async t => {
  let n = 1
  for (; ; n++) {
    const killed = await killedAt(t, n, async changes => changes.restore((await madeAndUndone(changes)).changeId))
    if (!killed) break
    const { store, changes, step } = killed
    // Before the undoing was through, it is another matter.
    if (!(await changes.list({ by: PLUGIN })).every(one => one.undone) || (await changes.list()).length < 5) continue
    const bin = await changes.trash()
    if (bin.length) await changes.restore(bin[0].id)
    assert.deepEqual([(await personaNow(store)).description, (await store.getSettings()).cardPresets.made, (await store.getSettings()).globalBookIds], ['佩剑', 'preset1', ['g', 'book1']], step)
    const rest = (await changes.list()).find(one => one.by.kind === 'undo' && !one.undone && one.items.some(item => item.key === 'persona:b'))
    await changes.undo(rest.id)
    assert.equal((await personaNow(store)).description, '插件改的', step)
  }
  assert.ok(n > 12)
})

test('closed in the middle of taking back a mixed record: the picture it replaced is back too', async t => {
  for (let n = 1; ; n++) {
    let redone
    const killed = await killedAt(t, n, async changes => {
      await changes.run({ by: PLUGIN }, op => op.remove('persona:c'))
      await changes.run({ by: PLUGIN }, op => op.edit('card:card1', doc => { doc.raw.data.extensions.added = 1 }, { raw: true, pictures: { 'avatar.png': picture(9) } }))
      redone = await changes.undo((await changes.undoAll(PLUGIN)).changeId)
      return changes.undo(redone.changeId)
    })
    if (!killed) return assert.ok(n > 12)
    if (!redone) continue
    const { root, changes, before, step } = killed
    const record = await changes.get(redone.changeId)
    if (!record.undone) await changes.undo(record.id)
    assert.deepEqual(await contents(root), before, step)
  }
})

/** `work` with everything stopping dead at its n-th step, then the folder opened as after a restart. → null once it has no such step. */
async function killedAt(t, n, work) {
  const place = await setup(t)
  const before = await contents(place.root)
  let count = 0
  let ended = false
  const at = []
  const { changes } = place.open({ step: name => (at.push(name), ++count === n ? new Promise(() => {}) : undefined) })
  work(changes).finally(() => { ended = true })
  while (!ended && count < n) await wait(2)
  if (ended && count < n) return null
  await wait(5)
  const next = place.open()
  await next.changes.recover()
  return { ...place, ...next, before, step: at.at(-1) }
}

for (const key of ['card:card1', 'preset:preset1', 'book:book1', 'persona:b']) {
  test(`closed at any moment of a deletion, it is whole in one place: ${key}`, async t => {
    let n = 1
    for (; ; n++) {
      const killed = await killedAt(t, n, changes => changes.run({ by: { kind: 'player' } }, op => op.remove(key)))
      if (!killed) break
      const { root, changes, before, step } = killed
      const bin = await changes.trash()
      if (bin.length) await changes.restore(bin[0].id)
      assert.deepEqual(await contents(root), before, `closed at: ${step}`)
      assert.deepEqual((await readdir(path.join(root, 'changes'))).filter(name => name.startsWith('.')), [])
    }
    assert.ok(n > 3)
  })
  test(`closed at any moment of bringing it back: ${key}`, async t => {
    let n = 1
    for (; ; n++) {
      let first
      const killed = await killedAt(t, n, async changes => {
        first = await changes.run({ by: { kind: 'player' } }, op => op.remove(key))
        return changes.restore(first.changeId)
      })
      if (!killed) break
      const { root, changes, before, step } = killed
      const bin = await changes.trash()
      assert.ok(bin.length <= 1)
      if (bin.length) await changes.restore(bin[0].id)
      assert.deepEqual(await contents(root), before, `closed at: ${step} (${n})`)
    }
    assert.ok(n > 6)
  })
}

test('closed after the record and before the write: the undo changes nothing, going on from it is right too', async t => {
  const killed = await killedAt(t, 1, changes => editPersona(changes, PLUGIN, '佩刀'))
  const { root, changes, before, store } = killed
  assert.deepEqual(await contents(root), before)
  await changes.undo((await changes.list())[0].id)
  assert.deepEqual(await contents(root), before)
  // In a write that goes on from another: what stands is the first one's, and it goes back to before both.
  const second = await killedAt(t, 3, async all => {
    await editPersona(all, PLUGIN, '一')
    await editPersona(all, PLUGIN, '二')
  })
  assert.equal((await personaNow(second.store)).description, '一')
  await editPersona(second.changes, PLUGIN, '三')
  assert.equal((await second.changes.list()).length, 1)
  await second.changes.undo((await second.changes.list())[0].id)
  assert.deepEqual(await contents(second.root), second.before)
  assert.equal((await personaNow(store)).description, '佩剑')
})

test('a process that dies in a deletion, for real', async t => {
  const { root, open } = await setup(t)
  const before = await contents(root)
  const url = name => JSON.stringify(new URL(`../server/${name}`, import.meta.url).href)
  const code = `const { createStore } = await import(${url('store.mjs')}); const { createChanges } = await import(${url('changes.mjs')})
    const changes = createChanges(createStore(${JSON.stringify(root)}), { step: name => { if (name === 'moved') process.kill(process.pid, 'SIGKILL') } })
    await changes.run({ by: { kind: 'player' } }, op => op.remove('preset:preset1'))`
  await new Promise(resolve => spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'ignore' }).on('exit', resolve))
  assert.equal(existsSync(path.join(root, 'presets', 'preset1.json')), false)
  const { changes } = open()
  await changes.recover()
  await changes.restore((await changes.trash())[0].id)
  assert.deepEqual(await contents(root), before)
})

// ─── Files that cannot be moved, or written ─────────────────────────

test('a file held open by another program: the card still goes, whole, and comes back', { skip: process.platform !== 'win32' }, async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  // Node opens a file for sharing, but a folder with a file open in it cannot be renamed.
  const held = await open(path.join(root, 'cards', 'card1', 'sprites', '笑.png'), 'r')
  const { changeId } = await changes.run({ by: { kind: 'player' } }, op => op.remove('card:card1'))
  await held.close()
  assert.equal(existsSync(path.join(root, 'cards', 'card1', 'card.json')), false)
  assert.equal(await readFile(path.join(root, 'changes', changeId, 'files', 'cards', 'card1', 'sprites', '笑.png'), 'utf8'), 'smile')
  await changes.restore(changeId)
  assert.deepEqual(await contents(root), before)
})

test('a file another program will not let go of (locked): nothing is deleted, nothing half done', { skip: process.platform !== 'win32' }, async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  const file = path.join(root, 'cards', 'card1', 'card.json')
  const lock = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${file}', 'Open', 'Read', 'Read'); Write-Output held; Start-Sleep 60`])
  t.after(() => lock.kill())
  await new Promise(resolve => lock.stdout.once('data', resolve))
  await assert.rejects(changes.run({ by: { kind: 'player' } }, op => op.remove('card:card1')), error => error.apiCode === 'busy')
  assert.deepEqual(await contents(root), before)
  assert.deepEqual([await changes.list(), await changes.trash()], [[], []])
  lock.kill()
  await new Promise(resolve => lock.once('exit', resolve))
  await changes.run({ by: { kind: 'player' } }, op => op.remove('card:card1'))
  assert.equal((await changes.trash()).length, 1)
})

test('a write that fails half-way is taken back: every file as it was, and no record', async t => {
  for (const failing of ['updateList', 'updateRegexSets', 'saveBook']) {
    const { root, open } = await setup(t)
    const before = await contents(root)
    const { store, changes } = open()
    store[failing] = async () => { throw new Error('磁盘满了') }
    await assert.rejects(changes.run({ by: PLUGIN }, async op => {
      await op.remove('card:card1')
      await op.remove('preset:preset1')
      await op.edit('book:book1', book => ({ ...book, name: '改名' }))
    }), /磁盘满了/)
    assert.deepEqual(await contents(root), before, failing)
    assert.deepEqual(await changes.list(), [])
  }
})

test('failed at any step of deleting the default persona, or of bringing it back: the default and every card\'s own are as they were', async t => {
  for (const restoring of [false, true]) {
    let n = 1
    for (; ; n++) {
      const { root, changes, open } = await setup(t)
      const bin = restoring ? (await changes.run({ by: { kind: 'player' } }, op => op.remove('persona:a'))).changeId : ''
      const before = await contents(root)
      let count = 0
      const { changes: failing } = open({ step: name => { if (++count === n) throw new Error(name) } })
      const failed = await (restoring ? failing.restore(bin) : failing.run({ by: PLUGIN }, op => op.remove('persona:a'))).then(() => null, error => error)
      if (!failed) break
      assert.deepEqual(await contents(root), before, failed.message)
    }
    assert.ok(n > 3)
  }
})

test('the player saves while a change is being made: the change goes on what they saved', async t => {
  const { store, changes } = await setup(t)
  await changes.run({ by: PLUGIN }, async op => {
    await op.edit('book:book1', book => { book.entries[0].content = '插件' })
    const book = await store.getBook('book1')
    book.entries[1].content = '玩家'
    await store.saveBook(book)
  })
  assert.deepEqual((await store.getBook('book1')).entries.map(entry => entry.content), ['插件', '玩家'])
})

test('a card edited, then its own file asked for in the same run: the player\'s save in between stays', async t => {
  const { store, changes } = await setup(t)
  await changes.run({ by: PLUGIN }, async op => {
    await op.edit('card:card1', doc => { doc.card.description = '插件' })
    const card = await store.getCard('card1')
    await store.saveCard({ ...card, scenario: '玩家' })
    await op.edit('card:card1', doc => { doc.raw.data.extensions.added = 1 }, { raw: true })
  })
  const card = await store.getCard('card1')
  assert.deepEqual([card.description, card.scenario, card.hasAvatar], ['插件', '玩家', true])
})

test('what a script leaves out or gets wrong is kept as the lists keep it, and undone without a question', async t => {
  const { root, changes } = await setup(t)
  const before = await contents(root)
  const { changeId } = await changes.run({ by: PLUGIN }, async op => {
    await op.create('persona:n', { name: ' 新人 ' })
    await op.edit('persona:c', item => ({ ...item, name: '丙'.repeat(100), extra: 1 }))
    await op.edit('picks', picks => ({ ...picks, personaCards: { ...picks.personaCards, card1: 'n', card9: 'nobody' }, globalBookIds: [...picks.globalBookIds, 'g', '../x'] }))
  })
  await changes.undo(changeId)
  assert.deepEqual(await contents(root), before)
})

// ─── Keeping ────────────────────────────────────────────────────────

test('kept 30 days, 500 a source; the bin by its days alone; emptied for good', async t => {
  let clock = Date.parse('2026-03-01')
  const { root, changes } = await setup(t, { now: () => clock })
  const bin = await changes.run({ by: { kind: 'player' } }, op => op.remove('card:card1'))
  const first = await editPersona(changes, OTHER, '乙')
  for (let i = 0; i < 6; i++) {
    clock += 11 * 60 * 1000
    await editPersona(changes, PLUGIN, `${i}`)
  }
  assert.equal((await changes.list({ by: PLUGIN })).length, 6, 'eleven minutes apart: each its own')
  await changes.prune()
  assert.equal((await changes.list()).length, 8)
  clock += 29 * 24 * 60 * 60 * 1000
  await editPersona(changes, PLUGIN, '新')
  await changes.prune()
  assert.equal((await changes.list()).length, 9)
  clock += 1.5 * 24 * 60 * 60 * 1000
  await changes.prune()
  assert.deepEqual([(await changes.list()).length, (await changes.trash()).length], [1, 0])
  for (const { changeId } of [bin, first]) assert.equal(existsSync(path.join(root, 'changes', changeId)), false)
  const again = await changes.run({ by: { kind: 'player' } }, op => op.remove('book:book1'))
  await changes.purge(again.changeId)
  assert.deepEqual(await changes.trash(), [])
  await assert.rejects(changes.restore(again.changeId), error => error.apiCode === 'gone')
})

test('a big card brought back from the bin takes no room from the changes', async t => {
  const { root, changes } = await setup(t)
  const { changeId } = await editPersona(changes, PLUGIN, '改了')
  const big = await open(path.join(root, 'cards', 'card1', 'sprites', '大.png'), 'w')
  await big.truncate(201 * 1024 * 1024)
  await big.close()
  const bin = await changes.run({ by: { kind: 'player' } }, op => op.remove('card:card1'))
  await changes.restore(bin.changeId)
  await changes.prune()
  assert.equal((await changes.list({ by: PLUGIN }))[0]?.id, changeId)
})
