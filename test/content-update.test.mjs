import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { png } from './content-fixture.mjs'
import { mkdtemp, rm, writeFile, readFile, readdir } from 'node:fs/promises'
import { localFeed, prepare } from './content-feed.mjs'
import { openContent } from '../server/update/content/client.mjs'
import { contentStorage } from '../server/update/content/storage.mjs'
import { chooseFeed, hash, readFeed, selectTarget, unpack } from '../server/update/content/format.mjs'
import { tuned } from '../server/update/content/tune.mjs'
import { zipEntries } from '../server/update/zip.mjs'

const gap = value => ({ key: 'layout/memory.story.rowGapPx', value })
const title = value => ({ key: 'text/zh-Hans/help.patch.nextBoot', value })
const image = data => ({ key: 'images/help.patch.preview', value: data.toString('base64') })
const make = v => prepare([gap(v)])
const reference = bytes => ({ bytes: bytes.length, sha256: hash(bytes) })

async function setup(t, options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'content-test-'))
  let now = Date.now()
  const feed = await localFeed('3.2.1-win-x64-test', () => now)
  const config = { ...feed.config(root), now: () => now, ...options }
  let client
  t.after(async () => {
    await client?.close()
    await feed.close()
    await rm(root, { recursive: true, force: true })
  })
  return {
    config, feed, disk: contentStorage(config), advance: ms => { now += ms },
    async start(confirm = true) {
      await client?.close()
      client = await openContent(config)
      if (confirm) await client.run('ready', client.snapshot())
      return client
    },
    run(action, args) { return client.run(action, { bootId: client.snapshot().bootId, ...args }) },
  }
}

test('only declared display changes, never extract or partially accept mixed code/data', () => {
  const pack = prepare([gap(12), title('下次启动'), image(png())])
  assert.deepEqual(unpack(pack.bytes, reference(pack.bytes)).png, png())
  assert.equal(prepare([gap(13), { key: 'server/chats.mjs', value: null }]).route, 'full')
  for (const changes of [[gap(7)], [gap(12.5)], [gap(17)], [gap(11), gap(12)], [title('<img>')], [title('{0}')], [image(Buffer.from('bad'))], [{ key: '../script.js', value: 1 }], [{ key: 'layout/color', value: 1 }]]) {
    assert.throws(() => prepare(changes))
  }
  const bad = Buffer.from(pack.bytes)
  bad[31] ^= 1
  assert.throws(() => unpack(bad, reference(bad)))
  const entry = { name: 'content.json', data: Buffer.from(JSON.stringify(make(10).content)) }
  for (const extra of [entry, { ...entry, name: 'outside' }, { ...entry, name: '../outside' }]) {
    const zip = zipEntries([entry, extra])
    assert.throws(() => unpack(zip, reference(zip)))
  }
})

test('cumulative ZIP keeps old fixes, explicit removal, direct and sequential upgrades converge', async t => {
  const ctx = await setup(t)
  const first = prepare([gap(12), title('首版')])
  const second = prepare([gap(14)], first)
  const third = prepare([gap(null), image(png())], second)
  assert.equal(third.content.text['zh-Hans']['help.patch.nextBoot'], '首版')
  assert.deepEqual(third.content.layout, {})
  ctx.feed.publish(first, 1, 'first')
  const old = await ctx.start()
  await ctx.run('check')
  assert.equal(old.snapshot().gap, undefined)
  const one = await ctx.start()
  assert.equal(one.snapshot().gap, 12)
  ctx.feed.publish(second, 2, 'second')
  ctx.feed.publish(third, 3, 'third')
  await ctx.run('check')
  assert.equal(one.snapshot().gap, 12)
  const three = await ctx.start()
  assert.equal(three.status().revision, 3)
  assert.equal(three.status().previous, 1)
  assert.equal(three.snapshot().gap, undefined)
  assert.ok(three.snapshot().image.startsWith('data:image/png;base64,'))
  ctx.config.root = path.join(ctx.config.root, 'new')
  await ctx.start()
  await ctx.run('check')
  const direct = await ctx.start()
  assert.equal(direct.snapshot().key, three.snapshot().key)
  assert.equal(direct.status().previous, 0)
})

