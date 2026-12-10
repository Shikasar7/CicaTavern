// 卡的画风 (plans/37): a card's pictures in a few styles, the variable and the player's own choices picking which shows.
// The shared reading (web/shared/art-styles.js), the card's interface (CicaTavern.assetUrl / assetIndex), a card pack
// with two styles exported and imported, a pack that only adds a style (a 画风包) put over the card, pictures put and
// taken by style, 换画风 kept on the newest message, and 图库 listing each style's pictures. File names a pack shares
// with the card's other pictures, a style put on a card that declares none, and (in a real browser, skipped where there
// is no Chrome or Edge) what is deleted and said in the visual novel's library and 图库, and 存为 CG keeping the style.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { PACK_MANIFEST } from '../server/card-pack.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { crcOf, zipEntries as writeZip } from '../server/update/zip.mjs'
import { zipData, zipEntries } from '../web/shared/zip.js'
import { OWN_STYLE, cleanArtStyles, groupByStyle, inStyle, mergeArtStyles, styleFor, styleSaid, styledGroups, stylesOn } from '../web/shared/art-styles.js'
import { assetIndexOf, frameAssets, FACE_NAMES } from '../web/shared/frame-assets.js'
import { holdCgFor, matchScene, normalizePlace } from '../web/shared/vn.js'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
// A different picture (another pixel), so the two styles' files can be told apart by their bytes.
const PNG2 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const url = buffer => `data:image/png;base64,${buffer.toString('base64')}`
const ART = { var: '设定.画风', styles: [{ id: 'c4', name: '水墨丹青', samples: ['例图·水墨'] }, { id: 'aurora', name: '极光旧梦', note: '光影更浓', samples: ['例图·极光'] }] }
const node = (state, extra = {}) => ({ role: 'assistant', state, ...extra })

test('the card\'s styles as kept: ids checked, names given, merged by id', () => {
  const art = cleanArtStyles({ styleVar: ' 设定.画风 ', styles: [{ id: 'c4', name: ' 水墨  丹青 ' }, { id: 'C4!' }, { id: 'c4', name: '又一个' }, { id: 'aurora' }] })
  assert.equal(art.var, '设定.画风')
  assert.deepEqual(art.styles.map(style => [style.id, style.name]), [['c4', '水墨 丹青'], ['aurora', 'aurora']])
  const merged = mergeArtStyles(art, { styles: [{ id: 'aurora', name: '极光旧梦' }, { id: 'ink2', name: '新画风' }] })
  assert.equal(merged.var, '设定.画风', 'a pack without a variable keeps the card\'s')
  assert.deepEqual(merged.styles.map(style => style.name), ['水墨 丹青', '极光旧梦', '新画风'])
  assert.equal(styleSaid(ART, '极光 旧梦'), 'aurora')
  assert.equal(styleSaid(ART, 'C4'), 'c4')
  assert.equal(styleSaid(ART, '油画'), '')
})

test('which style shows: the card\'s own first, the variable when it changes, the player\'s choice until the variable changes again', () => {
  assert.deepEqual(stylesOn([], ART), { base: 'c4', people: {} })
  const set = value => ({ 设定: { 画风: value } })
  let path = [node(set('水墨丹青')), node(set('极光旧梦'))]
  assert.equal(stylesOn(path, ART).base, 'aurora')
  // 换画风 on the newest message: the whole card back to 水墨丹青, one person in 极光旧梦.
  path = [...path, node(set('极光旧梦'), { artStyle: { '*': 'c4', shuang: 'aurora' } })]
  let shown = stylesOn(path, ART)
  assert.equal(shown.base, 'c4')
  assert.equal(styleFor(shown, 'shuang'), 'aurora')
  assert.equal(styleFor(shown, 'other'), 'c4')
  // The variable saying the same as before changes nothing; saying something else does, the person's own stays.
  path = [...path, node(set('极光旧梦'))]
  assert.equal(stylesOn(path, ART).base, 'c4')
  path = [...path, node(set('c4')), node(set('aurora'))]
  shown = stylesOn(path, ART)
  assert.equal(shown.base, 'aurora')
  assert.equal(styleFor(shown, 'shuang'), 'aurora')
  // '' gives the person back to the whole card; an unknown style is not taken.
  shown = stylesOn([...path, node(set('aurora'), { artStyle: { shuang: '', '*': 'oil' } })], ART)
  assert.deepEqual(shown, { base: 'aurora', people: {} })
  // An old MVU [value, what it is], and stat_data. in the path.
  assert.equal(stylesOn([node({ 设定: { 画风: ['极光旧梦', '玩家选的'] } })], { ...ART, var: 'stat_data.设定.画风' }).base, 'aurora')
  // Mid-reply in the visual novel: the last message's variables are not read yet.
  assert.equal(stylesOn([node(set('c4')), node(set('aurora'))], ART, { read: false }).base, 'c4')
  // A branch: what the other branch chose is not on this path.
  assert.equal(stylesOn([node(set('c4'))], ART).base, 'c4')
  // A card with one style has no choice.
  assert.deepEqual(stylesOn([node(set('aurora'))], { var: '设定.画风', styles: [{ id: 'aurora', name: 'x', samples: [] }] }), { base: 'aurora', people: {} })
})

