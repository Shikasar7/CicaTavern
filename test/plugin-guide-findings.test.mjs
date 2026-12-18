// What writing the plugin guide turned up (2026-12-06), and a 发布 detail from the review the same day:
// - the workshop's scan counted a script that listens to events and leaves the page alone as one run on the server; a
//   scoreboard listening to messages runs on the page;
// - a plugin read in again from a file came in as 「名字 (2)」, its settings (kept by name) left behind: now asked,
//   replaced in place with its name, switch and settings; switched off if it can do more;
// - the frames' localStorage, shared by every card and plugin, dropped what did not fit without a word: a frame is told
//   its room and a save that does not fit throws;
// - the backend once named everyone 「新作者」: not signed into a source as a name.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { scanPieces } from '../server/workshop/scan.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
// The review script is the owner's own and not in the public repository (scripts/public-files.mjs): skipped there.
const review = existsSync(new URL('../scripts/workshop-review.mjs', import.meta.url)) ? await import('../scripts/workshop-review.mjs') : null
const noReview = !review && 'scripts/workshop-review.mjs is not in the public repository'
import { browserPath, openPage } from './browser-page.mjs'

test('the scan says a script runs on the server only when the app runs it there', () => {
  const serverCount = code => scanPieces([{ where: 'script', name: 'x', code }]).server
  assert.equal(serverCount('let score = 0\neventOn(tavern_events.MESSAGE_RECEIVED, () => { score++ })'), 0, 'a scoreboard: on the page')
  assert.equal(serverCount("eventOn('掷骰', () => {})"), 0)
  assert.equal(serverCount('eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { variables.stat_data.x = 1 })'), 1, 'follows MVU, no page: on the server')
  assert.equal(serverCount('eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => { document.body.append("x") })'), 0, 'touches the page')
  // As the app decides it (helper-scripts.mjs kindOf, the reviewer's 第 7 条): a schema and a short loader are not run there.
  assert.equal(serverCount('registerMvuSchema(z.object({ hp: z.number() }))\neventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { variables.stat_data.hp = 1 })'), 0, 'a schema')
  assert.equal(serverCount("import 'https://cdn.example.org/rules.js'\neventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})"), 0, 'a loader')
})

const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const pluginFile = (scripts, about = '计分') => ({ format: PLUGIN_FORMAT, version: 1, name: '计分板', about, scripts, pages: {} })

test('a plugin read in again from a file: asked first; replaced in place (name, switch, settings kept), off when it can do more', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-again-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(base + pathname, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const upload = (json, more = {}) => call('/api/plugins/import', 'POST', { filename: 'p.json', data: Buffer.from(JSON.stringify(json)).toString('base64'), ...more })
  const list = async () => (await call('/api/plugins')).body

  // Nothing of its name yet: nothing to ask.
  assert.deepEqual((await upload(pluginFile([script('计分', 'let n = 0')]), { check: true })).body, { name: '计分板', same: null, matches: [] })
  const first = (await upload(pluginFile([script('计分', 'let n = 0')]))).body
  await call(`/api/plugins/${first.id}`, 'PUT', { on: true })
  assert.equal((await list()).length, 1)

  const check = await upload(pluginFile([script('计分', 'let n = 0')]), { check: true, capacity: true })
  assert.equal(check.body.capacity.scriptChars, 9)
  const prep = await call('/api/workshop/publish/prepare', 'POST', { type: 'plugin', localId: first.id })
  assert.equal(prep.body.capacity?.scriptChars, 9, prep.body.error)
  const before = (await call(`/api/plugins/${first.id}/file`)).body
  const oversized = { ...pluginFile([script('改动', '2')]), pages: { settings: { html: 'x'.repeat(2_000_003) } } }
  for (const options of [{ check: true, capacity: true }, { replace: first.id }]) {
    const refused = await upload(oversized, options)
    assert.equal(refused.status, 400)
    assert.match(refused.body.error, /settings.*超出 3 /)
  }
  assert.deepEqual((await call(`/api/plugins/${first.id}/file`)).body, before)
  assert.equal((await list())[0].on, true)

  // Read in again: asked, nothing put in yet.
  assert.deepEqual((await upload(pluginFile([script('计分', 'let n = 1')]), { check: true })).body, { name: '计分板', same: { id: first.id, name: '计分板' }, matches: [{ id: first.id, name: '计分板', by: 'name', on: true, more: { uses: [], hosts: [] } }] })
  assert.equal((await list()).length, 1)
  // Replaced: the same plugin, its switch and (the file says the same one) its name; a new name is test/plugin-replace's.
  const replaced = (await upload(pluginFile([script('计分', 'let n = 1')], '计分，新版'), { replace: first.id })).body
  assert.deepEqual([replaced.id, replaced.name, replaced.on, replaced.turnedOff ?? false], [first.id, '计分板', true, false])
  assert.deepEqual((await list()).map(one => [one.id, one.name, one.about]), [[first.id, '计分板', '计分，新版']])
  // A version that can do more: replaced, and off until looked at.
  const more = (await upload(pluginFile([script('计分', "fetch('https://scores.example/x')")]), { replace: first.id })).body
  assert.deepEqual([more.id, more.on, more.turnedOff], [first.id, false, true])
  // The same abilities, but an address it did not reach before (the reviewer's 第 3 条): more, too. Off, and what the player
  // let the old one do is asked again.
  await call(`/api/plugins/${first.id}`, 'PUT', { on: true })
  // Kept by its id (the reviewer's 6 on 51e5c05), apart from a script of its name.
  assert.equal((await call('/api/global-scripts/permissions', 'PUT', { plugin: first.id, kind: 'net', decision: 'always', origin: 'https://scores.example' })).status, 200)
  assert.ok((await app.store.getGlobalScripts()).scriptPermissions?.byPlugin?.[first.id])
  const sameUses = (await upload(pluginFile([script('计分', "fetch('https://scores.example/x')")]), { replace: first.id })).body
  assert.deepEqual([sameUses.on, sameUses.turnedOff ?? false], [true, false], 'nothing more: left on')
  const elsewhere = (await upload(pluginFile([script('计分', "fetch('https://evil.example/x')")]), { replace: first.id })).body
  assert.deepEqual([elsewhere.id, elsewhere.on, elsewhere.turnedOff], [first.id, false, true])
  assert.deepEqual(elsewhere.hosts, ['evil.example'])
  assert.equal((await app.store.getGlobalScripts()).scriptPermissions?.byPlugin?.[first.id], undefined, 'asked again')
  // Another copy, when asked for: as before.
  const copy = (await upload(pluginFile([script('计分', 'let n = 2')]))).body
  assert.notEqual(copy.id, first.id)
  assert.equal(copy.name, '计分板 (2)')
  // Not a plugin's id from a file: refused.
  assert.equal((await upload(pluginFile([script('计分', 'let n = 3')]), { replace: 'nope' })).status, 409)
})

