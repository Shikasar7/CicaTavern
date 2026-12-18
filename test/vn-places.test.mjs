// 一键画地点 (视觉小说 → 场景): the places of a card's story (server/places.mjs, POST /api/cards/:id/scenes/draft) — the
// worldbook's <place name="…"> entries as written, then the helper's from the card, lore and the chat, the ones with a
// picture left out — and in a real browser (skipped where there is no Chrome or Edge) the list ticked, renamed and
// added to, then drawn; 一键画人物 and 一键备齐 beside it on the 立绘 page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { MAX_PLACES, mergePlaces, parsePlaceDraft, placeDraftRequest, placesInBooks } from '../server/places.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const BOOK = { entries: [
  { keys: ['茶馆'], content: '<place name="旧城茶馆二楼">临窗的雅座，挂着竹帘。</place>', enabled: true },
  { keys: ['门厅'], content: '<place name="十二楼门厅">老式信箱，水磨石地面。</place>', enabled: true },
  { keys: ['旧'], content: '<place name="废弃的井">不用了</place>', enabled: false },
] }
const HELPER = [
  { name: '旧城茶馆二楼', note: '重复的', source: 'book' },
  { name: '十二楼天台', note: '夜风、晾衣绳', source: 'chat' },
  { name: '楼下小卖部', note: '昏黄灯泡', source: 'card' },
  { name: '三楼走廊', note: '声控灯', source: 'nowhere' },
]

test('the worldbook\'s places as written, enabled entries only, the text without its tags', () => {
  assert.deepEqual(placesInBooks([BOOK]), [
    { name: '旧城茶馆二楼', note: '临窗的雅座，挂着竹帘。', source: 'book' },
    { name: '十二楼门厅', note: '老式信箱，水磨石地面。', source: 'book' },
  ])
  assert.deepEqual(placesInBooks([{ entries: [{ content: '没有地点标记的条目' }] }, null]), [])
})

test('the helper\'s answer read leniently; asked to leave out what is listed already', () => {
  assert.deepEqual(parsePlaceDraft(`<think>想想</think>好的：\n${JSON.stringify(HELPER)}`).map(item => [item.name, item.source]), [['旧城茶馆二楼', 'book'], ['十二楼天台', 'chat'], ['楼下小卖部', 'card'], ['三楼走廊', 'card']])
  assert.deepEqual(parsePlaceDraft('["后山", {"name": ""}, 3]'), [{ name: '后山', note: '', source: 'card' }])
  assert.deepEqual(parsePlaceDraft('不是列表'), [])
  const asked = placeDraftRequest('<description>x</description>', '<reply>y</reply>', ['旧城茶馆二楼']).messages[0].content
  assert.match(asked, /Leave out these, already listed: 旧城茶馆二楼/)
  assert.match(asked, /<recent_turns>/)
})

test('put together: no repeats, those with a picture left out and counted, at most MAX_PLACES', () => {
  const scenes = [{ name: '十二楼天台', aliases: [], file: 'a.png' }, { name: '楼下小卖部', aliases: [], file: '' }]
  const { places, had } = mergePlaces([placesInBooks([BOOK]), parsePlaceDraft(JSON.stringify(HELPER))], scenes)
  assert.deepEqual(places.map(item => item.name), ['旧城茶馆二楼', '十二楼门厅', '楼下小卖部', '三楼走廊'])
  assert.equal(had, 1)
  assert.equal(mergePlaces([Array.from({ length: 30 }, (_, i) => ({ name: `地点${i}` }))]).places.length, MAX_PLACES)
})

