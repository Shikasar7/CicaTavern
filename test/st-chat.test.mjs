// SillyTavern chats (.jsonl) brought in: every turn, swipes as other versions,
// MVU variables kept; a long one compacted in parts before it continues.
// And taken out (导出 → SillyTavern 对话记录): a file as SillyTavern writes it, that comes back as the same chat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { normalizeBook } from '../server/worldbook.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { dateOf, humanizedDate, readSillyTavernChat, writeSillyTavernChat } from '../server/st-chat.mjs'

const lines = rows => rows.map(row => JSON.stringify(row)).join('\n')
const header = { user_name: '小舟', character_name: '沈念念', create_date: '2026-08-04@04h35m41s', chat_metadata: { variables: {} } }
const said = (mes, extra = {}) => ({ name: '小舟', is_user: true, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {}, ...extra })
const reply = (mes, extra = {}) => ({ name: '沈念念', is_user: false, is_system: false, send_date: 'August 4, 2026 4:36am', mes, extra: { reasoning: '先想想' }, ...extra })

test('reading: names from the header, hidden messages left out, two in a row as one, swipes and their variables', () => {
  const chat = readSillyTavernChat(lines([
    header,
    reply('「师兄？」', { swipes: ['「师兄？」', '「师兄!」'], swipe_id: 0, variables: [{ stat_data: { 好感: 1 } }, { stat_data: { 好感: 2 } }] }),
    said('我回头。'),
    said('（又看了她一眼）'),
    { name: 'System', is_user: false, is_system: true, mes: '隐藏的备注' },
    reply('她笑了。', { swipes: ['她哭了。', '她笑了。'], swipe_id: 1 }),
  ]))
  assert.equal(chat.userName, '小舟')
  assert.equal(chat.characterName, '沈念念')
  assert.deepEqual(chat.messages.map(m => [m.role, m.selected, m.versions.map(v => v.text)]), [
    ['assistant', 0, ['「师兄？」', '「师兄!」']],
    ['user', 0, ['我回头。\n\n（又看了她一眼）']],
    ['assistant', 1, ['她哭了。', '她笑了。']],
  ])
  assert.deepEqual(chat.messages[0].versions.map(v => v.state), [{ 好感: 1 }, { 好感: 2 }])
  assert.equal(chat.messages[0].versions[0].at, new Date('August 4, 2026 4:36').toISOString())
  // Newer SillyTavern: "unused" in the header, the names on the messages.
  const newer = readSillyTavernChat(lines([{ user_name: 'unused', character_name: 'unused', chat_metadata: {} }, reply('开场'), said('嗯')]))
  assert.deepEqual([newer.userName, newer.characterName], ['小舟', '沈念念'])
  assert.throws(() => readSillyTavernChat('not json'), /SillyTavern/)
  assert.throws(() => readSillyTavernChat(lines([header])), /没有对话消息/)
})

test('reading: the thinking beside a reply comes with its version, two replies made one keep both', () => {
  const chat = readSillyTavernChat(lines([
    header,
    reply('开场。', { extra: {} }),
    said('我回头。', { extra: { reasoning: '不是模型的' } }),
    reply('她笑了。', { swipes: ['她哭了。', '她笑了。', '她走了。'], swipe_id: 1, extra: { reasoning: '选中的' }, swipe_info: [{ extra: { reasoning: '第一版的' } }, { extra: { reasoning: '旧的' } }, { extra: { reasoning: 3 } }] }),
    reply('又说。', { extra: { reasoning: '接着想' } }),
  ]))
  assert.deepEqual(chat.messages.map(m => m.versions.map(v => v.reasoning)), [[undefined], [undefined], ['选中的\n\n接着想']])
  const swipes = readSillyTavernChat(lines([header, said('嗯'), reply('乙', { swipes: ['甲', '乙'], swipe_id: 1, extra: { reasoning: '二' }, swipe_info: [{ extra: { reasoning: '一' } }, {}] })])).messages[1]
  assert.deepEqual(swipes.versions.map(v => v.reasoning), ['一', '二'])
})

