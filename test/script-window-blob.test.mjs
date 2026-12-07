// A card's script window where a module from blob: does not load (an old Android WebView in a frame like the app's; the
// release check on 7dbcef5): each script loads from a blob: address of its own (web/compat.js __agentTavernRunScripts),
// and only an address that could not be made went into the page; one made that then failed to load left the script
// never run, nothing said. Now a script whose address does not load goes into the page instead, once. Run in a real
// browser, in a frame sandboxed as the app makes it, with blob: addresses made to fail; skipped where there is none.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { frameShim } from '../web/compat.js'
import { browserPath, openPage } from './browser-page.mjs'

const END = '</' + 'script>'
const contextOf = (frame, scripts) => ({ names: { user: '你', char: '青' }, frame, messageId: 0, lastId: 0, viewport: { height: 800, width: 1200 }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }], storage: {}, scriptFrame: '这张卡的脚本', scripts: scripts.map(({ key, id, name }) => ({ key, id, name })), vars: { latest: {}, message: {}, scripts: {} } })
// Every blob: address made here is one that loads nothing (as where such a module is refused).
const BROKEN = `<script>URL.createObjectURL = () => 'blob:null/00000000-0000-0000-0000-000000000000'${END}`
const dataOf = scripts => `<script type="application/json" id="agent-tavern-scripts">${JSON.stringify(scripts.map(s => s.code)).replace(/</g, '\\u003c')}${END}<script>window.__agentTavernRunScripts && window.__agentTavernRunScripts()${END}`
const REPORT = `<script>setTimeout(() => parent.postMessage({ frame: name, log: window.log || [] }, '*'), 1500)${END}`
const frameOf = (frame, scripts) => `<!doctype html><html><head><meta charset="utf-8">${BROKEN}${frameShim(contextOf(frame, scripts))}</head><body>${dataOf(scripts)}${REPORT}</body></html>`
const attribute = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

const ONE = [{ key: 'c/独', id: 'id-solo', name: '独', code: `(window.log ||= []).push('solo:' + getScriptId())` }]
const TWO = [
  { key: 'c/甲', id: 'id-a', name: '甲', code: `(window.log ||= []).push('A:' + getScriptId()); setTimeout(() => log.push('A-later:' + getScriptId()), 50)` },
  { key: 'c/乙', id: 'id-b', name: '乙', code: `(window.log ||= []).push('B:' + getScriptId() + '/' + getScriptName())` },
]
const pageOf = () => `<!doctype html><html><head><meta charset="utf-8"></head><body>
<iframe name="one" sandbox="allow-scripts" srcdoc="${attribute(frameOf('one', ONE))}"></iframe>
<iframe name="two" sandbox="allow-scripts" srcdoc="${attribute(frameOf('two', TWO))}"></iframe>
<script>window.logs = {}; addEventListener('message', e => { if (e.data && e.data.log) logs[e.data.frame] = e.data.log })${END}</body></html>`

test('a script whose blob: address does not load runs from the page instead, once (in a browser)', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 60000 }, async () => {
  const server = createServer((request, response) => response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pageOf()))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/`)
  try {
    let logs = {}
    for (const till = Date.now() + 20000; !(logs.one && logs.two); await new Promise(resolve => setTimeout(resolve, 100))) {
      assert.ok(Date.now() < till, `the frames did not report: ${JSON.stringify(logs)}`)
      logs = JSON.parse((await view.evaluate('JSON.stringify(window.logs)').catch(() => null)) ?? '{}')
    }
    // The window of one script: it ran, once.
    assert.deepEqual(logs.one, ['solo:id-solo'])
    // The window of two: each ran once, as itself, its timer too.
    assert.deepEqual([...logs.two].sort(), ['A-later:id-a', 'A:id-a', 'B:id-b/乙'].sort())
  } finally {
    await view.close()
    server.closeAllConnections?.()
    server.close()
  }
})
