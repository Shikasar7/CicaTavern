// Fault injection is confined to this test file and its own temp volume.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { toLegacy } from '../scripts/chat-to-legacy.mjs'
import { packChat } from '../server/chat-pack.mjs'

async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'chat-recover-copy-'))
  t.after(async () => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    await fs.rm(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const source = join(root, 'story.json')
  const out = join(root, 'other')
  await fs.mkdir(out)
  const dest = join(out, '故事.json')
  const text = '城门已开。'.repeat(600)
  const chat = { id: 'story', nodes: { root: { id: 'root', parent: null, role: 'assistant', text, display: text, state: {} } } }
  const file = packChat(chat)
  assert.equal(file.storedAs, 2)
  file.nodes.root.text = 'edited by an older app'
  const original = JSON.stringify(file)
  await fs.writeFile(source, original)
  const recover = () => toLegacy(source, { recoverCopy: dest })
  const intact = async () => assert.equal(await fs.readFile(source, 'utf8'), original)
  return { source, out, dest, recover, intact, expected: JSON.stringify(chat) }
}

for (const stage of ['partial', 'flush', 'verify']) {
  test('a recovery ' + stage + ' failure never publishes a broken copy or prevents a second try', async t => {
    const { out, dest, recover, intact, expected } = await fixture(t)
    const open = fs.open
    t.mock.method(fs, 'open', async (file, ...args) => {
      const handle = await open(file, ...args)
      if (stage === 'partial') handle.writeFile = async () => {
        await handle.write('{"unfinished":')
        throw Object.assign(Error('full'), { code: 'ENOSPC' })
      }
      if (stage === 'flush') handle.sync = async () => { throw Error('flush failed') }
      if (stage === 'verify') handle.sync = async () => { await handle.truncate(6) }
      return handle
    })
    syncBuiltinESMExports()
    await assert.rejects(recover(), /full|flush failed|verification failed/i)
    await intact()
    assert.deepEqual(await fs.readdir(out), [])
    t.mock.restoreAll()
    syncBuiltinESMExports()
    await recover()
    assert.equal(await fs.readFile(dest, 'utf8'), expected)
  })
}

test('recovery budgets only the new bytes on the output volume, not a backup on the source', async t => {
  const { out, recover, intact, expected, dest } = await fixture(t)
  let free = BigInt(Buffer.byteLength(expected)) - 1n
  t.mock.method(fs, 'statfs', async dir => ({ bsize: 1n, bavail: dir === out ? free : 0n }))
  syncBuiltinESMExports()
  await assert.rejects(recover(), /need 1 more bytes?$/)
  assert.deepEqual(await fs.readdir(out), [])
  free++
  await recover()
  await intact()
  assert.equal(await fs.readFile(dest, 'utf8'), expected)
})

test('even an output created between verification and publication cannot be overwritten', async t => {
  const { out, dest, recover, intact } = await fixture(t)
  const link = fs.link
  t.mock.method(fs, 'link', async (from, to) => {
    await fs.writeFile(dest, 'somebody else', { flag: 'wx' })
    return link(from, to)
  })
  syncBuiltinESMExports()
  await assert.rejects(recover(), { code: 'EEXIST' })
  await intact()
  assert.deepEqual(await fs.readdir(out), ['故事.json'])
  assert.equal(await fs.readFile(dest, 'utf8'), 'somebody else')
})

test('on a volume without hard links, keep a verified copy under its unique name and report the path', async t => {
  const { out, dest, recover, intact, expected } = await fixture(t)
  t.mock.method(fs, 'link', async () => { throw Object.assign(Error('unsupported'), { code: 'ENOTSUP' }) })
  syncBuiltinESMExports()
  await assert.rejects(recover(), asyncError => {
    assert.equal(asyncError.code, 'ENOTSUP')
    assert.ok(asyncError.recoveryFile && asyncError.message.includes(asyncError.recoveryFile))
    return true
  })
  await intact()
  const names = await fs.readdir(out)
  assert.equal(names.length, 1)
  assert.ok(!names[0].endsWith('.json'))
  await assert.rejects(fs.stat(dest), { code: 'ENOENT' })
  assert.equal(await fs.readFile(join(out, names[0]), 'utf8'), expected)
})
