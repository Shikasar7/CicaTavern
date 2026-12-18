// A card whose page brings its program in as it runs (fetched then run, a <script> made by code, a page written anew, a
// page in a frame of its own): each has IndexedDB, and the app's answers still reach it. Until 3.1.0 only code that named
// the database got the stand-in, and a card's 极速开局 failed with 「access to the Indexed Database API is denied」.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

test('a card page has IndexedDB however its program comes in; one that writes itself anew is still answered and measured (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const said = {}
  let web = ''
  // The card's program: saves something, says how it went.
  const program = who => `(() => { const say = m => fetch('${web}/say?who=${who}&m=' + encodeURIComponent(m), { mode: 'no-cors' })
    try { const r = indexedDB.open('db-${who}', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onerror = () => say(String(r.error))
      r.onsuccess = () => { const tx = r.result.transaction('s', 'readwrite'); tx.objectStore('s').put(1, 'k'); tx.oncomplete = () => say('saved') } } catch (e) { say(e.name + ' ' + e.message) } })()`
  const cdn = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const who = url.searchParams.get('who')
    res.setHeader('access-control-allow-origin', '*')
    if (url.pathname === '/say') said[who] = url.searchParams.get('m')
    const page = url.pathname.endsWith('.html')
    res.setHeader('content-type', `${page ? 'text/html' : 'text/javascript'}; charset=utf-8`)
    res.end(url.pathname === '/say' ? '' : page ? `<!doctype html><html><head></head><body><div style="height:640px">${who}</div><script>${program(who)}</script></body></html>` : program(who))
  })
  await new Promise(resolve => cdn.listen(0, '127.0.0.1', resolve))
  web = `http://127.0.0.1:${cdn.address().port}`
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-program-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    for (const server of [cdn, listening]) {
      server.closeAllConnections?.()
      server.close()
    }
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(`http://127.0.0.1:${listening.address().port}/?mute`)
  t.after(() => page.close())
  const get = (who, then) => `<div id="h"></div><script>fetch('${web}/page.html?who=${who}').then(r => r.text()).then(t => { ${then} })</script>`
  const pages = {
    run: `<script>fetch('${web}/app.js?who=run').then(r => r.text()).then(t => (0, eval)(t))</script>`,
    made: `<script>const s = document.createElement('script'); s.src = '${web}/app.js?who=made'; document.head.append(s)</script>`,
    named: `<script src="${web}/my-vue-card/app.js?who=named"></script>`,
    rewritten: get('rewritten', 'document.open(); document.write(t); document.close()'),
    written: get('written', 'setTimeout(() => { document.write(t); document.close() }, 700)'),
    blob: get('blob', `const f = document.createElement('iframe'); f.src = URL.createObjectURL(new Blob([t], { type: 'text/html' })); document.body.append(f)`),
    markup: get('markup', `document.getElementById('h').innerHTML = '<iframe srcdoc="' + t.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"></iframe>'`),
  }
  await page.evaluate(`(async () => {
    const { htmlFrame } = await import('/render.js')
    window.__frames = {}
    for (const [name, body] of Object.entries(${JSON.stringify(pages)})) {
      const frame = htmlFrame(body, { cardId: 'c', messageId: 0, lastId: 0, names: { user: '你', char: 'x' }, vars: { latest: {} }, messages: [], viewport: { width: 800, height: 800 } })
      frame.setAttribute('loading', 'eager')
      window.__frames[name] = frame
      document.body.append(frame)
    }
  })()`)
  for (let i = 0; i < 150 && Object.keys(said).length < Object.keys(pages).length; i++) await new Promise(resolve => setTimeout(resolve, 200))
  assert.deepEqual(said, Object.fromEntries(Object.keys(pages).map(name => [name, 'saved'])))
  // The page written in, as tall as it is (the frame stayed at the height of the body it replaced: 20px).
  await page.until("['rewritten', 'written'].every(name => parseInt(window.__frames[name].style.height) >= 640)")
})
