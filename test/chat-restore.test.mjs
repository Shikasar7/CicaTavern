import { fork } from 'node:child_process'
import { once } from 'node:events'
import { recoverChatRestores } from '../server/chat-restore.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStore } from '../server/store.mjs'
import { createBackup, BACKUP_MANIFEST, BACKUP_FORMAT } from '../server/backup.mjs'
import { createZipWriter } from '../server/backup-zip.mjs'
import { card, chat, nodes } from './sync-helpers.mjs'

const story = title => chat('h1','c1',nodes('tea', title),{title})
const guide = name => ({ chatId:'h1', turns:[{ user:{text:name} }] })
const file = '0123456789abcdef.png'
const bytes = value => Buffer.from(JSON.stringify(value))
const updated = { ...story('new'), extra:'future' }
const incoming = bytes(guide('new'))
async function fixture(t, { damage, include = true, doc = updated } = {}) {
  const root = await mkdtemp(join(tmpdir(),'restore-unit-'))
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}))
  const store = createStore(root)
  await store.init()
  await store.saveCard(card('c1','Lin'))
  await store.saveChat(story('old'))
  await mkdir(join(root,'guides'),{recursive:true})
  await mkdir(join(root,'media','h1'),{recursive:true})
  await writeFile(join(root,'guides','h1.json'), bytes(guide('old')))
  await writeFile(join(root,'media','h1',file),'old')
  const parts=[]
  const zip=createZipWriter(async part=>parts.push(Buffer.from(part)))
  await zip.addBuffer(BACKUP_MANIFEST,bytes({format:BACKUP_FORMAT,version:1,include:['chats']}))
  await zip.addBuffer('data/chats/h1.json',bytes(doc))
  if (include) {
    await zip.addBuffer('data/media/h1/'+file,Buffer.from('new image'))
    await zip.addBuffer('data/guides/h1.json',incoming)
  }
  await zip.finish()
  const archive=Buffer.concat(parts)
  if (damage) {
    const index=archive.indexOf(damage==='guide' ? incoming : Buffer.from('new image'))
    assert.ok(index>0)
    archive[index] ^= 1
  }
  const path=join(root,'unit.zip')
  await writeFile(path,archive)
  const read=async () => [
    (await store.getChat('h1')).title,
    await readFile(join(root,'media','h1',file),'utf8'),
    JSON.parse(await readFile(join(root,'guides','h1.json'),'utf8')).turns[0].user.text,
  ]
  const restore=async (options={}) => {
    const backup=createBackup(store,options)
    backup.startImport(path,{include:['chats'],conflict:'replace'})
    while (backup.status().state==='running') await new Promise(ok=>setTimeout(ok,10))
    assert.equal(backup.status().state,'done')
    return backup.status().report
  }
  return {store,root,read,restore,path}
}

for (const damage of ['guide','image']) {
  test('a corrupt '+damage+' in a restore keeps the old chat, guide and pictures together', async t=>{
    const {read,restore}=await fixture(t,{damage})
    const report=await restore()
    assert.equal(report.failed.length,1)
    assert.deepEqual(await read(),['old','old','old'])
  })
}

test('an empty incoming tree cannot replace a valid conversation',async t=>{
  const {restore,read}=await fixture(t,{doc:{...updated,nodes:{}}})
  assert.equal((await restore()).failed.length,1)
  assert.deepEqual(await read(),['old','old','old'])
})

test('a failed save after preparation and a busy turn keep the old unit',async t=>{
  const {restore,read,store}=await fixture(t)
  assert.equal((await restore({chatBusy:id=>id==='h1'})).failed.length,1)
  assert.deepEqual(await read(),['old','old','old'])
  const mock=t.mock.method(store,'saveChat',async()=>{throw Object.assign(Error('test: no room'),{code:'ENOSPC'})})
  assert.equal((await restore()).failed.length,1)
  mock.mock.restore()
  assert.deepEqual(await read(),['old','old','old'])
  assert.equal((await restore()).replaced.chats,1)
  assert.deepEqual(await read(),['new','new image','new'])
})

test('a replace with no attachments removes obsolete ones only on success',async t=>{
  const {restore,store,read,root}=await fixture(t,{include:false})
  const mock=t.mock.method(store,'saveChat',async()=>{throw Error('test: preparation failed')})
  assert.equal((await restore()).failed.length,1)
  mock.mock.restore()
  assert.deepEqual(await read(),['old','old','old'])
  assert.equal((await restore()).replaced.chats,1)
  assert.equal((await store.getChat('h1')).title,'new')
  await assert.rejects(readFile(join(root,'guides','h1.json')),{code:'ENOENT'})
  await assert.rejects(readdir(join(root,'media','h1')),{code:'ENOENT'})
})

