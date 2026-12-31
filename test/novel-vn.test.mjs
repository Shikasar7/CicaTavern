// 读小说 (server/novel-vn.mjs, web/shared/epub.js): a novel imported as a card and a chat, read a chapter at a time in the
// visual novel. How it is cut into chapters, what a chapter's answer is read as and how its marks go into the author's
// text, an epub read, and the whole of it over HTTP: nothing sent to import it, a chapter opened and tidied, its new
// people in the 角色名册, no turns written in its chat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { createApp } from '../server/http.mjs'
import { joinMarks, markedText, markEstimate, markRequest, paragraphsOf, piecesOf, quoteStarts, readMarks, splitChapters, withCast } from '../server/novel-vn.mjs'
import { pageText, readEpub } from '../web/shared/epub.js'
import { splitLines } from '../web/shared/vn.js'

const chapter = (n, body = '林小雨推开门：“你来了。”她笑了笑，“坐吧。”\n沈观没说话，看着窗外的雨。\n') => `第${n}章 雨夜之${n}\n${body.repeat(20)}`
const NOVEL = [1, 2, 3].map(n => chapter(n)).join('\n')

test('a novel is cut at its headings, one chapter each; a text with none in pieces; a long chapter in parts', () => {
  const chapters = splitChapters(NOVEL)
  assert.deepEqual(chapters.map(item => item.title), ['第1章 雨夜之1', '第2章 雨夜之2', '第3章 雨夜之3'])
  assert.ok(NOVEL.slice(chapters[1].from).startsWith('第2章'))
  const plain = '她走进雨里。\n'.repeat(3000)
  const pieces = splitChapters(plain)
  assert.ok(pieces.length > 1 && pieces.every(item => item.to - item.from <= 6000 * 1.2))
  assert.equal(pieces[0].title, '第 1 节')
  const long = `序言写在前面，说这本书是怎么来的。${'很长的前言。'.repeat(20)}\n第1章 开始\n${'雨。'.repeat(20000)}\n第2章 后来\n一行。`
  const parts = splitChapters(long)
  assert.equal(parts[0].title, '开篇')
  assert.ok(parts.some(item => item.title === '第1章 开始（2）'))
})

test('a paragraph\'s quotes are found outermost only; the marks go before them, a 地点 line where the story moves', () => {
  assert.deepEqual(quoteStarts('她说：“你听过『雨巷』吗？”他答：「没有。」'), [3, 17])
  assert.deepEqual(quoteStarts('He said "go" and "stay".'), [8, 17])
  const paragraphs = paragraphsOf(chapter(1).split('\n').slice(0, 3).join('\n'), '第1章 雨夜之1')
  assert.equal(paragraphs.length, 2)
  const text = markedText(paragraphs, { lines: { 1: [{ who: '林小雨', face: '微笑' }, null] }, places: [{ n: 1, place: '老街·茶馆', time: '深夜' }] })
  assert.match(text, /^时间：深夜｜地点：老街·茶馆\n\n林小雨推开门：【林小雨\|微笑】“你来了。”她笑了笑，“坐吧。”/)
  // The visual novel reads them as its own: the speaker and face from the mark, the place from the header line.
  const lines = splitLines(text, { names: [] })
  const said = lines.find(line => line.kind === 'dialogue')
  assert.equal(said.speaker, '林小雨')
  assert.equal(said.expression, 'smile')
  assert.equal(lines.find(line => line.kind === 'scene')?.where?.place, '老街·茶馆')
  // Without marks, the author's paragraphs as they are.
  assert.equal(markedText(paragraphs), paragraphs.join('\n\n'))
})

