// A card's page that writes itself anew once loaded (document.open/write/close: an ST card fetching its page and writing
// it in, as old status bars do) stays: 2.9.1 showed it, and the guard against a frame sent on to another page (render.js
// htmlFrame, plans/19-工坊代码审查 第一节 8) emptied it, as the rewrite loads the frame again with no new hello. A page
// that does go elsewhere (navigates, a meta refresh) is still emptied.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

test('a frame that rewrites itself with document.write stays; one that goes elsewhere is still emptied (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-rewrite-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const root = `http://127.0.0.1:${listening.address().port}`
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // The app's own render.js (its message listener is the page's): three frames side by side.
  const pages = {
    rewrite: `<div>旧的</div><script>addEventListener('load',()=>setTimeout(()=>{document.open();document.write('<!doctype html><body><p>新的</p><script>parent.postMessage({rewritten:1},"*")<\\/script></body>');document.close()},50))</script>`,
    away: `<div>走开</div><script>addEventListener('load',()=>setTimeout(()=>location.replace('about:blank'),50))</script>`,
    refresh: `<meta http-equiv="refresh" content="0;url=about:blank"><div>刷新</div>`,
  }
  await page.evaluate(`(async () => {
    const { htmlFrame } = await import('/render.js')
    window.__frames = {}
    window.__rewritten = 0
    addEventListener('message', event => { if (event.data && event.data.rewritten) window.__rewritten++ })
    for (const [name, body] of Object.entries(${JSON.stringify(pages)})) {
      const frame = htmlFrame(body, { hosts: [], cardId: 'c' })
      window.__frames[name] = { frame, srcdoc: frame.srcdoc }
      document.body.append(frame)
    }
  })()`)
  // Waited for: the rewritten page ran, the other two were emptied (2 s after their load, render.js). Then a while
  // longer, past the rewritten one's own 2 s after its load, to show it stays.
  await page.until("window.__rewritten && ['away', 'refresh'].every(name => 'away' in window.__frames[name].frame.dataset)")
  await new Promise(resolve => setTimeout(resolve, 2500))
  const state = await page.evaluate(`Object.fromEntries(Object.entries(window.__frames).map(([name, one]) => [name, { away: 'away' in one.frame.dataset, same: one.frame.srcdoc === one.srcdoc }]))`)
  assert.equal(await page.evaluate('window.__rewritten'), 1, 'the rewritten page ran')
  assert.deepEqual(state.rewrite, { away: false, same: true }, 'rewritten in place: kept')
  assert.deepEqual(state.away, { away: true, same: false }, 'sent elsewhere: emptied')
  assert.deepEqual(state.refresh, { away: true, same: false }, 'a meta refresh: emptied')
})