test('a picture in a style, else the card\'s own; a CG group in a style, else its own pictures', () => {
  const sprite = { file: 'a.png', styles: { aurora: { file: 'a-aurora.png' }, bad: { file: '' } } }
  assert.equal(inStyle(sprite, 'aurora').file, 'a-aurora.png')
  assert.equal(inStyle(sprite, 'c4').file, 'a.png')
  assert.equal(inStyle(sprite, 'bad').file, 'a.png')
  assert.equal(inStyle(null, 'aurora'), null)
  const groups = [
    { id: 'g1', name: '缠斗·锁喉·一层', pictures: [{ file: 'g1.png' }, { file: 'g1.mp4' }], styles: { aurora: [{ file: 'g1-aurora.png' }] } },
    { id: 'g2', name: '雨夜', pictures: [{ file: 'g2.png' }] },
  ]
  const shown = styledGroups(groups, 'aurora')
  assert.deepEqual(shown[0].pictures.map(picture => picture.file), ['g1-aurora.png'])
  assert.deepEqual(shown[1].pictures.map(picture => picture.file), ['g2.png'], 'a group without the style shows its own')
  // 缠斗 finds its group as always, its pictures the style's.
  assert.equal(holdCgFor(shown, { names: ['锁喉'], depth: 1 }).pictures[0].file, 'g1-aurora.png')
  assert.equal(holdCgFor(groups, { names: ['锁喉'], depth: 1 }).pictures[0].file, 'g1.png')
  assert.deepEqual(groupByStyle(groups[0], ART).map(item => `${item.style}:${item.picture.file}`), ['c4:g1.png', 'c4:g1.mp4', 'aurora:g1-aurora.png'])
})

test('the card\'s interface: each picture in the style its message shows, the styles with their 例图', () => {
  const index = assetIndexOf({
    roster: [{ id: 'r1', name: '霜华', wardrobe: [{ id: 'w1', name: '官服' }] }, { id: 'r2', name: '江离' }],
    sprites: { r1: { file: 'r1.png', styles: { aurora: { file: 'r1-aurora.png' } } }, r2: { file: 'r2.png', styles: { aurora: { file: 'r2-aurora.png' } } } },
    expressions: { r1: { smile: { file: 'r1-smile.png', styles: { aurora: { file: 'r1-smile-aurora.png' } } } } },
    outfits: { r1: { w1: { file: 'r1-w1.png', styles: { aurora: { file: 'r1-w1-aurora.png' } } } } },
    groups: [{ id: 'g1', name: '雨夜', pictures: [{ file: 'g1.png' }], styles: { aurora: [{ file: 'g1-aurora.png' }] } }],
    images: { '例图·水墨': 'img-a.png', '例图·极光': 'img-b.png' },
    art: ART,
  })
  const make = style => frameAssets(index, { origin: 'http://h', cardId: 'c1', key: '', style }, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES })
  const ink = make(null)
  assert.equal(ink.assetUrl({ sprite: '霜华' }), 'http://h/api/sprites/c1/r1.png', 'no style said: the card\'s own')
  const aurora = make({ base: 'aurora', people: { r2: 'c4' } })
  assert.equal(aurora.assetUrl({ sprite: '霜华' }), 'http://h/api/sprites/c1/r1-aurora.png')
  assert.equal(aurora.assetUrl({ sprite: '霜华', expression: '微笑' }), 'http://h/api/sprites/c1/r1-smile-aurora.png')
  assert.equal(aurora.assetUrl({ sprite: '霜华', outfit: '官服' }), 'http://h/api/sprites/c1/r1-w1-aurora.png')
  assert.equal(aurora.assetUrl('江离'), 'http://h/api/sprites/c1/r2.png', 'one of their own')
  assert.equal(aurora.assetUrl({ cg: '雨夜' }), 'http://h/api/cgs/c1/g1-aurora.png')
  const all = aurora.assetIndex()
  assert.equal(all.style, 'aurora')
  assert.deepEqual(all.styles.map(style => [style.id, style.name, style.samples]), [['c4', '水墨丹青', ['http://h/api/images/c1/img-a.png']], ['aurora', '极光旧梦', ['http://h/api/images/c1/img-b.png']]])
  assert.deepEqual(all.characters.map(who => [who.name, who.style, who.sprite]), [['霜华', 'aurora', 'http://h/api/sprites/c1/r1-aurora.png'], ['江离', 'c4', 'http://h/api/sprites/c1/r2.png']])
  assert.deepEqual(all.cgs[0].pictures, ['http://h/api/cgs/c1/g1-aurora.png'])
  // A card without styles: nothing new in its index.
  assert.equal(assetIndexOf({ roster: [{ id: 'r1', name: '霜华' }], sprites: { r1: { file: 'r1.png', styles: { aurora: { file: 'x.png' } } } } }).characters[0].styles, undefined)
})

// ─── over the app ─────────────────────────────────────────────────────────

async function setup(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'art-styles-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const upload = async zip => (await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
  const download = async pathname => Buffer.from(await (await fetch(`${base}${pathname}`)).arrayBuffer())
  return { call, upload, download, dataRoot, base, store: app.store }
}

const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '红尘', description: '江湖', first_mes: '风起了。', extensions: {} } }
const file = (name, data) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) })
const packOf = (manifest, files) => writeZip([file('card.png', writeCardPng(PNG, CARD)), file(PACK_MANIFEST, JSON.stringify({ format: 'cicatavern-card-pack', version: 1, name: '红尘', card: 'card.png', ...manifest })), ...Object.entries(files).map(([name, data]) => file(name, data))])

