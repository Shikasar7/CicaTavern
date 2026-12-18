// 预设快照 (存成快照): a preset as it is now kept as a new preset of the player's own, the built-in ones too, so two
// chats (two cards) can be told with the same preset set two ways. Changing one never changes the other.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { BASIC_ID, VN_ID, builtinBase, isBuiltinCopy, isBuiltinPreset } from '../web/shared/basic.js'
import { basicPreset, builtinCopy, builtinCopyRecord, builtinDetail, editBuiltinCopy, isCopyRecord } from '../server/basic.mjs'
import { exportPreset, importOwnPreset, normalizePreset, presetSummary, snapshotName, snapshotPreset } from '../server/presets.mjs'
import { buildChatPrompt } from '../server/prompt.mjs'
import { createApp } from '../server/http.mjs'

const CARD = { name: '小雨', description: '一个爱下雨天的姑娘。', personality: '', scenario: '', mesExample: '', systemPrompt: '', postHistoryInstructions: '', book: null, depthPrompt: '' }
const PERSONA = { name: '旅人', description: '' }
const promptOf = preset => buildChatPrompt({ card: CARD, persona: PERSONA, settings: { language: '简体中文' }, books: [], hasState: false, preset }).systemPrompt
const PRINT = 'a'.repeat(64)

const presetJson = name => ({
  name,
  prompts: [
    { identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' },
    { identifier: 'chatHistory', name: 'Chat History', marker: true },
    { identifier: 'style', name: '文风', role: 'system', content: '写得简短。' },
  ],
  prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true }, { identifier: 'style', enabled: true }] }],
  extensions: { regex_scripts: [{ id: 'r1', scriptName: '甲', findRegex: '/a/g', replaceString: 'b' }, { id: 'r2', scriptName: '乙', findRegex: '/c/g', replaceString: 'd' }] },
})

test("a 快照's id says which built-in preset it copies; the two themselves are not copies", () => {
  assert.equal(builtinBase(BASIC_ID), 'basic')
  assert.equal(builtinBase(VN_ID), 'vn')
  assert.equal(builtinBase('basic-0123456789abcdef'), 'basic')
  assert.equal(builtinBase('vn-0123456789abcdef'), 'vn')
  for (const id of ['', null, undefined, '0123456789abcdef', 'basic-', 'basicx', 'vnx-1', 'vn-a b']) assert.equal(builtinBase(id), '', String(id))
  assert.equal(isBuiltinCopy('basic-0123456789abcdef'), true)
  assert.equal(isBuiltinCopy(BASIC_ID), false)
  assert.equal(isBuiltinPreset('basic-0123456789abcdef'), false, 'the settings keep only the two')
})

test('a name: as typed, 「… 快照」 when empty, numbered when taken', () => {
  assert.equal(snapshotName('  给小雨用  ', '基础预设', []), '给小雨用')
  assert.equal(snapshotName('', '基础预设', []), '基础预设 快照')
  assert.equal(snapshotName('   ', '', []), '预设 快照')
  assert.equal(snapshotName(undefined, '甲', ['甲', '甲 快照']), '甲 快照 2')
  assert.equal(snapshotName('甲', '甲', ['甲', '甲 2', ' 甲 3 ']), '甲 4')
  assert.equal(snapshotName('基础预设', '基础预设', ['基础预设', '视觉小说预设']), '基础预设 2', 'never the name of the one it copies')
  assert.equal(snapshotName('长'.repeat(200), 'x', []).length, 76)
})

