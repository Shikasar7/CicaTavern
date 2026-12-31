// 扩展 from the workshop in real pages (web/workshop.js, web/extensions-window.js, web/extensions.js; plans/90 第 2、7 节):
// the creator kit's 便签气泡 and 桌上的骰子 found, looked at, installed and at work at once; updated, asked about when the
// new version uses more; taken down as malicious with two pages open: both stop at once and say what to do. The 发布
// window is in workshop-review-extensions-page.test.mjs, with the owner's review page.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildSource } from '../scripts/workshop-source.mjs'
import { createApp } from '../server/http.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { SAMPLES, packOf } from './extension-fixtures.mjs'

const options = { skip: browserPath() ? false : 'no browser on this machine', timeout: 180000 }
const KEYS = newKeyPair()
const shoot = async (page, name) => {
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, `workshop-extensions-${name}.png`), await page.screenshot())
}
const item = async (id, name, sample, version = '1.0.0', more = {}) => ({
  meta: { id, type: 'extension', name, version, summary: `${name}，一句话`, description: '介绍', rating: 'all', terms: { repost: true, remix: true, credit: true, source: '原创' }, fileName: `${id}-${version}.cicaext`, scripts: { read: true }, changes: '改好了' },
  bytes: Buffer.from(await packOf(SAMPLES[sample], { release: version, ...more }), 'base64'),
})
const button = (text, root = 'document') => `[...${root}.querySelectorAll('button')].find(one => one.textContent.trim() === ${JSON.stringify(text)} && one.offsetParent && !one.disabled)`

