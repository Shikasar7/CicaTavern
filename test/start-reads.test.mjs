// @ts-check
// What the page reads as it starts is asked again when no answer comes (web/start-reads.js): a phone's app stopped
// halfway through its start left the page blank for good (an iPhone 17 Pro Max, 2027-01-02).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { Worker } from 'node:worker_threads'
import { askAgain, createStart, isStartRead } from '../web/start-reads.js'
import { instance } from './sync-helpers.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
/** Asked `tries` in turn: each a number of ms until it answers, 'lost' (never), or 'cut' (the connection goes). */
function asker(tries) {
  const signals = []
  const ask = signal => {
    const how = tries[signals.length]
    const nth = signals.push(signal)
    return new Promise((resolve, reject) => {
      if (how === 'cut') reject(new TypeError('Load failed'))
      else if (how !== 'lost') setTimeout(() => resolve(nth), how)
    })
  }
  return { ask, signals }
}
const waits = { noAnswer: 40, nothing: 150, cutOff: [10, 10, 10], alive: async () => true }

test('a read that is answered is asked once; a slow one is not given up for the second', async () => {
  const quick = asker([1, 1])
  assert.equal(await askAgain(quick.ask, waits), 1)
  await pause(60)
  assert.equal(quick.signals.length, 1)
  // The first answers after the second and the third were asked: it is the one taken, and it was the second that went for the third.
  const slow = asker([170, 'lost', 'lost'])
  assert.equal(await askAgain(slow.ask, waits), 1)
  assert.deepEqual(slow.signals.map(signal => signal.aborted), [false, true, true])
})

test('a read that got lost is asked again while the server answers something small, three times at most', async () => {
  const one = asker(['lost', 5])
  assert.equal(await askAgain(one.ask, waits), 2)
  assert.equal(one.signals[0].aborted, true)
  const two = asker(['lost', 'lost', 200])
  assert.equal(await askAgain(two.ask, waits), 3)
  assert.equal(two.signals.length, 3)
})

test('a server that answers nothing at all is busy: not asked again till nothing has come for long, then in place of the oldest', async () => {
  const busy = asker([120])
  assert.equal(await askAgain(busy.ask, { ...waits, alive: async () => false }), 1)
  assert.equal(busy.signals.length, 1)
  const held = asker(['lost', 5])
  const began = Date.now()
  assert.equal(await askAgain(held.ask, { ...waits, alive: async () => false }), 2)
  assert.ok(Date.now() - began >= 145)
})

test('a refusal counts only when nothing better is on its way, and one let go says nothing any more', async () => {
  const good = answer => answer !== 2
  const first = asker([90, 1])
  assert.equal(await askAgain(first.ask, { ...waits, good }), 1)
  const alone = asker(['cut', 1])
  assert.equal(await askAgain(alone.ask, { ...waits, good }), 2, 'nothing else to wait for')
  // All it ever gets: said in the end, not waited over for good.
  const only = asker(['lost', 1, 'lost'])
  assert.equal(await askAgain(only.ask, { ...waits, good }), 2)
  // The second is let go at 120 ms for the third, and answers all the same at 130.
  const late = asker(['lost', 90, 60])
  assert.equal(await askAgain(late.ask, waits), 3)
})

test('a connection that goes is tried again a few times, then said', async () => {
  const back = asker(['cut', 'cut', 1])
  assert.equal(await askAgain(back.ask, waits), 3)
  const gone = asker(['cut', 'cut', 'cut', 'cut', 1])
  await assert.rejects(askAgain(gone.ask, waits), /Load failed/)
  assert.equal(gone.signals.length, 4)
  // Cut off with another still on its way: that one is waited for.
  const both = asker([60, 'cut'])
  assert.equal(await askAgain(both.ask, waits), 1)
})

test('a phone at work, one thing at a time, is done as soon as if it were asked once (a tenth of the real times)', async t => {
  // What it began it finishes, whoever still waits for it.
  const source = `const { parentPort } = require('node:worker_threads'); let runs = 0
    const server = require('node:http').createServer((req, res) => { const work = Number(/^\\/chat\\/(\\d+)/.exec(req.url)?.[1] ?? 0); if (work) { runs++; for (const end = performance.now() + work; performance.now() < end;); } res.end(JSON.stringify({ runs })) })
    server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port))`
  const tenth = { noAnswer: 800, nothing: 4500, cutOff: [40, 120, 300] }
  await Promise.all([950, 2500].map(async work => {
    const worker = new Worker(source, { eval: true })
    t.after(() => worker.terminate())
    const base = `http://127.0.0.1:${await new Promise(resolve => worker.once('message', resolve))}`
    const ask = path => signal => fetch(base + path, { signal }).then(res => res.json())
    const alive = () => fetch(`${base}/health`, { signal: AbortSignal.timeout(300) }).then(() => true, () => false)
    const began = performance.now()
    await askAgain(ask(`/chat/${work}`), { ...tenth, alive })
    const { runs } = await askAgain(ask('/next'), { ...tenth, alive })
    assert.equal(runs, 1)
    assert.ok(performance.now() - began < work + 500, `${work}: ${Math.round(performance.now() - began)} ms`)
  }))
})

