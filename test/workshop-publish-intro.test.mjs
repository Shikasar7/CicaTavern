// 发布更新: the 简介 and 详细介绍 start as the item has them online, where a review changed them since they were filled in
// here (the user, 2026-12-28: each new version brought the old words back). What was filled in here is one press away.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { tavern } from './support/workshop-backend.mjs'

const KEYS = newKeyPair()
const FILE = Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '背包面板', about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: 'let n = 0', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: { panel: { title: '背包', html: '<main>面板</main>' } } }))
const TERMS = { repost: false, remix: true, credit: true, source: '原创' }
const MINE = { summary: '旧简介。', description: '旧介绍，第一行。\n第二行。' }
const ONLINE = { summary: '审核时改过的简介。', description: '审核时改过的介绍。' }

/** An app whose official source lists writer.bag at `version` with `words`, and a record here of 1.1.0 filled in as MINE. */
async function world(t, version, words) {
  const files = buildSource({ privateKeyPem: KEYS.privateKeyPem, items: [{ bytes: FILE, meta: { id: 'writer.bag', type: 'plugin', name: '背包面板', version, rating: 'all', tags: ['工具'], language: 'zh', terms: TERMS, author: { handle: 'writer', name: '作者' }, ...words } }] })
  const source = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  t.after(() => { source.closeAllConnections?.(); source.close() })
  const app = await tavern(t, { backendUrl: 'http://127.0.0.1:9/v1', sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${source.address().port}` }] }] })
  await app.ok('/api/workshop/refresh', { method: 'POST', body: {} })
  const mine = await app.ok('/api/plugins/import', { method: 'POST', body: { filename: 'p.json', data: FILE.toString('base64') } })
  await app.ok('/api/workshop/publish/export', { method: 'POST', body: { type: 'plugin', localId: mine.id, info: { slug: 'bag', name: '背包面板', ...MINE, version: '1.1.0', rating: 'all', zone: 'sfw', ratingWhy: [], tags: ['工具'], language: 'zh', terms: TERMS, credits: [], scriptsWhy: {}, changes: '' }, pledge: { ownWork: true }, handle: 'writer' } })
  const { before } = await app.ok('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'plugin', localId: mine.id } })
  return { app, mine, before }
}

test('the words online are given where they differ and the listed version is not older than the one filled in here', async t => {
  const same = await world(t, '1.1.0', ONLINE)
  assert.equal(same.before.online, '1.1.0', 'the source is read')
  assert.deepEqual(same.before.intro, ONLINE)
  assert.equal(same.before.info.summary, MINE.summary, 'the record here is left as it is')
  assert.deepEqual((await world(t, '1.2.0', ONLINE)).before.intro, ONLINE, 'a version handed in from another device')
  const waiting = await world(t, '1.0.0', ONLINE)
  assert.deepEqual([waiting.before.online, waiting.before.intro], ['1.0.0', null], 'the last one is not up yet: what was filled in for it is the newer')
  assert.equal((await world(t, '1.1.0', { summary: ` ${MINE.summary}`, description: MINE.description })).before.intro, null, 'the same words')
})

test('发布更新 says which words are in, and goes from one to the other with what was changed in each kept (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 120_000 }, async t => {
  const { app, mine } = await world(t, '1.1.0', ONLINE)
  const page = await openPage(`${app.root}/?mute`)
  t.after(() => page.close())
  const BOX = "document.querySelector('dialog.ws-publish[open]')"
  const NOTE = `${BOX}?.querySelector('.ws-intro-note')`
  const FIELDS = `[${BOX}.querySelector('.ws-field input[maxlength="200"]').value, ${BOX}.querySelector('.ws-field textarea[maxlength="2000"]').value]`
  await page.until("document.querySelector('#card-list')")
  await page.evaluate(`dispatchEvent(new CustomEvent('cicatavern:publish', { detail: { type: 'plugin', localId: ${JSON.stringify(mine.id)} } }))`)
  assert.match(await page.once(`${BOX}?.querySelector('.ws-update .ws-intro-note')`, `${NOTE}.textContent`), /用的是线上的.*换回我上次填的$/)
  await page.clickWhen(`${BOX}.querySelector('.ws-update-edit')`)
  assert.deepEqual(await page.once(`${BOX}.querySelector('.ws-form .ws-intro-note')`, FIELDS), [ONLINE.summary, ONLINE.description])
  await page.evaluate(`(input => { input.value = '又改了一点。'; input.dispatchEvent(new Event('input', { bubbles: true })) })(${BOX}.querySelector('.ws-field input[maxlength="200"]'))`)
  await page.clickWhen(`${NOTE}.querySelector('button')`)
  await page.until(`${NOTE}?.textContent.includes('改用线上的')`)
  assert.deepEqual(await page.evaluate(FIELDS), [MINE.summary, MINE.description])
  await page.clickWhen(`${NOTE}.querySelector('button')`)
  await page.until(`${NOTE}?.textContent.includes('换回我上次填的')`)
  assert.deepEqual(await page.evaluate(FIELDS), ['又改了一点。', ONLINE.description])
})