/** A card with two styles: 霜华's 立绘, smile and 官服 in both, one CG group in both and one only in the card's own. */
const TWO = {
  parts: ['roster', 'sprites', 'cgs'],
  styleVar: '设定.画风',
  styles: ART.styles,
  roster: [{ id: 'shuang01', name: '霜华', kind: 'girl', wardrobe: [{ id: 'guanfu', name: '官服', tags: 'uniform' }] }, { id: 'jiang001', name: '江离', kind: 'boy' }],
  sprites: {
    shuang01: { file: 'shuang.png', live: { blink: 'shuang-blink.png' }, styles: { aurora: { file: 'shuang-aurora.png', live: { blink: 'shuang-aurora-blink.png' } } } },
    jiang001: { file: 'jiang.png' },
  },
  expressions: { shuang01: { smile: { file: 'shuang-smile.png', styles: { aurora: { file: 'shuang-smile-aurora.png' } } } } },
  outfits: { shuang01: { guanfu: { file: 'shuang-guanfu.png', styles: { aurora: { file: 'shuang-guanfu-aurora.png' } } } } },
  cgs: [
    { name: '缠斗·锁喉·一层', pictures: ['hold.png'], styles: { aurora: ['hold-aurora.png'] } },
    { name: '雨夜', pictures: ['rain.png'] },
  ],
}
const TWO_FILES = {
  'sprites/shuang.png': PNG, 'sprites/shuang-blink.png': PNG, 'sprites/shuang-aurora.png': PNG2, 'sprites/shuang-aurora-blink.png': PNG2,
  'sprites/jiang.png': PNG, 'sprites/shuang-smile.png': PNG, 'sprites/shuang-smile-aurora.png': PNG2,
  'sprites/shuang-guanfu.png': PNG, 'sprites/shuang-guanfu-aurora.png': PNG2,
  'cgs/hold.png': PNG, 'cgs/hold-aurora.png': PNG2, 'cgs/rain.png': PNG,
}

async function twoStyleCard({ call, upload }) {
  const sent = await upload(packOf(TWO, TWO_FILES))
  const card = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })).body
  return card
}

test('a pack with two styles: imported with its styles and each picture\'s, exported again the same', async t => {
  const ctx = await setup(t)
  const { call, upload, download, dataRoot } = ctx
  const card = await twoStyleCard(ctx)
  assert.equal(card.arrived.styles, 2)
  assert.equal(card.arrived.sprites, 7, 'every picture of every style')
  assert.equal(card.arrived.cgs, 3)
  const sprites = (await call(`/api/cards/${card.id}/sprites`)).body
  assert.deepEqual(sprites.artStyles, { var: '设定.画风', styles: [{ id: 'c4', name: '水墨丹青', note: '', samples: ['例图·水墨'] }, { id: 'aurora', name: '极光旧梦', note: '光影更浓', samples: ['例图·极光'] }] })
  assert.equal(sprites.sprites.shuang01.styles.aurora.file, 'shuang-aurora.png')
  assert.equal(sprites.sprites.shuang01.styles.aurora.live.blink, 'shuang-aurora-blink.png')
  assert.equal(sprites.expressions.shuang01.smile.styles.aurora.file, 'shuang-smile-aurora.png')
  assert.equal(sprites.outfits.shuang01.guanfu.styles.aurora.file, 'shuang-guanfu-aurora.png')
  assert.ok((await download(`/api/sprites/${card.id}/shuang-aurora.png`)).equals(PNG2))
  const { groups, artStyles } = (await call(`/api/cards/${card.id}/cgs`)).body
  assert.equal(artStyles.styles.length, 2)
  const hold = groups.find(group => group.name === '缠斗·锁喉·一层')
  assert.equal(hold.pictures.length, 1)
  assert.equal(hold.styles.aurora.length, 1)
  assert.ok((await download(`/api/cgs/${card.id}/${hold.styles.aurora[0].file}`)).equals(PNG2))
  assert.equal(groups.find(group => group.name === '雨夜').styles, undefined)
  assert.ok(await stat(path.join(dataRoot, 'cards', card.id, 'art-styles.json')))

  // Exported: the styles in the manifest, every style's files in the zip; imported again, the same.
  const made = (await call(`/api/cards/${card.id}/pack`, { method: 'POST', body: { include: ['roster', 'sprites', 'cgs'] } })).body
  const zip = await download(made.path)
  const entries = zipEntries(zip)
  const manifest = JSON.parse(Buffer.from(await zipData(zip, entries.find(entry => entry.name === PACK_MANIFEST), bytes => zlib.inflateRawSync(bytes))).toString('utf8'))
  assert.equal(manifest.styleVar, '设定.画风')
  assert.deepEqual(manifest.styles.map(style => style.id), ['c4', 'aurora'])
  assert.equal(manifest.sprites.shuang01.styles.aurora.file, 'shuang-aurora.png')
  assert.deepEqual(manifest.cgs.find(group => group.name === '缠斗·锁喉·一层').styles.aurora, [hold.styles.aurora[0].file])
  for (const name of ['sprites/shuang-aurora.png', 'sprites/shuang-aurora-blink.png', 'sprites/shuang-smile-aurora.png', 'sprites/shuang-guanfu-aurora.png', `cgs/${hold.styles.aurora[0].file}`]) {
    assert.ok(entries.some(entry => entry.name === name), name)
  }
  // Without pictures, no styles.
  const bare = await download((await call(`/api/cards/${card.id}/pack`, { method: 'POST', body: { include: ['roster'] } })).body.path)
  const bareManifest = JSON.parse(Buffer.from(await zipData(bare, zipEntries(bare).find(entry => entry.name === PACK_MANIFEST), bytes => zlib.inflateRawSync(bytes))).toString('utf8'))
  assert.equal(bareManifest.styles, undefined)
  const again = (await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(zip)).pack } })).body
  assert.deepEqual(again.arrived.styles, 2)
  assert.equal((await call(`/api/cards/${again.id}/sprites`)).body.sprites.shuang01.styles.aurora.file, 'shuang-aurora.png')
})

