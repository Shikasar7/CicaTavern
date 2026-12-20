// 预览图 (the user, 2026-12-19: 「我希望工坊里的东西能上传更多的预览图在详情界面看到」): up to 12 of them; on an item's page
// each opens large, one after another; several picked at once on 发布更新 itself, one over 2 MB made to fit.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { MAX_PICTURE, MAX_PREVIEWS, newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const DICE = { format: PLUGIN_FORMAT, version: 1, name: '掷骰', about: '', scripts: [{ type: 'script', enabled: true, name: 'roll', id: 'roll', content: '1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} }
const INFO = { slug: 'dice', name: '掷骰', summary: '掷个骰子。', description: '', version: '1.0.0', rating: 'all', zone: 'sfw', ratingWhy: [], tags: [], language: 'zh', terms: { repost: false, remix: true, credit: true, source: '原创' } }
// Told apart by their bytes: each its own words inside.
const numbered = i => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: `预览 ${i}`, description: '', first_mes: '', extensions: {} } })
const noBrowser = !browserPath() && 'no Chrome or Edge here'

async function shot(page, name) {
  if (!process.env.SCREENSHOTS) return
  await mkdir(process.env.SCREENSHOTS, { recursive: true })
  await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
}

async function world(t, previews) {
  const files = buildSource({ items: [{ meta: { id: 'someone.dice', type: 'plugin', name: '掷骰', version: '1.0.0', rating: 'all', summary: '掷个骰子。', fileName: 'someone.dice-1.0.0.json' }, bytes: Buffer.from(JSON.stringify(DICE)), previews }], privateKeyPem: KEYS.privateKeyPem })
  const server = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-previews-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${server.address().port}` }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : null }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  return { root, call }
}

test('the limit is one number: the source, the page and the app keep 12', async t => {
  assert.equal(MAX_PREVIEWS, 12)
  const page = await readFile(new URL('../web/workshop-pictures.js', import.meta.url), 'utf8')
  assert.equal(Number(/MAX_PREVIEWS = (\d+)/.exec(page)[1]), MAX_PREVIEWS)
  const { call } = await world(t, Array.from({ length: 14 }, (_, i) => ({ name: `dice-${i + 1}.png`, bytes: numbered(i) })))
  const item = (await call('/api/workshop/catalog')).body.items.find(one => one.id === 'someone.dice')
  assert.equal(item.previews.length, 12)
})

test('an item\'s page: every preview there, each opening large, turned with the buttons and the arrow keys, closed with Escape (in a browser)', { skip: noBrowser, timeout: 240000 }, async t => {
  const { root } = await world(t, Array.from({ length: 9 }, (_, i) => ({ name: `dice-${i + 1}.png`, bytes: numbered(i) })))
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.click('#workshop-open')
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-tile')].find(one => one.textContent.includes('掷骰'))")
  await page.until("document.querySelectorAll('.workshop-dialog[open] .ws-detail .ws-preview-open img').length === 9")
  const at = () => page.evaluate("(d => d && { count: d.querySelector('.ws-pictures-count').textContent, src: decodeURIComponent(d.querySelector('img').src) })(document.querySelector('dialog.ws-pictures[open]'))")
  // A real press: a window a script opens shares its Escape with the one under it (Chrome's close watchers).
  const spot = await page.once("document.querySelectorAll('.workshop-dialog[open] .ws-preview-open img')[1].naturalWidth", "(box => ({ x: box.left + box.width / 2, y: box.top + box.height / 2 }))(document.querySelectorAll('.workshop-dialog[open] .ws-preview-open')[1].getBoundingClientRect())")
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 })
  await page.until("document.querySelector('dialog.ws-pictures[open] img')?.naturalWidth")
  const second = await at()
  assert.equal(second.count, '2 / 9')
  await page.click('.ws-pictures .next')
  assert.equal((await at()).count, '3 / 9')
  assert.notEqual((await at()).src, second.src)
  const press = key => page.evaluate(`document.querySelector('dialog.ws-pictures').dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true }))`)
  for (const key of ['ArrowLeft', 'ArrowLeft', 'ArrowLeft']) await press(key)
  assert.equal((await at()).count, '9 / 9', 'round from the first to the last')
  // A real Escape: the pictures close, the workshop under them stays.
  for (const type of ['keyDown', 'keyUp']) await page.cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await page.until("!document.querySelector('dialog.ws-pictures')")
  assert.equal(await page.evaluate("Boolean(document.querySelector('.workshop-dialog[open] .ws-detail'))"), true)
})

test('发布更新: several picked at once, right on the page: too many left out, one over 2 MB made to fit, ordered, and sent (in a browser)', { skip: noBrowser, timeout: 240000 }, async t => {
  const { root, call } = await world(t, [])
  const plugin = (await call('/api/plugins/import', { method: 'POST', body: { filename: 'dice.json', data: Buffer.from(JSON.stringify(DICE)).toString('base64') } })).body
  assert.equal((await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: plugin.id, info: INFO, pledge: { ownWork: true }, handle: 'someone', previews: [`data:image/png;base64,${numbered(0).toString('base64')}`] } })).status, 200)
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.click('#workshop-open')
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-submissions li[data-item=\"someone.dice\"] button')].find(b => b.textContent === '发布新版本')")
  await page.until("document.querySelector('dialog.ws-publish[open] .ws-update .ws-preview-add input')")
  // What is typed stays while pictures come and go beside it.
  await page.evaluate("(one => { one.value = '加了图'; one.dispatchEvent(new Event('input', { bubbles: true })) })(document.querySelector('.ws-update-changes'))")
  // Thirteen: the first noise at 1400×1000 (as PNG over 2 MB), the rest plain; one place is taken already.
  const big = await page.evaluate(`(async () => {
    const make = async (w, h, paint) => { const c = new OffscreenCanvas(w, h); paint(c.getContext('2d')); return c.convertToBlob({ type: 'image/png' }) }
    const noise = await make(1400, 1000, g => { const data = g.createImageData(1400, 1000); for (let at = 0; at < data.data.length; at += 65536) crypto.getRandomValues(data.data.subarray(at, Math.min(at + 65536, data.data.length))); for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255; g.putImageData(data, 0, 0) })
    const files = [new File([noise], 'noise.png', { type: 'image/png' })]
    for (let i = 1; i < 13; i++) files.push(new File([await make(640, 360, g => { g.fillStyle = 'hsl(' + i * 28 + ' 60% 55%)'; g.fillRect(0, 0, 640, 360) })], i + '.png', { type: 'image/png' }))
    const data = new DataTransfer()
    files.forEach(file => data.items.add(file))
    const input = document.querySelector('dialog.ws-publish[open] .ws-preview-add input')
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return noise.size
  })()`)
  assert.ok(big > MAX_PICTURE, `the first is over the limit: ${big}`)
  await page.until("document.querySelectorAll('dialog.ws-publish[open] .ws-preview-one').length === 12")
  assert.equal(await page.evaluate("Boolean(document.querySelector('dialog.crop-dialog[open]'))"), false, 'no crop window for each of them')
  assert.equal(await page.evaluate("Boolean(document.querySelector('dialog.ws-publish[open] .ws-preview-add'))"), false, 'full: nothing to add with')
  assert.equal(await page.evaluate("document.querySelector('.ws-update-changes').value"), '加了图')
  const sources = () => page.evaluate("[...document.querySelectorAll('dialog.ws-publish[open] .ws-preview-one img')].map(one => one.src)")
  await page.evaluate("document.querySelector('dialog.ws-publish[open] .ws-pictures-block').scrollIntoView({ block: 'center' })")
  await shot(page, 'publish')
  const before = await sources()
  await page.clickWhen("document.querySelectorAll('dialog.ws-publish[open] .ws-preview-one')[1].querySelector('.ws-preview-move')")
  const after = await sources()
  assert.deepEqual(after.slice(0, 3), [before[1], before[0], before[2]])
  // The third cropped on its own: its frame made smaller, the others as they were.
  await page.clickWhen("document.querySelectorAll('dialog.ws-publish[open] .ws-preview-one')[2].querySelector('.ws-preview-crop')")
  await page.until("(stage => { if (!stage?.dataset.rect) return false; for (let i = 0; i < 5; i++) stage.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); return true })(document.querySelector('dialog.crop-dialog[open] .crop-stage'))")
  await page.click('dialog.crop-dialog[open] .crop-ok')
  await page.until(`document.querySelectorAll('dialog.ws-publish[open] .ws-preview-one img')[2].src !== ${JSON.stringify(after[2])}`)
  const cropped = await sources()
  assert.deepEqual(cropped.filter((_, i) => i !== 2), after.filter((_, i) => i !== 2))

  await page.evaluate(`(() => {
    const real = window.fetch
    window.fetch = (url, options) => { if (String(url).includes('/api/workshop/publish/export')) window.__sent = JSON.parse(options.body); return real(url, options) }
    document.querySelectorAll('dialog.ws-publish[open] .ws-pledge input').forEach(box => { if (!box.checked) box.click() })
    const handle = [...document.querySelectorAll('dialog.ws-publish[open] input')].find(one => one.placeholder === '作者短名')
    if (handle && !handle.value) { handle.value = 'someone'; handle.dispatchEvent(new Event('input', { bubbles: true })) }
  })()`)
  await page.click('dialog.ws-publish[open] .ws-export-file')
  const sent = JSON.parse(await page.until('window.__sent && JSON.stringify(window.__sent.previews)'))
  assert.deepEqual(sent, cropped)
  for (const one of sent) assert.ok(Buffer.from(one.split(',')[1], 'base64').length <= MAX_PICTURE)
  // Kept as the last version's, all of them, for the next one.
  let prep
  for (const end = Date.now() + 20000; Date.now() < end; await new Promise(resolve => setTimeout(resolve, 100))) {
    prep = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: plugin.id } })).body
    if (prep.lastPictures?.previews.length === 12) break
  }
  assert.deepEqual(prep.lastPictures.previews, sent)
})

// To be looked at: SCREENSHOTS=<folder>, with the app's own screenshots as the pictures.
test('what it looks like', { skip: noBrowser || (!process.env.SCREENSHOTS && 'SCREENSHOTS not set'), timeout: 240000 }, async t => {
  const folder = new URL('../docs/screenshots/', import.meta.url)
  const names = (await readdir(folder)).filter(name => /\.(webp|png|jpg)$/.test(name))
  const previews = []
  for (const name of names) {
    const bytes = await readFile(new URL(name, folder))
    if (bytes.length <= MAX_PICTURE && previews.length < 9) previews.push({ name, bytes })
  }
  const { root } = await world(t, previews)
  for (const [kind, size] of [['desktop', { width: 1200, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
    const page = await openPage(`${root}/?mute`, size)
    t.after(() => page.close())
    await page.resize(size.width, size.height)
    await page.until("document.querySelector('#workshop-open')")
    await page.click('#workshop-open')
    await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-tile')].find(one => one.textContent.includes('掷骰'))")
    await page.until("[...document.querySelectorAll('.workshop-dialog[open] .ws-preview-open img')].slice(0, 2).every(one => one.naturalWidth) && document.querySelectorAll('.ws-preview-open').length > 1")
    await shot(page, `detail-${kind}`)
    await page.click('.workshop-dialog[open] .ws-preview-open')
    await page.until("document.querySelector('dialog.ws-pictures[open] img')?.naturalWidth")
    await shot(page, `large-${kind}`)
    await page.close()
  }
})
