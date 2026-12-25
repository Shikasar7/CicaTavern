// A one-shot injection (injectPrompts … { once: true }) goes with the next turn's message, whenever it was made: one
// made while a reply is being written was in no message yet, and used to be taken out with that turn (plans/75).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { afterTurn, injectPrompts, onceOf } from '../server/injections.mjs'

const once = (chat, id, content, writing = false) => injectPrompts(chat, [{ id, content }], { once: true, writing })
const ids = chat => (chat.scriptInjections ?? []).map(one => one.id)

test('what a turn sent goes after it; one made, changed or asked for again since stays for the next', () => {
  const chat = {}
  for (const id of ['sent', 'changed', 'again']) once(chat, id, '旧的')
  injectPrompts(chat, [{ id: 'always', content: '每轮' }])
  const sent = onceOf(chat)
  assert.deepEqual(sent.map(one => one.id), ['sent', 'changed', 'again'])
  assert.equal(once(chat, 'late', '新的', true), true)
  assert.equal(once(chat, 'changed', '改过', true), true)
  assert.equal(once(chat, 'again', '旧的', true), true, 'the same words again are one more, for the next turn')
  assert.equal(afterTurn(chat, sent), true)
  assert.deepEqual(ids(chat).sort(), ['again', 'always', 'changed', 'late'])
  // The next turn sends those three, and they go with it.
  assert.equal(afterTurn(chat, onceOf(chat)), true)
  assert.deepEqual(ids(chat), ['always'])
  assert.equal(afterTurn(chat, onceOf(chat)), false)
})

test('no reply being written: the same injection again changes nothing, also after one asked for again', () => {
  const chat = {}
  assert.equal(once(chat, 'a', '一'), true)
  assert.equal(once(chat, 'a', '一'), false)
  assert.equal(once(chat, 'a', '一', true), true)
  assert.equal(once(chat, 'a', '一'), false, 'still the one for the next turn')
  assert.equal(ids(chat).length, 1)
  // One that stays is no one-shot: nothing to tell apart.
  injectPrompts(chat, [{ id: 'b', content: '二' }])
  assert.equal(injectPrompts(chat, [{ id: 'b', content: '二' }], { writing: true }), false)
})

// One that follows the variables, so it runs on the server.
const SCRIPT = `
eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})
eventOn(tavern_events.GENERATION_ENDED, () => {
  injectPrompts([{ id: '脚本', position: 'in_chat', depth: 0, content: '脚本写给下一轮的' }], { once: true })
})`

async function setup(t, scripts = []) {
  const sent = []
  const gate = { hold: null, reached: null }
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    sent.push(JSON.parse(body).messages.at(-1).content)
    if (gate.hold) {
      gate.reached()
      await gate.hold
    }
    if (body.includes('断线')) {
      res.writeHead(500, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'down' } }))
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '雨落。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-once-'))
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
  const provider = await (await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })).json()
  await send('/api/settings', { model: `${provider.id}/writer`, autoFillChoices: false }, 'PUT')
  const card = { spec: 'chara_card_v3', spec_version: '3.0', data: { name: '雨夜', description: '夜里', first_mes: '你好。', extensions: { tavern_helper: { scripts } } } }
  const { id: cardId } = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify(card)).toString('base64') })).json()
  let chat = await (await send('/api/chats', { cardId })).json()
  const inject = async (id, content) => assert.equal((await send(`/api/chats/${chat.id}/injections`, { prompts: [{ id, content }], once: true })).status, 200)
  /** A turn; `during` runs while its reply is being written. → what the model was sent as the newest message. */
  const turn = async (input, { during = null, done = true, again = false } = {}) => {
    let release = null
    const reached = during && new Promise(resolve => Object.assign(gate, { hold: new Promise(go => (release = go)), reached: resolve }))
    const body = again ? { userNodeId: chat.path.at(-2).id } : { parentId: chat.path.at(-1).id, input }
    const running = send(`/api/chats/${chat.id}/${again ? 'regenerate' : 'turn'}`, body).then(res => res.text())
    if (during) {
      await reached
      try {
        await during()
      } finally {
        gate.hold = null
        release()
      }
    }
    const text = await running
    assert[done ? 'match' : 'doesNotMatch'](text, /"type":"done"/)
    chat = await (await send(`/api/chats/${chat.id}`, undefined, 'GET')).json()
    return sent.at(-1)
  }
  return { turn, inject, sent, kept: async () => ids(await app.store.getChat(chat.id)) }
}

test('an injection made while the reply is being written goes with the next turn, once', async t => {
  const { turn, inject, kept } = await setup(t)
  await inject('天气', '外面下雨')
  const first = await turn('出门', { during: async () => {
    await inject('来信', '收到一封信')
    await inject('天气', '外面下雨')
  } })
  assert.match(first, /外面下雨/)
  assert.doesNotMatch(first, /收到一封信/)
  assert.deepEqual((await kept()).sort(), ['天气', '来信'].sort())
  const second = await turn('看信')
  assert.match(second, /收到一封信/)
  assert.match(second, /外面下雨/)
  assert.deepEqual(await kept(), [])
  assert.doesNotMatch(await turn('回家'), /收到一封信|外面下雨/)
})

test('a turn that fails and a reply written anew take none of them', async t => {
  const { turn, inject, kept } = await setup(t)
  await turn('出门')
  await inject('来信', '收到一封信')
  await turn('断线', { done: false, during: () => inject('来信', '收到一封信') })
  assert.deepEqual(await kept(), ['来信'])
  assert.doesNotMatch(await turn('', { again: true, during: () => inject('口信', '有人带话') }), /收到一封信|有人带话/)
  assert.deepEqual((await kept()).sort(), ['来信', '口信'].sort())
  assert.match(await turn('看信'), /收到一封信[\s\S]*有人带话/)
  assert.deepEqual(await kept(), [])
})

test("a script on the server that injects as the reply ends: each next turn has it, the same words every time", async t => {
  const { turn } = await setup(t, [{ type: 'script', enabled: true, name: '记事', id: 's', content: SCRIPT, info: '', button: { enabled: true, buttons: [] }, data: {} }])
  assert.doesNotMatch(await turn('一'), /脚本写给下一轮的/)
  for (const input of ['二', '三']) assert.equal((await turn(input)).split('脚本写给下一轮的').length, 2)
})