test('the frames\' localStorage, kept on the server: each card or plugin its own room, told only its own; a save past it throws there and then; read per owner, tried again until kept; a browser\'s old keys taken over (run in frames)', async t => {
  const kept = new Map()
  globalThis.localStorage = { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) }
  globalThis.location ??= { origin: 'http://127.0.0.1:8791' }
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' })
  globalThis.document ??= { documentElement: {}, createElement: () => ({ dataset: {}, style: {}, setAttribute() {}, getAttribute: () => null, removeAttribute() {}, addEventListener() {}, isConnected: true }), querySelectorAll: () => [] }
  // The server's store in a folder of its own, reached as the page reaches it (fetch; a frame being made: a synchronous
  // request, answered from what is on disk).
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-frame-storage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const { createFrameStorage, FRAME_OWNER_CHARS: SERVER_CHARS } = await import('../server/frame-storage.mjs')
  const server = createFrameStorage(dir)
  const { readFileSync, readdirSync } = await import('node:fs')
  const onDisk = owner => {
    for (const name of readdirSync(dir)) {
      const json = JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
      if (json.owner === owner) return json.data
    }
    return {}
  }
  const realFetch = globalThis.fetch
  const realXhr = globalThis.XMLHttpRequest
  t.after(() => { globalThis.fetch = realFetch; globalThis.XMLHttpRequest = realXhr })
  const sent = []
  let down = 0
  let refuseNext = 0
  globalThis.fetch = async (pathname, init = {}) => {
    sent.push({ pathname, keepalive: init.keepalive, bytes: init.body ? Buffer.byteLength(init.body) : 0 })
    if (down > 0) {
      down--
      throw new TypeError('Failed to fetch')
    }
    if (refuseNext && pathname === '/api/frame-storage/change') {
      const status = refuseNext
      refuseNext = 0
      return { ok: false, status, json: async () => ({ error: 'too large' }) }
    }
    const body = init.body ? JSON.parse(init.body) : null
    const owner = pathname.startsWith('/api/frame-storage/owner') ? new URL(pathname, 'http://x').searchParams.get('owner') : null
    const value = pathname === '/api/frame-storage/change' ? await server.change(body.owner, body.changes)
      : pathname === '/api/frame-storage/take-over' ? await server.takeOver(body.owners)
        : owner ? await server.one(owner) : null
    return { ok: value !== null, status: value ? 200 : 404, json: async () => value }
  }
  globalThis.XMLHttpRequest = class {
    open(method, url) { this.owner = new URL(url, 'http://x').searchParams.get('owner') }
    send() {
      this.status = 200
      this.responseText = JSON.stringify({ data: onDisk(this.owner) })
    }
  }
  const { FRAME_OWNER_CHARS, forgetFrameStorage, frameStorageRoom, frameStorageSettled, moveOldFrameStorage, storageAnswer, storedFrameStorage } = await import('../web/compat.js')
  assert.equal(FRAME_OWNER_CHARS, SERVER_CHARS)
  const { frame, settle } = await import('./frame-vm.mjs')
  const stored = async card => (await server.one(card)).data

  // What this browser kept before: given to the server at the start, then out of the browser; keys of any name
  // (第 11 条 on 9473618); one an owner has no room for stays in the browser, and is counted.
  kept.set('agent-tavern:frame-storage', JSON.stringify({ cards: { 'card-b': { big: 'x'.repeat(400_000) }, 'card-old': JSON.parse('{"hello":"旧的","__proto__":"p","constructor":"c","toString":"s"}'), 'card-crowd': { a: 'x'.repeat(300_000), b: 'y'.repeat(300_000) } } }))
  assert.deepEqual(await moveOldFrameStorage(), { left: 1, skipped: 0, fresh: true })
  // Said once (L5 on 153d2cf): the next start finds the same and says nothing.
  const leftBehind = kept.get('agent-tavern:frame-storage')
  assert.deepEqual(await moveOldFrameStorage(), { left: 1, skipped: 0, fresh: false })
  kept.set('agent-tavern:frame-storage', leftBehind)
  assert.deepEqual(JSON.parse(kept.get('agent-tavern:frame-storage')), { cards: { 'card-crowd': { b: 'y'.repeat(300_000) } } }, 'what did not fit stays where it was')
  assert.deepEqual(Object.entries(await stored('card-old')).sort(), [['__proto__', 'p'], ['constructor', 'c'], ['hello', '旧的'], ['toString', 's']])
  assert.deepEqual(Object.entries(storedFrameStorage('card-old')).sort(), [['__proto__', 'p'], ['constructor', 'c'], ['hello', '旧的'], ['toString', 's']])
  // What another card keeps tells this one nothing: its room is its own.
  assert.equal(frameStorageRoom('card-a'), FRAME_OWNER_CHARS - 2)

  // Frames, as the page's bridge answers them (storageAnswer) and tells the same owner's other frames the room left;
  // what each frame was told, by whom.
  const told = []
  const framesOf = (card, count) => {
    const list = []
    for (let i = 0; i < count; i++) {
      list.push(frame({ storage: storedFrameStorage(card), storageRoom: card ? frameStorageRoom(card) : 0 }, {
        answer: (op, args) => {
          if (op !== 'storage') return null
          const saved = storageAnswer(card, args.key, args.value)
          if (card) list.forEach((other, j) => j !== i && (told.push(card), other.deliver({ agentTavernStorageRoom: saved.answer.room })))
          return saved.answer
        },
      }))
    }
    return list
  }
  const big = (key, n) => `localStorage.setItem('${key}', 'y'.repeat(${n}))`

  // One frame, three saves before any answer: the third is past its room counting the two on their way, and throws then.
  const [lone] = framesOf('card-a', 1)
  assert.equal(lone.eval(big('a1', 200_000)), undefined)
  assert.equal(lone.eval(big('a2', 200_000)), undefined)
  assert.deepEqual(lone.eval(big('a3', 200_000)), { threw: 'QuotaExceededError' })
  await settle(40)
  await frameStorageSettled()
  assert.deepEqual(Object.keys(await stored('card-a')).sort(), ['a1', 'a2'])
  assert.deepEqual(lone.eval(big('a3', 200_000)), { threw: 'QuotaExceededError' })
  assert.equal(lone.eval("localStorage.setItem('__proto__', 'ok')"), undefined)
  await settle(40)
  await frameStorageSettled()
  assert.equal(Object.hasOwn(await stored('card-a'), '__proto__'), true, 'a key named __proto__ kept')

  // Two frames of one card: the second is told what the first kept, and throws there and then.
  const [one, two] = framesOf('card-c', 2)
  assert.equal(one.eval(big('k1', 300_000)), undefined)
  await settle(40)
  assert.deepEqual(two.eval(big('k2', 300_000)), { threw: 'QuotaExceededError' })
  // Both saved before either heard: the page refuses the second (told only about itself), taken back in its frame.
  const [first, second] = framesOf('card-d', 2)
  assert.equal(first.eval(big('a', 300_000)), undefined)
  assert.equal(second.eval(big('b', 300_000)), undefined)
  await settle(40)
  await frameStorageSettled()
  assert.deepEqual(Object.keys(await stored('card-d')), ['a'])
  assert.equal(second.eval("localStorage.getItem('b')"), null)
  assert.deepEqual(second.eval(big('b2', 300_000)), { threw: 'QuotaExceededError' })

  // A card full to its limit: another card is told nothing of it, and has its whole room.
  told.length = 0
  const [roomy] = framesOf('card-f', 1)
  const [full] = framesOf('card-full', 1)
  assert.equal(full.eval(big('v', 499_000)), undefined)
  assert.deepEqual(full.eval(big('w', 10_000)), { threw: 'QuotaExceededError' }, 'its own limit: there and then')
  await settle(40)
  assert.deepEqual(told, [], 'no frame of anyone else told anything')
  assert.equal(roomy.eval(big('f', 400_000)), undefined)
  await settle(40)
  await frameStorageSettled()
  assert.equal((await stored('card-f')).f.length, 400_000)

  // Saved elsewhere meanwhile (another device): the page's copy, once old, is read again for the next frame made; a save
  // the server then says no to (past the limit by its count) gives the page and the frame what the server keeps.
  await server.change('card-g', [{ key: 'there', value: 'z'.repeat(450_000) }])
  forgetFrameStorage()
  const [late] = framesOf('card-g', 1)
  assert.equal(late.eval("localStorage.getItem('there').length"), 450_000, 'read when its frame was made')
  await server.change('card-g', [{ key: 'more', value: 'm'.repeat(40_000) }])
  assert.equal(late.eval(big('mine', 30_000)), undefined, 'the page did not know of the other save')
  await settle(40)
  await frameStorageSettled()
  assert.deepEqual(Object.keys(await stored('card-g')).sort(), ['more', 'there'])
  assert.deepEqual(Object.keys(storedFrameStorage('card-g')).sort(), ['more', 'there'], 'the page took the server\'s')

  // The server not reached: tried again until it is kept, nothing dropped.
  down = 2
  const [patient] = framesOf('card-h', 1)
  assert.equal(patient.eval("localStorage.setItem('k', 'v')"), undefined)
  await settle(40)
  await frameStorageSettled()
  assert.deepEqual(await stored('card-h'), { k: 'v' })

  // keepalive only while the bodies in flight stay under 60 KiB, counted in bytes: 30 000 Chinese characters (90 KB)
  // go as a plain request, and are kept.
  sent.length = 0
  const [wide] = framesOf('card-zh', 1)
  assert.equal(wide.eval("localStorage.setItem('zh', '字'.repeat(30000))"), undefined)
  await settle(40)
  await frameStorageSettled()
  assert.equal((await stored('card-zh')).zh.length, 30_000)
  assert.equal(sent.at(-1).keepalive, false)
  assert.ok(sent.every(one => !one.keepalive || one.bytes <= 60 * 1024))

  // A frame that is nobody's keeps nothing, and is told none of anyone's room.
  const [nobody] = framesOf(null, 1)
  assert.deepEqual(nobody.eval(big('n', 10)), { threw: 'QuotaExceededError' }, 'no room at all')
  assert.deepEqual(storageAnswer(undefined, 'n', 'v').answer, { room: 0, refused: true })

  // Another tab of this browser: told each save; what it saves, taken into this tab's copy.
  const tab = new BroadcastChannel('agent-tavern-frame-storage')
  t.after(() => tab.close())
  const heard = []
  tab.onmessage = event => heard.push(event.data)
  storedFrameStorage('card-tab')
  const [tabbed] = framesOf('card-tab', 1)
  assert.equal(tabbed.eval("localStorage.setItem('here', '1')"), undefined)
  await settle(60)
  assert.deepEqual(heard.filter(one => one.owner === 'card-tab'), [{ owner: 'card-tab', key: 'here', value: '1' }])
  tab.postMessage({ owner: 'card-tab', key: 'there', value: '2' })
  await settle(60)
  assert.deepEqual(storedFrameStorage('card-tab'), { here: '1', there: '2' })
  await frameStorageSettled()
  // The reviewer's 5 on the release-p0 merge: no value takes a key out everywhere, never the text "undefined": a save of
  // undefined here, and one from another tab.
  heard.length = 0
  storageAnswer('card-tab', 'there', undefined)
  await settle(60)
  assert.deepEqual(storedFrameStorage('card-tab'), { here: '1' })
  assert.deepEqual(heard.filter(one => one.owner === 'card-tab'), [{ owner: 'card-tab', key: 'there', value: null }])
  tab.postMessage({ owner: 'card-tab', key: 'here', value: undefined })
  await settle(60)
  assert.deepEqual(storedFrameStorage('card-tab'), {})
  await frameStorageSettled()
  // The reviewer's 4: another tab's save of one key does not undo this tab's own save of it not yet sent.
  down = 3
  assert.equal(tabbed.eval("localStorage.setItem('mine', 'this tab')"), undefined)
  await settle(20)
  tab.postMessage({ owner: 'card-tab', key: 'mine', value: 'other tab' })
  await settle(60)
  assert.equal(storedFrameStorage('card-tab').mine, 'this tab')
  await frameStorageSettled()
  assert.equal((await stored('card-tab')).mine, 'this tab')

  // M2 on 153d2cf: saved again and again while the server is not reached: what waits is merged by key (the last value),
  // so what goes once it answers is no bigger than the map itself; a refusal as it is (4xx) is not tried again, the
  // server's copy is taken instead.
  sent.length = 0
  down = 4
  const [busy] = framesOf('card-auto', 1)
  for (let i = 0; i < 6; i++) {
    assert.equal(busy.eval(`localStorage.setItem('auto', '${i}'.repeat(300000))`), undefined)
    await settle(30)
  }
  await frameStorageSettled()
  assert.equal((await stored('card-auto')).auto, '5'.repeat(300000))
  const changes = sent.filter(one => one.pathname === '/api/frame-storage/change')
  assert.ok(changes.every(one => one.bytes < 320_000), JSON.stringify(changes.map(one => one.bytes)))
  sent.length = 0
  await server.change('card-4xx', [{ key: 'kept', value: 'server' }])
  forgetFrameStorage()
  const [picky] = framesOf('card-4xx', 1)
  refuseNext = 413
  assert.equal(picky.eval("localStorage.setItem('bad', 'x')"), undefined)
  await settle(60)
  await frameStorageSettled()
  assert.equal(sent.filter(one => one.pathname === '/api/frame-storage/change').length, 1, 'not tried again')
  assert.deepEqual(storedFrameStorage('card-4xx'), { kept: 'server' }, "the server's copy taken")

  // A page opened again reads what was kept.
  forgetFrameStorage()
  assert.deepEqual(Object.keys(storedFrameStorage('card-a')).sort(), ['__proto__', 'a1', 'a2'])
})

