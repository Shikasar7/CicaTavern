// 世界书本轮触发了哪些 (plans/56 第四节): WORLD_INFO_ACTIVATED once a turn's prompt is final: what the turn chose, what
// went into its prompt, what goes on from before (a keyword entry still in the recent turns, a dynamic one unchanged),
// each { book, uid, title }, no contents; once a turn; not for a preview; in the server's sandbox only for a script that
// may read the books.
process.env.CARD_SCRIPTS_FIRE_MS = '400'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { EVENT_FIRES, TAVERN_EVENTS } from '../web/shared/th-api.js'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'

const entry = (uid, more) => ({ id: uid, uid, keys: [], content: '', enabled: true, insertion_order: uid, comment: `条目${uid}`, ...more })
const CARD = {
  spec: 'chara_card_v2',
  data: {
    name: '茶馆', first_mes: '蝉鸣。\n<initvar>\n天气: 晴\n</initvar>', extensions: {},
    character_book: { name: '茶馆的书', entries: [
      entry(1, { keys: ['茶'], content: '茶馆卖的是龙井。' }),
      entry(2, { keys: ['剑'], content: '掌柜年轻时练过剑。' }),
      entry(3, { constant: true, content: '今天天气：{{getvar::stat_data.天气}}' }),
    ] },
  },
}

async function setup(t) {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-world-info-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const get = async p => (await send(p, undefined, 'GET')).json()
  const provider = await (await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })).json()
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const upload = (p, json) => send(p, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const card = await (await upload('/api/cards/import', CARD)).json()
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  /** A turn → the world info its stream said (each one), and the chat after it. */
  const turn = async input => {
    const latest = await get(`/api/chats/${chat.id}`)
    const text = await (await send(`/api/chats/${chat.id}/turn`, { parentId: latest.path.at(-1).id, input })).text()
    assert.match(text, /"type":"done"/)
    const said = text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6))).filter(event => event.worldInfo).map(event => event.worldInfo)
    return { said, text }
  }
  return { app, send, get, upload, turn, chat }
}
const titles = items => items.map(item => item.title)

test('a turn says which entries it chose, put in, and carried; each once, with no contents', async t => {
  const { turn, send, chat, get } = await setup(t)
  const first = await turn('来一壶茶')
  assert.equal(first.said.length, 1, 'once a turn')
  const [info] = first.said
  assert.deepEqual(titles(info.selected).sort(), ['条目1', '条目3'])
  assert.deepEqual(titles(info.included).sort(), ['条目1', '条目3'])
  assert.deepEqual(info.carried, [])
  for (const item of info.selected) assert.deepEqual(Object.keys(item).sort(), ['book', 'title', 'uid'])
  assert.ok(info.selected.every(item => item.book && String(item.uid) !== ''), JSON.stringify(info.selected))
  assert.ok(!first.text.includes('龙井') || !JSON.stringify(info).includes('龙井'), 'no contents')
  // The next turn: the tea entry still in the recent turns, the dynamic one unchanged: both go on from before.
  const second = await turn('再续一杯茶')
  const [next] = second.said
  assert.deepEqual(titles(next.selected).sort(), ['条目1', '条目3'])
  assert.deepEqual(next.included, [])
  assert.deepEqual(titles(next.carried).sort(), ['条目1', '条目3'])
  // A preview of the next turn says none.
  const latest = await get(`/api/chats/${chat.id}`)
  const preview = await (await send(`/api/chats/${chat.id}/preview`, { parentId: latest.path.at(-1).id, input: '还要茶' })).json().catch(() => ({}))
  assert.equal(preview.worldInfo, undefined)
})

test('the events table says it fires; the page sends it to a plugin\'s frames only with book', async () => {
  assert.equal(TAVERN_EVENTS.WORLD_INFO_ACTIVATED, 'world_info_activated')
  const fires = EVENT_FIRES.world_info_activated
  assert.ok(fires && fires.page && fires.server)
  assert.match(fires.when, /插件改写请求之前/)
  const app = await readFile(new URL('../web/app.js', import.meta.url), 'utf8')
  const at = app.indexOf('TAVERN_EVENTS.WORLD_INFO_ACTIVATED')
  assert.ok(at > 0)
  assert.match(app.slice(at - 300, at), /plugin\.uses\?\.includes\('book'\)/)
})

test('in the server\'s sandbox: a plugin\'s script with book hears it; one without does not', async t => {
  const { send, upload, turn, app } = await setup(t)
  // Server scripts: they follow MVU's events too.
  const listener = (name, read) => `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})
eventOn('world_info_activated', info => { ${read} console.error('${name} heard ' + info.selected.length) })`
  const install = async (name, code) => (await upload('/api/plugins/import', { format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name, id: name, content: code, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })).json()
  const reader = await install('读书', listener('读书', 'getWorldbookNames();'))
  const other = await install('不读', listener('不读', ''))
  assert.ok(reader.uses.includes('book'))
  assert.ok(!other.uses.includes('book'))
  for (const one of [reader, other]) await send(`/api/plugins/${one.id}`, { on: true }, 'PUT')
  await turn('来一壶茶')
  let log = ''
  for (let i = 0; i < 150 && !log.includes('读书 heard'); i++) {
    await new Promise(resolve => setTimeout(resolve, 20))
    log = JSON.stringify(await app.diagnostics.list())
  }
  assert.match(log, /读书 heard 2/)
  assert.doesNotMatch(log, /不读 heard/)
})
