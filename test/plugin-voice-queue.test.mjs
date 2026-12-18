// A plugin's readings (CicaTavern.voice.speak, plans/56 第五节) wait their turn after what is being read: one at a time,
// in the order asked, and each one's promise ends (read: true; stopped or replaced: false). The player starting the
// next one no longer starts what waits behind it as well (审查 P1-6: started in reverse, a promise left hanging).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

test('waiting readings go in order, one at a time, and every promise ends', { skip: !browserPath() }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-voice-queue-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const page = await openPage(`http://127.0.0.1:${server.address().port}/?mute`)
  t.after(async () => {
    await page.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await page.until("document.querySelector('#player')")
  // The media part on its own (its player is its own), the browser's voice held until the test lets each line end.
  await page.evaluate(`(async () => {
    window.spoken = []
    window.ends = []
    speechSynthesis.speak = utterance => { window.spoken.push(utterance.text); window.ends.push(() => utterance.onend?.()) }
    speechSynthesis.cancel = () => {}
    const { initMedia } = await import('/media.js')
    const el = (tag, attrs = {}, children = []) => { const node = document.createElement(tag); for (const [key, value] of Object.entries(attrs ?? {})) { if (key === 'text') node.textContent = value; else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value); else if (value != null && value !== false) node.setAttribute(key, value) } for (const child of [].concat(children ?? [])) if (child) node.append(child); return node }
    const any = new Proxy(function () {}, { get: (_, key) => (key === 'then' || typeof key === 'symbol' ? undefined : any), apply: () => any })
    window.media = initMedia({ deferredEditor: any, popMenu: any, api: async () => ({}), el, toast: () => {}, guard: fn => fn, getChat: () => null, getModels: () => [], openProviders: () => {}, saveFile: () => {}, pickDraw: () => {} })
    window.settled = {}
    const speak = (id, text) => window.media.speakForPlugin(id, text, '').then(read => { window.settled[text] = read })
    speak('p0', '第一段。')
    speak('pa', '甲的话。')
    speak('pb', '乙的话。')
  })()`)
  await page.until('window.spoken.length === 1')
  assert.deepEqual(await page.evaluate('window.spoken'), ['第一段。'], 'one at a time')
  for (let i = 1; i <= 3; i++) {
    await page.evaluate('window.ends.shift()()')
    await page.until(`Object.keys(window.settled).length === ${i}`)
    if (i < 3) await page.until(`window.spoken.length === ${i + 1}`)
  }
  assert.deepEqual(await page.evaluate('window.spoken'), ['第一段。', '甲的话。', '乙的话。'], 'in the order asked')
  assert.deepEqual(await page.evaluate('window.settled'), { '第一段。': true, '甲的话。': true, '乙的话。': true })
  // Stopped while others wait: the stopped one ends false, the next goes on.
  await page.evaluate("window.spoken.length = 0; window.settled = {}; window.media.speakForPlugin('pa', '丙的话。', '').then(read => { window.settled.丙 = read }); window.media.speakForPlugin('pb', '丁的话。', '').then(read => { window.settled.丁 = read }); 0")
  await page.until('window.spoken.length === 1')
  await page.evaluate("window.media.stopPluginVoice('pa')")
  await page.until('window.settled.丙 === false && window.spoken.length === 2')
  assert.equal(await page.evaluate('window.spoken[1]'), '丁的话。')
  await page.evaluate('window.ends.at(-1)()')
  await page.until('window.settled.丁 === true')
})