test('a chapter\'s answer is read as marks: numbers outside the piece, unknown faces and voices, people with no name go', () => {
  const voices = [{ ref: 'qwen:Cherry', label: '少女' }]
  const answer = '```json\n' + JSON.stringify({
    lines: [[3, '林小雨/微笑', '-'], [99, '沈观/平静'], [4, '沈观/大笑']],
    places: [[1, '老街·茶馆', '深夜'], [1, '别处', '']],
    cast: [{ name: '林小雨', aliases: '小雨', kind: 'girl', looks: '1girl, long black hair', outfit: 'white dress', about: '话少', voice: '少女，轻声', pick: 'qwen:Cherry' }, { name: '沈观', kind: 'man', looks: 'young man', pick: 'nope' }, { name: '' }],
    cg: [3, '雨夜里，她推门进来'],
  }) + '\n```'
  const marks = readMarks(answer, { from: 0, to: 10, voices })
  assert.deepEqual(marks.lines[3], [{ who: '林小雨', face: '微笑' }, null])
  assert.equal(marks.lines[99], undefined)
  assert.equal(marks.lines[4][0].face, '')
  assert.deepEqual(marks.places, [{ n: 1, place: '老街·茶馆', time: '深夜' }])
  assert.deepEqual(marks.cast.map(person => [person.name, person.kind, person.pick]), [['林小雨', 'girl', 'qwen:Cherry'], ['沈观', 'other', '']])
  assert.deepEqual(marks.cg, { n: 3, what: '雨夜里，她推门进来' })
  assert.equal(readMarks('不是 JSON'), null)
  // Pieces of a long chapter come together; the first piece's CG stays.
  const both = joinMarks([marks, { lines: { 12: [{ who: '沈观', face: '' }] }, places: [], cast: [{ name: '林小雨' }, { name: '老板' }], cg: { n: 12, what: 'x' } }])
  assert.deepEqual(Object.keys(both.lines).map(Number), [3, 4, 12])
  assert.deepEqual(both.cast.map(person => person.name), ['林小雨', '沈观', '老板'])
  assert.equal(both.cg.n, 3)
})

test('the request numbers the piece\'s paragraphs and lists the cast and voices; a long chapter goes in pieces', () => {
  const paragraphs = ['一。', '二。', '三。']
  const request = markRequest({ bookName: '雨夜', title: '第1章', paragraphs, from: 1, to: 3, cast: [{ name: '林小雨', aliases: '小雨' }], voices: [{ ref: 'qwen:Cherry', label: '少女' }] })
  const content = request.messages[0].content
  assert.match(content, /<cast>\n林小雨（小雨）\n<\/cast>/)
  assert.match(content, /qwen:Cherry：少女/)
  assert.match(content, /\[2\] 二。\n\[3\] 三。/)
  assert.doesNotMatch(content, /\[1\]/)
  // A voice someone met before already has says so: a new person is given another where one fits.
  const held = markRequest({ bookName: '雨夜', title: '第2章', paragraphs, cast: [{ name: '林小雨', voice: 'qwen:Cherry' }, { name: '陈默' }], voices: [{ ref: 'qwen:Cherry', label: '少女' }, { ref: 'qwen:Ethan', label: '青年' }] }).messages[0].content
  assert.match(held, /qwen:Cherry：少女（已经给了林小雨）/)
  assert.match(held, /qwen:Ethan：青年\n/)
  const long = Array.from({ length: 50 }, () => '字'.repeat(600))
  const pieces = piecesOf(long)
  assert.ok(pieces.length >= 3)
  assert.deepEqual([pieces[0][0], pieces.at(-1)[1]], [0, 50])
  const estimate = markEstimate([{ tokens: 3000 }, { tokens: 3000 }])
  assert.ok(estimate.input > 6000 && estimate.output < estimate.input && estimate.outputMost > estimate.output)
})

test('new people go into the 角色名册 while it has room, with their voice and tone; the ones there stay', () => {
  const { roster, added } = withCast([{ name: '林小雨', aliases: '小雨', kind: 'girl', looks: 'a' }], [
    { name: '小雨', looks: 'b' },
    { name: '沈观', aliases: '', kind: 'boy', looks: 'young man', outfit: 'coat', pick: 'qwen:Ethan', voice: '青年，低沉' },
    { name: '路人', looks: '' },
  ])
  assert.deepEqual(added, ['沈观'])
  assert.equal(roster.length, 2)
  assert.equal(roster[1].voice, 'qwen:Ethan')
  assert.equal(roster[1].tone, '青年，低沉')
})

/** A zip of these files, stored deflated, as an epub is. */
function zipOf(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name)
    const data = deflateRawSync(Buffer.from(text))
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(Buffer.byteLength(text), 22)
    local.writeUInt16LE(nameBytes.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(Buffer.byteLength(text), 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, data)
    centrals.push(central, nameBytes)
    offset += 30 + nameBytes.length + data.length
  }
  const centralBytes = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(centralBytes.length, 12)
  end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...locals, centralBytes, end]))
}

