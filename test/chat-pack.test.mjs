import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createStore, writeJson } from '../server/store.mjs'
import { bytes, candidate, changeOf, savesSpace } from '../server/chat-change.mjs'
import { applyChange } from '../web/shared/chat-delta.js'
import { packChat } from '../server/chat-pack.mjs'
import { isPacked, unpackChat } from '../server/chat-form.mjs'
import { toLegacy } from '../scripts/chat-to-legacy.mjs'
import { encodeAnswer } from '../server/chat-view.mjs'
import { decodeAnswer } from '../web/shared/chat-view.js'

const copy = value => JSON.parse(JSON.stringify(value))
const same = (a,b) => assert.equal(JSON.stringify(a), JSON.stringify(b))
const text = '山下的灯已经亮了。'.repeat(50)
function tree(count) {
  const nodes = { root:{ id:'root', parent:null, state: { $from:'mine', text }, text, display:text } }
  for (let i = 1; i <= count; i++) {
    const id = 'a'+i
    nodes[id] = { id, parent:i === 1 ? 'root' : 'a'+(i-1), role:'assistant', text, display:text,
      state:{ text, i, optional:undefined, inventory:[1,undefined,null,i] }, sim:{ day:i, text }, game:{ text, hp:i },
      gameOps:[{ op:'give' }], simSeen:{i}, prompt:'keep', unknown:{ feature:i } }
  }
  return { id:'test', cardId:'c1', title:'original', names:{ user:'Me' }, nodes, updatedAt:'2026-01-01' }
}
test('production packing preserves hidden branches, order, aliases, future fields and edits', () => {
  const chat = tree(100)
  chat.nodes.b = { ...chat.nodes.a5, id:'b', parent:'a1' }
  chat.nodes.b.state = JSON.parse('{"__proto__":"keep","$from":null,"a.b":0,"constructor":null}')
  chat.nodes = Object.fromEntries(Object.entries(chat.nodes).reverse())
  const prior = JSON.stringify(chat)
  const file = copy(packChat(chat))
  assert.ok(isPacked(file))
  assert.ok(Buffer.byteLength(JSON.stringify(file)) < Buffer.byteLength(prior) * .3)
  const opened = unpackChat(file)
  same(opened, chat)
  assert.equal(JSON.stringify(chat), prior)
  opened.nodes.a1.state = { changed:true }
  const round = unpackChat(copy(packChat(opened)))
  same(round,opened)
  same(round.nodes.b,chat.nodes.b)
  same(round.nodes.a2,chat.nodes.a2)
  for (const invalid of [{ packed:{} }, { nodes:{ root:{id:'root',parent:null,display:0} } }]) {
    const old = { ...chat,...invalid }
    assert.equal(packChat(old),old)
  }
  const tiny = { id:'tiny', nodes:{ root:{ id:'root',parent:null,state:{} } } }
  assert.equal(packChat(tiny),tiny)
})

test('seeded random projections and trees stay byte-identical through JSON', () => {
  let seed = 128
  const rnd = n => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) % n
  const keys = ['0','x','__proto__','constructor','a.b','空','', '$from', '$c']
  for (let i = 0; i < 1500; i++) {
    const chat = tree(60)
    const path = []
    for (const [j,node] of Object.values(chat.nodes).entries()) {
      const data = Object.fromEntries(Array.from({ length:6 }, () => [keys[rnd(keys.length)], [rnd(100),null,false]]))
      if (j) node.parent = rnd(4) && j > 1 ? 'a'+(1+rnd(j-1)) : 'root'
      node.state = { ...data,text,items:[,undefined,...Array.from({length:rnd(5)},()=>rnd(20))] }
      if (rnd(5) === 1) delete node.sim
      path.push({...node,raw:text})
    }
    same(unpackChat(copy(packChat(chat))),chat)
    const view = { id:'v',replyTip:'a60',systemPromptChars:0,path,state:path.at(-1).state }
    same(decodeAnswer(copy(encodeAnswer(view))),view)
  }
})

