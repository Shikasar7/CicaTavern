// What plugins, cards, presets and global scripts write of the library (server/library-writes.mjs): each function answers
// as Tavern Helper's does, each write is in 改动和回收站 and taken back file by file, and the open chat follows at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PNG, card as cardOf, instance } from './sync-helpers.mjs'
import { rawOfPicture, writeCardPng } from '../server/cards.mjs'
import { createChanges } from '../server/changes.mjs'
import { createLibraryWrites } from '../server/library-writes.mjs'
import { createStore } from '../server/store.mjs'

const presetFile = (name, style = '写得简短。') => ({
  name,
  prompts: [
    { identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' },
    { identifier: 'worldInfoBefore', name: 'World Info (before)', marker: true },
    { identifier: 'charDescription', name: 'Char Description', marker: true },
    { identifier: 'personaDescription', name: 'Persona Description', role: 'user', marker: true },
    { identifier: 'chatHistory', name: 'Chat History', marker: true },
    { identifier: 'style', name: '文风', role: 'system', content: style },
  ],
  prompt_order: [{ character_id: 100001, order: ['main', 'style', 'worldInfoBefore', 'charDescription', 'personaDescription', 'chatHistory'].map(identifier => ({ identifier, enabled: true })) }],
  extensions: { regex_scripts: [{ id: 'r1', scriptName: '去星号', findRegex: '/\\*/g', replaceString: '', placement: [2] }], tavern_helper: { scripts: [{ type: 'script', id: 's1', name: '面板', content: 'console.log(1)', enabled: true }], variables: {} } },
})
const upload = (json, filename) => ({ method: 'POST', body: { filename, data: Buffer.from(Buffer.isBuffer(json) ? json : JSON.stringify(json)).toString('base64') } })
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const rawCard = () => ({
  spec: 'chara_card_v3', spec_version: '3.0',
  data: {
    name: '阿青', description: '剑客', first_mes: '雨停了。', alternate_greetings: ['雪停了。'], creator: '作者', creator_notes: '说明', character_version: '1.0', tags: ['武侠'],
    extensions: { other: { a: 1 }, fav: true, regex_scripts: [{ id: 'c1', scriptName: '卡的', findRegex: 'x', replaceString: 'y', placement: [2], substituteRegex: 1 }], tavern_helper: { scripts: [script('旧脚本', 'console.log(1)')], variables: { 数: 1 } } },
  },
})

/** A place with a card (a picture, a mounted lorebook), a preset, a chat, and the ways a frame's calls come in. */
async function tavern(t) {
  const app = await instance(t)
  const { ok, call } = app
  const card = await ok('/api/cards/import', upload(writeCardPng(PNG, rawCard()), 'c.png'))
  const preset = await ok('/api/presets/import', upload(presetFile('细写'), 'p.json'))
  const book = await ok('/api/worldbooks/import', upload({ name: '江湖', entries: { 0: { uid: 0, key: ['灯'], content: '常驻的设定', constant: true } } }, 'w.json'))
  await ok('/api/settings', { method: 'PUT', body: { presetId: preset.id } })
  await ok(`/api/cards/${card.id}/worldbooks`, { method: 'PUT', body: { ids: [book.id] } })
  const chat = await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const body = (what, args, more) => ({ method: 'POST', body: { owner: card.id, chatId: chat.id, what, args, ...more } })
  const write = (what, args = [], more = {}) => ok('/api/library-writes', body(what, args, more))
  const refused = async (what, args = [], more = {}) => {
    const { status, body: { code } } = await call('/api/library-writes', body(what, args, more))
    assert.ok(status >= 400, `${what} was let through`)
    return code
  }
  const query = (what, args, more) => `/api/library-reads?${new URLSearchParams({ owner: card.id, chatId: chat.id, what, args: JSON.stringify(args), ...more })}`
  const get = async (what, args = [], more = {}) => (await ok(query(what, args, more))).value
  const saved = () => app.read(`chats/${chat.id}.json`)
  const undo = (changeId, more = {}) => ok(`/api/changes/${changeId}/undo`, { method: 'POST', body: { chatId: chat.id, ...more } })
  /** Every file of the library, by its content: records, chats, logs and what is made again by itself apart. */
  const library = async () => {
    const out = {}
    for (const rel of await readdir(app.dataRoot, { recursive: true })) {
      const name = rel.split(path.sep).join('/')
      if (!/^(cards|presets|preset-scripts|worldbooks|books)\/|^(personas|settings|regex-sets)\.json$/.test(name)) continue
      const data = await readFile(app.file(name)).catch(() => null)
      if (data) out[name] = createHash('sha1').update(data).digest('hex').slice(0, 10)
    }
    return out
  }
  return { ...app, card, preset, book, chat, write, refused, get, query, saved, undo, library }
}

test('presets by name, as Tavern Helper answers: made, replaced, renamed, deleted, switched to', async t => {
  const { write, refused, get, saved, preset, ok, read } = await tavern(t)
  assert.equal((await write('createPreset', ['细写'])).value, false, 'the name is taken')
  assert.equal((await write('createPreset', ['基础预设'])).value, false, 'so is a built-in one\'s')
  const made = await write('createPreset', ['空的'])
  assert.equal(made.value, true)
  assert.deepEqual(made.change.items.map(item => [item.op, item.label]), [['create', '空的']])
  // Without one given: the places of the story, the card, the player and the lorebooks are all there.
  const places = ['world_info_before', 'persona_description', 'char_description', 'char_personality', 'scenario', 'world_info_after', 'dialogue_examples', 'chat_history']
  assert.deepEqual((await get('getPreset', ['空的'])).prompts.map(p => p.id), places)
  assert.equal(made.change.items[0].key, `preset:${(await get('presets.list')).find(one => one.name === '空的').id}`)

  // A copy of another whole: its entries, regex and scripts.
  const whole = await get('getPreset', ['细写'])
  assert.deepEqual([whole.extensions.regex_scripts[0].script_name, whole.extensions.tavern_helper.scripts[0].name], ['去星号', '面板'])
  assert.equal((await write('createPreset', ['抄本', whole])).value, true)
  const copy = await get('getPreset', ['抄本'])
  assert.deepEqual([copy.prompts, copy.settings, copy.extensions.regex_scripts, copy.extensions.tavern_helper.scripts.map(s => s.content)], [whole.prompts, whole.settings, whole.extensions.regex_scripts, ['console.log(1)']])
  // Nothing it was not told: the length shown for a preset that sets none is not its own.
  const kept = await read(`presets/${(await get('presets.list')).find(one => one.name === '抄本').id}.json`)
  assert.equal(kept.params.maxTokens, null)

  // Read and put back: no change, no record.
  assert.deepEqual([(await write('replacePreset', ['抄本', copy])).changeId, (await write('createOrReplacePreset', ['抄本', copy])).value], [null, false])
  // Another entry with the same id is one of its own; the scripts and regex follow what is given.
  const next = structuredClone(copy)
  next.prompts.splice(2, 0, { ...next.prompts.find(p => p.id === 'style'), name: '又一条', content: '再加一条。' })
  next.prompts_unused = [{ id: 'later', name: '备用', role: 'user', content: '先放着', enabled: true, position: { type: 'relative' } }]
  Object.assign(next.settings, { temperature: 0.5, reasoning_effort: 'high', request_thoughts: true })
  next.extensions = { mine: { 设置: 1 }, regex_scripts: [{ ...copy.extensions.regex_scripts[0], enabled: false }], tavern_helper: { scripts: [script('新的', '2')], variables: {} } }
  assert.equal((await write('replacePreset', ['抄本', next])).value, null)
  const after = await get('getPreset', ['抄本'])
  assert.deepEqual([after.prompts[2], after.prompts.at(-1)].map(p => [p.name, p.enabled]), [['又一条', true], ['备用', false]])
  assert.deepEqual([after.settings.temperature, after.settings.reasoning_effort, after.settings.request_thoughts], [0.5, 'high', true])
  assert.deepEqual([after.extensions.mine, after.extensions.regex_scripts.map(r => r.enabled), after.extensions.tavern_helper.scripts.map(s => s.name)], [{ 设置: 1 }, [false], ['新的']])

  assert.equal(await refused('replacePreset', ['没有的', copy]), 'not-found')
  assert.equal(await refused('replacePreset', ['抄本', {}]), 'invalid')
  assert.equal(await refused('replacePreset', ['视觉小说预设', copy]), 'builtin')

  // 改名: the same preset, the chat still on it. A name taken changes nothing.
  assert.equal((await write('renamePreset', ['细写', '抄本'])).value, false)
  assert.equal((await write('renamePreset', ['没有的', '别的'])).value, false)
  const renamed = await write('renamePreset', ['细写', '细写二'])
  assert.deepEqual([renamed.value, renamed.chat.presetName, (await saved()).presetId], [true, '细写二', preset.id])

  assert.equal((await write('loadPreset', ['没有的'])).value, false)
  const loaded = await write('loadPreset', ['抄本'])
  assert.deepEqual([loaded.value, loaded.changeId, loaded.chat.presetName], [true, null, '抄本'])
  assert.match((await saved()).systemPrompt, /再加一条/)
  assert.equal((await write('loadPreset', ['基础预设'])).chat.presetId, 'basic')
  assert.equal(await refused('replacePreset', ['in_use', copy]), 'builtin')
  // A copy made of the built-in one has the places too.
  assert.equal((await write('createPreset', ['像自带的', await get('getPreset', ['in_use'])])).value, true)
  const like = (await get('getPreset', ['像自带的'])).prompts.map(p => p.id)
  for (const id of places) assert.ok(like.includes(id), id)

  for (const name of ['没有的', '基础预设', 'in_use']) assert.equal((await write('deletePreset', [name])).value, false, name)
  assert.equal((await write('deletePreset', ['像自带的'])).value, true)
  assert.equal((await ok('/api/trash'))[0].items[0].label, '像自带的')
})

test('the regex of a preset: a chat\'s own switch does not go into the preset with a write of something else; one written there does', async t => {
  const { ok, chat, preset, card } = await tavern(t)
  const url = `/api/chats/${chat.id}/th-preset`
  const inUse = async () => (await ok(url)).inUse
  const off = async () => (await ok(`/api/presets/${preset.id}/export`)).preset.regexScripts[0].disabled
  const put = th => ok(url, { method: 'PUT', body: { name: 'in_use', preset: th, by: card.id } })
  const [one] = (await inUse()).extensions.regex_scripts
  const inChat = enabled => ok(`/api/chats/${chat.id}/regexes`, { method: 'POST', body: { action: 'replace', option: { type: 'preset' }, list: [{ ...one, enabled }] } })
  await inChat(false)
  const held = await inUse()
  assert.equal(held.extensions.regex_scripts[0].enabled, false)
  await inChat(true)
  await inUse()
  // Read while the chat had it off, written back later for an entry's sake.
  held.prompts.find(p => p.id === 'style').content = '另一句'
  assert.equal((await put(held)).changed, true)
  assert.equal(await off(), false)
  for (const enabled of [false, true, false]) {
    const th = await inUse()
    th.extensions.regex_scripts[0].enabled = enabled
    await put(th)
    assert.equal(await off(), !enabled)
  }
})

test('presets by id, CicaTavern\'s way: what each answers and refuses', async t => {
  const { write, refused, get, preset, chat, ok } = await tavern(t)
  const { value: made, changeId } = await write('presets.create', ['我的', { prompts: [{ id: 'a', name: '甲', content: '甲的话', enabled: true }, { id: 'chatHistory' }] }])
  assert.equal(made.name, '我的')
  assert.ok(changeId)
  assert.equal(await refused('presets.create', ['我的']), 'taken')
  assert.equal(await refused('presets.create', ['']), 'invalid')
  assert.deepEqual((await get('presets.get', [made.id])).prompts.map(p => p.id), ['a', 'chat_history'], 'what was given, no more')
  // A part of it: the rest stays.
  await write('presets.update', [made.id, { settings: { temperature: 0.3 } }])
  assert.deepEqual([(await get('presets.get', [made.id])).settings.temperature, (await get('presets.get', [made.id])).prompts.length], [0.3, 2])
  assert.deepEqual((await write('presets.rename', [made.id, '我的二'])).value, { id: made.id, name: '我的二' })
  assert.equal(await refused('presets.rename', [made.id, '细写']), 'taken')
  assert.equal((await write('presets.use', [made.id])).chat.presetId, made.id)
  assert.equal(await refused('presets.use', [made.id], { chatId: '' }), 'no-chat')
  for (const [what, args, code] of [['presets.update', ['basic', {}], 'builtin'], ['presets.remove', ['vn'], 'builtin'], ['presets.remove', ['nope'], 'not-found'], ['presets.use', ['nope'], 'not-found'], ['presets.update', ['../x', {}], 'invalid'], ['nothing', [], 'invalid'], ['toString', [], 'invalid']]) assert.equal(await refused(what, args), code, what)
  assert.deepEqual((await get('presets.list')).map(one => [one.name, one.builtin, one.inUse]).sort(), [['基础预设', true, false], ['我的二', false, true], ['细写', false, false], ['视觉小说预设', true, false]].sort())
  // The one in use deleted: the chat goes over to the built-in one, and back with it.
  const gone = await write('presets.remove', [made.id])
  assert.equal(gone.chat.presetId, 'basic')
  const back = await ok(`/api/changes/${gone.changeId}/undo`, { method: 'POST', body: { chatId: chat.id } })
  assert.deepEqual([back.chat.presetId, back.chat.presetName], [made.id, '我的二'])
  // Undone again, and once more.
  assert.equal((await ok(`/api/changes/${back.changeId}/undo`, { method: 'POST', body: { chatId: chat.id } })).chat.presetId, 'basic')
  assert.ok(preset.id)
})

test('personas: by name or id as Tavern Helper has them, the open chat\'s is told anew at once', async t => {
  const { write, refused, get, saved, card, ok, undo } = await tavern(t)
  assert.equal((await write('createPersona', ['小雨', { description: '常客', title: '店里', is_default: true, connections: [{ type: 'character', id: card.id }], avatar: 'x.png', lorebook: '无' }])).value, true)
  assert.equal((await write('createPersona', ['小雨'])).value, false)
  assert.equal((await write('createPersona', ['current'])).value, false)
  const rain = await get('getPersona', ['小雨'])
  assert.deepEqual(rain, { avatar_id: rain.avatar_id, avatar: rain.avatar_id, name: '小雨', title: '店里', description: '常客', position: 0, depth: 2, role: 0, lorebook: '', connections: [{ type: 'character', id: card.id }], is_default: true })
  assert.equal((await get('personas.get', [rain.avatar_id])).isDefault, true)

  // The chat plays someone else until told; then the persona is the player there, name and all.
  const used = await write('personas.use', [rain.avatar_id])
  assert.deepEqual([used.changeId, used.chat.names.user], [null, '小雨'])
  assert.equal((await get('getPersona', ['current'])).name, '小雨')
  assert.equal((await get('getPersona', ['user'])).name, '小雨', 'as this app called the current one')
  const told = await write('replacePersona', ['current', { name: '大雨', description: '撑伞的人' }])
  assert.equal(told.chat.names.user, '大雨')
  assert.match((await saved()).systemPrompt, /撑伞的人/)
  assert.deepEqual([(await get('getPersona', ['大雨'])).title, (await get('getPersona', ['大雨'])).is_default], ['店里', true], 'what it left out stays')
  assert.equal((await undo(told.changeId)).chat.names.user, '小雨')

  assert.equal(await refused('replacePersona', ['没有的人', {}]), 'not-found')
  assert.equal((await write('createOrReplacePersona', ['小雨', { description: '改了' }])).value, false)
  assert.equal((await write('createOrReplacePersona', ['新人', { description: '新来的' }])).value, true)
  const other = (await write('personas.create', [{ name: '小雨', description: '同名的' }])).value
  assert.equal(await refused('replacePersona', ['小雨', {}]), 'not-found', 'two of that name')
  assert.equal(await refused('createOrReplacePersona', ['小雨', {}]), 'not-found')
  await write('personas.update', [other.id, { name: '小雪' }])
  assert.equal(await refused('personas.create', [{ description: '没名字' }]), 'invalid')

  // Deleted while played: the next default is, in the chat too; undone, all of it is back.
  const gone = await write('deletePersona', ['current'])
  assert.notEqual(gone.chat.names.user, '小雨')
  assert.notEqual((await ok('/api/personas')).defaultId, rain.avatar_id)
  const back = await undo(gone.changeId)
  assert.equal(back.chat.names.user, '小雨')
  const list = await ok('/api/personas')
  assert.deepEqual([list.defaultId, list.cards[card.id], (await saved()).personaId], [rain.avatar_id, rain.avatar_id, rain.avatar_id])
  assert.equal((await write('personas.setDefault', [other.id])).value.id, other.id)
  assert.equal((await ok('/api/personas')).defaultId, other.id)
  for (const item of (await ok('/api/personas')).items.slice(1)) await write('personas.remove', [item.id])
  const [last] = (await ok('/api/personas')).items
  assert.deepEqual([(await write('deletePersona', [last.id])).value, await refused('personas.remove', [last.id])], [false, 'last'])
})

test('all a script did taken back, then what it had made brought back from the bin: the chat uses its preset again, the player stays who they were', async t => {
  const { ok, card, preset, chat, saved, write } = await tavern(t)
  await write('createCharacter', ['它的卡', { description: '新来的' }])
  const was = (await saved()).names.user
  await write('replacePersona', ['current', { name: '大雨', description: '撑伞的人' }])
  const { value: { id } } = await write('presets.create', ['它的预设', { prompts: [] }])
  await write('presets.use', [id])
  const done = await ok('/api/changes/undo-all', { method: 'POST', body: { by: `card:${card.id}`, chatId: chat.id } })
  assert.deepEqual([(await saved()).presetId, (await saved()).names.user], [preset.id, was])
  const [entry] = await ok('/api/trash')
  assert.equal(entry.id, done.changeId)
  await ok(`/api/trash/${entry.id}/restore`, { method: 'POST', body: { chatId: chat.id } })
  assert.equal((await saved()).names.user, was, 'the persona stays as it was')
  assert.equal((await saved()).presetId, id, 'the preset is back too, and what used it')
  assert.deepEqual((await ok('/api/cards')).map(one => one.name).sort(), [card.name, '它的卡'].sort())
})

test('current in 直连对话 is the card its chats have, though no list has it; written it is not', async t => {
  const { ok, get, refused } = await tavern(t)
  const { id } = await ok('/api/chats', { method: 'POST', body: { cardId: 'direct' } })
  assert.equal((await get('getCharacter', ['current'], { chatId: id })).name, '助手')
  assert.equal(await refused('replaceCharacter', ['current', { description: '改了' }], { chatId: id }), 'not-found')
})

test('cards: Tavern Helper\'s whole shape read, and only what is given replaced', async t => {
  const { write, refused, get, card, ok, read, file, chat, undo, saved, has, library } = await tavern(t)
  const before = await library()
  const shape = await get('getCharacter', ['current'])
  assert.deepEqual([shape.version, shape.creator, shape.creator_notes, shape.description, shape.first_messages, shape.worldbook], ['1.0', '作者', '说明', '剑客', ['雨停了。', '雪停了。'], '江湖'])
  assert.deepEqual([Object.keys(shape.extensions).sort(), shape.extensions.regex_scripts[0].script_name, shape.extensions.tavern_helper.variables], [['other', 'regex_scripts', 'tavern_helper'], '卡的', { 数: 1 }])
  for (const name of [card.id, '阿青', '阿青.png', 'current']) assert.equal((await write('replaceCharacter', [name, shape])).changeId, null, `${name}: as it was read, nothing changes`)
  assert.deepEqual(await library(), before)

  // A description alone: the chat follows, the rest and the picture's own JSON stay.
  const told = await write('replaceCharacter', ['阿青', { description: '刀客', name: '别的名字' }])
  assert.match((await saved()).systemPrompt, /刀客/)
  assert.equal(told.chat.id, chat.id)
  const now = await get('characters.get', [card.id])
  assert.deepEqual({ ...now, worldbook_ids: undefined }, { ...shape, description: '刀客', worldbook_ids: undefined })
  await undo(told.changeId)
  assert.match((await saved()).systemPrompt, /剑客/)
  assert.deepEqual(await library(), before)

  // Its version, extensions, scripts and picture: in the card's file, run and exported from now on, all of it taken back.
  const picture = `data:image/png;base64,${writeCardPng(PNG, { data: { name: '不是它' } }).toString('base64')}`
  const all = await write('replaceCharacter', ['current', { version: '2.0', avatar: picture, extensions: { mine: [1], other: { a: 2 }, tavern_helper: { scripts: [script('新脚本', "eventOn('x', () => {})")] } } }])
  const kept = await read(`cards/${card.id}/card.json`)
  assert.deepEqual([kept.helperList.map(item => item.name), kept.regexScripts[0].substituteRegex], [['新脚本'], 1])
  const raw = rawOfPicture(await readFile(file(`cards/${card.id}/avatar.png`)))
  assert.deepEqual([raw.data.character_version, raw.data.extensions.mine, raw.data.extensions.other, raw.data.extensions.fav, raw.data.extensions.tavern_helper.variables, raw.data.name], ['2.0', [1], { a: 2 }, true, { 数: 1 }, '阿青'])
  assert.equal((await ok(`/api/cards/${card.id}/sillytavern`)).data.extensions.tavern_helper.scripts[0].name, '新脚本')
  await undo(all.changeId)
  const { [`cards/${card.id}/hook-scripts.json`]: _a, ...files } = await library()
  const { [`cards/${card.id}/hook-scripts.json`]: _b, ...were } = before
  assert.deepEqual(files, were)

  // The notes and openings are in no chat's prefix.
  assert.equal((await write('characters.update', [card.id, { creator_notes: '新说明', first_messages: ['一', '二', '三'] }])).chat, undefined)
  assert.deepEqual((await get('getCharacter', ['阿青'])).first_messages, ['一', '二', '三'])
  assert.equal((await write('characters.update', [card.id, { name: '阿碧' }])).value.name, '阿碧')

  assert.equal(await refused('replaceCharacter', ['没有的', {}]), 'not-found')
  assert.equal(await refused('characters.update', [card.id, { avatar: 'data:image/jpeg;base64,AA==' }]), 'invalid')
  assert.equal(await refused('replaceCharacter', ['current', { description: 'x', worldbook: '没有的书' }]), 'not-found')
  assert.notEqual((await get('getCharacter', ['current'])).description, 'x', 'and nothing of it is done')

  // Deleted, its chats stay whatever is asked; back whole.
  assert.equal((await write('deleteCharacter', ['没有的'])).value, false)
  const had = await library()
  const gone = await write('deleteCharacter', ['current', { delete_chats: true }])
  assert.deepEqual([gone.value, await has(`chats/${chat.id}.json`), await has(`cards/${card.id}/card.json`)], [true, true, false])
  await undo(gone.changeId)
  assert.deepEqual(await library(), had)
})

test('a new card with everything Tavern Helper gives it, and a copy of one there is', async t => {
  const { write, refused, get, ok, file, card } = await tavern(t)
  await write('books.create', ['剑谱', [{ name: '起手', content: '拔剑', strategy: { type: 'constant' } }]])
  const picture = `data:image/png;base64,${PNG.toString('base64')}`
  assert.equal((await write('createCharacter', ['白芷.png', { avatar: picture, version: '3', description: '药师', first_messages: ['你来了。', '又是你。'], worldbook: '剑谱', extensions: { regex_scripts: [{ id: 'z', script_name: '正则', enabled: true, find_regex: 'a', replace_string: 'b', trim_strings: [], source: { ai_output: true }, destination: { display: true, prompt: false } }], tavern_helper: { scripts: [script('面板', 'console.log(3)')], variables: {} } } }])).value, true)
  for (const name of ['白芷', '白芷.png', 'current']) assert.equal((await write('createCharacter', [name])).value, false, name)
  const made = await get('getCharacter', ['白芷'])
  assert.deepEqual([made.name, made.version, made.description, made.first_messages, made.worldbook, made.extensions.regex_scripts[0].destination, made.extensions.tavern_helper.scripts[0].name], ['白芷', '3', '药师', ['你来了。', '又是你。'], '剑谱', { display: true, prompt: false }, '面板'])
  assert.equal(rawOfPicture(await readFile(file(`cards/${made.id}/avatar.png`))).data.name, '白芷')
  const played = await ok('/api/chats', { method: 'POST', body: { cardId: made.id } })
  assert.equal(played.path[0].text, '你来了。')
  // As a clone tool does it.
  assert.equal((await write('createCharacter', ['阿青二', await get('getCharacter', ['阿青'])])).value, true)
  const twin = await get('getCharacter', ['阿青二'])
  const first = await get('getCharacter', ['阿青'])
  assert.deepEqual({ ...twin, id: 0, avatar: 0, name: 0 }, { ...first, id: 0, avatar: 0, name: 0 })
  assert.equal((await write('createOrReplaceCharacter', ['阿青二', { description: '改' }])).value, false)
  assert.equal((await write('createOrReplaceCharacter', ['全新', { description: '改' }])).value, true)
  assert.equal(await refused('characters.create', [{}]), 'invalid')
  const { value, changeId } = await write('characters.create', [{ name: '全新' }])
  assert.equal(value.name, '全新', 'cards of one name are nothing new here')
  await ok(`/api/changes/${changeId}/undo`, { method: 'POST', body: { owner: card.id } })
  assert.equal(await refused('characters.update', [value.id, {}]), 'not-found')
})

test('a card made and then edited, its texts, its own file and its picture: one record, taken back whole; one the player edited is asked about', async t => {
  const { write, ok, call, refused } = await tavern(t)
  const { value, changeId } = await write('characters.create', [{ name: '新卡' }])
  for (const change of [{ description: '改一' }, { extensions: { mine: 1 } }, { description: '改二' }, { avatar: `data:image/png;base64,${PNG.toString('base64')}` }, { description: '改三' }]) assert.equal((await write('characters.update', [value.id, change])).changeId, changeId, JSON.stringify(change).slice(0, 40))
  await ok(`/api/changes/${changeId}/undo`, { method: 'POST', body: {} })
  assert.equal(await refused('characters.update', [value.id, {}]), 'not-found')
  const second = await write('characters.create', [{ name: '又一张' }])
  await ok(`/api/cards/${second.value.id}/worldbooks`, { method: 'PUT', body: { ids: [(await ok('/api/worldbooks'))[0].id] } })
  assert.notEqual((await write('characters.update', [second.value.id, { creator_notes: '说明' }])).changeId, second.changeId)
  assert.equal((await call(`/api/changes/${second.changeId}/undo`, { method: 'POST', body: {} })).status, 409)
})

const reads = text => (text.match(/秘籍里的话/g) ?? []).length

test('a lorebook a script made in the chat goes into the library when it is bound, and the chat reads it once', async t => {
  const { write, refused, get, chat, card, book, ok, saved, undo } = await tavern(t)
  const frame = body => ok(`/api/chats/${chat.id}/worldbook`, { method: 'PUT', body })
  const makeBook = async name => {
    assert.equal((await frame({ action: 'create', name })).created, true)
    await frame({ action: 'replace', name, entries: [{ name: '条', content: '秘籍里的话', strategy: { type: 'constant' } }] })
  }
  await makeBook('秘籍')
  assert.equal(reads((await saved()).systemPrompt), 1)
  const inLibrary = async name => (await get('books.list')).filter(one => one.name === name)
  assert.deepEqual(await inLibrary('秘籍'), [])

  // On another card: a copy; the chat keeps its own.
  await write('createCharacter', ['徒弟', { worldbook: '秘籍' }])
  const [copy] = await inLibrary('秘籍')
  assert.equal((await get('books.get', [copy.id])).entries[0].content, '秘籍里的话')
  assert.deepEqual([(await get('getCharacter', ['徒弟'])).worldbook, (await saved()).chatBooks.length], ['秘籍', 1])
  // The same again: the one that is there.
  await write('createCharacter', ['徒弟二', { worldbook: '秘籍' }])
  assert.equal((await inLibrary('秘籍')).length, 1)

  // Unknown names: nothing is changed.
  assert.equal(await refused('rebindGlobalWorldbooks', [['秘籍', '没有的']]), 'not-found')
  assert.equal((await saved()).chatBooks.length, 1)
  const bound = await write('rebindGlobalWorldbooks', [['秘籍', '江湖']])
  assert.deepEqual([bound.value, (await ok('/api/settings')).globalBookIds], [null, [copy.id, book.id]])
  assert.deepEqual([reads((await saved()).systemPrompt), (await saved()).chatBooks], [1, []])
  // Taken back: global no more, and the chat has its own again.
  await undo(bound.changeId)
  assert.deepEqual([(await ok('/api/settings')).globalBookIds, reads((await saved()).systemPrompt), (await saved()).chatBooks.map(one => one.name)], [[], 1, ['秘籍']])

  await makeBook('残卷')
  const mounted = await write('rebindCharWorldbooks', ['current', { primary: '残卷', additional: ['江湖', '残卷'] }])
  const [torn, ...more] = await inLibrary('残卷')
  assert.deepEqual(more, [], 'named twice, one book')
  assert.deepEqual((await get('characters.get', [card.id])).worldbook_ids, [torn.id, book.id])
  assert.equal(reads((await saved()).systemPrompt), 2, 'each once')
  // One side alone (setCurrentCharLorebooks): the other stays; both off are off.
  const mounts = async () => (await get('characters.get', [card.id])).worldbook_ids
  await write('rebindCharWorldbooks', ['current', { primary: '江湖' }])
  assert.deepEqual(await mounts(), [book.id])
  await write('rebindCharWorldbooks', ['current', { additional: ['残卷'] }])
  assert.deepEqual(await mounts(), [book.id, torn.id])
  await write('rebindCharWorldbooks', ['current', { primary: '残卷', additional: ['江湖'] }])
  await write('rebindCharWorldbooks', ['current', { additional: [] }])
  assert.deepEqual(await mounts(), [torn.id])
  await write('rebindCharWorldbooks', ['current', { primary: null }])
  assert.deepEqual(await mounts(), [])
  assert.equal(reads((await saved()).systemPrompt), 1)
  assert.equal((await ok(`/api/changes/${mounted.changeId}/undo`, { method: 'POST', body: { chatId: chat.id, conflicts: 'mine' } })).undone, 1)

  // The chat's own is deleted first, then the library's; the card's own is the card's.
  assert.equal((await write('deleteWorldbook', ['秘籍'])).changeId, null)
  assert.equal((await inLibrary('秘籍')).length, 1)
  const gone = await write('deleteWorldbook', ['秘籍'])
  assert.deepEqual([gone.value, (await get('getCharacter', ['徒弟'])).worldbook, (await write('deleteWorldbook', ['秘籍'])).value], [true, null, false])
  await undo(gone.changeId)
  assert.equal((await get('getCharacter', ['徒弟'])).worldbook, '秘籍')
})

test('lorebooks by id, the one in a card itself by card-<id>', async t => {
  const { write, refused, get, card, book, ok, saved } = await tavern(t)
  const { value } = await write('books.create', ['新书', [{ name: '一', content: '甲' }, { name: '二', content: '乙' }]])
  assert.deepEqual((await get('books.get', [value.id])).entries.map(e => [e.uid, e.name]), [[0, '一'], [1, '二']])
  assert.equal(await refused('books.create', ['新书']), 'taken')
  const { entries } = await get('books.get', [book.id])
  entries[0].content = '改过的设定'
  assert.match((await write('books.replace', [book.id, entries])).chat.id, /./)
  assert.match((await saved()).systemPrompt, /改过的设定/)
  assert.deepEqual((await write('books.setGlobal', [[value.id]])).value, { ids: [value.id] })
  assert.equal((await get('books.list')).find(one => one.id === value.id).global, true)
  assert.deepEqual((await write('books.setCard', [card.id, []])).value, { cardId: card.id, ids: [] })
  assert.doesNotMatch((await saved()).systemPrompt, /改过的设定/)
  assert.equal(await refused('books.setCard', [card.id, ['nope']]), 'not-found')
  assert.equal(await refused('books.setGlobal', [[value.id, 'nope']]), 'not-found')
  // One id by itself is that one book; what is no list at all is refused, and nothing is taken off for it.
  assert.deepEqual((await write('books.setGlobal', [value.id])).value, { ids: [value.id] })
  for (const none of [{}, 7, true]) assert.equal(await refused('books.setGlobal', [none]), 'invalid')
  assert.equal((await get('books.list')).find(one => one.id === value.id).global, true)
  assert.deepEqual((await write('books.setGlobal', [null])).value, { ids: [] })
  await write('books.setGlobal', [[value.id]])
  assert.equal(await refused('books.replace', [value.id, 'x']), 'invalid')
  await write('books.replace', [`card-${card.id}`, [{ name: '自带', content: '卡里的话', strategy: { type: 'constant' } }]])
  assert.match((await saved()).systemPrompt, /卡里的话/)
  assert.equal((await get('books.get', [`card-${card.id}`])).entries[0].content, '卡里的话')
  assert.equal(await refused('books.remove', [`card-${card.id}`]), 'invalid')
  assert.equal((await ok('/api/worldbooks')).length, 2)
  await write('books.remove', [value.id])
  assert.deepEqual((await ok('/api/settings')).globalBookIds, [])
})

test('importRaw…: into the library, one of the same name replaced and taken back', async t => {
  const { write, refused, get, card, preset, ok, undo, library, file, chat } = await tavern(t)
  const before = await library()
  const json = presetFile('文件里的名字', '新的文风。')
  const replaced = await write('importRawPreset', ['细写', JSON.stringify(json)])
  assert.match((await get('getPreset', ['细写'])).prompts.find(p => p.id === 'style').content, /新的文风/)
  assert.equal((await get('presets.list')).find(one => one.name === '细写').id, preset.id)
  await undo(replaced.changeId)
  assert.deepEqual(await library(), before)
  assert.equal((await write('importRawPreset', ['另一份', JSON.stringify(json)])).value, true)
  for (const bad of ['不是 JSON', '{"a":1}']) assert.equal((await write('importRawPreset', ['坏的', bad])).value, false)

  const world = await write('importRawWorldbook', ['江湖', JSON.stringify({ entries: { 5: { uid: 5, comment: '新', content: '新的设定', constant: true } } })])
  assert.deepEqual([world.value, (await get('books.list')).length], [true, 1])
  await undo(world.changeId)
  assert.equal((await write('importRawWorldbook', ['海外', JSON.stringify({ entries: {} })])).value, true)
  assert.equal((await write('importRawWorldbook', ['坏的', '{}'])).value, false)

  const next = rawCard()
  Object.assign(next.data, { description: '剑圣', character_version: '9' })
  const png = writeCardPng(PNG, next).toString('base64')
  const again = await write('importRawCharacter', ['阿青.png', png])
  assert.deepEqual([again.value.file_name, (await get('getCharacter', ['current'])).description, (await get('characters.get', [card.id])).worldbook_ids.length], [card.id, '剑圣', 1])
  assert.equal(rawOfPicture(await readFile(file(`cards/${card.id}/avatar.png`))).data.character_version, '9')
  await undo(again.changeId)
  assert.equal((await get('getCharacter', ['current'])).version, '1.0')
  next.data.name = '远客'
  const fresh = await write('importRawCharacter', ['远客', Buffer.from(JSON.stringify(next)).toString('base64')])
  assert.equal((await get('characters.get', [fresh.value.file_name])).name, '远客')
  assert.equal(await refused('importRawCharacter', ['坏的', Buffer.from('x').toString('base64')]), 'invalid')

  // This app's own export, its picture and version with it.
  const own = await ok(`/api/cards/${card.id}/export`)
  await write('characters.update', [card.id, { description: '后来的', version: '7' }])
  await write('importRawCharacter', ['阿青', Buffer.from(JSON.stringify(own)).toString('base64')])
  assert.deepEqual([(await get('getCharacter', ['current'])).version, (await get('getCharacter', ['current'])).description], ['1.0', '剑客'])

  const { text } = await ok(`/api/chats/${chat.id}/sillytavern`)
  const { value } = await write('importRawChat', ['旧档', text])
  assert.equal((await ok(`/api/chats/${value.chatId}`)).cardId, card.id)
  assert.equal(await refused('importRawChat', ['旧档', text], { chatId: '' }), 'no-chat')
  assert.equal(await refused('importRawChat', ['旧档', 'x']), 'invalid')
})

test('SillyTavern\'s own preset file: read, saved back with no change, an entry changed, taken back', async t => {
  const { write, refused, get, preset, ok, read, undo, library, saved } = await tavern(t)
  // What SillyTavern's file has no words for: the player's own switches.
  await ok(`/api/presets/${preset.id}`, { method: 'PUT', body: { quick: ['style'], postMode: 'prefix', uses: { compact: ['style'] }, reasoningTags: ['dream'], effort: 'high' } })
  const kept = await read(`presets/${preset.id}.json`)
  const before = await library()
  const st = await get('getCompletionPresetByName', ['细写'])
  assert.deepEqual(st.prompt_order, [{ character_id: 100001, order: ['main', 'style', 'worldInfoBefore', 'charDescription', 'personaDescription', 'chatHistory'].map(identifier => ({ identifier, enabled: true })) }])
  assert.deepEqual(st.prompts.map(p => [p.identifier, p.marker, p.content]).slice(0, 3), [['main', false, '你是叙述者。'], ['style', false, '写得简短。'], ['worldInfoBefore', true, undefined]])
  assert.deepEqual([st.extensions.regex_scripts[0].findRegex, st.extensions.tavern_helper.scripts[0].name, st.reasoning_effort, 'temperature' in st], ['/\\*/g', '面板', 'high', false], 'a setting it does not have is not made up')
  assert.deepEqual(await get('getCompletionPresetByName', ['in_use']), st)
  // As it was read: nothing changed, nothing recorded.
  assert.deepEqual([(await write('savePreset', ['细写', st])).changeId, await library()], [null, before])

  // What scripts do: an entry's text, another put in, one switched off, a setting, a field of their own.
  const next = structuredClone(st)
  next.prompts.find(p => p.identifier === 'style').content = '多写景。'
  next.prompts.push({ identifier: 'mine', name: '我的', role: 'user', content: '别忘了伞。', injection_position: 1, injection_depth: 2 }, { identifier: 'aside', name: '没排进去', content: '放着' })
  next.prompt_order[0].order.splice(1, 0, { identifier: 'mine', enabled: true })
  next.prompt_order[0].order.find(one => one.identifier === 'personaDescription').enabled = false
  next.temperature = 0.7
  next.extensions.helperTool = { on: true }
  const done = await write('savePreset', ['细写', next])
  assert.deepEqual([done.value, done.change.items.map(item => [item.op, item.label])], [true, [['edit', '细写']]])
  const after = await get('getCompletionPresetByName', ['细写'])
  assert.deepEqual(after.prompt_order[0].order.map(one => [one.identifier, one.enabled]), [['main', true], ['mine', true], ['style', true], ['worldInfoBefore', true], ['charDescription', true], ['personaDescription', false], ['chatHistory', true], ['aside', false]])
  assert.deepEqual([after.prompts.find(p => p.identifier === 'style').content, after.prompts.find(p => p.identifier === 'mine').injection_depth, after.temperature, after.extensions.helperTool], ['多写景。', 2, 0.7, { on: true }])
  const now = await read(`presets/${preset.id}.json`)
  for (const key of ['id', 'name', 'quick', 'postMode', 'uses', 'reasoningTags', 'effort', 'formats', 'regexScripts', 'helperList', 'importedAt']) assert.deepEqual(now[key], kept[key], key)
  assert.match((await saved()).systemPrompt, /别忘了伞/, 'the open chat follows')

  // An entry left out goes, with what named it; settings and extensions it does not name stay.
  const { extensions: _extensions, temperature: _temperature, reasoning_effort: _effort, ...less } = structuredClone(after)
  less.prompts = less.prompts.filter(p => p.identifier !== 'style')
  less.prompt_order[0].order = less.prompt_order[0].order.filter(one => one.identifier !== 'style')
  await write('savePreset', ['细写', less])
  const short = await read(`presets/${preset.id}.json`)
  assert.deepEqual([short.prompts.some(p => p.id === 'style'), short.quick, short.uses, short.params.temperature, short.effort, short.regexScripts.length, short.extensions], [false, [], undefined, 0.7, 'high', 1, { helperTool: { on: true } }])
  // The edits of a moment are one record: taken back whole.
  await undo((await write('savePreset', ['细写', next])).changeId)
  assert.deepEqual(await library(), before)

  // A new one, and this chat over to it as SillyTavern does; taken back, the chat has the one it had.
  const made = await write('savePreset', ['新的', st, { select: true }])
  assert.deepEqual([made.change.items.map(item => [item.op, item.label]), made.chat.presetName], [[['create', '新的']], '新的'])
  assert.deepEqual((await get('getCompletionPresetByName', ['新的'])).extensions, st.extensions)
  await undo(made.changeId)
  assert.equal((await saved()).presetId, preset.id)

  assert.equal(await refused('savePreset', ['基础预设', st]), 'builtin')
  assert.equal(await refused('savePreset', ['', st]), 'invalid')
  assert.equal(await refused('savePreset', ['细写', { temperature: 1 }]), 'invalid')
  assert.equal(await refused('savePreset', ['细写', { prompts: [{ name: '没有编号', content: 'x' }] }]), 'invalid')
  const own = await get('getCompletionPresetByName', ['基础预设'])
  assert.ok(own.prompts.some(p => p.identifier === 'chatHistory' && p.marker))
  assert.deepEqual((await write('savePreset', ['抄自带的', own])).value, true)
})

test('SillyTavern\'s lorebook file: the library\'s, the card\'s own and one of the chat\'s, read, changed, saved', async t => {
  const { write, refused, get, card, book, ok, read, undo, library, saved, chat } = await tavern(t)
  // An entry with fields only SillyTavern has, in a list whose order is not its numbers'.
  const file = { entries: { 7: { uid: 7, key: ['甲'], content: '甲文', order: 100, constant: true, sticky: 3, displayIndex: 9 }, 2: { uid: 2, key: ['乙'], content: '乙文', order: 100, constant: true, group: '组', displayIndex: 1 } } }
  await write('importRawWorldbook', ['江湖', JSON.stringify(file)])
  await ok(`/api/worldbooks/${book.id}`, { method: 'PUT', body: { arrange: ['7', '2'] } })
  const before = await library()
  const was = await read(`worldbooks/${book.id}.json`)
  const st = await get('loadWorldInfo', ['江湖'])
  assert.deepEqual([st.entries[7].sticky, st.entries[2].group, st.entries[7].content], [3, '组', '甲文'])
  assert.deepEqual([(await write('saveWorldInfo', ['江湖', st])).changeId, await library()], [null, before], 'as it was read: no change')
  st.entries[2].content = '乙文改了'
  st.entries[8] = { uid: 8, key: ['丙'], keysecondary: [], comment: '新条目', content: '丙文', order: 100, position: 0, disable: false }
  const done = await write('saveWorldInfo', ['江湖', st])
  assert.deepEqual(done.change.items.map(item => [item.op, item.label]), [['edit', '江湖']])
  const now = await read(`worldbooks/${book.id}.json`)
  assert.deepEqual(now.entries.map(e => [e.uid, e.content]), [['7', '甲文'], ['2', '乙文改了'], ['8', '丙文']], 'the list keeps its order')
  assert.deepEqual([now.entries[0], now.entries[1].extra], [was.entries[0], was.entries[1].extra], 'the rest of them as it was')
  assert.match((await saved()).systemPrompt, /乙文改了/)
  const { 7: _gone, ...left } = (await get('loadWorldInfo', ['江湖'])).entries
  const { changeId } = await write('saveWorldInfo', ['江湖', { entries: left }])
  assert.deepEqual(Object.keys((await get('loadWorldInfo', ['江湖'])).entries), ['2', '8'])
  await undo(changeId)
  assert.deepEqual(await library(), before)

  assert.equal(await get('loadWorldInfo', ['没有的']), null)
  const fresh = await write('saveWorldInfo', ['新书', { entries: { 0: { uid: 0, key: ['灯'], content: '灯亮着。' } } }])
  assert.deepEqual(fresh.change.items.map(item => [item.op, item.label]), [['create', '新书']])
  assert.equal(await refused('saveWorldInfo', ['新书', { 条目: [] }]), 'invalid')

  // The card's own: in the card, not a second book of its name.
  await write('books.replace', [`card-${card.id}`, [{ name: '客栈', content: '客栈在渡口。', strategy: { type: 'constant' } }]])
  const { name: own } = await get('books.get', [`card-${card.id}`])
  const mine = await get('loadWorldInfo', [own])
  mine.entries[0].content = '客栈搬了。'
  const changed = await write('saveWorldInfo', [own, mine])
  assert.deepEqual([changed.change.items[0].key, (await ok('/api/worldbooks')).length], [`card:${card.id}`, 2])
  assert.equal((await get('loadWorldInfo', [own])).entries[0].content, '客栈搬了。')
  assert.match((await saved()).systemPrompt, /客栈搬了/)
  await undo(changed.changeId)
  assert.equal(await get('loadWorldInfo', [own]), null, 'as before the book was put in it, a moment ago')

  // One a script made in this chat: the chat's, as its other changes are, and none in the library.
  const frame = body => ok(`/api/chats/${chat.id}/worldbook`, { method: 'PUT', body })
  await frame({ action: 'create', name: '记忆' })
  assert.deepEqual(await get('loadWorldInfo', ['记忆']), { name: '记忆', entries: {} })
  const noted = await write('saveWorldInfo', ['记忆', { entries: { 0: { uid: 0, content: '她记得那把伞。', constant: true, order: 100, position: 0 } } }])
  assert.deepEqual([noted.changeId, noted.rebuilt, (await ok('/api/worldbooks')).length], [null, true, 2])
  assert.match((await saved()).systemPrompt, /她记得那把伞/)
  assert.equal((await frame({ action: 'get', name: '记忆' })).entries[0].content, '她记得那把伞。')
  assert.equal((await get('loadWorldInfo', ['记忆'])).entries[0].content, '她记得那把伞。')
})

test('a lorebook saved back by SillyTavern\'s function: the very one it was read from, no entry of it lost, the cache kept', async t => {
  const { write, get, ok, read } = await tavern(t)
  // A name as its file has it (an import keeps two spaces; a new book here has one), and one longer than a new one's may be.
  for (const name of ['江湖  志', '很长的名字'.repeat(25)]) {
    await ok('/api/worldbooks/import', upload({ name, entries: { 0: { uid: 0, key: ['灯'], content: '旧的' } } }, 'w.json'))
    const world = await get('loadWorldInfo', [name])
    world.entries[0].content = '新的'
    assert.deepEqual((await write('saveWorldInfo', [name, world])).change.items.map(item => [item.op, item.label]), [['edit', name]])
    assert.equal((await get('loadWorldInfo', [name])).entries[0].content, '新的')
  }
  // Entries that all say they are number 0.
  const twice = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '同号', first_mes: '。', character_book: { name: '同号书', entries: ['甲', '乙', '丙'].map(content => ({ id: 0, keys: [content], content })) } } }, 'c.json'))
  const its = { chatId: (await ok('/api/chats', { method: 'POST', body: { cardId: twice.id } })).id }
  const world = await get('loadWorldInfo', ['同号书'], its)
  assert.deepEqual(Object.values(world.entries).map(entry => entry.content), ['甲', '乙', '丙'])
  assert.equal((await write('saveWorldInfo', ['同号书', world], its)).changeId, null)
  world.entries[1].content = '乙改了'
  await write('saveWorldInfo', ['同号书', world], its)
  assert.deepEqual(Object.values((await get('loadWorldInfo', ['同号书'], its)).entries).map(entry => entry.content), ['甲', '乙改了', '丙'])

  // One of the chat's own, a keyword entry: the fixed prefix holds nothing of it and stays (built again, its dice are cast anew).
  const dice = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '掷骰', first_mes: '。', description: Array(8).fill('{{random:1,2,3,4,5,6,7,8,9}}').join(' ') } }, 'd.json'))
  const { id: chatId } = await ok('/api/chats', { method: 'POST', body: { cardId: dice.id } })
  const prefix = async () => (await read(`chats/${chatId}.json`)).systemPrompt
  await ok(`/api/chats/${chatId}/worldbook`, { method: 'PUT', body: { action: 'create', name: '记忆' } })
  const before = await prefix()
  const noted = await write('saveWorldInfo', ['记忆', { entries: { 0: { uid: 0, key: ['伞'], content: '伞是蓝的。' } } }], { chatId })
  assert.deepEqual([noted.rebuilt, await prefix() === before, (await get('loadWorldInfo', ['记忆'], { chatId })).entries[0].content], [false, true, '伞是蓝的。'])
})