test('a 画风包: only another style\'s pictures, put on the pictures and groups the card has, the card\'s own untouched', async t => {
  const ctx = await setup(t)
  const { call, upload, download } = ctx
  const card = await twoStyleCard(ctx)
  const before = (await call(`/api/cards/${card.id}/sprites`)).body
  const extra = packOf({
    parts: ['sprites', 'cgs'],
    styles: [{ id: 'ink2', name: '新水墨' }],
    sprites: { shuang01: { styles: { ink2: { file: 'shuang-ink2.png' } } }, jiang001: { styles: { aurora: { file: 'jiang-aurora.png' } } }, ghost001: { styles: { ink2: { file: 'x.png' } } } },
    cgs: [{ name: '雨夜', styles: { aurora: ['rain-aurora.png'] } }, { name: '没有这一组', styles: { aurora: ['lost.png'] } }],
  }, { 'sprites/shuang-ink2.png': PNG2, 'sprites/jiang-aurora.png': PNG2, 'sprites/x.png': PNG, 'cgs/rain-aurora.png': PNG2, 'cgs/lost.png': PNG })
  const updated = (await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(extra)).pack, replace: card.id } })).body
  assert.equal(updated.arrived.styles, 3)
  const after = (await call(`/api/cards/${card.id}/sprites`)).body
  assert.deepEqual(after.artStyles.styles.map(style => style.id), ['c4', 'aurora', 'ink2'])
  assert.equal(after.artStyles.var, '设定.画风', 'the card\'s variable stays')
  assert.equal(after.sprites.shuang01.file, before.sprites.shuang01.file, 'the card\'s own picture stays')
  assert.equal(after.sprites.shuang01.live.blink, 'shuang-blink.png')
  assert.equal(after.sprites.shuang01.styles.aurora.file, 'shuang-aurora.png', 'the styles it had stay')
  assert.equal(after.sprites.shuang01.styles.ink2.file, 'shuang-ink2.png')
  assert.equal(after.sprites.jiang001.file, 'jiang.png')
  assert.equal(after.sprites.jiang001.styles.aurora.file, 'jiang-aurora.png')
  const { groups } = (await call(`/api/cards/${card.id}/cgs`)).body
  const rain = groups.find(group => group.name === '雨夜')
  assert.equal(rain.pictures.length, 1)
  assert.ok((await download(`/api/cgs/${card.id}/${rain.styles.aurora[0].file}`)).equals(PNG2))
  assert.ok(!groups.some(group => group.name === '没有这一组'), 'no group of a style alone')
  assert.equal(groups.find(group => group.name === '缠斗·锁喉·一层').styles.aurora.length, 1)
})

test('pictures put and taken by style: the card\'s own keeps its styles, a style alone goes alone', async t => {
  const ctx = await setup(t)
  const { call, dataRoot } = ctx
  const card = await twoStyleCard(ctx)
  const at = `/api/cards/${card.id}/sprites/shuang01`
  // A style the card does not have.
  assert.equal((await call(at, { method: 'PUT', body: { image: url(PNG), style: 'oil' } })).status, 400)
  // Uploaded in 极光旧梦: that one replaced.
  let view = (await call(at, { method: 'PUT', body: { image: url(PNG2), style: 'aurora' } })).body
  const newAurora = view.sprites.shuang01.styles.aurora.file
  assert.notEqual(newAurora, 'shuang-aurora.png')
  assert.equal(view.sprites.shuang01.file, 'shuang.png')
  assert.equal(await stat(path.join(dataRoot, 'cards', card.id, 'sprites', 'shuang-aurora-blink.png')).catch(() => null), null, 'the old one\'s 微动 went with it')
  // The card's own uploaded: its other styles stay.
  view = (await call(at, { method: 'PUT', body: { image: url(PNG) } })).body
  assert.notEqual(view.sprites.shuang01.file, 'shuang.png')
  assert.equal(view.sprites.shuang01.styles.aurora.file, newAurora)
  // Naming the card's own style is the card's own.
  view = (await call(at, { method: 'PUT', body: { image: url(PNG), style: 'c4' } })).body
  assert.equal(view.sprites.shuang01.styles.aurora.file, newAurora)
  // An outfit and a face in a style.
  view = (await call(`${at}/outfits/guanfu`, { method: 'PUT', body: { image: url(PNG2), style: 'aurora' } })).body
  assert.notEqual(view.outfits.shuang01.guanfu.styles.aurora.file, 'shuang-guanfu-aurora.png')
  view = (await call(`${at}/expressions/smile?style=aurora`, { method: 'DELETE' })).body
  assert.equal(view.expressions.shuang01.smile.styles, undefined)
  assert.equal(view.expressions.shuang01.smile.file, 'shuang-smile.png')
  // Someone with no picture of the card's own cannot have one in another style.
  assert.equal((await call(`/api/cards/${card.id}/sprites/jiang001/expressions/smile`, { method: 'PUT', body: { image: url(PNG), style: 'aurora' } })).status, 400)
  // Taken away in 极光旧梦: only that one.
  view = (await call(`${at}?style=aurora`, { method: 'DELETE' })).body
  assert.equal(view.sprites.shuang01.styles, undefined)
  assert.ok(view.sprites.shuang01.file)
  assert.equal(await stat(path.join(dataRoot, 'cards', card.id, 'sprites', newAurora)).catch(() => null), null)
  // The card's own taken away: its styles with it.
  view = (await call(`${at}/outfits/guanfu`, { method: 'DELETE' })).body
  assert.equal(view.outfits.shuang01, undefined)
  const left = JSON.parse(await readFile(path.join(dataRoot, 'cards', card.id, 'sprites.json'), 'utf8'))
  assert.equal(JSON.stringify(left).includes('guanfu'), false)

  // A CG in a style: added to that style, taken out wherever it is.
  const groups = (await call(`/api/cards/${card.id}/cgs`)).body.groups
  const rain = groups.find(group => group.name === '雨夜')
  let cgs = (await call(`/api/cards/${card.id}/cgs/${rain.id}/pictures`, { method: 'POST', body: { image: url(PNG2), style: 'aurora' } })).body
  const added = cgs.group.styles.aurora[0].file
  assert.equal(cgs.group.pictures.length, 1)
  cgs = (await call(`/api/cards/${card.id}/cgs/${rain.id}/pictures/${added}`, { method: 'DELETE' })).body
  assert.equal(cgs.group.styles, undefined)
  assert.equal(cgs.group.pictures.length, 1)
})