test('downgrade includes 100 more turns, verifies a backup, and never silently discards a notice edit', async t => {
  const dir = await mkdtemp(path.join(tmpdir(),'cica-format-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:5}))
  const store = createStore(dir,{chatForm:2})
  await store.init()
  const chat = tree(10)
  await store.saveChat(chat)
  const opened = await store.getChat(chat.id)
  Object.assign(opened.nodes,tree(110).nodes)
  await store.saveChat(opened)
  const file = path.join(store.dirs.chats,'test.json')
  const read = async f => JSON.parse(await readFile(f,'utf8'))
  const saved = await read(file)
  assert.ok(isPacked(saved))
  const legacy = await toLegacy(file)
  same(await read(file),opened)
  same(await read(legacy.split('original: ')[1]),saved)
  saved.nodes.root.text = 'notice edited'
  await writeFile(file,JSON.stringify(saved))
  await assert.rejects(toLegacy(file),{code:'CHAT_EDITED'})
  const dest = path.join(dir,'recovered.json')
  await toLegacy(file,{recoverCopy:dest})
  same(await read(dest),opened)
  same(await read(file),saved)
  await assert.rejects(toLegacy(file,{recoverCopy:dest}),{code:'EEXIST'})
  await assert.rejects(writeJson(file,{}, {verify(){throw Error('failed')}}),/failed/)
  same(await read(file),saved)
  assert.ok(!(await readdir(store.dirs.chats)).some(n => n.endsWith('.tmp')))
})

test('nearly full rewrites keep full values and an empty side branch cannot poison the main path', () => {
  const chat = tree(70)
  for (const [i,node] of Object.values(chat.nodes).entries()) {
    node.state = { payload: String(i).repeat(1000) }
    if (i > 0) chat.nodes['b'+i] = { id:'b'+i, parent:node.parent, state:{} }
  }
  const file = packChat(chat)
  same(unpackChat(copy(file)),chat)
  assert.equal(file.packed.nodes.a60.state.payload,chat.nodes.a60.state.payload)
  assert.equal(file.packed.nodes.a60.game.$from, 'a59')
})

test('incremental UTF-8 byte costs match actual JSON after replacements, key moves and splices', () => {
  const value = { text, nested:{ x:1, a:['a', null, false] } }
  const wrap = delta => ({ $from:'base', $c:delta })
  let prior = { value, depth:0, size:bytes(value) }
  for (const nested of [
    {x:'茶☕\n"\\', a:['b', 13, false]}, {x:'\ud800', a:['b',13,true]},
    {a:['b',13,true], x:-0}, {a:[], x:undefined}, {a:[,false], x:3}, {a:[null,true]},
    {a:[null,false], x:null}, {a:[1,2,3], x:{ other:4 }}, {a:[1,2,3], x:[]},
  ]) {
    const next = { text, nested }
    const result = candidate(prior, next, wrap)
    assert.equal(result.size,bytes(next))
    assert.ok(result.encoded)
    assert.equal(result.saved,bytes(next)-bytes(result.encoded))
    const delta = copy(result.encoded).$c
    same(delta ? applyChange(copy(prior.value),delta) : prior.value, next)
    prior = result
  }
})

test('a literal $from during a high-change pause does not discard other savings', () => {
  const chat = tree(70)
  for (const [i,node] of Object.values(chat.nodes).entries()) {
    node.state = { $from:'literal', payload: String(i).repeat(1000) }
  }
  const packed = packChat(chat)
  assert.ok(isPacked(packed))
  same(unpackChat(copy(packed)),chat)
})

test('user floors borrowing the prior response cannot cancel or consume high-change backoff', () => {
  const value = { payload:'0'.repeat(1000) }
  let prior = { value, size:bytes(value), depth:0 }
  const wrap = op => ({ op })
  let probes=0
  for (let i=1;i<=200;i++) {
    const answer = candidate(prior,{payload:String(i).repeat(1000)},wrap)
    if (answer.size !== undefined) probes++
    const echo = candidate(answer,answer.value,wrap)
    assert.equal(echo.encoded.op,0)
    assert.ok(Number.isFinite(echo.saved))
    assert.equal(echo.pause ?? 0,answer.pause ?? 0)
    assert.equal(echo.failures ?? 0,answer.failures ?? 0)
    prior = echo
  }
  assert.ok(probes<16,'most large differences were not worth measuring again')
  const stable = {payload:'X'.repeat(1000),tick:0}
  for (let i=0;i<70;i++) {
    prior = candidate(prior,{...stable,tick:i},wrap)
    if (prior.encoded) break
  }
  assert.ok(prior.encoded,'a return to small changes was sampled again')
})

test('a changed prefix survives later moved keys, missing slots and array edits without rescanning it', () => {
  const old = JSON.parse('{"kept":1,"__proto__":{"inside":1},"tail":3,"moved":4}')
  const next = JSON.parse('{"kept":2,"__proto__":{"inside":2},"moved":5,"tail":3}')
  const sequence = [
    old, next,
    { ...next, tail: undefined, hidden: undefined, values: [, null, undefined, 1] },
    { ...next, tail: null, values: [null, undefined, null, 2] },
    { ...old, values: [null, 3, 4, undefined, 2] },
    [undefined, , { nested: [] }], [null, false, { nested: [null] }],
    [1, undefined, null, 7], [1, null, 7], { undefined: 4 }, {}, { a: undefined },
  ]
  for (const a of sequence) for (const b of sequence) {
    const change = copy(changeOf(a, b))
    const base = copy(a)
    same(change === 0 ? base : applyChange(base, change), b)
    same(base, a)
  }
  let reads = 0
  let a = { get leaf() { reads++; return 1 } }, b = { leaf: 2 }
  for (let i = 0; i < 12; i++) {
    a = { same: a, x: true, y: 0 }
    b = { same: b, y: 0, x: true }
  }
  const delta = changeOf(a, b)
  assert.ok(reads < 5, 'a moved key must not trigger another walk of its prefix')
  same(applyChange(copy(a), copy(delta)), b)
})

test('credit omitted strings only after overhead; Unicode, escapes and equality decide at the exact byte boundary', () => {
  const ref = [0, 'raw', 0, 'text', 0]
  const needed = 128 + bytes(ref) + 5
  for (const char of ['X', '茶', '\n', '"', '\\', '☕', '🍵', '\ud800']) {
    const cost = bytes(char) - 2
    for (const offset of [-1, 0, 1]) {
      const room = needed + offset - 2
      const raw = 'a'.repeat(32) + char.repeat(Math.floor((room - 32) / cost)) + 'b'.repeat((room - 32) % cost)
      assert.equal(bytes(raw), needed + offset)
      const view = { id: 'h', replyTip: 'r', systemPromptChars: 0, path: [{ id: 'r', text: raw, raw }] }
      const encoded = encodeAnswer(view)
      assert.equal(encoded !== view, offset > 0)
      if (encoded !== view) same(decodeAnswer(copy(encoded)), view)
    }
  }
})

test('after a proven saving no additional raw text is serialized', () => {
  const checked = []
  const credit = text => { checked.push(text); return text }
  assert.equal(savesSpace(1, ['unnecessary'], credit), true)
  assert.deepEqual(checked, [])
  assert.equal(savesSpace(-bytes('a'), [undefined, 'a', '茶', 'unused'], credit), true)
  assert.deepEqual(checked, [undefined, 'a', '茶'])
  assert.equal(savesSpace(-bytes('a'), ['a'], credit), false)
})