test('writeExtensionField: any field of the card\'s extensions, set, taken away, and undone', async t => {
  const { write, refused, get, card, ok, undo, library, book } = await tavern(t)
  // hook-scripts.json is made again from the card by itself.
  const files = async () => Object.entries(await library()).filter(([name]) => !name.endsWith('hook-scripts.json'))
  const before = await files()
  const extensions = () => ok(`/api/cards/${card.id}/extensions`)
  const was = await extensions()
  const done = await write('writeExtensionField', ['current', 'my_tool', { 开: true }])
  assert.deepEqual([done.value, done.change.items.map(item => [item.op, item.label])], [null, [['edit', '阿青']]])
  assert.deepEqual(await extensions(), { ...was, my_tool: { 开: true } })
  assert.equal((await write('writeExtensionField', [card.id, 'my_tool', { 开: true }])).changeId, null, 'the same again')
  // One Tavern Helper does not show.
  await write('writeExtensionField', [card.id, 'talkativeness', 0.8])
  await write('writeExtensionField', [card.id, 'depth_prompt', { prompt: '记得下雨。', depth: 4, role: 'system' }])
  assert.deepEqual([(await extensions()).talkativeness, (await extensions()).depth_prompt.prompt], [0.8, '记得下雨。'])
  assert.match(JSON.stringify(await ok(`/api/cards/${card.id}/sillytavern`)), /记得下雨/)
  await write('writeExtensionField', [card.id, 'my_tool', null, true])
  assert.equal('my_tool' in await extensions(), false)
  await undo(done.changeId)
  assert.deepEqual(await files(), before)
  // Its regex, in SillyTavern's shape; the name of its lorebook.
  const { regex_scripts: regex } = was
  await write('writeExtensionField', [card.id, 'regex_scripts', [...regex, { ...regex[0], id: 'c2', scriptName: '第二条' }]])
  assert.deepEqual((await get('getCharacter', ['current'])).extensions.regex_scripts.map(one => one.script_name), ['卡的', '第二条'])
  await write('writeExtensionField', [card.id, 'world', ''])
  assert.deepEqual((await get('characters.get', [card.id])).worldbook_ids, [])
  await write('writeExtensionField', [card.id, 'world', '江湖'])
  assert.deepEqual((await get('characters.get', [card.id])).worldbook_ids, [book.id])
  assert.equal(await refused('writeExtensionField', ['没有的', 'x', 1]), 'not-found')
  assert.equal(await refused('writeExtensionField', [card.id, '', 1]), 'invalid')
  assert.equal(await refused('writeExtensionField', [card.id, 'regex_scripts', 'x']), 'invalid')
})

