import test from 'node:test'
import assert from 'node:assert/strict'
import { STORY_FORMAT } from '../server/recap.mjs'
import { PACKAGE_FORMAT } from '../server/transfer.mjs'
import { encodeAnswer } from '../server/chat-view.mjs'
import { createViewOrder } from '../web/navigation.js'
import { decodeAnswer, recoverAnswer } from '../web/shared/chat-view.js'
import { instance, card } from './sync-helpers.mjs'

const copy = v => JSON.parse(JSON.stringify(v))
const text = '小河边'.repeat(200)
function sample() {
  const path = []
  for (let i = 0; i < 80; i++) {
    const state = i % 2 ? path.at(-1).state : { text, i, $from: 'user', missing: undefined, list: [null, i, [1,2]], ...JSON.parse('{"__proto__":1}') }
    path.push({ id: 'n'+i, state, text, raw: text, game: { text, i }, sim: i % 3 ? { text, n: i } : undefined })
  }
  return { id:'c', path, replyTip:'n79', state:path.at(-1).state, systemPromptChars:0 }
}
test('one answer, not a cached base; nested data, identity, aliases and ordered keys survive', () => {
  const view = sample()
  for (const value of [view, { chat:view, extra:'kept' }, { type:'done', chat:view, nodeId:'n79' }]) {
    const text = JSON.stringify(value)
    const encoded = encodeAnswer(value)
    // Display text itself is not a snapshot; it must still travel once per floor.
    const prose = view.path.reduce((n, floor) => n + Buffer.byteLength(floor.text), 0)
    assert.ok(Buffer.byteLength(JSON.stringify(encoded)) - prose < (Buffer.byteLength(text) - prose) * .2)
    const decoded = decodeAnswer(copy(encoded))
    assert.equal(JSON.stringify(decoded), text)
    assert.equal(JSON.stringify(value), text)
    const v = decoded.chat ?? decoded
    assert.equal(v.state, v.path.at(-1).state)
    assert.equal(v.path[0].state, v.path[1].state)
  }
  for (const other of [{ path:[] }, {chat:{path:[{text}] }}, {id:'c', replyTip:null, systemPromptChars:0, path:[{ state:{} }]}]) assert.equal(encodeAnswer(other), other)
})
test('bad references never reach the consumer', () => {
  const envelope = encodeAnswer(sample())
  for (const mutate of [e => e.refs.pop(), e => e.refs.reverse(), e => { e.refs[0][2] = -1 },
    e => { e.refs[0][1] = 'role' }, e => { e.refs[1] = e.refs[0] }, e => { e.refs[0][4] = ['?'] }]) {
    const bad = copy(envelope)
    mutate(bad)
    assert.throws(() => decodeAnswer(bad), { code:'CHAT_BROKEN' })
  }
})
test('only x-shared-states 2 opts into compressed GET and write answers', async t => {
  const a = await instance(t)
  await a.put('cards/c1/card.json', card('c1','Lin'))
  const chat = { id:'h1',cardId:'c1',systemPrompt:'',names:{char:'Lin',user:'Me'},nodes:{root:{id:'root',parent:null,role:'assistant',text,display:text,state:{text}}} }
  await a.put('chats/h1.json',chat)
  const get = async (mode, method='GET') => {
    const res = await fetch(a.base+'/api/chats/h1',{ method, headers:{'x-shared-states':mode,'content-type':'application/json','x-agent-tavern':'1'},body:method==='PUT'?'{"title":"new"}':undefined })
    assert.equal(res.status,200)
    return [res.headers.get('x-shared-states'),await res.json()]
  }
  const [header,plain] = await get('9')
  assert.equal(header,null)
  const [v2, packed] = await get('2')
  assert.equal(v2,'2')
  assert.equal(JSON.stringify(decodeAnswer(packed)), JSON.stringify(plain))
  const [mode,write] = await get('2','PUT')
  assert.equal(mode,'2')
  assert.equal(decodeAnswer(write).title,'new')
})