test('an imported preset: all of it under a new id; changing either leaves the other', () => {
  const source = normalizePreset(presetJson('甲'))
  source.prompts.find(p => p.id === 'style').enabled = false
  source.postMode = 'turn'
  source.quick = ['style']
  source.choiceNames = ['抉择']
  source.scriptPermissions = { generate: 'allow' }
  source.regexScripts[1].workshopPrint = PRINT
  const copy = snapshotPreset(source, [], '甲 快照')
  assert.notEqual(copy.id, source.id)
  assert.equal(copy.name, '甲 快照')
  assert.deepEqual(copy.prompts, source.prompts)
  assert.deepEqual([copy.postMode, copy.quick, copy.choiceNames], ['turn', ['style'], ['抉择']])
  assert.equal(copy.scriptPermissions, undefined, "what its scripts may do is asked again")
  assert.deepEqual(copy.regexScripts.map(s => s.workshopPrint ?? ''), ['', PRINT], "the workshop's regex stays the workshop's")
  copy.prompts.find(p => p.id === 'style').content = '写得很长。'
  copy.regexScripts.pop()
  assert.equal(source.prompts.find(p => p.id === 'style').content, '写得简短。')
  assert.equal(source.regexScripts.length, 2)
  // Taken from a preset the workshop put in: every one of its regex is marked.
  assert.deepEqual(snapshotPreset(source, [], 'x', PRINT).regexScripts.map(s => s.workshopPrint), [PRINT, PRINT])
})

test('a built-in preset: its options and edits as they were, apart from the settings from then on', () => {
  const settings = { basic: { style: 'cinematic' }, basicEdits: { added: [{ id: 'custom-1', name: '我的', content: '多写雨。', place: 'rules', enabled: true }] } }
  const stock = basicPreset(settings)
  const record = builtinCopyRecord(stock, '电影感那份')
  assert.ok(isCopyRecord(record) && isBuiltinCopy(record.id))
  assert.deepEqual(presetSummary(record), { id: record.id, name: '电影感那份', prompts: 0, enabled: 0, regexScripts: 0, importedAt: record.importedAt, builtin: true, base: 'basic' })
  assert.equal(promptOf(builtinCopy(record)), promptOf(stock), 'told as the preset it copies')
  // The settings move on: the 快照 does not.
  settings.basic.style = 'calm'
  settings.basicEdits.added[0].content = '少写雨。'
  assert.match(promptOf(basicPreset(settings)), /文风——淡然/)
  assert.match(promptOf(builtinCopy(record)), /文风——电影感/)
  assert.match(promptOf(builtinCopy(record)), /多写雨。/)
  // And the other way: edited as the built-in preset is, in its own file.
  editBuiltinCopy(record, { options: { ...record.options, style: 'classical' }, prompts: [{ id: 'custom-1', content: '写雪。' }] }, '简体中文')
  assert.match(promptOf(builtinCopy(record)), /文风——古风/)
  assert.match(promptOf(builtinCopy(record)), /写雪。/)
  assert.match(promptOf(basicPreset(settings)), /少写雨。/)
  const detail = builtinDetail(builtinCopy(record), '简体中文')
  assert.deepEqual([detail.builtin, detail.copy, detail.base, detail.name, detail.options.style], [true, true, 'basic', '电影感那份', 'classical'])
  editBuiltinCopy(record, { name: '  新名字 ', reset: 'all' }, '简体中文')
  assert.deepEqual([record.name, record.options.style, record.edits.added.length], ['新名字', 'natural', 0])
  // A 快照 of a 快照, and of the visual novel preset.
  assert.equal(builtinCopyRecord({ ...record, base: 'vn' }, 'v').id.startsWith('vn-'), true)
  assert.notEqual(builtinCopyRecord(record, 'again').id, record.id)
})

