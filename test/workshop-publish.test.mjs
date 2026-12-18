// 工坊 M3 (plans/19): the author key, 文件包, logging in and 发布到工坊 against a backend on this machine. The backend
// here is a small stand-in that keeps to API.md (the real one is its own repository); nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, createPublicKey, verify } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { createAuthorKey, authorFile } from '../server/workshop/author.mjs'
import { checkCicapack, toCicapack, FILES_LIST } from '../server/workshop/publish.mjs'
import { keyPrint, newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { zipParts, crcOf } from '../server/update/zip.mjs'
import { zipEntries } from '../web/shared/zip.js'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const zipOf = files => Buffer.concat(zipParts(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) }))).parts)

/** The app in a browser, started (openPage waits for that, its 更新说明 seen), closed with the test. */
async function appPage(t, base) {
  const page = await openPage(`${base}/?mute`)
  t.after(() => page.close())
  return page
}

/**
 * The radios picked on 填信息 (分区 once a 分级 is, and the terms), each clicked until it holds: in one go, so a step
 * drawn again in between does not lose a click.
 */
const PICK_RADIOS = "(() => { const picks = ['input[name=zone][value=sfw]', 'input[name=terms-repost][value=no]', 'input[name=terms-remix][value=yes]', 'input[name=terms-credit][value=yes]'].map(pick => document.querySelector('.ws-publish ' + pick)); for (const one of picks) if (one && !one.checked) one.click(); return picks.every(one => one?.checked) })()"

async function scratch(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'tavern-publish-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

test('the author key: made once, signs, travels locked with a passphrase, and a new one keeps the old aside', async t => {
  const root = await scratch(t)
  const author = createAuthorKey(root)
  assert.equal(await author.status(), null)
  const key = await author.ensure()
  assert.equal((await author.ensure()).print, key.print, 'made once')
  assert.equal(key.print, keyPrint(key.publicKey))
  assert.equal('privateKeyPem' in key, false, 'the private half is never handed out')
  const signature = await author.sign(Buffer.from('投稿单'))
  const publicKey = createPublicKey({ key: Buffer.from(key.publicKey, 'base64'), format: 'der', type: 'spki' })
  assert.equal(verify(null, Buffer.from('投稿单'), publicKey, Buffer.from(signature, 'base64')), true)
  // Export, import elsewhere; a wrong passphrase or a short one is refused.
  await assert.rejects(author.exportKey('short'), /8/)
  const file = await author.exportKey('a long passphrase')
  assert.doesNotMatch(file, /PRIVATE KEY/, 'locked, not in the clear')
  const other = createAuthorKey(await scratch(t))
  await assert.rejects(other.importKey(file, 'wrong passphrase'), /口令不对/)
  assert.equal((await other.importKey(file, 'a long passphrase')).print, key.print)
  // 换一把钥匙: a new print, the old one among the former.
  const rotated = await author.rotate()
  assert.notEqual(rotated.print, key.print)
  assert.deepEqual(rotated.formerPrints, [key.print])
  assert.match(authorFile(root), /workshop[\\/]author\.json$/)
})

test('a 文件包 is checked against its files.json before anything in it is used', async t => {
  const pack = await toCicapack(zipOf({ 'card.png': PNG, 'cicatavern-pack.json': '{"format":"cicatavern-card-pack"}', 'scenes/a.png': PNG }))
  assert.equal(await checkCicapack(pack), pack)
  const entries = zipEntries(pack).map(entry => entry.name)
  assert.ok(entries.includes(FILES_LIST))
  // A file the list does not name; a path that goes up; a file changed after the list was made; one missing.
  const listed = name => JSON.stringify({ files: [{ path: 'card.png', size: PNG.length, sha256: sha(PNG) }, ...(name ? [{ path: name, size: 1, sha256: sha(Buffer.from('x')) }] : [])] })
  await assert.rejects(checkCicapack(zipOf({ 'card.png': PNG, 'extra.png': PNG, [FILES_LIST]: listed() })), /清单没写/)
  await assert.rejects(checkCicapack(zipOf({ 'card.png': PNG, '../evil.js': 'x', [FILES_LIST]: listed('../evil.js') })), /不安全/)
  await assert.rejects(checkCicapack(zipOf({ 'card.png': Buffer.concat([PNG, Buffer.from('!')]), [FILES_LIST]: listed() })), /对不上/)
  await assert.rejects(checkCicapack(zipOf({ [FILES_LIST]: listed() })), /少了/)
  await assert.rejects(checkCicapack(zipOf({ 'card.png': PNG })), /没有文件清单/)
})

/** A backend on this machine keeping to API.md, as far as logging in and 投稿 go. */
async function fakeBackend(t) {
  const state = { codes: new Map(), identity: null, token: null, keys: [], uploads: new Map(), submissions: [], mails: [] }
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks)
    const url = new URL(req.url, 'http://x')
    const route = url.pathname.replace(/^\/v1/, '')
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    // `state.refuse`: { route, status, body }: that route answers with this refusal (a file too big, a server down…).
    if (state.refuse && route.startsWith(state.refuse.route)) return json(state.refuse.status, state.refuse.body)
    const body = raw.length && !route.startsWith('/uploads/') ? JSON.parse(raw.toString('utf8')) : {}
    const authed = req.headers.authorization === `Bearer ${state.token}` && state.token
    if (route === '/login/email') {
      const ticket = `t${state.codes.size}`
      state.codes.set(ticket, '123456')
      state.mails.push(body.email)
      return json(200, { ticket })
    }
    if (route === '/login/email/verify') {
      if (state.codes.get(body.ticket) !== body.code) return json(400, { error: 'code', message: '验证码不对' })
      state.token = `tok-${Date.now()}`
      const created = !state.identity
      state.identity ??= { uid: 'u_1', handle: '', name: '新作者', since: '2026-12-04', keys: [], role: 'user' }
      return json(200, { token: state.token, identity: state.identity, created })
    }
    if (!authed) return json(401, { error: 'login', message: '先登录' })
    if (route === '/me' && req.method === 'GET') return json(200, { identity: state.identity, notices: 0 })
    if (route === '/me' && req.method === 'PUT') {
      if (body.handle) state.identity.handle = body.handle
      return json(200, { identity: state.identity })
    }
    if (route === '/keys') {
      const print = keyPrint(body.publicKey)
      state.keys.unshift(body.publicKey)
      state.identity.keys = [print, ...state.identity.keys.filter(one => one !== print)]
      return json(200, { identity: state.identity })
    }
    if (route === '/uploads') {
      const id = `up${state.uploads.size}`
      state.uploads.set(id, { ...body, chunks: [] })
      return json(200, { upload: id, chunkSize: 1024, chunks: Math.ceil(body.size / 1024) })
    }
    const piece = /^\/uploads\/([\w]+)\/(\d+)$/.exec(route)
    if (piece) {
      state.uploads.get(piece[1]).chunks[Number(piece[2])] = raw
      return json(200, { received: [] })
    }
    const done = /^\/uploads\/([\w]+)\/done$/.exec(route)
    if (done) {
      // `state.holdDone`: a promise the check waits on (a big file the backend takes a while to put together).
      await state.holdDone
      const upload = state.uploads.get(done[1])
      upload.bytes = Buffer.concat(upload.chunks)
      if (sha(upload.bytes) !== upload.sha256) return json(400, { error: 'hash', message: '对不上' })
      return json(200, { upload: done[1], size: upload.bytes.length, sha256: upload.sha256 })
    }
    if (route === '/submissions' && req.method === 'POST') {
      const form = JSON.parse(body.form)
      const key = createPublicKey({ key: Buffer.from(state.keys[0], 'base64'), format: 'der', type: 'spki' })
      if (form.author.publicKey !== state.keys[0] || !verify(null, Buffer.from(body.form), key, Buffer.from(body.signature, 'base64'))) return json(400, { error: 'signature', message: '签名不对' })
      if (!form.item.id.startsWith(`${state.identity.handle}.`)) return json(400, { error: 'id', message: '编号不对' })
      for (const file of form.files) if (state.uploads.get(body.uploads[file.name])?.bytes?.length !== file.size || sha(state.uploads.get(body.uploads[file.name]).bytes) !== file.sha256) return json(400, { error: 'files', message: '文件不对' })
      const submission = { id: `s${state.submissions.length + 1}`, itemId: form.item.id, version: form.item.version, name: form.item.name, status: 'queued', at: new Date().toISOString(), form, contact: body.contact }
      state.submissions.push(submission)
      return json(200, { submission: { id: submission.id, itemId: submission.itemId, version: submission.version, status: 'queued', at: submission.at } })
    }
    if (route === '/submissions' && req.method === 'GET') return json(200, { submissions: state.submissions.map(({ form, contact, ...rest }) => rest) })
    if (route === '/withdrawals') return json(200, { withdrawal: { id: 'w1', itemId: JSON.parse(body.statement).itemId, at: new Date().toISOString() } })
    if (route === '/notices') return json(200, { notices: [] })
    if (route === '/logout') return json(200, { ok: true })
    return json(404, { error: 'route', message: route })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.url = `http://127.0.0.1:${server.address().port}/v1`
  return state
}

