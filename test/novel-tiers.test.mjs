// 精简 / 标准 / 详细 outside 穿书: 从小说抽取世界书 saving a worldbook at a detail (its 梗概 written shorter for it,
// or cut down), and 从小说开始 putting the book's entries into the card at one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { carriedEntries } from '../server/forge/source.mjs'
import { TIER_RULES } from '../server/forge/tiers.mjs'

const chapter = (n, body = '她走进雨里，没有回头。\n') => `第${n}章 雨夜之${n}\n${body.repeat(380)}`
const NOVEL = [1, 2, 3].map(n => chapter(n)).join('\n')

// Thirty people, the later ones written of at more length; ten events.
const PEOPLE = Array.from({ length: 30 }, (_, i) => ({ type: '人物', name: `人物${String(i + 1).padStart(2, '0')}`, content: `第${i + 1}个人。${'她总在雨夜里出现，话很少。'.repeat(i + 1)}` }))
const EVENTS = Array.from({ length: 10 }, (_, i) => ({ type: '事件', name: `事件${i + 1}`, content: `第${i + 1}件事。` }))
// A 梗概 of paragraphs, longer than 精简 holds and shorter than 标准.
const DIGEST = Array.from({ length: 8 }, (_, i) => `## 第${i + 1}部分\n${'雨一直下，街角的店还亮着灯。'.repeat(20)}`).join('\n\n')
const SHORT = '雨夜里的街角小店，和一个只在雨天出现的女孩。'

async function tavern(t, answer) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-tiers-'))
  const seen = []
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const json = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    seen.push(json)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: answer(json) }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 40 } }))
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
  const provider = (await call('/api/providers', { method: 'POST', body: { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] } })).body
  await call('/api/settings', { method: 'PUT', body: { model: `${provider.id}/writer` } })
  const settled = async () => {
    for (let i = 0; i < 400; i++) {
      const view = (await call('/api/novel')).body
      if (!view.novel?.job) return view.novel
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    throw new Error('the reading never ended')
  }
  return { call, seen, settled, app }
}