test('a 快照 of a built-in preset goes to a file and comes back as one, cleaned', () => {
  const record = builtinCopyRecord(basicPreset({ basic: { style: 'diary' } }), '日记')
  record.edits.regexScripts = [{ id: 'r', scriptName: 'r', findRegex: '/a/g', replaceString: 'b', workshopPrint: PRINT }]
  const file = JSON.parse(JSON.stringify(exportPreset(record)))
  const back = importOwnPreset(file)
  assert.ok(isCopyRecord(back) && back.id !== record.id && back.id.startsWith('basic-'))
  assert.deepEqual([back.name, back.options.style, back.prompts], ['日记', 'diary', []])
  assert.equal(back.edits.regexScripts[0].workshopPrint, undefined, 'a file says nothing of the workshop')
  file.preset.options = { style: 'nope', extra: 1 }
  file.preset.edits = 'x'
  file.preset.name = '   '
  const mended = importOwnPreset(file)
  assert.deepEqual([mended.name, mended.options.style, mended.options.extra, mended.edits.added], ['预设', 'natural', undefined, []])
  // A file that only says `builtin` is an ordinary preset, as before.
  file.preset.base = 'other'
  assert.equal(importOwnPreset(file).builtin, undefined)
})

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-preset-snapshot-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = async (p, body, method = 'POST') => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  const get = async p => (await send(p, undefined, 'GET')).body
  const upload = (p, json, filename) => send(p, { filename, data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const importCard = async name => (await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name, first_mes: '蝉鸣。' } }, 'c.json')).body
  const systemPrompt = async chatId => JSON.parse(await readFile(path.join(root, 'chats', `${chatId}.json`), 'utf8')).systemPrompt
  return { root, send, get, upload, importCard, systemPrompt }
}