async function tavern(t, { backend, sources = [] } = {}) {
  const dataRoot = await scratch(t)
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources, ...(backend ? { backend: [backend] } : {}) } })
  const server = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null), res }
  }
  return { app, call, base, dataRoot }
}

const INFO = { slug: 'yanhuiguan', name: '雁回关', summary: '边关武侠。', version: '1.0.0', rating: '15', zone: 'sfw', ratingWhy: ['暴力'], tags: ['武侠'], terms: { repost: false, remix: true, credit: true, source: '原创' } }

test('logging in, the 作者短名, and 发布到工坊: the 投稿单 is signed with the key registered, the files are sent in pieces and hold', async t => {
  const backend = await fakeBackend(t)
  const { call, dataRoot } = await tavern(t, { backend: backend.url })
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  assert.equal((await call('/api/workshop/account')).body.loggedIn, false)
  // Not logged in: submitting is refused; preparing says so.
  const prep = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'card', localId: card.id } })).body
  assert.equal(prep.loggedIn, false)
  assert.equal(prep.nextVersion, '1.0.0')
  const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
  assert.equal((await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '000000' } })).status, 400)
  const login = (await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })).body
  assert.equal(login.created, true)
  // The token is kept on this device, never shown to the page.
  assert.doesNotMatch(JSON.stringify((await call('/api/workshop/account')).body), /tok-/)
  assert.match(await readFile(path.join(dataRoot, 'workshop', 'session.json'), 'utf8'), /tok-/)
  await call('/api/workshop/me', { method: 'PUT', body: { handle: 'someone' } })
  // Missing the declaration, a rating or the license: refused in words.
  const refused = await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, rating: '' }, pledge: { ownWork: true } } })
  assert.match(refused.body.error, /分级/)
  assert.match((await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: {} } })).body.error, /声明/)
  const done = (await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true }, contact: 'qq 123' } })).body
  assert.equal(done.item.id, 'someone.yanhuiguan')
  assert.equal(backend.submissions.length, 1)
  const form = backend.submissions[0].form
  assert.equal(form.format, 'cicatavern-submission')
  assert.equal(form.item.rating, '15')
  assert.equal(form.item.zone, 'sfw')
  assert.deepEqual(form.files.map(file => file.role), ['main'])
  assert.equal(form.author.publicKey, backend.keys[0], 'the key here was registered first')
  assert.equal(backend.submissions[0].contact, 'qq 123')
  // 我的发布 lists it; the next 发布 of the same card is its next version, under the same id.
  const mine = (await call('/api/workshop/published')).body
  assert.equal(mine.submissions[0].status, 'queued')
  const again = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'card', localId: card.id } })).body
  assert.equal(again.nextVersion, '1.0.1')
  assert.equal(again.before.itemId, 'someone.yanhuiguan')
  assert.match((await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, slug: 'other' , version: '1.0.1' }, pledge: { ownWork: true } } })).body.error, /同一个条目编号/)
  assert.match((await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true } } })).body.error, /版本号要比/)
  // 撤回 goes as a statement signed with the key.
  assert.equal((await call('/api/workshop/withdraw', { method: 'POST', body: { itemId: 'someone.yanhuiguan' } })).body.withdrawal.itemId, 'someone.yanhuiguan')
})

