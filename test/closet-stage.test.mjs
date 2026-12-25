// 自己加的表情、动作 and each outfit's own faces in the visual novel (web/vn.js, plans/85), in a real browser (skipped where
// there is no Chrome or Edge): which picture stands on the stage for a line, in each set of clothes, and that changing
// clothes never passes through the usual ones; the helper's labels and what a plugin reads; and the 立绘 page, where one is
// added, drawn, changed and taken out of a 表情包. Every picture is a figure of a colour of its own, read off the page.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { cleanMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

function png(width, height, paint) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const [size, tail] = [Buffer.alloc(4), Buffer.alloc(4)]
    size.writeUInt32BE(data.length)
    tail.writeUInt32BE(crc32(body) >>> 0)
    return Buffer.concat([size, body, tail])
  }
  const rows = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) Buffer.from(paint(x, y)).copy(rows, y * (width * 3 + 1) + 1 + x * 3)
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const COLOURS = {
  usual: [40, 80, 200], smile: [40, 160, 200], smirk: [120, 80, 200], arms: [20, 30, 90],
  gown: [200, 40, 60], gownSmile: [240, 120, 60], gownSmirk: [160, 30, 120], gownArms: [90, 10, 20],
  casual: [60, 150, 70], drawn: [150, 110, 30],
}
const figure = name => png(160, 320, (x, y) => (Math.hypot(x - 80, y - 64) < 26 || (y > 88 && Math.abs(x - 80) < 42) ? COLOURS[name] : [255, 255, 255]))
const dataUrl = name => `data:image/png;base64,${figure(name).toString('base64')}`

const skip = !browserPath() && 'no Chrome or Edge here'
const PEOPLE = [
  { name: '沈念念', kind: 'girl', looks: 'black hair', wardrobe: [{ name: '礼服', tags: 'red gown' }, { name: '便服', tags: 'green hoodie' }, { name: '泳装', tags: 'swimsuit' }] },
  { name: '顾清', kind: 'girl', looks: 'brown hair' },
]

/**
 * The page on `story` in the visual novel, at its first line. 沈念念 has 坏笑 (a 表情) and 抱臂 (a 动作) with pictures and
 * 翻白眼 without; 礼服 has a picture and three faces of its own, 便服 a picture, 泳装 nothing. `label`: what the helper
 * answers, given { smirk, arms } (their ids). `bare`: 顾清 has no 立绘. `gates`: { helper, image }, promises each answer
 * waits for.
 */
