import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'
import { createApp } from '../server/http.mjs'
import { cleanImageUrl, createMedia } from '../server/media.mjs'
import { IMAGE_URL_PROVIDER, drawChoices } from '../web/shared/draw.js'

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
const KEY = 'sk-typed-in-key-abcd'

/** An images API that is no provider: its model list and /images/generations, answering with a link (as MOSI does). */
async function imagesApi(t) {
  const seen = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const json = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null
    seen.push({ url: req.url, auth: req.headers.authorization, json })
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type })
      res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body))
    }
    if (req.headers.authorization !== `Bearer ${KEY}` && !req.url.startsWith('/files/')) return send(401, { error: { message: 'bad key' } })
    if (req.url === '/v1/models') return send(200, { data: [{ id: 'moss-tts-1.5-flash' }, { id: 'moss-image-sft-1.0' }] })
    if (req.url === '/v1/images/generations') return send(200, { data: [{ url: `${base}/files/out.png` }] })
    if (req.url === '/files/out.png') return send(200, PNG, 'image/png')
    send(404, { error: { message: 'not here' } })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  return { base, seen }
}

async function tavern(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-image-url-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  })
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  return { app, root, call }
}

test('an images API written in by hand: address up to /v1, its key kept on the server by address, never sent to the page', async t => {
  const api = await imagesApi(t)
  const { app, root, call } = await tavern(t)
  // Pasted with its path: kept up to /v1.
  const saved = await call('/api/media/settings', { method: 'PUT', body: { imageBackend: 'openai', imageProvider: IMAGE_URL_PROVIDER, imageUrl: ` ${api.base}/v1/images/generations `, imageKey: `Bearer ${KEY}`, imageModel: 'moss-image-sft-1.0' } })
  assert.equal(saved.status, 200, JSON.stringify(saved.body))
  assert.equal(saved.body.media.imageUrl, `${api.base}/v1`)
  assert.deepEqual(saved.body.imageKey, { hasKey: true, keyHint: '…abcd' })
  assert.ok(!JSON.stringify(saved.body).includes(KEY), 'the key never goes to the page')
  assert.ok(!JSON.stringify((await call('/api/media/settings')).body).includes(KEY))
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'image-keys.json'), 'utf8')), { keys: { [`${api.base}/v1`]: KEY } })

  // 获取: the list of the address in the form, with the key saved for it (or one typed and not saved yet).
  const listed = await call('/api/providers/models', { method: 'POST', body: { id: IMAGE_URL_PROVIDER, imageUrl: `${api.base}/v1` } })
  assert.deepEqual(listed.body.models, ['moss-image-sft-1.0', 'moss-tts-1.5-flash'])
  assert.equal(api.seen.at(-1).auth, `Bearer ${KEY}`)
  const unsaved = await call('/api/providers/models', { method: 'POST', body: { id: IMAGE_URL_PROVIDER, imageUrl: `${api.base}/other/v1`, imageKey: 'sk-not-this-one-9999' } })
  assert.equal(unsaved.status, 502, 'the key typed in goes with the other address')
  assert.equal(api.seen.at(-1).auth, 'Bearer sk-not-this-one-9999')

  // Drawn at that address, with that key; MOSS-Image answers with a link.
  const card = normalizeCard({ spec: 'chara_card_v2', spec_version: '2.0', data: { name: '林雪', description: '短黑发', first_mes: '站住。' } })
  await app.store.saveCard(card, PNG)
  const chat = await createChat(app.store, card.id)
  const image = await createMedia(app.store).generateImage(chat, 'root', 'a girl on a stone bridge')
  assert.deepEqual(await createMedia(app.store).readImage(chat.id, image.file), PNG)
  const drawn = api.seen.find(r => r.url === '/v1/images/generations')
  assert.equal(drawn.auth, `Bearer ${KEY}`)
  assert.equal(drawn.json.model, 'moss-image-sft-1.0')
  assert.equal(drawn.json.response_format, 'url')

  // Another address has no key yet; the first one's comes back with it (a 生图方案 switched to).
  assert.deepEqual((await call('/api/media/settings', { method: 'PUT', body: { imageUrl: `${api.base}/other/v1` } })).body.imageKey, { hasKey: false, keyHint: '' })
  assert.deepEqual((await call('/api/media/settings', { method: 'PUT', body: { imageUrl: `${api.base}/v1` } })).body.imageKey, { hasKey: true, keyHint: '…abcd' })
  assert.deepEqual((await call('/api/media/settings', { method: 'PUT', body: { imageClearKey: true } })).body.imageKey, { hasKey: false, keyHint: '' })
  assert.equal((await call('/api/media/settings', { method: 'PUT', body: { imageUrl: 'ftp://x' } })).status, 400)
  assert.equal((await call('/api/media/settings', { method: 'PUT', body: { imageUrl: '', imageKey: KEY } })).status, 400, 'a key without its address')
})

test('the address cleaned, and the 画图方式 picker knows a written-in address', () => {
  assert.equal(cleanImageUrl('https://api.mosi.cn/v1/'), 'https://api.mosi.cn/v1')
  assert.equal(cleanImageUrl('https://api.mosi.cn/v1/images/edits'), 'https://api.mosi.cn/v1')
  assert.equal(cleanImageUrl('  '), '')
  assert.throws(() => cleanImageUrl('https://user:pw@api.mosi.cn/v1'), /账号密码/)
  const [openai] = drawChoices({ media: { imageBackend: 'openai', imageProvider: IMAGE_URL_PROVIDER, imageUrl: 'https://api.mosi.cn/v1', imageModel: 'moss-image-sft-1.0' } })
  assert.equal(openai.ready, true)
  assert.equal(openai.provider, 'api.mosi.cn')
  assert.equal(openai.providerId, IMAGE_URL_PROVIDER)
  assert.deepEqual(openai.models, ['moss-image-sft-1.0'])
  assert.equal(drawChoices({ media: { imageBackend: 'openai', imageProvider: IMAGE_URL_PROVIDER } })[0].ready, false, 'no address yet')
})
