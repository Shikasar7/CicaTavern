import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile, utimes } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createStore, writeJson } from '../server/store.mjs'
import { traceReport, traced } from '../server/perf.mjs'

test('head tracks queued saves, edits, synchronisation, projection changes and recreation', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(),'heads-'))
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}))
  const summarize = chat=>[chat.title,chat.text]
  const store = createStore(root,{summarizeChat:summarize})
  await store.init()
  const chat = {id:'x',cardId:'c',title:'first',text:'one'}
  const check = (expected, reads, fn=summarize) => traced(true,async()=>{
    const heads = await store.chatHeads('c',fn)
    assert.deepEqual(heads.map(h=>h.summary), expected)
    assert.equal(traceReport().spans.find(s=>s.name==='chat.list').read,reads)
  })
  const later = {...chat,title:'later'}
  const saving = Promise.all([store.saveChat(chat),store.saveChat(later)])
  later.title = 'not serialized'
  await saving
  await check([['later','one']],0)
  await store.saveChat({...chat,text:'two'})
  await check([['first','two']],0)
  await writeJson(path.join(store.dirs.chats,'x.json'),{...chat,title:'synchronised'})
  await check([['synchronised','one']],1)
  await check(['synchronised'],1,c=>c.title)
  await store.deleteChat('x')
  await check([],0)
  await store.saveChat(chat)
  await check([['first','one']],0)
  await assert.rejects(store.saveChat({...chat,bad:1n,title:'not written'}))
  await check([['first','one']],0)
})

test('cold list hands off only one verified first-form preview, never a writable chat', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(),'opening-'))
  t.after(() => rm(root,{recursive:true, force:true, maxRetries:5}))
  const file = path.join(root,'chats','x.json')
  const value = title => JSON.stringify({ id:'x', title, cardId:'card', text:'x'.repeat(1024 * 1024) })
  let listed // strong test reference: GC is free to drop the real hint
  const summarize = chat => { listed = chat; return chat.title }
  const cold = async () => {
    const store = createStore(root,{ summarizeChat:summarize, reuseOpening:true })
    await store.init()
    await writeFile(file,value('one'))
    await utimes(file,1000,1000)
    const rows = await store.chatHeads('',summarize)
    assert.equal(rows[0].summary,'one')
    return store
  }
  const store = await cold()
  const writable = await store.getChat('x')
  assert.notEqual(writable,listed)
  writable.title = 'not on disk'
  const preview = await store.getChat('x',{preview:true})
  assert.equal(preview,listed)
  preview.title = 'preview edit'
  assert.equal((await store.getChat('x',{preview:true})).title,'one')
  const replaced = await cold()
  await writeFile(file,value('two'))
  await utimes(file,1000,1000)
  assert.equal((await replaced.getChat('x',{preview:true})).title,'two')
  const deleted = await cold()
  await rm(file)
  await assert.rejects(deleted.getChat('x',{preview:true}),{status:404})
  const broken = await cold()
  await writeFile(file,'{')
  await assert.rejects(broken.getChat('x',{preview:true}),{status:500})
})

test('a small landing page does not consume the large chat preview; replacements still win', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(),'opening-mixed-'))
  t.after(() => rm(root,{recursive:true, force:true, maxRetries:5}))
  let big
  const summarize = chat => {
    if (chat.id === 'old') big = chat
    return chat.title
  }
  const store = createStore(root,{summarizeChat:summarize, reuseOpening:true, nativeChatReads:true})
  await store.init()
  const file = path.join(store.dirs.chats,'old.json')
  const old = { id:'old',cardId:'two',title:'large',text:'甲'.repeat(400000),updatedAt:'2026-01-01' }
  await writeFile(file,JSON.stringify(old))
  await store.saveChat({ id:'home',cardId:'one',title:'small' })
  await store.chatHeads(null,summarize)
  await store.getChat('home',{preview:true})
  await store.chatHeads('two',summarize)
  const preview = await store.getChat('old',{preview:true})
  assert.ok(preview===big)
  const changed = {...old,title:'other'}
  await writeJson(file,changed)
  await store.chatHeads('two',summarize)
  await store.saveChat({...changed,title:'newest'})
  assert.equal((await store.getChat('old',{preview:true})).title,'newest')
})