async function tavern(t, story, { prefs = {}, label = () => 'ok', size = { width: 1200, height: 860 }, bare = false, gates = {} } = {}) {
  const asked = []
  let ids = {}
  const fake = createServer(async (req, res) => {
    let body = ''
    for await (const piece of req) body += piece
    asked.push({ url: req.url, body })
    await (req.url.endsWith('/chat/completions') ? gates.helper : gates.image)
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url.endsWith('/chat/completions')) return res.end(JSON.stringify({ model: 'helper', choices: [{ message: { content: label(ids) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
    res.end(JSON.stringify({ data: [{ b64_json: figure('drawn').toString('base64') }] }))
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  let dataRoot = null
  let app = null
  let listening = null
  t.after(async () => {
    app?.network.stop()
    listening?.closeAllConnections?.()
    listening?.close()
    fake.closeAllConnections?.()
    fake.close()
    if (dataRoot) await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  dataRoot = await mkdtemp(path.join(tmpdir(), 'closet-stage-'))
  app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  listening = await app.listen({ port: 0 })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const value = await res.json()
    assert.ok(res.ok, `${method} ${pathname}: ${JSON.stringify(value)}`)
    return value
  }
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-local', models: ['helper'] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/helper`, webFonts: false, media: cleanMedia({ helperModel: `${provider.id}/helper`, imageProvider: provider.id, imageModel: 'gpt-image-1' }) })
  const data = { name: '雨巷', description: '一条巷子。', personality: '', scenario: '', mes_example: '', tags: [], creator: '', creator_notes: '', first_mes: story }
  const card = await call('/api/cards/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data })).toString('base64') })
  const { roster } = await call(`/api/cards/${card.id}/media`, 'PUT', { roster: PEOPLE })
  const [her, other] = roster
  const at = `/api/cards/${card.id}`
  const put = (where, name) => call(`${at}/sprites/${where}`, 'PUT', { image: dataUrl(name) })
  await put(her.id, 'usual')
  if (!bare) await put(other.id, 'casual')
  await put(`${her.id}/expressions/smile`, 'smile')
  const add = async (name, kind, picture) => (await call(`${at}/closet/${her.id}/moods`, 'POST', { name, kind, tags: 'smirk', ...(picture ? { image: dataUrl(picture) } : {}) })).moodId
  ids = { smirk: await add('坏笑', 'face', 'smirk'), arms: await add('抱臂', 'pose', 'arms'), eyes: await add('翻白眼', 'face') }
  const [gown, casual] = her.wardrobe
  await put(`${her.id}/outfits/${gown.id}`, 'gown')
  await put(`${her.id}/outfits/${casual.id}`, 'casual')
  await put(`${her.id}/outfits/${gown.id}/expressions/smile`, 'gownSmile')
  await put(`${her.id}/outfits/${gown.id}/expressions/${ids.smirk}`, 'gownSmirk')
  await put(`${her.id}/outfits/${gown.id}/expressions/${ids.arms}`, 'gownArms')
  await call('/api/chats', 'POST', { cardId: card.id })

  const page = await openPage(`${root}/?mute`, size)
  t.after(() => page.close())
  await page.resize(size.width, size.height)
  const kept = { vnMode: [card.id], vnRulesOffer: { never: true }, vnPresetOffer: 'never', vnTried: true, vnPrefs: { speed: 'instant', newScene: 'off', newSprite: 'off', image: false, read: false, ...prefs } }
  // Every picture put on the stage, by the colour of its figure, in the order they are shown.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', 'yes')
      for (const [k, v] of Object.entries(${JSON.stringify(kept)})) localStorage.setItem('cicatavern.' + k, JSON.stringify(v))
    }
    const COLOURS = ${JSON.stringify(COLOURS)}
    window.__colourOf = image => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 })
      const context = canvas.getContext('2d')
      context.drawImage(image, image.naturalWidth / 2, image.naturalHeight - 20, 1, 1, 0, 0, 1, 1)
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data
      return Object.keys(COLOURS).find(name => Math.abs(COLOURS[name][0] - r) + Math.abs(COLOURS[name][1] - g) + Math.abs(COLOURS[name][2] - b) < 12) ?? [r, g, b].join()
    }
    window.__shown = []
    document.addEventListener('load', event => {
      if (event.target.tagName === 'IMG' && event.target.closest('.vn-actor')) __shown.push(__colourOf(event.target))
    }, true)
  }` })
  await page.evaluate('window.__before = true; location.reload()')
  await page.clickWhen(`!window.__before && document.documentElement.dataset.edition && [...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('雨巷'))`)
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text:not(.vn-ruler) p')`)
  const key = name => page.evaluate(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '${name}', bubbles: true, cancelable: true }))`)
  // Back to the first line, its picture up.
  for (let i = 0; i < 12; i++) await key('ArrowLeft')
  /** The line saying `words` on screen, and which picture stands there for it. */
  const stands = (words, colour) => page.until(`document.querySelector('.vn-text:not(.vn-ruler)').textContent.includes('${words}') && [...document.querySelectorAll('.vn-actor.show > img.show')].some(image => __colourOf(image) === '${colour}')`)
  return { root, call, at, card, her, other, ids, page, key, stands, asked, gown }
}

/** Held until let go: { until: the promise, go }. */
function gate() {
  let go
  const until = new Promise(resolve => { go = resolve })
  return { until, go }
}
/** `found` pressed, the files it asks for these: [[name, a colour's figure or bytes]]. */
const giveFiles = (page, found, files) => page.evaluate(`(() => {
  const click = HTMLInputElement.prototype.click
  HTMLInputElement.prototype.click = function () {
    if (this.type !== 'file') return click.call(this)
    HTMLInputElement.prototype.click = click
    const files = new DataTransfer()
    for (const [name, data] of ${JSON.stringify(files.map(([name, what]) => [name, (Buffer.isBuffer(what) ? what : figure(what)).toString('base64')]))}) files.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], name, { type: name.endsWith('.zip') ? 'application/zip' : 'image/png' }))
    this.files = files.files
    this.dispatchEvent(new Event('change'))
  }
  const button = ${found}
  button.click()
})()`)

/** 配图 → 立绘, open. */
async function openLibrary(page) {
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
  await page.until(`document.querySelectorAll('.vn-library[open] .vn-library-grid > figure').length === ${PEOPLE.length}`)
}
const figureOf = name => `([...document.querySelectorAll('.vn-library .vn-library-grid > figure')].find(f => f.querySelector('figcaption b')?.textContent === '${name}'))`
const cellOf = (who, name) => `[...${figureOf(who)}.querySelectorAll('.vn-face')].find(cell => cell.querySelector(':scope > .small')?.textContent.startsWith('${name}'))`
const buttonIn = (where, text) => `[...(${where})?.querySelectorAll('button') ?? []].find(b => b.textContent === '${text}')`

test('the stage: a 表情 and a 动作 of their own, in the usual clothes and in others, never passing through the usual ones', { skip, timeout: 180000 }, async t => {
  const story = ['【沈念念|平静】「一」', '【沈念念|坏笑】「二」', '【沈念念|抱臂】「三」', '【沈念念|翻白眼】「四」', '【沈念念|翻白眼】「四又」她轻轻笑了。', '【换装|沈念念|礼服】', '【沈念念|平静】「五」', '【沈念念|坏笑】「六」', '【沈念念|抱臂】「七」', '【沈念念|苦笑】「八」', '【沈念念|生气】「九」', '【换装|沈念念|便服】', '【沈念念|坏笑】「十」'].join('\n\n')
  const { page, key, stands } = await tavern(t, story)
  await stands('一', 'usual')
  // 翻白眼 has no picture and points to none of the eight: by what is told of her, else the plain 立绘.
  // 苦笑 is nobody's own: the nearest of the eight.
  const lines = [['二', 'smirk'], ['三', 'arms'], ['四', 'usual'], ['四又', 'smile'], ['五', 'gown'], ['六', 'gownSmirk'], ['七', 'gownArms'], ['八', 'gownSmile'], ['九', 'gown'], ['十', 'casual']]
  for (const [words, colour] of lines) {
    if (words === '五') await page.evaluate('__shown.length = 0')
    await key('ArrowRight')
    await stands(words, colour)
  }
  assert.deepEqual(await page.evaluate('__shown'), ['gown', 'gownSmirk', 'gownArms', 'gownSmile', 'gown', 'casual'])

  // Put on in the 换装间 instead, from the control over the picture: straight from one to the other too.
  await page.evaluate('__shown.length = 0')
  await page.clickWhen(`[...document.querySelectorAll('#vn button, .vn button')].find(b => b.textContent === '换装间')`)
  await page.clickWhen(`[...document.querySelectorAll('dialog.closet[open] .closet-card')].find(card => card.textContent.includes('礼服'))`)
  await page.clickWhen(`[...document.querySelectorAll('dialog.closet[open] button')].find(b => b.textContent === '穿上' && !b.disabled)`)
  await stands('十', 'gownSmirk')
  assert.deepEqual(await page.evaluate('__shown'), ['gownSmirk'])
})

test('the helper is offered the ones with a picture and may answer with one; a mood given to another is not shown', { skip, timeout: 180000 }, async t => {
  const { page, key, stands, ids, asked } = await tavern(t, '沈念念说：「你来了。」\n\n沈念念说：「坐吧。」\n\n顾清说：「我也来了。」\n\n【沈念念|翻白眼】「走吧。」', {
    prefs: { faceHelper: true },
    label: ids => `0: ${ids.smirk}\n1: ${ids.arms}\n2: ${ids.arms}\n3: smile`,
  })
  await stands('你来了', 'smirk')
  await key('ArrowRight')
  await stands('坐吧', 'arms')
  await key('ArrowRight')
  await stands('我也来了', 'casual')
  assert.equal(await page.evaluate(`[...document.querySelectorAll('.vn-actor.show')].find(actor => actor.dataset.who === '顾清').dataset.expression`), 'neutral')
  // Marked with one that has no picture: asked about as an unmarked line is.
  await key('ArrowRight')
  await stands('走吧', 'smile')
  const request = asked.find(one => one.url.endsWith('/chat/completions')).body
  assert.ok(request.includes(`${ids.smirk} (坏笑)`) && request.includes(`${ids.arms} (抱臂)`), request)
  assert.ok(!request.includes(ids.eyes), 'one without a picture is not offered')
})

test('立绘 page: one added is drawn, changed and deleted; 画一套表情 draws the app\'s only; the way to the 换装间', { skip, timeout: 180000 }, async t => {
  const { page, call, at, her, ids, asked } = await tavern(t, '【沈念念|平静】「一」', { label: () => 'puffed cheeks, pout' })
  await openLibrary(page)
  const mine = figureOf('沈念念')
  assert.equal(await page.evaluate(`${mine}.querySelector('.vn-faces-head > .muted').textContent`), '表情 1/7 · 自己加的 2/3')
  assert.deepEqual(await page.evaluate(`[...${mine}.querySelectorAll('.vn-faces')[0].querySelectorAll('.vn-face')].map(cell => cell.querySelector(':scope > .small').textContent)`), ['微笑', '开心', '害羞', '生气', '难过', '惊讶', '思考', '坏笑', '抱臂动作', '翻白眼'])
  for (const who of ['沈念念', '顾清']) assert.ok(await page.evaluate(`Boolean(${buttonIn(figureOf(who), '换装间')})`), who)

  // ＋: said in Chinese, written as tags by the helper, drawn at once, and given to 顾清 too.
  await page.clickWhen(`${mine}.querySelector('.vn-face-add')`)
  const form = `document.querySelector('.vn-mood-form[open]')`
  await page.until(form)
  await page.evaluate(`(() => {
    ${form}.querySelector('input[type=text]').value = '鼓脸'
    ${form}.querySelector('textarea').value = '腮帮子鼓起来'
    ${form}.querySelector('.vn-mood-others input').click()
  })()`)
  await page.clickWhen(buttonIn(form, '加上并画一张'))
  await page.until(`!${form} && ${cellOf('沈念念', '鼓脸')}?.querySelector('img')`)
  let view = await call(`${at}/sprites`)
  const added = view.closet.moods[her.id].at(-1)
  assert.deepEqual([added.name, added.kind, added.tags], ['鼓脸', 'face', 'puffed cheeks, pout'])
  assert.ok(view.closet.own[her.id][added.id].file)
  assert.ok(asked.some(one => one.body.includes('腮帮子鼓起来')), 'the helper was given the player\'s words')
  await page.until(`${cellOf('顾清', '鼓脸')}`)

  // Changed: its name and that it is a 动作; the tags stay as they were, the helper not asked again.
  const before = asked.length
  await page.clickWhen(buttonIn(cellOf('沈念念', '鼓脸'), '改'))
  await page.until(form)
  assert.equal(await page.evaluate(`${form}.querySelector('details textarea').value`), 'puffed cheeks, pout')
  await page.evaluate(`${form}.querySelector('input[type=text]').value = '叉腰'`)
  await page.clickWhen(buttonIn(form, '动作'))
  await page.clickWhen(buttonIn(form, '保存'))
  await page.until(`!${form} && ${cellOf('沈念念', '叉腰动作')}`)
  assert.equal(asked.length, before)
  assert.equal((await call(`${at}/sprites`)).closet.moods[her.id].at(-1).tags, 'puffed cheeks, pout')

  // 微动 of one of their own: a 动作 has an outline of its own, so it may blink; a 表情 borrows from the 立绘.
  const target = `(await import('/live-maker.js')).targetPicture`
  const view2 = JSON.stringify(await call(`${at}/sprites`))
  assert.deepEqual(await page.evaluate(`(async () => {
    const view = ${view2}
    const of = (kind, key) => { const { record, base } = (targetPicture)(view, { entryId: '${her.id}', kind, key }); return [Boolean(record), base?.file ?? null] }
    const targetPicture = ${target}
    return [of('face', '${ids.smirk}'), of('face', '${ids.arms}'), of('dressed', '${her.wardrobe[0].id}:${ids.smirk}'), of('dressed', '${her.wardrobe[0].id}:${ids.arms}'), of('face', 'smile')]
  })()`), [[true, view.sprites[her.id].file], [true, null], [true, view.outfits[her.id][her.wardrobe[0].id].file], [true, null], [true, view.sprites[her.id].file]])

  // 画一套表情: the six of the app's still missing, not 翻白眼; 画自己加的 is for that one.
  await page.clickWhen(buttonIn(mine, '画一套表情'))
  await page.until(`${mine}.querySelector('.vn-faces-head > .muted').textContent === '表情 7/7 · 自己加的 3/4'`)
  await page.clickWhen(buttonIn(mine, '画自己加的 1 个'))
  await page.until(`${mine}.querySelector('.vn-faces-head > .muted').textContent === '表情 7/7 · 自己加的 4/4'`)

  // Deleted whole, from its own window.
  await page.evaluate(`window.confirm = () => true`)
  await page.clickWhen(buttonIn(cellOf('沈念念', '叉腰'), '改'))
  await page.clickWhen(buttonIn(form, '删除'))
  await page.until(`!${form} && !(${cellOf('沈念念', '叉腰')})`)
  view = await call(`${at}/sprites`)
  assert.ok(!view.closet.moods[her.id].some(mood => mood.id === added.id))
})

test('导入表情包: what fits none of the eight is kept as their own, under a name that can be changed', { skip, timeout: 180000 }, async t => {
  const { page, call, at, her, ids } = await tavern(t, '【沈念念|平静】「一」', { size: { width: 390, height: 844 } })
  await openLibrary(page)
  const pack = files => giveFiles(page, buttonIn(figureOf('沈念念'), '导入表情包'), files)
  const own = `[...document.querySelectorAll('.vn-pack-own')]`
  const names = `${own}.map(cell => cell.querySelector('input[type=text]').value)`
  const go = text => page.clickWhen(`[...document.querySelectorAll('.vn-pack button')].find(b => b.textContent === '${text}' && !b.disabled)`)
  await pack([['joy.png', 'drawn'], ['沈念念_得意.png', 'gown'], ['坏笑.png', 'casual'], ['随手拍.png', 'gownArms']])
  await page.until(`${own}.length === 3`)
  assert.deepEqual((await page.evaluate(names)).sort(), ['坏笑', '得意', '随手拍'])
  // Nothing ticked: the app's own only, as before.
  await page.until(`[...document.querySelectorAll('.vn-pack button')].some(b => b.textContent === '导入 1 张')`)
  await page.evaluate(`(() => {
    for (const cell of ${own}) if (cell.querySelector('input[type=text]').value !== '随手拍') cell.querySelector('input[type=checkbox]').click()
    const name = ${own}.map(cell => cell.querySelector('input[type=text]')).find(input => input.value === '得意')
    name.value = '微笑'
    name.dispatchEvent(new Event('input'))
  })()`)
  // A name of the app's own is refused before anything is taken.
  await go('导入 3 张')
  await page.until(`document.body.textContent.includes('「微笑」是自带的表情')`)
  assert.equal((await call(`${at}/sprites`)).expressions[her.id].happy, undefined)
  await page.evaluate(`(() => {
    const name = ${own}.map(cell => cell.querySelector('input[type=text]')).find(input => input.value === '微笑')
    name.value = '骄傲'
    name.dispatchEvent(new Event('input'))
  })()`)
  const smirk = (await call(`${at}/sprites`)).closet.own[her.id][ids.smirk].file
  await go('导入 3 张')
  await page.until(`!document.querySelector('.vn-pack') && ${cellOf('沈念念', '骄傲')}`)
  const view = await call(`${at}/sprites`)
  assert.ok(view.expressions[her.id].happy.file)
  assert.deepEqual(view.closet.moods[her.id].map(mood => mood.name), ['坏笑', '抱臂', '翻白眼', '骄傲'])
  assert.notEqual(view.closet.own[her.id][ids.smirk].file, smirk, 'one of a name they have takes its place')
  // No name of the eight in the whole pack: all of it may be kept.
  await pack([['拔剑.png', 'drawn'], ['托腮.png', 'gown']])
  await page.until(`${own}.length === 2 && document.querySelector('.vn-pack').textContent.includes('没有按情绪命名')`)
})

/** A zip of pictures, stored as they are. */
function zipOf(files) {
  const parts = []
  const list = []
  let at = 0
  for (const [name, colour] of files) {
    const [title, data] = [Buffer.from(name), figure(colour)]
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0x800, 6)
    head.writeUInt32LE(crc32(data) >>> 0, 14)
    head.writeUInt32LE(data.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(title.length, 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    head.copy(entry, 6, 4, 30)
    entry.writeUInt32LE(at, 42)
    parts.push(head, title, data)
    list.push(entry, title)
    at += head.length + title.length + data.length
  }
  const size = list.reduce((sum, one) => sum + one.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, ...list, end])
}

test('导入表情包: a folder with none of the eight is offered beside the one with them', { skip, timeout: 180000 }, async t => {
  const { page, call, at, her } = await tavern(t, '【沈念念|平静】「一」')
  await openLibrary(page)
  const zip = zipOf([['表情/joy.png', 'drawn'], ['表情/anger.png', 'gown'], ['动作/叉腰.png', 'gownArms'], ['动作/拔剑.png', 'arms']])
  await giveFiles(page, buttonIn(figureOf('沈念念'), '导入表情包'), [['包.zip', zip]])
  const select = `document.querySelector('.vn-pack select')`
  await page.until(select)
  assert.deepEqual(await page.evaluate(`[...${select}.options].map(option => [option.textContent, option.selected])`), [['表情（2 个表情）', true], ['动作（2 张图）', false]])
  await page.evaluate(`(() => { ${select}.value = '1'; ${select}.dispatchEvent(new Event('change')) })()`)
  await page.until(`document.querySelectorAll('.vn-pack-own').length === 2`)
  await page.evaluate(`document.querySelectorAll('.vn-pack-own input[type=checkbox]').forEach(one => one.click())`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pack button')].find(b => b.textContent === '导入 2 张' && !b.disabled)`)
  await page.until(`!document.querySelector('.vn-pack')`)
  assert.deepEqual((await call(`${at}/sprites`)).closet.moods[her.id].map(mood => mood.name).slice(3).sort(), ['叉腰', '拔剑'])
})

