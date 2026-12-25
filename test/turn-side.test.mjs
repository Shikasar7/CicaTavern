// What a card's scripts change at a turn's start is kept with the reply, over the chat as it is then: what a page saved
// while the reply was being written stays (server/turn-side.mjs). The same for the app's global variables, which an
// event that waits on the model writes when it ends.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { createApp } = await import('../server/http.mjs')

const until = async (check, what) => {
  const end = Date.now() + 15_000
  while (!check()) {
    if (Date.now() > end) throw new Error(`waited too long for ${what}`)
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

/** An app with a card whose one script is `content`, and a model that answers only when let go. */
async function setup(t, content) {
  const held = []
  const model = createServer(async (req, res) => {
    for await (const _chunk of req);
    held.push(() => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    })
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-turn-side-'))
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
  const send = async (p, body, method = 'POST') => {
    const answer = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const text = await answer.text()
    assert.equal(answer.status, 200, text.slice(0, 300))
    return text
  }
  const json = async (...args) => JSON.parse(await send(...args))
  const provider = await json('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await json('/api/settings', { model: `${provider.id}/writer`, autoFillChoices: false, autoFillUpdate: false }, 'PUT')
  const script = { type: 'script', enabled: true, name: '脚本', id: 's', content: `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})\n${content}`, info: '', button: { enabled: true, buttons: [] } }
  const file = { spec: 'chara_card_v2', data: { name: '千夏', first_mes: '蝉鸣。\n<initvar>\n回合: 0\n</initvar>', extensions: { tavern_helper: { scripts: [script] } } } }
  const card = await json('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify(file)).toString('base64') })
  const chat = await json('/api/chats', { cardId: card.id })
  const stored = () => app.store.getChat(chat.id)
  /** A turn; `meanwhile` runs while the model is being waited for. */
  const turn = async (meanwhile = async () => {}) => {
    const { path: floors } = JSON.parse(await (await fetch(`${base}/api/chats/${chat.id}`)).text())
    const done = send(`/api/chats/${chat.id}/turn`, { parentId: floors.at(-1).id, input: '你好' })
    await until(() => held.length, 'the model to be asked')
    await meanwhile()
    held.shift()()
    assert.match(await done, /"type":"done"/)
  }
  return { app, card, chat, json, held, stored, turn, base }
}

test('chat variables a page saves while the reply is written stay, beside those a script set as the turn began', async t => {
  const { chat, json, stored, turn } = await setup(t, `
eventOn(tavern_events.MESSAGE_SENT, () => {
  const vars = getVariables({ type: 'chat' })
  vars.发送次数 = (vars.发送次数 || 0) + 1
  vars.状态 = { ...(vars.状态 || {}), 脚本: vars.发送次数 }
  delete vars.用完
  replaceVariables(vars, { type: 'chat' })
})`)
  const page = patch => json(`/api/chats/${chat.id}/frame-vars`, patch, 'PUT')
  await page({ set: { 用完: 1, 旧的: 1, 状态: { 页面: 0 } } })
  await turn(() => page({ set: { 页面写的: '留着', 状态: { 页面: 2 } }, unset: ['旧的'] }))
  assert.deepEqual((await stored()).frameVars, { 发送次数: 1, 状态: { 页面: 2, 脚本: 1 }, 页面写的: '留着' })
  // Nothing saved meanwhile: as the script left them.
  await turn()
  assert.deepEqual((await stored()).frameVars, { 发送次数: 2, 状态: { 页面: 2, 脚本: 2 }, 页面写的: '留着' })
})

test('prompts a page injects or takes back while the reply is written, beside a script\'s own', async t => {
  const { chat, json, stored, turn } = await setup(t, `
eventOn(tavern_events.MESSAGE_SENT, () => {
  injectPrompts([{ id: '脚本', position: 'in_chat', depth: 0, role: 'system', content: '脚本的' }])
  uninjectPrompts(['脚本撤的'])
})`)
  const page = body => json(`/api/chats/${chat.id}/injections`, body)
  const one = (id, content) => ({ id, position: 'in_chat', depth: 0, role: 'system', content })
  await page({ prompts: [one('脚本撤的', '旧'), one('页面撤的', '旧'), one('不动', '旧')] })
  await turn(async () => {
    await page({ prompts: [one('页面加的', '新')] })
    await page({ uninject: ['页面撤的'] })
  })
  assert.deepEqual((await stored()).scriptInjections.map(prompt => prompt.id).sort(), ['不动', '脚本', '页面加的'].sort())
})

test('global variables saved elsewhere while a script waits on the model stay, beside the script\'s own', async t => {
  const { app, card, held, json, turn } = await setup(t, `
eventOn(tavern_events.MESSAGE_SENT, async () => {
  await generate({ user_input: '想一想' })
  insertOrAssignVariables({ 脚本: 1 }, { type: 'global' })
})`)
  await json(`/api/cards/${card.id}/script-permissions`, { model: true }, 'PUT')
  await json('/api/settings', { globalVarsPatch: { set: { 早就有: 1 } } }, 'PUT')
  // The first call the model gets is the script's: the page saves meanwhile, then the turn's own goes on.
  const playing = turn(async () => {
    await json('/api/settings', { globalVarsPatch: { set: { 页面: 2 }, unset: ['早就有'] } }, 'PUT')
    held.shift()()
    await until(() => held.length, 'the turn to ask the model')
  })
  await playing
  assert.deepEqual((await app.store.getSettings()).globalVars, { 脚本: 1, 页面: 2 })
})

test('a change over what is saved now: key by key, and item by item in the app\'s own lists', async () => {
  const { applySide, mergeChange, sideChanges } = await import('../server/turn-side.mjs')
  // Nothing saved since: the change as it is, order and all.
  const mine = { b: 1, a: 2 }
  assert.equal(mergeChange({ a: 1 }, mine, { a: 1 }), mine)
  // Both changed one value: the script's, as before. What it took out goes; a list is the card's, whole.
  assert.deepEqual(mergeChange({ a: 1, b: 1, l: [1] }, { a: 2, l: [1, 2] }, { a: 3, b: 1, c: 1, l: [1, 3] }), { a: 2, l: [1, 2], c: 1 })
  assert.deepEqual(mergeChange({ l: [{ id: 'x' }] }, { l: [{ id: 'y' }] }, { l: [{ id: 'x' }, { id: 'z' }] }), { l: [{ id: 'y' }] })
  assert.deepEqual(Object.keys(mergeChange({}, JSON.parse('{"__proto__":{"x":1}}'), { a: 1 })).sort(), ['__proto__', 'a'])
  assert.equal({}.x, undefined)

  // The regex a script and a page changed, and who wrote variables; a script's last injection taken back.
  const before = { title: '旧', regexChanges: { changed: { r1: { disabled: true } }, added: [{ id: 'old', v: 1 }] }, pluginVars: ['plugin:a'], scriptInjections: [{ id: 'one' }], nodes: {} }
  const after = { title: '旧', regexChanges: { changed: { r1: { disabled: true }, r2: { disabled: true } }, added: [{ id: 'mine', v: 1 }] }, pluginVars: ['plugin:a', 'plugin:b'], nodes: { n: {} } }
  const changes = sideChanges(before, after)
  assert.deepEqual(Object.keys(changes).sort(), ['pluginVars', 'regexChanges', 'scriptInjections'])
  const now = { title: '新', regexChanges: { changed: { r1: { disabled: false } }, added: [{ id: 'old', v: 1 }, { id: 'page', v: 1 }] }, pluginVars: ['plugin:a', 'plugin:c'], scriptInjections: [{ id: 'one' }], nodes: {} }
  applySide(now, changes)
  assert.deepEqual(now, { title: '新', regexChanges: { changed: { r1: { disabled: false }, r2: { disabled: true } }, added: [{ id: 'page', v: 1 }, { id: 'mine', v: 1 }] }, pluginVars: ['plugin:a', 'plugin:c', 'plugin:b'], nodes: {} })
  assert.equal(sideChanges(before, structuredClone(before)), null)
})

test('HTTP turn reads the chat at reservation and commit, not once more for its list', async t => {
  const { base, held, chat } = await setup(t, '')
  const headers = {'x-perf':'1','content-type':'application/json','x-agent-tavern':'1'}
  const response = fetch(base+'/api/chats/'+chat.id+'/turn',{method:'POST',headers,body:JSON.stringify({parentId:'root',input:'hello'})})
  await until(()=>held.length,'provider')
  held.shift()()
  const events = (await (await response).text()).split('\n').filter(s=>s.startsWith('data: ')).map(s=>JSON.parse(s.slice(6)))
  const done = events.find(e=>e.type==='done')
  assert.equal(done.perf.spans.find(s=>s.name==='chat.read').count,2)
  const list = await fetch(base+'/api/chats',{headers})
  const report = JSON.parse(decodeURIComponent(list.headers.get('x-perf-trace')))
  assert.equal(report.spans.find(s=>s.name==='chat.list').read,0)
  await list.json()
})

test('a busy story still reports its conflict inside the stream', async t => {
  const { base, chat, turn } = await setup(t, '')
  await turn(async () => {
    const res = await fetch(base + '/api/chats/' + chat.id + '/turn', {
      method: 'POST', body: '{}', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
    })
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /text\/event-stream/)
    assert.equal(JSON.parse((await res.text()).trim().slice(6)).status, 409)
  })
})
