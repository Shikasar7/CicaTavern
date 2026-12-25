// 聊天发图 (plans/73 第二版), 第 2 段: the pictures in what the model is sent: which go, how each API gets them, and a
// model that takes none.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { complete, normalizeProvider, picturesRefused, seesPictures } from '../server/providers.mjs'
import { activePath } from '../server/chats.mjs'
import { joinTurn, turnRequest, withLead } from '../server/engine.mjs'
import { turnHooks } from '../server/transport-turn.mjs'
import { sentPictures } from '../web/shared/chat-pictures.js'

const jpeg = (w, h, extra = '') => {
  const sof = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0])
  sof.writeUInt16BE(h, 5)
  sof.writeUInt16BE(w, 7)
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from(extra)])
}
const pic = name => ({ data: jpeg(8, 6, name).toString('base64') })
const url = name => `data:image/jpeg;base64,${pic(name).data}`
const APIS = ['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative']

const listen = async (t, handle) => {
  const server = createServer(handle)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}
const bodyOf = async req => {
  let body = ''
  for await (const chunk of req) body += chunk
  return body ? JSON.parse(body) : null
}

/** What `messages` go as to each API. */
async function bodyFor(t, api, messages) {
  let seen
  const baseURL = await listen(t, async (req, res) => {
    seen = await bodyOf(req)
    res.writeHead(500)
    res.end('{}')
  })
  await complete({ id: 'p', api, name: 'x', baseURL, proxy: 'direct', apiKey: 'k' }, 'claude-x', { system: 's', messages, maxTokens: 9 }).catch(() => {})
  return seen
}

test('each API gets the pictures its own way, ahead of the words, numbered when there are several', async t => {
  const one = { type: 'image/jpeg', data: 'QUJD' }
  const two = { type: 'image/png', data: 'REVG' }
  const messages = [{ role: 'user', content: '看', pictures: [one, two] }, { role: 'assistant', content: '好' }, { role: 'user', content: '再看', pictures: [one] }, { role: 'assistant', content: '好' }, { role: 'user', content: '说' }]
  const [chat, responses, claude, gemini] = await Promise.all(APIS.map(api => bodyFor(t, api, messages)))
  const text = text => ({ type: 'text', text })
  const image = p => ({ type: 'image_url', image_url: { url: `data:${p.type};base64,${p.data}` } })
  assert.deepEqual(chat.messages.slice(1).map(m => m.content), [[text('图 1'), image(one), text('图 2'), image(two), text('看')], '好', [image(one), text('再看')], '好', '说'])
  const input = text => ({ type: 'input_text', text })
  const seen = p => ({ type: 'input_image', image_url: `data:${p.type};base64,${p.data}` })
  assert.deepEqual(responses.input.map(m => m.content), [[input('图 1'), seen(one), input('图 2'), seen(two), input('看')], '好', [seen(one), input('再看')], '好', '说'])
  const block = p => ({ type: 'image', source: { type: 'base64', media_type: p.type, data: p.data } })
  assert.deepEqual(claude.messages.slice(0, 3).map(m => m.content), [[text('图 1'), block(one), text('图 2'), block(two), text('看')], '好', [block(one), text('再看')]])
  const inline = p => ({ inlineData: { mimeType: p.type, data: p.data } })
  assert.deepEqual(gemini.contents[0], { role: 'user', parts: [{ text: '图 1' }, inline(one), { text: '图 2' }, inline(two), { text: '看' }] })
})

test('Anthropic: the cache marks stay on the words of a message with pictures', async t => {
  const picture = { type: 'image/jpeg', data: 'QUJD' }
  const { messages } = await bodyFor(t, 'anthropic-messages', [{ role: 'user', content: '一', pictures: [picture], cache: true }, { role: 'assistant', content: '好' }, { role: 'user', content: '二', pictures: [picture] }])
  for (const at of [0, 2]) assert.deepEqual(messages[at].content.map(part => [part.type, Boolean(part.cache_control)]), [['image', false], ['text', true]])
})