test('a deletion and a replacement by a script are taken back file by file', async t => {
  const { write, ok, library, book, card, preset, saved } = await tavern(t)
  const persona = (await write('personas.create', [{ name: '小雨' }])).value
  await write('replacePersona', [persona.id, { is_default: true, connections: [{ type: 'character', id: card.id }] }])
  await write('books.setGlobal', [[book.id]])
  const before = [await library(), (await saved()).systemPrompt]
  for (const [what, args] of [
    ['deletePreset', ['细写']], ['deletePersona', ['小雨']], ['deleteWorldbook', ['江湖']], ['deleteCharacter', ['阿青']],
    ['importRawPreset', ['细写', JSON.stringify(presetFile('x', '别的'))]], ['importRawWorldbook', ['江湖', '{"entries":[]}']],
  ]) {
    const { value, changeId } = await write(what, args)
    assert.equal(value, true, what)
    assert.notDeepEqual(await library(), before[0], what)
    await ok(`/api/changes/${changeId}/undo`, { method: 'POST', body: {} })
    assert.deepEqual([await library(), (await saved()).systemPrompt], before, what)
  }
  assert.ok(preset.id)
})

test('changed by the player since: a script\'s change is not taken back over it unasked', async t => {
  const { write, ok, call, card } = await tavern(t)
  const { value } = await write('personas.create', [{ name: '小雨', description: '原来的' }], { owner: 'global:别的脚本' })
  const { changeId } = await write('personas.update', [value.id, { description: '脚本写的' }])
  await ok(`/api/personas/${value.id}`, { method: 'PUT', body: { description: '玩家写的' } })
  const asked = await call(`/api/changes/${changeId}/undo`, { method: 'POST', body: { owner: card.id } })
  assert.deepEqual([asked.status, asked.body.code, asked.body.conflicts[0].now], [409, 'changed', '玩家写的'])
})