test('dates: SillyTavern\'s own format, ISO, epoch ms', () => {
  assert.equal(dateOf('August 4, 2026 4:35pm'), new Date('August 4, 2026 16:35').toISOString())
  assert.equal(dateOf('August 4, 2026 12:05am'), new Date('August 4, 2026 0:05').toISOString())
  assert.equal(dateOf('2026-08-04T04:35:00.000Z'), '2026-08-04T04:35:00.000Z')
  assert.equal(dateOf(0), '1970-01-01T00:00:00.000Z')
  assert.equal(dateOf('someday'), null)
})

async function tavern(t) {
  const asked = []
  const fake = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const json = JSON.parse(raw || '{}')
    asked.push(json)
    const archive = `<剧情存档>\n${`第 ${asked.length} 段存档。`.repeat(40)}\n</剧情存档>`
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ model: 'fake', choices: [{ message: { content: archive } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }))
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-st-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    fake.close()
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true })
  })
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-st', models: ['fake'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ model: `${provider.id}/fake` })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, body) => {
    const res = await fetch(`${base}${pathname}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const card = { spec: 'chara_card_v2', data: { name: '沈念念', description: '小师妹', first_mes: '卡里的开场。', character_book: { entries: [{ keys: ['[InitVar]'], content: '{"好感": 0, "地点": "山门"}', enabled: false, comment: '[InitVar]' }] } } }
  const { id } = (await call('/api/cards/import', { filename: 'card.json', data: Buffer.from(JSON.stringify(card)).toString('base64') })).body
  return { base, asked, call, cardId: id, app }
}

test('importing: every turn on one path, the other swipes beside it, variables kept or replayed, the last unanswered line handed back', async t => {
  const { call, cardId, app } = await tavern(t)
  const text = lines([
    header,
    reply('「师兄？」'),
    said('我回头。'),
    reply('她笑了。', { swipes: ['她哭了。', '她笑了。'], swipe_id: 1, variables: [{ stat_data: { 好感: 1 } }, { stat_data: { 好感: 5 } }] }),
    said('走吧。'),
    reply('<UpdateVariable><JSONPatch>[{"op":"replace","path":"/地点","value":"后山"}]</JSONPatch></UpdateVariable>她跟上来。'),
    said('还没回的一句。'),
  ])
  const view = (await call('/api/chats/import-sillytavern', { cardId, filename: '沈念念 - 2026-08-04@04h35m41s023ms.jsonl', text })).body
  assert.equal(view.title, '沈念念 - 2026-08-04@04h35m41s023ms（导入）')
  assert.deepEqual(view.names, { char: '沈念念', user: '小舟' })
  assert.deepEqual(view.path.map(n => [n.role, n.raw]), [
    ['assistant', '「师兄？」'],
    ['user', '我回头。'],
    ['assistant', '她笑了。'],
    ['user', '走吧。'],
    ['assistant', '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/地点","value":"后山"}]</JSONPatch></UpdateVariable>她跟上来。'],
  ])
  assert.deepEqual(view.imported, { turns: 2, chars: view.path.reduce((sum, n) => sum + n.raw.length, 0), pendingInput: '还没回的一句。' })
  // The swipe the chat was on, its sibling beside it; variables from the swipe, the card's others kept.
  assert.equal(view.path[2].siblingCount, 2)
  assert.equal(view.path[2].siblingIndex, 1)
  assert.deepEqual(view.path[2].state, { 好感: 5, 地点: '山门' })
  assert.equal(view.path[2].reasoning, '先想想')
  // No variables saved: the update block plays as it would have.
  assert.deepEqual(view.path[4].state, { 好感: 5, 地点: '后山' })
  assert.equal(view.path.every(n => n.imported), true)
  assert.equal(view.compactable, 2)
  // A user line answered by nothing of ours: what the model is sent is the line itself.
  const saved = await app.store.getChat(view.id)
  assert.equal(saved.nodes[view.path[1].id].prompt, '我回头。')
})

test('compacting an imported chat: a long history is summarised in parts, each carrying the one before', async t => {
  const { asked, call, cardId } = await tavern(t)
  const long = '雨下了很久。'.repeat(4000) // 24000 characters a reply
  const rows = [header, reply('开场。')]
  for (let i = 0; i < 8; i++) rows.push(said(`第 ${i + 1} 轮。`), reply(long))
  const view = (await call('/api/chats/import-sillytavern', { cardId, filename: 'long.jsonl', text: lines(rows) })).body
  assert.ok(view.imported.chars > 190000)
  const compacted = (await call(`/api/chats/${view.id}/compact`, {})).body
  assert.ok(compacted.path, JSON.stringify(compacted))
  assert.match(compacted.path.at(-1).compaction.summary, /存档/)
  // More than one part, and every part after the first reads the archive so far.
  assert.ok(asked.length >= 2, `${asked.length} requests`)
  assert.ok(asked.slice(1).every(request => JSON.stringify(request.messages).includes('前情提要')))
  assert.ok(asked.every(request => JSON.stringify(request.messages).length < 400000))
})

// Lines as SillyTavern 1.18 writes them (saveChat; texts made up): the header, a player's line, a reply with swipes and MVU.
const ST_HEADER = { chat_metadata: { integrity: '5aac1040-aa05-40f3-8313-8e809c1dac76', variables: { 回合: 3 } }, user_name: 'unused', character_name: 'unused' }
const ST_USER = { name: '小舟', is_user: true, is_system: false, send_date: '2026-08-04T05:36:47.426Z', mes: '我回头。', extra: { isSmallSys: false, token_count: 6, reasoning: '' }, force_avatar: 'User Avatars/user.png' }
const ST_REPLY = {
  name: '沈念念', is_user: false, is_system: false, send_date: '2026-08-26T15:05:12.039Z', mes: '她笑了。', title: '',
  extra: { api: 'deepseek', model: 'deepseek-chat', reasoning: '先想想', token_count: 9 },
  gen_started: '2026-08-26T15:05:10.000Z', gen_finished: '2026-08-26T15:05:12.039Z',
  swipe_id: 1, swipes: ['她哭了。', '她笑了。'],
  swipe_info: [{ send_date: '2026-08-26T15:05:00.000Z', extra: {} }, { send_date: '2026-08-26T15:05:12.039Z', gen_started: '2026-08-26T15:05:10.000Z', gen_finished: '2026-08-26T15:05:12.039Z', extra: {} }],
  variables: [{ initialized_lorebooks: { 沈念念: [] }, stat_data: { 好感: 1 }, schema: '' }, { initialized_lorebooks: { 沈念念: [] }, stat_data: { 好感: 5 }, schema: '' }],
}

test('writing: a file as SillyTavern writes it, that reads back as the same messages', () => {
  const messages = [
    { role: 'assistant', selected: 0, versions: [{ text: '「师兄？」', state: { 好感: 0 }, at: '2026-08-04T04:35:00.000Z' }] },
    { role: 'user', selected: 0, versions: [{ text: '我回头。', state: null, at: '2026-08-04T04:36:00.000Z' }] },
    { role: 'assistant', selected: 1, versions: [{ text: '她哭了。', state: { 好感: 1 }, at: '2026-08-04T04:37:00.000Z' }, { text: '她笑了。', state: { 好感: 5 }, at: '2026-08-04T04:38:00.000Z', reasoning: '先想想', model: 'p/fake' }] },
    { role: 'user', selected: 0, hidden: true, versions: [{ text: '（不发的一句）', state: null, at: '2026-08-04T04:39:00.000Z' }] },
    { role: 'assistant', selected: 0, hidden: true, versions: [{ text: '（不发的回复）', state: { 好感: 5 }, at: '2026-08-04T04:40:00.000Z' }] },
    { role: 'user', selected: 0, versions: [{ text: '走吧。', state: null, at: '2026-08-04T04:41:00.000Z' }] },
    { role: 'assistant', selected: 0, versions: [{ text: '她跟上来。', state: {}, at: 'not a date' }] },
  ]
  const text = writeSillyTavernChat({ userName: '小舟', characterName: '沈念念', createdAt: '2026-08-04T04:35:41.023Z', chatVars: { 回合: 3 }, books: ['沈念念', '沈念念', ''], messages })
  const rows = text.split('\n').map(line => JSON.parse(line))
  assert.equal(rows.length, 8)
  // The header: what SillyTavern's import checks for and reads (chat_metadata), the names and date as older versions wrote them.
  assert.deepEqual(rows[0], { user_name: '小舟', character_name: '沈念念', create_date: humanizedDate('2026-08-04T04:35:41.023Z'), chat_metadata: { variables: { 回合: 3 } } })
  assert.match(rows[0].create_date, /^\d{4}-\d{2}-\d{2}@\d{2}h\d{2}m\d{2}s\d{3}ms$/)
  // Every line carries the fields SillyTavern writes, and none it does not.
  const keys = row => Object.keys(row).sort()
  for (const row of rows.slice(1)) {
    for (const key of keys(row)) assert.ok(key in (row.is_user ? ST_USER : ST_REPLY), `${key} is not SillyTavern's`)
    for (const key of ['name', 'is_user', 'is_system', 'send_date', 'mes', 'extra']) assert.ok(key in row, key)
    assert.match(row.send_date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
    if (!row.is_user) for (const key of ['swipe_id', 'swipes', 'swipe_info']) assert.ok(key in row, key)
  }
  const reply = rows[3]
  assert.deepEqual([reply.name, reply.mes, reply.swipe_id, reply.swipes], ['沈念念', '她笑了。', 1, ['她哭了。', '她笑了。']])
  assert.deepEqual(reply.swipe_info.map(info => info.send_date), ['2026-08-04T04:37:00.000Z', '2026-08-04T04:38:00.000Z'])
  assert.deepEqual(reply.extra, { model: 'p/fake', reasoning: '先想想' })
  // MVU's own shape, one set per swipe, the books named once.
  assert.deepEqual(reply.variables, [{ stat_data: { 好感: 1 }, initialized_lorebooks: { 沈念念: [] } }, { stat_data: { 好感: 5 }, initialized_lorebooks: { 沈念念: [] } }])
  assert.deepEqual(Object.keys(reply.variables[0]).sort(), Object.keys(ST_REPLY.variables[0]).filter(key => key !== 'schema').sort())
  // A player's line has no swipes, as in SillyTavern; a hidden round is is_system on both, as /hide leaves it.
  assert.equal('swipes' in rows[2], false)
  assert.deepEqual([rows[4].is_system, rows[5].is_system, rows[6].is_system], [true, true, false])
  // No variables at all: none written. An unreadable date: the message's own.
  assert.equal('variables' in rows[7], false)
  assert.equal(rows[7].swipe_info[0].send_date, rows[7].send_date)

  const back = readSillyTavernChat(text)
  assert.deepEqual([back.userName, back.characterName, back.chatVars], ['小舟', '沈念念', { 回合: 3 }])
  assert.deepEqual(back.messages.map(m => [m.role, m.selected, Boolean(m.hidden), m.versions.map(v => [v.text, v.state])]), messages.map(m => [m.role, m.selected, Boolean(m.hidden), m.versions.map(v => [v.text, v.state && Object.keys(v.state).length ? v.state : null])]))
  assert.deepEqual(back.messages[2].versions.map(v => v.reasoning), [undefined, '先想想'])
})