test('an epub is read in its reading order, a page a chapter, its first heading the title', async () => {
  const page = (title, body) => `<?xml version="1.0"?><html><head><title>x</title></head><body><h2>${title}</h2>${body}</body></html>`
  const bytes = zipOf({
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    'OEBPS/content.opf': '<package><metadata><dc:title>雨夜&amp;晴天</dc:title></metadata><manifest><item id="a" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="b" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/><item id="c" href="cover.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/><itemref idref="b"/><itemref idref="a"/></spine></package>',
    'OEBPS/cover.xhtml': page('', '<img src="c.jpg"/>'),
    'OEBPS/text/one.xhtml': page('第二章 晴', '<p>天晴了，她把伞收起来，放在门边的角落里。</p>'),
    'OEBPS/text/two b.xhtml': page('第一章 雨', '<p>“你来了。”&nbsp;她说。</p><p>雨下了&#x4E00;夜，屋檐下的水滴个不停。</p>'),
  })
  const inflate = async data => new Uint8Array((await import('node:zlib')).inflateRawSync(data))
  const book = await readEpub(bytes, inflate)
  assert.equal(book.title, '雨夜&晴天')
  assert.deepEqual(book.chapters.map(item => item.title), ['第一章 雨', '第二章 晴'])
  assert.match(book.chapters[0].text, /“你来了。” 她说。\n雨下了一夜/)
  assert.equal(pageText('<body><p>a&lt;b</p><script>x</script></body>').text, 'a<b')
})