test('only what is read from this device is asked again', () => {
  for (const path of ['/api/status', '/api/settings', '/api/chats', '/api/chats?cardId=a1', '/api/chats/a1?frameInfo=1', '/api/cards/group-order', '/api/cards/a1/game', '/api/workshop/trust-marks', '/api/presets/basic', '/api/content-update', '/api/update']) assert.equal(isStartRead(path), true, path)
  for (const path of ['/api/models', '/api/update?auto=1', '/api/workshop/catalog?cached=1', '/api/presence', '/api/chats/a1/export', '/api/settings/reset']) assert.equal(isStartRead(path), false, path)
})

test('every read the start waits for is one that is asked again', async () => {
  const text = name => readFile(new URL(`../web/${name}`, import.meta.url), 'utf8')
  const app = await text('app.js')
  const within = (from, to) => app.slice(app.indexOf(from), app.indexOf(to, app.indexOf(from)))
  const start = [within('async function boot() {', '\nconst booted'), within('const loadTrustMarks', '\naddEventListener'), within('async function refreshCards()', '\n}'), within('async function showCard(', '\n}'), within('async function showChat(', '\n}'), within('async function prepareSelection(', '\n}'), within('async function loadPresetDetail(', '\n}'), within('async function loadCardDetail(', '\n}'), within('async function readRuleBook(', '\n}')].join('\n')
  const reads = [...start.matchAll(/\bapi\(['`]([^'`]+)['`]\)/g)].map(match => match[1].replace(/\$\{[^}]*\}/g, 'a1'))
  reads.push(/const endpoint = '([^']+)'/.exec(await text('content-update.js'))?.[1] ?? 'content-update.js')
  assert.ok(reads.length >= 14, reads.join(' '))
  assert.deepEqual(reads.filter(path => !isStartRead(path)), [])
})

test('a start that takes long says so once, not while the player is asked something', async () => {
  let placed = false
  const said = []
  const start = createStart({ placed: () => placed, slow: () => said.push(start.state), slowAfter: 40 })
  await start.read(async () => 1)
  assert.deepEqual([start.state, start.answers, start.late], ['reading', 1, false])
  await start.ask(async () => {
    assert.equal(start.state, 'asking')
    await pause(70)
  })
  assert.deepEqual(said, [])
  await pause(60)
  assert.deepEqual([said, start.late], [['reading'], true])
  placed = true
  assert.equal(start.state, 'done')
})

/** The app behind a door that loses what is asked of it from the first of `from` on, until `open()`; `one`: only that first one. */
async function door(t, base, { from, how, one = false }) {
  const inner = new URL(base)
  let losing = false
  const lost = []
  const server = http.createServer((req, res) => {
    const path = String(req.url).split('?')[0]
    if (path === from && !lost.length) losing = true
    if (losing) {
      lost.push(path)
      losing = !one
      if (how === 'cut') req.socket.destroy()
      return
    }
    const asked = http.request({ host: inner.hostname, port: inner.port, path: req.url, method: req.method, headers: { ...req.headers, host: inner.host, ...(req.headers.origin ? { origin: base } : {}) } }, answer => {
      res.writeHead(answer.statusCode ?? 500, answer.headers)
      answer.pipe(res)
    })
    asked.on('error', () => res.destroy())
    req.pipe(asked)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(null)))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const address = /** @type {import('node:net').AddressInfo} */ (server.address())
  return { url: `http://127.0.0.1:${address.port}/`, lost, open: () => { losing = false } }
}

for (const how of ['cut', 'lost']) {
  test(`the page finds its chat after ${how === 'cut' ? 'the start’s reads were cut off for a moment' : 'one of the start’s reads got lost'}`, { skip: !browserPath() }, async t => {
    const { app, base } = await instance(t, { edition: 'android' })
    await app.store.saveSettings({ privacyNotice: 1 })
    const card = normalizeCard({ name: '雨夜', first_mes: '雨下了一夜。' })
    await app.store.saveCard(card)
    await createChat(app.store, card.id)
    const way = await door(t, base, { from: '/api/worldbooks', how, one: how === 'lost' })
    const page = await openPage('about:blank')
    t.after(() => page.close())
    await page.cdp('Page.navigate', { url: way.url })
    const until = Date.now() + 20_000
    while (!way.lost.length && Date.now() < until) await pause(20)
    assert.equal(await page.evaluate('document.querySelector("#chat-title")?.textContent ?? ""'), '')
    await pause(how === 'cut' ? 300 : 1000)
    way.open()
    await page.until('document.querySelector("#transcript .msg")?.textContent.includes("雨下了一夜")', 30_000).catch(error => { throw new Error(`${error.message}; lost: ${way.lost.join(' ')}`) })
    assert.ok(way.lost.includes('/api/worldbooks'))
  })
}