test('read-back: only explicit receipts and outer metadata survive a partly decoded answer', async () => {
  const receipts = { edit:{missed:true}, imported:{turns:20}, lost:['x'] }
  const bad = copy(encodeAnswer({ ...sample(), ...receipts, running:true, noticeEdited:true, frameInfo:{old:true} }))
  bad.refs.at(-1)[2] = -1
  assert.throws(() => decodeAnswer(bad), { code:'CHAT_BROKEN' })
  const fresh = () => ({ id:'c', path:[{id:'replacement'}], running:false })
  assert.deepEqual(await recoverAnswer(bad,'c',fresh),{ ...fresh(), ...receipts })
  const event = { type:'done', chat:bad, nodeId:'n79', warnings:[{code:'GLOBAL_WRITE_FAILED'}] }
  assert.deepEqual(await recoverAnswer(event,'c',fresh),{ ...event, chat:fresh() })
  let reads = 0
  for (const wrong of ['foreign', '']) {
    await assert.rejects(recoverAnswer(bad,wrong,() => { reads++; return fresh() }), { code:'CHAT_BROKEN' })
  }
  assert.equal(reads,0)
  await assert.rejects(recoverAnswer(bad,'c',() => ({id:'other',path:[]})),{ code:'CHAT_BROKEN' })
  await assert.rejects(recoverAnswer(bad,'c',() => null),{ code:'CHAT_BROKEN' })
})

test('only a create operation may recover a different chat than its route id', async () => {
  const { begin } = createViewOrder()
  const bad = { $cicaView:2, value:{ id:'new-chat' } }
  for (const route of ['import','import-sillytavern','import-package','source/fork']) {
    const ticket = begin('/api/chats/' + route,'POST')
    assert.ok(ticket.creates)
    const value = await recoverAnswer(bad,ticket.creates ? null : ticket.id,id=>({id,path:[]}))
    assert.equal(value.id,'new-chat')
    assert.equal(begin('/api/chats/' + route,'GET').creates, false)
  }
  assert.equal(begin('/api/chats/source/turn','POST').creates,false)
  assert.equal(begin('/api/chats/import/turn','POST').creates,false)
})

test('creation, branching and imports recover the returned chat, never the source or route name', async t => {
  const a = await instance(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin', { firstMes: text }))
  const ids = new Set()
  const order = createViewOrder()
  const send = async (suffix, body) => {
    const path = '/api/chats' + suffix
    const ticket = order.begin(path, 'POST')
    const res = await fetch(a.base + path, {
      method: 'POST', body: JSON.stringify({ cardId: 'c1', ...body }),
      headers: { 'content-type': 'application/json', 'x-agent-tavern': '1', 'x-shared-states': '2' },
    })
    const payload = await res.json()
    assert.ok(res.ok, JSON.stringify(payload.error))
    assert.equal(res.headers.get('x-shared-states'), '2', path)
    const good = decodeAnswer(copy(payload))
    const expected = good.chat ?? good
    assert.ok(!ids.has(expected.id))
    ids.add(expected.id)
    const envelope = payload.chat ?? payload
    envelope.refs.pop()
    assert.throws(() => decodeAnswer(payload), { code: 'CHAT_BROKEN' })
    const reads = []
    const result = await recoverAnswer(payload, ticket?.creates ? null : ticket?.id, id => {
      reads.push(id)
      return a.ok('/api/chats/' + id)
    })
    assert.deepEqual(reads, [expected.id])
    assert.deepEqual((result.chat ?? result).path, expected.path)
    assert.deepEqual(result.imported, good.imported)
    assert.equal(result.cardName, good.cardName)
    return expected.id
  }
  const id = await send('', {})
  await send('/' + id + '/fork', { nodeId: 'root' })
  const archive = { format: STORY_FORMAT, summary: 'once', recent: [{ role: 'assistant', text }] }
  await send('/import', { archive })
  await send('/import-package', { header: { format: PACKAGE_FORMAT, cardName: 'Lin', chat: await a.app.store.getChat(id) } })
  const rows = [{ character_name: 'Lin', user_name: 'Me' }, { is_user: false, name: 'Lin', mes: text }, { is_user: true, name: 'Me', mes: 'pending' }]
  await send('/import-sillytavern', { filename: 'one.jsonl', text: rows.map(row => JSON.stringify(row)).join('\n') })
  assert.equal((await a.ok('/api/chats')).length, 5)
})
