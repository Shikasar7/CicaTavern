// 补写变量 and 修好这轮变量 ask in the conversation as it is (askInContext) and say to follow the card's variable rules.
// Rules at a @深度 go with each turn's message and are out of the history after it: the question had none of them, from
// 2.7.0 on (found 2026-12-28). They go with the question now; what the model still reads elsewhere is not sent twice.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { instance } from './sync-helpers.mjs'
import { fillInstruction, fixInstruction } from '../server/mvu.mjs'

const entry = (id, comment, content, more = {}) => ({ id, uid: id, keys: [], comment, content, constant: true, enabled: true, insertion_order: id, position: 'before_char', extensions: {}, ...more })
const at = depth => ({ extensions: { position: 4, depth } })
const ENTRIES = [
  entry(1, '[InitVar]', '{"好感":[10,"好感"]}', { enabled: false }),
  entry(2, '变量总则', 'INPREFIX 变量总则。'),
  entry(3, '变量输出格式', 'ATZERO 结尾输出 <UpdateVariable>。', at(0)),
  entry(4, '更新要求', 'ATFOUR 写 <JSONPatch>。', at(4)),
  entry(5, '灯塔', 'SCENERY 灯塔。', at(4)),
  entry(6, '变量现值', 'TEMPLATE 好感{{getvar::stat_data.好感}}。'),
  entry(7, '茶的变量', 'BYKEY 喝茶好感加一。', { constant: false, keys: ['茶'], ...at(3) }),
  entry(8, '酒的变量', 'OTHERKEY 喝酒。', { constant: false, keys: ['酒'], ...at(3) }),
]
const count = (text, mark) => text.split(`${mark} `).length - 1

async function setup(t) {
  const asked = []
  let reply = '她点头。'
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    asked.push(body.messages.map(m => String(m.content)))
    const filling = /只输出这一个 <UpdateVariable>/.test(asked.at(-1).at(-1))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: filling ? '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/好感","value":12}]</JSONPatch></UpdateVariable>' : reply }, finish_reason: 'stop' }], usage: {} }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => { model.closeAllConnections(); model.close() })
  const a = await instance(t)
  const { ok, app } = a
  const provider = await ok('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] } })
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1, model: `${provider.id}/writer`, autoFillUpdate: false, autoFillChoices: false } })
  const card = await ok('/api/cards/import', { method: 'POST', body: { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '雨夜。', extensions: {}, character_book: { name: '书', entries: ENTRIES } } })).toString('base64') } })
  const chat = await ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const tip = async () => (await ok(`/api/chats/${chat.id}`)).path.at(-1)
  const turn = async input => {
    const res = await fetch(`${a.base}/api/chats/${chat.id}/turn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ parentId: (await tip()).id, input }) })
    assert.match(await res.text(), /"type":"done"/)
    return asked.at(-1)
  }
  /** → the question's messages. */
  const ask = async what => {
    const seen = asked.length
    await ok(`/api/chats/${chat.id}/nodes/${(await tip()).id}/${what}`, { method: 'POST' })
    assert.equal(asked.length, seen + 1)
    return asked.at(-1)
  }
  return { ok, app, chat, asked, turn, ask, tip, says: text => { reply = text } }
}

test('补写变量: the rules at a depth go with the question, the turn\'s own by keyword too; the rest is as the history has it', async t => {
  const { turn, ask, tip } = await setup(t)
  const sent = await turn('来一壶茶')
  assert.deepEqual(['INPREFIX', 'ATZERO', 'ATFOUR', 'SCENERY', 'TEMPLATE', 'BYKEY'].map(mark => count(sent.join('\n'), mark)), [1, 1, 1, 1, 1, 1])
  const messages = await ask('fill-update')
  const whole = messages.join('\n')
  assert.deepEqual(['INPREFIX', 'ATZERO', 'ATFOUR', 'TEMPLATE', 'BYKEY'].map(mark => count(whole, mark)), [1, 1, 1, 1, 1], 'each rule once')
  assert.deepEqual(['SCENERY', 'OTHERKEY'].map(mark => count(whole, mark)), [0, 0], 'only rules, and only this turn\'s')
  // In the question alone: what is ahead of it reads as before, so the provider's cache still hits.
  const question = messages.at(-1)
  assert.match(question, /^<变量规则>\n【变量输出格式】\nATZERO/)
  assert.match(question, /按上面 <变量规则> 和系统提示里这张卡的变量更新规则/)
  assert.equal(messages[0], sent[0])
  assert.doesNotMatch(messages.slice(0, -1).join('\n'), /<变量规则>/)
  assert.deepEqual((await tip()).state.好感, [12, '好感'])
})

test('修好这轮变量: the same', async t => {
  const { turn, ask, says } = await setup(t)
  says('她点头。\n<UpdateVariable><JSONPatch>[{"op":"replace","path":"/好感度","value":11}]</JSONPatch></UpdateVariable>')
  await turn('你好')
  const whole = (await ask('fix-update')).join('\n')
  assert.deepEqual(['INPREFIX', 'ATZERO', 'ATFOUR', 'BYKEY'].map(mark => count(whole, mark)), [1, 1, 1, 0])
})

test('an older chat with its rules in the prefix is asked as before; rebuilt since the turn, it gets what left the prefix', async t => {
  const { ok, app, chat, turn, ask, tip } = await setup(t)
  await app.store.withChat(chat.id, async () => {
    const old = await app.store.getChat(chat.id)
    delete old.loreAtDepth
    old.systemPrompt += '\n\nATZERO 结尾输出 <UpdateVariable>。\n\nATFOUR 写 <JSONPatch>。'
    await app.store.saveChat(old)
  })
  await turn('你好')
  const reply = structuredClone((await app.store.getChat(chat.id)).nodes[(await tip()).id])
  const before = await ask('fill-update')
  assert.equal(before.at(-1), fillInstruction())
  assert.equal(count(before.join('\n'), 'ATZERO'), 1)
  // Its reply without the block again, the prefix built anew.
  await app.store.withChat(chat.id, async () => {
    const now = await app.store.getChat(chat.id)
    now.nodes[reply.id] = reply
    await app.store.saveChat(now)
  })
  await ok(`/api/chats/${chat.id}/preset`, { method: 'POST', body: {} })
  const after = (await ask('fill-update')).join('\n')
  assert.deepEqual(['INPREFIX', 'ATZERO', 'ATFOUR', 'TEMPLATE'].map(mark => count(after, mark)), [1, 1, 1, 1])
})

test('with no rules to add, the questions read as they did', () => {
  assert.equal(fillInstruction({ rules: [] }), fillInstruction())
  assert.match(fillInstruction(), /^（暂停扮演。[\s\S]*\n按系统提示里这张卡的变量更新规则和输出格式，/)
  assert.match(fixInstruction({ lines: [], state: {} }), /^（暂停扮演。[\s\S]*\n\n按系统提示里这张卡的变量更新规则和输出格式，/)
})