test('reading what SillyTavern wrote: a /hide round comes in hidden, a lone hidden line or a note stays out, the chat\'s variables come along', () => {
  const chat = readSillyTavernChat(lines([
    ST_HEADER,
    reply('开场'),
    ST_USER,
    { ...ST_REPLY },
    { ...ST_USER, mes: '藏起来的一句', is_system: true },
    { ...ST_REPLY, mes: '藏起来的回复', swipes: ['藏起来的回复'], swipe_id: 0, swipe_info: [{}], variables: [{ stat_data: { 好感: 6 } }], is_system: true },
    { ...ST_USER, mes: '只藏了这一句', is_system: true },
    { name: 'SillyTavern System', is_user: false, is_system: true, mes: '系统提示', extra: { type: 'help' } },
    { ...ST_USER, mes: '接着说' },
    reply('好。'),
  ]))
  assert.deepEqual(chat.chatVars, { 回合: 3 })
  assert.deepEqual(chat.messages.map(m => [m.role, m.versions[m.selected].text, Boolean(m.hidden)]), [
    ['assistant', '开场', false],
    ['user', '我回头。', false],
    ['assistant', '她笑了。', false],
    ['user', '藏起来的一句', true],
    ['assistant', '藏起来的回复', true],
    ['user', '接着说', false],
    ['assistant', '好。', false],
  ])
  assert.deepEqual(chat.messages[2].versions.map(v => v.state), [{ 好感: 1 }, { 好感: 5 }])
})