test('只导出文件 without logging in: one file with the 投稿单, its signature and the card; 18+ needs the adult pledge', async t => {
  const { call } = await tavern(t)
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '夜', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  assert.match((await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, rating: '18', zone: 'nsfw-all' }, pledge: { ownWork: true }, handle: 'someone' } })).body.error, /成人投稿说明/)
  // Ticked before the 2026-12-07 lines (无码、真人、缩略图和预览图不能有裸露): those are not what is asked now.
  assert.match((await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, rating: '18', zone: 'nsfw-all' }, pledge: { ownWork: true, adult: '2026-12-1' }, handle: 'someone' } })).body.error, /成人投稿说明/)
  const made = (await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true }, handle: 'someone' } })).body
  assert.match(made.name, /^someone\.yanhuiguan-1\.0\.0\.cicasubmit$/)
  const zip = Buffer.from(await (await fetch(`${(await tavernBase(call))}${made.path}`)).arrayBuffer())
  const names = zipEntries(zip).map(entry => entry.name).sort()
  assert.deepEqual(names, ['files/someone.yanhuiguan-1.0.0.png', 'form.json', 'form.sig'])
  // A pack with code is not published.
  const set = (await call('/api/regex/sets', { method: 'POST', body: { name: '会运行的', scripts: [{ scriptName: 'x', findRegex: '/a/g', replaceString: '<img src=x onerror=alert(1)>' }] } })).body
  assert.match((await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'regex', localId: set.id } })).body.error, /带脚本的内容包/)
})

// The base address of the app a `call` talks to.
async function tavernBase(call) {
  const { res } = await call('/api/health')
  return new URL(res.url).origin
}

