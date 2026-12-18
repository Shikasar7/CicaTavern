// 游戏菜单 → 任务 (web/game-bag.js questsPage): what is still to do is listed in the open; what is done or failed sits
// behind 已完成 (N) and 已失败 (N), folded until asked for, so a long story's page is not mostly finished business.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

// The page's own el (web/app.js), which the menu is handed; the sheet is given, not read from a chat.
const OPEN = quests => `(async () => {
  const { openBag } = await import('/game-bag.js')
  const el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue
      if (key === 'class') node.className = value
      else if (key === 'text') node.textContent = value
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
      else node.setAttribute(key, value === true ? '' : value)
    }
    for (const child of [].concat(children)) if (child) node.append(child)
    return node
  }
  window.bagOps = []
  openBag({
    el, api: async () => ({}), toast() {}, chat: { id: 'c', cardId: 'k', path: [] }, tab: 'quests', book: { bindings: {}, items: {}, words: {} },
    play: { sheetFor: () => ({ quests: ${JSON.stringify(quests)}, broken: [], things: [] }), growth: { growsOn: () => false } },
    queue: () => [], addOp: op => window.bagOps.push(op), fill() {}, onBook() {}, onMusic() {}, onClose() {},
  })
  return true
})()`

const READ = `(() => {
  const body = document.querySelector('dialog.game-bag .bag-body')
  // A closed <details> keeps its rows laid out (content-visibility), so ask whether they are seen.
  const shown = node => node.checkVisibility()
  return {
    open: [...body.children].filter(node => node.matches('.bag-thing')).map(node => node.querySelector('.bag-name').textContent),
    folds: [...body.querySelectorAll('details.bag-quest-fold')].map(fold => ({
      title: fold.querySelector('summary').textContent, open: fold.open,
      rows: [...fold.querySelectorAll('.bag-thing')].map(row => ({ name: row.querySelector('.bag-name').textContent, shown: shown(row), buttons: row.querySelectorAll('button').length })),
    })),
    hints: [...body.querySelectorAll('p.hint')].map(node => node.textContent),
  }
})()`

test('任务: done and failed tasks are folded until opened, those under way are not (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-bag-quests-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(`http://127.0.0.1:${listening.address().port}/?mute`)
  t.after(() => page.close())

  await page.evaluate(OPEN([
    { title: '找到钥匙', status: 'new', note: '在阁楼' }, { title: '送信', status: 'done' }, { title: '修好水车', status: 'done' }, { title: '护送商队', status: 'failed' },
  ]))
  const first = await page.evaluate(READ)
  assert.deepEqual(first.open, ['找到钥匙'])
  assert.deepEqual(first.folds, [
    { title: '已完成 (2)', open: false, rows: [{ name: '送信', shown: false, buttons: 0 }, { name: '修好水车', shown: false, buttons: 0 }] },
    { title: '已失败 (1)', open: false, rows: [{ name: '护送商队', shown: false, buttons: 0 }] },
  ])
  // Opened by its heading; the other stays as it was.
  await page.click('dialog.game-bag .bag-quest-fold > summary')
  const opened = await page.evaluate(READ)
  assert.deepEqual(opened.folds.map(fold => [fold.open, fold.rows.map(row => row.shown)]), [[true, [true, true]], [false, [false]]])
  await page.evaluate("document.querySelector('dialog.game-bag').close()")
  await page.until("!document.querySelector('dialog.game-bag')")

  // Nothing under way: said so, with what is over still behind its fold; no fold for an empty kind.
  await page.evaluate(OPEN([{ title: '送信', status: 'done' }]))
  const over = await page.evaluate(READ)
  assert.deepEqual(over.open, [])
  assert.deepEqual(over.folds.map(fold => [fold.title, fold.open]), [['已完成 (1)', false]])
  assert.ok(over.hints.includes('暂无进行中的任务。'))
})