test('a plugin needs each ability declared and on; a card, a preset and a global script none', async t => {
  const { app, write, refused, get, ok, call, query, card, preset } = await tavern(t)
  const file = { format: 'cicatavern-plugin', version: 1, name: '管家', about: '', scripts: [script('主', 'console.log(1)')] }
  const plugin = await ok('/api/plugins/import', upload(file, 'x.json'))
  const { id } = plugin.plugin ?? plugin
  await ok(`/api/plugins/${id}`, { method: 'PUT', body: { on: true } })
  const owner = `plugin:${id}`
  const calls = { presets: ['createPreset', ['甲']], personas: ['personas.create', [{ name: '乙' }]], characters: ['createCharacter', ['丙']], books: ['books.create', ['丁']] }
  for (const [what, args] of Object.values(calls)) assert.equal(await refused(what, args, { owner }), 'undeclared', what)
  assert.equal((await call(query('presets.list', [], { owner }))).body.code, 'undeclared')
  // What the chat itself goes by needs nothing.
  assert.equal((await get('getCharacter', ['current'], { owner })).name, '阿青')
  const meta = await app.store.getGlobalScripts()
  await app.store.saveGlobalScripts({ ...meta, plugins: meta.plugins.map(one => ({ ...one, uses: [...one.uses, ...Object.keys(calls)] })) })
  for (const [what, args] of Object.values(calls)) assert.deepEqual((await write(what, args, { owner })).change.by, { kind: 'plugin', id, name: '管家' }, what)
  assert.equal((await ok(`/api/changes?owner=${owner}`)).length, 4)
  await ok(`/api/plugins/${id}/abilities`, { method: 'PUT', body: { code: 'personas', on: false } })
  assert.equal(await refused('createPersona', ['戊'], { owner }), 'not-allowed')
  assert.equal((await call(query('personas.list', [], { owner }))).body.code, 'not-allowed')
  await ok(`/api/plugins/${id}`, { method: 'PUT', body: { on: false } })
  assert.equal(await refused('createPreset', ['己'], { owner }), 'unavailable')
  for (const [by, kind] of [[card.id, 'card'], [`preset:${preset.id}`, 'preset'], ['global:工具', 'global']]) assert.equal((await write('createPersona', [`${kind}的`], { owner: by })).change.by.kind, kind)
  assert.equal(await refused('createPersona', ['谁'], { owner: '' }), 'invalid')
  assert.equal((await call('/api/library-reads?what=presets.list&args=[')).status, 400)
})