test('exporting a chat: the file SillyTavern imports, and importing it back gives the same chat', async t => {
  const { call, cardId, app } = await tavern(t)
  const text = lines([
    ST_HEADER,
    reply('「师兄？」', { variables: [{ stat_data: { 好感: 0, 地点: '山门' } }] }),
    said('我回头。'),
    reply('她笑了。', { swipes: ['她哭了。', '她笑了。', '她走了。'], swipe_id: 1, variables: [{ stat_data: { 好感: 1, 地点: '山门' } }, { stat_data: { 好感: 5, 地点: '山门' } }, { stat_data: { 好感: -1, 地点: '山门' } }] }),
    said('（不想让模型看见的一句）'),
    reply('（这一轮会被隐藏）'),
    said('走吧。'),
    reply('<UpdateVariable><JSONPatch>[{"op":"replace","path":"/地点","value":"后山"}]</JSONPatch></UpdateVariable>她跟上来。'),
  ])
  const first = (await call('/api/chats/import-sillytavern', { cardId, filename: '沈念念 - 2026-08-04@04h35m41s023ms.jsonl', text })).body
  assert.deepEqual((await app.store.getChat(first.id)).frameVars, { 回合: 3 })
  const hidden = (await call(`/api/chats/${first.id}/hide`, { nodeId: first.path[4].id })).body
  assert.equal(hidden.path[4].hidden, true)

  const exported = await call(`/api/chats/${first.id}/sillytavern`)
  assert.equal(exported.status, 200)
  assert.equal(exported.body.filename, '沈念念 - 2026-08-04@04h35m41s023ms.jsonl')
  const rows = exported.body.text.split('\n').map(line => JSON.parse(line))
  // SillyTavern's own check before it takes a .jsonl (chats.js /import): the header has user_name, name or chat_metadata.
  assert.ok(rows[0].user_name !== undefined || rows[0].name !== undefined || rows[0].chat_metadata !== undefined)
  assert.deepEqual([rows[0].user_name, rows[0].character_name, rows[0].chat_metadata], ['小舟', '沈念念', { variables: { 回合: 3 } }])
  assert.deepEqual(rows.slice(1).map(row => [row.is_user, row.is_system, row.mes]), [
    [false, false, '「师兄？」'],
    [true, false, '我回头。'],
    [false, false, '她笑了。'],
    [true, true, '（不想让模型看见的一句）'],
    [false, true, '（这一轮会被隐藏）'],
    [true, false, '走吧。'],
    [false, false, '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/地点","value":"后山"}]</JSONPatch></UpdateVariable>她跟上来。'],
  ])
  assert.deepEqual([rows[3].swipe_id, rows[3].swipes], [1, ['她哭了。', '她笑了。', '她走了。']])
  assert.equal(rows[3].extra.reasoning, '先想想')
  assert.deepEqual(rows[3].variables.map(set => set.stat_data), [{ 好感: 1, 地点: '山门' }, { 好感: 5, 地点: '山门' }, { 好感: -1, 地点: '山门' }])
  // The card's own book, as this app names it and as SillyTavern does: MVU leaves its [InitVar] alone.
  const card = await app.store.getCard(cardId)
  assert.deepEqual(Object.keys(rows[3].variables[0].initialized_lorebooks).sort(), [card.book.name, "沈念念's Lorebook"].sort())
  // The update block's result, carried as variables: SillyTavern's MVU goes on from there.
  assert.deepEqual(rows[7].variables[0].stat_data, { 好感: 5, 地点: '后山' })

  // Back in: the same chat.
  const second = (await call('/api/chats/import-sillytavern', { cardId, filename: exported.body.filename, text: exported.body.text })).body
  const shape = view => view.path.map(n => ({ role: n.role, raw: n.raw, state: n.role === 'assistant' ? n.state : null, siblings: [n.siblingIndex, n.siblingCount], hidden: Boolean(n.hidden), createdAt: n.createdAt }))
  assert.deepEqual(shape(second), shape(hidden))
  assert.deepEqual((await app.store.getChat(second.id)).frameVars, { 回合: 3 })
  assert.deepEqual(second.names, first.names)
  // And again: the file comes out the same.
  const again = await call(`/api/chats/${second.id}/sillytavern`)
  assert.deepEqual(again.body.text.split('\n').slice(1), exported.body.text.split('\n').slice(1))
  assert.equal((await call('/api/chats/nope/sillytavern')).status, 404)
})

