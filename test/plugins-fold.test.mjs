// 设置 → 更多 → 插件 folds each plugin to its head (the player's ask, 2026-12-08: 「文字过多的插件/mod描述等我希望可以
// 折叠只显示条目名且默认折叠」): the switch, the name and its badges on one head, its description, what it may do and its
// buttons opened under it by a tap on the head.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const plugin = (name, about) => ({ format: PLUGIN_FORMAT, version: 1, name, about, scripts: [{ type: 'script', enabled: true, name, id: name, content: 'let a = 1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: name === '天气' ? { settings: { title: '', html: '<p>城市</p>' } } : {} })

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
  // 设置页 first where there is one (the user, 2026-12-16), the rest after it.
  const TOOLS = "[...document.querySelectorAll('.plugins-dialog li.plugin')].map(row => [...row.querySelectorAll('.plugin-tools button')].map(b => b.textContent))"
  const rest = ['权限…', '从文件更新…', '数据与容量', '改动记录', '复制给 AI 的说明', '导出', '发布到工坊…', '卸载']
  assert.deepEqual(await page.evaluate(TOOLS), [rest, ['设置页', ...rest]])
  assert.deepEqual(opened, { expanded: 'true', about: '掷骰子，结果', last: '卸载', other: false })
  await page.clickWhen("[...document.querySelectorAll('li.plugin.open button')].find(b => b.textContent === '数据与容量')")
  await page.until("document.querySelector('.plugin-replace[open]')?.textContent.includes('5000000')")
  await page.clickWhen("[...document.querySelectorAll('.plugin-replace[open] button')].find(b => b.textContent === '关闭')")
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'plugins-open.png'), await page.screenshot())
  // The chevron folds it again.
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog li.plugin')].find(row => row.textContent.includes('骰子'))?.querySelector('.plugin-fold-chevron')")
  await page.until("(() => { const row = [...document.querySelectorAll('.plugins-dialog li.plugin')].find(one => one.textContent.includes('骰子')); return !row.classList.contains('open') && row.querySelector('.plugin-fold-toggle').getAttribute('aria-expanded') === 'false' && row.querySelector('.plugin-fold-body').getBoundingClientRect().height < 0.5 })()")
})

// The review of b33e044 (2026-12-14): 从文件安装 asked 「安装这个插件？」 with its sizes before every plugin; only one past
// what older versions take (or close to a limit) is asked about now. And a plugin whose batch file is damaged: 数据与容量
// opens all the same, says so, and 清空分批数据 gets it going again (the damaged file kept aside).
test('从文件安装: a small plugin goes straight in, a large one is asked about first; a damaged batch file is cleared from 数据与容量 (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { readdir } = await import('node:fs/promises')
  const { frameStorageName } = await import('../server/frame-storage.mjs')
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-plugins-file-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  await app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(b => b.textContent.trim().startsWith('插件'))")
  await page.until("document.querySelector('.plugins-dialog[open] input[type=file]')")
  // The questions asked (the browser's own confirm), each answered yes.
  await page.evaluate('window.__asked = []; window.confirm = text => { window.__asked.push(String(text)); return true }; true')
  const pick = file => page.evaluate(`(() => { const input = document.querySelector('.plugins-dialog input[type=file]'); const data = new DataTransfer(); data.items.add(new File([${JSON.stringify(JSON.stringify(file))}], 'plugin.json', { type: 'application/json' })); input.files = data.files; input.dispatchEvent(new Event('change')); return true })()`)
  const asked = async () => JSON.parse(await page.evaluate('JSON.stringify(window.__asked)'))
  const rows = n => page.until(`document.querySelectorAll('.plugins-dialog li.plugin').length === ${n}`)

  await pick(plugin('小的', '一段脚本。'))
  await rows(1)
  assert.deepEqual(await asked(), [], 'a small plugin: no question')
  const large = plugin('大的', '十一段脚本。')
  large.scripts = Array.from({ length: 11 }, (_, i) => ({ ...large.scripts[0], name: `s${i}`, id: `s${i}` }))
  await pick(large)
  await rows(2)
  const questions = await asked()
  assert.equal(questions.length, 1)
  assert.match(questions[0], /独立脚本：11 \/ 20 段[\s\S]*安装这个插件？/)

  // Its batch file damaged.
  const { plugins } = await (await fetch(`${root}/api/global-scripts`)).json()
  const small = plugins.find(one => one.name === '小的')
  const dir = path.join(dataRoot, 'frame-storage')
  await mkdir(dir, { recursive: true })
  const file = 'batch-' + frameStorageName(`plugin:${small.id}`)
  await writeFile(path.join(dir, file), '{"owner":')
  await page.clickWhen("[...document.querySelectorAll('.plugins-dialog li.plugin')].find(row => row.textContent.includes('小的'))?.querySelector('.plugin-fold-toggle')")
  await page.clickWhen("[...document.querySelectorAll('li.plugin.open button')].find(b => b.textContent === '数据与容量')")
  await page.until("document.querySelector('.plugin-replace[open]')?.textContent.includes('分批数据文件坏了')")
  await page.clickWhen("[...document.querySelectorAll('.plugin-replace[open] button')].find(b => b.textContent === '清空分批数据')")
  await page.until("document.querySelector('.plugin-replace[open]')?.textContent.includes('5000000')")
  assert.match((await asked()).at(-1), /坏文件会改名/)
  assert.deepEqual((await readdir(dir)).map(name => name.replace(/\d+$/, '')), [file + '.damaged-'])
})
