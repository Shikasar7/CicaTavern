// 写到一半应用没了 (plans/91, server/turn-keep.mjs): the server process killed in the middle of a reply, and started again:
// what was written is in the chat, settled once. Real processes (turn-keep-server.mjs) on one data folder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { cp, mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CATEGORIES } from '../server/backup.mjs'
import { activePath } from '../server/chats.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createStore } from '../server/store.mjs'
import { createTurnKeep } from '../server/turn-keep.mjs'
import { pairedPair } from './sync-helpers.mjs'

const SERVER = fileURLToPath(new URL('turn-keep-server.mjs', import.meta.url))
const chunk = (delta, finish = null) => `data: ${JSON.stringify({ model: 'm1', choices: [{ delta, finish_reason: finish }] })}\n\n`
const update = ops => `<UpdateVariable><JSONPatch>${JSON.stringify(ops)}</JSONPatch></UpdateVariable>`
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
const HEARD = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { variables.stat_data.结算 = (variables.stat_data.结算 || 0) + 1 })
eventOn(tavern_events.MESSAGE_RECEIVED, id => {
  const vars = getVariables({ type: 'chat' })
  vars.听到 = [...(vars.听到 || []), id + ':' + getChatMessages(id)[0].message.slice(0, 4)]
  replaceVariables(vars, { type: 'chat' })
})`

/** A provider that outlives the servers: each request gets the next of `answers`, { think, pieces, hang }: `hang`, no more after them. */
async function provider(t, answers) {
  const asked = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    asked.push(JSON.parse(body))
    const { think = '', pieces = ['平常的一轮。'], hang = false } = answers.shift() ?? {}
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    if (think) res.write(chunk({ reasoning_content: think }))
    for (const piece of pieces) res.write(chunk({ content: piece }))
    if (hang) return
    res.write(chunk({}, 'stop'))
    res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 50 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  return { url: `http://127.0.0.1:${server.address().port}/v1`, asked }
}