async function tavern(t, answer) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-novel-vn-'))
  const seen = []
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const json = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    seen.push(json)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: await answer(json, seen.length) }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 40 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    model.close()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const provider = (await call('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['reader'] } })).body
  await call('/api/settings', { method: 'PUT', body: { model: `${provider.id}/reader` } })
  const settled = async cardId => {
    for (let i = 0; i < 400; i++) {
      const view = (await call(`/api/novel-vn/${cardId}`)).body.book
      if (!view.job) return view
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('the tidying never ended')
  }
  return { call, seen, settled, app, base }
}

test('a novel is imported with no request, its chapters tidied as they open, its people in the cast, no turn written in it', async t => {
  const chapterOf = json => Number(/第(\d)章/.exec(json.messages.at(-1).content)?.[1] ?? 0)
  const { call, seen, settled } = await tavern(t, json => JSON.stringify({
    lines: [[1, '林小雨/微笑', '林小雨/开心']],
    places: [[1, chapterOf(json) === 2 ? '河边' : '老街·茶馆', '深夜']],
    cast: chapterOf(json) === 1 ? [{ name: '林小雨', aliases: '小雨', kind: 'girl', looks: '1girl, long black hair', outfit: 'white dress', about: '话少', voice: '少女，轻声', pick: '' }] : [],
    cg: [2, '她看着窗外的雨'],
  }))
  const inspect = await call('/api/novel-vn/inspect', { method: 'POST', body: { name: '雨夜.txt', text: NOVEL } })
  assert.equal(inspect.status, 200)
  assert.equal(inspect.body.chapters.length, 3)
  assert.ok(inspect.body.estimate.input > 0 && inspect.body.estimate.model)
  assert.equal(seen.length, 0)
  const made = await call('/api/novel-vn', { method: 'POST', body: { name: '雨夜.txt', text: NOVEL, cg: true } })
  assert.equal(made.status, 200)
  const { cardId, chatId } = made.body
  // The first chapter, and the one after it, tidied in the background.
  let book = await settled(cardId)
  assert.equal(book.name, '雨夜')
  assert.deepEqual(book.chapters.map(item => item.state), ['done', 'done', 'none'])
  assert.equal(seen.length, 2)
  let chat = (await call(`/api/chats/${chatId}`)).body
  assert.deepEqual(chat.path.filter(node => node.role === 'user').map(node => node.text), ['第1章 雨夜之1'])
  const reply = chat.path.at(-1)
  assert.equal(chat.book.at, reply.id)
  assert.equal(reply.chapter, 0)
  assert.match(reply.raw, /^时间：深夜｜地点：老街·茶馆\n\n林小雨推开门：【林小雨\|微笑】“你来了。”她笑了笑，【林小雨\|开心】“坐吧。”/)
  // The card is the book's, its cast from the chapter.
  const media = (await call(`/api/cards/${cardId}/media`)).body
  assert.deepEqual(media.roster.map(entry => [entry.name, entry.looks, entry.tone]), [['林小雨', '1girl, long black hair', '少女，轻声']])
  assert.deepEqual(book.people.map(person => person.name), ['林小雨'])
  // The next chapter's request knows the cast found already, and the places so far (the same place keeps its name).
  assert.match(seen[1].messages.at(-1).content, /<cast>\n林小雨（小雨）/)
  assert.match(seen[1].messages.at(-1).content, /<places>\n老街·茶馆\n<\/places>/)
  // The chapter's CG: around its moment, anchored on its line.
  const cg = (await call(`/api/novel-vn/${cardId}/cg/0`)).body.cg
  assert.match(cg.moment, /^她看着窗外的雨/)
  assert.ok(cg.anchor.startsWith('沈观没说话'))
  // 打开第三章: it alone goes in (the second, tidied ahead, is not opened by it), tidied now; the chat is at the third.
  book = (await call(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: 2 } })).body.book
  book = await settled(cardId)
  assert.deepEqual(book.chapters.map(item => [item.state, item.read]), [['done', true], ['done', false], ['done', true]])
  assert.equal(book.at, 2)
  chat = (await call(`/api/chats/${chatId}`)).body
  assert.deepEqual(chat.path.filter(node => node.role === 'user').map(node => node.text), ['第1章 雨夜之1', '第3章 雨夜之3'])
  assert.equal(chat.book.at, chat.path.at(-1).id)
  // The second, opened after it, goes in before it: with its marks, and the path as far as it.
  await call(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: 1 } })
  chat = (await call(`/api/chats/${chatId}`)).body
  assert.deepEqual(chat.path.filter(node => node.role === 'user').map(node => node.text), ['第1章 雨夜之1', '第2章 雨夜之2'])
  assert.match(chat.path.find(node => node.chapter === 1).raw, /地点：河边/)
  // Back to the first: the chat stays, the place moves.
  await call(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: 0 } })
  chat = (await call(`/api/chats/${chatId}`)).body
  assert.equal(chat.book.at, chat.path.find(node => node.chapter === 0).id)
  assert.equal(chat.path.at(-1).id, chat.book.at, 'the chapters after the one being read are out of sight')
  assert.deepEqual((await call(`/api/novel-vn/${cardId}`)).body.book.chapters.map(item => item.read), [true, true, true])
  // Nothing is written in a book's chat.
  const tried = await call(`/api/chats/${chatId}/turn`, { method: 'POST', body: { parentId: chat.path.at(-1).id, input: '你好' } })
  assert.equal(tried.status, 409)
  for (const op of ['regenerate', 'continue', 'turn']) {
    const refused = await call('/api/chats/' + chatId + '/' + op, { method: 'POST', body: {} })
    assert.equal(refused.status, 409)
    assert.equal(refused.body.error, tried.body.error, 'no leaked running reservation')
    assert.equal((await call('/api/chats/' + chatId)).body.running, false)
  }
  // 重新整理 a chapter: asked again, its marks replaced.
  const before = seen.length
  await call(`/api/novel-vn/${cardId}/mark`, { method: 'POST', body: { from: 2, to: 2, again: true } })
  await settled(cardId)
  assert.equal(seen.length, before + 1)
  // Off: the text as it is, nothing asked.
  await call(`/api/novel-vn/${cardId}`, { method: 'PUT', body: { marking: 'off', cg: false } })
  assert.equal((await call(`/api/novel-vn/${cardId}/cg/0`)).body.cg, null)
  // The card deleted, the book goes with it.
  await call(`/api/cards/${cardId}`, { method: 'DELETE' })
  assert.equal((await call(`/api/novel-vn/${cardId}`)).status, 404)
})