test('a 文件包 from the workshop installs the card with what it brought (here: its 正则集)', async t => {
  const keys = newKeyPair()
  const maker = await tavern(t)
  // Its own regex claims a print (someone else's, trusted maybe): a file read in says nothing about that (第七次复核 U2).
  const forged = 'f'.repeat(64)
  const card = (await maker.call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '机关城', description: 'x', first_mes: '你好。', extensions: { regex_scripts: [{ id: 'own-bar', scriptName: '卡的状态栏', findRegex: '/x/', replaceString: '【状态】', placement: [2], workshopPrint: forged }] } } }).toString('base64') } })).body
  // The page cannot mark one either: what it sends is saved without (第八次复核 V2).
  const set = (await maker.call('/api/regex/sets', { method: 'POST', body: { name: '去星号', scripts: [{ scriptName: '去星号', findRegex: '/\\*/g', replaceString: '', workshopPrint: forged }] } })).body
  assert.ok(set.scripts.every(script => !('workshopPrint' in script)))
  await maker.call(`/api/regex/sets/${set.id}/cards`, { method: 'PUT', body: { ids: [card.id] } })
  // The maker's 只导出文件 with the 正则集 ticked: its main file is the 文件包.
  const made = (await maker.call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, slug: 'machine-city', name: '机关城', rating: 'all' }, parts: ['regex'], pledge: { ownWork: true }, handle: 'qi' } })).body
  const zip = Buffer.from(await (await fetch(`${await tavernBase(maker.call)}${made.path}`)).arrayBuffer())
  const entry = zipEntries(zip).find(one => one.name.endsWith('.cicapack'))
  const pack = zip.subarray(entry.offset + 30 + zip.readUInt16LE(entry.offset + 26) + zip.readUInt16LE(entry.offset + 28)).subarray(0, entry.compressed)
  await checkCicapack(pack)
  // Served from a source, installed by another player.
  const files = buildSource({ items: [{ meta: { id: 'qi.machine-city', type: 'card', name: '机关城', version: '1.0.0', rating: 'all', fileName: 'qi.machine-city-1.0.0.cicapack' }, bytes: pack }], privateKeyPem: keys.privateKeyPem })
  const server = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const player = await tavern(t, { sources: [{ ...OFFICIAL, keys: [keys.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${server.address().port}` }] }] })
  await player.call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await player.call('/api/workshop/agree', { method: 'POST', body: {} })
  const item = (await player.call('/api/workshop/refresh', { method: 'POST' })).body.items[0]
  assert.equal(item.installable, true)
  const installed = await player.call('/api/workshop/items/qi.machine-city/install', { method: 'POST', body: {} })
  assert.equal(installed.status, 200, JSON.stringify(installed.body))
  const [cardThere] = (await player.call('/api/cards')).body
  assert.equal(cardThere.name, '机关城')
  const sets = (await player.call('/api/regex')).body.sets
  assert.equal(sets.length, 1)
  assert.deepEqual(sets[0].cardIds, [cardThere.id], 'the pack attaches its set to the card again')
  // 第七次复核 U2, U3 (the player's choice): its 正则集 are that workshop file's, whatever the file said; the card's own
  // regex says nothing where it is, and is that file's once it leaves the card.
  const print = createHash('sha256').update(pack).digest('hex')
  assert.ok(sets[0].scripts.length && sets[0].scripts.every(script => script.workshopPrint === print), JSON.stringify(sets[0].scripts))
  const own = (await player.call(`/api/cards/${cardThere.id}`)).body.regexScriptList
  assert.ok(own.length && own.every(script => !('workshopPrint' in script)))
  const out = (await player.call('/api/regex/transfer', { method: 'POST', body: { from: `card-${cardThere.id}`, to: 'global', ids: [own[0].id] } })).body
  assert.equal(out.to.scripts.at(-1).workshopPrint, print)
  // Exported again, none of it carries a mark (U6).
  await player.call('/api/regex/transfer', { method: 'POST', body: { from: 'global', to: `card-${cardThere.id}`, ids: [out.to.scripts.at(-1).id] } })
  const exported = (await player.call(`/api/cards/${cardThere.id}/export`)).body
  assert.ok(!JSON.stringify(exported).includes('workshopPrint'))
})

test('a new device on an account that has a key: logging in leaves the key alone, publishing asks before replacing it, withdrawing without a key says to import (the release check after b75e847)', async t => {
  const backend = await fakeBackend(t)
  // The account already has a key, from another device.
  const other = newKeyPair()
  backend.keys = [other.publicKey]
  backend.identity = { uid: 'u_1', handle: 'someone', name: '作者', since: '2026-12-04', keys: [keyPrint(other.publicKey)], role: 'user' }
  const login = async call => {
    const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
    return (await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })).body
  }

  // A device that made a key of its own and never registered it (换一把钥匙 while signed out, or 只导出文件): signing in
  // does not register it, so the other device's key stays the account's.
  const { call } = await tavern(t, { backend: backend.url })
  await call('/api/workshop/key/rotate', { method: 'POST' })
  const local = (await call('/api/workshop/account')).body.key.print
  await login(call)
  assert.deepEqual(backend.identity.keys, [keyPrint(other.publicKey)], 'logging in replaced no key')

  // Publishing asks first, and sends nothing until the player says so.
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  const asked = await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true } } })
  assert.equal(asked.status, 409)
  assert.equal(asked.body.needsConfirm, true)
  assert.deepEqual(asked.body.more, { replaceKey: true })
  assert.match(asked.body.error, /这会给账号换上这台设备的新钥匙/)
  assert.equal(backend.submissions.length, 0)
  assert.deepEqual(backend.identity.keys, [keyPrint(other.publicKey)])
  // Said yes: this device's key becomes the account's, and the work goes in signed with it.
  const done = await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: INFO, pledge: { ownWork: true }, replaceKey: true } })
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.equal(backend.identity.keys[0], local)
  assert.equal(backend.submissions.length, 1)
  // With the account's key here, the next one is not asked about (that the first still waits for review is said already).
  const next = await call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: card.id, info: { ...INFO, version: '1.0.1' }, pledge: { ownWork: true }, changes: '改了一点', replaceQueued: 's1' } })
  assert.equal(next.status, 200, JSON.stringify(next.body))

  // Another new device, no key at all: withdrawing says to import the key first (nothing sent).
  const fresh = await tavern(t, { backend: backend.url })
  await login(fresh.call)
  const withdrawn = await fresh.call('/api/workshop/withdraw', { method: 'POST', body: { itemId: 'someone.yanhuiguan', reason: '' } })
  assert.equal(withdrawn.status, 400)
  assert.match(withdrawn.body.error, /这台设备还没有作者钥匙.*导入/)
  // And publishing from it asks too (the account has a key; this device has none).
  const fromFresh = await fresh.call('/api/workshop/publish/submit', { method: 'POST', body: { type: 'card', localId: 'nothing-here', info: INFO, pledge: { ownWork: true } } })
  assert.equal(fromFresh.body.needsConfirm, true)
})

test('what the backend refuses comes in the app\'s own words, in the language asked, saying what to do next; one code for different refusals is told apart by its message', async t => {
  const { createBackend } = await import('../server/workshop/backend.mjs')
  const { withLanguage } = await import('../server/i18n.mjs')
  let answer = null
  const server = http.createServer((req, res) => {
    req.resume().on('end', () => {
      res.writeHead(answer.status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(answer.body))
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const root = await scratch(t)
  const backend = createBackend({ root, addresses: async () => [`http://127.0.0.1:${server.address().port}/v1`] })
  const refused = async (status, body, lang = 'zh') => {
    answer = { status, body }
    return withLanguage(lang, () => backend.registerKey('x').then(() => null, error => error))
  }
  // 作者钥匙 换下了: what to do, in Chinese and in English (no Chinese left).
  for (const message of ['不能重新启用已换下的钥匙', '请使用当前作者钥匙']) {
    const zh = await refused(409, { error: message.startsWith('不能') ? 'key-retired' : 'key', message })
    assert.match(zh.message, /这台设备的作者钥匙已经被换下了.*导入现在在用的那把/)
    assert.equal(zh.code, message.startsWith('不能') ? 'key-retired' : 'key', 'the code is kept')
    const en = await refused(409, { error: 'key', message }, 'en')
    assert.match(en.message, /^This device's author key has been replaced/)
    assert.doesNotMatch(en.message, /[一-鿿]/)
  }
  // `code`: the e-mail code and the third-party login's are different things.
  assert.match((await refused(400, { error: 'code', message: '验证码错误' })).message, /最新那封邮件里的 6 位数字/)
  assert.match((await refused(400, { error: 'code', message: '确认码不对' })).message, /登录网页上显示的 6 位码/)
  // `nameless`: reporting is not commenting.
  assert.match((await refused(400, { error: 'nameless', message: '先起个昵称再举报' })).message, /先起个昵称再举报/)
  assert.doesNotMatch((await refused(400, { error: 'nameless', message: '先起个昵称再举报' })).message, /评论/)
  // `handle`: not set yet is not a bad handle.
  assert.match((await refused(400, { error: 'handle', message: '请先设置作者短名' })).message, /先在「我的发布」里设定作者短名/)
  // Waiting: in days, singular in English.
  assert.match((await refused(429, { error: 'name-cooldown', message: '昵称每 30 天只能更改一次', retryAfter: 86400 }, 'en')).message, /again in 1 day$/)
  // Anything the app has no words for: the backend's own, as before.
  assert.equal((await refused(400, { error: 'odd', message: '新的拒绝理由' })).message, '新的拒绝理由')
})

test('the submit page on a new device: 先去导入 closes it and opens 我的发布; 换成新钥匙并提交 sends it, and it shows 待审核 (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const backend = await fakeBackend(t)
  const other = newKeyPair()
  backend.keys = [other.publicKey]
  backend.identity = { uid: 'u_1', handle: 'someone', name: '作者', since: '2026-12-04', keys: [keyPrint(other.publicKey)], role: 'user' }
  const { app, call, base } = await tavern(t, { backend: backend.url })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
  await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })
  await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })

  const page = await appPage(t, base)
  const { until } = page
  // What the page shows, for a failure's message: the windows open, their headings, the toasts.
  const seen = () => page.evaluate(`JSON.stringify({ dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.className), headings: [...document.querySelectorAll('dialog[open] h2, dialog[open] h3')].map(h => h.textContent).slice(0, 12), toasts: [...document.querySelectorAll('.toast')].map(n => n.textContent.trim()).filter(Boolean).slice(0, 5) })`).catch(() => '')
  const waitFor = (expression, ms) => until(expression, ms).catch(async error => { throw new Error(`${error.message}\n${await seen()}`) })
  // The windows this test opened, closed.
  const closeAll = async () => {
    await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
    await waitFor("!document.querySelector('dialog[open]')")
  }
  // Found and clicked in one go, once it is there: the window may draw itself again between a look and a click.
  const clickWhen = found => page.clickWhen(found).catch(async error => { throw new Error(`${error.message}\n${await seen()}`) })
  const click = selector => clickWhen(`document.querySelector(${JSON.stringify(selector)})`)
  const clickText = (scope, text) => clickWhen(`[...document.querySelectorAll(${JSON.stringify(`${scope} button`)})].find(b => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled)`)
  // The publish window's step, by its heading: every move waits for the one it leads to, never for a set time.
  const stepIs = title => `[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === ${JSON.stringify(title)})`
  const next = async title => {
    await click('.ws-publish .ws-actions .btn.primary:not(:disabled)')
    await waitFor(stepIs(title))
  }
  // From 发布 in the workshop window to the 提交 step, filled in as a player would; what it asks then, read in the same
  // go as it is there.
  const toSubmit = async () => {
    await closeAll()
    // The start opens the last card's chat first; 发布… asked for while it does is turned away (正在切换角色卡), as an editor is.
    await until("document.querySelector('#card-list .active')")
    await click('#workshop-open')
    await click('.workshop-dialog[open] .ws-publish-open')
    await click('.workshop-dialog[open] .ws-pick .btn')
    // 检查 (no errors on this card), then 填信息 (the card has no scripts: no 脚本 step).
    await until(stepIs('检查'))
    await next('填信息')
    await page.evaluate(`(() => {
      const fill = (label, value) => {
        const field = [...document.querySelectorAll('.ws-publish .ws-field')].find(one => one.querySelector('span')?.textContent === label)
        const input = field.querySelector('input, textarea')
        input.value = value
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      fill('条目名', 'yanhuiguan')
      fill('名字', '雁回关')
      fill('一句话简介', '边关武侠。')
      fill('来源', '原创')
      document.querySelector('.ws-publish input[name=rating][value="15"]').click()
    })()`)
    await waitFor(PICK_RADIOS)
    await next('声明')
    await click('dialog.ws-publish[open] .ws-block input[type=checkbox]')
    await until("document.querySelector('dialog.ws-publish[open] .ws-block input[type=checkbox]').checked")
    await next('提交')
    await clickText('.ws-publish', '提交审核')
    return page.once("document.querySelector('.ws-publish .ws-key-choice')", "document.querySelector('.ws-publish .ws-key-choice').textContent")
  }

  // Asked, with the reason; nothing sent yet.
  assert.match(await toSubmit(), /这会给账号换上这台设备的新钥匙.*先去导入.*换成新钥匙并提交/)
  assert.equal(backend.submissions.length, 0)
  // 先去导入: the publish window goes, 我的发布 opens on the author key.
  await clickText('.ws-publish', '先去导入')
  await until("!document.querySelector('dialog.ws-publish[open]')")
  await until("[...document.querySelectorAll('.workshop-dialog h3')].some(h => h.textContent === '作者钥匙')")
  assert.equal(backend.submissions.length, 0, 'still nothing sent')
  assert.deepEqual(backend.identity.keys, [keyPrint(other.publicKey)], 'the account keeps its key')

  // Again, and this time 换成新钥匙并提交: sent, signed with this device's key, now the account's.
  await toSubmit()
  await clickText('.ws-publish', '换成新钥匙并提交')
  await until("document.querySelector('.ws-publish .ws-note') && /已经交上去了/.test(document.querySelector('.ws-publish .ws-note').textContent)")
  assert.equal(backend.submissions.length, 1)
  const here = (await call('/api/workshop/account')).body.key.print
  assert.equal(backend.identity.keys[0], here)
  assert.equal(backend.submissions[0].form.author.publicKey, backend.keys[0])
  // 我的发布 shows it 待审核.
  await closeAll()
  await click('#workshop-open')
  await clickWhen("[...document.querySelectorAll('.workshop-dialog[open] button, .workshop-dialog[open] [role=tab]')].find(b => /我的/.test(b.textContent))")
  await until("[...document.querySelectorAll('.workshop-dialog .ws-submissions li')].some(li => /雁回关|someone\\.yanhuiguan/.test(li.textContent) && /待审核/.test(li.textContent))")
})

