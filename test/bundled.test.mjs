// What a package brings with it (server/bundled.mjs), and a 内测包 kept apart from the released app (server/edition.mjs).
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { unpackBundled } from '../server/bundled.mjs'
import { featuresOf } from '../server/edition.mjs'

async function setting(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'cica-bundled-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const put = async (file, text) => { await mkdir(path.dirname(path.join(root, file)), { recursive: true }); await writeFile(path.join(root, file), text) }
  await put('app/bundled/bundled.json', '{"id":"inn-1"}')
  await put('app/bundled/data/cards/a/card.json', 'one')
  await put('app/bundled/data/settings.json', 'theirs')
  return { root, put, read: file => readFile(path.join(root, file), 'utf8'), app: path.join(root, 'app'), data: path.join(root, 'data') }
}

test('the first start has what the package brings; the next leaves it be', async t => {
  const { app, data, put, read } = await setting(t)
  assert.equal(unpackBundled(data, { appRoot: app }), 2)
  await put('data/cards/a/card.json', 'changed by the player')
  assert.equal(unpackBundled(data, { appRoot: app }), 0)
  assert.equal(await read('data/cards/a/card.json'), 'changed by the player')
  assert.ok(existsSync(path.join(app, 'bundled', 'data')), 'the package is as it was')
})

test('a newer package brings its card up to date and leaves the rest of the player’s alone', async t => {
  const { app, data, put, read } = await setting(t)
  unpackBundled(data, { appRoot: app })
  await put('data/settings.json', 'mine')
  await put('data/chats/c.json', 'talk')
  await put('app/bundled/bundled.json', '{"id":"inn-2"}')
  await put('app/bundled/data/cards/a/card.json', 'two')
  unpackBundled(data, { appRoot: app })
  assert.deepEqual([await read('data/cards/a/card.json'), await read('data/settings.json'), await read('data/chats/c.json')], ['two', 'mine', 'talk'])
})

test('on the phone the files are moved, and no second copy is kept; a package with nothing brings nothing', async t => {
  const { app, data, read, root } = await setting(t)
  assert.equal(unpackBundled(data, { appRoot: app, take: true }), 2)
  assert.equal(await read('data/cards/a/card.json'), 'one')
  assert.equal(existsSync(path.join(app, 'bundled', 'data')), false)
  assert.equal(unpackBundled(data, { appRoot: root }), 0)
})

test('a 内测包 has its own data folder and port, and never offers the released app as an update', () => {
  const beta = featuresOf('release', { beta: true }), plain = featuresOf('release')
  assert.notEqual(beta.dataDir, plain.dataDir)
  assert.notEqual(beta.port, plain.port)
  assert.equal(beta.updates, null)
  assert.equal(featuresOf('android', { beta: true }).updates, null)
  assert.deepEqual(featuresOf('personal', { beta: true }), featuresOf('personal'))
})
