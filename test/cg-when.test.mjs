// 卡的 CG 出现条件和关键词（shared/vn.js cgList、card-cgs.mjs bring）：只在剧情到了那里时把这组列给模型。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createCardCgs } from '../server/card-cgs.mjs'
import { cgList, cgWhenHolds, cleanCgKeys, cleanCgWhen, LISTED_GROUPS } from '../web/shared/vn.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const group = (name, more = {}) => ({ name, note: '', pictures: [{ file: 'a.png' }], ...more })
const names = lines => lines.map(line => line.replace(/（.*$/, ''))

test('出现条件和关键词按卡里写的收下，坏的丢掉', () => {
  assert.equal(cleanCgWhen(null), null)
  assert.equal(cleanCgWhen({ vars: [{ path: 'a', op: '~', value: 1 }], seen: 'bad id!' }), null)
  assert.deepEqual(cleanCgWhen({ vars: [{ path: '${主角.出身}', op: '=', value: '谪仙' }, { path: 'x', op: '>=', value: 2 }], plot: 'plot-juan1', seen: 'x1', unseen: 'r2' }), {
    vars: [{ path: '主角.出身', op: '=', value: '谪仙' }, { path: 'x', op: '>=', value: 2 }], plot: 'plot-juan1', seen: 'x1', unseen: 'r2',
  })
  assert.equal(cleanCgWhen({ vars: Array.from({ length: 9 }, () => ({ path: 'a', op: '=', value: 1 })) }).vars.length, 4)
  assert.deepEqual(cleanCgKeys(['画舫', ' 画舫 ', '', 3, '苏挽烟', 'x'.repeat(30)]), ['画舫', '苏挽烟', 'x'.repeat(20)])
  assert.equal(cleanCgKeys(Array.from({ length: 20 }, (_, i) => `词${i}`)).length, 12)
})

test('条件：变量和走过的幕都要满足；没有剧本时 seen 不满足、unseen 满足', () => {
  const state = { stat_data: { 主角: { 出身: '谪仙' }, 人物: { 霜华: { 心结: 2 } } } }
  assert.equal(cgWhenHolds(null), true)
  assert.equal(cgWhenHolds({ vars: [{ path: '主角.出身', op: '=', value: '谪仙' }] }, { state }), true)
  assert.equal(cgWhenHolds({ vars: [{ path: '主角.出身', op: '=', value: '漕帮小舵主' }] }, { state }), false)
  assert.equal(cgWhenHolds({ vars: [{ path: '人物.霜华.心结', op: '>=', value: 2 }] }, { state }), true)
  assert.equal(cgWhenHolds({ seen: 'x1' }, { walked: ['s0', 'x1'] }), true)
  assert.equal(cgWhenHolds({ seen: 'x1' }, {}), false)
  assert.equal(cgWhenHolds({ unseen: 'r2' }, {}), true)
  assert.equal(cgWhenHolds({ unseen: 'r2' }, { walked: new Set(['r2']) }), false)
  // 剧本：要是这个剧本正在跑；幕说的是它的幕
  assert.equal(cgWhenHolds({ plot: 'plot-final', seen: 'a1' }, { plot: 'plot-juan2', walked: ['a1'] }), false)
  assert.equal(cgWhenHolds({ plot: 'plot-final', seen: 'a1' }, { plot: 'plot-final', walked: ['a1'] }), true)
  assert.equal(cgWhenHolds({ plot: 'plot-final' }, {}), false)
})