test('the frames\' localStorage on the server: past an owner\'s limit nothing is kept; a browser\'s own keys never overwrite the server\'s; kept through a restart; gone with its card', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-frame-storage-http-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const start = async () => {
    const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
    const server = await app.listen({ port: 0 })
    const base = `http://127.0.0.1:${server.address().port}`
    const call = async (p, body, method = body ? 'POST' : 'GET') => (await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
    const stop = async () => {
      app.network?.stop()
      server.closeAllConnections?.()
      await new Promise(resolve => server.close(resolve))
    }
    return { app, call, stop }
  }
  const owner = encodeURIComponent('global:计分板')
  let app = await start()
  assert.deepEqual(await app.call('/api/frame-storage/change', { owner: 'global:计分板', changes: [{ key: 'n', value: '3' }, { key: 'gone', value: 'x' }, { key: 'gone', value: null }] }), { room: 500_000 - JSON.stringify({ n: '3' }).length })
  const refused = await app.call('/api/frame-storage/change', { owner: 'global:计分板', changes: [{ key: 'big', value: 'x'.repeat(500_000) }] })
  assert.equal(refused.refused, true)
  assert.deepEqual(refused.data, { n: '3' }, 'with what it keeps')
  assert.deepEqual(await app.call('/api/frame-storage/take-over', { owners: { 'global:计分板': { n: '旧', m: '新' } } }), { taken: ['global:计分板'], left: {} })
  await app.app.store.saveSettings({ privacyNotice: 1 })
  const card = await app.call('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '卡', first_mes: '你好', extensions: {} } })).toString('base64') })
  await app.call('/api/frame-storage/change', { owner: card.id, changes: [{ key: 'k', value: 'v' }] })
  await app.stop()
  app = await start()
  assert.deepEqual((await app.call(`/api/frame-storage/owner?owner=${owner}`)).data, { n: '3', m: '新' })
  assert.deepEqual((await app.call(`/api/frame-storage/owner?owner=${card.id}`)).data, { k: 'v' })
  // Its card deleted: what its frames kept goes with it.
  await app.call(`/api/cards/${card.id}`, undefined, 'DELETE')
  assert.deepEqual((await app.call(`/api/frame-storage/owner?owner=${card.id}`)).data, {})
  await app.stop()
})

test('a 发布: the backend\'s old default name 「新作者」 is no name; the handle is signed then', { skip: noReview }, () => {
  const { chosenName } = review
  assert.equal(chosenName('新作者'), '')
  assert.equal(chosenName(' 新作者 '), '')
  assert.equal(chosenName(''), '')
  assert.equal(chosenName(undefined), '')
  assert.equal(chosenName(' 读书人 '), '读书人')
})

test("the reviewer's L1 on 153d2cf: a frame's storage with a key named __proto__ has it as a key", async () => {
  const { frame } = await import('./frame-vm.mjs')
  const f = frame({ storage: JSON.parse('{"__proto__":"p","a":"b"}'), storageRoom: 1000 })
  assert.equal(f.eval("localStorage.getItem('__proto__')"), 'p')
  assert.equal(f.eval('localStorage.length'), 2)
})

test("the reviewer's H1 on 153d2cf: an owner's file that cannot be read just now is not taken as empty: a save keeps all it had", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-frame-busy-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const { createFrameStorage } = await import('../server/frame-storage.mjs')
  const { readFile } = await import('node:fs/promises')
  await createFrameStorage(dir).change('card-busy', [{ key: 'a', value: '1' }, { key: 'b', value: '2' }])
  // Held by a virus scanner once: tried again, nothing lost.
  let busy = 1
  const flaky = createFrameStorage(dir, { read: async (...args) => {
    if (busy-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' })
    return readFile(...args)
  } })
  await flaky.change('card-busy', [{ key: 'c', value: '3' }])
  assert.deepEqual((await createFrameStorage(dir).one('card-busy')).data, { a: '1', b: '2', c: '3' })
  // Never readable (a folder where the file is): an error, not an empty map, and a save does not write over it.
  const { readdir, mkdir } = await import('node:fs/promises')
  const name = (await readdir(dir)).find(one => one.endsWith('.json'))
  const ownerFile = path.join(dir, name)
  await rm(ownerFile)
  await mkdir(ownerFile)
  await assert.rejects(createFrameStorage(dir).one('card-busy'), error => error.status === 503)
  await assert.rejects(createFrameStorage(dir).change('card-busy', [{ key: 'd', value: '4' }]), error => error.status === 503)
})

const namedPlugin = (name, content = 'let n = 0') => ({ filename: 'p.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })).toString('base64') })
const namedScript = (name, content = 'let n = 0') => ({ filename: 's.json', data: Buffer.from(JSON.stringify({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })).toString('base64') })

test("the reviewer's M-a on b730d1a: nothing kept under global:<name> is moved to a plugin of that name (at the start or after a take-over); a player's script never takes a plugin's name; one deleted takes its storage along", async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-storage-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const start = async () => {
    const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
    const server = await app.listen({ port: 0 })
    const base = `http://127.0.0.1:${server.address().port}`
    const call = async (p, body, method = body ? 'POST' : 'GET') => {
      const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
      return Object.assign(await res.json(), { status: res.status })
    }
    return { app, call, stop: async () => { app.network?.stop(); server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)) } }
  }
  let app = await start()
  await app.app.store.saveSettings({ privacyNotice: 1 })
  // A player's own script 计分板 kept something; deleted, it takes it along: a plugin named so later finds nothing.
  await app.call('/api/global-scripts', namedScript('计分板'))
  await app.call('/api/frame-storage/change', { owner: 'global:计分板', changes: [{ key: 'mine', value: 'script' }] })
  await app.call('/api/global-scripts', { remove: 0, name: '计分板' }, 'PUT')
  const owner = async key => (await app.call(`/api/frame-storage/owner?owner=${encodeURIComponent(key)}`)).data
  assert.deepEqual(await owner('global:计分板'), {})
  const plugin = await app.call('/api/plugins/import', namedPlugin('计分板'))
  assert.equal(plugin.name, '计分板')
  assert.deepEqual(await owner(`plugin:${plugin.id}`), {})
  // A player's script is not named as the plugin is: it comes in under a name of its own (the reviewer's 7 on 51e5c05).
  const renamed = await app.call('/api/global-scripts', namedScript('计分板'))
  assert.equal(renamed.status, 200)
  assert.deepEqual(renamed.renamed, [{ from: '计分板', to: '计分板 (2)' }])
  assert.deepEqual((await app.call('/api/global-scripts')).helperList.filter(one => !one.plugin).map(one => one.name), ['计分板 (2)'])
  await app.call('/api/global-scripts', { remove: (await app.call('/api/global-scripts')).helperList.findIndex(one => one.name === '计分板 (2)'), name: '计分板 (2)' }, 'PUT')
  // What was kept under global:计分板 (by whoever: it cannot be told) stays there: not at the start, not after a
  // browser's old storage is taken over. (Late saves of the script deleted in this run are dropped: written in the next.)
  await app.stop()
  app = await start()
  await app.call('/api/frame-storage/change', { owner: 'global:计分板', changes: [{ key: 'old', value: '9' }] })
  await app.stop()
  app = await start()
  await new Promise(resolve => setTimeout(resolve, 300))
  await app.call('/api/frame-storage/take-over', { owners: { 'card-x': { a: '1' } } })
  assert.deepEqual(await owner(`plugin:${plugin.id}`), {})
  assert.deepEqual(await owner('global:计分板'), { old: '9' })
  // The plugin removed takes its own along, and what was kept under its name before when no script of the player's has
  // that name (the reviewer's low on b030a1e): a script named so later starts with nothing of it.
  await app.call('/api/frame-storage/change', { owner: `plugin:${plugin.id}`, changes: [{ key: 'score', value: '3' }] })
  const removed = await app.call(`/api/plugins/${plugin.id}`, undefined, 'DELETE')
  assert.deepEqual(removed.forgot, [`plugin:${plugin.id}`, 'global:计分板'])
  assert.deepEqual(await owner(`plugin:${plugin.id}`), {})
  assert.deepEqual(await owner('global:计分板'), {})
  // A script of that name again (the plugin gone): its saves are kept again.
  assert.equal((await app.call('/api/global-scripts', namedScript('计分板'))).status, 200)
  await app.call('/api/frame-storage/change', { owner: 'global:计分板', changes: [{ key: 'again', value: '1' }] })
  assert.equal((await owner('global:计分板')).again, '1')
  // A plugin of a name a script of the player's has (only possible before b030a1e; put so by hand): removed, it leaves
  // the script's storage alone.
  const other = await app.call('/api/plugins/import', namedPlugin('别的'))
  const meta = await app.app.store.getGlobalScripts()
  await app.app.store.saveGlobalScripts({ ...meta, plugins: meta.plugins.map(one => (one.id === other.id ? { ...one, name: '计分板' } : one)) })
  const kept = await app.call(`/api/plugins/${other.id}`, undefined, 'DELETE')
  assert.deepEqual(kept.forgot, [`plugin:${other.id}`])
  assert.equal((await owner('global:计分板')).again, '1')
  await app.stop()
})

