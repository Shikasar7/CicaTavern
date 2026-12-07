// 第十三次复核 R1–R6 (plans/19-工坊代码审查): a command in the input box runs only when everyone who wrote into the box is
// trusted, and then as all of theirs (whoever sends it: the player, a card's /trigger); one plugin that wrote into the box
// makes the message sent from it its own, whatever became of the text (no list to push it out of); the server checks
// who wrote a message before it cuts the list, and keeps a mark when it cannot tell; a fight picked from a choice carries
// who wrote it. Run in a real browser where there is one, and read from the source for the rest.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const KEYS = newKeyPair()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const pluginFile = (name, content) => Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }] }))
const plugin = (id, name, content) => ({ meta: { id, type: 'plugin', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.json`, scripts: { read: true } }, bytes: pluginFile(name, content) })
// Each acts only in a chat whose opening names it (reading the chat declares 改消息, which lets it write the box).
const when = (word, body) => `(async () => { await new Promise(r => setTimeout(r, 1500)); const text = String(getChatMessages(0)?.[0]?.message ?? ''); if (!text.includes('${word}')) return; ${body} })()`
const WRITER = plugin('someone.writer', '写手', when('DO_R', "const word = String(getChatMessages(0)[0].message).match(/DO_(R\\d)/)[1]; await triggerSlash('/setinput /setvar key=' + word + ' 写手写的')"))
const TRUSTED = plugin('someone.trusted', '信得过', when('DO_OK', "await triggerSlash('/setinput /setvar key=ok 信得过写的')"))

async function world(t) {
  const files = buildSource({ items: [WRITER, TRUSTED], privateKeyPem: KEYS.privateKeyPem, serial: 1 })
  const source = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => source.listen(0, '127.0.0.1', resolve))
  t.after(() => source.close())
  const model = http.createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: '好。' }, finish_reason: 'stop' }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ model: 'm1', choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => model.close())
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-r-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${source.address().port}` }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    const text = await res.text()
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test-r', models: [{ id: 'm1' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ model: `${provider.id}/m1`, privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  for (const item of [WRITER, TRUSTED]) await call(`/api/workshop/items/${item.meta.id}/install`, { method: 'POST', body: {} })
  const plugins = await call('/api/plugins')
  for (const one of plugins) await call(`/api/plugins/${one.id}`, { method: 'PUT', body: { on: true } })
  const chatOf = async (name, first) => {
    const card = await call('/api/cards/import', { method: 'POST', body: { filename: `${name}.png`, data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: 'x', first_mes: first, extensions: {} } }).toString('base64') } })
    const chat = await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })
    await call(`/api/chats/${chat.id}`, { method: 'PUT', body: { title: `${name}对话` } })
    return chat.id
  }
  return { call, root, plugins, chatOf }
}

