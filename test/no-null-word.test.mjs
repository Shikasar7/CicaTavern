// append() and replaceChildren() write a null out as the word: windows whose parts come and go show none of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'

test('a foe with both its 擒技, and a day with no event: no "null" on the page', { skip, timeout: 60000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-no-null-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page
  t.after(async () => {
    await page?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  page = await openPage(`http://127.0.0.1:${server.address().port}`)
  const shown = await page.evaluate(`(async () => {
    const el = (tag, attrs = {}, children = []) => {
      const node = document.createElement(tag)
      for (const [key, value] of Object.entries(attrs)) if (key === 'class') node.className = value; else if (key === 'text') node.textContent = value
      for (const child of [].concat(children)) if (child) node.append(child)
      return node
    }
    const { holdsEditor } = await import('/game-hold-rules.js')
    const { openSimReportModal } = await import('/sim-board.js')
    const { cleanSimBook } = await import('/shared/sim/archetypes.js')
    const foe = count => holdsEditor({ el, name: '白缨', foe: { holds: Array.from({ length: count }, (_, i) => ({ name: '缠丝' + i, kind: 'bind' })) }, put() {} }).textContent
    const report = events => {
      openSimReportModal({ el, sound() {}, book: cleanSimBook({ level: 'on', archetype: 'estate' }), report: { day: 1, earned: 84, steps: [], events } })
      const dialog = document.querySelector('.sim-report-dialog')
      const text = dialog.textContent
      dialog.close()
      return text
    }
    return { foes: [0, 1, 2].map(foe), day: report([]) }
  })()`)
  assert.equal(shown.foes.filter(text => text.includes('加一个擒技')).length, 2, 'room for a second, none for a third')
  for (const text of [...shown.foes, shown.day]) assert.doesNotMatch(text, /null|undefined/)
  assert.match(shown.day, /今日营业净收入/)
})
