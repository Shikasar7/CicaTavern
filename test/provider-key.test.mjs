// A provider moved to another address (protocol, host or port) with no key typed: its saved key stays behind, on saving
// and on listing the models, and the player is told to enter it again, in the form already before saving.
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { normalizeCard } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { draftProvider, leavesKey, normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const KEY = 'sk-made-up-key-wxyz'

/** A provider's /models: what key it was asked with; without one it turns the request away, as most do. */
async function modelServer(t) {
  const asked = []
  const server = createServer((req, res) => {
    asked.push(req.headers.authorization ?? '')
    if (!req.headers.authorization) return res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":{"message":"no key"}}')
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[{"id":"m1"},{"id":"m2"}]}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  return { asked, baseURL: `http://127.0.0.1:${server.address().port}/v1` }
}

async function tavern(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'provider-key-'))
  const app = createApp({ dataRoot, edition: 'release', proxy: 'off' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, body: await res.json() }
  }
  return { app, base, call }
}

test('leavesKey: another protocol, host or port, with a key saved and none typed', () => {
  const saved = normalizeProvider({ name: 'DeepSeek', api: 'openai-completions', baseURL: 'https://api.deepseek.com/v1', apiKey: KEY, models: ['m'] })
  const to = (baseURL, more = {}) => leavesKey({ baseURL, apiKey: '', ...more }, saved)
  for (const moved of ['http://api.deepseek.com/v1', 'https://relay.example/v1', 'https://api.deepseek.com:8443/v1']) assert.equal(to(moved), true, moved)
  for (const same of ['https://api.deepseek.com/v1', 'https://api.deepseek.com/beta/', 'https://API.deepseek.com:443/v1', ' https://api.deep seek.com/v1 ']) assert.equal(to(same), false, same)
  assert.equal(to('https://relay.example/v1', { apiKey: 'sk-new' }), false, 'a typed key is the one for the new address')
  assert.equal(leavesKey({ baseURL: 'https://relay.example/v1', apiKey: '' }, { ...saved, apiKey: '' }), false, 'none saved, none left behind')
  assert.equal(leavesKey({ baseURL: 'https://relay.example/v1' }, null), false, 'a new provider')
  assert.equal(draftProvider({ id: saved.id }, saved).apiKey, KEY, 'the saved provider asked for by its id alone')
  assert.equal(draftProvider({ baseURL: 'https://relay.example/v1' }, saved).apiKey, '')
})

test('saving a provider at another address drops its key and says so; the same address, a typed key or none saved are as before', async t => {
  const { app, call } = await tavern(t)
  const form = { name: 'Relay', api: 'openai-completions', baseURL: 'https://one.example/v1', models: [{ id: 'm1' }] }
  const { body: made } = await call('POST', '/api/providers', { ...form, apiKey: KEY })
  const put = body => call('PUT', `/api/providers/${made.id}`, { ...form, apiKey: '', ...body }).then(answer => answer.body)
  const savedKey = async () => (await app.store.getProviders()).find(p => p.id === made.id).apiKey

  const renamed = await put({ name: 'Relay 2', baseURL: 'https://one.example/other/v1' })
  assert.deepEqual([renamed.hasKey, renamed.keyless, await savedKey()], [true, undefined, KEY])

  const refused = await call('PUT', `/api/providers/${made.id}`, { ...form, apiKey: '', baseURL: 'https://two.example/v1', models: [] })
  assert.deepEqual([refused.status, await savedKey()], [400, KEY], 'a form turned away changes nothing')

  const moved = await put({ baseURL: 'https://two.example/v1' })
  assert.deepEqual([moved.hasKey, moved.keyless, moved.baseURL, await savedKey()], [false, true, 'https://two.example/v1', ''])

  const again = await put({ baseURL: 'https://three.example/v1' })
  assert.equal(again.keyless, undefined, 'no key left to lose: nothing to say')

  const typed = await put({ baseURL: 'https://four.example/v1', apiKey: 'sk-for-four-9999' })
  assert.deepEqual([typed.hasKey, typed.keyless, await savedKey()], [true, undefined, 'sk-for-four-9999'])

  const cleared = await put({ baseURL: 'https://five.example/v1', clearKey: true })
  assert.deepEqual([cleared.hasKey, cleared.keyless], [false, undefined], 'cleared by the player, who knows')
})

test('the provider file with a passphrase: locked on the way out; a wrong one changes nothing, none brings no key', async t => {
  const [from, to] = [await tavern(t), await tavern(t)]
  await from.call('POST', '/api/providers', { name: 'Relay', api: 'openai-completions', baseURL: 'https://one.example/v1', models: [{ id: 'm1' }], apiKey: KEY })
  const plain = (await from.call('POST', '/api/providers/export', {})).body.archive
  assert.deepEqual([plain.providers[0].apiKey, plain.sealed], [KEY, undefined])
  const { archive } = (await from.call('POST', '/api/providers/export', { passphrase: '雨夜-42' })).body
  assert.ok(archive.sealed && !JSON.stringify(archive).includes(KEY))
  const send = passphrase => to.call('POST', '/api/providers/import', { archive, passphrase })
  const saved = async () => (await to.app.store.getProviders()).filter(p => !p.local).map(p => p.apiKey)
  const wrong = await send('不是这个')
  assert.deepEqual([wrong.status, wrong.body.code, await saved()], [400, 'passphrase', []])
  assert.deepEqual([(await send('')).body.added, await saved()], [['Relay'], ['']])
  assert.deepEqual([(await send('雨夜-42 ')).body.updated, await saved()], [['Relay'], [KEY]])
})