test('换画风: kept on the newest message, the whole card and one person, read back from the path', async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const card = await twoStyleCard(ctx)
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id } })).body
  let view = (await call(`/api/chats/${chat.id}/art-style`)).body
  assert.equal(view.base, 'c4')
  assert.equal(view.var, '设定.画风')
  assert.deepEqual(view.people.map(person => [person.name, person.style, person.own]), [['霜华', 'c4', false], ['江离', 'c4', false]])
  assert.equal((await call(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body: { whole: 'oil' } })).status, 400)
  view = (await call(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body: { whole: 'aurora', people: { jiang001: 'c4', nobody: 'c4' } } })).body
  assert.equal(view.base, 'aurora')
  assert.deepEqual(view.people.map(person => [person.name, person.style, person.own]), [['霜华', 'aurora', false], ['江离', 'c4', true]])
  const tip = view.chat.path.at(-1)
  assert.deepEqual(tip.artStyle, { '*': 'aurora', jiang001: 'c4' })
  // Back to following the whole card.
  view = (await call(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body: { people: { jiang001: '' } } })).body
  assert.deepEqual(view.people.map(person => person.style), ['aurora', 'aurora'])
  // The chat's frames are told the card's styles.
  const info = (await call(`/api/chats/${chat.id}/frame-info`)).body
  assert.deepEqual(info.assets.artStyles.styles.map(style => style.id), ['c4', 'aurora'])
  assert.equal(info.assets.characters.find(who => who.id === 'shuang01').styles.aurora.sprite, 'shuang-aurora.png')
})

test('图库: each style\'s pictures listed and named; one deleted in a style goes alone', async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const card = await twoStyleCard(ctx)
  const { items } = (await call('/api/gallery')).body
  const mine = items.filter(item => item.cardId === card.id)
  const sprite = mine.filter(item => item.kind === 'sprite' && item.entryId === 'shuang01' && item.face === 'neutral')
  assert.deepEqual(sprite.map(item => item.styleName).sort(), ['极光旧梦', '水墨丹青'])
  const hold = mine.filter(item => item.kind === 'cg' && item.group === '缠斗·锁喉·一层')
  assert.deepEqual(hold.map(item => item.style).sort(), ['aurora', 'c4'])
  const aurora = sprite.find(item => item.style === 'aurora')
  assert.equal((await call('/api/gallery/delete', { method: 'POST', body: { ids: [aurora.id] } })).body.removed, 1)
  const sprites = (await call(`/api/cards/${card.id}/sprites`)).body
  assert.equal(sprites.sprites.shuang01.styles, undefined)
  assert.equal(sprites.sprites.shuang01.file, 'shuang.png')
})

test('a style for a card that declares none: the card\'s own goes first, until a pack says what it is called', () => {
  const ids = art => art.styles.map(style => [style.id, style.name])
  const aurora = { id: 'aurora', name: '极光旧梦' }
  const own = [OWN_STYLE.id, OWN_STYLE.name]
  const beside = new Set(['aurora'])
  const once = mergeArtStyles(null, { styles: [aurora] }, beside)
  assert.deepEqual(ids(once), [own, ['aurora', '极光旧梦']])
  assert.deepEqual(ids(mergeArtStyles(once, { styles: [aurora] }, beside)), ids(once), 'put on again: the same')
  assert.deepEqual(ids(mergeArtStyles(once, { styles: [{ id: 'ink2', name: '新水墨' }] }, new Set(['ink2']))), [own, ['aurora', '极光旧梦'], ['ink2', '新水墨']])
  // A pack that says what the card's own is (its first style, no pictures beside the card's) takes its place.
  const named = mergeArtStyles(once, ART, beside)
  assert.deepEqual(ids(named), [['c4', '水墨丹青'], ['aurora', '极光旧梦']])
  assert.deepEqual(ids(mergeArtStyles(null, ART, beside)), ids(named))
  // A card that says its own is 'default' under a name of its own keeps it.
  assert.deepEqual(ids(mergeArtStyles({ styles: [{ id: 'default', name: '油画' }, aurora] }, ART, beside))[0], ['default', '油画'])
  // A choice of the card's own made before it had a name stays the card's own.
  const path = [node({}, { artStyle: { '*': 'aurora' } }), node({}, { artStyle: { '*': 'default', shuang: 'default' } }), node({}, { artStyle: { '*': 'aurora' } })]
  assert.deepEqual(stylesOn(path.slice(0, 2), named), { base: 'c4', people: { shuang: 'c4' } })
  assert.deepEqual(stylesOn(path, named), { base: 'aurora', people: { shuang: 'c4' } })
})