test('发布 clicked in a window closed and opened again at once, still loading: its list stays (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  // The window forgets what was open in it when it closes; the close event comes a moment after close(). A window opened
  // again before it came, with 发布 clicked in it, went back to its tab when the event arrived (the 发布 list gone,
  // the click lost; seen in the browser tests on a busy machine). Here the event is sent late on purpose, while the
  // window's reading is made slow, so it draws itself again after the event.
  const backend = await fakeBackend(t)
  const { app, call, base } = await tavern(t, { backend: backend.url })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
  await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })
  await call('/api/workshop/me', { method: 'PUT', body: { handle: 'someone' } })
  await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })
  const page = await appPage(t, base)
  // Each step waits for what it needs; clicks found and clicked in one go (the window may draw itself again between a
  // look and a click).
  const { until, click, clickWhen, once } = page
  const mineTab = "[...document.querySelectorAll('.workshop-dialog[open] [role=tab]')].find(b => b.dataset.tab === 'mine')"
  // Opened, left on 我的 (where it opens next time), everything in it read.
  await click('#workshop-open')
  await clickWhen(mineTab)
  await until("[...document.querySelectorAll('.workshop-dialog[open] h3')].some(h => h.textContent === '作者钥匙')")
  await until("!document.querySelector('.workshop-dialog[open] .ws-loading')")
  // The window's reading of the catalog made slow from here (the page's fetch answers it 4 s late). Closed, opened
  // again, 发布 clicked once: its list is there while the window is still reading.
  await page.evaluate(`(() => {
    const real = window.fetch
    window.fetch = (url, options) => (window.__lateCatalog && String(url).startsWith('/api/workshop/catalog') ? new Promise(resolve => setTimeout(resolve, window.__lateCatalog)).then(() => real(url, options)) : real(url, options))
    window.__lateCatalog = 4000
  })()`)
  await page.evaluate("document.querySelector('.workshop-dialog[open]').close()")
  await until("!document.querySelector('.workshop-dialog[open]')")
  await click('#workshop-open')
  await clickWhen("document.querySelector('.workshop-dialog[open] .ws-publish-open')")
  assert.equal(await once("document.querySelector('.workshop-dialog[open] .ws-pick .btn')", "document.querySelector('.workshop-dialog[open] .ws-refresh').disabled", 60000), true, 'still reading')
  // The close event of the first close() arrives now, late (as it did on a busy machine), with the window open again.
  await page.evaluate("document.querySelector('.workshop-dialog[open]').dispatchEvent(new Event('close'))")
  // The reading comes back and the window is drawn again: the list to publish from is still what it shows.
  await until("!document.querySelector('.workshop-dialog[open] .ws-refresh').disabled", 60000)
  // And a while after, to see that it stays so.
  await page.evaluate('new Promise(resolve => setTimeout(resolve, 3000))')
  const after = await page.evaluate("({ list: Boolean(document.querySelector('.workshop-dialog[open] .ws-pick .btn')), heading: [...document.querySelectorAll('.workshop-dialog[open] h2')].some(h => h.textContent === '发布作品') })")
  assert.ok(after.list, 'the list to publish from is still there')
  assert.ok(after.heading)
})

