// What a card's script injects as part of the player's next message (injectPrompts … { withMessage: true }, plans/97): the
// player read the letter on a 3D stage, and the line they send next says so. Kept with that message: 编辑重发 sends it
// anew with the message's new version, and the card reads back which were sent on this branch. One injected without it is
// as it always was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { afterTurn, bringBack, injectPrompts, injectionsOf, onceOf, uninjectPrompts, withMessage } from '../server/injections.mjs'
import { chatMessages } from '../server/plugin-api.mjs'
import { instance } from './sync-helpers.mjs'

const LETTER = { id: '读信', label: '看了信', position: 'in_chat', depth: 0, role: 'user', content: '（刚才在画面里，请铃兰读了信。）' }

test('part of the message: for one turn, kept as it was made, and put back only where it is not there again', () => {
  const chat = {}
  injectPrompts(chat, [LETTER], { withMessage: true, from: 'card:a' })
  injectPrompts(chat, [LETTER], { withMessage: true, from: 'card:a', writing: true })
  injectPrompts(chat, [{ id: '天气', content: '下雨' }], { once: true, from: 'card:a' })
  injectPrompts(chat, [{ id: '规矩', content: '每轮' }], { from: 'card:b' })
  const kept = withMessage(onceOf(chat))
  assert.deepEqual(kept.map(one => [one.id, one.once, one.again]), [['读信', true, undefined]])
  const path = [{ id: 'root' }, { id: 'u', sentWith: kept }]
  assert.deepEqual(injectionsOf(chat, path, 'card:a'), {
    waiting: [{ id: '读信', once: true, withMessage: true }, { id: '天气', once: true, withMessage: false }],
    sent: [{ nodeId: 'u', id: '读信' }],
  })
  assert.deepEqual(injectionsOf(chat, path, 'card:b'), { waiting: [{ id: '规矩', once: false, withMessage: false }], sent: [] })
  const again = { scriptInjections: [{ ...LETTER, content: '又读了一遍' }] }
  bringBack(again, path[1])
  assert.deepEqual(again.scriptInjections.map(one => one.content), ['又读了一遍'])
  const fresh = {}
  bringBack(fresh, path[1])
  assert.deepEqual(fresh.scriptInjections, kept)
  bringBack(fresh, undefined)
  assert.equal(fresh.scriptInjections.length, 1)
})

test('it has its place: after the reply it was done at or another version of it, not from an earlier one; done while a reply is written, at that reply', () => {
  const chat = { nodes: { root: { id: 'root' }, u: { id: 'u', parent: 'root' }, a: { id: 'a', parent: 'u' }, a2: { id: 'a2', parent: 'u' } } }
  injectPrompts(chat, [LETTER], { withMessage: true, from: 'card:a', at: 'a' })
  injectPrompts(chat, [{ id: '天气', content: '下雨' }], { once: true, from: 'card:a', at: 'a' })
  const goes = parent => onceOf(chat, parent).map(one => one.id)
  assert.deepEqual([goes('a'), goes('a2'), goes('root')], [['读信', '天气'], ['读信', '天气'], ['天气']])
  const waiting = tip => injectionsOf(chat, [{ id: tip, role: 'assistant' }], 'card:a').waiting.map(one => one.id)
  assert.deepEqual([waiting('a2'), waiting('root')], [['读信', '天气'], ['天气']])
  // Sent after `a`; meanwhile the player lit the lamp.
  const sent = onceOf(chat, 'a')
  injectPrompts(chat, [{ id: '点灯', content: '灯亮了' }], { withMessage: true, from: 'card:a', at: 'a', writing: true })
  chat.nodes.b = { id: 'b', parent: 'v' }
  afterTurn(chat, sent, { parent: 'a', reply: 'b' })
  assert.deepEqual([onceOf(chat, 'b'), onceOf(chat, 'a')].map(list => list.map(one => one.id)), [['点灯'], []])
})

test('a later act of the same id waits for its own reply when an earlier message is sent anew', () => {
  const chat = { nodes: { a: { parent: 'u' }, other: { parent: 'u' }, b: { parent: 'v' } } }
  injectPrompts(chat, LETTER, { at: 'a', withMessage: true })
  const message = { parent: 'a', sentWith: withMessage(onceOf(chat, 'a')) }
  injectPrompts(chat, { ...LETTER, content: '后来' }, { at: 'b', withMessage: true })
  bringBack(chat, message)
  const sent = onceOf(chat, 'a')
  assert.deepEqual(sent.map(one => one.content), [LETTER.content])
  afterTurn(chat, sent, { parent: 'a', reply: 'new' })
  assert.deepEqual(onceOf(chat, 'b').map(one => one.content), ['后来'])
  assert.equal(chat.scriptInjections.length, 1)
  bringBack(chat, message)
  assert.ok(uninjectPrompts(chat, LETTER.id))
  assert.equal(chat.scriptInjections, undefined)
  injectPrompts(chat, { ...LETTER, content: '另一个版本' }, { at: 'other', withMessage: true })
  bringBack(chat, message)
  assert.deepEqual(onceOf(chat, 'a').map(one => one.content), ['另一个版本'])
})