test('a 画风包 for a card that declares no styles: its style can be chosen, the card\'s own pictures first', async t => {
  const ctx = await setup(t)
  const { call, upload, download } = ctx
  const { styles: _styles, styleVar: _var, ...PLAIN } = TWO
  const plain = { ...PLAIN, sprites: { shuang01: { file: 'shuang.png' } }, expressions: {}, outfits: {}, cgs: [{ name: '雨夜', pictures: ['rain.png'] }] }
  const card = (await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(packOf(plain, TWO_FILES))).pack } })).body
  const extra = packOf({ parts: ['sprites', 'cgs'], styles: [{ id: 'aurora', name: '极光旧梦' }], sprites: { shuang01: { styles: { aurora: { file: 'shuang-aurora.png' } } } }, cgs: [{ name: '雨夜', styles: { aurora: ['rain-aurora.png'] } }] }, { 'sprites/shuang-aurora.png': PNG2, 'cgs/rain-aurora.png': PNG2 })
  await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(extra)).pack, replace: card.id } })
  const names = async () => (await call(`/api/cards/${card.id}/sprites`)).body.artStyles.styles.map(style => [style.id, style.name])
  assert.deepEqual(await names(), [['default', '原来的画风'], ['aurora', '极光旧梦']])
  // Named in the page's language, kept as it is.
  const english = await (await fetch(`${ctx.base}/api/cards/${card.id}/sprites`, { headers: { 'accept-language': 'en' } })).json()
  assert.equal(english.artStyles.styles[0].name, 'Original style')
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id } })).body
  assert.equal((await call(`/api/chats/${chat.id}/art-style`)).body.base, 'default', 'the card looks as it did')
  assert.equal((await call(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body: { whole: 'aurora' } })).body.base, 'aurora')
  assert.deepEqual((await call('/api/gallery')).body.items.filter(item => item.kind === 'sprite').map(item => item.styleName).sort(), ['原来的画风', '极光旧梦'].sort())
  // Exported and imported as another card: the same.
  const zip = await download((await call(`/api/cards/${card.id}/pack`, { method: 'POST', body: { include: ['roster', 'sprites', 'cgs'] } })).body.path)
  const copy = (await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(zip)).pack } })).body
  assert.deepEqual((await call(`/api/cards/${copy.id}/sprites`)).body.artStyles.styles.map(style => style.id), ['default', 'aurora'])
  // The card updated by its author, saying its own styles.
  await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(packOf(TWO, TWO_FILES))).pack, replace: card.id } })
  assert.deepEqual(await names(), [['c4', '水墨丹青'], ['aurora', '极光旧梦']])
})

test('a pack\'s file named as another of the card\'s pictures is saved under a name of its own: 立绘, 微动, 表情, outfits', async t => {
  const ctx = await setup(t)
  const { call, upload, download, dataRoot } = ctx
  const card = await twoStyleCard(ctx)
  // The style's files called as the card's own pictures are.
  const same = { file: 'shuang.png', live: { blink: 'shuang-blink.png' } }
  const extra = packOf({
    parts: ['sprites'],
    styles: [{ id: 'ink2', name: '新水墨' }],
    sprites: { shuang01: { styles: { ink2: same } } },
    expressions: { shuang01: { smile: { styles: { ink2: { file: 'shuang-smile.png' } } } } },
    outfits: { shuang01: { guanfu: { styles: { ink2: { file: 'SHUANG-guanfu.png' } } } } },
  }, { 'sprites/shuang.png': PNG2, 'sprites/shuang-blink.png': PNG2, 'sprites/shuang-smile.png': PNG2, 'sprites/SHUANG-guanfu.png': PNG2 })
  await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(extra)).pack, replace: card.id } })
  const bytes = file => download(`/api/sprites/${card.id}/${file}`)
  const view = (await call(`/api/cards/${card.id}/sprites`)).body
  const pairs = [view.sprites.shuang01, view.expressions.shuang01.smile, view.outfits.shuang01.guanfu].flatMap(own => [[own.file, own.styles.ink2.file], ...(own.live ? [[own.live.blink, own.styles.ink2.live.blink]] : [])])
  assert.equal(pairs.length, 4)
  for (const [own, styled] of pairs) {
    assert.notEqual(own.toLowerCase(), styled.toLowerCase(), 'apart on Windows and Mac too')
    assert.ok((await bytes(own)).equals(PNG), `${own} is still the card's own`)
    assert.ok((await bytes(styled)).equals(PNG2), styled)
  }
  // The same pack again: nothing of the card's own touched; the card's own pack again keeps its names.
  await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(extra)).pack, replace: card.id } })
  assert.ok((await bytes('shuang.png')).equals(PNG))
  await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(packOf(TWO, TWO_FILES))).pack, replace: card.id } })
  assert.equal((await call(`/api/cards/${card.id}/sprites`)).body.sprites.shuang01.file, 'shuang.png')

  // Two records of one file (a card of 3.0.0 may have them): the file stays until the last one goes.
  const at = path.join(dataRoot, 'cards', card.id)
  const shared = { file: 'jiang.png', live: { blink: 'shuang-blink.png' } }
  await writeFile(path.join(at, 'sprites.json'), JSON.stringify({ sprites: { jiang001: { file: 'jiang.png', styles: { aurora: { file: 'jiang.png' } } } }, expressions: { jiang001: { smile: shared, happy: shared } }, outfits: {} }))
  const there = file => stat(path.join(at, 'sprites', file)).then(() => true, () => false)
  await call(`/api/cards/${card.id}/sprites/jiang001?style=aurora`, { method: 'DELETE' })
  await call(`/api/cards/${card.id}/sprites/jiang001/expressions/smile`, { method: 'DELETE' })
  assert.deepEqual([await there('jiang.png'), await there('shuang-blink.png')], [true, true])
  // Replaced: the old one is kept in 抽图历史 as a copy, the other record's picture stays.
  await call(`/api/cards/${card.id}/sprites/jiang001`, { method: 'PUT', body: { image: url(PNG2) } })
  assert.equal((await call(`/api/cards/${card.id}/history`)).body.slots['sprite:jiang001'].length, 1)
  assert.ok((await bytes('jiang.png')).equals(PNG))
  await call(`/api/cards/${card.id}/sprites/jiang001/expressions/happy`, { method: 'DELETE' })
  assert.deepEqual([await there('jiang.png'), await there('shuang-blink.png')], [false, false])
})