async function world(t, answers, { data = {}, settings = {} } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-keep-'))
  const { url, asked } = await provider(t, answers)
  const going = new Set()
  t.after(async () => {
    for (const one of going) await one.kill()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  /** A server process. → { kill(), said(key) → that line's value, call } */
  async function start(how = '') {
    const child = spawn(process.execPath, [SERVER, dataRoot, how], { stdio: ['ignore', 'pipe', 'inherit'] })
    let out = ''
    const waiting = new Set()
    child.stdout.on('data', part => {
      out += part
      for (const look of waiting) look()
    })
    const gone = new Promise(resolve => child.once('exit', resolve))
    const said = key => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`the server did not say ${key}: ${out}`)), 40000)
      const look = () => {
        for (const line of out.split('\n').slice(0, -1)) {
          const value = line.startsWith('{') ? JSON.parse(line)[key] : undefined
          if (value === undefined) continue
          clearTimeout(timer)
          waiting.delete(look)
          return resolve(value)
        }
      }
      waiting.add(look)
      look()
    })
    const one = {
      said,
      // As a phone's system does it: no signal the process could hear.
      async kill() {
        going.delete(one)
        child.kill('SIGKILL')
        await gone
      },
    }
    going.add(one)
    if (how && how !== 'full') return one
    const base = `http://127.0.0.1:${await said('port')}`
    const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
    one.call = async (where, method = 'GET', body) => {
      const res = await fetch(base + where, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(40000) })
      return { status: res.status, ...(await res.json()) }
    }
    /** A turn read to its end, or, with `until`, till the page has been sent those words. */
    one.turn = async (chatId, body, { endpoint = 'turn', until = '' } = {}) => {
      const res = await fetch(`${base}/api/chats/${chatId}/${endpoint}`, { method: 'POST', headers, body: JSON.stringify(body) })
      let buffer = '', shown = ''
      const events = []
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        const frames = (buffer + value).split('\n\n')
        buffer = frames.pop()
        for (const frame of frames) {
          const event = frame.startsWith('data: ') ? JSON.parse(frame.slice(6)) : {}
          events.push(event)
          if (event.type === 'delta') shown += event.text
        }
        if (until && shown.includes(until)) {
          reader.cancel().catch(() => {})
          return { events, shown }
        }
      }
      return { events, shown, done: events.find(event => event.type === 'done'), error: events.find(event => event.type === 'error') }
    }
    return one
  }
  const store = createStore(dataRoot)
  await store.init()
  const made = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: url, apiKey: 'sk-test-1234567890abcd', models: [{ id: 'm1' }] })
  await store.saveProviders([made])
  await store.saveSettings({ model: `${made.id}/m1`, subscription: 'off', autoFillUpdate: false, autoFillChoices: false, autoContinue: false, ...settings })
  const first = await start()
  const card = await first.call('/api/cards/import', 'POST', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '你好', ...data } })).toString('base64') })
  const { id: chatId } = await first.call('/api/chats', 'POST', { cardId: card.id })
  const turns = path.join(dataRoot, 'turns')
  const words = () => readFile(path.join(turns, `${chatId}.txt`), 'utf8').catch(() => '')
  return {
    dataRoot, asked, start, first, card, chatId, turns, words,
    saved: async () => JSON.parse(await readFile(path.join(dataRoot, 'chats', `${chatId}.json`), 'utf8')),
    save: chat => writeFile(path.join(dataRoot, 'chats', `${chatId}.json`), JSON.stringify(chat)),
    left: async () => (await readdir(turns)).sort(),
    settings: async () => JSON.parse(await readFile(path.join(dataRoot, 'settings.json'), 'utf8')),
    spent: async () => (await readFile(path.join(dataRoot, 'usage.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).length,
    log: async () => (await readFile(path.join(dataRoot, 'logs', 'errors.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map(line => JSON.parse(line)),
    /** Till the words so far are on disk. */
    async onDisk(text) {
      for (const end = Date.now() + 10000; !(await words()).includes(text); await pause(50)) if (Date.now() > end) assert.fail(`not on disk: ${await words()}`)
    },
  }
}

const VENUE = { level: 'on', archetype: 'estate', cast: [{ name: '苏绾' }, { name: '江离' }], recruits: [{ name: '阿福', star: 2 }], recruit: { token: '江湖帖', start: 10 }, bindings: { money: '主角.银两' } }
const GAME = { level: 'full', start: { things: [{ name: '盘缠袋', count: 2 }] }, companions: { 苏绾: { attributes: {}, skills: {} } } }

test('killed in the middle of a reply: at the next start the words are in the chat, variables, dice, money and use settled once, and 继续生成 goes on', { timeout: 120000 }, async t => {
  const HALF = `雨停了，她推开门。${update([{ op: 'delta', path: '/主角/银两', value: -7 }])}\n「进来吧😀」她说，手里还`
  const w = await world(t, [{ pieces: ['开门。'] }, { think: '想一想', pieces: [...HALF], hang: true }, { pieces: ['提着灯笼。'] }], {
    settings: { globalVars: { visits: 4 } },
    data: {
      first_mes: '你好\n<initvar>\n主角:\n  银两: 300\n结算: 0\n</initvar>',
      character_book: { name: '书', entries: [{ keys: [], constant: true, enabled: true, comment: '数', content: '{{addglobalvar::visits::1}}{{addvar::来过::1}}' }] },
      extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '听', id: '听', content: HEARD, info: '', button: { enabled: true, buttons: [] } }] } },
    },
  })
  const { first, chatId, card } = w
  const store = createStore(w.dataRoot)
  const kept = await store.getCard(card.id)
  await store.saveCard({ ...kept, media: { ...kept.media, roster: VENUE.cast } })
  for (const [which, book] of [['game', GAME], ['sim', VENUE]]) assert.equal((await first.call(`/api/cards/${card.id}/${which}`, 'PUT', book)).status, 200)
  const begun = await first.turn(chatId, { parentId: 'root', input: '走吧' })
  assert.equal(begun.error, undefined, begun.error?.message)
  assert.deepEqual(await w.left(), [], 'a turn that ended leaves nothing')
  const parentId = begun.done.nodeId
  const before = await w.saved()
  const [visits, spent] = [(await w.settings()).globalVars.visits, await w.spent()]
  assert.deepEqual([visits, before.frameVars.来过, spent], [5, 1, 1])

  const turn = { parentId, input: '开张', game: { check: { stat: '灵巧', dc: 12 } }, sim: { ops: [{ op: 'from_bag', name: '盘缠袋', count: 1 }, { op: 'open_day' }] } }
  const { events } = await first.turn(chatId, turn, { until: '手里还' })
  const sheet = events.find(event => event.type === 'start').sheet
  await w.onDisk('手里还')
  assert.deepEqual(await w.left(), [`${chatId}.json`, `${chatId}.txt`])
  assert.deepEqual(Object.keys((await w.saved()).nodes), Object.keys(before.nodes), 'nothing in the chat itself while it is written')
  await first.kill()

  const second = await w.start()
  const view = await second.call(`/api/chats/${chatId}`)
  const reply = view.path.at(-1)
  assert.deepEqual([reply.raw, reply.truncated, reply.closed, view.running, view.path.length], [HALF, 'broken', true, false, 5])
  assert.equal(reply.served, 'm1')
  const chat = await w.saved()
  const node = activePath(chat).at(-1), user = chat.nodes[node.parent]
  assert.equal(user.parent, parentId)
  assert.ok(user.check?.roll, 'the roll is the one that was thrown')
  assert.ok(user.prompt.includes('开张'))
  // As the page was told when the turn began, the venue's day on top.
  const bag = one => one.things.find(thing => thing.name === '盘缠袋')?.count
  assert.equal(bag(sheet), 1)
  assert.equal(bag(node.game), 1, 'out of the bag once')
  const { dataRoot } = w
  // The same turn cut off upstream instead, on a copy of the story before it: every number the same.
  const other = await world(t, [{ pieces: [...HALF], hang: true }])
  await other.first.kill()
  for (const name of ['cards', 'worldbooks']) await cp(path.join(dataRoot, name), path.join(other.dataRoot, name), { recursive: true, force: true })
  await writeFile(path.join(other.dataRoot, 'chats', `${chatId}.json`), JSON.stringify(before))
  const live = await other.start()
  const stream = live.turn(chatId, turn)
  await pause(1500)
  await live.call(`/api/chats/${chatId}/stop`, 'POST', {})
  const cut = (await stream).done
  assert.ok(cut, 'stopped with its words')
  const twin = JSON.parse(await readFile(path.join(other.dataRoot, 'chats', `${chatId}.json`), 'utf8'))
  const twinNode = activePath(twin).at(-1), twinUser = twin.nodes[twinNode.parent]
  for (const key of ['text', 'display', 'state', 'game', 'sim', 'stateChanges', 'templateWrites']) assert.deepEqual(node[key], twinNode[key], key)
  for (const key of ['text', 'prompt', 'check', 'gameOps', 'gameWrites', 'simOps', 'simWrites', 'injected']) assert.deepEqual(user[key], twinUser[key], key)
  assert.deepEqual([chat.frameVars.来过, chat.frameVars.听到], [2, ['2:开门。', '4:雨停了，']], 'written once, heard of once')
  assert.equal(node.state.结算, 2)
  assert.equal((await w.settings()).globalVars.visits, 6)
  assert.equal(await w.spent(), 1, 'a provider tells the tokens at the end')
  assert.deepEqual(await w.left(), [])
  assert.match((await second.call('/api/diagnostics/report', 'POST', {})).text, /写到一半的回复.*已经放回对话里/)

  // Started once more: nothing happens again.
  await second.kill()
  const third = await w.start()
  assert.deepEqual((await w.saved()).nodes, chat.nodes)
  const more = await third.turn(chatId, { nodeId: node.id }, { endpoint: 'continue' })
  assert.equal(more.error, undefined, more.error?.message)
  const whole = more.done.chat.path.at(-1)
  assert.deepEqual([whole.raw, whole.truncated, whole.closed, whole.siblingCount], [`${HALF}提着灯笼。`, undefined, undefined, 2])
  assert.equal(w.asked.length, 3)
  assert.equal(await w.spent(), 2)
  assert.equal(activePath(await w.saved()).at(-1).state.主角.银两, node.state.主角.银两)
})

test('killed while written anew, and while written on: another version of that reply, the ones before it there', { timeout: 120000 }, async t => {
  const w = await world(t, [{ pieces: ['第一版。'] }, { pieces: ['第二版写到'], hang: true }, { pieces: ['这里，又'], hang: true }])
  const { done } = await w.first.turn(w.chatId, { parentId: 'root', input: '走吧' })
  const userNodeId = done.chat.path.at(-2).id
  await w.first.turn(w.chatId, { userNodeId }, { endpoint: 'regenerate', until: '写到' })
  await w.onDisk('写到')
  await w.first.kill()
  const second = await w.start()
  let reply = (await second.call(`/api/chats/${w.chatId}`)).path.at(-1)
  assert.deepEqual([reply.raw, reply.siblingCount, reply.closed], ['第二版写到', 2, true])
  await second.turn(w.chatId, { nodeId: reply.id }, { endpoint: 'continue', until: '又' })
  await w.onDisk('又')
  await second.kill()
  const third = await w.start()
  reply = (await third.call(`/api/chats/${w.chatId}`)).path.at(-1)
  assert.deepEqual([reply.raw, reply.siblingCount, reply.closed], ['第二版写到这里，又', 3, true])
  assert.equal(Object.keys((await w.saved()).nodes).length, 5)
})

test('killed again while it is put back: before the save, the words are in a file and the log says where; after it, once in the chat', { timeout: 120000 }, async t => {
  for (const how of ['before', 'after']) {
    const w = await world(t, [{ pieces: ['她推开门，'], hang: true }, { pieces: ['她推开门，'], hang: true }])
    await w.first.turn(w.chatId, { parentId: 'root', input: '走吧' }, { until: '门' })
    await w.onDisk('门')
    await w.first.kill()
    const again = await w.start(how)
    await again.said('at')
    assert.ok((await w.left()).includes(`${w.chatId}.json.tried`))
    if (how === 'before') {
      // One that takes long holds up neither the start nor the other chats: its own counts as being written.
      const view = await (await fetch(`http://127.0.0.1:${await again.said('port')}/api/chats/${w.chatId}`)).json()
      assert.deepEqual([view.running, view.path.length], [true, 1])
    }
    await again.kill()
    const last = await w.start()
    const { path: story, running } = await last.call(`/api/chats/${w.chatId}`)
    assert.equal(running, false)
    const left = await w.left()
    if (how === 'after') {
      assert.deepEqual([story.length, story.at(-1).raw], [3, '她推开门，'])
      assert.deepEqual(left, [])
      continue
    }
    assert.equal(story.length, 1)
    assert.equal(left.length, 1)
    assert.match(left[0], /\.kept\.txt$/)
    assert.equal(await readFile(path.join(w.turns, left[0]), 'utf8'), '她推开门，')
    const [entry] = await w.log()
    assert.equal(entry.what, '写到一半的回复')
    assert.ok(entry.message.includes(left[0]), entry.message)
    // Said once; and deleting the chat takes the file.
    await last.kill()
    const next = await w.start()
    assert.equal((await w.log()).length, 1)
    assert.deepEqual(await w.left(), left)
    assert.equal((await next.call(`/api/chats/${w.chatId}`, 'DELETE')).status, 200)
    assert.deepEqual(await w.left(), [])
  }
})

test('the disk full as it is put back: the next start does it', { timeout: 120000 }, async t => {
  const w = await world(t, [{ pieces: ['她推开门，'], hang: true }])
  await w.first.turn(w.chatId, { parentId: 'root', input: '走吧' }, { until: '门' })
  await w.onDisk('门')
  await w.first.kill()
  const full = await w.start('full')
  assert.equal((await full.call(`/api/chats/${w.chatId}`)).path.length, 1)
  assert.deepEqual(await w.left(), [`${w.chatId}.json`, `${w.chatId}.txt`])
  await full.kill()
  const roomy = await w.start()
  assert.equal((await roomy.call(`/api/chats/${w.chatId}`)).path.at(-1).raw, '她推开门，')
  assert.deepEqual(await w.left(), [])
})

test('the chat played on, put back as it was, deleted or damaged meanwhile: it is left alone, and the words are in a file unless it is gone', { timeout: 180000 }, async t => {
  const w = await world(t, [{ pieces: ['开门。'] }, { pieces: ['她伸手，'], hang: true }])
  const opening = await w.saved()
  const { done } = await w.first.turn(w.chatId, { parentId: 'root', input: '走吧' })
  const start = await w.saved()
  await w.first.turn(w.chatId, { parentId: done.nodeId, input: '敲门' }, { until: '手' })
  await w.onDisk('手')
  await w.first.kill()
  const files = await Promise.all(['json', 'txt'].map(async end => [`${w.chatId}.${end}`, await readFile(path.join(w.turns, `${w.chatId}.${end}`))]))
  const setUp = async () => {
    for (const name of await w.left()) await rm(path.join(w.turns, name))
    for (const [name, data] of files) await writeFile(path.join(w.turns, name), data)
  }
  // Played on (on another device, say, from the same place).
  const on = structuredClone(start)
  on.nodes.u = { id: 'u', parent: done.nodeId, role: 'user', text: '别的话', prompt: '别的话', sel: 'a', createdAt: '2026-01-01T00:00:00.000Z' }
  on.nodes.a = { ...on.nodes[done.nodeId], id: 'a', parent: 'u', text: '别的回复。', display: '别的回复。', sel: null, createdAt: '2026-01-01T00:00:00.000Z' }
  on.nodes[done.nodeId].sel = 'u'
  for (const [what, chat] of [['played on', on], ['an older copy put back', opening]]) {
    await setUp()
    await w.save(chat)
    const server = await w.start()
    const text = await readFile(path.join(w.dataRoot, 'chats', `${w.chatId}.json`), 'utf8')
    assert.equal(text, JSON.stringify(chat), what)
    const left = await w.left()
    assert.deepEqual([left.length, await readFile(path.join(w.turns, left[0]), 'utf8')], [1, '她伸手，'], what)
    await server.kill()
  }
  // Edited, its place the same: it goes on from the story as it is now.
  await setUp()
  const edited = structuredClone(start)
  edited.title = '改过的名字'
  edited.nodes[done.nodeId].text = edited.nodes[done.nodeId].display = '门开着。'
  await w.save(edited)
  let server = await w.start()
  let view = await server.call(`/api/chats/${w.chatId}`)
  assert.deepEqual([view.title, ...view.path.slice(-3).map(node => node.raw)], ['改过的名字', '门开着。', '敲门', '她伸手，'])
  await server.kill()
  // The turn had been saved, and the process went before its record did.
  await setUp()
  server = await w.start()
  assert.equal((await server.call(`/api/chats/${w.chatId}`)).path.length, 5)
  assert.deepEqual(await w.left(), [])
  await server.kill()
  // Damaged: the words are kept, the app starts.
  await setUp()
  await writeFile(path.join(w.dataRoot, 'chats', `${w.chatId}.json`), '{"nodes": nonsense')
  server = await w.start()
  assert.equal((await w.left()).filter(name => name.endsWith('.kept.txt')).length, 1)
  await server.kill()
  // Deleted.
  await setUp()
  await rm(path.join(w.dataRoot, 'chats', `${w.chatId}.json`), { force: true })
  server = await w.start()
  assert.deepEqual(await w.left(), [])
  await server.kill()
  // A record that cannot be read, and words of no turn.
  await setUp()
  await writeFile(path.join(w.turns, `${w.chatId}.json`), '{"v":1,"chatId":')
  await writeFile(path.join(w.turns, 'stray.txt'), '没有回合的字')
  await w.save(start)
  server = await w.start()
  assert.equal((await server.call(`/api/chats/${w.chatId}`)).path.length, 3)
  assert.deepEqual((await w.left()).map(name => name.split('.').at(-2)), ['kept'])
})

test('nothing written yet, or only what is not shown: nothing is put in the chat', { timeout: 120000 }, async t => {
  const w = await world(t, [{ think: '想了很久', pieces: [], hang: true }, { pieces: ['<UpdateVariable>[{"op":'], hang: true }])
  w.first.turn(w.chatId, { parentId: 'root', input: '走吧' }).catch(() => {})
  for (const end = Date.now() + 10000; !(await readdir(w.turns).catch(() => [])).length && Date.now() < end;) await pause(50)
  await pause(300)
  await w.first.kill()
  const second = await w.start()
  assert.equal((await second.call(`/api/chats/${w.chatId}`)).path.length, 1)
  assert.deepEqual(await w.left(), [])
  second.turn(w.chatId, { parentId: 'root', input: '走吧' }).catch(() => {})
  await w.onDisk('op')
  await second.kill()
  const third = await w.start()
  assert.equal((await third.call(`/api/chats/${w.chatId}`)).path.length, 1)
  assert.deepEqual(await w.left(), [])
})

test('turns/ cannot be written: the turn is as ever', { timeout: 60000 }, async t => {
  const w = await world(t, [{ pieces: ['开门。', '她出来了。'] }])
  await writeFile(w.turns, 'a file where the folder would be')
  const { done, error } = await w.first.turn(w.chatId, { parentId: 'root', input: '走吧' })
  assert.equal(error, undefined, error?.message)
  assert.equal(done.chat.path.at(-1).raw, '开门。她出来了。')
})

test('the words on disk: at most once a second, whole after a write that stopped halfway, over from the start when the reply is', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'keep-'))
  const probe = await open(path.join(root, 'probe'), 'w')
  const proto = Object.getPrototypeOf(probe)
  await probe.close()
  const real = proto.write
  let writes = 0, fail = 0
  t.after(async () => {
    proto.write = real
    await rm(root, { recursive: true, force: true })
  })
  proto.write = async function (buffer, offset, length, position) {
    writes += 1
    if (!fail) return real.call(this, buffer, offset, length, position)
    fail -= 1
    // Some of it goes in, then there is no room.
    await real.call(this, buffer, offset, Math.min(4, length), position)
    throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' })
  }
  const keep = createTurnKeep(root, { every: 100 })
  const turn = keep.begin({ chatId: 'c', input: { prepared: {} } })
  const on = () => readFile(path.join(root, 'turns', 'c.txt'), 'utf8')
  await pause(100)
  const began = Date.now()
  for (let i = 0; i < 60; i++) {
    turn.push('字')
    await pause(10)
  }
  const most = Math.ceil((Date.now() - began) / 100) + 1
  assert.ok(writes > 1 && writes <= most, `${writes} writes, at most ${most}`)
  fail = 2
  turn.push('半个\uD83D')
  await pause(400)
  assert.equal(await on(), '字'.repeat(60) + '半个')
  turn.push('\uDE00完')
  await pause(300)
  assert.equal(await on(), '字'.repeat(60) + '半个😀完')
  turn.restart()
  turn.push('重来')
  await pause(300)
  assert.equal(await on(), '重来')
  assert.deepEqual(await keep.left(), [{ chatId: 'c', tried: false }])
  // One left there that could not go back yet is not written over by the chat's next turn.
  await turn.end()
  assert.deepEqual(await readdir(path.join(root, 'turns')), [])
  await writeFile(path.join(root, 'turns', 'c.json'), '{}')
  await writeFile(path.join(root, 'turns', 'c.txt'), '上次的')
  const next = keep.begin({ chatId: 'c', input: { prepared: {} } })
  next.push('这次的')
  await next.end()
  const [kept, ...rest] = await readdir(path.join(root, 'turns'))
  assert.deepEqual([await readFile(path.join(root, 'turns', kept), 'utf8'), rest], ['上次的', []])
})

test('turns/ goes with no backup and no sync', { timeout: 60000 }, async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('turns/c.json', '{}')
  await a.put('turns/c.txt', '写到一半')
  await a.put('worldbooks/w1.json', { id: 'w1', name: '一本书', entries: [] })
  const { path: file } = await a.ok('/api/backup/export', { method: 'POST', body: { include: CATEGORIES } })
  const zip = Buffer.from(await (await fetch(a.base + file)).arrayBuffer())
  assert.ok(zip.includes('data/worldbooks/w1.json'))
  assert.equal(zip.includes('turns/'), false)
  await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  assert.equal(await b.has('worldbooks/w1.json'), true)
  assert.equal(await b.has('turns/c.txt'), false)
})