test('发布 opened before the start has read the cards (a slow device, tapped at once): the card is still offered (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 120000 }, async t => {
  const backend = await fakeBackend(t)
  const { app, call, base } = await tavern(t, { backend: backend.url })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
  await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })
  await call('/api/workshop/me', { method: 'PUT', body: { handle: 'someone' } })
  await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })
  const page = await appPage(t, base)
  // The start's first read of the cards held back 4 s, so 发布 opens before it has come.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "(() => { const real = window.fetch; let held = false; window.fetch = (url, options) => { if (!held && String(url) === '/api/cards') { held = true; return new Promise(resolve => setTimeout(resolve, 4000)).then(() => real(url, options)) } return real(url, options) } })()" })
  await page.cdp('Page.reload', {})
  await page.until("document.readyState === 'complete' && Boolean(document.documentElement.dataset.edition) && !document.querySelector('#card-list li[data-id]')")
  await page.click('#workshop-open')
  await page.click('.workshop-dialog[open] .ws-publish-open')
  const names = await page.once("document.querySelector('.workshop-dialog[open] .ws-publish-pick') && document.querySelectorAll('.workshop-dialog[open] .ws-pick').length", "[...document.querySelectorAll('.workshop-dialog[open] .ws-pick strong')].map(one => one.textContent)")
  assert.deepEqual(names, ['雁回关'])
})