test('while a reply is being written: only what the open chat goes by has to wait', async t => {
  const { app, write, refused, card, book, saved } = await tavern(t)
  await write('createPreset', ['别的'])
  const spare = (await write('books.create', ['闲书'])).value
  const shape = { prompts: [{ id: 'main', content: '改' }] }
  const before = await saved()
  app.engine.isRunning = () => true
  for (const [what, args] of [
    ['replacePreset', ['in_use', shape]], ['deletePreset', ['细写']], ['loadPreset', ['别的']], ['replacePersona', ['current', { description: '改' }]],
    ['replaceCharacter', ['current', { description: '改' }]], ['deleteCharacter', ['current']], ['books.replace', [book.id, []]], ['deleteWorldbook', ['江湖']],
    ['rebindGlobalWorldbooks', [['闲书']]], ['rebindCharWorldbooks', ['current', { primary: null }]],
  ]) assert.equal(await refused(what, args), 'busy', what)
  assert.equal((await write('replacePreset', ['别的', shape])).chat, undefined)
  assert.equal((await write('replaceCharacter', ['current', { creator_notes: '说明二' }])).chat, undefined)
  assert.equal((await write('replacePreset', ['in_use', { prompts: [] }])).changeId, null)
  await write('createPersona', ['路人'])
  await write('books.replace', [spare.id, [{ name: '一', content: '二' }]])
  await write('createCharacter', ['路人甲', { worldbook: '江湖' }])
  assert.deepEqual(await saved(), before)
  assert.ok(card.id)
})