test('trial not acknowledged, delayed acknowledgement, manual retry, user rollback and safe mode', async t => {
  const ctx = await setup(t)
  ctx.feed.publish(make(12), 1, 'first')
  await ctx.start()
  await ctx.run('check')
  const interrupted = await ctx.start(false)
  assert.equal(interrupted.status().trial, true)
  const fallback = await ctx.start(false)
  await assert.rejects(fallback.run('ready', interrupted.snapshot()), /启动标识/)
  await ctx.run('ready')
  assert.equal(fallback.status().revision, 0)
  assert.equal(fallback.status().paused, true)
  ctx.advance(8 * 3600000)
  assert.equal((await ctx.run('auto')).pending, 0)
  await ctx.run('check')
  const stable = await ctx.start()
  assert.equal(stable.status().revision, 1)
  ctx.feed.publish(make(14), 2, 'second')
  await ctx.run('check')
  await ctx.start()
  await ctx.run('rollback')
  assert.equal((await ctx.start()).status().revision, 1)
  await ctx.run('safe')
  const original = await ctx.start()
  assert.equal(original.status().revision, 0)
  assert.equal(original.status().auto, false)
})

test('pending and running withdrawals persist before another download; mirror replay cannot restore them', async t => {
  const ctx = await setup(t)
  ctx.feed.publish(make(12), 1, 'first')
  await ctx.start()
  await ctx.run('check')
  await ctx.start()
  ctx.feed.publish(make(13), 2, 'second')
  await ctx.run('check')
  ctx.feed.revoke(2)
  assert.equal((await ctx.run('check')).pending, 0)
  ctx.feed.publish(make(14), 3, 'third')
  await ctx.run('check')
  const c = await ctx.start()
  const stale = ctx.feed.objects.get('/index.json')
  ctx.feed.revoke(3)
  assert.equal((await ctx.run('check')).rollback, true)
  assert.equal(c.snapshot().gap, 14)
  ctx.feed.objects.set('/index.json', stale)
  assert.match((await ctx.run('check')).error, /序号过旧/)
  await ctx.feed.close()
  const prior = await ctx.start()
  assert.equal(prior.snapshot().gap, 12)
  assert.equal(prior.status().revision, 1)
})

test('signature, expiry, channel, build, conflicting sequence, rollout and source priority', async t => {
  const { feed, config } = await setup(t)
  const one = feed.publish(make(14), 1, 'first')
  const first = readFeed(feed.objects.get('/index.json'), config)
  const next = feed.publish(make(11), 2, 'second', 10)
  const signed = feed.objects.get('/index.json')
  const second = readFeed(signed, config)
  assert.equal(chooseFeed([second, first], null, Date.now()).id, second.id)
  const changed = readFeed(feed.envelope({ ...next, note: 'other' }), config)
  assert.throws(() => chooseFeed([changed, second], null, Date.now()), /不一致/)
  assert.throws(() => chooseFeed([first], second, Date.now()), /过旧/)
  assert.throws(() => chooseFeed([first], null, Date.parse(one.expiresAt)), /过期/)
  for (const options of [{ baseId: 'other' }, { channel: 'other' }, { publicKey: 'invalid' }]) {
    assert.throws(() => readFeed(signed, { ...config, ...options }))
  }
  const outer = JSON.parse(signed)
  outer.payload = Buffer.from(JSON.stringify(one)).toString('base64')
  assert.throws(() => readFeed(Buffer.from(JSON.stringify(outer)), config), /签名/)
  const promoted = feed.promote(20)
  const cohort = Array.from({ length: 100 }, (_, i) => String(i))
  assert.ok(cohort.some(id => selectTarget(next, id).revision === 1))
  assert.ok(cohort.some(id => selectTarget(next, id).revision === 2))
  for (const id of cohort) assert.ok(selectTarget(promoted, id).revision >= selectTarget(next, id).revision)
})

test('automatic checks obey permissions, Wi-Fi and pause; manual download survives opt out', async t => {
  let permitted = false
  const ctx = await setup(t, { permit: async () => permitted, mobile: true })
  ctx.feed.publish(make(12), 1, 'first')
  await ctx.start()
  await ctx.run('auto')
  assert.equal(ctx.feed.requests.length, 0)
  permitted = true
  await ctx.run('auto')
  assert.deepEqual(ctx.feed.requests, ['/index.json'])
  ctx.advance(2 * 3600000)
  await Promise.all([ctx.run('auto', { wifi: true }), ctx.run('auto', { wifi: true })])
  assert.equal(ctx.feed.requests.length, 3)
  permitted = false
  const old = await ctx.start()
  assert.equal(old.status().revision, 0)
  assert.equal(old.status().pending, 1)
  assert.equal((await ctx.run('pause')).pending, 0)
  await ctx.run('settings', { auto: false })
  assert.equal((await ctx.run('check')).pending, 1)
  assert.equal((await ctx.start()).status().revision, 1)
})