test('第十三次复核 R1, R2: a command an untrusted plugin put in the input box runs neither for the player nor a card\'s /trigger; trusted, it runs as theirs (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { call, root, plugins, chatOf } = await world(t)
  // R1: the player's own card's page sends what is in the box with /trigger a while after 写手 put its command there.
  const r1 = await chatOf('卡一', 'DO_R1\n\n<div>卡的页面</div><script>setTimeout(function () { triggerSlash("/trigger") }, 4500)</script>')
  // R2: the player presses send on 写手's command.
  const r2 = await chatOf('卡二', 'DO_R2')
  // Trusted: 信得过's command runs, marked as its.
  const ok = await chatOf('卡三', 'DO_OK')
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await sleep(5000)
  const trusted = plugins.find(one => one.name === '信得过')
  await page.evaluate(`localStorage.setItem('agentTavernTrustedRegex', JSON.stringify({ 'plugin:${trusted.id}': ${JSON.stringify(trusted.workshopPrint)} })); document.querySelectorAll('dialog[open]').forEach(d => d.close())`)
  const open = name => page.evaluate(`(async () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); const pick = text => { const li = [...document.querySelectorAll('li')].find(li => li.textContent.includes(text)); if (li) li.click(); return Boolean(li) }; pick(${JSON.stringify(name.replace('对话', ''))}); await new Promise(r => setTimeout(r, 1500)); return pick(${JSON.stringify(name)}) })()`)
  const box = () => page.evaluate("document.getElementById('input').value")
  const send = () => page.evaluate("document.getElementById('input').form.querySelector('button[type=submit]').click()")
  const vars = async id => (await call(`/api/chats/${id}`)).frameVars ?? {}

  await page.evaluate("document.getElementById('input').value = ''")
  await open('卡一对话')
  await sleep(8000)
  assert.equal((await vars(r1)).R1, undefined, 'R1: the card\'s /trigger did not run 写手\'s command')
  assert.match(await box(), /\/setvar key=R1/, 'R1: the command stays in the box')

  await page.evaluate("document.getElementById('input').value = ''")
  await open('卡二对话')
  await sleep(3500)
  assert.match(await box(), /\/setvar key=R2/)
  await send()
  await sleep(1500)
  assert.equal((await vars(r2)).R2, undefined, 'R2: the player\'s send did not run it')
  assert.match(await box(), /\/setvar key=R2/, 'R2: the box keeps it')

  // 写手 wrote into this box and nothing was sent since, so the box is still its own (the whole-box rule). The player sends
  // a message of their own (marked as 写手's too), and the box starts over.
  await page.evaluate("(() => { const box = document.getElementById('input'); box.value = '好'; box.dispatchEvent(new Event('input')) })()")
  await send()
  await sleep(2500)
  const after = (await call(`/api/chats/${r2}`)).path.filter(node => node.role === 'user').at(-1)
  assert.equal(after?.text, '好')
  assert.ok(after.pluginEdits?.length, 'the whole box was the writers')
  await page.evaluate("document.getElementById('input').value = ''")
  await open('卡三对话')
  // The first chat a page opens starts its plugins' scripts a little later.
  for (let i = 0; i < 20 && !(await box()).includes('/setvar'); i++) await sleep(500)
  await send()
  await sleep(1500)
  const chat = await call(`/api/chats/${ok}`)
  assert.equal(chat.frameVars?.ok, '信得过写的', 'trusted: it runs')
  assert.ok(chat.pluginVars?.includes(`plugin:${trusted.id}`), `trusted: marked as its (${JSON.stringify(chat.pluginVars)})`)
})

test('第十三次复核 R5: the server checks who wrote a message before it keeps ten, and marks one it cannot tell', async t => {
  const { call, plugins, chatOf } = await world(t)
  const id = await chatOf('卡四', '开场')
  const real = `plugin:${plugins.find(one => one.name === '写手').id}`
  const turn = async by => {
    const chat = await call(`/api/chats/${id}`)
    const text = await call(`/api/chats/${id}/turn`, { method: 'POST', body: { parentId: chat.path.at(-1).id, input: '走', by } })
    const done = String(text).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6))).find(event => event.type === 'done')
    return done.chat.path.at(-2)
  }
  // Ten made-up names first, the real one last: it is kept, and the made-up ones leave a mark.
  const fakes = Array.from({ length: 10 }, (_, i) => `plugin:fake${i}`)
  const first = await turn([...fakes, real])
  assert.ok(first.pluginEdits.includes(real), JSON.stringify(first.pluginEdits))
  assert.ok(first.pluginEdits.includes('plugin:unknown'))
  // One that is no plugin's name at all: still held.
  assert.deepEqual((await turn('card')).pluginEdits, ['plugin:unknown'])
  // A list in the list, or an object: nothing kept as it came, one it cannot tell.
  assert.deepEqual((await turn([[real]])).pluginEdits, ['plugin:unknown'])
  assert.deepEqual((await turn([{ id: real }])).pluginEdits, ['plugin:unknown'])
  // Nobody: nothing.
  assert.equal((await turn(undefined)).pluginEdits, undefined)
})

test('第十三次复核 R3, R4, R6 and the wording: the whole box is the writers\', a fight carries them (source of app.js)', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  // A set, no list to push one out of, no pieces of text to match.
  assert.match(app, /const draftWriters = new Set\(\)/)
  assert.doesNotMatch(app, /draftWriters\.slice|at \+= 6/)
  // A fight picked from a choice keeps who wrote it, and the turn it ends in carries them.
  assert.match(app, /if \(fight\) return pickFight\(ui\.chat, said, fight, by\)/)
  assert.match(app, /\.\.\.\(gate\.choice && gate\.by\?\.length \? \{ by: gate\.by \} : \{\}\)/)
  // On a player's message: 消息.
  assert.match(app, /t`这条消息里的界面可能用到了插件「\$\{one\.name\}」写的内容（它是从工坊装的），脚本已关。`/)
  assert.match(app, /t`写这条消息的插件认不出来，界面的脚本已关。`/)
})