test('fifty writes by one owner are one record; two writers at once keep each its own', async t => {
  const { write, ok, get } = await tavern(t)
  const { value } = await write('personas.create', [{ name: '小雨', title: '一', description: '原来的' }], { owner: 'global:别的脚本' })
  await Promise.all(Array.from({ length: 50 }, (_, i) => write('personas.update', [value.id, { description: `第 ${i} 稿` }])))
  const mine = await ok('/api/changes?by=card')
  assert.equal(mine.length, 1)
  await ok(`/api/changes/${mine[0].id}/undo`, { method: 'POST', body: {} })
  assert.equal((await get('personas.get', [value.id])).description, '原来的')

  const [a, b] = await Promise.all([
    write('personas.update', [value.id, { title: '甲写的' }], { owner: 'global:甲' }),
    write('personas.update', [value.id, { description: '乙写的' }], { owner: 'global:乙' }),
  ])
  assert.notEqual(a.changeId, b.changeId)
  assert.deepEqual([(await get('personas.get', [value.id])).title, (await get('personas.get', [value.id])).description], ['甲写的', '乙写的'])
  await ok(`/api/changes/${a.changeId}/undo`, { method: 'POST', body: {} })
  assert.deepEqual([(await get('personas.get', [value.id])).title, (await get('personas.get', [value.id])).description], ['一', '乙写的'])
  // The same name wanted by two at once: one has it.
  const made = await Promise.all(['global:甲', 'global:乙'].map(owner => write('createPreset', ['抢名字'], { owner })))
  assert.deepEqual(made.map(one => one.value).sort(), [false, true])
})