test("the reviewer's M-a on b730d1a and 6 on 51e5c05: a plugin's frames and a player's own script of the same name (as one could be before) keep their storage, IndexedDB and answers apart, run for real (in a browser)", { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-apart-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (p, body, method = 'POST') => (await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = await call('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '卡丁', first_mes: '门开着。', extensions: {} } })).toString('base64') })
  await call('/api/chats', { cardId: card.id })
  // Each keeps something in localStorage and in a database of its own (indexedDB, as the frame has it).
  const write = who => `localStorage.setItem('who', '${who}'); localStorage.setItem('${who}-saw', String(localStorage.getItem('secret')));
    const req = indexedDB.open('notes-${who}', 1); req.onupgradeneeded = () => req.result.createObjectStore('s');
    req.onsuccess = () => { const tx = req.result.transaction('s', 'readwrite'); tx.objectStore('s').put('${who}', 'k') }`
  const plugin = await call('/api/plugins/import', namedPlugin('计分板', `localStorage.setItem('secret', 'plugin'); ${write('plugin')};
    (async () => {
      const store = CicaTavern.plugin.storage
      await store.write([['a','ok']])
      const { entries, revision } = await store.read()
      await store.remove(['a'], revision)
      await store.write([['roundtrip', entries[0][1]]])
      // A refusal says which it is in error.code (the review of b33e044): here a revision that is not the current one.
      await store.write([['late', '1']], 'stale').catch(e => store.write([['refused', e.code + '|' + Boolean(e.message)]]))
    })().catch(e => localStorage.setItem('failure', String(e)))`))
  await call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  // The player's own script 计分板, put in as a list from before this change could have it (the import now refuses it).
  const { addScripts, scriptsOfFile } = await import('../server/global-scripts.mjs')
  const meta = await app.store.getGlobalScripts()
  const incoming = scriptsOfFile(JSON.parse(Buffer.from(namedScript('计分板', write('script')).data, 'base64').toString('utf8')))
  const next = addScripts(await app.store.getGlobalScriptTexts(), meta.helperList, incoming)
  await app.store.saveGlobalScriptTexts(next.scripts)
  await app.store.saveGlobalScripts({ ...meta, helperList: next.list.map(item => (item.plugin ? item : { ...item, on: true })) })
  const page = await openPage(`${base}/?mute`)
  t.after(() => page.close())
  const owner = async key => (await call(`/api/frame-storage/owner?owner=${encodeURIComponent(key)}`, undefined, 'GET')).data
  let mine = {}
  let its = {}
  for (let i = 0; i < 60 && !(mine['script-saw'] && its['plugin-saw']); i++) {
    await new Promise(resolve => setTimeout(resolve, 500))
    mine = await owner('global:计分板')
    its = await owner(`plugin:${plugin.id}`)
  }
  assert.deepEqual(its, { secret: 'plugin', who: 'plugin', 'plugin-saw': 'plugin' }, 'the plugin\'s own')
  assert.deepEqual(mine, { who: 'script', 'script-saw': 'null' }, 'the script\'s own: nothing of the plugin\'s')
  await page.until(`fetch('/api/plugins/${plugin.id}/storage-manage', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: '{"op":"export"}' }).then(r => r.json()).then(data => data.rows?.some(row => row[1] === 'roundtrip' && row[2] === 'ok'))`)
  await page.until(`fetch('/api/plugins/${plugin.id}/storage-manage', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: '{"op":"export"}' }).then(r => r.json()).then(data => data.rows?.some(row => row[1] === 'refused' && row[2] === 'conflict|true') && !data.rows.some(row => row[1] === 'late'))`)
  // Their frames are each its own owner; their databases are kept apart, under the same keys.
  // Read again till both databases are there, the frames' owners in the same go.
  const seen = await page.until(`(async () => {
    const idb = await import('/frame-idb.js')
    const names = async owner => (await idb.frameData(owner, 'test', { op: 'list' })).map(db => db.name).sort()
    const seen = { owners: [...new Set([...document.querySelectorAll('iframe[data-card]')].map(f => f.dataset.card))].sort(), plugin: await names(${JSON.stringify(`plugin:${plugin.id}`)}), script: await names('global:计分板') }
    return seen.plugin.length && seen.script.length ? seen : null
  })()`)
  assert.deepEqual(seen.plugin, ['notes-plugin'])
  assert.deepEqual(seen.script, ['notes-script'])
  assert.ok(seen.owners.includes(`plugin:${plugin.id}`) && seen.owners.includes('global:计分板'), JSON.stringify(seen.owners))
  // What each may do, kept apart: the plugin's by its id, the script's by its name.
  await call('/api/global-scripts/permissions', { plugin: plugin.id, kind: 'generate', decision: 'allow' }, 'PUT')
  await call('/api/global-scripts/permissions', { script: '计分板', kind: 'generate', decision: 'deny' }, 'PUT')
  const permissions = (await app.store.getGlobalScripts()).scriptPermissions
  assert.equal(permissions.byPlugin[plugin.id].generate, 'allow')
  assert.equal(permissions.byScript['计分板'].generate, 'deny')
  // Deleting the script takes its database in this browser too; the plugin's stays.
  await page.evaluate(`(async () => (await import('/frame-idb.js')).forgetFrameData('global:计分板'))()`)
  const after = await page.evaluate(`(async () => { const idb = await import('/frame-idb.js'); return [(await idb.frameData(${JSON.stringify(`plugin:${plugin.id}`)}, 't', { op: 'list' })).length, (await idb.frameData('global:计分板', 't', { op: 'list' })).length] })()`)
  assert.deepEqual(after, [1, 0])
})

test("the reviewer's L-a on b730d1a: a plugin held, then locked as malicious, stays off when the hold ends", async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-lock-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const { createStore } = await import('../server/store.mjs')
  const { createPlugins } = await import('../server/plugins.mjs')
  const plugins = createPlugins(createStore(root, { subscription: false }))
  const one = await plugins.importJson({ format: PLUGIN_FORMAT, version: 1, name: '夜话', about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: 'let a = 1', info: '', button: { enabled: true, buttons: [] }, data: {} }] }, '')
  await plugins.setOn(one.id, true)
  assert.equal((await plugins.hold(one.id, 'abyss')).on, false)
  const locked = await plugins.lock(one.id, '恶意')
  assert.equal(locked.on, false)
  const back = await plugins.hold(one.id, null)
  assert.equal(back.locked, '恶意')
  assert.equal(back.on, false, 'locked: not back on')
  assert.equal((await plugins.list()).find(p => p.id === one.id).on, false)
})

