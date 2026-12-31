// No page shows this app's own in a frame (server/http.mjs NO_FRAMES, plans/92 第六节): a card's frame keeps the origin of
// the address it is on, so one sent on to this app's address would run as the app.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loginPage } from '../server/access.mjs'
import { createApp } from '../server/http.mjs'
import { STATIC } from '../server/static-files.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'

const policyOf = answer => answer.headers.get('content-security-policy') ?? ''

test('every answer forbids it: pages, code, pictures, the API, refusals, one not changed since; the theme sample only outside the app', async t => {
  const { base, ok } = await instance(t)
  const get = async (at, headers = {}) => {
    const answer = await fetch(base + at, { headers })
    await answer.arrayBuffer()
    return answer
  }
  const missing = []
  for (const at of ['/', '/api/health', '/api/settings', '/api/none', '/none', '/api/cards/none/avatar', '/manifest.webmanifest', ...Object.keys(STATIC)]) {
    const wanted = at === '/theme-preview.html' ? "frame-ancestors 'self'" : "frame-ancestors 'none'"
    if (!policyOf(await get(at)).includes(wanted)) missing.push(at)
  }
  assert.deepEqual(missing, [])
  const card = await ok('/api/cards/import', { method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '甲', first_mes: '好' } })).toString('base64') } })
  assert.match(policyOf(await get(`/api/cards/${card.id}/png`)), /frame-ancestors 'none'/)
  const code = await get('/app.js')
  const again = await get('/app.js', { 'if-none-match': code.headers.get('etag') })
  assert.equal(again.status, 304)
  assert.match(policyOf(again), /frame-ancestors 'none'/, 'a page kept from before this header is told of it')
  const refused = await fetch(`${base}/api/settings`, { method: 'PUT', body: '{' })
  assert.match(policyOf(refused), /frame-ancestors 'none'/)
})

test('so do the pages for who has not signed in', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'no-frames-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', accessToken: 'x'.repeat(32) })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  for (const [at, status] of [['/', 200], ['/api/settings', 401]]) {
    const answer = await fetch(base + at)
    assert.equal(answer.status, status)
    assert.match(policyOf(answer), /frame-ancestors 'none'/, at)
  }
})

test('a policy of an answer\'s own keeps it too', async () => {
  // http.mjs and every file of its routes: a new one is looked through too.
  const files = ['http.mjs', ...(await readdir(new URL('../server/routes/', import.meta.url))).map(name => `routes/${name}`)]
  const code = (await Promise.all(files.map(file => readFile(new URL(`../server/${file}`, import.meta.url), 'utf8')))).join('\n')
  const own = code.split('\n').filter(line => /content-security-policy/i.test(line))
  assert.ok(own.length >= 4)
  for (const line of own) assert.match(line, /NO_FRAMES|frame-ancestors/, line.trim())
})

