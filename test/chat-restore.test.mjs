import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { createGuide } from '../server/guide.mjs'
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
async function fixture(t, { damage, include = true, doc = updated, nested = false, left } = {}) {
  const root = await mkdtemp(join(tmpdir(),'restore-unit-'))
  t.after(()=>rm(root,{recursive:true,force:true,maxRetries:5}))
  const store = createStore(root, {chatForm:2})
  await store.init()
  await store.saveCard(card('c1','Lin'))
  await store.saveChat(story('old'))
  await mkdir(join(root,'guides'),{recursive:true})
  await mkdir(join(root,'media','h1'),{recursive:true})
  await writeFile(join(root,'guides','h1.json'), bytes(guide('old')))
  await writeFile(join(root,'media','h1',file),'old')
  const parts=[]
  const zip=createZipWriter(async part=>parts.push(Buffer.from(part)))
  await zip.addBuffer(BACKUP_MANIFEST,bytes({format:BACKUP_FORMAT,version:1,include:['chats'],left}))
  await zip.addBuffer('data/chats/h1.json',bytes(doc))
  if (include) {
    if (nested) {
      await zip.addBuffer('data/media/h1/sub/旧图.webp', Buffer.from('initial'))
      await zip.addBuffer('data/media/h1/Z.png', Buffer.from('Z'))
    }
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

test('an omitted guide protects the whole local story, even beyond the preview, while a device with no guide can take the text', async t => {
  const left = Array.from({length: 200}, (_, i) => ({ kind: 'chats', id: 'c' + i, reason: 'large' }))
  left.push({ kind:'guides', id:'h1', reason:'unreadable' })
  const {restore, read, store, root} = await fixture(t, {include:false, left})
  const report = await restore()
  assert.deepEqual(report.skipped, [{kind:'chats', what:'new', reason:'missing-guide'}])
  assert.deepEqual(report.replaced, {})
  assert.deepEqual(await read(), ['old', 'old', 'old'])
  await rm(join(root, 'guides', 'h1.json'))
  assert.equal((await restore()).replaced.chats, 1)
  assert.equal((await store.getChat('h1')).title, 'new')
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

// This data crosses the cost threshold and writes a real second-form file.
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
    assert.equal(raw.storedAs, committed?2:undefined)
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

test('an independent guide edit made while a backup is being unpacked is not lost', async t => {
  const { store, restore, read } = await fixture(t)
  const guide = createGuide(store)
  const original = store.withChat.bind(store)
  t.mock.method(store, 'withChat', async (id, work, options) => {
    if (options?.restore) await guide.note(id, 'kept while unpacking')
    return original(id, work, options)
  })
  const report = await restore()
  assert.equal(report.failed.length, 1)
  assert.deepEqual(await read(), ['old', 'old', 'old'])
  assert.equal((await guide.view('h1')).turns.at(-1).note, 'kept while unpacking')
})

test('a guide edit arriving inside the swap starts from the restored session', { timeout: 15000 }, async t => {
  const { store, restore, read } = await fixture(t)
  const guide = createGuide(store)
  const withChat = store.withChat.bind(store)
  const saveChat = store.saveChat.bind(store)
  let entered, resume, competing
  const ready = new Promise(resolve => { entered = resolve })
  const blocked = new Promise(resolve => { resume = resolve })
  const attempted = new Promise(resolve => { competing = resolve })
  t.mock.method(store, 'saveChat', async (...args) => {
    entered()
    await blocked
    return saveChat(...args)
  })
  t.mock.method(store, 'withChat', (id, work, options) => {
    if (!options?.restore) competing()
    return withChat(id, work, options)
  })
  const importJob = restore()
  await ready
  // Signal either entry to the shared queue or an edit of an already
  // loaded guide, so the old implementation fails without a sleep.
  const note = guide.note('h1', { toString() { competing(); return 'after' } })
  await attempted
  resume()
  const report = await importJob
  await note
  assert.equal(report.replaced.chats, 1)
  assert.deepEqual(await read(), ['new', 'new image', 'new'])
  assert.equal((await guide.view('h1')).turns.at(-1).note, 'after')
})

test('a guide whose initial write fails releases its reservation for recovery', async t => {
  const { store, root, restore } = await fixture(t)
  const guide = createGuide(store)
  const open = fs.open
  const hook = t.mock.method(fs, 'open', (path, ...args) => {
    if (String(path).startsWith(join(root, 'guides', 'h1.json.'))) throw Object.assign(Error('full'), { code: 'ENOSPC' })
    return open(path, ...args)
  })
  syncBuiltinESMExports()
  try {
    await assert.rejects(guide.ask('h1', { text:'next' }), { code:'ENOSPC' })
  } finally {
    hook.mock.restore()
    syncBuiltinESMExports()
  }
  assert.equal(guide.isRunning('h1'), false)
  assert.equal((await restore({ chatBusy: guide.isRunning })).replaced.chats, 1)
})

test('a running guide is busy for restore but never holds the chat lock across the model', { timeout: 15000 }, async t => {
  const { store, restore } = await fixture(t)
  let entered, finish
  const waiting = new Promise(resolve => { entered = resolve })
  const response = new Promise(resolve => { finish = resolve })
  const engine = { askInContext() { entered(); return response } }
  const guide = createGuide(store, { engine })
  await guide.ask('h1', { text: 'What next?' })
  await waiting
  try {
    await guide.note('h1', 'while waiting')
    const report = await restore({ chatBusy: guide.isRunning })
    assert.equal(report.failed.length, 1)
    assert.match(report.failed[0].error, /正在生成/)
  } finally {
    finish({ text: 'answer', model: 'test' })
  }
  while (guide.isRunning('h1')) await new Promise(resolve => setTimeout(resolve, 5))
  const { turns } = await guide.view('h1')
  assert.equal(turns.at(-1).note, 'while waiting')
  assert.equal(turns.at(-2).assistant.text, 'answer')
})

test('a picture edited in place after a crash must not be discarded by rollback', async t => {
  const { root, store } = await fixture(t)
  await interrupt(root, 'new-media')
  const current = join(root, 'media', 'h1', file)
  // Editing an existing file need not change the directory timestamp or
  // the length of the picture. The previous copy is still in the receipt.
  await writeFile(current, 'NEW image')
  await assert.rejects(recoverChatRestores(store), /变动/)
  assert.equal(await readFile(current, 'utf8'), 'NEW image')
  const [job] = await readdir(join(root, 'backup-restore'))
  assert.equal(await readFile(join(root, 'backup-restore', job, 'before-media', file), 'utf8'), 'old')
})

test('losing a staged guide before the swap cannot erase the old session', async t => {
  const { store, root, restore, read } = await fixture(t)
  const enter = store.withChat.bind(store)
  t.mock.method(store, 'withChat', async (id, work, options) => {
    if (options?.restore) {
      const base = join(root, 'backup-import')
      const [run] = await readdir(base)
      const dir = join(base, run)
      const staged = (await readdir(dir)).find(name => name.startsWith('guide-'))
      await rm(join(dir, staged))
    }
    return enter(id, work, options)
  })
  assert.equal((await restore()).failed.length, 1)
  assert.deepEqual(await read(), ['old', 'old', 'old'])
})

test('content mismatch is checked before rolling back any part of the unit', async t => {
  const { root, store, read } = await fixture(t)
  await interrupt(root, 'new-guide')
  await writeFile(join(root, 'media', 'h1', file), 'NEW image')
  await assert.rejects(recoverChatRestores(store), /变动/)
  assert.deepEqual(await read(), ['old', 'NEW image', 'new'])
  const [job] = await readdir(join(root, 'backup-restore'))
  assert.deepEqual(JSON.parse(await readFile(join(root, 'backup-restore', job, 'before-guide'), 'utf8')), guide('old'))
})

test('pre-proof receipts remain recoverable with their original checks', async t => {
  const { root, store, read } = await fixture(t)
  await interrupt(root, 'new-guide')
  const [job] = await readdir(join(root, 'backup-restore'))
  const path = join(root, 'backup-restore', job, 'plan.json')
  const receipt = JSON.parse(await readFile(path, 'utf8'))
  for (const item of receipt.items) {
    assert.match(item.proof, /^[a-f0-9]{64}$/)
    delete item.proof
  }
  await writeFile(path, JSON.stringify(receipt))
  await recoverChatRestores(store)
  assert.deepEqual(await read(), ['old', 'old', 'old'])
})

test('after the commit, a changed nested image keeps its old counterpart available for review', async t => {
  const { root, store } = await fixture(t, { nested: true })
  await interrupt(root, 'after-chat')
  const nested = join(root, 'media', 'h1', 'sub', '旧图.webp')
  await writeFile(nested, 'updated')
  await assert.rejects(recoverChatRestores(store), /变动/)
  assert.equal(await readFile(nested, 'utf8'), 'updated')
  const [job] = await readdir(join(root, 'backup-restore'))
  assert.equal(await readFile(join(root, 'backup-restore', job, 'before-media', file), 'utf8'), 'old')
  // The original contents in a different traversal order still match.
  await writeFile(nested, 'initial')
  await recoverChatRestores(store)
  assert.equal((await store.getChat('h1')).title, 'new')
  assert.equal(await readFile(nested, 'utf8'), 'initial')
})

test('a guide created during extraction cannot be left attached to a different story', async t => {
  const { store, restore, root } = await fixture(t, { include: false })
  const target = join(root, 'guides', 'h1.json')
  await rm(target)
  const enter = store.withChat.bind(store)
  t.mock.method(store, 'withChat', async (id, work, options) => {
    if (options?.restore) await writeFile(target, bytes(guide('started now')))
    return enter(id, work, options)
  })
  assert.equal((await restore()).failed.length, 1)
  assert.equal((await store.getChat('h1')).title, 'old')
  assert.deepEqual(JSON.parse(await readFile(target)), guide('started now'))
})

for (const kind of ['guide', 'image']) {
  test('a failed flush of a staged ' + kind + ' keeps the previous unit', async t => {
    const { root, restore, read } = await fixture(t)
    const open = fs.open
    const hook = t.mock.method(fs, 'open', async (path, ...args) => {
      const handle = await open(path, ...args)
      const staged = String(path).startsWith(join(root, 'backup-import'))
      if (staged && (kind === 'image' ? path.endsWith('.png') : path.includes('guide-'))) {
        handle.sync = async () => { throw Object.assign(Error('test flush failed'), { code:'EIO' }) }
      }
      return handle
    })
    syncBuiltinESMExports()
    try {
      const report = await restore()
      assert.match(report.failed[0]?.error ?? '', /test flush failed/)
    } finally {
      hook.mock.restore()
      syncBuiltinESMExports()
    }
    assert.deepEqual(await read(), ['old', 'old', 'old'])
  })
}

test('a transiently held receipt must not report the already committed restore as a failed write', async t => {
  const { root, restore, read } = await fixture(t)
  const rename = fs.rename, remove = fs.rm
  let held = true
  const refuse = (file, work) => {
    if (held && String(file).endsWith('plan.json') && String(file).startsWith(join(root, 'backup-restore'))) {
      held = false
      return Promise.reject(Object.assign(Error('held briefly'), { code: 'EBUSY' }))
    }
    return work()
  }
  const move = t.mock.method(fs, 'rename', (from, to) => refuse(from, () => rename(from, to)))
  const drop = t.mock.method(fs, 'rm', (file, ...args) => refuse(file, () => remove(file, ...args)))
  syncBuiltinESMExports()
  try {
    const report = await restore()
    assert.equal(held, false)
    assert.deepEqual(report.failed, [])
    assert.equal(report.replaced.chats, 1)
  } finally {
    move.mock.restore()
    drop.mock.restore()
    syncBuiltinESMExports()
  }
  assert.deepEqual(await read(), ['new', 'new image', 'new'])
})

test('a conflicting media destination does not mix chats or close the archive for the next one', async t => {
  const { store, read, path, restore } = await fixture(t)
  const parts = []
  const zip = createZipWriter(async chunk => parts.push(Buffer.from(chunk)))
  await zip.addBuffer(BACKUP_MANIFEST, bytes({ format: BACKUP_FORMAT, version: 1, include: ['chats'] }))
  await zip.addBuffer('data/chats/h1.json', bytes(updated))
  await zip.addBuffer('data/media/h1/' + file, Buffer.alloc(128 * 1024, 1))
  await zip.addBuffer('data/media/h1/' + file, Buffer.alloc(128 * 1024, 2))
  for (let i = 0; i < 5; i++) await zip.addBuffer('data/media/h1/more' + i + '.png', Buffer.alloc(128 * 1024, i))
  await zip.addBuffer('data/chats/h2.json', bytes({ ...updated, id:'h2', title:'second' }))
  await zip.addBuffer('data/media/h2/pic.png', Buffer.from('second image'))
  await zip.finish()
  await writeFile(path, Buffer.concat(parts))
  const report = await restore()
  assert.deepEqual(report.failed.map(entry => entry.what), ['h1'], JSON.stringify(report.failed))
  assert.deepEqual(await read(), ['old', 'old', 'old'])
  assert.equal((await store.getChat('h2')).title, 'second')
  assert.equal(await readFile(join(store.dirs.root, 'media', 'h2', 'pic.png'), 'utf8'), 'second image')
})

test('a mixed batch keeps every image in its own slot, including empty and multi-chunk entries', async t => {
  const { root, path, restore } = await fixture(t)
  const parts = []
  const zip = createZipWriter(async chunk => parts.push(Buffer.from(chunk)))
  await zip.addBuffer(BACKUP_MANIFEST, bytes({ format: BACKUP_FORMAT, version: 1, include: ['chats'] }))
  await zip.addBuffer('data/chats/h1.json', bytes(updated))
  const files = [0, 1, 999, 2**20 + 71, 8192, 2**20 - 1, 2**20 * 3, 777]
  for (const [i, length] of files.entries()) await zip.addBuffer('data/media/h1/' + i + '.png', Buffer.alloc(length, i))
  await zip.finish()
  await writeFile(path, Buffer.concat(parts))
  const report = await restore()
  assert.deepEqual(report.failed, [])
  for (const [i, length] of files.entries()) {
    const got = await readFile(join(root, 'media', 'h1', i + '.png'))
    assert.ok(got.equals(Buffer.alloc(length, i)), 'verified image ' + i)
  }
})