test('closed between the record and the write: the library is as it was, and the record comes to nothing', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'library-writes-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const open = step => {
    const store = createStore(root)
    const changes = createChanges(store, step ? { step } : {})
    const library = createLibraryWrites({ store, changes, isRunning: () => false, goesBy: async () => false, followChange: async () => null, writer: async () => ({ kind: 'card', id: 'card1', name: '阿青' }), readCard: () => {}, ruleFiles: () => ({}), importChat: async () => {}, chatView: chat => chat })
    return { store, changes, write: (what, ...args) => library.write({ owner: 'card1', what, args }) }
  }
  const { store } = open()
  await store.init()
  await store.saveCard(cardOf('card1', '阿青', { hasAvatar: false }))
  await store.savePreset({ id: 'preset1', name: '细写', prompts: [{ id: 'main', name: '主提示', role: 'system', content: '你是叙述者。', marker: false }], params: {}, regexScripts: [], importedAt: '2026-01-01' })
  await store.saveBook({ id: 'book1', name: '江湖', entries: [], importedAt: '2026-01-01' })
  const contents = async () => {
    const out = {}
    for (const rel of await readdir(root, { recursive: true })) if (!rel.startsWith('changes')) await readFile(path.join(root, rel)).then(data => (out[rel] = String(data)), () => {})
    return out
  }
  const before = await contents()
  for (const [what, ...args] of [
    ['replacePreset', '细写', { prompts: [{ id: 'main', content: '改了' }] }], ['createPreset', '新的'], ['deletePreset', '细写'], ['createPersona', '小雨'],
    ['replaceCharacter', '阿青', { description: '改了', version: '2' }], ['deleteCharacter', '阿青'], ['rebindGlobalWorldbooks', ['江湖']], ['deleteWorldbook', '江湖'],
  ]) {
    // Never heard of again: what the process does not come back from.
    let reached
    const stopped = new Promise(resolve => (reached = resolve))
    open(name => (name === 'recorded' ? (reached(), new Promise(() => {})) : undefined)).write(what, ...args).catch(() => {})
    await stopped
    const { changes } = open()
    await changes.recover()
    for (const one of await changes.list()) if (!one.undone) await changes.undo(one.id)
    assert.deepEqual(await contents(), before, what)
  }
})

