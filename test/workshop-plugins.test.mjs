// 插件 from the workshop (plans/19 第八节 5): an official one must have been read; it comes in off and reviewed, an
// update that can do more is asked about first, and a malicious 下架 turns it off and holds it off.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { newKeyPair, OFFICIAL, checkRequires, appFeatures } from '../server/workshop/format.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const KEYS = newKeyPair()
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const PANEL = '<!doctype html><html><body><p>今天晴</p></body></html>'
const file = scripts => Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '天气', about: '报天气', scripts, pages: { panel: { title: '天气', html: PANEL } } }))
const WEATHER = "eventOn(tavern_events.MESSAGE_RECEIVED, () => { toastr.info('晴') })"
const PLUGIN = (version = '1.0.0', scripts = [script('报天气', WEATHER)], meta = {}) => ({
  meta: { id: 'someone.weather', type: 'plugin', name: '天气', version, rating: 'all', fileName: `someone.weather-${version}.json`, ...meta },
  bytes: file(scripts),
})
const source = (items, options = {}) => buildSource({ items, privateKeyPem: KEYS.privateKeyPem, serial: 1, ...options })

test('large plugins require an app that keeps them whole', () => {
  const item = PLUGIN('1.0.0', Array.from({ length: 11 }, (_, i) => script(String(i), '1')), { requires: { features: { pluginCapacityV2: 'optional' } } })
  const files = source([item])
  const [listed] = JSON.parse(files.get(JSON.parse(files.get('source.json')).shards[0].file))
  const { pluginCapacityV2, ...old } = appFeatures()
  assert.equal(pluginCapacityV2, true)
  assert.ok(checkRequires(listed, { features: old }).blocks.some(b => b.code === 'unknown-feature'))
  assert.deepEqual(checkRequires(listed, { features: appFeatures() }).blocks, [])
})

async function host(t, files) {
  const state = { files }
  const server = http.createServer((req, res) => {
    const body = state.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function tavern(t, base) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-ws-plugins-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }] } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const refresh = async () => (await call('/api/workshop/refresh', { method: 'POST' })).body
  await refresh()
  return { call, refresh }
}

test('a plugin from the official workshop: read first, in off and reviewed, more in an update asked about, a malicious one held off', async t => {
  const served = await host(t, source([PLUGIN()]))
  const { call, refresh } = await tavern(t, served.base)
  const listed = (await call('/api/workshop/items/someone.weather')).body
  assert.equal(listed.type, 'plugin')
  assert.deepEqual(listed.scripts.uses, ['panel'])
  assert.deepEqual(listed.blocks.map(block => block.code), ['unread'], 'nobody has read its code yet')

  served.files = source([PLUGIN('1.0.0', undefined, { scripts: { read: true } })], { serial: 2 })
  await refresh()
  assert.equal((await call('/api/workshop/items/someone.weather/install', { method: 'POST', body: {} })).status, 200)
  let [plugin] = (await call('/api/plugins')).body
  assert.deepEqual([plugin.name, plugin.on, plugin.from, plugin.unreviewed], ['天气', false, 'workshop', false])
  assert.deepEqual(plugin.uses, ['panel'])
  assert.equal((await call(`/api/plugins/${plugin.id}/pages/panel`)).body.html, PANEL)
  await call(`/api/plugins/${plugin.id}`, { method: 'PUT', body: { on: true } })
  // What the player answers it and turns off in its 权限: kept through the update below, and no change of its file's.
  await call('/api/global-scripts/permissions', { method: 'PUT', body: { plugin: plugin.id, kind: 'generate', decision: 'allow' } })
  assert.deepEqual((await call(`/api/plugins/${plugin.id}/abilities`, { method: 'PUT', body: { code: 'panel', on: false } })).body.off, ['panel'])

  // A version that connects somewhere: asked first, nothing changed while asking; then in, still on, its hosts its own.
  const more = script('报天气', "eventOn(tavern_events.MESSAGE_RECEIVED, async () => { await fetch('https://api.weather.example/today') })")
  served.files = source([PLUGIN('1.1.0', [more], { scripts: { read: true, why: { net: '查天气' } } })], { serial: 3 })
  await refresh()
  const asked = await call('/api/workshop/items/someone.weather/update', { method: 'POST', body: {} })
  assert.equal(asked.status, 409)
  assert.equal(asked.body.needsConfirm, true)
  assert.deepEqual(asked.body.more.hosts, ['api.weather.example'])
  assert.deepEqual((await call('/api/plugins')).body[0].hosts, [])
  assert.equal((await call('/api/workshop/items/someone.weather/update', { method: 'POST', body: { confirmMore: true } })).status, 200)
  ;[plugin] = (await call('/api/plugins')).body
  assert.deepEqual([plugin.on, plugin.uses, plugin.hosts], [true, ['net'], ['api.weather.example']])
  assert.deepEqual([plugin.off, plugin.added], [['panel'], ['net']])
  assert.deepEqual((await call('/api/global-scripts')).body.scriptPermissions.byPlugin[plugin.id], { generate: 'allow', off: ['panel'] })
  assert.equal((await call('/api/workshop/installed')).body.items.find(one => one.id === 'someone.weather').status, 'latest')

  // Marked malicious: off, and on again only knowingly.
  served.files = source([], { serial: 4, revoked: [{ id: 'someone.weather', reason: 'malicious', note: '会把对话发出去' }] })
  await refresh()
  ;[plugin] = (await call('/api/plugins')).body
  assert.deepEqual([plugin.on, plugin.locked], [false, 'malicious'])
  assert.equal((await call(`/api/plugins/${plugin.id}`, { method: 'PUT', body: { on: true } })).status, 409)
  assert.equal((await call(`/api/plugins/${plugin.id}`, { method: 'PUT', body: { on: true, knowingly: true } })).body.on, true)
})
