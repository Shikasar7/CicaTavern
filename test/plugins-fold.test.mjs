// 设置 → 更多 → 插件 folds each plugin to its head (the player's ask, 2026-12-08: 「文字过多的插件/mod描述等我希望可以
// 折叠只显示条目名且默认折叠」): the switch, the name and its badges on one head, its description, what it may do and its
// buttons opened under it by a tap on the head.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const plugin = (name, about) => ({ format: PLUGIN_FORMAT, version: 1, name, about, scripts: [{ type: 'script', enabled: true, name, id: name, content: 'let a = 1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })

test('插件: folded to the head by default, opened and folded again by a tap on it (in a browser, a phone)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-plugins-fold-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, body) => (await fetch(`${root}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  for (const [name, about] of [['骰子', '掷骰子，结果写进对话。'.repeat(30)], ['天气', '报天气。']]) {
    await call('/api/plugins/import', { filename: `${name}.json`, data: Buffer.from(JSON.stringify(plugin(name, about))).toString('base64') })
  }

  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(b => b.textContent.trim().startsWith('插件'))")
  await page.until("document.querySelectorAll('.plugins-dialog[open] li.plugin').length === 2 && [...document.querySelectorAll('.plugins-dialog .plugin-fold-body')].every(body => body.getBoundingClientRect().height < 0.5)")
  const ROWS = "JSON.stringify([...document.querySelectorAll('.plugins-dialog li.plugin')].map(row => { const head = row.querySelector('.plugin-head'); const sw = head.querySelector('.switch').getBoundingClientRect(); const name = head.querySelector('.pscript-name').getBoundingClientRect(); const chevron = head.querySelector('.plugin-fold-chevron').getBoundingClientRect(); return { name: head.querySelector('.pscript-name').textContent, open: row.classList.contains('open'), expanded: head.querySelector('.plugin-fold-toggle').getAttribute('aria-expanded'), chips: [...head.querySelectorAll('.chip')].map(chip => chip.textContent), order: sw.right <= name.left && name.right <= chevron.left, about: getComputedStyle(row.querySelector('.plugin-fold-inner')).visibility, height: Math.round(head.getBoundingClientRect().height) } }))"
  const folded = JSON.parse(await page.evaluate(ROWS))
  assert.deepEqual(folded.map(row => [row.name, row.open, row.expanded, row.chips, row.order, row.about]), [
    ['骰子', false, 'false', ['未审核', '来自文件'], true, 'hidden'],
    ['天气', false, 'false', ['未审核', '来自文件'], true, 'hidden'],
  ])
  assert.ok(folded.every(row => row.height <= 64), JSON.stringify(folded.map(row => row.height)))
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'plugins-folded.png'), await page.screenshot())

  // A tap on the head opens it: its description and buttons under it, 卸载 last; the other stays folded.
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog li.plugin')].find(row => row.textContent.includes('骰子'))?.querySelector('.plugin-fold-toggle')")
  const opened = JSON.parse(await page.until("(() => { const row = [...document.querySelectorAll('.plugins-dialog li.plugin')].find(one => one.textContent.includes('骰子')); const body = row.querySelector('.plugin-fold-body'); if (!row.classList.contains('open') || body.getBoundingClientRect().height < 60 || getComputedStyle(row.querySelector('.plugin-fold-inner')).visibility !== 'visible') return null; return JSON.stringify({ expanded: row.querySelector('.plugin-fold-toggle').getAttribute('aria-expanded'), about: row.querySelector('.plugin-about').textContent.slice(0, 6), last: [...row.querySelectorAll('.plugin-tools button')].at(-1).textContent, other: [...document.querySelectorAll('.plugins-dialog li.plugin')].find(one => one.textContent.includes('天气')).classList.contains('open') }) })()"))
  assert.deepEqual(opened, { expanded: 'true', about: '掷骰子，结果', last: '卸载', other: false })
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'plugins-open.png'), await page.screenshot())
  // The chevron folds it again.
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog li.plugin')].find(row => row.textContent.includes('骰子'))?.querySelector('.plugin-fold-chevron')")
  await page.until("(() => { const row = [...document.querySelectorAll('.plugins-dialog li.plugin')].find(one => one.textContent.includes('骰子')); return !row.classList.contains('open') && row.querySelector('.plugin-fold-toggle').getAttribute('aria-expanded') === 'false' && row.querySelector('.plugin-fold-body').getBoundingClientRect().height < 0.5 })()")
})
