import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createStore, writeJson } from '../server/store.mjs'

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'chat-files-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  return { store, dir: store.dirs.chats, root }
}

test('only chat saves are compact; indented chats still open without a rewrite', async t => {
  const { store, dir, root } = await setup(t)
  const chat = { id: 'a', title: '夜\n雨', nodes: { root: { state: { 药: 3, 剑: null } } } }
  const file = path.join(dir, 'a.json')
  const old = JSON.stringify(chat, null, 1)
  await writeFile(file, old)
  const opened = await store.getChat('a')
  assert.deepEqual(opened, chat)
  assert.equal(await readFile(file, 'utf8'), old)
  await store.saveChat(opened)
  assert.equal(await readFile(file, 'utf8'), JSON.stringify(opened))
  await writeJson(path.join(root, 'other.json'), chat)
  assert.equal(await readFile(path.join(root, 'other.json'), 'utf8'), old)
})

test('startup leaves a live writer alone and removes only its stale orphan after it dies', { timeout: 20000 }, async t => {
  const { store, dir, root } = await setup(t)
  const file = path.join(dir, 'a.json')
  await store.saveChat({ id: 'a', title: 'saved' })
  const old = new Date(Date.now() - 48 * 3600_000)
  // Hold the real writer between sync and rename, even past the cleanup age.
  const script = `
    const { writeJson } = await import(process.argv[1])
    await writeJson(process.argv[2], { id: 'a', title: 'not confirmed' }, {
      still: () => new Promise(() => { setInterval(() => {}, 1000); process.stdout.write('ready') })
    })
  `
  const module = new URL('../server/store.mjs', import.meta.url).href
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, module, file],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'], signal: t.signal })
  const exited = once(child, 'exit')
  try {
    await Promise.race([once(child.stdout, 'data'), exited.then(() => { throw Error('writer exited before rename') })])
    const pending = (await readdir(dir)).find(name => name.endsWith('.tmp'))
    assert.ok(pending)
    await utimes(path.join(dir, pending), old, old)
    await store.init()
    assert.equal(JSON.parse(await readFile(path.join(dir, pending), 'utf8')).title, 'not confirmed')
  } finally {
    child.kill('SIGKILL')
    await exited
  }
  const keep = ['a.json', 'user.tmp', 'a.json.0.abcdef123456.tmp', 'a.json.' + child.pid + '.short.tmp']
  const shaped = id => id + '.json.' + child.pid + '.abcdef123456.tmp'
  for (const name of keep.slice(1)) {
    await writeFile(path.join(dir, name), 'other')
    await utimes(path.join(dir, name), old, old)
  }
  await mkdir(path.join(dir, shaped('folder')))
  await utimes(path.join(dir, shaped('folder')), old, old)
  await writeFile(path.join(dir, shaped('fresh')), 'new')
  await writeFile(path.join(root, shaped('outside')), 'other')
  await utimes(path.join(root, shaped('outside')), old, old)
  await store.init()
  assert.deepEqual((await readdir(dir)).sort(), [...keep, shaped('folder'), shaped('fresh')].sort())
  assert.equal((await store.getChat('a')).title, 'saved')
  assert.equal(await readFile(path.join(root, shaped('outside')), 'utf8'), 'other')
})
