// 一张卡的 CG 组数上限（card-cgs.mjs MAX_GROUPS）：卡包带来的组超过 200 也都收下，到上限才跳过。
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { MAX_GROUPS, createCardCgs } from '../server/card-cgs.mjs'

// 最小的 PNG（1×1）：cgKind 认得就行。
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')

test('一张卡能收 400 组 CG，再多的跳过', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'cg-limit-'))
  try {
    assert.equal(MAX_GROUPS, 400)
    const cgs = createCardCgs({ dirs: { cards: root }, needCard: async () => {}, getCard: async () => ({}) })
    const groups = n => Array.from({ length: n }, (_, i) => ({ name: `组${i + 1}`, pictures: [PNG] }))
    const first = await cgs.bring('card1', groups(250))
    assert.equal(first.groups, 250)
    assert.deepEqual(first.skipped, [])
    // 已有的组原地换掉不占新位置；新的只收到 400 为止
    const second = await cgs.bring('card1', [...groups(250), ...groups(420).slice(250)])
    assert.equal(second.groups, 400)
    assert.equal(second.skipped.length, 20)
    assert.equal(second.skipped[0], '组401')
    assert.equal((await cgs.read('card1')).length, 400)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
