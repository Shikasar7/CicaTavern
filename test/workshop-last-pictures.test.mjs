// A new version's pictures (the user, 2026-12-08: a new version without its thumbnail chosen again had none): the last
// one's thumbnail and previews start it (沿用上一版), kept here by item after each 投稿 or 投稿文件, or, kept nowhere
// here, as a source read here has them cached (no connection); changed, the new ones go; taken away, none.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
// Two pictures told apart by their bytes: the thumbnail and a preview of version 1.0.0.
const THUMB = `data:image/png;base64,${PNG.toString('base64')}`
const PREVIEW = `data:image/png;base64,${writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '预览', description: '', first_mes: '', extensions: {} } }).toString('base64')}`
const INFO = { slug: 'dice', name: '掷骰', summary: '掷个骰子。', description: '', version: '1.0.0', rating: '15', zone: 'sfw', ratingWhy: [], tags: ['工具'], language: 'zh', terms: { repost: false, remix: true, credit: true, source: '原创' } }
const DICE = { format: PLUGIN_FORMAT, version: 1, name: '掷骰', about: '', scripts: [{ type: 'script', enabled: true, name: 'roll', id: 'roll', content: '1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} }

async function world(t, { sourceItems = [] } = {}) {
  const files = buildSource({ items: sourceItems, privateKeyPem: KEYS.privateKeyPem })
  const server = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-pictures-'))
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
  const plugin = (await call('/api/plugins/import', { method: 'POST', body: { filename: 'dice.json', data: Buffer.from(JSON.stringify(DICE)).toString('base64') } })).body
  return { root, dataRoot, call, plugin }
}

test('kept by item after an export; the next version\'s publishing starts with them; kept nowhere here, a source\'s cached ones (no connection)', async t => {
  // The source lists someone.dice with a thumbnail and a preview (as if another device had published it).
  const { call, plugin, dataRoot } = await world(t, { sourceItems: [{ meta: { id: 'someone.dice', type: 'plugin', name: '掷骰', version: '1.0.0', rating: 'all', fileName: 'someone.dice-1.0.0.json' }, bytes: Buffer.from(JSON.stringify(DICE)), thumb: { name: 'dice.png', bytes: PNG }, previews: [{ name: 'dice-1.png', bytes: Buffer.from(PREVIEW.split(',')[1], 'base64') }] }] })
  const made = await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: plugin.id, info: INFO, pledge: { ownWork: true }, handle: 'someone', thumb: THUMB, previews: [PREVIEW] } })
  assert.equal(made.status, 200, JSON.stringify(made.body))
  let prep = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: plugin.id } })).body
  assert.deepEqual(prep.lastPictures, { thumb: THUMB, previews: [PREVIEW], from: 'here' })

  // Kept nowhere here (published before they were kept): what the source has cached, once its picture was seen.
  await rm(path.join(dataRoot, 'workshop', 'pictures'), { recursive: true, force: true })
  prep = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: plugin.id } })).body
  assert.equal(prep.lastPictures, null, 'not cached yet: nothing fetched for it')
  const item = (await call('/api/workshop/catalog')).body.items.find(one => one.id === 'someone.dice')
  for (const relative of [item.thumb, ...item.previews]) assert.equal((await call(`/api/workshop/picture?source=${OFFICIAL.id}&path=${encodeURIComponent(relative)}`)).status, 200)
  prep = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: plugin.id } })).body
  assert.deepEqual(prep.lastPictures, { thumb: THUMB, previews: [PREVIEW], from: 'source' })
})