test('存成快照 of the built-in preset: two cards told with it set two ways', async t => {
  const { send, get, upload, importCard, systemPrompt } = await setup(t)
  await send('/api/settings', { basic: { style: 'cinematic' } }, 'PUT')
  await send('/api/presets/basic', { add: { name: '我的', content: '多写雨。', place: 'rules' } }, 'PUT')
  await send('/api/presets/basic/regex', { scripts: [{ scriptName: 'r', findRegex: '/a/g', replaceString: 'b' }] }, 'PUT')

  const first = (await send('/api/presets/basic/snapshot', { name: '' })).body
  assert.deepEqual([first.name, first.builtin, first.base, isBuiltinCopy(first.id)], ['基础预设 快照', true, 'basic', true])
  const second = (await send('/api/presets/basic/snapshot', { name: '基础预设 快照' })).body
  assert.equal(second.name, '基础预设 快照 2', 'a name taken gets a number')
  assert.equal((await send('/api/presets/basic/snapshot', { name: '基础预设' })).body.name, '基础预设 2')
  assert.equal((await send('/api/presets/nope/snapshot', { name: 'x' })).status, 404)
  assert.deepEqual((await get('/api/presets')).map(p => p.name).sort(), ['基础预设 2', '基础预设 快照', '基础预设 快照 2'])

  // The built-in preset changes after: the 快照 stays as it was taken.
  await send('/api/settings', { basic: { style: 'calm' } }, 'PUT')
  await send('/api/presets/basic', { reset: 'all' }, 'PUT')
  await send('/api/settings', { basic: { style: 'calm' } }, 'PUT')
  let detail = await get(`/api/presets/${first.id}`)
  assert.deepEqual([detail.builtin, detail.copy, detail.base, detail.options.style], [true, true, 'basic', 'cinematic'])
  assert.deepEqual(detail.prompts.filter(p => p.kind === 'added').map(p => p.content), ['多写雨。'])
  assert.equal(detail.regexScriptList.length, detail.ownRegex + 1, 'its own regex came along')
  assert.equal((await get('/api/presets/basic')).edited, 0)

  // Changing the 快照 never reaches the built-in preset: options, entries, regex.
  detail = (await send(`/api/presets/${first.id}`, { options: { ...detail.options, pace: 'fast' } }, 'PUT')).body
  assert.deepEqual([detail.options.pace, detail.options.style], ['fast', 'cinematic'])
  await send(`/api/presets/${first.id}`, { prompts: [{ id: 'style:cinematic', content: '文风——只写看得见的。' }] }, 'PUT')
  assert.equal((await send(`/api/presets/${first.id}/regex`, { scripts: [] }, 'PUT')).status, 200)
  detail = await get(`/api/presets/${first.id}`)
  assert.equal(detail.regexScriptList.length, detail.ownRegex)
  assert.match(detail.rules, /只写看得见的/)
  const stock = await get('/api/presets/basic')
  assert.deepEqual([stock.options.pace, stock.options.style, stock.edited], ['natural', 'calm', 0])
  assert.equal((await get('/api/settings')).basic.pace, 'natural')

  // Two cards: one chat on the built-in preset, one on the 快照.
  const [a, b] = [await importCard('甲卡'), await importCard('乙卡')]
  const chatA = (await send('/api/chats', { cardId: a.id })).body
  let chatB = (await send('/api/chats', { cardId: b.id })).body
  chatB = (await send(`/api/chats/${chatB.id}/preset`, { presetId: first.id })).body
  assert.deepEqual([chatA.presetId, chatB.presetId, chatB.presetName], ['basic', first.id, '基础预设 快照'])
  assert.match(await systemPrompt(chatA.id), /文风——淡然/)
  assert.match(await systemPrompt(chatB.id), /只写看得见的/)
  assert.match(await systemPrompt(chatB.id), /多写雨。/)
  assert.match(await systemPrompt(chatB.id), /剧情推进快/)
  assert.doesNotMatch(await systemPrompt(chatA.id), /多写雨|剧情推进快/)
  // 这张卡的新对话用哪个预设: 乙卡's new chats start on the 快照, 甲卡's on the default; chats begun stay.
  assert.deepEqual((await send(`/api/cards/${b.id}/preset`, { presetId: first.id }, 'PUT')).body.cardPresets, { [b.id]: first.id })
  assert.equal((await send(`/api/cards/${b.id}/preset`, { presetId: 'nope' }, 'PUT')).status, 404)
  assert.equal((await send('/api/cards/nope/preset', { presetId: first.id }, 'PUT')).status, 404)
  const newB = (await send('/api/chats', { cardId: b.id })).body
  assert.deepEqual([newB.presetId, (await send('/api/chats', { cardId: a.id })).body.presetId, chatA.presetId], [first.id, 'basic', 'basic'])
  assert.match(await systemPrompt(newB.id), /只写看得见的/)
  // A built-in preset can be a card's too, whatever the default is; '' follows the default again.
  await send('/api/settings', { presetId: second.id }, 'PUT')
  await send(`/api/cards/${a.id}/preset`, { presetId: 'vn' }, 'PUT')
  assert.equal((await send('/api/chats', { cardId: a.id })).body.presetId, 'vn')
  assert.deepEqual((await send(`/api/cards/${a.id}/preset`, { presetId: '' }, 'PUT')).body.cardPresets, { [b.id]: first.id })
  assert.equal((await send('/api/chats', { cardId: a.id })).body.presetId, second.id)
  assert.deepEqual((await get('/api/settings')).cardPresets, { [b.id]: first.id })
  // New chats can start on it too (设为新对话默认).
  await send('/api/settings', { presetId: first.id }, 'PUT')
  assert.equal((await send('/api/chats', { cardId: a.id })).body.presetId, first.id)
  // A card's script cannot rewrite it as a SillyTavern preset.
  assert.equal((await send(`/api/chats/${chatB.id}/th-preset`, { name: 'in_use', preset: { prompts: [] } }, 'PUT')).status, 400)

  // To a file and back: another 快照.
  const file = await get(`/api/presets/${first.id}/export`)
  assert.equal(file.preset.builtin, true)
  const back = (await upload('/api/presets/import', file, 'p.json')).body
  assert.ok(back.builtin && back.id !== first.id)
  assert.match((await get(`/api/presets/${back.id}`)).rules, /只写看得见的/)

  // Deleted: gone, the default back at the built-in preset, which is as it was; the chat falls back to it when applied.
  assert.equal((await send(`/api/presets/${first.id}`, undefined, 'DELETE')).status, 200)
  assert.equal((await send(`/api/presets/${first.id}`, undefined, 'GET')).status, 404)
  assert.equal((await get('/api/settings')).presetId, '')
  assert.deepEqual((await get('/api/settings')).cardPresets, {}, 'the card it was for follows the default again')
  assert.equal((await send('/api/chats', { cardId: b.id })).body.presetId, 'basic')
  assert.equal((await send(`/api/chats/${chatB.id}/preset`, {})).body.presetId, 'basic')
  await send(`/api/cards/${b.id}/preset`, { presetId: 'vn' }, 'PUT')
  await send(`/api/cards/${b.id}`, undefined, 'DELETE')
  assert.deepEqual((await get('/api/settings')).cardPresets, {}, 'a deleted card is forgotten')
  assert.equal((await get('/api/presets/basic')).options.style, 'calm', 'the built-in preset is as it was')

  // The visual novel preset too.
  const vn = (await send('/api/presets/vn/snapshot', { name: '台本' })).body
  assert.deepEqual([vn.base, builtinBase(vn.id)], ['vn', 'vn'])
  assert.ok('dialogue' in (await get(`/api/presets/${vn.id}`)).options)
})

