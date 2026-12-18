// 剧情存档 changed after the story went on from it: the first turn written from it keeps it in its recorded prompt
// so it is changed there too and the next turn reads the new one. The subscription's own copy: test/subscription-edit-archive.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, chatView, createChat } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createApp } from '../server/http.mjs'
import { recapBlock, swapArchive } from '../server/recap.mjs'
import { createStore } from '../server/store.mjs'
import { normalizeBlockWords } from '../web/shared/blockwords.js'
import { browserPath, openPage } from './browser-page.mjs'

const OLD = '两人在雨夜的客栈里相识，约好天亮一起上路。'.repeat(40)
const ARCHIVE = `<剧情存档>\n${OLD}\n</剧情存档>`
const CARD = { spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你好，旅人。' } }

async function setup(t) {
  const seen = []
  const state = { used: 10 }
  const model = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    seen.push(body)
    const content = String(body.messages.at(-1).content).includes('暂停扮演') ? ARCHIVE : `回复${seen.length}`
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: state.used, completion_tokens: 2 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-edit-archive-'))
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
  const added = await call('/api/providers', 'POST', { name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['m1'] })
  await call('/api/settings', 'PUT', { model: `${added.id ?? added.providers.at(-1).id}/m1` })
  await app.store.saveSettings({ privacyNotice: 1 })
  const card = normalizeCard(CARD)
  await app.store.saveCard(card)
  const chat = await call('/api/chats', 'POST', { cardId: card.id })
  const view = () => call(`/api/chats/${chat.id}`)
  const post = async (body, kind = 'turn') => {
    const res = await fetch(`${base}/api/chats/${chat.id}/${kind}`, { method: 'POST', headers, body: JSON.stringify(body) })
    const end = (await res.text()).trim().split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6))).at(-1)
    assert.equal(end.type, 'done', JSON.stringify(end))
    return end.chat
  }
  const turn = async input => post({ parentId: (await view()).path.at(-1).id, input })
  /** The whole story request that carried `words` last. */
  const sentWith = words => seen.findLast(body => String(body.messages.at(-1).content).includes(words)).messages.map(message => message.content).join('\n')
  const edit = (nodeId, summary) => call(`/api/chats/${chat.id}/compaction`, 'PUT', { nodeId, summary })
  const compact = async () => (await call(`/api/chats/${chat.id}/compact`, 'POST', {})).path.findLast(node => node.compaction)
  return { base, state, seen, call, turn, post, view, sentWith, edit, compact, id: chat.id, store: app.store }
}

test('swapArchive: the archive alone changes, whatever is written in either of them', () => {
  const prompt = `<设定>江湖</设定>\n${recapBlock('甲\n$& 乙', '【我】\n走吧')}\n\n<玩家输入>\n<剧情存档>\n甲\n</剧情存档>\n</玩家输入>`
  assert.equal(swapArchive(prompt, '甲\n$& 乙', ' 丙 $1 $& '), prompt.replace('甲\n$& 乙', () => '丙 $1 $&'))
  assert.equal(swapArchive('<玩家输入>\n甲\n</玩家输入>', '甲', '丙'), null, 'a message without an archive')
  assert.equal(swapArchive(prompt, '别的', '丙'), null)
  assert.equal(swapArchive(prompt, '别的', '丙', { loose: true }), prompt.replace('甲\n$& 乙', '丙'))
  const alone = recapBlock('甲', '')
  assert.equal(swapArchive(alone, '别的', '丙', { loose: true }), recapBlock('丙', ''))
})

test('changed after the story went on: the next turn, a new version and another branch read the new one', async t => {
  const { turn, post, view, sentWith, edit, compact, call, id } = await setup(t)
  await turn('第一句')
  await turn('第二句')
  const at = await compact()
  assert.deepEqual([at.compaction.editable, at.compaction.continued], [true, false])
  const after = await turn('第三句')
  await turn('第四句')
  assert.match(sentWith('第四句'), /相识，约好天亮/)

  const edited = await edit(at.id, '  她其实叫阿芷。\r\n剑断了。 ')
  assert.deepEqual(edited.edit, { missed: false })
  const shown = edited.path.find(node => node.id === at.id).compaction
  assert.deepEqual([shown.summary, shown.editable, shown.continued], ['她其实叫阿芷。\n剑断了。', true, true])
  assert.deepEqual((await edit(at.id, '她其实叫阿芷。\n剑断了。')).edit, { unchanged: true })

  await turn('第五句')
  const sent = sentWith('第五句')
  assert.match(sent, /<剧情存档>\n她其实叫阿芷。\n剑断了。\n<\/剧情存档>\n<最近原文>/)
  assert.doesNotMatch(sent, /相识，约好天亮/)
  for (const words of ['第三句', '第四句']) assert.ok(sent.includes(words), 'the turns since are still there')

  // The first turn after it written again, and a second line from the archive: both hold the new one, also when changed again.
  const first = after.path.at(-1)
  await post({ userNodeId: first.parent }, 'regenerate')
  assert.match(sentWith('第三句'), /她其实叫阿芷/)
  await post({ parentId: at.id, input: '另一条路' })
  await edit(at.id, '第二次改。')
  await turn('接着走')
  assert.match(sentWith('接着走'), /第二次改。/)
  assert.doesNotMatch(sentWith('接着走'), /她其实叫阿芷/)
  const own = (await view()).path.find(node => node.id === first.parent) ?? null
  assert.equal(own, null, 'the first line is off screen')
  await post({ parentId: first.id, input: '回到原来那条' })
  assert.match(sentWith('回到原来那条'), /第二次改。/, 'the line off screen was changed too')
  assert.equal((await call(`/api/chats/${id}/archive`)).summary, '第二次改。')
})

