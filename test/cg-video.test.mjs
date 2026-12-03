// 动态 CG and the 缠斗's CG groups (plans/29): a short video in a CG group, served in pieces, carried by a card pack;
// the groups a 缠斗 looks for by name and 层; and those groups never offered to the model.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cgKind } from '../server/card-cgs.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { cgList, fightCgsFor, holdCgFor, holdGroupOf } from '../web/shared/vn.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
// The first bytes of an mp4 (an ftyp box) and of a webm (EBML), with filler: enough for the checks.
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x20]), Buffer.from('ftypisom'), Buffer.alloc(2000, 3)])
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(500, 5)])
const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '红尘', description: '江湖', first_mes: '起风了。', extensions: {} } }

test('a CG may be a picture or a short mp4 / webm video, by its first bytes', () => {
  assert.equal(cgKind(PNG), 'png')
  assert.equal(cgKind(MP4), 'mp4')
  assert.equal(cgKind(WEBM), 'webm')
  assert.equal(cgKind(Buffer.from('not a picture at all')), '')
})

test('the 缠斗\'s groups: by the 擒技 (or the foe) and the 层, a group with no 层 serving each in turn; 沦陷 and 降服 at the end', () => {
  const pics = (...files) => files.map(file => ({ file }))
  const groups = [
    { name: '缠斗·销魂引·一层', pictures: pics('a1.png') },
    { name: '缠斗·销魂引·第二层', pictures: pics('a2.mp4', 'a2.png') },
    { name: '缠斗·狐卫', pictures: pics('f1.png', 'f2.png') },
    { name: '沦陷·销魂引', pictures: pics('z.png') },
    { name: '压制：白缨·3', pictures: pics('b3.png') },
    { name: '降服·白缨', pictures: pics('b.png') },
    { name: '战败·白缨', pictures: pics('d.png') },
    { name: '雨夜告白', pictures: pics('x.png') },
  ]
  assert.deepEqual(holdGroupOf(groups[1]), { kind: '缠斗', who: '销魂引', layer: 2, aliases: [] })
  assert.equal(holdGroupOf(groups[6]), null, '战败 is the fight\'s end, not a 缠斗')
  assert.equal(holdCgFor(groups, { names: ['销魂引', '合欢宗弟子'], depth: 1 }).group.name, '缠斗·销魂引·一层')
  assert.deepEqual(holdCgFor(groups, { names: ['销魂引'], depth: 2 }).pictures.map(item => item.file), ['a2.mp4', 'a2.png'])
  assert.equal(holdCgFor(groups, { names: ['销魂引'], depth: 3 }), null, 'no third 层 for it, and nothing by the foe')
  assert.deepEqual(holdCgFor(groups, { names: ['狐媚', '狐卫'], depth: 2 }).pictures.map(item => item.file), ['f2.png'], 'the foe\'s group, its second picture')
  assert.deepEqual(holdCgFor(groups, { names: ['狐卫'], depth: 3 }).pictures.map(item => item.file), ['f2.png'], 'past its last: the last')
  assert.equal(holdCgFor(groups, { names: ['销魂引'], end: 'fall' }).group.name, '沦陷·销魂引')
  assert.equal(holdCgFor(groups, { side: 'holding', names: ['白缨'], depth: 3 }).group.name, '压制：白缨·3')
  assert.equal(holdCgFor(groups, { side: 'holding', names: ['白缨'], end: 'subdue' }).group.name, '降服·白缨')
  // The model is offered none of them; the fight's end still finds its 战败.
  assert.deepEqual(cgList(groups), ['雨夜告白'])
  assert.deepEqual(fightCgsFor(groups, { down: ['白缨'] }).map(group => group.name), ['战败·白缨'])
})