test('exporting: other branches and deleted messages stay out, a deleted version is no swipe', async t => {
  const { call, cardId, app } = await tavern(t)
  const view = (await call('/api/chats/import-sillytavern', { cardId, filename: 'x.jsonl', text: lines([header, reply('开场。'), said('第一句。'), reply('甲。', { swipes: ['甲。', '乙。', '丙。'], swipe_id: 0 }), said('第二句。'), reply('丁。')]) })).body
  const chat = await app.store.getChat(view.id)
  // The player's first line edited and sent again on another branch, not the one on screen.
  chat.nodes.other = { id: 'other', parent: 'root', role: 'user', text: '另一支。', sel: null, createdAt: '2026-08-05T00:00:00.000Z' }
  chat.nodes.root.sel = view.path[1].id
  const versions = Object.values(chat.nodes).filter(node => node.parent === view.path[1].id)
  versions.find(node => node.text === '乙。').deleted = true
  await app.store.saveChat(chat)
  await call(`/api/chats/${view.id}/delete-message`, { nodeId: view.path[3].id })
  const rows = (await call(`/api/chats/${view.id}/sillytavern`)).body.text.split('\n').map(line => JSON.parse(line))
  assert.deepEqual(rows.slice(1).map(row => row.mes), ['开场。', '第一句。', '甲。', '丁。'])
  assert.deepEqual(rows[3].swipes, ['甲。', '丙。'])
  // Two replies in a row there: SillyTavern keeps them so; brought back here, they are one turn.
  const back = readSillyTavernChat(rows.map(row => JSON.stringify(row)).join('\n'))
  assert.deepEqual(back.messages.map(m => m.versions[m.selected].text), ['开场。', '第一句。', '甲。\n\n丁。'])
})