test('存成快照 of an imported preset: its switches, order and regex copied; each changed alone', async t => {
  const { send, get, upload } = await setup(t)
  const source = (await upload('/api/presets/import', presetJson('甲'), 'p.json')).body
  await send(`/api/presets/${source.id}`, { prompts: [{ id: 'style', enabled: false }], order: ['style', 'main', 'chatHistory'], postMode: 'turn' }, 'PUT')
  const copy = (await send(`/api/presets/${source.id}/snapshot`, { name: '甲' })).body
  assert.deepEqual([copy.name, copy.builtin, copy.enabled], ['甲 2', undefined, 1])
  let detail = await get(`/api/presets/${copy.id}`)
  assert.deepEqual(detail.prompts.map(p => [p.id, p.enabled]), [['style', false], ['main', true], ['chatHistory', true]])
  assert.deepEqual([detail.postMode, detail.regexScriptList.length], ['turn', 2])
  // The copy changes: the one it came from does not, and the other way round.
  await send(`/api/presets/${copy.id}`, { prompts: [{ id: 'style', enabled: true, content: '写得很长。' }], remove: ['main'] }, 'PUT')
  await send(`/api/presets/${copy.id}/regex`, { scripts: [] }, 'PUT')
  await send(`/api/presets/${source.id}`, { postMode: 'prefix' }, 'PUT')
  const original = await get(`/api/presets/${source.id}`)
  assert.deepEqual(original.prompts.map(p => [p.id, p.enabled, p.content]), [['style', false, '写得简短。'], ['main', true, '你是叙述者。'], ['chatHistory', true, '']])
  assert.deepEqual([original.postMode, original.regexScriptList.length], ['prefix', 2])
  detail = await get(`/api/presets/${copy.id}`)
  assert.deepEqual([detail.postMode, detail.regexScriptList.length, detail.prompts.length], ['turn', 0, 2])
  // 改名: the name alone; one another preset has (a built-in one's too) is refused, its own is no change.
  assert.equal((await send(`/api/presets/${copy.id}`, { name: '  给小雨用 ' }, 'PUT')).body.name, '给小雨用')
  assert.equal((await send(`/api/presets/${copy.id}`, { name: '甲' }, 'PUT')).status, 409)
  assert.equal((await send(`/api/presets/${copy.id}`, { name: '基础预设' }, 'PUT')).status, 409)
  assert.equal((await send(`/api/presets/${copy.id}`, { name: '给小雨用', postMode: 'latest' }, 'PUT')).body.postMode, 'latest')
  assert.equal((await send(`/api/presets/${copy.id}`, { name: '   ' }, 'PUT')).body.name, '给小雨用', 'an empty name is no name')
  const shot = (await send('/api/presets/basic/snapshot', { name: '乙' })).body
  assert.equal((await send(`/api/presets/${shot.id}`, { name: '给小雨用' }, 'PUT')).status, 409)
  assert.equal((await send(`/api/presets/${shot.id}`, { name: '丙' }, 'PUT')).body.name, '丙')
  assert.deepEqual((await get('/api/presets')).map(p => p.name).sort(), ['丙', '甲', '给小雨用'])
  await send(`/api/presets/${copy.id}`, { name: '甲 2', postMode: 'turn' }, 'PUT')
  // Deleting the one it came from leaves the copy.
  await send(`/api/presets/${source.id}`, undefined, 'DELETE')
  assert.equal((await get(`/api/presets/${copy.id}`)).name, '甲 2')
})