test('expired candidate waits for renewal; confirmed contents stay available offline', async t => {
  const ctx = await setup(t)
  ctx.feed.publish(make(15), 1, 'one')
  await ctx.start()
  await ctx.run('check')
  ctx.advance(31 * 86400000)
  const held = await ctx.start()
  assert.equal(held.status().expired, true)
  assert.equal(held.status().revision, 0)
  ctx.feed.promote(100)
  await ctx.run('check')
  assert.equal((await ctx.start()).status().revision, 1)
  ctx.advance(31 * 86400000)
  assert.equal((await ctx.start()).status().revision, 1)
})

test('isolated single writer, damaged ZIP, interrupted state and restoration from mirror', async t => {
  const ctx = await setup(t)
  const pack = make(16)
  ctx.feed.publish(pack, 1, 'first')
  await ctx.start()
  await assert.rejects(openContent(ctx.config), /正在使用/)
  const key = '/' + pack.sha256 + '.zip'
  ctx.feed.objects.set(key, Buffer.from('bad'))
  assert.match((await ctx.run('check')).error, /校验失败/)
  ctx.feed.objects.set(key, pack.bytes)
  await ctx.run('check')
  const file = path.join(ctx.disk.dir, key.slice(1))
  assert.ok(pack.bytes.equals(await readFile(file)))
  await writeFile(file, 'bad')
  const recovered = await ctx.start()
  assert.equal(recovered.status().revision, 0)
  assert.ok(!(await readdir(ctx.disk.dir)).includes(key.slice(1)))
  await ctx.run('check')
  await ctx.start()
  await writeFile(path.join(ctx.disk.dir, 'state.json'), '{')
  const restored = await ctx.start()
  assert.equal(restored.status().revision, 1)
  assert.equal(restored.status().auto, false)
})

test('independent mirrors: newest valid index, bad archive fallback, conflicts and signature failure', async t => {
  const ctx = await setup(t)
  const mirror = await localFeed(ctx.config.baseId)
  t.after(() => mirror.close())
  ctx.config.sources.push(mirror.origin)
  ctx.feed.publish(make(9), 1, 'first')
  const prior = ctx.feed.objects.get('/index.json')
  const next = ctx.feed.publish(make(11), 2, 'second')
  const latest = ctx.feed.objects.get('/index.json')
  const key = '/' + next.target.sha256 + '.zip'
  mirror.objects.set('/index.json', latest)
  mirror.objects.set(key, ctx.feed.objects.get(key))
  ctx.feed.objects.set('/index.json', prior)
  ctx.feed.objects.set(key, Buffer.from('bad'))
  await ctx.start()
  assert.equal((await ctx.run('check')).pending, 2)
  assert.ok(mirror.requests.includes(key))
  ctx.feed.objects.set('/index.json', ctx.feed.envelope({ ...next, note: 'conflict' }))
  assert.match((await ctx.run('check')).error, /不一致/)
  mirror.objects.set('/index.json', mirror.envelope(next))
  ctx.feed.objects.set('/index.json', mirror.envelope(next))
  assert.match((await ctx.run('check')).error, /签名/)
  assert.equal((await ctx.start()).status().revision, 2)
})

test('withdrawal of an older release removes it from rollback choices, never load a foreign build', async t => {
  const ctx = await setup(t)
  ctx.feed.publish(make(9), 1, 'first')
  await ctx.start()
  await ctx.run('check')
  await ctx.start()
  ctx.feed.publish(make(11), 2, 'next')
  await ctx.run('check')
  const client = await ctx.start()
  ctx.feed.revoke(1)
  await ctx.run('check')
  assert.equal(client.status().previous, 0)
  await ctx.run('rollback')
  assert.equal((await ctx.start()).status().revision, 0)
  await ctx.run('check')
  ctx.config.baseId = 'other-build'
  assert.equal((await ctx.start()).status().revision, 0)
  assert.match((await ctx.run('check')).error, /构建/)
})