test('提前画: a chapter says what it needs drawn; one not opened goes in the chat off its path, and on it once opened', async t => {
  const chapterOf = json => Number(/第(\d)章/.exec(json.messages.at(-1).content)?.[1] ?? 0)
  const { call, settled } = await tavern(t, json => JSON.stringify({
    lines: [[1, '林小雨/微笑', '沈观/平静']],
    places: [[1, chapterOf(json) === 3 ? '河边' : '老街·茶馆', '深夜'], [2, '老街·茶馆', '']],
    cast: [],
    cg: [2, '她看着窗外的雨'],
  }))
  const { cardId, chatId } = (await call('/api/novel-vn', { method: 'POST', body: { name: '雨夜.txt', text: NOVEL, cg: true } })).body
  await settled(cardId)
  assert.deepEqual((await call(`/api/novel-vn/${cardId}/needs/2`)).body, { chapter: 2, marked: false })
  await call(`/api/novel-vn/${cardId}/mark`, { method: 'POST', body: { from: 3, to: 3 } })
  await settled(cardId)
  const need = (await call(`/api/novel-vn/${cardId}/needs/2`)).body
  assert.equal(need.marked, true)
  assert.equal(need.cg, true)
  assert.ok(need.lines >= 2)
  assert.deepEqual(need.places, [{ place: '河边', n: 1 }, { place: '老街·茶馆', n: 2 }], 'each place once, where it first comes')
  assert.deepEqual(need.speakers, [{ name: '林小雨', n: 1 }, { name: '沈观', n: 1 }])
  assert.equal((await call(`/api/novel-vn/${cardId}/needs/9`)).status, 404)
  // The third chapter put in for its CG: the chat still reads the first, its path ends there.
  const placed = (await call(`/api/novel-vn/${cardId}/place`, { method: 'POST', body: { chapter: 2 } })).body
  assert.equal(placed.drawn, false)
  let chat = (await call(`/api/chats/${chatId}`)).body
  assert.deepEqual(chat.path.filter(node => node.chapter != null).map(node => node.chapter), [0])
  assert.equal(chat.book.at, chat.path.at(-1).id)
  assert.equal((await call(`/api/novel-vn/${cardId}`)).body.book.at, 0)
  // Asked again: the same one.
  assert.equal((await call(`/api/novel-vn/${cardId}/place`, { method: 'POST', body: { chapter: 2 } })).body.nodeId, placed.nodeId)
  // Opened: on the path, the one put in kept (its picture goes with it); the second, never opened, is not in the chat.
  await call(`/api/novel-vn/${cardId}/open`, { method: 'POST', body: { chapter: 2 } })
  chat = (await call(`/api/chats/${chatId}`)).body
  assert.deepEqual(chat.path.filter(node => node.chapter != null).map(node => node.chapter), [0, 2])
  assert.equal(chat.path.at(-1).id, placed.nodeId)
  assert.equal(chat.book.at, placed.nodeId)
})

test('overlapping book requests are HTTP conflicts even while the first read waits', async t => {
  const { app, base, seen } = await tavern(t, () => 'unexpected')
  const id = 'bookOverlap'
  await app.store.saveChat({ id, cardId: 'demo', book: { cardId: 'demo' }, nodes: { root: { id: 'root', role: 'assistant', text: 'demo' } } })
  const read = app.store.getChat.bind(app.store)
  let release, started, waiting = true
  const blocked = new Promise(resolve => { release = resolve })
  const entered = new Promise(resolve => { started = resolve })
  t.mock.method(app.store, 'getChat', async key => {
    if (key === id && waiting) {
      waiting = false
      started()
      await blocked
    }
    return read(key)
  })
  const post = op => fetch(base + '/api/chats/' + id + '/' + op, {
    method: 'POST', body: '{}', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
    signal: AbortSignal.timeout(10000),
  })
  const first = post('turn')
  let others
  try {
    await Promise.race([entered, first])
    assert.equal(app.engine.isRunning(id), true)
    others = await Promise.all(['continue', 'regenerate', 'turn'].map(post))
  } finally {
    release()
    await first
  }
  for (const response of [await first, ...others]) {
    assert.equal(response.status, 409)
    assert.match((await response.json()).error, /读小说/)
  }
  assert.equal(app.engine.isRunning(id), false)
  assert.deepEqual(seen, [])
})
