// 自动压缩「每 N 轮」 (plans/57 第二节): settings.compaction.trigger 'usage' (as before, the default), 'turns' (every N
// turns since the last compaction point, hidden ones too, N 10–200, 30 by default) or 'both'; the threshold counts
// whichever is chosen. Settings from before read as 'usage'.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cleanCompaction, COMPACTION_EVERY } from '../server/context.mjs'
import { createApp } from '../server/http.mjs'

test('the setting: by usage unless said; N kept to 10–200', () => {
  assert.deepEqual([cleanCompaction({}).trigger, cleanCompaction({}).every], ['usage', 30])
  assert.deepEqual([cleanCompaction({ auto: true, percent: 70 }).trigger, cleanCompaction({ auto: true, percent: 70 }).every], ['usage', 30], 'saved before there was a choice')
  assert.equal(cleanCompaction({ trigger: 'turns' }).trigger, 'turns')
  assert.equal(cleanCompaction({ trigger: 'both' }).trigger, 'both')
  assert.equal(cleanCompaction({ trigger: 'often' }).trigger, 'usage')
  assert.equal(cleanCompaction({ every: 3 }).every, 10)
  assert.equal(cleanCompaction({ every: 500 }).every, 200)
  assert.equal(cleanCompaction({ every: '45' }).every, 45)
  assert.deepEqual(COMPACTION_EVERY, { min: 10, max: 200, usual: 30 })
})

async function setup(t) {
  const ARCHIVE = `<剧情存档>\n${'人物：小雨。经过：雨夜里两人在书店相遇，聊了很久的书和天气。'.repeat(8)}\n</剧情存档>`
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const last = String(JSON.parse(body).messages.at(-1)?.content ?? '')
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: last.includes('剧情存档') ? ARCHIVE : '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-compact-every-'))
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
  const ref = `${provider.id}/writer`
  await send('/api/settings', { model: ref }, 'PUT')
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '雨夜。', extensions: {} } })).toString('base64') })).json()
  /** A chat of `turns` turns (the last reply using `used` tokens, `hidden` of them hidden), then one turn more: whether it compacted first. */
  const turnAfter = async (turns, { compaction, used = 100, hidden = 0 }) => {
    await send('/api/settings', { compaction }, 'PUT')
    const created = await (await send('/api/chats', { cardId: card.id })).json()
    const chat = await app.store.getChat(created.id)
    const nodes = { root: { ...chat.nodes.root } }
    let parent = 'root'
    for (let i = 1; i <= turns; i++) {
      nodes[parent].sel = `u${i}`
      nodes[`u${i}`] = { id: `u${i}`, parent, role: 'user', text: `第${i}句`, sel: `a${i}` }
      nodes[`a${i}`] = { id: `a${i}`, parent: `u${i}`, role: 'assistant', text: '好', api: true, model: ref, usage: { prompt: i === turns ? used : 100, output: 5 }, ...(i <= hidden ? { hidden: true } : {}) }
      parent = `a${i}`
    }
    chat.nodes = nodes
    await app.store.saveChat(chat)
    const text = await (await send(`/api/chats/${created.id}/turn`, { parentId: parent, input: '再说一句' })).text()
    assert.match(text, /"type":"done"/)
    const events = text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
    const after = await app.store.getChat(created.id)
    return { compacted: Boolean(after.nodes[parent].compaction), reason: events.find(event => event.type === 'compacting')?.reason ?? null }
  }
  return { turnAfter }
}

test('every N turns: compacted at N (hidden turns count); by usage only, not; the threshold counts whatever is chosen', async t => {
  const { turnAfter } = await setup(t)
  assert.deepEqual(await turnAfter(10, { compaction: { auto: true, trigger: 'turns', every: 10 } }), { compacted: true, reason: 'turns' })
  assert.deepEqual(await turnAfter(9, { compaction: { auto: true, trigger: 'turns', every: 10 } }), { compacted: false, reason: null })
  assert.deepEqual(await turnAfter(10, { compaction: { auto: true, trigger: 'turns', every: 10 }, hidden: 3 }), { compacted: true, reason: 'turns' }, 'hidden turns count')
  assert.deepEqual(await turnAfter(10, { compaction: { auto: true, trigger: 'both', every: 10 } }), { compacted: true, reason: 'turns' })
  assert.deepEqual(await turnAfter(12, { compaction: { auto: true, trigger: 'usage', every: 10 } }), { compacted: false, reason: null }, 'by usage only: turns do not')
  assert.deepEqual(await turnAfter(3, { compaction: { auto: true, trigger: 'turns', every: 10 }, used: 10_000_000 }), { compacted: true, reason: 'usage' }, 'the threshold all the same')
  assert.deepEqual(await turnAfter(12, { compaction: { auto: false, trigger: 'turns', every: 10 } }), { compacted: false, reason: null }, '自动压缩 off')
})