/** A lorebook a card's script makes in the chat, as its frame asks for it. */
async function ownBook(base, chatId, name, entries) {
  for (const body of [{ action: 'create', name }, ...(entries.length ? [{ action: 'replace', name, entries }] : [])]) {
    const res = await fetch(`${base}/api/chats/${chatId}/worldbook`, { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    assert.equal(res.status, 200, name)
  }
}

test('exporting: a chat\'s own lorebooks go along as SillyTavern\'s lorebook files, the bound one named in the chat; without any the file is as it was', async t => {
  const { base, call, cardId, app } = await tavern(t)
  const view = (await call('/api/chats/import-sillytavern', { cardId, filename: 'x.jsonl', text: lines([{ ...header, chat_metadata: { variables: { 回合: 3 } } }, reply('开场。'), said('第一句。'), reply('她笑了。')]) })).body
  const plain = (await call(`/api/chats/${view.id}/sillytavern`)).body
  assert.deepEqual(Object.keys(plain).sort(), ['filename', 'text'])
  assert.deepEqual(JSON.parse(plain.text.split('\n')[0]).chat_metadata, { variables: { 回合: 3 } })
  // One with nothing in it is nothing to take along.
  await ownBook(base, view.id, '空的', [])
  const empty = (await call(`/api/chats/${view.id}/sillytavern`)).body
  assert.deepEqual([Object.keys(empty).sort(), empty.text.split('\n')[0]], [['filename', 'text'], plain.text.split('\n')[0]])

  await ownBook(base, view.id, '记忆', [{ name: '伞', content: '她把伞忘在渡口。', strategy: { type: 'constant' } }, { name: '灯', content: '灯是红的。', strategy: { type: 'selective', keys: ['灯'] } }])
  await ownBook(base, view.id, '关系', [{ name: '师兄', content: '还在生气。', strategy: { type: 'constant' } }])
  const { worlds, text, filename } = (await call(`/api/chats/${view.id}/sillytavern`)).body
  assert.deepEqual([filename, worlds.map(world => [world.name, world.filename])], [plain.filename, [['记忆', '记忆.json'], ['关系', '关系.json']]])
  const file = JSON.parse(worlds[0].text)
  // As SillyTavern's own import takes it (worldinfo.js /import: `entries` in it), its entries in its names.
  assert.deepEqual(Object.values(file.entries).map(e => [e.uid, e.comment, e.key, e.content, e.constant, e.disable]), [[0, '伞', [], '她把伞忘在渡口。', true, false], [1, '灯', ['灯'], '灯是红的。', false, false]])
  assert.equal(normalizeBook(file, 'x', { standalone: true }).entries.length, 2)
  // SillyTavern's chat lorebook: chat_metadata.world_info. The first, till the script bound one.
  const [head, ...rows] = text.split('\n')
  assert.deepEqual(JSON.parse(head).chat_metadata, { variables: { 回合: 3 }, world_info: '记忆' })
  assert.equal(rows.length, plain.text.split('\n').length - 1)
  const chat = await app.store.getChat(view.id)
  chat.boundBook = '关系'
  await app.store.saveChat(chat)
  assert.equal(JSON.parse((await call(`/api/chats/${view.id}/sillytavern`)).body.text.split('\n')[0]).chat_metadata.world_info, '关系')
  // A name no file can have: SillyTavern calls the book by its file's name, so the chat does too.
  await ownBook(base, view.id, '甲|乙：录', [{ name: '灯', content: '灯灭了。', strategy: { type: 'constant' } }])
  const named = await app.store.getChat(view.id)
  named.boundBook = '甲|乙：录'
  await app.store.saveChat(named)
  const odd = (await call(`/api/chats/${view.id}/sillytavern`)).body
  assert.deepEqual([JSON.parse(odd.text.split('\n')[0]).chat_metadata.world_info, odd.worlds.at(-1).filename], ['甲 乙：录', '甲 乙：录.json'])
  // Brought back in here, it is the same chat.
  assert.equal((await call('/api/chats/import-sillytavern', { cardId, filename, text })).body.path.length, 3)
})

test('导出对话 on the page: the chat file, and its own lorebook beside it, said so (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 120000 }, async t => {
  const { base, call, cardId, app } = await tavern(t)
  await app.store.saveSettings({ privacyNotice: 1 })
  const view = (await call('/api/chats/import-sillytavern', { cardId, filename: '雨夜.jsonl', text: lines([header, reply('开场。'), said('第一句。'), reply('她笑了。')]) })).body
  const page = await openPage('about:blank', { width: 1280, height: 860 })
  t.after(() => page.close())
  // What the page saves, kept in place of a download.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.saved = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) return click.call(this); const name = this.download; fetch(this.href).then(answer => answer.text()).then(text => saved.push([name, text])) }" })
  await page.cdp('Page.navigate', { url: `${base}/#chat=${view.id}` })
  await page.until("document.querySelector('#transcript .msg')")
  const save = async files => {
    await page.evaluate('saved.length = 0')
    await page.clickWhen("[...document.querySelectorAll('#chat-list li')].find(li => li.textContent.includes('雨夜'))?.querySelector('[title^=\"导出这段对话\"]')")
    await page.clickWhen("[...document.querySelectorAll('[role^=menuitem]')].find(one => one.textContent.includes('SillyTavern 对话记录'))")
    await page.until(`saved.length === ${files}`)
    return page.evaluate('saved')
  }
  const toast = "(document.querySelector('.toast:not([hidden])')?.textContent ?? '')"
  assert.deepEqual((await save(1)).map(([name]) => name), ['雨夜.jsonl'])
  assert.match(await page.evaluate(toast), /已导出「雨夜.jsonl」/)
  await ownBook(base, view.id, '记忆', [{ name: '伞', content: '她把伞忘在渡口。', strategy: { type: 'constant' } }])
  const files = Object.fromEntries(await save(2))
  assert.deepEqual(Object.keys(files).sort(), ['记忆.json', '雨夜.jsonl'].sort())
  assert.equal(JSON.parse(files['记忆.json']).entries[0].content, '她把伞忘在渡口。')
  assert.match(await page.evaluate(toast), /对话记录旁边还存了「记忆\.json」.*「世界信息」/)
  if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, 'st-export.png'), await page.screenshot())
})