// ─── in a browser ─────────────────────────────────────────────────────────

const inBrowser = { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }
/** The page with the card's chat open; what it confirms kept in window.asked and answered with window.answer. */
async function openChat(t, ctx, title) {
  await ctx.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage(`${ctx.base}/?mute`)
  t.after(() => page.close())
  await page.evaluate(`localStorage.setItem('cicatavern.vnPresetOffer', JSON.stringify('never')); localStorage.setItem('cicatavern.vnRulesOffer', JSON.stringify({ never: true })); window.asked = []; window.answer = true; window.confirm = text => (window.asked.push(text), window.answer); 0`)
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes(${JSON.stringify(title)}))`)
  await page.until(`document.querySelector('#transcript .msg.latest')`)
  return page
}
/** Until `read` (asked of the app) answers `want`. */
async function settles(read, want) {
  for (let i = 0; i < 100; i++) {
    if (JSON.stringify(await read()) === JSON.stringify(want)) return
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.deepEqual(await read(), want)
}

test('立绘 page and 图库: 多选 deletes the style on show; the card\'s own taking its other styles along is said first (in a browser)', inBrowser, async t => {
  const ctx = await setup(t)
  const { call, upload } = ctx
  const roster = TWO.roster.map(entry => ({ ...entry, looks: 'white hair' }))
  const two = { ...TWO, roster, sprites: { ...TWO.sprites, jiang001: { file: 'jiang.png', styles: { aurora: { file: 'jiang-aurora.png' } } } } }
  const card = (await call('/api/cards/import', { method: 'POST', body: { pack: (await upload(packOf(two, { ...TWO_FILES, 'sprites/jiang-aurora.png': PNG2 }))).pack } })).body
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id } })).body
  // 霜华 in 极光旧梦, 江离 in the card's own.
  await call(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body: { whole: 'aurora', people: { jiang001: 'c4' } } })
  const page = await openChat(t, ctx, '红尘')
  await page.click('#vn-toggle:not([hidden])')
  await page.clickWhen(`[...document.querySelectorAll('button')].find(b => (b.title || b.getAttribute('aria-label') || '').startsWith('配图设置：'))`)
  await page.clickWhen(`[...document.querySelectorAll('.vn-pop-page')].find(b => b.textContent.includes('角色说话时显示的立绘'))`)
  const button = text => `[...document.querySelectorAll('.vn-library[open] button')].find(b => b.textContent === ${JSON.stringify(text)} && !b.disabled)`
  const figure = name => `[...document.querySelectorAll('.vn-library-grid.picking > figure')].find(f => f.querySelector('figcaption b').textContent === ${JSON.stringify(name)})`
  const left = async () => Object.entries((await call(`/api/cards/${card.id}/sprites`)).body.sprites).map(([id, own]) => [id, Object.keys(own.styles ?? {})])
  await page.clickWhen(button('多选'))
  await page.clickWhen(figure('霜华'))
  // Only someone in another style ticked: nothing to 重画 (the app draws the card's own style).
  assert.deepEqual(await page.once(`document.querySelector('.vn-bulk-count')?.textContent.includes('1')`, `[...document.querySelectorAll('.vn-bulk button')].filter(b => ['重画', '删除'].includes(b.textContent)).map(b => [b.textContent, b.disabled])`), [['重画', true], ['删除', false]])
  await page.clickWhen(button('删除'))
  await settles(left, [['shuang01', []], ['jiang001', ['aurora']]])
  assert.match((await page.evaluate('window.asked')).at(-1), /只删那种画风的这张，水墨丹青的留着/)
  // 江离, shown in the card's own: said that the other style goes too.
  await page.clickWhen(button('多选'))
  await page.clickWhen(figure('江离'))
  await page.evaluate('window.answer = false')
  await page.clickWhen(button('删除'))
  assert.match((await page.once('window.asked.length >= 2', 'window.asked')).at(-1), /正显示水墨丹青的，别的画风的这张也一起删/)
  await page.clickWhen(button('完成'))

  // × on a 表情 and an outfit, 霜华 back in the card's own: asked where there are other styles.
  await page.clickWhen(`[...document.querySelectorAll('.vn-library-grid > figure')].find(f => f.querySelector('figcaption b').textContent === '霜华')?.querySelector('.vn-style-option[aria-pressed="false"]')`)
  const cross = title => `[...document.querySelectorAll('.vn-library[open] button')].find(b => b.title === ${JSON.stringify(title)})`
  await page.until(`[...document.querySelectorAll('.vn-library-grid > figure')].find(f => f.querySelector('figcaption b').textContent === '霜华')?.querySelector('.vn-style-option[aria-pressed="true"]')?.textContent === '水墨丹青'`)
  await page.clickWhen(cross('删除这个表情'))
  await page.clickWhen(cross('删除这一套的立绘'))
  assert.deepEqual((await page.once('window.asked.length >= 4', 'window.asked')).slice(-2), ['删除霜华的「微笑」？别的画风的这张也一起删。', '删除霜华的「官服」？别的画风的这张也一起删。'])
  let view = (await call(`/api/cards/${card.id}/sprites`)).body
  assert.ok(view.expressions.shuang01.smile.styles.aurora && view.outfits.shuang01.guanfu.styles.aurora, 'answered no: all there')
  // Without another style: gone at once, as ever.
  await call(`/api/cards/${card.id}/sprites/shuang01/expressions/smile?style=aurora`, { method: 'DELETE' })
  await page.evaluate('location.reload()')
  await page.until(`document.readyState === 'complete' && Boolean(document.documentElement.dataset.edition)`)
  view = (await call('/api/gallery')).body
  assert.equal(view.items.find(item => item.entryId === 'jiang001' && item.style === 'c4').hasStyles, true)
  assert.equal(view.items.find(item => item.entryId === 'shuang01' && item.face === 'smile').hasStyles, undefined)
  await page.evaluate(`window.asked = []; window.confirm = text => (window.asked.push(text), false); document.getElementById('open-gallery').click()`)
  const deleteIn = async id => {
    const tile = `[...document.querySelectorAll('dialog[open] .gallery-item')].find(b => b.querySelector('img')?.getAttribute('src') === ${JSON.stringify(view.items.find(item => item.id === id).src)})`
    await page.clickWhen(tile)
    await page.clickWhen(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === '删除所选' && !b.disabled)`)
    const asked = await page.once('window.asked.length', 'window.asked.splice(0)')
    await page.clickWhen(tile)
    return asked[0]
  }
  const idOf = (entryId, face, style) => view.items.find(item => item.entryId === entryId && item.face === face && item.style === style).id
  assert.match(await deleteIn(idOf('jiang001', 'neutral', 'c4')), /默认画风的立绘、表情和衣服，别的画风的这张也一起删/)
  assert.doesNotMatch(await deleteIn(idOf('jiang001', 'neutral', 'aurora')), /别的画风的这张/)
  assert.doesNotMatch(await deleteIn(idOf('shuang01', 'smile', 'c4')), /别的画风的这张/)
})