/** A tavern whose helper lists HELPER (or fails) and whose images API draws a white picture. */
async function tavern(t, { helperFails = false, listed = null, pictureMs = 300 } = {}) {
  const asked = []
  const sizes = []
  const fake = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    if (req.url.endsWith('/chat/completions')) {
      asked.push(raw)
      // `listed`: the list is not given before this is done (a helper that takes its time).
      if (raw.includes('background painter')) await listed
      if (helperFails && raw.includes('background painter')) {
        res.writeHead(500, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ error: { message: 'helper down' } }))
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      const content = raw.includes('background painter') ? JSON.stringify(HELPER) : 'an empty room'
      return res.end(JSON.stringify({ model: 'helper', choices: [{ message: { content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
    }
    sizes.push(JSON.parse(raw).size)
    res.writeHead(200, { 'content-type': 'application/json' })
    await new Promise(resolve => setTimeout(resolve, pictureMs))
    res.end(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }))
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'vn-places-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    fake.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-places', models: ['helper'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, media: cleanMedia({ helperModel: `${provider.id}/helper`, imageProvider: provider.id, imageModel: 'img' }) })
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '十二楼', description: '一座楼', first_mes: '“你来了。”林一说。', extensions: {}, character_book: BOOK } }).toString('base64') } })).body
  await call(`/api/cards/${card.id}/media`, { method: 'PUT', body: { roster: [{ name: '林一', kind: 'girl', looks: 'black hair' }] } })
  const row = (mes, user) => ({ name: user ? '小舟' : '十二楼', is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
  const rows = [{ user_name: '小舟', character_name: '十二楼', create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('“你来了。”林一说。', false), row('上天台看看。', true), row('天台上风很大。', false)]
  const chat = (await call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, filename: '十二楼夜话.jsonl', text: rows.map(one => JSON.stringify(one)).join('\n') } })).body
  return { root, call, card, chat, asked, sizes }
}

