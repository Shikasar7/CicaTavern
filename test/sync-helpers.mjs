// Two CicaTavern instances in this process for the 多端同步 tests: A lets others connect, B pairs with it.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { call, createSyncServer, hello, postJson } from '../server/sync/channel.mjs'

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const json = value => JSON.stringify(value, null, 1)

export async function instance(t, { prepare, edition = 'release', discoveryPort = 0, extra = {}, workshop } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'sync-'))
  await prepare?.(dataRoot)
  const app = createApp({ dataRoot, proxy: 'off', edition, sync: { timers: false, discoveryPort, discoveryTargets: ['127.0.0.1'], port: 0, ...extra }, ...(workshop ? { workshop } : {}) })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    await app.sync.stop()
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const text = await res.text()
    let value
    try {
      value = JSON.parse(text)
    } catch {
      value = text
    }
    return { status: res.status, body: value }
  }
  const ok = async (pathname, options) => {
    const res = await call(pathname, options)
    if (res.status !== 200) throw new Error(`${options?.method ?? 'GET'} ${pathname} → ${res.status} ${JSON.stringify(res.body)}`)
    return res.body
  }
  const file = rel => path.join(dataRoot, ...rel.split('/'))
  const put = async (rel, data) => {
    await mkdir(path.dirname(file(rel)), { recursive: true })
    await writeFile(file(rel), typeof data === 'string' || Buffer.isBuffer(data) ? data : json(data))
  }
  const read = async rel => JSON.parse(await readFile(file(rel), 'utf8'))
  const has = async rel => Boolean(await readFile(file(rel)).catch(() => null))
  return { app, base, dataRoot, call, ok, put, read, has, file }
}

/** A (listening) and B paired. → { a, b, peerOfB (A's id as B knows it), peerOfA } */
export async function pairedPair(t, options = {}) {
  const discoveryPort = 41000 + Math.floor(Math.random() * 8000)
  const a = await instance(t, { prepare: options.prepareA, discoveryPort, extra: options.extraA, workshop: options.workshop })
  const b = await instance(t, { prepare: options.prepareB, discoveryPort, extra: options.extraB, workshop: options.workshop })
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'A', serve: true } })
  await b.ok('/api/sync/device', { method: 'PUT', body: { name: 'B' } })
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const port = a.app.sync.serverPort()
  const paired = await b.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code } })
  const aView = await a.ok('/api/sync')
  return { a, b, idOfA: paired.id, idOfB: aView.peers[0].id, port, code }
}

/** Simulate a 4.0.0 hub. It neither negotiates plugin data nor advertises private provider field handling. */
export async function legacyHub(t, a) {
  const at = { host: '127.0.0.1', port: a.app.sync.serverPort() }
  const { deviceId } = await hello(at)
  const keyOf = async id => (await a.read('sync/peers.json')).peers.find(peer => peer.id === id)?.key ?? null
  const pair = Object.fromEntries(['start', 'seal', 'open', 'finish'].map(step => [step, body => postJson(at, `/sync/v1/pair/${step}`, body)]))
  const seen = []
  const server = createSyncServer({
    hello: () => hello(at), pair, keyOf,
    async call(me, op, { plugins: _plugins, ...args }, payload) {
      const answer = await call({ address: at, me, peer: deviceId, key: await keyOf(me) }, op, args, payload)
      if (op === 'manifest') for (const name of ['providerSecrets', 'sharedMusic']) delete answer.result[name]
      seen.push({ op, keys: [args.key, ...Object.keys(args.entries ?? {}), ...Object.keys(answer.result?.items ?? {}), ...(answer.result?.gone ?? []), ...Object.keys(answer.result?.skip ?? {})].filter(Boolean), plugins: answer.result?.plugins })
      return answer
    },
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  return { port: server.address().port, seen }
}

export const card = (id, name, extra = {}) => ({ id, name, description: `${name} desc`, personality: '', scenario: '', firstMes: 'hi', alternateGreetings: [], mesExample: '', systemPrompt: '', postHistoryInstructions: '', creatorNotes: '', creator: '', tags: [], spec: 'chara_card_v2', book: null, worldbookIds: [], hasAvatar: true, importedAt: '2026-12-01T00:00:00.000Z', ...extra })
export const chat = (id, cardId, nodes, extra = {}) => ({ id, cardId, title: `chat ${id}`, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', names: { char: 'X', user: 'Me' }, systemPrompt: '', presetId: null, bookIds: [], tips: {}, nodes, ...extra })
export const nodes = (...texts) => {
  const out = { root: { id: 'root', parent: null, role: 'system', text: '', sel: texts.length ? 'n0' : null, createdAt: '2026-12-01T00:00:00.000Z' } }
  texts.forEach((text, i) => {
    out[`n${i}`] = { id: `n${i}`, parent: i ? `n${i - 1}` : 'root', role: i % 2 ? 'assistant' : 'user', text, sel: i + 1 < texts.length ? `n${i + 1}` : null, createdAt: '2026-12-01T00:00:00.000Z' }
  })
  return out
}
