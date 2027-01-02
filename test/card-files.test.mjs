// 附带文件 (plans/97, server/card-files.mjs): what a card's scripts read by name, a model or a sound. In with a card pack and
// out with one; read by the card's own frames and never run as a page; a pack that lacks one turned down, the card as it
// was; an update that leaves nothing of the older set behind, and does not write what it has; and with the card's folder
// into a backup, the bin, and over a sync.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { MAX_CARD_FILES, MAX_FILES_BYTES, cleanFileIndex, cleanFileName } from '../web/shared/card-files.js'
import { frameAssets } from '../web/shared/frame-assets.js'
import { crcOf, zipEntries as writeZip } from '../server/update/zip.mjs'
import { zipEntries } from '../web/shared/zip.js'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { toCicapack } from '../server/workshop/publish.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { PNG, instance, pairedPair } from './sync-helpers.mjs'

const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '窗边来信', first_mes: '灯亮着。', extensions: {} } }
const MAID = Buffer.from('glTF' + 'm'.repeat(5000))
const files = { 角色: ['maid.glb', MAID], '动作/坐下': ['sit.bin', Buffer.from([1, 2, 3])], 说明: ['page.html', Buffer.from('<script>alert(1)</' + 'script>')] }
/** A pack: { name: [file in the zip, bytes or null for one left out] }. */
function packOf(set, { parts = ['files'], card = CARD, fields = {} } = {}) {
  const manifest = { format: 'cicatavern-card-pack', version: 1, name: card.data.name, card: 'card.json', parts, files: Object.fromEntries(Object.entries(set).map(([name, [file]]) => [name, file])), ...fields }
  const entries = [['card.json', Buffer.from(JSON.stringify(card))], ['cicatavern-pack.json', Buffer.from(JSON.stringify(manifest))], ...Object.values(set).filter(([, data]) => data).map(([file, data]) => [`files/${file}`, data])]
  return writeZip(entries.map(([name, data]) => ({ name, data, when: new Date(), crc: crcOf(data) })))
}
function helpers(app) {
  const bring = async (data, replace) => {
    const res = await fetch(`${app.base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: data })
    const read = await res.json()
    return res.ok ? app.call('/api/cards/import', { method: 'POST', body: { pack: read.pack, ...(replace ? { replace } : {}) } }) : { status: res.status, body: read }
  }
  const view = async id => {
    const chat = await app.ok('/api/chats', { method: 'POST', body: { cardId: id } })
    const info = await app.ok(`/api/chats/${chat.id}/frame-info`)
    return frameAssets(info.assets, { cardId: id, origin: app.base, key: info.avatarKey }, { normalize: String, match: () => null, faces: {} })
  }
  return { bring, view, folder: id => readdir(app.file(`cards/${id}/files`)).catch(() => []) }
}

test('a file\'s name is cleaned, may have a part of its own, and a list someone edited is kept to what can be there', () => {
  assert.equal(cleanFileName('  动作/坐\n  下  '), '动作/坐 下')
  assert.equal(cleanFileName('a\\b:c*?"<>|'), 'abc')
  assert.equal(cleanFileName('长'.repeat(100)).length, 80)
  assert.equal(cleanFileName(' __proto__ '), '')
  const good = { file: `${'a'.repeat(40)}.glb`, size: 3 }
  assert.deepEqual(cleanFileIndex({ 好: good, 坏: { file: '../x.glb' }, 空: null, '': good }), { 好: good })
  assert.deepEqual(cleanFileIndex([good]), {})
  assert.equal(Object.keys(cleanFileIndex(Object.fromEntries(Array.from({ length: MAX_CARD_FILES + 5 }, (_, i) => [`${i}`, good])))).length, MAX_CARD_FILES)
})

test('in with a pack, read by the card\'s own frames as data, out with a pack again', async t => {
  const app = await instance(t)
  const { bring, view } = helpers(app)
  const { body: card } = await bring(packOf(files))
  assert.equal(card.arrived.files, 3)
  const assets = await view(card.id)
  assert.deepEqual(assets.assetIndex().files.map(one => [one.name, one.type, one.size]), [['角色', 'model/gltf-binary', MAID.length], ['动作/坐下', 'application/octet-stream', 3], ['说明', 'application/octet-stream', files.说明[1].length]])
  assert.equal(assets.assetUrl({ file: '没有' }), '')
  const url = assets.assetUrl({ file: ' 角色 ' })
  const whole = await fetch(url)
  assert.equal(whole.headers.get('access-control-allow-origin'), '*')
  assert.ok(Buffer.from(await whole.arrayBuffer()).equals(MAID))
  // A page in it is bytes, not a page of the app's.
  const page = await fetch(assets.assetUrl({ file: '说明' }))
  assert.deepEqual([page.headers.get('content-type'), page.headers.get('x-content-type-options')], ['application/octet-stream', 'nosniff'])
  const piece = await fetch(url, { headers: { range: 'bytes=0-3' } })
  assert.deepEqual([piece.status, await piece.text()], [206, 'glTF'])
  const other = (await bring(packOf(files, { card: { ...CARD, data: { ...CARD.data, name: '别的卡' } } }))).body
  const foreign = new URL((await view(other.id)).assetUrl({ file: '角色' })).searchParams.get('fk')
  assert.equal((await fetch(url.replace(/fk=\w+/, `fk=${foreign}`))).headers.get('access-control-allow-origin'), null, 'another card\'s key')
  assert.equal((await fetch(url.replace(/[0-9a-f]{40}/, '0'.repeat(40)))).status, 404)

  const survey = await app.ok(`/api/cards/${card.id}/pack`)
  assert.deepEqual(survey.parts.find(part => part.key === 'files'), { key: 'files', count: 3, bytes: MAID.length + 3 + files.说明[1].length })
  const made = await app.ok(`/api/cards/${card.id}/pack`, { method: 'POST', body: { include: ['files'] } })
  const zip = Buffer.from(await (await fetch(app.base + made.path)).arrayBuffer())
  assert.equal(zipEntries(zip).filter(one => one.name.startsWith('files/')).length, 3)
  const back = (await bring(zip)).body
  assert.equal(back.arrived.files, 3)
  assert.ok(Buffer.from(await (await fetch((await view(back.id)).assetUrl({ file: '角色' }))).arrayBuffer()).equals(MAID))
})

test('a pack without one of its files is turned down before the card is touched; an update leaves nothing of the older set', async t => {
  const app = await instance(t)
  const { bring, view, folder } = helpers(app)
  const { body: card } = await bring(packOf(files))
  const before = (await folder(card.id)).sort()
  for (const [set, said] of [
    [{ 角色: ['maid.glb', null] }, /「角色」/],
    [{ 角色: ['../maid.glb', MAID] }, /「角色」/],
    [{ 'a:b': ['x.bin', MAID] }, /名字/],
    [Object.fromEntries(Array.from({ length: MAX_CARD_FILES + 1 }, (_, i) => [`第${i}个`, ['x.bin', null]])), /最多/],
  ]) {
    const answer = await bring(packOf(set), card.id)
    assert.equal(answer.status, 400)
    assert.match(answer.body.error, said)
  }
  assert.deepEqual((await folder(card.id)).sort(), before)
  // One file as it was, one new: the first is not written again, the rest are gone.
  const kept = before.find(name => name.endsWith('.glb'))
  const was = (await stat(app.file(`cards/${card.id}/files/${kept}`))).mtimeMs
  const next = await bring(packOf({ 角色: ['renamed.glb', MAID], 声音: ['song.mp3', Buffer.from('ID3')] }), card.id)
  assert.equal(next.status, 200)
  const now = await folder(card.id)
  assert.equal(now.length, 2)
  assert.ok(now.includes(kept))
  assert.equal((await stat(app.file(`cards/${card.id}/files/${kept}`))).mtimeMs, was)
  assert.deepEqual((await view(card.id)).assetIndex().files.map(one => one.name), ['角色', '声音'])
  // A new version that says nothing of files goes on with them, in the same card or beside it.
  await bring(packOf({}, { parts: [] }), card.id)
  assert.equal((await folder(card.id)).length, 2)
  const beside = (await app.ok('/api/cards/import', { method: 'POST', body: { filename: 'x.json', data: Buffer.from(JSON.stringify(CARD)).toString('base64') } }))
  assert.deepEqual((await view(beside.id)).assetIndex().files?.map(one => one.name), ['角色', '声音'])
})

test('a pack declaring files needs a nonempty map of names to strings before it can replace a card', async t => {
  const app = await instance(t)
  const { bring, folder } = helpers(app)
  const { body: card } = await bring(packOf(files))
  const before = await folder(card.id)
  for (const value of [undefined, null, [], 'maid.glb', {}, { 角色: ['maid.glb'] }]) {
    const answer = await bring(packOf(files, { fields: { files: value } }), card.id)
    assert.equal(answer.status, 400)
    assert.match(answer.body.error, /parts.*files/)
    assert.deepEqual(await folder(card.id), before)
  }
})

test('a damaged attachment stops both an update and a new import before the card is saved', async t => {
  const app = await instance(t)
  const { bring } = helpers(app)
  const { body: card } = await bring(packOf(files))
  const before = await readFile(app.file(`cards/${card.id}/card.json`))
  const ids = await readdir(app.file('cards'))
  const broken = packOf(files, { card: { ...CARD, data: { ...CARD.data, first_mes: '新的开场白' } } })
  const at = broken.indexOf(files.说明[1])
  assert.ok(at > 0)
  broken[at] ^= 1
  for (const replace of [card.id, null]) {
    const answer = await bring(broken, replace)
    assert.equal(answer.status, 400)
    assert.match(answer.body.error, /附带文件「说明」读不出来，包可能坏了/)
    assert.deepEqual(await readFile(app.file(`cards/${card.id}/card.json`)), before)
    assert.deepEqual(await readdir(app.file('cards')), ids)
  }
})

test('one at a time: put in, in the place of one of that name, called something else, taken out; nothing of it is left on disk', async t => {
  const app = await instance(t)
  const { bring, folder } = helpers(app)
  const { body: card } = await bring(packOf({ 角色: ['maid.glb', MAID] }))
  const at = `${app.base}/api/cards/${card.id}/files`
  const put = async (name, ext, body, headers = { 'x-agent-tavern': '1' }) => {
    const res = await fetch(`${at}?name=${encodeURIComponent(name)}&ext=${ext}`, { method: 'PUT', headers, body })
    return { status: res.status, body: await res.json() }
  }
  const names = answer => answer.body.files.map(one => `${one.name}:${one.size}`)
  assert.deepEqual(names(await put('动作/坐下', 'bin', Buffer.from('abc'))), [`角色:${MAID.length}`, '动作/坐下:3'])
  assert.deepEqual(names(await put('动作/坐下', 'bin', Buffer.from('abcd'))), [`角色:${MAID.length}`, '动作/坐下:4'])
  assert.equal((await folder(card.id)).length, 2, 'the one it took the place of is gone')
  // The same bytes under two names: one file on disk, there till neither names it.
  await put('又一份', 'bin', Buffer.from('abcd'))
  assert.equal((await folder(card.id)).length, 2)
  const renamed = await app.ok(`/api/cards/${card.id}/files/rename`, { method: 'POST', body: { from: '角色', to: '铃兰' } })
  assert.deepEqual(renamed.files.map(one => one.name), ['铃兰', '动作/坐下', '又一份'])
  await app.ok(`/api/cards/${card.id}/files/${encodeURIComponent('动作/坐下')}`, { method: 'DELETE' })
  assert.equal((await folder(card.id)).length, 2)
  const left = await app.ok(`/api/cards/${card.id}/files/${encodeURIComponent('又一份')}`, { method: 'DELETE' })
  assert.deepEqual([left.files.map(one => one.name), (await folder(card.id)).length], [['铃兰'], 1])
  for (const [answer, status] of [[await put('a:b', 'bin', 'x'), 400], [await put('好', '', 'x'), 400], [await put('好', 'bin', ''), 400], [await put('好', 'bin', 'x', {}), 403], [await app.call(`/api/cards/${card.id}/files/rename`, { method: 'POST', body: { from: '没有', to: '甲' } }), 404]]) {
    assert.equal(answer.status, status, JSON.stringify(answer.body))
  }
  assert.equal((await folder(card.id)).length, 1, 'nothing half written stays')
  // Over what a card may have in all: said, with the reason, and the connection kept.
  const list = app.file(`cards/${card.id}/files.json`)
  const was = await readFile(list, 'utf8')
  const { files } = JSON.parse(was)
  await writeFile(list, JSON.stringify({ files: { ...files, 铃兰: { ...files.铃兰, size: MAX_FILES_BYTES - 1000 } } }))
  const over = await put('再来一份', 'bin', Buffer.alloc(2_000_000))
  assert.deepEqual([over.status, /合计太大/.test(over.body.error)], [413, true])
  await writeFile(list, was)
  // 界面图 by the same window: its name.
  await app.ok(`/api/cards/${card.id}/images`, { method: 'PUT', body: { name: '地板', image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const pictures = await app.ok(`/api/cards/${card.id}/images/rename`, { method: 'POST', body: { from: '地板', to: '木地板' } })
  assert.deepEqual(Object.keys(pictures.images), ['木地板'])
})

test('卡的文件 (the card\'s ⋯): picked there, seen there, and the card can take it', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 60000 }, async t => {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const { body: card } = await helpers(app).bring(packOf({}, { parts: [] }))
  await app.ok('/api/chats', { method: 'POST', body: { cardId: card.id } })
  const here = await mkdtemp(path.join(tmpdir(), 'card-files-'))
  t.after(() => rm(here, { recursive: true, force: true }))
  const [maid, floor] = ['maid.glb', '木地板.png'].map(name => path.join(here, name))
  await writeFile(maid, MAID)
  await writeFile(floor, PNG)
  const page = await openPage(`${app.base}/?mute`, { width: 1200, height: 900 })
  t.after(() => page.close())
  await page.until("document.querySelector('#card-list li.active, #card-list .active')", 15000)
  await page.clickWhen("document.querySelector('#card-list .item-more')", 8000)
  await page.clickWhen("[...document.querySelectorAll('button, [role=menuitem]')].find(one => one.textContent.trim().startsWith('卡的文件'))", 8000)
  await page.until("document.querySelector('dialog.card-files[open]')", 8000)
  const pick = async (nth, file) => {
    const { root } = await page.cdp('DOM.getDocument', { depth: -1 })
    const { nodeIds } = await page.cdp('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'dialog.card-files input[type=file]' })
    await page.cdp('DOM.setFileInputFiles', { nodeId: nodeIds[nth], files: [file] })
  }
  const names = "[...document.querySelectorAll('.card-files-name')].map(one => one.value).join()"
  await pick(0, maid)
  await page.until(`${names} === 'maid'`, 8000)
  await pick(1, floor)
  await page.until(`${names} === 'maid,木地板'`, 8000)
  await page.evaluate("(box => { box.value = '角色'; box.dispatchEvent(new Event('change')) })(document.querySelector('.card-files-name'))")
  await page.until(`${names} === '角色,木地板'`, 8000)
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'card-files.png'), await page.screenshot())
  const assets = await helpers(app).view(card.id)
  assert.ok(Buffer.from(await (await fetch(assets.assetUrl({ file: '角色' }))).arrayBuffer()).equals(MAID))
  assert.equal((await fetch(assets.assetUrl({ image: '木地板' }))).status, 200)
})

test('with the card: into the bin and back, into a backup, and over to another device', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const { bring, folder } = helpers(a)
  const { body: card } = await bring(packOf(files))
  const { changeId } = await a.ok(`/api/cards/${card.id}`, { method: 'DELETE' })
  assert.deepEqual(await folder(card.id), [])
  await a.ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} })
  assert.equal((await folder(card.id)).length, 3)
  const made = await a.ok('/api/backup/export', { method: 'POST', body: { include: ['cards'] } })
  const zip = Buffer.from(await (await fetch(a.base + made.path)).arrayBuffer())
  assert.equal(zipEntries(zip).filter(one => one.name.startsWith(`data/cards/${card.id}/files/`)).length, 3)
  assert.ok(zipEntries(zip).some(one => one.name === `data/cards/${card.id}/files.json`))
  await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  const there = helpers(b)
  assert.deepEqual((await there.folder(card.id)).sort(), (await folder(card.id)).sort())
})

test('the workshop does not take them yet: the kit\'s check tells the author', async () => {
  const { findings } = await checkItemFile({ type: 'card', name: 'card.cicapack', data: await toCicapack(packOf(files)) })
  assert.equal(findings.find(found => found.code === 'pack-files')?.level, 'warn')
  const lacking = await checkItemFile({ type: 'card', name: 'card.cicapack', data: await toCicapack(packOf({ 角色: ['maid.glb', null] })) })
  assert.match(lacking.findings.find(found => found.code === 'pack-files-wrong').message, /「角色」/)
  const without = await checkItemFile({ type: 'card', name: 'card.cicapack', data: await toCicapack(packOf({}, { parts: [] })) })
  assert.ok(!without.findings.some(found => found.code === 'pack-files'))
})

test('a rename winning a sync merge keeps the bytes deleted on the other device, for files and pictures', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const { body: card } = await helpers(a).bring(packOf({ 信: ['letter.bin', MAID] }))
  const at = `/api/cards/${card.id}`
  await a.ok(at + '/images', { method: 'PUT', body: { name: '灯', image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const peer = `/api/sync/peers/${idOfA}`
  await b.ok(peer + '/now', { method: 'POST' })
  for (const [kind, name, keep, drop] of [['files', '信', a, b], ['images', '灯', b, a]]) {
    await keep.ok(`${at}/${kind}/rename`, { method: 'POST', body: { from: name, to: '新' + name } })
    await drop.ok(`${at}/${kind}/${encodeURIComponent(name)}`, { method: 'DELETE' })
  }
  assert.equal((await b.ok(peer + '/now', { method: 'POST' })).conflicts, 1)
  const picks = { [JSON.stringify([`f:cards/${card.id}/images.json`])]: 'mine' }
  await b.ok(peer + '/resolve', { method: 'POST', body: { key: 'card:' + card.id, action: 'merge', side: 'theirs', picks } })
  for (const device of [a, b]) {
    const dir = `cards/${card.id}`
    const list = async kind => JSON.parse(await readFile(device.file(`${dir}/${kind}.json`), 'utf8'))[kind]
    assert.deepEqual(await readFile(device.file(`${dir}/files/${(await list('files')).新信.file}`)), MAID)
    assert.deepEqual(await readFile(device.file(`${dir}/images/${(await list('images')).新灯}`)), PNG)
  }
})

test('temporary-looking extensions and arbitrary JSON survive backup and sync as card files', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const set = { 甲: ['a.tmp', MAID], 乙: ['b.bak', PNG], 丙: ['c.json', Buffer.from('42')], 丁: ['d.json', Buffer.from('\uFEFF{}')] }
  const { body: card } = await helpers(a).bring(packOf(set))
  const dir = `cards/${card.id}/files`
  const { files } = JSON.parse(await readFile(a.file(dir + '.json'), 'utf8'))
  for (const name of ['甲', '乙']) assert.match(files[name].file, /\.bin$/)
  const made = await a.ok('/api/backup/export', { method: 'POST', body: { include: ['cards'] } })
  const zip = zipEntries(Buffer.from(await (await fetch(a.base + made.path)).arrayBuffer()))
  await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  for (const [name, { file }] of Object.entries(files)) {
    assert.ok(zip.some(entry => entry.name === `data/${dir}/${file}`))
    assert.deepEqual(await readFile(b.file(`${dir}/${file}`)), set[name][1])
  }
})

test('a pack reports only the sets it will replace on the previous card', async t => {
  const app = await instance(t)
  const survey = async parts => {
    const body = packOf(files, { parts, fields: { images: {} } })
    const res = await fetch(app.base + '/api/card-packs', { method: 'POST', headers: { 'x-agent-tavern': '1' }, body })
    return (await res.json()).replaces
  }
  const both = ['files', 'images']
  assert.deepEqual(await survey(both), [])
  const { body: card } = await helpers(app).bring(packOf(files))
  assert.deepEqual(await survey(both), ['files'])
  await app.ok(`/api/cards/${card.id}/images`, { method: 'PUT', body: { name: '灯', image: `data:image/png;base64,${PNG.toString('base64')}` } })
  for (const parts of [both, ['images'], ['files'], []]) assert.deepEqual(await survey(parts), parts)
})

test('the update question names just the sets that will be replaced', { skip: !browserPath(), timeout: 60000 }, async t => {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const { body: card } = await helpers(app).bring(packOf(files))
  await app.ok(`/api/cards/${card.id}/images`, { method: 'PUT', body: { name: '灯', image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const page = await openPage(app.base + '/?mute', { width: 1200, height: 900 })
  t.after(() => page.close())
  await page.until("document.querySelector('#card-list .item-more')", 15000)
  const { root } = await page.cdp('DOM.getDocument')
  const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#import-input' })
  for (const parts of [['files'], ['images'], ['files', 'images'], []]) {
    const file = app.file('again.zip')
    await writeFile(file, packOf(files, { parts, fields: { images: {} } }))
    await page.cdp('DOM.setFileInputFiles', { nodeId, files: [file] })
    await page.until("document.querySelector('.ask-replace[open]')")
    const note = await page.evaluate("document.querySelector('.ask-replace-choice.primary').textContent")
    assert.equal(note.includes('附带文件'), parts.includes('files'), note)
    assert.equal(note.includes('界面图'), parts.includes('images'), note)
    assert.equal(note.includes('整套换成包里的') && note.includes('卡的文件'), Boolean(parts.length), note)
    await page.clickWhen("document.querySelector('.ask-replace .btn')")
    await page.until("!document.querySelector('.ask-replace')")
  }
})