test('POST /scenes/draft: the worldbook\'s first, then the helper\'s from the card, lore and chat; pictured left out', async t => {
  const { call, card, chat, asked } = await tavern(t)
  await call(`/api/cards/${card.id}/scenes`, { method: 'POST', body: { name: '十二楼天台', image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const { status, body } = await call(`/api/cards/${card.id}/scenes/draft`, { method: 'POST', body: { chatId: chat.id } })
  assert.equal(status, 200)
  assert.deepEqual(body.places.map(item => [item.name, item.source]), [['旧城茶馆二楼', 'book'], ['十二楼门厅', 'book'], ['楼下小卖部', 'card'], ['三楼走廊', 'card']])
  assert.equal(body.had, 1)
  assert.equal(body.error, '')
  const sent = asked.find(raw => raw.includes('background painter'))
  assert.match(sent, /天台上风很大/, 'the chat\'s turns read')
  assert.match(sent, /Leave out these, already listed: 旧城茶馆二楼、十二楼门厅/)
  // Another card's chat: refused.
  const other = (await call('/api/cards/import', { method: 'POST', body: { filename: 'y.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '别的', description: 'x', first_mes: 'x', extensions: {} } }).toString('base64') } })).body
  assert.equal((await call(`/api/cards/${other.id}/scenes/draft`, { method: 'POST', body: { chatId: chat.id } })).status, 400)
})

test('POST /scenes/draft: a helper that fails leaves the worldbook\'s places, saying why', async t => {
  const { call, card } = await tavern(t, { helperFails: true })
  const { status, body } = await call(`/api/cards/${card.id}/scenes/draft`, { method: 'POST', body: {} })
  assert.equal(status, 200)
  assert.deepEqual(body.places.map(item => item.name), ['旧城茶馆二楼', '十二楼门厅'])
  assert.ok(body.error, 'why the helper gave nothing')
})

test('一键画地点 on a phone: listed, ticked, renamed, added to, then drawn under the names given (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, card } = await tavern(t)
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('十二楼夜话'))`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || '').startsWith('视觉小说模式：'))`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '先不开' && b.offsetParent)`, 8000).catch(() => {})
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
  // 立绘: 一键画人物 and 一键备齐 side by side.
  assert.deepEqual(await page.once(`[...document.querySelectorAll('.vn-library[open] .vn-library-head .row > button')].length`, `[...document.querySelectorAll('.vn-library-head .row')].map(row => [...row.querySelectorAll(':scope > button')].map(b => b.textContent)).find(names => names.length).slice(0, 2)`), ['一键画人物', '一键备齐'])
  await page.clickWhen(`[...document.querySelectorAll('.vn-library-tabs button')].find(b => b.textContent === '场景')`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-library button')].find(b => b.textContent === '一键画地点')`)
  const listed = await page.once(`document.querySelectorAll('dialog.vn-place-pick .vn-place-row').length >= 5`, `({ rows: [...document.querySelectorAll('dialog.vn-place-pick .vn-place-row')].map(r => [r.querySelector('.vn-place-name').value, r.querySelector('.vn-progress-kind').textContent, r.querySelector('input[type=checkbox]').checked]), go: document.querySelector('dialog.vn-place-pick .row.end .btn.primary').disabled, wide: document.querySelector('dialog.vn-place-pick').getBoundingClientRect().right <= innerWidth })`)
  assert.deepEqual(listed.rows, [['旧城茶馆二楼', '世界书', false], ['十二楼门厅', '世界书', false], ['十二楼天台', '对话', false], ['楼下小卖部', '卡', false], ['三楼走廊', '卡', false]])
  assert.equal(listed.go, true, 'nothing ticked, nothing to draw')
  assert.ok(listed.wide, 'fits the phone')
  // Two ticked, one renamed, one added; the drawing method's 下一步 and the count confirmed.
  const go = await page.evaluate(`(() => {
    const rows = [...document.querySelectorAll('dialog.vn-place-pick .vn-place-row')]
    rows[2].querySelector('input[type=checkbox]').click()
    rows[3].querySelector('input[type=checkbox]').click()
    const name = rows[3].querySelector('.vn-place-name')
    name.value = '楼下的小卖部'
    name.dispatchEvent(new Event('input'))
    const add = document.querySelector('dialog.vn-place-pick .vn-place-add input')
    add.value = '后山竹林'
    add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    window.asked = []
    window.confirm = text => (window.asked.push(text), true)
    return document.querySelector('dialog.vn-place-pick .row.end .btn.primary').textContent
  })()`)
  assert.equal(go, '画选中的 3 张')
  await page.click('dialog.vn-place-pick .row.end .btn.primary')
  await page.clickWhen(`[...[...document.querySelectorAll('dialog[open]')].pop().querySelectorAll('button')].find(b => b.textContent.trim() === '下一步')`)
  assert.match((await page.once(`window.asked.length`, `window.asked`))[0], /画 3 张场景：一张一张来.*每张都会计费/)
  const names = async () => (await call(`/api/cards/${card.id}/scenes`)).body.scenes.filter(scene => scene.file).map(scene => scene.name).sort()
  for (let i = 0; i < 120 && (await names()).length < 3; i++) await new Promise(resolve => setTimeout(resolve, 250))
  assert.deepEqual(await names(), ['十二楼天台', '后山竹林', '楼下的小卖部'].sort())
  // Renamed before drawing: the name it was listed under kept with it, so it is not offered again; one added by
  // hand has no other name.
  const kept = (await call(`/api/cards/${card.id}/scenes`)).body.scenes
  assert.deepEqual(kept.find(scene => scene.name === '楼下的小卖部').aliases, ['楼下小卖部'])
  assert.deepEqual(kept.find(scene => scene.name === '后山竹林').aliases, [])
  const again = (await call(`/api/cards/${card.id}/scenes/draft`, { method: 'POST', body: {} })).body
  assert.deepEqual(again.places.map(item => item.name), ['旧城茶馆二楼', '十二楼门厅', '三楼走廊'])
  assert.equal(again.had, 2)
})

test('a place drawn under a new name: the old one kept as another name, its worldbook text found by it', async t => {
  const { call, card, asked } = await tavern(t)
  const { status, body } = await call(`/api/cards/${card.id}/scenes/draw`, { method: 'POST', body: { place: '茶馆楼上', aliases: ['旧城茶馆二楼', 42] } })
  assert.equal(status, 200)
  assert.deepEqual([body.scene.name, body.scene.aliases], ['茶馆楼上', ['旧城茶馆二楼']])
  assert.ok(asked.some(raw => raw.includes('临窗的雅座')), 'the worldbook words for it, found by the old name, given to the prompt writer')
  // Drawn again: names as they were.
  const again = (await call(`/api/cards/${card.id}/scenes/draw`, { method: 'POST', body: { sceneId: body.scene.id, aliases: ['别的'] } })).body
  assert.deepEqual(again.scene.aliases, ['旧城茶馆二楼'])
})

test('背景画成 changed while pictures wait: those still waiting are drawn the new way; an upright one is shown upright in the list (用户 2026-12-10, in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, call, card, sizes } = await tavern(t, { pictureMs: 2500 })
  for (const name of ['甲', '乙', '丙']) await call(`/api/cards/${card.id}/scenes`, { method: 'POST', body: { name, image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  const tall = await page.evaluate(`(() => { const c = document.createElement('canvas'); c.width = 40; c.height = 60; c.getContext('2d').fillRect(0, 0, 40, 60); return c.toDataURL('image/png') })()`)
  await call(`/api/cards/${card.id}/scenes`, { method: 'POST', body: { name: '竖的', image: tall } })
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('十二楼夜话'))`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || '').startsWith('视觉小说模式：'))`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '先不开' && b.offsetParent)`, 8000).catch(() => {})
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-library-tabs button')].find(b => b.textContent === '场景')`)
  await page.until(`[...document.querySelectorAll('.vn-library-item')].find(f => f.textContent.includes('竖的'))?.querySelector('img.tall')`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-library .seg button')].find(b => b.textContent === '横版')`)
  sizes.length = 0
  for (const name of ['甲', '乙', '丙']) await page.clickWhen(`[...[...document.querySelectorAll('.vn-library-item')].find(f => f.querySelector('b')?.textContent === '${name}').querySelectorAll('button')].find(b => b.textContent === '重画')`)
  for (let i = 0; i < 100 && !sizes.length; i++) await new Promise(resolve => setTimeout(resolve, 50))
  await page.clickWhen(`[...document.querySelectorAll('.vn-library .seg button')].find(b => b.textContent === '竖版')`)
  for (let i = 0; i < 100 && sizes.length < 3; i++) await new Promise(resolve => setTimeout(resolve, 200))
  assert.deepEqual(sizes, ['1536x1024', '1024x1536', '1024x1536'])
})

test('一键画地点: a place added while the list is being made stays on it, and is what is drawn (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  let give
  const { root, call, card } = await tavern(t, { listed: new Promise(resolve => { give = resolve }) })
  t.after(() => give())
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('十二楼夜话'))`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || '').startsWith('视觉小说模式：'))`)
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '先不开' && b.offsetParent)`, 8000).catch(() => {})
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-library-tabs button')].find(b => b.textContent === '场景')`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-library button')].find(b => b.textContent === '一键画地点')`)
  await page.until(`document.querySelector('dialog.vn-place-pick[open]')`)
  // One of the player's own, and one the list will have too.
  const look = `({ rows: [...document.querySelectorAll('.vn-place-row')].map(r => [r.querySelector('.vn-place-name').value, r.querySelector('input[type=checkbox]').checked]), waiting: Boolean(document.querySelector('.vn-place-list .vn-library-spin')), go: document.querySelector('dialog.vn-place-pick .btn.primary').textContent })`
  const before = await page.evaluate(`(() => {
    const add = document.querySelector('dialog.vn-place-pick .vn-place-add input')
    for (const name of ['后山竹林', '三楼走廊']) {
      add.value = name
      add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    }
    return ${look}
  })()`)
  assert.deepEqual(before, { rows: [['后山竹林', true], ['三楼走廊', true]], waiting: true, go: '画选中的 2 张' })
  give()
  const after = await page.once(`[...document.querySelectorAll('.vn-place-name')].some(input => input.value === '旧城茶馆二楼')`, look)
  assert.deepEqual(after, { rows: [['旧城茶馆二楼', false], ['十二楼门厅', false], ['十二楼天台', false], ['楼下小卖部', false], ['后山竹林', true], ['三楼走廊', true]], waiting: false, go: '画选中的 2 张' })
  // One unticked again: only the other is drawn.
  await page.evaluate(`window.confirm = () => true; [...document.querySelectorAll('.vn-place-row')].at(-1).querySelector('input[type=checkbox]').click()`)
  await page.click('dialog.vn-place-pick .row.end .btn.primary')
  await page.clickWhen(`[...[...document.querySelectorAll('dialog[open]')].pop().querySelectorAll('button')].find(b => b.textContent.trim() === '下一步')`)
  const names = async () => (await call(`/api/cards/${card.id}/scenes`)).body.scenes.filter(scene => scene.file).map(scene => scene.name)
  for (let i = 0; i < 120 && !(await names()).length; i++) await new Promise(resolve => setTimeout(resolve, 250))
  assert.deepEqual(await names(), ['后山竹林'])
})