test('the way to load the page again can be pressed while the chat it opens is waited for', { skip: !browserPath() }, async t => {
  const { app, base } = await instance(t, { edition: 'android' })
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard({ name: '雨夜', first_mes: '雨下了一夜。' })
  await app.store.saveCard(card)
  const chat = await createChat(app.store, card.id)
  const way = await door(t, base, { from: `/api/chats/${chat.id}`, how: 'lost' })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  // The notice comes after 25 s of waiting; here at once.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'const later = setTimeout; window.setTimeout = (run, ms, ...more) => later(run, ms === 25000 ? 1500 : ms, ...more)' })
  await page.cdp('Page.navigate', { url: way.url })
  await page.until('document.querySelector(".start-wait .btn")')
  assert.ok(way.lost.includes(`/api/chats/${chat.id}`), 'the chat is what it waits for')
  const at = JSON.parse(await page.evaluate('(() => { const box = document.querySelector(".start-wait .btn").getBoundingClientRect(); const x = box.x + box.width / 2, y = box.y + box.height / 2; return JSON.stringify({ x, y, hit: document.elementFromPoint(x, y)?.className }) })()'))
  assert.match(at.hit, /btn/)
  way.open()
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 })
  await page.until('document.querySelector("#transcript .msg")?.textContent.includes("雨下了一夜")')
})

test('a sync answered in time does not have the open chat read again; one that comes late with something newer does, once', { skip: !browserPath() }, async t => {
  // The last: it comes as the chat is on its way, read a moment too early.
  await Promise.all([[100, 0, 0], [5600, 1, 0], [5200, 1, 900]].map(async ([late, again, slow]) => {
    const { app, base } = await instance(t, { edition: 'android' })
    await app.store.saveSettings({ privacyNotice: 1 })
    const card = normalizeCard({ name: '雨夜', first_mes: '雨下了一夜。' })
    await app.store.saveCard(card)
    // The older of two: the page starts with the other, and this one is opened by hand.
    const chat = await createChat(app.store, card.id)
    await pause(20)
    await createChat(app.store, card.id)
    const inner = new URL(base)
    let reads = 0
    // Another device is paired: without one nothing is asked.
    const sync = await (await fetch(`${base}/api/sync`)).json()
    const paired = JSON.stringify({ ...sync, peers: [{ id: 'other', name: '另一台', serves: true, auto: true }] })
    let asks = 0
    const server = http.createServer((req, res) => {
      const path = String(req.url).split('?')[0]
      if (path === '/api/sync' && req.method === 'GET') return res.writeHead(200, { 'content-type': 'application/json' }).end(paired)
      if (path === '/api/sync/chat-opened') {
        asks++
        setTimeout(() => res.writeHead(200, { 'content-type': 'application/json' }).end('{"updated":true}'), late)
        return
      }
      if (path === `/api/chats/${chat.id}`) reads++
      const asked = http.request({ host: inner.hostname, port: inner.port, path: req.url, method: req.method, headers: { ...req.headers, host: inner.host, ...(req.headers.origin ? { origin: base } : {}) } }, answer => {
        setTimeout(() => {
          res.writeHead(answer.statusCode ?? 500, answer.headers)
          answer.pipe(res)
        }, path === `/api/chats/${chat.id}` ? slow : 0)
      })
      asked.on('error', () => res.destroy())
      req.pipe(asked)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(null)))
    t.after(() => { server.closeAllConnections?.(); server.close() })
    const page = await openPage('about:blank')
    t.after(() => page.close())
    await page.cdp('Page.navigate', { url: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/` })
    await page.until('document.querySelector("#transcript .msg")?.textContent.includes("雨下了一夜")', 30_000)
    assert.equal(reads, 0)
    await page.evaluate('[...document.querySelectorAll("#chat-list > *")].at(-1).querySelector("button, .row-main, .title")?.click() ?? [...document.querySelectorAll("#chat-list > *")].at(-1).click()')
    const until = Date.now() + 9000
    while (!reads && Date.now() < until) await pause(50)
    assert.ok(reads, 'opened')
    const opened = reads
    await pause(6400)
    assert.equal(asks, 2, 'asked as each of the two was opened')
    assert.equal(reads - opened, again, `answered after ${late} ms`)
  }))
})
