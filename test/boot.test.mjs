import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createApp } from '../server/http.mjs'
import { revision, workspaceId } from '../server/boot.mjs'
import { browserPath, openPage } from './browser-page.mjs'

async function temp(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-boot-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  return root
}

test('boot revision watches backend and shared modules, not ordinary web edits', async t => {
  const root = await temp(t)
  for (const dir of ['server', 'bin', 'web/shared', 'web/i18n']) await mkdir(path.join(root, dir), { recursive: true })
  const put = name => writeFile(path.join(root, name), '{}')
  await put('package.json')
  await put('package-lock.json')
  const before = await revision(root)
  await put('web/app.js')
  assert.equal(await revision(root), before)
  await put('server/http.mjs')
  const server = await revision(root)
  assert.notEqual(server, before)
  await put('web/shared/new.js')
  assert.notEqual(await revision(root), server)
  assert.notEqual(workspaceId(root), workspaceId())
})

async function fixture(t, edition = 'personal') {
  const root = await temp(t)
  const state = { prepares: 0, decisions: [], stopped: 0 }
  const boot = {
    status: () => ({ stale: true, restart: true, workspace: 'test' }),
    async prepare() {
      state.prepares++
      if (state.fail) throw Error('bad import')
      if (state.during) state.during()
      return go => state.decisions.push(go)
    },
  }
  const app = createApp({ dataRoot: root, proxy: 'off', edition, boot, onShutdown: () => { state.stopped++ } })
  const server = await app.listen({ port: 0, listen: 'local' })
  t.after(async () => {
    app.network.stop()
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const { instance } = await (await fetch(base + '/api/health')).json()
  const post = (id = instance, site = 'same-origin') => fetch(base + '/api/boot/restart', {
    method: 'POST', body: JSON.stringify({ instance: id }),
    headers: { 'x-agent-tavern': '1', 'content-type': 'application/json', 'sec-fetch-site': site },
  })
  return { app, state, base, instance, post }
}

test('restart rejects an old window, busy tasks, or a failed import and checks again after preparation', async t => {
  const { base, instance, post, state, app } = await fixture(t)
  const html = await (await fetch(base)).text()
  assert.ok(html.includes('name="cica-boot" content="' + instance + '" data-stale="true"'))
  assert.equal((await post('other')).status, 409)
  // Node fetch can set sec-fetch-site itself in future: use the missing custom header as a separate guard.
  assert.equal((await fetch(base + '/api/boot/restart', { method: 'POST' })).status, 403)
  assert.equal((await post(instance, 'cross-site')).status, 403)
  app.engine.busy = () => true
  assert.equal((await (await post()).json()).code, 'BUSY')
  app.engine.busy = () => false
  assert.equal(state.prepares, 0)
  state.fail = true
  assert.equal((await (await post()).json()).code, 'PREPARE_FAILED')
  state.fail = false
  state.during = () => { app.sync.busy = () => true }
  assert.equal((await (await post()).json()).code, 'BUSY')
  assert.deepEqual(state.decisions, [false])
  assert.equal(state.stopped, 0)
  assert.equal((await (await fetch(base + '/api/health')).json()).instance, instance)
})

test('release edition never offers the development restart operation', async t => {
  const { base, post, state } = await fixture(t, 'release')
  assert.doesNotMatch(await (await fetch(base)).text(), /<meta name="cica-boot"/)
  assert.equal((await fetch(base + '/api/boot')).status, 404)
  assert.equal((await post()).status, 404)
  assert.equal(state.prepares, 0)
})

test('a restart does not wait for a device sync that never stops; health answers during the handover', async t => {
  const { app, base, instance, post, state } = await fixture(t)
  app.sync.stop = () => new Promise(() => {})
  assert.equal((await post()).status, 202)
  const health = await fetch(base + '/api/health')
  assert.equal(health.status, 200)
  const said = await health.json()
  assert.deepEqual([said.app, said.edition, said.instance, said.restarting], ['agent-tavern', 'personal', instance, true])
  assert.equal((await (await fetch(base + '/api/boot')).json()).restarting, true)
  // Everything else stays shut.
  assert.equal((await fetch(base + '/api/status')).status, 503)
  assert.equal(state.stopped, 0)
  const end = Date.now() + 6000
  while (!state.stopped && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(state.stopped, 1)
})

test('health says nothing of a restart until one is under way', async t => {
  const { base } = await fixture(t)
  assert.equal('restarting' in await (await fetch(base + '/api/health')).json(), false)
  assert.equal('restarting' in await (await fetch(base + '/api/boot')).json(), false)
})

test('the launcher waits out a handover instead of starting another server', async t => {
  const root = await temp(t)
  const seen = []
  let handing = 3
  const server = createServer((req, res) => {
    seen.push(req.url)
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/health') return res.end(JSON.stringify({ ok: true, app: 'agent-tavern', edition: 'personal', instance: 'x', ...(handing-- > 0 ? { restarting: true } : {}) }))
    if (req.url === '/api/boot') return res.end(JSON.stringify({ workspace: workspaceId(), stale: false, restart: true }))
    res.statusCode = 404
    res.end('{}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  const launcher = fileURLToPath(new URL('../bin/launch.mjs', import.meta.url))
  const args = [launcher, '--port', String(server.address().port), '--data', root, '--edition', 'personal', '--no-window', '--no-forward']
  const code = await new Promise(resolve => execFile(process.execPath, args, { timeout: 30000, windowsHide: true }, error => resolve(error ? error.code ?? 1 : 0)))
  assert.equal(code, 0)
  // It looked at the running server only once the handover was over, and started none of its own (no log file).
  assert.deepEqual(seen, ['/api/health', '/api/health', '/api/health', '/api/health', '/api/boot'])
  assert.equal(existsSync(path.join(root, 'logs', 'server.log')), false)
})

test('stale server found on an ordinary open: a notice over a working page, 重启后台 asks first', { skip: !browserPath() }, async t => {
  const { base, state } = await fixture(t)
  const page = await openPage(base + '/')
  t.after(() => page.close())
  await page.until("document.querySelector('.boot-notice')")
  // The app itself started (app.js sets data-edition), nothing covers it.
  assert.equal(await page.evaluate('document.documentElement.dataset.edition'), 'personal')
  assert.equal(await page.evaluate("document.querySelector('.boot-failed')"), null)
  // The strip stays inside a phone's width.
  await page.resize(320, 640)
  const box = await page.evaluate("(() => { const r = document.querySelector('.boot-notice').getBoundingClientRect(); return { left: r.left, right: r.right, wide: document.documentElement.scrollWidth } })()")
  assert.ok(box.left >= 0 && box.right <= 320 && box.wide <= 320, JSON.stringify(box))
  await page.click('.boot-notice [data-restart]')
  await page.until("!document.querySelector('.boot-notice') && !document.querySelector('.boot-failed [data-confirm]').hidden")
  assert.equal(state.prepares, 0)
  await page.click('.boot-failed [data-cancel]')
  await page.click('.boot-failed [data-continue]')
  await page.until("!document.querySelector('.boot-failed')")
  assert.equal(state.prepares, 0)
  // 先不管 only puts the notice away.
  await page.cdp('Page.reload')
  await page.click('.boot-notice [data-later]')
  await page.until("!document.querySelector('.boot-notice') && !document.querySelector('.boot-failed')")
  assert.equal(state.prepares, 0)
})

test('stale desktop: cancel is inert, one confirmation prepares one replacement', { skip: !browserPath() }, async t => {
  const { base, state } = await fixture(t)
  const page = await openPage('about:blank')
  t.after(() => page.close())
  // As the launcher opens it when it has just found the server stale (bin/launch.mjs).
  await page.cdp('Page.navigate', { url: base + '/?boot=stale' })
  assert.equal(await page.until("Boolean(document.querySelector('.boot-failed'))") && await page.evaluate("document.querySelector('.boot-notice')"), null)
  await page.click('.boot-failed [data-restart]')
  await page.click('.boot-failed [data-cancel]')
  assert.equal(state.prepares, 0)
  await page.click('.boot-failed [data-restart]')
  await page.click('.boot-failed [data-yes]')
  await page.until("document.querySelector('[data-status]').textContent.includes('等待')")
  const end = Date.now() + 8000
  while (!state.stopped && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50))
  assert.deepEqual(state.decisions, [true])
  assert.equal(state.stopped, 1)
})

test('failed import names the actual 404; retry is independent of app.js', { skip: !browserPath() }, async t => {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
  let fixed = false
  const server = createServer((req, res) => {
    res.setHeader('content-type', req.url === '/' ? 'text/html; charset=utf-8' : 'text/javascript')
    if (req.url === '/') return res.end(html)
    if (req.url === '/app.js') return res.end("import '/missing-child.js'; document.body.dataset.done='yes'")
    if (!fixed && req.url === '/missing-child.js') res.statusCode = 404
    res.end('')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' })
  await page.until("document.querySelector('.boot-failed [data-module]').textContent.includes('/missing-child.js · HTTP 404')")
  assert.equal(await page.evaluate("document.querySelector('.boot-failed [data-restart]').hidden"), true)
  assert.equal(await page.evaluate("document.querySelector('.boot-failed').innerText.includes('WebView')"), false)
  // A computer's browser: the server is on the computer.
  assert.equal(await page.evaluate("document.querySelector('.boot-failed [data-help]').textContent.includes('电脑')"), true)
  fixed = true
  await page.click('.boot-failed [data-retry]')
  await page.until("document.body.dataset.done === 'yes'")
})

test('failed import in the phone app does not send the user to a computer', { skip: !browserPath() }, async t => {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
  const server = createServer((req, res) => {
    if (req.url === '/') return res.setHeader('content-type', 'text/html; charset=utf-8').end(html)
    if (req.url === '/api/health') return res.setHeader('content-type', 'application/json').end(JSON.stringify({ ok: true, app: 'agent-tavern', edition: 'android' }))
    res.statusCode = 404
    res.end('')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' })
  const help = await page.until("(document.querySelector('.boot-failed [data-help]') || {}).textContent")
  assert.match(help, /把应用完全关掉再打开/)
  await page.until("document.querySelector('.boot-failed [data-module]').textContent.includes('/app.js · HTTP 404')")
  assert.doesNotMatch(help, /电脑/)
})

// An engine too old for one piece of syntax reads none of the script, the error panel included.
test('the boot script keeps to syntax the oldest module-capable engines read', async () => {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
  const script = html.slice(html.lastIndexOf('<script type="module">'), html.lastIndexOf('</script>'))
  assert.ok(script.includes('boot-recovery'))
  assert.doesNotMatch(script, /catch\s*\{/)
  assert.doesNotMatch(script, /\?\.[a-zA-Z_$[(]|\?\?/)
})

test('local startup reads overlap, but a chat never precedes settings and trust', { skip: !browserPath(), timeout: 30000 }, async t => {
  const { base, app } = await fixture(t, 'release')
  await app.store.saveSettings({ privacyNotice: 1, subscription: 'off' })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{
    const request = window.fetch
    const settings = new Promise(resolve => { window.allowSettings = resolve })
    const trust = new Promise(resolve => { window.allowTrust = resolve })
    window.initialReads = []
    window.fetch = async (url, options) => {
      const path = String(url).split('?')[0]
      initialReads.push(path)
      if (path === '/api/settings') await settings
      if (path === '/api/workshop/trust-marks') await trust
      return request(url, options)
    }
  }` })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  await page.until("['settings', 'regex', 'global-scripts', 'blockwords'].every(name => initialReads.includes('/api/' + name))", 7000)
  assert.equal(await page.evaluate("initialReads.includes('/api/chats')"), false)
  await page.evaluate('allowSettings()')
  await page.until("initialReads.includes('/api/workshop/trust-marks') && initialReads.includes('/api/worldbooks')", 7000)
  assert.equal(await page.evaluate("initialReads.includes('/api/chats')"), false)
  await page.evaluate('allowTrust()')
  await page.until("initialReads.includes('/api/chats') && initialReads.includes('/api/cards')", 7000)
})

test('an entry preloaded on a stale page is evaluated only after continue and the language import', { skip: !browserPath(), timeout: 30000 }, async t => {
  const { base } = await fixture(t)
  const updated = await fetch(base + '/api/settings', {
    method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
    body: JSON.stringify({ uiLanguage: 'en' }),
  })
  assert.ok(updated.ok)
  await updated.arrayBuffer()
  const page = await openPage('about:blank', { network: true })
  t.after(() => page.close())
  await page.cdp('Page.navigate', { url: base + '/?boot=stale' })
  await page.until("!!document.querySelector('.boot-failed')")
  assert.equal(await page.evaluate("document.documentElement.dataset.uiLang"), 'en')
  assert.equal(await page.evaluate("!!document.querySelector('link[rel=modulepreload][href=\"/app.js\"]')"), true)
  assert.equal(await page.evaluate("Boolean(document.documentElement.dataset.edition || window.cicatavernWords)"), false)
  await page.click('.boot-failed [data-continue]')
  await page.until("document.documentElement.dataset.edition === 'personal'")
  const translated = await page.evaluate("(async () => { const { t } = await import('/i18n.js'); return t('导入') })()")
  assert.equal(translated, 'Import')
  assert.equal(page.requests.filter(entry => entry.url === base + '/app.js').length, 1)
})