test('compacted again later: the last archive is the one to change, the one before it only to read', async t => {
  const { turn, sentWith, edit, compact, call, id } = await setup(t)
  for (const words of ['一一', '二二']) await turn(words)
  const first = await compact()
  for (const words of ['三三', '四四']) await turn(words)
  const second = await compact()
  const last = await turn('五五')
  assert.deepEqual(last.path.filter(node => node.compaction).map(node => node.compaction.editable), [false, true])
  assert.match((await edit(first.id, '没用')).error, /改这份不起作用/)
  await edit(second.id, '后一份改过。')
  await turn('六六')
  assert.match(sentWith('六六'), /后一份改过。/)
  // Back before the second one, the first is in force again: what was written from the second keeps the second's.
  await call(`/api/chats/${id}/rollback`, 'POST', { nodeId: first.id })
  await edit(first.id, '前一份改过。')
  await turn('七七')
  assert.match(sentWith('七七'), /前一份改过。/)
  const chat = await call(`/api/chats/${id}/archive?nodeId=${second.id}`)
  assert.equal(chat.summary, '后一份改过。')
  assert.match((await call(`/api/chats/${id}/compaction?nodeId=${first.id}`, 'DELETE')).error, /不能再撤销/)
  assert.match((await edit(first.id, '  ')).error, /摘要不能为空/)
})

test('自动压缩: the archive it wrote, the story already on from it, can be changed', async t => {
  const { state, turn, sentWith, edit, seen } = await setup(t)
  await turn('第一句')
  state.used = 120_000
  await turn('第二句')
  state.used = 10
  const view = await turn('第三句')
  assert.ok(seen.some(body => String(body.messages.at(-1).content).includes('暂停扮演')), 'compacted by itself')
  const at = view.path.find(node => node.compaction)
  assert.deepEqual([at.compaction.editable, at.compaction.continued], [true, true])
  await edit(at.id, '自动写的，改过了。')
  await turn('第四句')
  assert.match(sentWith('第四句'), /自动写的，改过了。/)
  assert.doesNotMatch(sentWith('第四句'), /相识，约好天亮/)
})

test('on the page: 查看 / 修改 after the story went on, saved, and said when the next turn reads it', { skip: !browserPath() }, async t => {
  const { base, turn, sentWith, compact } = await setup(t)
  for (const words of ['一一', '二二']) await turn(words)
  await compact()
  for (const words of ['三三', '四四']) await turn(words)
  const page = await openPage(`${base}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('白芷'))`)
  await page.until(`document.querySelector('#transcript').textContent.includes('四四')`)
  await page.until(`document.querySelector('.compaction-note button')`)
  assert.equal(await page.evaluate(`document.querySelector('.compaction-note button').textContent`), '查看 / 修改')
  await page.evaluate(`document.querySelector('.compaction-note button').click()`)
  assert.deepEqual(await page.evaluate(`({ readOnly: document.getElementById('recap-text').readOnly, save: document.getElementById('recap-save').hidden, drop: document.getElementById('recap-drop').hidden, meta: document.getElementById('recap-meta').textContent.includes('从下一轮起模型读改过的版本') })`),
    { readOnly: false, save: false, drop: true, meta: true })
  if (process.env.SHOTS) await writeFile(path.join(process.env.SHOTS, 'edit-archive.png'), await page.screenshot())
  await page.evaluate(`document.getElementById('recap-text').value = '页面上改的。'; document.getElementById('recap-save').click()`)
  await page.until(`!document.getElementById('recap-dialog').open`)
  assert.match(await page.evaluate(`document.body.innerText`), /存档已保存，从下一轮起模型读改过的版本/)
  await turn('五五')
  assert.match(sentWith('五五'), /页面上改的。/)
})