test('a video goes into a CG group, is served in pieces, and goes with the card in a pack', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'cg-video-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: '红尘.png', data: writeCardPng(PNG, CARD).toString('base64') } })).body
  const group = (await call(`/api/cards/${card.id}/cgs`, { method: 'POST', body: { name: '缠斗·销魂引·一层' } })).body.group
  const added = await call(`/api/cards/${card.id}/cgs/${group.id}/pictures`, { method: 'POST', body: { image: `data:video/mp4;base64,${MP4.toString('base64')}` } })
  assert.equal(added.status, 200)
  await call(`/api/cards/${card.id}/cgs/${group.id}/pictures`, { method: 'POST', body: { image: `data:video/webm;base64,${WEBM.toString('base64')}` } })
  const [mp4, webm] = added.body.groups[0].pictures.map(item => item.file).concat((await call(`/api/cards/${card.id}/cgs`)).body.groups[0].pictures.map(item => item.file).slice(1))
  assert.match(mp4, /\.mp4$/)
  assert.match(webm, /\.webm$/)
  // A text file called a video is still no video.
  assert.equal((await call(`/api/cards/${card.id}/cgs/${group.id}/pictures`, { method: 'POST', body: { image: `data:video/mp4;base64,${Buffer.from('hello').toString('base64')}` } })).status, 400)

  const whole = await fetch(`${base}/api/cgs/${card.id}/${mp4}`)
  assert.equal(whole.status, 200)
  assert.equal(whole.headers.get('content-type'), 'video/mp4')
  assert.equal(whole.headers.get('accept-ranges'), 'bytes')
  assert.equal(Buffer.from(await whole.arrayBuffer()).length, MP4.length)
  const piece = await fetch(`${base}/api/cgs/${card.id}/${mp4}`, { headers: { range: 'bytes=4-11' } })
  assert.equal(piece.status, 206)
  assert.equal(piece.headers.get('content-range'), `bytes 4-11/${MP4.length}`)
  assert.equal(Buffer.from(await piece.arrayBuffer()).toString('latin1'), 'ftypisom')
  assert.equal((await fetch(`${base}/api/cgs/${card.id}/${mp4}`, { headers: { range: 'bytes=99999-' } })).status, 416)

  // In a pack and back.
  const made = (await call(`/api/cards/${card.id}/pack`, { method: 'POST', body: { include: ['cgs'] } })).body
  const zip = Buffer.from(await (await fetch(`${base}${made.path}`)).arrayBuffer())
  const sent = await (await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })).body
  assert.equal(fresh.arrived.cgs, 2)
  const files = (await call(`/api/cards/${fresh.id}/cgs`)).body.groups[0].pictures.map(item => item.file)
  assert.deepEqual(files.map(file => file.split('.').pop()).sort(), ['mp4', 'webm'])
})

test('CG 用过就不再给：回复里标过的组从清单里拿掉，按名字或别名、不管全半角和标点', async () => {
  const { usedCgs } = await import('../web/shared/vn.js')
  const pic = [{ file: 'a.jpg' }]
  const groups = [
    { name: '白玉台试剑', note: '云微试剑', pictures: pic },
    { name: '灵犀坊拦门', aliases: ['拦门'], pictures: pic },
    { name: '茶摊之变', pictures: pic },
    { name: '沦陷·销魂引', pictures: pic },
  ]
  const used = usedCgs(['雨。\n【CG|白玉台试剑】\n她抬眼。', '【插图｜ 拦门 】', '【效果|震屏】没有 CG', null])
  assert.deepEqual(used, ['白玉台试剑', '拦门'])
  assert.deepEqual(cgList(groups, used), ['茶摊之变'])
  // 没用过的照旧全给；不传就和以前一样。
  assert.deepEqual(cgList(groups, []), ['白玉台试剑（云微试剑）', '灵犀坊拦门', '茶摊之变'])
  assert.deepEqual(cgList(groups), cgList(groups, []))
  assert.deepEqual(usedCgs(['【CG|茶摊之变】', '又一次【cg|茶摊之变】']), ['茶摊之变'])
})

test('a video CG up to 100MB goes in; 图库 lists and exports it, but never takes it as a reply\'s picture', async t => {
  const { MAX_CG_VIDEO_BYTES } = await import('../server/card-cgs.mjs')
  assert.equal(MAX_CG_VIDEO_BYTES, 100 * 1024 * 1024)
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'cg-video-big-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: '红尘.png', data: writeCardPng(PNG, CARD).toString('base64') } })).body
  const group = (await call(`/api/cards/${card.id}/cgs`, { method: 'POST', body: { name: '沦陷·销魂引' } })).body.group
  const video = size => Buffer.concat([MP4.subarray(0, 12), Buffer.alloc(size - 12, 7)])
  // 60MB: past the old 24MB and past what an ordinary request may carry (40MB) once it is base64.
  const big = video(60 * 1024 * 1024)
  const added = await call(`/api/cards/${card.id}/cgs/${group.id}/pictures`, { method: 'POST', body: { image: `data:video/mp4;base64,${big.toString('base64')}` } })
  assert.equal(added.status, 200)
  const over = await call(`/api/cards/${card.id}/cgs/${group.id}/pictures`, { method: 'POST', body: { image: `data:video/mp4;base64,${video(MAX_CG_VIDEO_BYTES + 1).toString('base64')}` } })
  assert.equal(over.status, 400)
  assert.match(over.body.error, /100MB/)

  const { items } = (await call('/api/gallery')).body
  const item = items.find(entry => entry.kind === 'cg')
  assert.match(item.src, /\.mp4$/)
  const made = (await call('/api/gallery/export', { method: 'POST', body: { ids: [item.id] } })).body
  assert.deepEqual([made.count, made.missing], [1, 0])
  const put = await call('/api/chats/any/nodes/any/image/put', { method: 'POST', body: { gallery: item.id } })
  assert.equal(put.status, 400)
})