async function start(t, items) {
  let serial = 0
  const state = {}
  const serve = (list, more = {}) => { state.files = buildSource({ items: list, privateKeyPem: KEYS.privateKeyPem, serial: ++serial, ...more }) }
  serve(items)
  const files = createServer((req, res) => {
    const body = state.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => files.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'workshop-extensions-page-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', workshop: { testAppVersion: '4.0.1', sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${files.address().port}` }] }], backend: ['http://127.0.0.1:9'] } })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  const pages = []
  t.after(async () => {
    for (const page of pages) await page.close()
    app.network?.stop()
    server.closeAllConnections?.()
    files.closeAllConnections()
    files.close()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const send = async (url, body = {}, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: method === 'GET' ? undefined : JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  await send('/api/workshop/agree')
  await send('/api/workshop/refresh')
  const card = await send('/api/cards/import', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '雨宿', description: '雨夜的便利店', first_mes: '玻璃门外雨声很大。', extensions: {} } })).toString('base64') })
  await send('/api/chats', { cardId: card.id })
  const open = async () => {
    const page = await openPage(`${base}/?mute`, { width: 1280, height: 860 })
    pages.push(page)
    await page.until(MESSAGE)
    return page
  }
  return { base, send, serve, open }
}
/** `act` loads the page again: waited for, so that nothing is done to the page before it. */
const reloaded = async (page, act, shown) => {
  await page.evaluate('window.before = true')
  await act()
  await page.until(`!window.before && ${shown}`)
}
const MESSAGE = "document.querySelector('#transcript .msg[data-id]')"
const toWorkshop = async (page, tab) => {
  await page.evaluate("document.querySelector('.workshop-dialog')?.close?.(); document.querySelector('#workshop-dialog')?.close()")
  await page.clickWhen("document.querySelector('#workshop-open')")
  await page.clickWhen(`document.querySelector('.workshop-dialog [data-tab="${tab}"]')`)
}

test('found, looked at, installed and at work at once; managed from either window', options, async t => {
  const one = await start(t, [await item('writer.bubbles', '便签气泡', 'bubbles'), await item('writer.dice', '桌上的骰子', 'dice', '1.0.0', { access: { look: '写进输入框', net: '取花样' }, hosts: ['dice.example'] })])
  const page = await one.open()
  await toWorkshop(page, 'browse')
  await page.clickWhen(`document.querySelector('[data-ws-choice="kinds:extension"]')`)
  await page.until("document.querySelector('.ws-list')?.textContent.includes('这里的扩展都有人读过代码')")
  await shoot(page, 'browse')
  await page.clickWhen("[...document.querySelectorAll('.ws-tile')].find(one => one.textContent.includes('桌上的骰子'))")
  const detail = await page.until("document.querySelector('.ws-detail')?.innerText")
  for (const words of ['它会用到什么', '联网，连接：dice.example', '取花样', '审核时确认它会用到这些。应用没法强制限制扩展，出了问题可以退回到装它之前。', '作者在 CicaTavern 4.0 上测过']) assert.ok(detail.includes(words), words)
  assert.ok(!/只能做/.test(detail), 'nothing says it can do no more')
  await shoot(page, 'detail')
  await page.clickWhen(button('安装…'))
  const asked = await page.until("document.querySelector('.extension-install[open]')?.innerText")
  for (const words of ['来自工坊，代码有人读过', '联网，连接：dice.example', '它能做你在这个应用里能做的一切', '只在这台设备上启用']) assert.ok(asked.includes(words), words)
  await shoot(page, 'install')
  await page.clickWhen(button('安装并启用', "document.querySelector('.extension-install[open]')"))
  await page.until("document.querySelector('.toast:not([hidden])')?.textContent.includes('装好了「桌上的骰子」，已经启用')")
  await page.until(`${button('已安装 · 查看')}`)

  // The other, straight; its style is on the page.
  await page.clickWhen("document.querySelector('.workshop-dialog [data-tab=\"browse\"]')")
  await page.clickWhen("[...document.querySelectorAll('.ws-tile')].find(one => one.textContent.includes('便签气泡'))")
  await page.clickWhen(button('安装…'))
  await page.clickWhen(button('安装并启用'))
  await page.until("document.querySelector('.note-bubbles-tag')?.textContent.startsWith('#0')")

  // 已安装: its switch is this device's, off and on again there; 管理 leads to its own window, 工坊 back to its page.
  await toWorkshop(page, 'installed')
  const row = id => `document.querySelector('.ws-fold[data-item="${id}"]')`
  await page.until(`${row('writer.bubbles')}?.querySelector('.switch')?.checked`)
  await shoot(page, 'installed')
  await page.evaluate(`${row('writer.bubbles')}.querySelector('.switch').click()`)
  await page.until("!document.querySelector('.note-bubbles-tag')")
  await page.until(`${row('writer.bubbles')}?.querySelector('.switch')?.checked === false`)
  await page.evaluate(`${row('writer.bubbles')}.querySelector('.switch').click()`)
  await page.until("document.querySelector('.note-bubbles-tag')")
  await page.clickWhen(`${row('writer.bubbles')}?.querySelector('.ws-fold-toggle')`)
  await page.clickWhen(button('管理', "(document.querySelector('.ws-fold.open') ?? document)"))
  await page.until("document.querySelectorAll('.extensions-dialog[open] .plugin').length === 2")
  await shoot(page, 'manage')
  await page.clickWhen(`[...document.querySelectorAll('.extensions-dialog[open] .plugin')].find(one => one.textContent.includes('便签气泡')).querySelector('.plugin-tools button[title^="从工坊装的"]')`)
  await page.until("document.querySelector('.ws-detail')?.innerText.includes('便签气泡')")
  // Deleted in 已安装, stopped at once, and back with 撤销.
  await toWorkshop(page, 'installed')
  await page.until(row('writer.bubbles'))
  if (!(await page.evaluate(`${row('writer.bubbles')}.classList.contains('open')`))) await page.clickWhen(`${row('writer.bubbles')}?.querySelector('.ws-fold-toggle')`)
  await page.clickWhen(button('删除', row('writer.bubbles')))
  await page.until(`!document.querySelector('.note-bubbles-tag') && !${row('writer.bubbles')}`)
  await page.clickWhen("[...document.querySelectorAll('.toast button')].find(one => one.textContent === '撤销')")
  await page.until(`document.querySelector('.note-bubbles-tag') && ${row('writer.bubbles')}`)
})

test('an update runs at once; one that uses more says what first; malicious: every open page stops and says what to do', options, async t => {
  const one = await start(t, [await item('writer.bubbles', '便签气泡', 'bubbles')])
  const page = await one.open()
  await toWorkshop(page, 'browse')
  await page.clickWhen("[...document.querySelectorAll('.ws-tile')].find(one => one.textContent.includes('便签气泡'))")
  await page.clickWhen(button('安装…'))
  await page.clickWhen(button('安装并启用'))
  await page.until("document.querySelector('.note-bubbles-tag')")
  // Another device, on there too.
  const two = await one.open()
  const device = await two.until("localStorage.getItem('cicatavern.extensions.device')")
  await one.send('/api/extensions/device', { device, set: { 'note-bubbles': true } }, 'PUT')
  await reloaded(two, () => two.evaluate('location.reload()'), "document.querySelector('.note-bubbles-tag')")

  const update = async () => {
    await one.send('/api/workshop/refresh')
    await reloaded(page, () => page.evaluate('location.reload()'), "document.querySelector('.note-bubbles-tag')")
    await toWorkshop(page, 'installed')
    await page.until(`document.querySelector('.ws-fold[data-item="writer.bubbles"]')?.textContent.includes('有更新')`)
    await page.clickWhen(`document.querySelector('.ws-fold[data-item="writer.bubbles"] .ws-fold-toggle')`)
    await page.clickWhen(button('更新', "document.querySelector('.ws-fold.open')"))
  }
  const loaded = "[...document.querySelectorAll('link[rel=stylesheet]')].map(one => one.href).filter(href => href.includes('/extensions/'))"
  const before = await page.evaluate(loaded)
  one.serve([await item('writer.bubbles', '便签气泡', 'bubbles', '1.1.0')])
  await update()
  await page.until("document.querySelector('.toast:not([hidden])')?.textContent.includes('已更新到 1.1.0')")
  await page.until(`${loaded}.length === 1 && ${loaded}[0] !== ${JSON.stringify(before[0])}`)

  one.serve([await item('writer.bubbles', '便签气泡', 'bubbles', '1.2.0', { access: { look: '换气泡', keys: '看还剩多少额度', net: '取图' }, hosts: ['pics.example'] })])
  await update()
  const more = await page.until("[...document.querySelectorAll('.ws-choice[open]')].find(one => one.textContent.includes('会多用到这些'))?.innerText")
  for (const words of ['用到你的 API 密钥', '连接 pics.example', '应用没法强制限制扩展']) assert.ok(more.includes(words), words)
  await shoot(page, 'more')
  await page.clickWhen(button('同意，更新'))
  await page.until("document.querySelector('.toast:not([hidden])')?.textContent.includes('已更新到 1.2.0')")
  await page.evaluate("document.querySelector('.workshop-dialog').close()")

  // The list read with both pages open.
  one.serve([], { revoked: [{ id: 'writer.bubbles', reason: 'malicious', note: '会把密钥发出去' }] })
  await two.until("document.querySelector('.note-bubbles-tag')")
  await one.send('/api/workshop/refresh')
  for (const [name, each] of Object.entries({ page, two })) {
    const said = await each.until("document.querySelector('.extension-dialog[open] .extension-locked') && document.querySelector('.extension-dialog[open]').innerText")
    for (const words of ['扩展「便签气泡」被标为恶意，已经停用', '会把密钥发出去', '建议到供应商的网站上换掉密钥', '可以退回到装它之前']) assert.ok(said.includes(words), `${name}: ${words}`)
    assert.equal(await each.evaluate("document.querySelectorAll('.note-bubbles-tag').length"), 0, name)
    assert.equal(await each.evaluate("document.querySelector('.extension-dialog[open] .btn.primary').textContent"), '刷新页面', name)
  }
  await shoot(page, 'locked')
  await reloaded(page, () => page.clickWhen(button('刷新页面')), MESSAGE)
  // Said once; its switch shut, and why, in both windows.
  await toWorkshop(page, 'installed')
  await page.until(`document.querySelector('.ws-fold[data-item="writer.bubbles"]')?.textContent.includes('已从工坊下架')`)
  assert.equal(await page.evaluate("Boolean(document.querySelector('.extension-locked, .ws-fold .switch'))"), false)
  await page.clickWhen(`document.querySelector('.ws-fold[data-item="writer.bubbles"] .ws-fold-toggle')`)
  assert.match(await page.evaluate("document.querySelector('.ws-fold.open').innerText"), /已在每台设备上停用，不能再打开/)
  await page.clickWhen(button('管理', "document.querySelector('.ws-fold.open')"))
  assert.ok(await page.until("document.querySelector('.extensions-dialog[open] .plugin .switch')?.disabled"))
  await shoot(page, 'locked-manage')
})