test("the reviewer's L-b on b730d1a: the workshop's list not read, a player's own card's scripts are not held; one the workshop put in still is", async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-held-unread-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (p, body, method = body ? 'POST' : 'GET') => (await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  const cardFile = name => ({ filename: `${name}.json`, data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: { name, first_mes: '你好', extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '面板', id: '面板', content: "eventOnButton('出发', () => {})", info: '', button: { enabled: true, buttons: [{ name: '出发', visible: true }] } }] } } } })).toString('base64') })
  const mine = await call('/api/cards/import', cardFile('我的卡'))
  const theirs = await call('/api/cards/import', cardFile('工坊的卡'))
  // As the workshop marks what it puts in (local.mjs cardScripts).
  const card = await app.store.getCard(theirs.id)
  await app.store.saveCard({ ...card, workshopScripts: null })
  const buttons = async id => (await call(`/api/cards/${id}/script-buttons`)).page.flatMap(one => one.buttons)
  assert.deepEqual(await buttons(mine.id), ['出发'])
  // The workshop's list of what it put in cannot be read (a folder where the file is).
  const { mkdir } = await import('node:fs/promises')
  await mkdir(path.join(root, 'workshop', 'installed.json'), { recursive: true })
  assert.deepEqual(await buttons(mine.id), ['出发'], 'the player\'s own: not held')
  assert.deepEqual(await buttons(theirs.id), [], 'the workshop\'s: held, as not known')
})

test("the reviewer's low on b030a1e: a plugin's permission prompt names the plugin, not its id (in a browser)", { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-prompt-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (p, body, method = 'POST') => (await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = await call('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '卡戊', first_mes: '门开着。', extensions: {} } })).toString('base64') })
  await call('/api/chats', { cardId: card.id })
  // A plugin that asks to call the model a moment after it starts (declared: the scan finds generate().
  const plugin = await call('/api/plugins/import', namedPlugin('天气预报', "setTimeout(() => { generate({ user_input: '今天' }).catch(() => {}) }, 2500)"))
  assert.ok(plugin.uses.includes('model'), JSON.stringify(plugin.uses))
  await call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
  const page = await openPage(`${base}/?mute`)
  t.after(() => page.close())
  // What it asks, answered no (put back each time: the page may not be the one it was at first), once it has asked.
  const asked = await page.until("(() => { if (!window.__asked) { window.__asked = []; window.confirm = question => (window.__asked.push(String(question)), false) } return window.__asked.length ? window.__asked : null })()")
  assert.equal(asked.length >= 1, true, 'asked')
  assert.match(asked[0], /插件「天气预报」想自己调用模型/)
  assert.ok(!asked[0].includes(plugin.id), 'not its id')
})
