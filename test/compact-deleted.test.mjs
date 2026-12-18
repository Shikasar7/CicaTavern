// 压缩 after the last message was deleted: the archive is written into that reply, which the page does not have.
// It shows on the last reply still there, and what is asked of it there reaches it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const ARCHIVE = `<剧情存档>\n${'两人在雨夜的客栈里相识，约好天亮一起上路。'.repeat(40)}\n</剧情存档>`

async function setup(t) {
  const seen = []
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    seen.push(body)
    const last = String(body.messages.at(-1).content)
    const content = last.includes('<剧情存档>') && !last.includes('<前情提要>') ? ARCHIVE : `回复${seen.length}`
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-compact-deleted-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    model.closeAllConnections?.()
    model.close()
    await rm(root, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (pathname, method = 'GET', body) => (await fetch(`${base}${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined })).json()
  const turn = async (id, body) => {
    const res = await fetch(`${base}/api/chats/${id}/turn`, { method: 'POST', headers, body: JSON.stringify(body) })
    return (await res.text()).trim().split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6))).at(-1)
  }
  const added = await call('/api/providers', 'POST', { name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['m1'] })
  await call('/api/settings', 'PUT', { model: `${added.id ?? added.providers.at(-1).id}/m1` })
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你好，旅人。' } })
  await app.store.saveCard(card)
  const chat = await call('/api/chats', 'POST', { cardId: card.id })
  let end = await turn(chat.id, { parentId: chat.path.at(-1).id, input: '第一句' })
  end = await turn(chat.id, { parentId: end.nodeId, input: '第二句' })
  end = await turn(chat.id, { parentId: end.nodeId, input: '第三句' })
  const [, first, , second, third, reply] = end.chat.path.filter(node => node.id !== 'root')
  return { base, seen, call, turn, id: chat.id, first, second, third, reply }
}

for (const round of [true, false]) {
  test(`compacted with the last ${round ? 'round' : 'reply'} deleted: the archive shows on the last reply left`, async t => {
    const { seen, call, turn, id, second, third, reply } = await setup(t)
    // The story's request, not the one after it for the reply's missing options.
    const sentWith = words => seen.findLast(body => body.messages.at(-1).content.includes(words)).messages.filter(message => message.role !== 'system')
    await call(`/api/chats/${id}/delete-message`, 'POST', { nodeId: reply.id })
    if (round) await call(`/api/chats/${id}/delete-message`, 'POST', { nodeId: third.id })
    const view = await call(`/api/chats/${id}/compact`, 'POST', {})
    assert.equal(view.error, undefined)
    assert.equal(view.path.at(-1).id, round ? second.id : third.id)
    const shown = view.path.findLast(node => node.compaction)
    assert.equal(shown?.id, second.id, 'on the last reply still there')
    assert.equal(shown.compaction.turns, 3)
    assert.equal(shown.compaction.editable, true)

    // Changed there, it is the archive that changes.
    const edited = await call(`/api/chats/${id}/compaction`, 'PUT', { nodeId: second.id, summary: '改过的存档' })
    assert.equal(edited.path.find(node => node.id === second.id).compaction.summary, '改过的存档')
    assert.equal((await call(`/api/chats/${id}/archive?nodeId=${second.id}`)).summary, '改过的存档')
    const fork = await call(`/api/chats/${id}/fork`, 'POST', { nodeId: second.id })
    assert.equal(fork.path.find(node => node.id === second.id).compaction.summary, '改过的存档')

    // The next turn goes on from it, without the story before it and without what was deleted.
    const end = await turn(id, { parentId: view.replyTip, input: '第四句' })
    assert.equal(end.type, 'done')
    const sent = sentWith('第四句')
    assert.equal(sent.length, 1)
    assert.match(sent[0].content, /<前情提要>[\s\S]*改过的存档[\s\S]*第四句/)
    assert.ok(!sent[0].content.includes(reply.raw))
    assert.equal(end.chat.path.find(node => node.id === second.id).compaction.continued, true)

    // Rolled back to it, the story still goes on from the archive.
    const back = await call(`/api/chats/${id}/rollback`, 'POST', { nodeId: second.id })
    assert.equal(back.folded, 1)
    await turn(id, { parentId: back.replyTip, input: '另一句' })
    assert.match(sentWith('另一句').at(-1).content, /<前情提要>[\s\S]*改过的存档[\s\S]*另一句/)
  })
}

test('dropped there, it is gone, and the chat can be compacted again', async t => {
  const { call, id, second, third, reply } = await setup(t)
  for (const node of [reply, third]) await call(`/api/chats/${id}/delete-message`, 'POST', { nodeId: node.id })
  await call(`/api/chats/${id}/compact`, 'POST', {})
  const view = await call(`/api/chats/${id}/compaction?nodeId=${second.id}`, 'DELETE')
  assert.equal(view.path.some(node => node.compaction), false)
  assert.ok(view.compactable > 0)
})

test('on the page: it says it is done, and the archive is there to read', { skip: !browserPath() }, async t => {
  const { base, call, id, third, reply } = await setup(t)
  for (const node of [reply, third]) await call(`/api/chats/${id}/delete-message`, 'POST', { nodeId: node.id })
  const page = await openPage(`${base}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('白芷'))`)
  await page.until(`document.querySelector('#transcript').textContent.includes('第二句')`)
  await page.evaluate(`document.querySelector('#compact-chat').click()`)
  await page.until(`document.querySelector('#compact-dialog').open`)
  await page.evaluate(`document.querySelector('#compact-dialog button[value=compact]').click()`)
  await page.until(`document.querySelector('.compaction-note') || document.querySelector('#compact-fail-dialog').open`)
  assert.equal(await page.evaluate(`document.querySelector('#compact-fail-dialog').open`), false)
  assert.match(await page.evaluate(`document.querySelector('.compaction-note').textContent`), /已压缩上下文：前 3 轮/)
  if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, 'compact-deleted.png'), await page.screenshot())
})
