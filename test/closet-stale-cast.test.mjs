// The cast as a page read it a while ago (web/media.js, web/media-roster.js), in a real browser (skipped where there is no
// Chrome or Edge): an outfit put in the 衣柜 since, on a phone or in another tab, is still there with its picture after
// someone's volume is changed in the 朗读 menu, or the 角色名册 form is saved.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const options = { skip: !browserPath() && 'no Chrome or Edge here', timeout: 120000 }

/** The page on a card in the visual novel, its cast read; then 泳装 is put in 念念's 衣柜 from somewhere else. */
async function tavern(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'closet-stale-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const value = await res.json()
    assert.ok(res.ok, `${method} ${pathname}: ${JSON.stringify(value)}`)
    return value
  }
  await app.store.saveSettings({ privacyNotice: 1, webFonts: false })
  const data = { name: '雨巷', description: '一条巷子。', first_mes: '【念念|平静】「一」' }
  const card = await call('/api/cards/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data })).toString('base64') })
  const at = `/api/cards/${card.id}`
  await call(`${at}/media`, 'PUT', { roster: [{ id: 'nian01', name: '念念', looks: 'black hair', wardrobe: [{ id: 'sleep1', name: '睡衣', tags: 'pajamas' }] }, { id: 'zhou01', name: '老周', kind: 'boy' }] })
  await call('/api/chats', 'POST', { cardId: card.id })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const kept = { vnMode: [card.id], vnRulesOffer: { never: true }, vnPresetOffer: 'never', vnTried: true, vnPrefs: { speed: 'instant', newScene: 'off', newSprite: 'off', image: false, read: false } }
  await page.evaluate(`window.__before = true; for (const [k, v] of Object.entries(${JSON.stringify(kept)})) localStorage.setItem('cicatavern.' + k, JSON.stringify(v)); location.reload()`)
  await page.clickWhen(`!window.__before && document.documentElement.dataset.edition && [...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('雨巷'))`)
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text:not(.vn-ruler) p')`)
  const cast = async () => (await call(`${at}/media`)).roster
  const since = async () => {
    const { outfitId } = await call(`${at}/closet/nian01/outfits`, 'POST', { name: '泳装', image: PNG })
    return outfitId
  }
  const there = async outfitId => {
    const [her] = await cast()
    assert.deepEqual(her.wardrobe.map(item => item.name), ['睡衣', '泳装'])
    assert.ok((await call(`${at}/sprites`)).outfits.nian01[outfitId])
  }
  const until = async (what, ms = 15000) => {
    const end = Date.now() + ms
    while (!(await what())) {
      assert.ok(Date.now() < end, 'saved in time')
      await new Promise(resolve => setTimeout(resolve, 60))
    }
  }
  return { page, card, cast, since, there, until }
}

test('朗读 menu: two people\'s volumes changed one right after the other, in a cast that has changed since', options, async t => {
  const { page, cast, since, there, until } = await tavern(t)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('朗读设置：'))`)
  await page.until(`document.querySelector('input[name="castVolume:zhou01"]')`)
  const outfitId = await since()
  await page.evaluate(`for (const [id, volume] of [['nian01', 80], ['zhou01', 60]]) {
    const range = document.querySelector('input[name="castVolume:' + id + '"]')
    range.value = volume
    range.dispatchEvent(new Event('change', { bubbles: true }))
  }`)
  await until(async () => (await cast())[1].volume === 60)
  assert.equal((await cast())[0].volume, 80)
  await there(outfitId)
})

test('角色名册 form: saved, it keeps what came since; one taken out in it after a save is gone', options, async t => {
  const { page, card, cast, since, there, until } = await tavern(t)
  const open = async () => {
    await page.click(`#card-list li[data-id="${card.id}"] .item-more`)
    await page.clickWhen(`[...document.querySelectorAll('.pop-menu button')].find(b => b.textContent.includes('角色名册'))`)
    await page.until(`document.querySelector('#media-dialog[open] .roster-entry[data-id="nian01"] .outfit-row')`)
  }
  const save = () => page.clickWhen(`[...document.querySelectorAll('#media-form button')].find(b => b.textContent === '保存' && !b.disabled)`)
  const her = `document.querySelector('.roster-entry[data-id="nian01"]')`
  const type = looks => page.evaluate(`{ const box = ${her}.querySelector('[data-field="looks"]'); box.value = ${JSON.stringify(looks)}; box.dispatchEvent(new Event('input', { bubbles: true })) }`)
  await page.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`)
  await open()
  const outfitId = await since()
  await type('long black hair')
  await save()
  await until(async () => (await cast())[0].looks === 'long black hair')
  await there(outfitId)
  // The same form still open: one it had and lets go of is let go of.
  await page.evaluate(`${her}.querySelector('.outfit-row[data-id="sleep1"] .danger').click()`)
  await save()
  await until(async () => (await cast())[0].wardrobe.length === 1)
  assert.deepEqual((await cast())[0].wardrobe.map(item => item.id), [outfitId])
})