test('裁切: the thumbnail\'s 4:3 frame starts where the automatic crop is (left there, the same picture), moved it gives that part, resized it stays 4:3; the avatar\'s stays square (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const backend = await fakeBackend(t)
  const { app, call, base } = await tavern(t, { backend: backend.url })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
  await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })
  await call('/api/workshop/me', { method: 'PUT', body: { handle: 'someone' } })
  await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })
  const page = await appPage(t, base)
  // Each step waits for what it needs; found and clicked, or read, in the same go as it is there.
  const { until, click, clickWhen, once } = page
  // The start opens the last card's chat first; 发布… asked for while it does is turned away (正在切换角色卡), as an editor is.
  await until("document.querySelector('#card-list .active')")
  // To 填信息, where the pictures are.
  await click('#workshop-open')
  await click('.workshop-dialog[open] .ws-publish-open')
  await click('.workshop-dialog[open] .ws-pick .btn')
  await until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '检查')")
  await click('.ws-publish .ws-actions .btn.primary:not(:disabled)')
  await until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '填信息')")

  // A picture of four bands, 400 px each (red, green, blue, yellow), 1600×600: the automatic 4:3 crop is the middle two.
  const BANDS = "(async () => { const c = new OffscreenCanvas(1600, 600); const g = c.getContext('2d'); ['#ff0000', '#00ff00', '#0000ff', '#ffff00'].forEach((colour, i) => { g.fillStyle = colour; g.fillRect(i * 400, 0, 400, 600) }); return new File([await c.convertToBlob({ type: 'image/png' })], 'bands.png', { type: 'image/png' }) })()"
  const pickThumb = () => page.evaluate(`(async () => {
    const input = [...document.querySelectorAll('dialog.ws-publish[open] input[type=file]')].find(one => !one.multiple)
    const data = new DataTransfer()
    data.items.add(await ${BANDS})
    input.files = data.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })()`)
  // The crop frame, once the window shows it (its place: x,y,w,h on the picture).
  const frameAt = () => until("document.querySelector('dialog.crop-dialog[open] .crop-stage')?.dataset.rect")
  // The thumbnail, read in the same go as `condition` holds.
  const thumbWhen = condition => once(condition, "document.querySelector('dialog.ws-publish[open] .ws-thumb img')?.src ?? ''")
  // Something done on the crop window in the same go as it is there; its frame's place after.
  const onCrop = action => until(`(() => { const stage = document.querySelector('dialog.crop-dialog[open] .crop-stage'); if (!stage?.dataset.rect) return null; (${action})(stage); return stage.dataset.rect })()`)
  // The thumbnail made as it always was, from the same picture (the code before the frame came, written here again).
  const automatic = await page.evaluate(`(async () => {
    const image = new Image()
    image.src = URL.createObjectURL(await ${BANDS})
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 360
    const scale = Math.max(480 / image.naturalWidth, 360 / image.naturalHeight)
    const w = image.naturalWidth * scale
    const h = image.naturalHeight * scale
    canvas.getContext('2d').drawImage(image, (480 - w) / 2, (360 - h) / 2, w, h)
    const webp = canvas.toDataURL('image/webp', 0.86)
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png')
  })()`)
  const colourAt = (src, x, y) => page.evaluate(`(async () => { const image = new Image(); image.src = ${JSON.stringify(src)}; await image.decode(); const c = document.createElement('canvas'); c.width = image.naturalWidth; c.height = image.naturalHeight; const g = c.getContext('2d'); g.drawImage(image, 0, 0); return [c.width, c.height, ...g.getImageData(${x}, ${y}, 1, 1).data.slice(0, 3)] })()`)
  const near = (got, want) => got.every((v, i) => Math.abs(v - want[i]) <= 12)

  // Left where it starts: the automatic crop, byte for byte. (The page made one from the card's own picture already.)
  const fromCard = await thumbWhen("document.querySelector('dialog.ws-publish[open] .ws-thumb img')")
  await pickThumb()
  assert.equal(await frameAt(), '400,0,800,600', 'the frame starts on the automatic crop')
  await clickWhen("document.querySelector('dialog.crop-dialog[open] .crop-ok')")
  await until("!document.querySelector('dialog.crop-dialog[open]')")
  assert.equal(await thumbWhen(`(document.querySelector('dialog.ws-publish[open] .ws-thumb img')?.src ?? '') !== ${JSON.stringify(fromCard)}`), automatic, 'not moved: the same thumbnail as before')

  // Dragged left past the picture's edge: the frame stops at it, on the red and green bands.
  await pickThumb()
  const dragged = await onCrop(`stage => {
    const frame = stage.querySelector('.crop-frame')
    const scale = stage.getBoundingClientRect().width / 1600
    const box = frame.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    const at = (type, dx) => (type === 'pointerdown' ? frame : stage).dispatchEvent(new PointerEvent(type, { clientX: x + dx, clientY: y, button: 0, bubbles: true, pointerId: 7 }))
    at('pointerdown', 0)
    at('pointermove', -200 * scale)
    at('pointermove', -500 * scale)
    at('pointerup', -500 * scale)
  }`)
  assert.equal(dragged, '0,0,800,600', 'the frame went to the left edge')
  await clickWhen("document.querySelector('dialog.crop-dialog[open] .crop-ok')")
  const moved = await thumbWhen(`(img => img && img.src !== ${JSON.stringify(automatic)})(document.querySelector('dialog.ws-publish[open] .ws-thumb img'))`)
  const left = await colourAt(moved, 100, 180)
  const right = await colourAt(moved, 380, 180)
  assert.deepEqual(left.slice(0, 2), [480, 360], 'still 480×360')
  assert.ok(near(left.slice(2), [255, 0, 0]), `the left half is the red band: ${left}`)
  assert.ok(near(right.slice(2), [0, 255, 0]), `the right half is the green band: ${right}`)

  // A corner dragged in, then the arrow keys: the frame stays 4:3 and inside the picture.
  await pickThumb()
  const resized = await onCrop(`stage => {
    const handle = stage.querySelector('.crop-handle[data-corner=se]')
    const box = handle.getBoundingClientRect()
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: x, clientY: y, button: 0, bubbles: true, pointerId: 8 }))
    stage.dispatchEvent(new PointerEvent('pointermove', { clientX: x - 150, clientY: y - 20, button: 0, bubbles: true, pointerId: 8 }))
    stage.dispatchEvent(new PointerEvent('pointerup', { clientX: x - 150, clientY: y - 20, button: 0, bubbles: true, pointerId: 8 }))
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown']) stage.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  }`)
  const [x, y, w, h] = resized.split(',').map(Number)
  assert.ok(w < 800 && Math.abs(w / h - 4 / 3) < 0.02, `resized and still 4:3: ${w}×${h}`)
  assert.ok(x >= 0 && y >= 0 && x + w <= 1600 && y + h <= 600, 'inside the picture')
  await clickWhen("document.querySelector('dialog.crop-dialog[open] .crop-cancel')")
  assert.equal(await thumbWhen("!document.querySelector('dialog.crop-dialog[open]')"), moved, '取消 keeps the thumbnail it had')

  // The avatar's frame (1:1): square however a corner is dragged; 不裁 is not offered there.
  const square = await page.evaluate(`(async () => {
    const { cropImage } = await import('/crop.js')
    const waiting = cropImage(await ${BANDS}, { aspect: 1, title: 'x' })
    for (const end = Date.now() + 45000; !document.querySelector('dialog.crop-dialog[open] .crop-stage')?.dataset.rect && Date.now() < end;) await new Promise(r => setTimeout(r, 50))
    const stage = document.querySelector('dialog.crop-dialog[open] .crop-stage')
    const start = stage.dataset.rect
    const handle = stage.querySelector('.crop-handle[data-corner=nw]')
    const box = handle.getBoundingClientRect()
    handle.dispatchEvent(new PointerEvent('pointerdown', { clientX: box.left + 5, clientY: box.top + 5, button: 0, bubbles: true, pointerId: 9 }))
    stage.dispatchEvent(new PointerEvent('pointermove', { clientX: box.left + 90, clientY: box.top + 20, button: 0, bubbles: true, pointerId: 9 }))
    stage.dispatchEvent(new PointerEvent('pointerup', { clientX: box.left + 90, clientY: box.top + 20, button: 0, bubbles: true, pointerId: 9 }))
    const after = stage.dataset.rect
    const whole = Boolean(document.querySelector('dialog.crop-dialog[open] .crop-whole'))
    document.querySelector('dialog.crop-dialog[open] .crop-ok').click()
    return { start, after, whole, result: await waiting }
  })()`)
  assert.equal(square.start, '500,0,600,600', 'the middle square to start')
  const [, , sw, sh] = square.after.split(',').map(Number)
  assert.ok(sw < 600 && sw === sh, `square: ${square.after}`)
  assert.equal(square.whole, false)
  assert.equal(square.result.moved, true)
  assert.equal(square.result.w, square.result.h)
})