test('a plugin\'s next version: not chosen again, the last ones go; changed, the new one; taken away, none (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 240000 }, async t => {
  const { root, call, plugin } = await world(t)
  assert.equal((await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: plugin.id, info: INFO, pledge: { ownWork: true }, handle: 'someone', thumb: THUMB, previews: [PREVIEW] } })).status, 200)

  // 我的发布 → 投过的作品 → 发布新版本, to 填信息; `change` does something to the pictures there; on to 提交 and
  // 导出投稿文件: what the export was sent with.
  const nextVersion = async change => {
    const page = await openPage(`${root}/?mute`)
    t.after(() => page.close())
    await page.click('#workshop-open')
    await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
    await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-submissions li[data-item=\"someone.dice\"] button')].find(b => b.textContent === '发布新版本')")
    await page.until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '填信息') || ((b => b && !b.disabled && (b.click(), false))(document.querySelector('dialog.ws-publish[open] .ws-actions .btn.primary')))")
    const shown = await page.once(
      "document.querySelector('dialog.ws-publish[open] .ws-thumb img')",
      "{ thumb: document.querySelector('dialog.ws-publish[open] .ws-thumb img').src, previews: [...document.querySelectorAll('dialog.ws-publish[open] .ws-previews img')].map(img => img.src), reused: [...document.querySelectorAll('dialog.ws-publish[open] .ws-reused, dialog.ws-publish[open] .ws-previews-reused')].map(n => n.textContent), rating: document.querySelector('dialog.ws-publish[open] input[name=rating]:checked')?.value ?? null, zone: document.querySelector('dialog.ws-publish[open] input[name=zone]:checked')?.value ?? null }",
    )
    await change(page)
    // To 提交: 分级 and 分区 picked on 填信息, 声明 ticked, 下一步 until 提交 is there.
    await page.until(`(() => {
      const d = document.querySelector('dialog.ws-publish[open]')
      const title = [...d.querySelectorAll('h2')].map(h => h.textContent).join()
      if (title.includes('提交')) return true
      // Picked only where nothing is (the last version's are, and stay).
      if (title.includes('填信息')) for (const [name, value] of [['rating', 'all'], ['zone', 'sfw']]) { if (!d.querySelector('input[name=' + name + ']:checked')) d.querySelector('input[name=' + name + '][value=' + value + ']')?.click() }
      if (title.includes('声明')) d.querySelectorAll('.ws-block input[type=checkbox]').forEach(box => { if (!box.checked) box.click() })
      const next = d.querySelector('.ws-actions .btn.primary')
      if (next && !next.disabled) next.click()
      return false
    })()`)
    // What 导出投稿文件 sends, caught on its way.
    await page.evaluate(`(() => {
      const real = window.fetch
      window.fetch = (url, options) => { if (String(url).includes('/api/workshop/publish/export')) window.__exportBody = JSON.parse(options.body); return real(url, options) }
      const handle = [...document.querySelectorAll('dialog.ws-publish[open] input')].find(one => one.placeholder === '作者短名')
      if (handle && !handle.value) { handle.value = 'someone'; handle.dispatchEvent(new Event('input', { bubbles: true })) }
    })()`)
    await page.click('dialog.ws-publish[open] .ws-export-file')
    const sent = await page.until('window.__exportBody && JSON.stringify({ version: window.__exportBody.info.version, rating: window.__exportBody.info.rating, zone: window.__exportBody.info.zone, thumb: window.__exportBody.thumb, previews: window.__exportBody.previews })').then(JSON.parse)
    await page.close()
    return { shown, sent }
  }

  // Not chosen again: the last ones, said to be.
  const kept = await nextVersion(async () => {})
  // The last version's 分级 and 分区 picked too (the design session, 2026-12-08), and sent as they were.
  assert.deepEqual(kept.shown, { thumb: THUMB, previews: [PREVIEW], reused: ['沿用上一版', '预览图沿用上一版'], rating: '15', zone: 'sfw' })
  assert.deepEqual(kept.sent, { version: '1.0.1', rating: '15', zone: 'sfw', thumb: THUMB, previews: [PREVIEW] })

  // Changed: a new thumbnail (a picture through the crop window, left as it is), the new one goes.
  const changed = await nextVersion(async page => {
    await page.evaluate(`(async () => {
      const c = new OffscreenCanvas(800, 600)
      const g = c.getContext('2d')
      g.fillStyle = '#3366ff'
      g.fillRect(0, 0, 800, 600)
      const input = [...document.querySelectorAll('dialog.ws-publish[open] input[type=file]')].find(one => !one.multiple)
      const data = new DataTransfer()
      data.items.add(new File([await c.convertToBlob({ type: 'image/png' })], 'blue.png', { type: 'image/png' }))
      input.files = data.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })()`)
    await page.clickWhen("document.querySelector('dialog.crop-dialog[open] .crop-ok')")
    await page.until(`(document.querySelector('dialog.ws-publish[open] .ws-thumb img')?.src ?? ${JSON.stringify(THUMB)}) !== ${JSON.stringify(THUMB)} && !document.querySelector('dialog.ws-publish[open] .ws-reused')`)
  })
  assert.equal(changed.sent.version, '1.0.2')
  assert.match(changed.sent.thumb, /^data:image\/(webp|png);base64,/)
  assert.notEqual(changed.sent.thumb, THUMB, 'the new thumbnail')
  assert.deepEqual(changed.sent.previews, [PREVIEW], 'the previews not touched: the last ones')

  // The thumbnail of a new version: changed only (sent without one, the review keeps the last one's: the design session,
  // 2026-12-08), and the page says so. The previews: taken away one by one; all gone, it says the last ones stay online.
  let hints
  const gone = await nextVersion(async page => {
    hints = await page.once("document.querySelector('dialog.ws-publish[open] .ws-thumb img')", "{ drop: Boolean(document.querySelector('dialog.ws-publish[open] .ws-thumb-drop')), kept: document.querySelector('dialog.ws-publish[open] .ws-thumb-kept')?.textContent ?? null }")
    await page.until("!document.querySelector('dialog.ws-publish[open] .ws-preview-drop') || ((b => b && (b.click(), false))(document.querySelector('dialog.ws-publish[open] .ws-preview-drop')))")
    hints.previews = await page.once("document.querySelector('dialog.ws-publish[open] .ws-previews-kept')", "document.querySelector('dialog.ws-publish[open] .ws-previews-kept').textContent")
  })
  assert.deepEqual(hints, { drop: false, kept: '线上会一直有缩略图：要换就选新的', previews: '一张都不留的话，线上会继续用上一版的预览图；要换就放新的' })
  assert.equal(gone.shown.reused.length, 2, 'the last ones were there')
  assert.equal(gone.sent.thumb, changed.sent.thumb, 'the thumbnail stays the last one')
  assert.deepEqual([gone.sent.version, gone.sent.rating, gone.sent.zone, gone.sent.previews], ['1.0.3', '15', 'sfw', []])
})