test('立绘 page: 取消 while the helper writes adds and draws nothing; the tags it wrote for an outfit are known here at once', { skip, timeout: 180000 }, async t => {
  const gates = {}
  const { page, call, at, her, asked } = await tavern(t, '【沈念念|平静】「一」', { label: () => 'puffed cheeks, pout', gates })
  await openLibrary(page)
  const drawings = () => asked.filter(one => !one.url.endsWith('/chat/completions')).length
  const held = gate()
  gates.helper = held.until
  await page.clickWhen(`${figureOf('沈念念')}.querySelector('.vn-face-add')`)
  const form = `document.querySelector('.vn-mood-form[open]')`
  await page.until(form)
  await page.evaluate(`(() => {
    ${form}.querySelector('input[type=text]').value = '鼓脸'
    ${form}.querySelector('textarea').value = '腮帮子鼓起来'
  })()`)
  await page.clickWhen(buttonIn(form, '加上并画一张'))
  await page.until(`${form}.textContent.includes('辅助模型在写')`)
  await page.clickWhen(buttonIn(form, '取消'))
  held.go()
  await new Promise(resolve => setTimeout(resolve, 600))
  assert.equal((await call(`${at}/sprites`)).closet.moods[her.id].length, 3)
  assert.equal(drawings(), 0)

  // An outfit with only a name: its tags are written on the way, and the cast read here again has them.
  const { roster } = await call(`${at}/media`)
  await call(`${at}/media`, 'PUT', { roster: roster.map(entry => (entry.id === her.id ? { ...entry, wardrobe: entry.wardrobe.map(item => (item.name === '泳装' ? { ...item, tags: '' } : item)) } : entry)) })
  await page.evaluate('location.reload()')
  await page.until(`document.querySelector('.stage.vn-on') && document.querySelector('.vn-text:not(.vn-ruler) p')`)
  await openLibrary(page)
  const draw = `[...(${cellOf('沈念念', '泳装')})?.querySelectorAll('button') ?? []].find(b => /画/.test(b.textContent))`
  assert.match(await page.once(draw, `${draw}.title`), /还没写这套的样子/)
  await page.clickWhen(draw)
  await page.until(`${draw}?.textContent === '重画' && ${draw}.title === '在平时的立绘上只换衣服'`)
  assert.equal((await call(`${at}/media`)).roster[0].wardrobe[2].tags, 'puffed cheeks, pout')
})