test('提交 refused: too big says only that, with a way to the 导出投稿文件 button; the server down says to try again later or hand the file to the site owner; anything else just says why (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const backend = await fakeBackend(t)
  const { app, call, base } = await tavern(t, { backend: backend.url })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const { ticket } = (await call('/api/workshop/login/email', { method: 'POST', body: { email: 'a@example.com' } })).body
  await call('/api/workshop/login/verify', { method: 'POST', body: { ticket, code: '123456' } })
  await call('/api/workshop/me', { method: 'PUT', body: { handle: 'someone' } })
  await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '你好。', extensions: {} } }).toString('base64') } })
  const page = await appPage(t, base)
  // Each step waits for what it needs; found and clicked, or read, in the same go as it is there.
  const { until, click, clickWhen, once } = page
  const stepIs = title => `[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === ${JSON.stringify(title)})`
  const next = async title => {
    await click('.ws-publish .ws-actions .btn.primary:not(:disabled)')
    await until(stepIs(title))
  }
  // To 提交, filled in as a player would. The start opens the last card's chat first; 发布… asked for while it does is
  // turned away (正在切换角色卡), as an editor is.
  await until("document.querySelector('#card-list .active')")
  await click('#workshop-open')
  await click('.workshop-dialog[open] .ws-publish-open')
  await click('.workshop-dialog[open] .ws-pick .btn')
  await until(stepIs('检查'))
  await next('填信息')
  await page.evaluate(`(() => {
    const fill = (label, value) => {
      const field = [...document.querySelectorAll('.ws-publish .ws-field')].find(one => one.querySelector('span')?.textContent === label)
      const input = field.querySelector('input, textarea')
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    fill('条目名', 'yanhuiguan')
    fill('名字', '雁回关')
    fill('一句话简介', '边关武侠。')
    fill('来源', '原创')
    document.querySelector('.ws-publish input[name=rating][value="15"]').click()
  })()`)
  await until(PICK_RADIOS)
  await next('声明')
  await clickWhen("document.querySelector('dialog.ws-publish[open] .ws-block input[type=checkbox]')")
  await until("document.querySelector('dialog.ws-publish[open] .ws-block input[type=checkbox]').checked")
  await next('提交')
  // 提交审核 once it can be pressed, the last note said taken away and the button pressed in the same go.
  const SUBMIT = "(b => b && (document.querySelectorAll('.ws-publish .ws-note.bad').forEach(n => n.remove()), b))([...document.querySelectorAll('.ws-publish button')].find(b => b.textContent.trim() === '提交审核' && !b.disabled))"
  // What it says then, and whether the way to the export is there, read together.
  const submitOnce = async () => {
    await clickWhen(SUBMIT)
    return once("document.querySelector('.ws-publish .ws-note.bad')", "{ note: document.querySelector('.ws-publish .ws-note.bad').textContent, tooBig: Boolean(document.querySelector('.ws-publish .ws-too-big')) }")
  }

  // Too big for the server: its words only, no "try again", and a button to the export below.
  backend.refuse = { route: '/uploads', status: 413, body: { error: 'size', message: '文件超过 100 MB' } }
  const { note: big } = await submitOnce()
  assert.match(big, /^没交上去：文件超过 100 MB，交不上去：用「只导出文件」做成投稿文件交给站长/)
  assert.doesNotMatch(big, /过一会儿再试|交给作者/)
  await clickWhen("[...document.querySelectorAll('.ws-publish .ws-too-big button')].find(b => b.textContent === '去导出投稿文件')")
  await until("document.activeElement?.classList.contains('ws-export-file')")

  // The server down: try again later, or hand the file to the site owner.
  backend.refuse = { route: '/uploads', status: 503, body: { error: 'down', message: '维护中' } }
  const { note: down, tooBig } = await submitOnce()
  assert.match(down, /可以过一会儿再试，或者「只导出文件」交给站长。$/)
  assert.ok(!tooBig)

  // The day's 投稿 used up (the user, 2026-12-08): how many, until when, and the same way to the export.
  backend.refuse = { route: '/submissions', status: 429, body: { error: 'daily-limit', message: '每个账号每天最多投 5 份', retryAfter: 5 * 3600, limit: 5 } }
  const daily = await submitOnce()
  assert.match(daily.note, /^没交上去：每个账号每天最多投 5 份：5 小时后可以再投，或者先「只导出文件」交给站长/)
  assert.ok(daily.tooBig, 'the button to the export')

  // Refused for a reason of its own: just the reason.
  backend.refuse = { route: '/submissions', status: 400, body: { error: 'id', message: '条目编号必须使用自己的作者短名前缀' } }
  const { note: why } = await submitOnce()
  assert.equal(why, '没交上去：条目编号要以你的作者短名开头（短名.条目名）')
  assert.equal(backend.submissions.length, 0)

  // All of it there and the backend checking it (a big 文件包: a minute or more): the button says so, then it is in.
  backend.refuse = null
  let release
  backend.holdDone = new Promise(resolve => { release = resolve })
  await clickWhen(SUBMIT)
  await until("[...document.querySelectorAll('.ws-publish button')].some(b => b.textContent === '服务器正在核对文件…' && b.disabled)")
  release()
  backend.holdDone = null
  await until("[...document.querySelectorAll('.ws-publish button')].some(b => b.textContent === '已提交')")
  assert.equal(backend.submissions.length, 1)
})

test('在线提交的文件包和 mod 最大 500 MB（用户 2026-12-08），和「只导出文件」一样；第三方源装的照旧 100 MB；别的文件照旧 20 MB', async () => {
  const { packSizeProblem } = await import('../server/workshop/publish.mjs')
  const { MAX_PACK_FILE, UPLOAD_MAX_PACK_FILE, maxFileOf } = await import('../server/workshop/format.mjs')
  const MB = 1024 * 1024
  assert.equal(UPLOAD_MAX_PACK_FILE, 500 * MB)
  for (const name of ['雁回关.cicapack', 'fan.mod-1.0.0.cicamod']) {
    assert.equal(packSizeProblem(name, 150 * MB), null, `${name}: 150 MB goes online now`)
    assert.equal(packSizeProblem(name, 500 * MB), null)
    assert.match(packSizeProblem(name, 500 * MB + 1), /文件超过 500 MB，官方工坊收不了/)
  }
  assert.equal(packSizeProblem('card.png', 20 * MB), null)
  assert.match(packSizeProblem('card.png', 20 * MB + 1), /文件太大/)
  // Installing from a third-party source: as before.
  assert.equal(MAX_PACK_FILE, 100 * MB)
  assert.equal(maxFileOf('x.cicapack', false), 100 * MB)
})