test('导出对话 in CicaTavern.app: one save panel after another, each file said to be saved only when it is (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 120000 }, async t => {
  const { base, call, cardId, app } = await tavern(t)
  await app.store.saveSettings({ privacyNotice: 1 })
  const view = (await call('/api/chats/import-sillytavern', { cardId, filename: '雨夜.jsonl', text: lines([header, reply('开场。'), said('第一句。'), reply('她笑了。')]) })).body
  for (const name of ['记忆', '关系', '地图']) await ownBook(base, view.id, name, [{ name: '伞', content: `${name}里的一条。`, strategy: { type: 'constant' } }])
  const page = await openPage('about:blank', { width: 1280, height: 860 })
  t.after(() => page.close())
  // The app's shell (launcher/mac/main.swift): a download opens its panel, and how it went is told without saying of which.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.cicatavernNative = Object.freeze({ saves: true, pageZoom: true, quit: true }); window.panels = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) return click.call(this); panels.push(this.download) }" })
  await page.cdp('Page.navigate', { url: `${base}/#chat=${view.id}` })
  await page.until("document.querySelector('#transcript .msg')")
  await page.clickWhen("[...document.querySelectorAll('#chat-list li')].find(li => li.textContent.includes('雨夜'))?.querySelector('[title^=\"导出这段对话\"]')")
  await page.clickWhen("[...document.querySelectorAll('[role^=menuitem]')].find(one => one.textContent.includes('SillyTavern 对话记录'))")
  const toast = "(document.querySelector('.toast:not([hidden])')?.textContent ?? '')"
  // The panels opened so far, once there are `count`: no more of them come while the last one is open.
  const panels = async count => {
    await page.until(`panels.length >= ${count}`)
    await new Promise(resolve => setTimeout(resolve, 300))
    return page.evaluate('panels')
  }
  const answer = state => page.evaluate(`dispatchEvent(new CustomEvent('cicatavern-save', { detail: { state: '${state}' } }))`)
  assert.deepEqual(await panels(1), ['雨夜.jsonl'])
  assert.doesNotMatch(await page.evaluate(toast), /已导出|还存了/)
  await answer('saved')
  assert.deepEqual(await panels(2), ['雨夜.jsonl', '记忆.json'])
  assert.match(await page.evaluate(toast), /已导出「雨夜.jsonl」/)
  await answer('saved')
  assert.deepEqual((await panels(3)).slice(2), ['关系.json'])
  assert.match(await page.evaluate(toast), /还存了「记忆\.json」/)
  // One cancelled: the next still comes, and it is not named among the saved ones.
  await answer('cancelled')
  assert.deepEqual((await panels(4)).slice(3), ['地图.json'])
  await answer('saved')
  await page.until(`${toast}.includes('还存了「记忆.json、地图.json」')`)
})

test('a hidden round followed by a reply that is not hidden (a group chat, or lines deleted): the round stays hidden, the reply its own (the release check on 7dbcef5)', () => {
  const hide = { is_system: true }
  const chat = readSillyTavernChat(lines([
    header,
    reply('开场。'),
    said('第一句。'),
    reply('第一回。'),
    said('藏起来的话。', hide),
    reply('藏起来的回。', hide),
    reply('另一个角色说的。'),
  ]))
  const turns = chat.messages.map(m => [m.role, m.versions[m.selected].text, Boolean(m.hidden)])
  assert.deepEqual(turns, [
    ['assistant', '开场。', false],
    ['user', '第一句。', false],
    ['assistant', '第一回。', false],
    ['user', '藏起来的话。', true],
    ['assistant', '藏起来的回。', true],
    ['user', '', false],
    ['assistant', '另一个角色说的。', false],
  ])
})