test('listing models at another address: the saved key is not sent there, and a refusal says to enter it again', async t => {
  const { call } = await tavern(t)
  const [one, two] = [await modelServer(t), await modelServer(t)]
  const form = { name: 'Relay', api: 'openai-completions', baseURL: one.baseURL, models: [{ id: 'm1' }] }
  const { body: made } = await call('POST', '/api/providers', { ...form, apiKey: KEY })
  const list = body => call('POST', '/api/providers/models', { ...form, id: made.id, apiKey: '', ...body })

  assert.deepEqual((await list({})).body.models, ['m1', 'm2'])
  assert.deepEqual((await call('POST', '/api/providers/models', { id: made.id })).body.models, ['m1', 'm2'], 'by its id alone, as 配图 asks')
  assert.deepEqual(one.asked, [`Bearer ${KEY}`, `Bearer ${KEY}`])

  const refused = await list({ baseURL: two.baseURL })
  assert.equal(refused.status, 502)
  assert.match(refused.body.error, /^Relay 拒绝了请求：地址换了，原来保存的 API Key 没有带过去，要重新填。/)
  assert.deepEqual(two.asked, [''])
  assert.deepEqual((await list({ baseURL: two.baseURL, apiKey: 'sk-for-two' })).body.models, ['m1', 'm2'])
  assert.deepEqual(two.asked, ['', 'Bearer sk-for-two'])
})

test('the provider form says it before saving, and takes it back with the old address', { skip: !browserPath(), timeout: 120000 }, async t => {
  const { app, base, call } = await tavern(t)
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '换地址演练', first_mes: '第一页' } })
  await app.store.saveCard(card)
  await call('POST', '/api/chats', { cardId: card.id })
  const { body: made } = await call('POST', '/api/providers', { name: '中转站', api: 'openai-completions', baseURL: 'https://one.example/v1', apiKey: KEY, models: [{ id: 'm1' }] })
  const page = await openPage(`${base}/?mute`, { width: 1280, height: 860 })
  t.after(() => page.close())
  const shot = async name => {
    if (!process.env.SCREENSHOTS) return
    for (const mode of ['light', 'dark']) {
      await page.evaluate(`document.documentElement.dataset.theme = '${mode}'`)
      // The colours fade from one to the other.
      await new Promise(resolve => setTimeout(resolve, 600))
      await writeFile(path.join(process.env.SCREENSHOTS, `41-small-${name}-${mode}.png`), await page.screenshot())
    }
  }
  await page.resize(1280, 860)
  await page.until("document.querySelector('#transcript').textContent.includes('第一页')")
  await page.evaluate("(() => { const pick = document.querySelector('#chat-model'); pick.value = '__providers'; pick.dispatchEvent(new Event('change')) })()")
  await page.clickWhen("[...document.querySelectorAll('#provider-list li')].find(row => row.textContent.includes('中转站'))")
  await page.until("document.querySelector('.provider-form [name=name]')?.value === '中转站'")
  const type = (name, value) => page.evaluate(`(() => { const box = document.querySelector('.provider-form [name=${name}]'); box.value = ${JSON.stringify(value)}; box.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  const form = () => page.evaluate(`(() => {
    const warn = document.querySelector('.provider-form .hint.warn')
    return { warned: warn.checkVisibility() ? warn.textContent : '', asks: document.querySelector('.provider-form [name=apiKey]').placeholder, clear: document.querySelector('.provider-form [name=clearKey]')?.checkVisibility() ?? null }
  })()`)
  const kept = { warned: '', asks: '已保存（…wxyz），留空不改', clear: true }
  assert.deepEqual(await form(), kept)
  await shot('kept')
  await type('baseURL', 'https://one.example/other/v1')
  assert.deepEqual(await form(), kept, 'the same address on another path')
  await type('baseURL', 'https://')
  assert.deepEqual(await form(), kept, 'no address yet')
  await type('baseURL', 'https://two.example/v1')
  const moved = await form()
  assert.match(moved.warned, /地址换了：原来保存的密钥（…wxyz）不会带到新地址，要重新填/)
  assert.deepEqual([moved.asks, moved.clear], ['粘贴 API Key', false])
  await shot('moved')
  await type('apiKey', 'sk-for-two')
  assert.equal((await form()).warned, '', 'typed again: said no more')
  await type('apiKey', '')
  await type('baseURL', 'https://one.example/v1')
  assert.deepEqual(await form(), kept)

  // A phone's width: the warning whole, nothing past the edge.
  await type('baseURL', 'https://two.example/v1')
  await page.resize(390, 844)
  await page.evaluate("document.querySelector('.provider-form .hint.warn').scrollIntoView({ block: 'center' })")
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('#provider-dialog *')].filter(one => one.offsetParent && one.getBoundingClientRect().right > 391).map(one => one.className)"), [])
  await shot('moved-phone')
  await page.resize(1280, 860)

  await page.click('.provider-form [type=submit]')
  await page.until("document.querySelector('#toast')?.textContent.includes('原来的 API Key 没有留下，要重新填')")
  assert.match(await page.evaluate("document.querySelector('#provider-list .active').textContent"), /缺密钥/)
  assert.equal((await app.store.getProviders()).find(p => p.id === made.id).apiKey, '')
  await shot('saved')
})