test('存为 CG before any CG was shown: the card\'s CGs still show in the chat\'s style (in a browser)', inBrowser, async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const card = await twoStyleCard(ctx)
  const rain = (await call(`/api/cards/${card.id}/cgs`)).body.groups.find(group => group.name === '雨夜')
  const styled = (await call(`/api/cards/${card.id}/cgs/${rain.id}/pictures`, { method: 'POST', body: { image: url(PNG2), style: 'aurora' } })).body.group.styles.aurora[0].file
  const row = (mes, user) => ({ name: user ? '小舟' : '红尘', is_user: user, is_system: false, send_date: 'August 4, 2026 4:35am', mes, extra: {} })
  const rows = [{ user_name: '小舟', character_name: '红尘', create_date: '2026-08-04@04h35m41s', chat_metadata: {} }, row('风起了。', false), row('走。', true), row('下雨了。', false)]
  const chat = (await call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, filename: '雨夜行.jsonl', text: rows.map(one => JSON.stringify(one)).join('\n') } })).body
  const last = chat.path.at(-1)
  await call(`/api/chats/${chat.id}/nodes/${last.id}/image/put`, { method: 'POST', body: { image: url(PNG) } })
  await call(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body: { whole: 'aurora' } })
  const page = await openChat(t, ctx, '雨夜行')
  await page.clickWhen(`document.querySelector('button[aria-label="这张图：更多"]')`)
  await page.clickWhen(`[...document.querySelectorAll('[role=menuitem]')].find(b => b.textContent.includes('存为 CG…'))`)
  await page.evaluate(`(async () => { while (!document.querySelector('dialog.cg-keep input')) await new Promise(r => setTimeout(r, 50)); document.querySelector('dialog.cg-keep input').value = '新的一幕' })()`)
  await page.clickWhen(`[...document.querySelectorAll('dialog.cg-keep button')].find(b => b.textContent === '存下来')`)
  await settles(async () => (await call(`/api/cards/${card.id}/cgs`)).body.groups.some(group => group.name === '新的一幕'), true)
  await page.until(`!document.querySelector('dialog.cg-keep')`)
  // The reply now marks 雨夜: the page is told, and draws it.
  await call(`/api/chats/${chat.id}/messages/${last.id}`, { method: 'PUT', body: { text: '下雨了。\n【CG|雨夜】\n她撑开伞。' } })
  assert.deepEqual(await page.once(`document.querySelector('.story-cg img')`, `[...document.querySelectorAll('.story-cg img')].map(img => img.getAttribute('src'))`), [`/api/cgs/${card.id}/${styled}`])
})