test('what a preset, a card and a lorebook made by scripts send: a turn has the story, the card and the player', async t => {
  let sent = null
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    sent = JSON.parse(text)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => (model.closeAllConnections(), model.close()))
  const { write, get, ok, chat, base } = await tavern(t)
  const provider = await ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk', models: ['w'] } })
  await ok('/api/settings', { method: 'PUT', body: { model: `${provider.id}/w` } })
  await write('replacePersona', ['current', { description: '佩剑的旅人' }])
  await write('createPreset', ['照抄', await get('getPreset', ['in_use'])])
  await write('createPreset', ['什么都没给'])
  for (const name of ['照抄', '什么都没给']) {
    await write('loadPreset', [name])
    const { path: nodes } = await ok(`/api/chats/${chat.id}`)
    const res = await fetch(`${base}/api/chats/${chat.id}/turn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ parentId: nodes.at(-1).id, input: '你好呀' }) })
    assert.match(await res.text(), /"type":"done"/)
    const text = JSON.stringify(sent.messages)
    for (const part of ['雨停了。', '剑客', '佩剑的旅人', '常驻的设定', '你好呀']) assert.ok(text.includes(part), `${name}: ${part}`)
  }
})

test('one entry of a lorebook written: the others stay as they were, what Tavern Helper does not show of them too', async t => {
  const { write, get, ok, read } = await tavern(t)
  const { id } = await ok('/api/worldbooks/import', upload({ name: '渡口', entries: {
    0: { uid: 0, key: ['灯笼'], keysecondary: ['夜里'], selective: false, content: '灯笼的话', group: '灯', scanDepth: 7 },
    1: { uid: 1, key: ['船'], useProbability: false, probability: 1, content: '船的话' },
    2: { uid: 'x-2', key: ['桥'], content: '桥的话' },
  } }, 'b.json'))
  const saved = async () => (await read(`worldbooks/${id}.json`)).entries
  const before = await saved()
  const { entries } = await get('books.get', [id])
  assert.equal((await write('books.replace', [id, entries])).changeId, null, 'read and written back: no change')
  entries[2].content = '桥断了'
  await write('books.replace', [id, entries])
  assert.deepEqual((await saved()).slice(0, 2), before.slice(0, 2))
  assert.deepEqual([(await saved())[2].content, (await saved())[2].uid], ['桥断了', 'x-2'])
  // One that is changed keeps what was not: whether its second keys and its probability count.
  entries[0].content = '灯灭了'
  entries[0].strategy.scan_depth = 'same_as_global'
  entries[1].content = '船走了'
  await write('books.replace', [id, entries])
  const [lamp, boat] = await saved()
  assert.deepEqual([lamp.content, lamp.selective, lamp.extra.group, lamp.extra.scanDepth], ['灯灭了', false, '灯', undefined])
  assert.deepEqual([boat.content, boat.useProbability], ['船走了', false])
  entries[1].probability = 40
  await write('books.replace', [id, entries])
  assert.deepEqual([(await saved())[1].useProbability, (await saved())[1].probability], [true, 40])
})

test('a card with long texts and many openings: one field written cuts none of them; a persona too long is refused, not cut', async t => {
  const { ok, write, get, read, refused } = await tavern(t)
  const long = '长'.repeat(210_000)
  const openings = Array.from({ length: 80 }, (_, i) => `开场 ${i}`)
  const { id } = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '长卷', description: long, first_mes: '头一个', alternate_greetings: openings } }, 'l.json'))
  const now = await get('getCharacter', ['长卷'])
  await write('replaceCharacter', ['长卷', { ...now, creator: '作者' }])
  const card = async () => read(`cards/${id}/card.json`)
  assert.deepEqual([(await card()).creator, (await card()).description.length, (await card()).alternateGreetings.length], ['作者', 210_000, 80])
  await write('replaceCharacter', ['长卷', { description: `${long}再长一点`, first_messages: ['头一个', ...openings, '又一个'] }])
  assert.deepEqual([(await card()).description.length, (await card()).alternateGreetings.length], [210_004, 81])

  assert.equal(await refused('createPersona', ['名'.repeat(81)]), 'invalid')
  assert.equal(await refused('personas.create', [{ name: '旅人', description: '字'.repeat(100_001) }]), 'invalid')
  assert.equal((await write('createPersona', ['名'.repeat(80), { description: '字'.repeat(100_000) }])).value, true)
  assert.equal((await write('createPersona', ['名'.repeat(80)])).value, false)
})

test('what the chat wrote to a lorebook after it went into the library comes back with it, and goes again', async t => {
  const { write, chat, ok, saved, undo } = await tavern(t)
  const frame = body => ok(`/api/chats/${chat.id}/worldbook`, { method: 'PUT', body })
  await frame({ action: 'create', name: '记忆' })
  const first = { name: '一', content: '第一条记忆', strategy: { type: 'constant' } }
  await frame({ action: 'replace', name: '记忆', entries: [first] })
  const bound = await write('rebindCharWorldbooks', ['current', { primary: '记忆' }])
  const { entries } = await frame({ action: 'get', name: '记忆' })
  await frame({ action: 'replace', name: '记忆', entries: [...entries, { ...first, name: '二', content: '第二条记忆' }] })
  const told = async () => [(await frame({ action: 'get', name: '记忆' })).entries.map(one => one.content), /第一条记忆[\s\S]*第二条记忆/.test((await saved()).systemPrompt), (await saved()).chatBooks.length]
  const both = ['第一条记忆', '第二条记忆']
  assert.deepEqual(await told(), [both, true, 0])
  const back = await undo(bound.changeId)
  assert.deepEqual(await told(), [both, true, 1])
  await frame({ action: 'replace', name: '记忆', entries: [...(await frame({ action: 'get', name: '记忆' })).entries, { ...first, name: '三', content: '第三条记忆' }] })
  await undo(back.changeId)
  assert.deepEqual(await told(), [[...both, '第三条记忆'], true, 0])
})

test('asked while a reply runs, which ends before the write: done as after it, not left undone', async t => {
  const { app, write, saved, get } = await tavern(t)
  await write('createPreset', ['别的', await get('getPreset', ['细写'])])
  const whole = await get('getPreset', ['细写'])
  whole.prompts.find(one => one.id === 'style').content = '改成这样写'
  for (const [what, args, seen] of [
    ['replacePreset', ['in_use', whole], async () => /改成这样写/.test((await saved()).systemPrompt)],
    ['loadPreset', ['别的'], async () => (await saved()).presetName === '别的'],
  ]) {
    let asked = 0
    app.engine.isRunning = () => asked++ === 0
    const { value, chat } = await write(what, args)
    assert.ok(value !== false && chat && asked > 2, what)
    assert.equal(await seen(), true, what)
  }
})

test('a card that carries its own lorebook is copied with it; made global, the chat reads it once', async t => {
  const { ok, write, get, read, saved, chat } = await tavern(t)
  const { id } = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你来了。', character_book: { name: '药谱', entries: [{ id: 0, keys: ['药'], content: '药谱里的话', constant: true, enabled: true, insertion_order: 5 }] } } }, 'c.json'))
  const { id: chatId } = await ok('/api/chats', { method: 'POST', body: { cardId: id } })
  const here = { chatId, owner: id }
  const whole = await get('getCharacter', ['current'], here)
  assert.equal(whole.worldbook, '药谱')
  assert.equal((await write('createCharacter', ['副本', whole], here)).value, true)
  const twin = await get('getCharacter', ['副本'])
  assert.equal(twin.worldbook, '药谱')
  const [copy, ...more] = (await get('books.list')).filter(one => one.name === '药谱')
  assert.deepEqual([(await get('books.get', [copy.id])).entries.map(one => [one.content, one.position.order]), more], [[['药谱里的话', 5]], []])
  assert.equal((await write('createOrReplaceCharacter', ['副本', whole], here)).changeId, null, 'the same again changes nothing')
  // Another card's, by its name; and from a chat of another card.
  await write('replaceCharacter', ['阿青', { worldbook: '药谱' }])
  assert.match((await saved()).systemPrompt, /药谱里的话/)
  assert.equal((await get('books.list')).filter(one => one.name === '药谱').length, 1)

  // The one in the card and the same in the library, for every chat: read once, and named among the global ones.
  const times = async one => (await read(`chats/${one}.json`)).systemPrompt.split('药谱里的话').length - 1
  await write('rebindGlobalWorldbooks', [['药谱']], here)
  assert.deepEqual([await times(chatId), (await ok('/api/settings')).globalBookIds, (await ok(`/api/chats/${chatId}/frame-info`)).books.global], [1, [copy.id], ['药谱']])
  assert.equal(await times(chat.id), 1)
})

test('a new version of a card brought in by a script: its rules go when it is taken back; another card of the same inner name is left alone', async t => {
  const { ok, write, get, read, has, undo, card, library } = await tavern(t)
  const file = (name, description, extensions = {}) => Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name, description, first_mes: '早。', extensions } })).toString('base64')
  const rules = { cicatavern: { game: { level: 'full' }, sim: { level: 'on' } } }
  // hook-scripts.json is made of the card's file again.
  const files = async () => Object.entries(await library()).filter(([name]) => !name.endsWith('hook-scripts.json'))
  const before = await files()
  const { changeId } = await write('importRawCharacter', ['阿青', file('阿青', '第二版', rules)])
  assert.equal((await read(`cards/${card.id}/game.json`)).level, 'full')
  assert.ok(await has(`cards/${card.id}/sim.json`))
  const taken = await undo(changeId)
  assert.deepEqual(await files(), before)
  await undo(taken.changeId)
  assert.equal((await read(`cards/${card.id}/game.json`)).level, 'full')
  // Rules a card has are the player's settings.
  await ok(`/api/cards/${card.id}/game`, { method: 'PUT', body: { level: 'off' } })
  await write('importRawCharacter', ['阿青', file('阿青', '第三版', rules)])
  assert.equal((await read(`cards/${card.id}/game.json`)).level, 'off')

  const { id } = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '林雨', description: '玩家自己的林雨', first_mes: '早。' } }, 'y.json'))
  const { value } = await write('importRawCharacter', ['商店版林雨.png', file('林雨', '商店里的林雨', rules)])
  assert.notEqual(value.file_name, id)
  assert.equal((await read(`cards/${id}/card.json`)).description, '玩家自己的林雨')
  assert.equal((await read(`cards/${value.file_name}/game.json`)).level, 'full')
  // The same call again is the next version of that one, by the name it was given.
  assert.equal((await write('importRawCharacter', ['商店版林雨', file('林雨', '商店里的林雨二')])).value.file_name, value.file_name)
  assert.equal((await write('importRawCharacter', ['商店版林雨', file('林雨', '商店里的林雨三')])).value.file_name, value.file_name)
  assert.equal((await get('getCharacter', ['商店版林雨.png'])).description, '商店里的林雨三')
})

test('made, switched to and taken back: the chat has the preset and the persona it had', async t => {
  const { write, get, saved, undo, ok } = await tavern(t)
  const before = await saved()
  const mine = { owner: 'global:甲' }
  const preset = await write('presets.create', ['新的', await get('getPreset', ['细写'])], mine)
  const persona = await write('personas.create', [{ name: '沈舟', description: '船夫' }], mine)
  await write('presets.use', [preset.value.id], mine)
  await write('personas.use', [persona.value.id], mine)
  assert.deepEqual([(await saved()).presetName, (await saved()).names.user], ['新的', '沈舟'])
  const back = await undo(persona.changeId)
  assert.equal((await saved()).names.user, before.names.user)
  await undo(preset.changeId)
  const now = await saved()
  assert.deepEqual([now.presetId, now.personaId, now.systemPrompt], [before.presetId, before.personaId, before.systemPrompt])
  await undo(back.changeId)
  assert.equal((await saved()).names.user, '沈舟')

  // Picked something else since: that stays.
  const other = await write('presets.create', ['又一个'], mine)
  await write('presets.use', [other.value.id], mine)
  await write('presets.use', ['vn'], { owner: 'global:乙' })
  await undo(other.changeId)
  assert.equal((await saved()).presetId, 'vn')
  assert.ok((await ok('/api/presets')).every(one => one.name !== '又一个'))
})

test('a persona edited where the card names the player itself: the name in the story stays', async t => {
  const { ok, write, read } = await tavern(t)
  await ok('/api/personas/default', { method: 'PUT', body: { name: '阿远', description: '玩家的设定' } })
  const { id } = await ok('/api/cards/import', upload({ spec: 'chara_card_v2', data: { name: '师姐', description: '{{user}}的师姐', first_mes: '早。', extensions: { cicatavern: { user_name: '沈姑娘' } } } }, 'c.json'))
  const { id: chatId } = await ok('/api/chats', { method: 'POST', body: { cardId: id } })
  const before = await read(`chats/${chatId}.json`)
  assert.equal(before.names.user, '沈姑娘')
  const { changeId } = await write('replacePersona', ['current', { title: '夜里', name: '阿近' }], { chatId, owner: id })
  assert.ok(changeId)
  const now = await read(`chats/${chatId}.json`)
  assert.deepEqual([now.names.user, now.systemPrompt], ['沈姑娘', before.systemPrompt])
})

test('a lorebook that starts variables, taken off again: the chat is as it was, unless the story has changed them', async t => {
  const { ok, write, saved, undo, chat, app } = await tavern(t)
  const { id } = await ok('/api/worldbooks/import', upload({ name: '数值', entries: { 0: { uid: 0, comment: '[InitVar]', content: '{"血量": 10}', disable: true }, 1: { uid: 1, comment: '规则', content: '血量归零就输', constant: true } } }, 'v.json'))
  const before = await saved()
  const bind = () => write('books.setGlobal', [[id]])
  const first = await bind()
  assert.deepEqual((await saved()).nodes.root.state, { 血量: 10 })
  await undo(first.changeId)
  assert.deepEqual([(await saved()).systemPrompt, Object.keys((await saved()).nodes.root.state ?? {})], [before.systemPrompt, []])
  const second = await bind()
  await app.store.withChat(chat.id, async () => {
    const now = await app.store.getChat(chat.id)
    now.nodes.root.state = { 血量: 3 }
    await app.store.saveChat(now)
  })
  await undo(second.changeId)
  assert.deepEqual((await saved()).nodes.root.state, { 血量: 3 })
})

test('closed right after the chat was saved: what it went over to is known, and goes back', async t => {
  const { app, write, saved, undo } = await tavern(t)
  const before = await saved()
  const { saveChat } = app.store
  app.store.saveChat = async function (...args) {
    await saveChat.apply(this, args)
    throw new Error('closed')
  }
  const gone = await write('deletePreset', ['细写'])
  app.store.saveChat = saveChat
  assert.notEqual((await saved()).presetId, before.presetId)
  await undo(gone.changeId)
  assert.deepEqual([(await saved()).presetId, (await saved()).systemPrompt], [before.presetId, before.systemPrompt])
})

test('a built-in preset is read with its rules: a copy of it tells the story by them', async t => {
  const { ok, write, get, saved, chat } = await tavern(t)
  for (const [id, words] of [['basic', []], ['vn', ['视觉小说']]]) {
    await write('presets.use', [id])
    const own = (await ok(`/api/presets/${id}`)).prompts.filter(one => one.kind === 'own' && one.enabled)
    const read = await get('presets.get', [id])
    const ids = read.prompts.map(one => one.id)
    assert.ok(own.length > 5 && own.every(one => read.prompts.some(two => two.id === one.id && two.content === one.content)), id)
    assert.ok(ids.indexOf('rules') < ids.indexOf('char_description') && ids.indexOf('char_description') < ids.indexOf('impersonation:standard') && ids.indexOf('impersonation:standard') < ids.indexOf('chat_history'), ids.join())
    assert.deepEqual((await ok(`/api/chats/${chat.id}/th-preset`)).inUse.prompts, read.prompts, 'as a script window has it')
    const made = await write('presets.create', [`${id} 的抄本`, read])
    await write('presets.use', [made.value.id])
    const { systemPrompt } = await saved()
    for (const part of ['## 每轮回复都要遵守', '不替玩家角色', '写作。', '剑客', ...words]) assert.ok(systemPrompt.includes(part), `${id}: ${part}`)
  }
})

test('the preset in use as a script window reads it has its scripts', async t => {
  const { ok, get, write, chat } = await tavern(t)
  const { inUse } = await ok(`/api/chats/${chat.id}/th-preset`)
  assert.deepEqual(inUse.extensions.tavern_helper, (await get('getPreset', ['in_use'])).extensions.tavern_helper)
  await write('createPreset', ['副本', inUse])
  assert.deepEqual((await get('getPreset', ['副本'])).extensions.tavern_helper.scripts.map(one => one.name), ['面板'])
  assert.equal((await write('replacePreset', ['in_use', inUse])).changeId, null)
})