// Include non-ASCII text and state, keeping the existing 3.x file format.
function large() {
  const next = structuredClone(updated)
  for (const node of Object.values(next.nodes)) {
    node.text = node.display = '旧街灯影'.repeat(150)
    node.state = { city:'客栈'.repeat(500), value:node.id }
  }
  return next
}

async function interrupt(root, stage, beforeStop) {
  const child = fork(new URL('./support/chat-restore-child.mjs',import.meta.url),[root,stage], {
    windowsHide:true,stdio:['ignore','ignore','inherit','ipc'],
  })
  const exited = once(child,'exit')
  const timeout = setTimeout(()=>child.kill('SIGKILL'),30000)
  try {
    const [result] = await Promise.race([once(child,'message'),exited.then(()=>{throw Error('child left without signal: '+stage)})])
    if (stage.endsWith('-error')) {
      assert.equal(result.report.failed.length,1)
      assert.equal(result.report.failed[0].kind,'chats')
    } else assert.equal(result.stage,stage)
    await beforeStop?.()
  } finally {
    clearTimeout(timeout)
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await exited
  }
}

for (const stage of ['space-error','flush-error','rename-error','flushed','old-media','new-media','old-guide','new-guide','before-chat','after-chat','confirmed']) {
  test('restore recovers a whole unit: '+stage, async t => {
    const {store,root,read}=await fixture(t,{doc:large()})
    await interrupt(root,stage,stage==='new-media' ? async () => {
      await assert.rejects(recoverChatRestores(store), /进程/)
    } : null)
    await recoverChatRestores(store)
    await recoverChatRestores(store)
    const committed = stage==='after-chat' || stage==='confirmed'
    assert.deepEqual(await read(),committed?['new','new image','new']:['old','old','old'])
    const raw = JSON.parse(await readFile(join(root,'chats','h1.json'),'utf8'))
    assert.equal(raw.storedAs, undefined)
    if (committed) assert.deepEqual((await store.getChat('h1')).nodes,large().nodes)
  })
}

test('recovery keeps the evidence rather than replacing a later unrelated story', async t => {
  const {store,root}=await fixture(t,{doc:large()})
  await interrupt(root,'new-guide')
  await store.saveChat(story('a later save'))
  await assert.rejects(recoverChatRestores(store),/变动/)
  assert.equal((await store.getChat('h1')).title,'a later save')
  const [job] = await readdir(join(root,'backup-restore'))
  assert.equal(await readFile(join(root,'backup-restore',job,'before-media',file),'utf8'),'old')
})

test('a reader starting during a restore sees the committed chat, never the preparation', async t => {
  const {restore,store}=await fixture(t,{doc:large()})
  const original = store.saveChat.bind(store)
  let reading
  t.mock.method(store,'saveChat',async(chat,options)=>{
    // AsyncLocalStorage treats children of this callback as part of the lock.
    // Signal the test to start a separate read, not a nested one.
    entered()
    await hold
    return original(chat,options)
  })
  let entered, release
  const reached = new Promise(ok=>{entered=ok})
  const hold = new Promise(ok=>{release=ok})
  const writing = restore()
  await reached
  reading = store.getChat('h1')
  release()
  assert.equal((await writing).replaced.chats,1)
  assert.equal((await reading).title,'new')
})

test('a lost completion after the main rename must not undo just the guide and media', async t => {
  const {root,store,read,restore}=await fixture(t,{doc:large()})
  const original = store.saveChat.bind(store)
  t.mock.method(store,'saveChat',async (value,options) => {
    await original(value,options)
    throw Error('after commit')
  })
  const report=await restore()
  assert.deepEqual(await read(),['new','new image','new'])
  assert.equal(report.replaced.chats,1)
  assert.equal(report.failed.length,0)
})

test('a concurrently replaced chat survives an incoming import', async t => {
  const {root,store,read,restore}=await fixture(t,{doc:large()})
  const original = store.saveChat.bind(store)
  t.mock.method(store,'saveChat',async (value,options)=>{
    await writeFile(join(root,'chats','h1.json'), JSON.stringify(story('changed while importing')))
    return original(value,options)
  })
  const report=await restore()
  assert.equal(report.failed.length,1)
  assert.deepEqual(await read(),['changed while importing','old','old'])
})

test('a fresh app reconciles an interrupted import before the first HTTP read', async t => {
  const {createApp} = await import('../server/http.mjs')
  const {root,read}=await fixture(t,{doc:large()})
  await interrupt(root,'new-guide')
  const app=createApp({dataRoot:root,proxy:'off',edition:'release'})
  const server=await app.listen({port:0,listen:'local'})
  t.after(async () => {
    await app.sync.stop()
    app.network.stop()
    server.closeAllConnections()
    server.close()
  })
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/chats/h1')
  assert.equal(response.status,200)
  assert.equal((await response.json()).title,'old')
  assert.deepEqual(await read(),['old','old','old'])
})