test('which go: the newest, up to four, not one switched off; within a message its last ones', () => {
  const user = (id, ...files) => ({ id, role: 'user', pictures: files.map(file => (typeof file === 'string' ? { file: `${file}.jpg` } : file)) })
  const list = nodes => [...sentPictures(nodes)].map(([id, files]) => `${id}:${files.join()}`).sort()
  const nodes = [user('a', '1', '2', '3'), { id: 'r', role: 'assistant' }, user('b', '4', { file: '5.jpg', off: true }), user('c', '6')]
  assert.deepEqual(list(nodes), ['a:2.jpg,3.jpg', 'b:4.jpg', 'c:6.jpg'])
  assert.equal(sentPictures(nodes, 4).size, 0)
  assert.deepEqual([...sentPictures(nodes, 3).keys()], ['c'])
})

test('messages made one keep the pictures of both', () => {
  const a = { role: 'user', content: '一', pictures: [{ file: 'a.jpg' }] }
  const b = { role: 'user', content: '二', pictures: [{ file: 'b.jpg' }] }
  assert.deepEqual(joinTurn([a], [b]), [{ role: 'user', content: '一\n\n二', pictures: [...a.pictures, ...b.pictures] }])
  assert.deepEqual(withLead({ presetLead: [{ role: 'user', content: '开头' }] }, [a])[0], { ...a, content: '开头\n\n一' })
  for (const api of APIS) {
    const sent = turnRequest({ provider: { api } }, { sending: { prompt: '说', pictures: b.pictures, presetTail: { messages: [{ role: 'user', content: '尾' }] } }, prefill: '好', asPrefill: false })
    assert.deepEqual(sent.map(m => m.pictures?.length ?? 0), sent.map((_, i) => (i ? 0 : 1)), api)
  }
})

test('a refusal is known by its words; one about the picture itself, or a content check, is not one', () => {
  const refused = (body, providerStatus = 400) => picturesRefused(Object.assign(new Error(`${providerStatus} ${body}`), { providerStatus, body }))
  for (const text of [
    'Failed to deserialize the JSON body into the target type: messages[1]: unknown variant `image_url`, expected `text` at line 1',
    'Invalid content type. image_url is only supported by certain models.',
    "'claude-x' does not support image input.", 'This model does not support images. Please use a model that does.',
    'At most 0 image(s) may be provided in one request.', 'text-model is not a multimodal model', 'Image input modality is not enabled for models/gemma',
    '`image_url` is not supported by this model', '该模型不支持图片输入', '当前模型不支持多模态',
  ]) assert.equal(refused(text), true, text)
  assert.equal(refused('No endpoints found that support image input', 404), true)
  for (const text of [
    'Unsupported image format: image/bmp', 'This model does not support image formats other than PNG', 'does not accept images larger than 5 MB', 'image exceeds 5 MB maximum',
    'Could not process image', 'The image was flagged by our content policy', 'max_tokens is too large', '不支持图片格式 bmp', 'You uploaded an unsupported image. Please make sure your image is valid.',
  ]) assert.equal(refused(text), false, text)
  assert.equal(refused('does not support image input', 500), false)
})

test('whether a model takes pictures: the player first, then a refusal, then its provider\'s list', () => {
  const provider = pictures => normalizeProvider({ id: 'p', name: 'x', api: 'openai-completions', baseURL: 'https://x.test', models: [{ id: 'm', ...(pictures === undefined ? {} : { pictures }) }] })
  const p = provider()
  const ref = `${p.id}/m`
  assert.equal(seesPictures(p, 'm'), null)
  assert.equal(seesPictures(p, 'm', { [ref]: { listed: true } }), true)
  assert.equal(seesPictures(p, 'm', { [ref]: { listed: true, refused: 'then' } }), false)
  const own = provider(true)
  assert.equal(seesPictures(own, 'm', { [`${own.id}/m`]: { refused: 'then' } }), true)
})