test('same service cannot be switched by stale pages; no requests before ready or during full updates', async t => {
  let busy = true
  const ctx = await setup(t, { busy: () => busy })
  ctx.feed.publish(make(16), 1, 'first')
  const app = await ctx.start(false)
  await assert.rejects(ctx.run('auto'), /重新打开/)
  await ctx.run('ready')
  await ctx.run('check')
  assert.equal(ctx.feed.requests.length, 0)
  busy = false
  const stale = app.snapshot()
  const next = await ctx.start()
  await assert.rejects(next.run('rollback', stale), /重新打开/)
  assert.equal(ctx.feed.requests.length, 0)
  await ctx.run('settings', { auto: false })
  await ctx.run('auto')
  assert.equal(ctx.feed.requests.length, 0)
})

const tune = (name, value) => ({ key: 'tune/' + name, value })
test('parameters: schema 2 only with one, each of the values given, and only its own platform\'s', () => {
  const one = prepare([tune('workshop.addressRefreshCooldownSec', 120), gap(12)])
  assert.equal(one.content.schema, 2)
  assert.deepEqual(unpack(one.bytes, reference(one.bytes), 'win32').content.tune, { 'workshop.addressRefreshCooldownSec': 120 })
  const none = prepare([tune('workshop.addressRefreshCooldownSec', null)], one)
  assert.deepEqual([none.content.schema, 'tune' in none.content], [1, false])
  assert.deepEqual(none.bytes, make(12).bytes, 'the same package an app before 4.0.0 reads')
  for (const bad of [tune('workshop.addressRefreshCooldownSec', 61), tune('workshop.addressRefreshCooldownSec', '60'), tune('workshop.retryChangedAddress', 1), tune('ios.pageRecheckDelayMs', 0), tune('workshop.address', 'https://a.example')]) assert.throws(() => prepare([bad]))
  const phone = prepare([tune('ios.pageRecheckDelayMs', 1200)])
  assert.equal(unpack(phone.bytes, reference(phone.bytes), 'ios').content.tune['ios.pageRecheckDelayMs'], 1200)
  assert.throws(() => unpack(phone.bytes, reference(phone.bytes), 'win32'), /不适用于这个平台/)
  const made = content => zipEntries([{ name: 'content.json', data: Buffer.from(JSON.stringify(content)), when: new Date(2000, 0, 1) }])
  for (const content of [{ schema: 1, layout: {}, text: {}, images: [], tune: { 'workshop.retryChangedAddress': false } }, { schema: 2, layout: {}, text: {}, images: [] }, { schema: 2, layout: {}, text: {}, images: [], tune: {} }, { schema: 3, layout: {}, text: {}, images: [] }]) {
    const zip = made(content)
    assert.throws(() => unpack(zip, reference(zip)))
  }
})

test('parameters take hold at the next whole start, go with a rollback, and one for another platform is not used', async t => {
  const ctx = await setup(t, { platform: 'win32' })
  const all = client => tuned(client.tune())
  const usual = { 'workshop.addressRefreshCooldownSec': 60, 'workshop.retryChangedAddress': true, 'ios.pageRecheckDelayMs': 800, 'ios.retryOptionalResource': true }
  let client = await ctx.start()
  assert.deepEqual(all(client), usual)
  ctx.feed.publish(prepare([tune('workshop.addressRefreshCooldownSec', 30)]), 1, '等待时间')
  await ctx.run('check')
  assert.deepEqual(all(client), usual, 'not before the app is started again')
  client = await ctx.start()
  assert.deepEqual(all(client), { ...usual, 'workshop.addressRefreshCooldownSec': 30 })
  ctx.feed.publish(prepare([tune('ios.retryOptionalResource', false)]), 2, '别的平台')
  await ctx.run('check')
  assert.match(client.status().error, /不适用于这个平台/)
  client = await ctx.start()
  assert.deepEqual(all(client), { ...usual, 'workshop.addressRefreshCooldownSec': 30 }, 'the last good one stays')
  await ctx.run('rollback')
  assert.equal(all(client)['workshop.addressRefreshCooldownSec'], 30)
  client = await ctx.start()
  assert.deepEqual(all(client), usual)
})
