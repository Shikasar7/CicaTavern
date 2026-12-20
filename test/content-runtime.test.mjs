import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { generateKeyPairSync } from 'node:crypto'
import { mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { runtimeContent, validateBuildConfig } from '../server/update/content/runtime.mjs'
import { networkSignal } from '../server/update/content/network.mjs'
import { contentStorage } from '../server/update/content/storage.mjs'
import { openContent } from '../server/update/content/client.mjs'
import { LATEST_KEY } from '../server/update/release.mjs'
import { localFeed, prepare } from './content-feed.mjs'
import { createApp } from '../server/http.mjs'

const publicKey = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
function target(platform, arch = 'arm64', build = '30201') {
  const version = '3.2.1'
  const mobile = ['ios', 'android'].includes(platform)
  const config = {
    schema: 1, version, platform, arch, channel: 'stable', build, publicKey,
    baseId: [version, platform, arch, 'stable', build].join('-'),
    sources: ['https://example.invalid/files/' + build, 'https://mirror.invalid/app'],
  }
  return { config, params: { platform, arch, version, nativeBuild: mobile ? build : undefined } }
}

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'runtime-content-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}
const put = (root, name, data) => writeFile(path.join(root, name), JSON.stringify(data))
const candidate = () => prepare([{ key: 'layout/memory.story.rowGapPx', value: 13 }])

test('host and packager enforce target, channel, public key and fixed sources identically', () => {
  const { config, params } = target('ios')
  assert.deepEqual(validateBuildConfig(config, params), config)
  for (const diff of [
    { version: '3.2.0' }, { schema: 2 }, { platform: 'android' }, { arch: 'x64' }, { build: '30202' },
    { channel: 'local-test' }, { baseId: 'other' }, { extra: true }, { publicKey: LATEST_KEY },
    { publicKey: 'bogus' }, { publicKey: publicKey + ' ' }, { sources: [] }, { sources: ['http://127.0.0.1:54321'] },
    { sources: ['https://sample.invalid/patch?q=1'] }, { sources: [config.sources[0], config.sources[0]] },
  ]) assert.throws(() => validateBuildConfig({ ...config, ...diff }, params))
  assert.throws(() => validateBuildConfig(config, { ...params, nativeBuild: undefined }))
})

test('four hosts isolate their storage and skip absent, beta, personal or mismatched configs', async t => {
  const root = await folder(t)
  const dirs = new Set()
  for (const [platform, arch] of [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64'], ['ios', 'arm64'], ['android', 'arm64']]) {
    const { config, params } = target(platform, arch)
    const mobile = Boolean(params.nativeBuild)
    const projectRoot = path.join(root, config.baseId)
    const runtimeRoot = path.join(root, 'no-backup')
    const edition = mobile ? platform : 'release'
    const host = { projectRoot, home: root, edition, runtimeRoot, arch, host: platform, nativeBuild: params.nativeBuild }
    await mkdir(projectRoot)
    assert.equal(await runtimeContent(host), null)
    await put(projectRoot, 'package.json', { version: params.version })
    await put(projectRoot, 'content-updates.json', config)
    await put(projectRoot, 'edition.json', { edition, beta: true })
    assert.equal(await runtimeContent(host), null)
    await put(projectRoot, 'edition.json', { edition })
    assert.equal(await runtimeContent({ ...host, edition: 'personal' }), null)
    const result = await runtimeContent(host)
    assert.equal(result.baseId, config.baseId)
    assert.deepEqual(result.sources, config.sources)
    assert.equal(result.root, mobile ? runtimeRoot : platform === 'win32'
      ? path.join(projectRoot, 'update', 'content-updates')
      : path.join(root, 'Library', 'Application Support', 'CicaTavern', 'content-updates'))
    dirs.add(contentStorage(result).dir)
    await put(projectRoot, 'package.json', { version: '3.2.2' })
    assert.deepEqual(await runtimeContent(host), { invalid: true })
  }
  assert.equal(dirs.size, 5)
})

test('native recovery marker is consumed once, automatic opt-out survives restart', async t => {
  const root = await folder(t)
  const runtimeRoot = path.join(root, 'no-backup')
  await mkdir(runtimeRoot)
  const { config } = target('android')
  const host = { projectRoot: root, runtimeRoot, edition: 'android', arch: 'arm64', mobilePlatform: 'android', nativeBuild: config.build }
  await put(root, 'package.json', { version: config.version })
  await put(root, 'content-updates.json', config)
  const marker = path.join(runtimeRoot, 'safe-next')
  await writeFile(marker, '')
  for (const expected of [true, false]) {
    const options = await runtimeContent(host)
    assert.equal(options.safeMode, expected)
    const client = await openContent(options)
    try {
      await assert.rejects(stat(marker), { code: 'ENOENT' })
      assert.equal(client.status().auto, false)
      assert.equal(client.status().wifiOnly, true)
      assert.equal(client.status().revision, 0)
    } finally { await client.close() }
  }
})

test('native connection takes precedence over page hints, stale or metered paths stay manual', async t => {
  const root = await folder(t)
  let now = Date.now()
  const feed = await localFeed('android-test', () => now)
  t.after(() => feed.close())
  feed.publish(candidate(), 1, '手机间距')
  const client = await openContent({ ...feed.config(root), mobile: true, now: () => now, network: () => networkSignal(root, now) })
  try {
    const snap = client.snapshot()
    await client.run('ready', snap)
    for (const signal of [null, { wifi: true, metered: true }, { wifi: false, metered: false }, { wifi: true, metered: false, at: now - 91000 }]) {
      if (signal) await put(root, 'network.json', { at: now, ...signal })
      const result = await client.run('auto', { ...snap, wifi: true })
      assert.equal(result.pending, 0)
      assert.ok(result.error.includes('Wi-Fi'))
      now += 8 * 3600000
    }
    assert.deepEqual(feed.requests, Array(4).fill('/index.json'))
    await put(root, 'network.json', { at: now, wifi: true, metered: false })
    assert.equal((await client.run('auto', { ...snap, wifi: false })).pending, 1)
  } finally { await client.close() }
})

test('a hung index or archive cannot consume the other mirror’s budget; base paths are retained', async t => {
  const root = await folder(t)
  const feed = await localFeed('test')
  t.after(() => feed.close())
  feed.publish(candidate(), 1, '行距')
  for (const kind of ['index', 'archive']) {
    const seen = []
    const slow = createServer((req, res) => {
      seen.push(req.url)
      if (kind === 'archive' && req.url.endsWith('/index.json')) res.end(feed.objects.get('/index.json'))
    })
    slow.listen(0, '127.0.0.1')
    await once(slow, 'listening')
    const prefix = 'http://127.0.0.1:' + slow.address().port + '/path/to/build'
    const client = await openContent({
      ...feed.config(path.join(root, kind)), sources: [prefix, feed.origin], indexTimeout: 1500, downloadTimeout: 1500,
    })
    try {
      const snapshot = client.snapshot()
      await client.run('ready', snapshot)
      const result = await client.run('check', snapshot)
      assert.equal(result.pending, 1, result.error)
      assert.equal(seen[0], '/path/to/build/index.json')
      assert.equal(seen.length, kind === 'archive' ? 2 : 1)
    } finally {
      await client.close()
      slow.closeAllConnections()
      await new Promise(resolve => slow.close(resolve))
    }
  }
})

test('a newly shipped source requires a new privacy choice; can opt out before page-ready', async t => {
  const dir = await folder(t)
  const { config } = target('win32', 'x64')
  const app = createApp({
    dataRoot: path.join(dir, 'data'), proxy: 'off', edition: 'release',
    contentUpdates: { ...config, root: path.join(dir, 'updates') },
  })
  const server = await app.listen({ port: 0 })
  try {
    const url = 'http://127.0.0.1:' + app.bound().port + '/api/'
    await app.store.saveSettings({ privacyNotice: 1 })
    const status = await (await fetch(url + 'status')).json()
    assert.ok(status.privacyNoticeVersion > 1)
    const { snapshot } = await (await fetch(url + 'content-update')).json()
    const run = async body => {
      const response = await fetch(url + 'content-update', {
        method: 'POST', headers: { 'x-agent-tavern': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ bootId: snapshot.bootId, ...body }),
      })
      assert.equal(response.status, 200)
      return response.json()
    }
    assert.equal((await run({ action: 'settings', auto: false })).auto, false)
    await run({ action: 'ready' })
    assert.equal((await run({ action: 'auto' })).checkedAt, 0)
  } finally {
    app.network.stop()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await app.closeContent()
  }
})

test('an upgrade preserves download choices without inheriting any pending content', async t => {
  const root = await folder(t)
  const feed = await localFeed('first-build')
  t.after(() => feed.close())
  feed.publish(candidate(), 1, '移动端演练')
  const previous = await openContent(feed.config(root))
  try {
    const snapshot = previous.snapshot()
    await previous.run('ready', snapshot)
    await previous.run('settings', { bootId: snapshot.bootId, auto: false, wifiOnly: true })
    assert.equal((await previous.run('check', snapshot)).pending, 1)
  } finally { await previous.close() }
  const next = await openContent({ ...feed.config(root), baseId: 'another-build' })
  try {
    const status = next.status()
    assert.equal(status.auto, false)
    assert.equal(status.wifiOnly, true)
    assert.equal(status.pending, 0)
    assert.equal(status.revision, 0)
    assert.deepEqual(status.history, [])
  } finally { await next.close() }
})