// The second hold: where the browser is not told (a proxy that drops the header), the app's page looks for itself.
test('the app and the page to sign in at do not start in a frame, told or not', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 60000 }, async t => {
  const { base } = await instance(t)
  const asked = []
  // The app through a proxy that takes the header off.
  const pass = async (request, response) => {
    asked.push(request.url)
    const answer = request.url === '/login-page' ? new Response(loginPage(), { headers: { 'content-type': 'text/html; charset=utf-8' } }) : await fetch(base + request.url)
    const headers = Object.fromEntries([...answer.headers].filter(([name]) => !['content-security-policy', 'content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(name)))
    response.writeHead(answer.status, headers).end(Buffer.from(await answer.arrayBuffer()))
  }
  // The app going away takes the page's long request with it.
  const proxy = createServer((request, response) => pass(request, response).catch(() => response.destroy()))
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => { proxy.closeAllConnections?.(); proxy.close() })
  const at = `http://127.0.0.1:${proxy.address().port}`
  const page = await openPage(`${at}/none`)
  t.after(() => page.close())
  await page.evaluate(`(() => {
    window.said = {}
    for (const [name, path] of [['app', '/'], ['login', '/login-page']]) {
      const frame = document.createElement('iframe')
      frame.id = name
      frame.src = path
      document.body.append(frame)
    }
  })()`)
  await new Promise(resolve => setTimeout(resolve, 2500))
  assert.deepEqual(asked.filter(path => path.startsWith('/api/')), [])
  assert.deepEqual(await page.evaluate("['app', 'login'].map(name => { const inner = document.getElementById(name).contentDocument; return [inner.documentElement.textContent.trim(), inner.scripts.length, inner.forms.length] })"), [['', 0, 0], ['', 0, 0]])
  // And frames of cards are not loaded the new way there (frame-world.js).
  await page.cdp('Page.navigate', { url: `${at}/` })
  await page.until('document.documentElement.dataset.edition')
  assert.deepEqual(await page.evaluate("import('/frame-world.js').then(async ({ frameWorld }) => { await frameWorld.settled(); return [frameWorld.on, frameWorld.why] })"), [false, 'unguarded'])
})

// What a card's frame may be (render.js): a data: page that keeps its own origin, here gone on to an address of the app.
test("a card's frame gone to an address of the app, or one inside it, does not run it", { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 60000 }, async t => {
  const { base } = await instance(t)
  // Told by the app's own pages as they start: any of them running in a frame asks for its code.
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "if (window !== top && location.protocol === 'http:') { let app = null; try { app = top.location.href } catch {} ; if (app) top.ran = [...(top.ran ?? []), location.pathname] }" })
  await page.cdp('Page.navigate', { url: `${base}/icon.svg-none` })
  await page.until(`location.origin === ${JSON.stringify(base)}`)
  await page.evaluate('window.ran = []; null')
  const go = at => page.evaluate(`(() => {
    const frame = document.createElement('iframe')
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox')
    frame.src = 'data:text/html;charset=utf-8,' + encodeURIComponent(${JSON.stringify(at)})
    document.body.append(frame)
  })()`)
  await go(`<script>location.href = ${JSON.stringify(`${base}/`)}</script>`)
  await go(`<iframe src="${base}/?inside"></iframe><iframe src="${base}/theme-preview.html"></iframe><object data="${base}/"></object><embed src="${base}/">`)
  await new Promise(resolve => setTimeout(resolve, 2500))
  assert.deepEqual(await page.evaluate('window.ran'), [])
  // The app's own frame of the theme sample still shows.
  await page.evaluate(`(() => { const frame = document.createElement('iframe'); frame.src = '/theme-preview.html'; document.body.append(frame) })()`)
  await page.until("window.ran.includes('/theme-preview.html')", 10000)
})

// The one page let into a frame of the app's own: a card's frame may go there too, with the app around it.
test('the theme sample, a card\'s frame gone to it: it reads nothing, holds nothing of the card\'s, and is emptied', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 60000 }, async t => {
  const { base, ok } = await instance(t)
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const page = await openPage(`${base}/`, { network: true })
  t.after(() => page.close())
  await page.until('document.documentElement.dataset.edition')
  await new Promise(resolve => setTimeout(resolve, 1500))
  assert.equal(await page.evaluate("import('/frame-world.js').then(async ({ frameWorld }) => { await frameWorld.settled(); return frameWorld.on })"), true)
  const before = page.requests.length
  await page.evaluate(`import('/render.js').then(({ htmlFrame }) => {
    window.gone = htmlFrame('<script>/* frame.srcdoc = parent.page */ window.name = "kept"; setTimeout(() => { location.href = ${JSON.stringify(`${base}/theme-preview.html?lang=en`)} }, 200)</' + 'script>', { cardId: 'c', names: { user: '', char: '' }, vars: { latest: {} }, messages: [], lastId: 0, messageId: 0, viewport: { height: 1, width: 1 }, storage: {} })
    document.body.append(gone)
  })`)
  await page.until("gone.contentDocument?.querySelector('.composer')", 15000)
  // It is the sample, words of its own on it, and nothing in it answers a message.
  assert.deepEqual(await page.evaluate("(async () => { const view = gone.contentWindow; const heard = new Promise(done => { addEventListener('message', event => event.source === view && done('answered')); setTimeout(() => done('nothing'), 600) }); view.postMessage({ show: {} }, '*'); return [view.localStorage === localStorage || view.document.scripts.length, await heard] })()"), [1, 'nothing'])
  await page.until("'away' in gone.dataset", 10000)
  assert.equal(await page.evaluate("gone.sandbox.contains('allow-same-origin')"), false)
  assert.deepEqual(page.requests.slice(before).map(one => new URL(one.url, base).pathname).filter(path => path.startsWith('/api/')), [])
})