test('换装间 over the visual novel: the whole queue can be cancelled there, and an uploaded 立绘 brings its owner onto the stage', { skip, timeout: 180000 }, async t => {
  const gates = {}
  const { page, call, at, other, stands, asked } = await tavern(t, '【顾清|平静】「一」', { bare: true, gates })
  assert.equal(await page.evaluate(`document.querySelectorAll('.vn-actor').length`), 0)
  await openLibrary(page)
  const held = gate()
  gates.image = held.until
  await page.clickWhen(buttonIn(figureOf('沈念念'), '画一套表情'))
  await page.until(`document.querySelector('.vn-library-status')?.textContent.includes('还有 5 张排着')`)
  await page.clickWhen(buttonIn(figureOf('沈念念'), '换装间'))
  const status = `document.querySelector('dialog.closet[open] .closet-status')`
  await page.until(`${status}?.textContent.includes('还有 5 张排着') && document.querySelectorAll('.closet-face.busy').length === 6`)
  const inRoom = text => `[...document.querySelectorAll('dialog.closet[open] button')].find(b => b.textContent === '${text}' && !b.disabled)`
  await page.clickWhen(inRoom('全部取消'))
  await page.until(`${status}.hidden`)
  held.go()
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.equal(asked.length, 1)

  await page.clickWhen(`[...document.querySelectorAll('.closet-person')].find(one => one.textContent.includes('顾清'))`)
  await page.until(`document.querySelector('.closet-nobody.show')`)
  await giveFiles(page, inRoom('上传'), [['顾清.png', 'casual']])
  await page.until(`document.querySelector('.closet-figure img.show')`)
  assert.ok((await call(`${at}/sprites`)).sprites[other.id].file)
  await stands('一', 'casual')
})