test('从小说抽取世界书 at a detail: its entries picked and cut, its 梗概 written shorter or cut at a paragraph', async t => {
  const { call, seen, settled, app } = await tavern(t, json => {
    const system = json.messages[0].content
    if (system.includes('梗概写短')) return SHORT
    if (json.messages.at(-1).content.includes('<text')) return JSON.stringify([...PEOPLE, ...EVENTS])
    return DIGEST
  })
  await call('/api/novel', { method: 'POST', body: { name: '雨宿.txt', text: NOVEL } })
  await call('/api/novel', { method: 'PUT', body: { limit: 1 } })
  await call('/api/novel/run', { method: 'POST' })
  let novel = await settled()
  assert.equal(novel.stage, 'ready')
  assert.equal(novel.entries.length, 40)
  // Each detail, before a 梗概: 精简 keeps the twenty people written of most and no events; 详细, all.
  assert.deepEqual(novel.tiers.lean.names, PEOPLE.slice(10).map(person => person.name))
  assert.equal(novel.tiers.standard.names.length, 40)
  assert.equal(novel.tiers.full.names, null)
  assert.equal(novel.tiers.full.entries, 40)
  assert.ok(novel.tiers.lean.entryChars < novel.tiers.standard.entryChars && novel.tiers.standard.entryChars <= novel.tiers.full.entryChars)

  // The 梗概: longer than 精简 holds.
  await call('/api/novel/digest', { method: 'POST' })
  novel = await settled()
  assert.equal(novel.digest, DIGEST)
  assert.deepEqual([novel.tiers.lean.shorter, novel.tiers.standard.shorter, novel.tiers.full.shorter], [true, false, false])
  const requests = seen.length

  // Saved at 精简 without a shorter one: cut at a paragraph; the entries cut at a sentence.
  const lean = (await call('/api/novel/save', { method: 'POST', body: { name: '精简', picked: novel.tiers.lean.names, tier: 'lean' } })).body
  const leanBook = await app.store.getBook(lean.id)
  const [digest, ...entries] = leanBook.entries
  assert.ok(digest.constant && digest.content.length <= TIER_RULES.lean.digest && DIGEST.startsWith(digest.content) && digest.content.endsWith('。'))
  assert.equal(entries.length, 20)
  assert.ok(entries.every(entry => entry.content.length <= TIER_RULES.lean.each))
  assert.ok(entries.some(entry => entry.content.length > 150), 'cut, not dropped')
  assert.equal(seen.length, requests, 'saving sends nothing')

  // A shorter one written for 精简: one request, kept beside the whole one, and what 精简 saves from then on.
  assert.equal((await call('/api/novel', { method: 'PUT', body: { shorten: 'nope' } })).status, 400)
  await call('/api/novel', { method: 'PUT', body: { shorten: 'lean' } })
  novel = await settled()
  assert.equal(seen.length, requests + 1)
  assert.match(seen.at(-1).messages.at(-1).content, /写短到 1500 字以内/)
  assert.deepEqual([novel.digest, novel.digests.lean, novel.tiers.lean.shorter, novel.tiers.lean.written], [DIGEST, SHORT, false, true])
  const again = (await call('/api/novel/save', { method: 'POST', body: { name: '精简2', picked: novel.tiers.lean.names, tier: 'lean' } })).body
  assert.equal((await app.store.getBook(again.id)).entries[0].content, SHORT)

  // Saved as it always was (no detail): the whole 梗概, every entry whole.
  const whole = (await call('/api/novel/save', { method: 'POST', body: { name: '详细' } })).body
  const wholeBook = await app.store.getBook(whole.id)
  assert.equal(wholeBook.entries[0].content, DIGEST)
  assert.equal(wholeBook.entries.length, 41)
  assert.equal(wholeBook.entries.find(entry => entry.comment === '人物：人物30').content, PEOPLE[29].content)

  // The 梗概 changed by hand: the shorter one was of the one before.
  novel = (await call('/api/novel', { method: 'PUT', body: { digest: '改过的梗概。' } })).body.novel
  assert.deepEqual([novel.digests, novel.tiers.lean.shorter], [{}, false])
})

test('从小说开始 at a detail: the card takes the entries that matter most, cut short; with none, all of them whole', () => {
  const source = { name: '雨宿', digest: '', entries: [...PEOPLE, ...EVENTS] }
  const written = [{ name: '人物30', order: 100 }]
  const all = carriedEntries(source, written)
  assert.equal(all.length, 39)
  assert.equal(carriedEntries({ ...source, tier: 'full' }, written).length, 39)
  const lean = carriedEntries({ ...source, tier: 'lean' }, written)
  assert.equal(lean.length, 19, 'the twenty people kept, less the one the card wrote; no events')
  assert.ok(lean.every(entry => entry.name.startsWith('人物：') && entry.content.length <= TIER_RULES.lean.each))
  assert.equal(carriedEntries({ ...source, tier: 'standard' }, written).length, 39, 'a short book is whole at 标准 but for the length')
})

test('读书用的模型: the one picked last is the next book\'s to begin with; what is no provider model is not kept', async t => {
  const { call } = await tavern(t, () => '[]')
  const writer = (await call('/api/settings')).body.model
  assert.equal((await call('/api/settings')).body.readModel, '')
  // Never picked: a book is read with the default model, as it always was.
  assert.equal((await call('/api/novel', { method: 'POST', body: { name: '雨宿.txt', text: NOVEL } })).body.novel.model, '')
  assert.equal((await call('/api/settings', { method: 'PUT', body: { readModel: 'sonnet' } })).body.readModel, '', 'a subscription model reads no novel')
  assert.equal((await call('/api/settings', { method: 'PUT', body: { readModel: ` ${writer} ` } })).body.readModel, writer)
  const next = (await call('/api/novel', { method: 'POST', body: { name: '雨宿.txt', text: NOVEL } })).body.novel
  assert.equal(next.model, writer)
  assert.equal(next.estimate.ready, true)
})