/** The whole app before a model of `api` that takes pictures unless `blind`. */
async function appAt(t, { api = 'openai-completions', card = true, data = {} } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-pictures-'))
  const seen = []
  const model = { blind: false, reply: '好的。', listed: null }
  const baseURL = await listen(t, async (req, res) => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ data: model.listed }))
    }
    const body = await bodyOf(req)
    seen.push(body)
    if (model.blind && JSON.stringify(body).includes('image_url')) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'unknown variant `image_url`, expected `text`', input: body } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: model.reply }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (pathname, method = 'GET', body) => (await fetch(`${base}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined })).json()
  const added = await call('/api/providers', 'POST', { name: 'Fake', api, baseURL, apiKey: 'sk-test', models: ['m1'] })
  const provider = added.id ?? added.providers.at(-1).id
  await call('/api/settings', 'PUT', { model: `${provider}/m1` })
  await app.store.saveSettings({ privacyNotice: 1, autoFillChoices: false, autoFillUpdate: false })
  let cardId = 'direct'
  if (card) {
    const made = normalizeCard({ spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你好，旅人。', ...data } })
    await app.store.saveCard(made)
    cardId = made.id
  }
  const chat = await call('/api/chats', 'POST', { cardId })
  const read = () => app.store.getChat(chat.id)
  const post = async (kind, body) => {
    const res = await fetch(`${base}/api/chats/${chat.id}/${kind}`, { method: 'POST', headers, body: JSON.stringify(body) })
    return (await res.text()).trim().split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6))).at(-1)
  }
  const turn = async (input, ...pictures) => post('turn', { parentId: activePath(await read()).findLast(node => node.role === 'assistant').id, input, pictures })
  const asked = body => body.messages.filter(message => message.role === 'user')
  // The last story request: the ones after it for options and the like are not its.
  const picturesIn = body => asked(body).map(message => (Array.isArray(message.content) ? message.content.filter(part => part.type === 'image_url').map(part => part.image_url.url) : []))
  const wordsOf = message => (Array.isArray(message.content) ? message.content.filter(part => part.type === 'text').map(part => part.text).join('\n') : message.content)
  return { root, app, call, chat, provider, read, post, turn, seen, model, asked, picturesIn, wordsOf }
}

test('a picture goes with its message and stays in the history: what was sent before is sent the same', async t => {
  const { turn, seen, picturesIn, asked, wordsOf } = await appAt(t)
  const first = await turn('看这个', pic('a'))
  assert.equal(first.type, 'done', JSON.stringify(first).slice(0, 300))
  await turn('然后呢')
  await turn('', pic('b'))
  assert.deepEqual(picturesIn(seen[0]), [[url('a')]])
  assert.deepEqual(picturesIn(seen[1]), [[url('a')], []])
  assert.deepEqual(picturesIn(seen[2]), [[url('a')], [], [url('b')]])
  assert.match(wordsOf(asked(seen[2]).at(-1)), /<玩家输入>\n请结合当前对话回应上面的图片。\n<\/玩家输入>/)
  await turn('再说')
  const at = seen[2].messages.length
  assert.deepEqual(seen[3].messages.slice(0, at), seen[2].messages, 'the cached prefix holds, a message of pictures alone too')
})

test('a card\'s note put at a depth: the pictures stay with the words they were sent with', async t => {
  const { turn, seen, asked, wordsOf } = await appAt(t, { data: { extensions: { depth_prompt: { prompt: '记得下雨', depth: 2, role: 'system' } } } })
  await turn('看这个', pic('a'))
  await turn('然后呢')
  await turn('再说')
  for (const body of seen) {
    assert.match(JSON.stringify(body.messages), /记得下雨/)
    const withPicture = asked(body).filter(message => Array.isArray(message.content) && message.content.some(part => part.type === 'image_url'))
    assert.equal(withPicture.length, 1)
    assert.match(wordsOf(withPicture[0]), /看这个/)
  }
})

test('直连对话: pictures alone, and with a file', async t => {
  const { turn, seen, asked, call, post, read } = await appAt(t, { card: false })
  await turn('', pic('a'))
  assert.deepEqual(asked(seen[0])[0].content.at(-1), { type: 'text', text: '请结合当前对话回应上面的图片。' })
  const file = await call('/api/forge/references', 'POST', { name: '设定.txt', text: '听雨茶馆' })
  await post('turn', { parentId: activePath(await read()).at(-1).id, input: '看', files: [file], pictures: [pic('b')] })
  assert.match(asked(seen[1]).at(-1).content.at(-1).text, /听雨茶馆[\s\S]*看$/)
  assert.deepEqual(seen[1].messages.slice(0, 2), seen[0].messages)
})

test('past four, and one switched off: a line in its place, on the oldest only', async t => {
  const { turn, seen, picturesIn, asked, wordsOf, call, chat, read } = await appAt(t)
  await turn('一', pic('a'), pic('b'))
  await turn('二', pic('c'))
  await turn('三', pic('d'), pic('e'))
  assert.deepEqual(picturesIn(seen[2]), [[url('b')], [url('c')], [url('d'), url('e')]])
  assert.match(wordsOf(asked(seen[2])[0]), /这里有一张图片，现在看不到了/)
  const second = activePath(await read()).filter(node => node.role === 'user')[1]
  const view = await call(`/api/chats/${chat.id}/messages/${second.id}/pictures/${second.pictures[0].file}`, 'PUT', { off: true })
  assert.equal(view.path.find(node => node.id === second.id).pictures[0].off, true)
  await turn('四')
  assert.deepEqual(picturesIn(seen[3]), [[url('a'), url('b')], [], [url('d'), url('e')], []])
  assert.match(wordsOf(asked(seen[3])[1]), /这里有一张图片，现在看不到了/)
  await call(`/api/chats/${chat.id}/messages/${second.id}/pictures/${second.pictures[0].file}`, 'PUT', { off: false })
  assert.equal((await read()).nodes[second.id].pictures[0].off, undefined)
})

test('written again it goes with the same pictures; without their files here it says so', async t => {
  const { turn, post, seen, read, root, chat, picturesIn } = await appAt(t)
  await turn('看', pic('a'))
  const node = activePath(await read()).at(-2)
  assert.equal((await post('regenerate', { userNodeId: node.id })).type, 'done')
  assert.deepEqual(seen[1].messages, seen[0].messages)
  await rm(path.join(root, 'media', chat.id), { recursive: true })
  const failed = await post('regenerate', { userNodeId: node.id })
  assert.match(failed.message, /不在这台设备上/)
  assert.equal(seen.length, 2)
  // In the history a missing one is only a line.
  assert.equal((await turn('接着说')).type, 'done')
  assert.deepEqual(picturesIn(seen[2]), [[], []])
  assert.equal(activePath(await read()).at(-1).api.picturesLeft, 1)
})

test('a model that takes none: this turn stops and says so, once found out before anything is asked; the history goes on with a line', async t => {
  const { turn, seen, model, read, app, provider, picturesIn, asked, wordsOf, call } = await appAt(t)
  await turn('看', pic('a'))
  model.blind = true
  const before = Object.keys((await read()).nodes).length
  const failed = await turn('再看', pic('b'))
  assert.deepEqual([failed.type, failed.picturesRefused], ['error', true])
  assert.match(failed.message, /看不了图片/)
  assert.equal(Object.keys((await read()).nodes).length, before)
  assert.ok((await app.store.getModelTraits())[`${provider}/m1`].refused)
  assert.equal(seen.length, 2)
  assert.equal((await turn('再看', pic('b'))).picturesRefused, true)
  assert.equal(seen.length, 2, 'not asked again')
  assert.equal((await turn('那就不看了')).type, 'done')
  assert.deepEqual(picturesIn(seen[2]), [[], []])
  assert.match(wordsOf(asked(seen[2])[0]), /现在看不到了/)
  // The provider quoted the request in its answer: the pictures are not in the error log.
  const log = JSON.stringify(await call('/api/diagnostics').catch(() => ''))
  assert.equal(log.includes(pic('b').data), false)
  // The page's list of models says so.
  const status = await call('/api/status')
  assert.equal(JSON.stringify(status).includes('"pictures":false') || JSON.stringify(await call('/api/models').catch(() => '')).includes('"pictures":false'), true)
})

test('a refusal met with pictures only in the history: asked again at once without them', async t => {
  const { turn, seen, model, read } = await appAt(t)
  await turn('看', pic('a'))
  model.blind = true
  assert.equal((await turn('接着说')).type, 'done')
  assert.equal(seen.length, 3)
  assert.equal(JSON.stringify(seen[2]).includes('image_url'), false)
  assert.equal(activePath(await read()).at(-1).api.picturesLeft, 1)
})

test('the provider\'s model list says which take pictures', async t => {
  const { call, model, app, provider } = await appAt(t)
  model.listed = [{ id: 'm1', architecture: { input_modalities: ['text'] } }, { id: 'm2', architecture: { input_modalities: ['image', 'text'] } }, { id: 'm3', capabilities: { vision: false } }, { id: 'm4' }]
  await call('/api/providers/models', 'POST', { id: provider })
  assert.deepEqual(await app.store.getModelTraits(), { [`${provider}/m1`]: { listed: false }, [`${provider}/m2`]: { listed: true }, [`${provider}/m3`]: { listed: false } })
})

test('a compaction reads the pictures and is asked to write down what matters; after it none goes', async t => {
  const { turn, seen, model, call, chat, picturesIn, wordsOf } = await appAt(t)
  await turn('一', pic('a'))
  await turn('')
  await turn('', pic('b'))
  await turn('三')
  model.reply = `<剧情存档>\n${'她在茶馆里等你，桌上放着一把旧伞。'.repeat(20)}\n</剧情存档>`
  const at = seen.length
  const view = await call(`/api/chats/${chat.id}/compact`, 'POST', {})
  assert.equal(view.error, undefined)
  const asked = seen[at]
  assert.deepEqual(picturesIn(asked).flat(), [url('a'), url('b')])
  assert.match(wordsOf(asked.messages.at(-1)), /对话里的图片以后看不到了/)
  model.reply = '好的。'
  await turn('四')
  const next = seen.findLast(body => wordsOf(body.messages.at(-1)).includes('四'))
  assert.deepEqual(picturesIn(next).flat(), [])
  assert.match(wordsOf(next.messages.at(-1)), /（发了 1 张图片）/)
})

test('a plugin that knows only the words does not lose the pictures', () => {
  const p = name => [{ file: `${name}.jpg`, chat: 'c' }]
  const messages = [{ role: 'user', content: '一', pictures: p('a') }, { role: 'assistant', content: '好' }, { role: 'user', content: '二', pictures: p('b') }]
  const notes = []
  const run = beforeRequest => {
    const hooks = { names: ['A'], has: name => name === 'beforeRequest', chain: (_, start, inputOf, check) => ({ value: check(beforeRequest(inputOf(start)), start, { name: 'A' }) ?? start, by: ['A'] }) }
    return turnHooks(hooks, { chatId: 'c' }, { onNote: (_, text) => notes.push(text) }).before({ system: '', messages }, { userIndex: 2 }).request.messages
  }
  const files = list => list.map(message => (message.pictures ?? []).map(one => one.file).join())
  assert.deepEqual(files(run(ctx => ({ messages: ctx.messages.map(({ role, content }) => ({ role, content: `${content}。` })) }))), ['a.jpg', '', 'b.jpg'])
  assert.deepEqual(files(run(ctx => ({ messages: [{ role: 'system', content: '加' }, ...ctx.messages] }))), ['', 'a.jpg', '', 'b.jpg'], 'left as they were, wherever they stand')
  assert.equal(notes.length, 0)
  assert.deepEqual(files(run(ctx => ({ messages: [{ role: 'system', content: '加' }, ...ctx.messages.map(({ role, content }) => ({ role, content }))] }))), ['', 'a.jpg', '', 'b.jpg'], 'by their words')
  assert.equal(notes.length, 0)
  assert.deepEqual(files(run(ctx => ({ messages: [{ role: 'user', content: `${ctx.messages[0].content}${ctx.messages[2].content}` }] }))), ['b.jpg'])
  assert.match(notes[0], /1 张图片/)
})

test('beforeRequest\'s `pictures`, as plugins may count on: an id each, kept, moved or taken out, never made up', () => {
  const picture = name => ({ file: `${name}.jpg`, chat: 'c' })
  const messages = [{ role: 'user', content: '一', pictures: [picture('a')], cache: true }, { role: 'assistant', content: '好' }, { role: 'user', content: '二', pictures: [picture('b'), picture('c')] }]
  let notes
  let seen
  const run = (...hooks) => {
    notes = []
    seen = []
    const chain = (_, start, inputOf, check) => ({
      value: hooks.reduce((current, hook) => {
        const input = JSON.parse(JSON.stringify(inputOf(current)))
        seen.push(input.messages)
        const next = check(hook(input), current, { name: 'A' })
        if (next === null) notes.push('refused')
        return next ?? current
      }, start),
      by: ['A'],
    })
    return turnHooks({ names: ['A'], has: name => name === 'beforeRequest', chain }, { chatId: 'c' }, { onNote: (_, text) => notes.push(text) }).before({ system: '', messages }, { userIndex: 2 }).request.messages
  }
  const files = list => list.map(message => (message.pictures ?? []).map(one => one.file[0]).join(''))
  const last = (ctx, change) => ({ messages: [...ctx.messages.slice(0, -1), { ...ctx.messages.at(-1), ...change }] })

  assert.equal(run(() => null), messages)
  assert.deepEqual(seen[0], [{ role: 'user', content: '一', pictures: [{ id: 'p1' }] }, { role: 'assistant', content: '好' }, { role: 'user', content: '二', pictures: [{ id: 'p2' }, { id: 'p3' }] }], 'an id and no more, and nothing on a message without')
  const changed = run(ctx => last(ctx, { content: '三' }))
  assert.equal(changed[0], messages[0], 'one left alone: the app\'s own, with its marks')
  assert.deepEqual(changed[2], { role: 'user', content: '三', pictures: messages[2].pictures })
  assert.deepEqual(run(ctx => last(ctx, { pictures: [] }))[2], { role: 'user', content: '二' })
  assert.match(notes[0], /2 张图片/)
  assert.deepEqual(files(run(ctx => last(ctx, { pictures: [{ id: 'p3', file: '../x' }] }))), ['a', '', 'c'])
  assert.deepEqual(files(run(ctx => last(ctx, { pictures: [...ctx.messages[0].pictures, ...ctx.messages[2].pictures] }))), ['a', '', 'bc'], 'each once, at its first')
  assert.deepEqual(files(run(ctx => ({ messages: [{ role: 'user', content: '一', pictures: [] }, ctx.messages[1], { ...ctx.messages[2], pictures: [{ id: 'p1' }] }] }))), ['', '', 'a'])
  // Taken out of this turn's message, they do not come back on a later one.
  assert.deepEqual(files(run(ctx => ({ messages: [{ ...ctx.messages[2], pictures: [] }] }))), [''])
  for (const pictures of [[{ id: 'p9' }], [{ file: 'a.jpg' }], ['p1'], [null], 'p1', null]) {
    assert.equal(run(ctx => last(ctx, { content: '三', pictures })), messages, JSON.stringify(pictures))
    assert.deepEqual(notes, ['refused'])
  }
  assert.equal(run(ctx => ({ messages: [{ ...ctx.messages[1], pictures: [{ id: 'p1' }] }] })), messages, 'the player\'s messages only')
  // The next plugin sees what the one before left, put back as it goes out.
  const both = run(ctx => ({ messages: ctx.messages.map(({ role, content }) => ({ role, content: `${content}。` })) }), ctx => last(ctx, { pictures: ctx.messages[2].pictures.slice(1) }))
  assert.deepEqual(seen[1].map(message => message.pictures?.length ?? 0), [1, 0, 2])
  assert.deepEqual(files(both), ['a', '', 'c'])
})

test('a real plugin: its hook has the ids alone, and what it takes out does not go', async t => {
  const { turn, seen, call, picturesIn, model, read } = await appAt(t)
  const code = `CicaTavern.transport.register({ beforeRequest(ctx) {
    const last = ctx.messages.at(-1)
    return { system: ctx.system + '【' + JSON.stringify(ctx).includes('.jpg') + JSON.stringify(ctx.messages.map(one => one.pictures || 0)) + '】', messages: [...ctx.messages.slice(0, -1), last.content.includes('去掉') ? { ...last, pictures: [] } : { role: last.role, content: last.content + '（短）' }] }
  } })`
  const plugin = await call('/api/plugins/import', 'POST', { filename: 'a.json', data: Buffer.from(JSON.stringify({ format: 'cicatavern-plugin', version: 1, name: '看图', scripts: [{ name: 'hooks', content: code }] })).toString('base64') })
  await call(`/api/plugins/${plugin.id}`, 'PUT', { on: true })
  await call(`/api/plugins/${plugin.id}/transport`, 'PUT', { decision: 'allow' })
  assert.equal((await turn('看', pic('a'), pic('b'))).type, 'done')
  assert.match(seen[0].messages[0].content, /【false\[.*\[\{"id":"p1"\},\{"id":"p2"\}\]\]】/)
  assert.deepEqual(picturesIn(seen[0]).at(-1), [url('a'), url('b')])
  assert.equal((await turn('去掉', pic('c'))).type, 'done')
  assert.deepEqual(picturesIn(seen[1]), [[url('a'), url('b')], []])
  assert.equal(activePath(await read()).at(-2).pictures.length, 1, 'kept in the chat all the same')
  // This turn's own taken out, a model that takes none is asked again without the history's.
  model.blind = true
  assert.equal((await turn('去掉', pic('d'))).type, 'done')
  assert.equal(JSON.stringify(seen.at(-1)).includes('image_url'), false)
})