test('global script names may have spaces but not line breaks', () => {
  for (const from of ['global:My Stage', 'global:My\nStage', 'global:My\rStage', 'card:My Stage']) {
    const chat = {}
    injectPrompts(chat, LETTER, { from, withMessage: true })
    assert.equal(chat.scriptInjections[0].from, from === 'global:My Stage' ? from : undefined)
  }
})

test('a roll the message was settled by is told with it, its numbers only', () => {
  const nodes = {
    root: { id: 'root', role: 'assistant', text: '门锁着。', parent: null, sel: 'u' },
    u: { id: 'u', role: 'user', text: '撬锁', parent: 'root', sel: 'a', check: { stat: '敏捷', roll: 17, modifier: 2, total: 19, dc: 15, tier: 'success', ails: [{ name: '手伤', by: -1 }] } },
    a: { id: 'a', role: 'assistant', text: '开了。', parent: 'u', sel: null },
  }
  const { messages } = chatMessages({ nodes })
  assert.deepEqual(messages.map(one => one.check), [undefined, { roll: 17, stat: '敏捷', modifier: 2, total: 19, dc: 15, tier: 'success' }, undefined])
})

test('sent with the message, sent anew with its new version, and read back for the branch that is open', async t => {
  const sent = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    sent.push(JSON.parse(body).messages.at(-1).content)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: `回复${sent.length}` }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => { model.closeAllConnections(); model.close() })
  const app = await instance(t)
  const post = (path, body, method = 'POST') => app.ok(path, { method, body })
  const provider = await post('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await post('/api/settings', { model: `${provider.id}/writer`, autoFillChoices: false }, 'PUT')
  const card = await post('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '铃兰', first_mes: '你好。' } })).toString('base64') })
  const opened = await post('/api/chats', { cardId: card.id })
  const at = `/api/chats/${opened.id}`
  const from = `card:${card.id}`
  const inject = (prompts, how) => post(`${at}/injections`, { prompts, from, ...how })
  const own = async () => (await post(`${at}/frame-api`, { what: 'injections', args: { from } })).value
  const turn = async body => {
    assert.match(String(await post(`${at}/turn`, body)), /"type":"done"/)
    return (await app.ok(at)).path
  }
  await inject([LETTER], { withMessage: true })
  await inject([{ id: '天气', content: '外面下雨' }], { once: true })
  const first = await turn({ parentId: 'root', input: '信里写了什么？' })
  assert.match(sent[0], /读了信[\s\S]*外面下雨|外面下雨[\s\S]*读了信/)
  const asked = first.at(-2)
  assert.deepEqual(await own(), { waiting: [], sent: [{ nodeId: asked.id, id: '读信' }] })
  // The page is told of them in words: the script's own, or how the words begin.
  assert.deepEqual(asked.acts, [{ id: '读信', from, label: '看了信', text: LETTER.content }])
  const { acts } = await inject([{ id: '摸头', content: '（刚才在画面里，你摸了摸铃兰的头，又替她理了理发带。）' }], { withMessage: true })
  assert.deepEqual(acts.map(one => one.label), ['刚才在画面里，你摸了摸铃兰的头，又…'])
  assert.deepEqual((await app.ok(at)).acts, acts)
  assert.deepEqual((await post(`${at}/injections`, { uninject: ['摸头'] })).acts, [])
  const replyId = first[first.length - 1].id
  await post(`${at}/delete-message`, { nodeId: replyId })
  await inject([LETTER], { withMessage: true })
  assert.deepEqual((await app.ok(at)).acts.map(one => one.id), ['读信'])
  assert.deepEqual((await own()).waiting.map(one => one.id), ['读信'])
  await post(`${at}/delete-message`, { nodeId: asked.id })
  assert.deepEqual((await own()).sent, [])
  await post(`${at}/injections`, { uninject: [LETTER.id] })
  for (const nodeId of [asked.id, replyId]) await post(`${at}/delete-message`, { nodeId, deleted: false })
  await turn({ parentId: first.at(-1).id, input: '我记住了。' })
  assert.doesNotMatch(sent[1], /读了信|外面下雨/)
  assert.equal((await own()).sent.length, 1)
  // 编辑重发: part of the message, so with its new version; what only went along that turn does not come again.
  const anew = await turn({ parentId: 'root', input: '信里说了什么？', resends: asked.id })
  assert.match(sent[2], /读了信/)
  assert.doesNotMatch(sent[2], /外面下雨/)
  assert.deepEqual(await own(), { waiting: [], sent: [{ nodeId: anew.at(-2).id, id: '读信' }] })
  // What the player took off over the input box is not sent anew.
  await turn({ parentId: 'root', input: '信呢？', resends: anew.at(-2).id, without: ['读信'] })
  assert.doesNotMatch(sent[3], /读了信/)
  // Another message from the same place is not that one's new version: nothing was read there; nor does what was done
  // further on, and not sent yet, go with one from here.
  await inject([{ ...LETTER, id: '点灯', content: '（灯亮了。）' }], { withMessage: true })
  assert.deepEqual((await own()).waiting.map(one => one.id), ['点灯'])
  await turn({ parentId: 'root', input: '先不看信。' })
  assert.doesNotMatch(sent[4], /读了信|灯亮了/)
  assert.deepEqual(await own(), { waiting: [], sent: [] })
  // And back on the first branch.
  await post(`${at}/select`, { nodeId: first.at(-1).id })
  assert.deepEqual((await own()).sent, [{ nodeId: asked.id, id: '读信' }])
})
