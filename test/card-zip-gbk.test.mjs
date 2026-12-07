// A card zip made on Chinese Windows (some file names GBK, not UTF-8), on a device with no GBK decoder (the phone's
// Node 18 has no full ICU; 用户 2026-12-07:「我怎么手机上导入不了星纹录 zip 了？」). Imported by the player from
// the 导入 box it comes in, the card and its pictures (what a pack refers to is named in ASCII); installed from the
// workshop, the same pack is refused in words, as its names are checked against its files.json.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import http from 'node:http'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { zipSource } from '../server/workshop/zip-source.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
// 说明.txt in GBK: what a Windows zip tool writes, without the UTF-8 flag.
const GBK_NAME = Buffer.concat([Buffer.from([0xcb, 0xb5, 0xc3, 0xf7]), Buffer.from('.txt')])

/** A zip written by hand: { name (string or bytes), data, utf8 }, stored. */
function handZip(entries) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.isBuffer(entry.name) ? entry.name : Buffer.from(entry.name)
    const flags = entry.utf8 === false ? 0 : 0x0800
    const crc = crc32(entry.data) >>> 0
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(flags, 8)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(entry.data.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, name, entry.data)
    centrals.push(central, name)
    offset += 30 + name.length + entry.data.length
  }
  const dir = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, dir, end])
}

/** 星纹录's kind of zip: the card, its manifest, an interface picture, a GBK-named note; files.json for the workshop. */
function packZip() {
  const files = [
    { name: 'card.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '星纹录', description: '魔纹的故事。', first_mes: '你醒了。', extensions: {} } }) },
    { name: 'cicatavern-pack.json', data: Buffer.from(JSON.stringify({ format: 'cicatavern-card-pack', version: 1, name: '星纹录', card: 'card.png', parts: ['images'], images: { 横幅: 'banner.png' } })) },
    { name: 'images/banner.png', data: PNG },
    { name: GBK_NAME, data: Buffer.from('作者的说明'), utf8: false },
  ]
  // files.json lists the GBK note by its name as written (bytes read as latin1 here would not match on any device):
  // a workshop pack can only be checked where that name is read right.
  const listed = files.map(file => ({ path: Buffer.isBuffer(file.name) ? new TextDecoder('gbk').decode(file.name) : file.name, size: file.data.length, sha256: createHash('sha256').update(file.data).digest('hex') }))
  return handZip([...files, { name: 'files.json', data: Buffer.from(JSON.stringify({ format: 'cicatavern-pack-files', version: 1, files: listed })) }])
}

/** `run` with no GBK decoder (a phone's Node without full ICU). */
async function withoutGbk(run) {
  const Real = globalThis.TextDecoder
  globalThis.TextDecoder = class extends Real {
    constructor(label, options) {
      if (String(label).toLowerCase() === 'gbk') throw new RangeError('no gbk')
      super(label, options)
    }
  }
  try {
    return await run()
  } finally {
    globalThis.TextDecoder = Real
  }
}

test('without a GBK decoder: a card zip with GBK names comes in from the 导入 box, its picture too; the workshop\'s reading of it is refused in words', async t => {
  const bytes = packZip()
  // The same pack offered by a source (its header made where GBK is read).
  const files = buildSource({ items: [{ meta: { id: 'someone.mowen', type: 'card', name: '星纹录', version: '1.0.0', rating: 'all', fileName: 'someone.mowen-1.0.0.cicapack' }, bytes }], privateKeyPem: KEYS.privateKeyPem })
  const source = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  t.after(() => { source.closeAllConnections?.(); source.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-gbk-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${source.address().port}` }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST', {})
  await call('/api/workshop/refresh', 'POST')

  await withoutGbk(async () => {
    // The 导入 box (web/card-pack.js importCardPack): the zip sent as it is, then imported by its token.
    const res = await fetch(`${root}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: bytes })
    const sent = await res.json()
    assert.equal(res.status, 200, JSON.stringify(sent))
    assert.equal(sent.name, '星纹录')
    const card = await call('/api/cards/import', 'POST', { pack: sent.pack })
    assert.equal(card.status, 200, JSON.stringify(card.body))
    assert.equal(card.body.name, '星纹录')
    assert.equal(card.body.arrived.images, 1, 'its picture, named in ASCII, came in')
    assert.ok((await readdir(path.join(dataRoot, 'cards', card.body.id, 'images'))).length >= 1)

    // The workshop: the same pack is refused, its names unreadable here (they are checked against its files.json).
    const installed = await call('/api/workshop/items/someone.mowen/install', 'POST', {})
    assert.equal(installed.status, 400, JSON.stringify(installed.body))
    assert.match(installed.body.error, /文件名不是 UTF-8 编码/)
    // The reader's two ways, side by side: strict (the workshop's) refuses, the player's own reads the names garbled.
    await assert.rejects(zipSource(bytes), /UTF-8|GBK/)
    const loose = await zipSource(bytes, { strict: false })
    assert.equal(loose.entries.length, 5)
    await loose.close()
  })
})