test('清单：条件不满足的不列，关键词碰到的排最前，没碰到的不列，什么都没写的照旧', () => {
  const groups = [
    group('白玉台试剑'),
    group('开场·谪仙', { when: { vars: [{ path: '主角.出身', op: '=', value: '谪仙' }] } }),
    group('开场·夜船', { when: { vars: [{ path: '主角.出身', op: '=', value: '漕帮小舵主' }] } }),
    group('画舫春夜', { keys: ['画舫', '苏挽烟'] }),
    group('天梯之战', { keys: ['天梯'] }),
    group('结局·重封天门', { when: { seen: 'x1' } }),
    group('缠斗·锁喉手'),
  ]
  const at = { state: { 主角: { 出身: '谪仙' } }, walked: ['s0'], text: '苏挽烟抱着琵琶上了船' }
  assert.deepEqual(names(cgList(groups, [], at)), ['画舫春夜', '白玉台试剑', '开场·谪仙'])
  assert.deepEqual(names(cgList(groups, [], { ...at, walked: ['s0', 'x1'], text: '' })), ['白玉台试剑', '开场·谪仙', '结局·重封天门'])
  // 用过的照样不再给
  assert.deepEqual(names(cgList(groups, ['开场·谪仙'], at)), ['画舫春夜', '白玉台试剑'])
  // 什么都不传（旧的调用）：写了条件的看不到变量就不列，只写关键词的也不列
  assert.deepEqual(names(cgList([group('甲'), group('乙', { keys: ['乙'] })])), ['甲'])
  // 上限照旧
  assert.equal(cgList(Array.from({ length: 100 }, (_, i) => group(`组${i}`))).length, LISTED_GROUPS)
})

test('卡包带来的条件存下；图片包不带就留着原来的；卡包写空就去掉', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'cg-when-'))
  try {
    const cgs = createCardCgs({ dirs: { cards: root }, needCard: async () => {}, getCard: async () => ({}) })
    await cgs.bring('c', [{ name: '画舫春夜', when: { seen: 'r1', junk: 1 }, keys: ['画舫'], pictures: [PNG] }])
    let [one] = await cgs.read('c')
    assert.deepEqual(one.when, { seen: 'r1' })
    assert.deepEqual(one.keys, ['画舫'])
    await cgs.bring('c', [{ name: '画舫春夜', pictures: [PNG] }])
    ;[one] = await cgs.read('c')
    assert.deepEqual([one.when, one.keys], [{ seen: 'r1' }, ['画舫']])
    await cgs.update('c', one.id, { note: '换个说明' })
    ;[one] = await cgs.read('c')
    assert.deepEqual([one.when, one.keys, one.note], [{ seen: 'r1' }, ['画舫'], '换个说明'])
    await cgs.bring('c', [{ name: '画舫春夜', when: null, keys: [], pictures: [PNG] }])
    ;[one] = await cgs.read('c')
    assert.equal('when' in one || 'keys' in one, false)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('出现条件和关键词跟着卡包导出、导进', async t => {
  const { writeFile, mkdir } = await import('node:fs/promises')
  const { writeCardPng } = await import('../server/cards.mjs')
  const { createApp } = await import('../server/http.mjs')
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'cg-when-pack-'))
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
  const call = async (pathname, { method = 'GET', body } = {}) => (await fetch(`${base}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined })).json()
  const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '红尘', description: '江湖', first_mes: '起风了。', extensions: {} } }
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: '红尘.png', data: writeCardPng(PNG, CARD).toString('base64') } })
  const dir = path.join(dataRoot, 'cards', card.id)
  await mkdir(path.join(dir, 'cgs'), { recursive: true })
  await writeFile(path.join(dir, 'cgs', 'g1-abcdef.png'), PNG)
  const when = { vars: [{ path: '主角.出身', op: '=', value: '谪仙' }], unseen: 'r2' }
  await writeFile(path.join(dir, 'cgs.json'), JSON.stringify({ groups: [{ id: 'g1', name: '雪地醒来', aliases: [], note: '', when, keys: ['雪地'], pictures: [{ file: 'g1-abcdef.png' }] }] }))
  const made = await call(`/api/cards/${card.id}/pack`, { method: 'POST', body: { include: ['cgs'] } })
  const zip = Buffer.from(await (await fetch(`${base}${made.path}`)).arrayBuffer())
  const sent = await (await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
  const fresh = await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })
  const [got] = (await call(`/api/cards/${fresh.id}/cgs`)).groups
  assert.deepEqual([got.name, got.when, got.keys], ['雪地醒来', when, ['雪地']])
})
