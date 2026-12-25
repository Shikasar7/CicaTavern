// Exercise drafts in separate browser profiles using the regular settings and memory UI.
import assert from 'node:assert/strict'
import test from 'node:test'
import { browserPath, openPage } from './browser-page.mjs'
import { instance, card, chat, nodes } from './sync-helpers.mjs'
import { createServer } from 'node:http'
import { snapshotOf } from '../server/memory.mjs'
import { normalizeProvider } from '../server/providers.mjs'

const item = title => ({ id: title, kind: 'event', title, text: title, keys: [], edited: true })
async function book(t, count) {
  const side = await instance(t)
  await side.app.store.saveSettings({ privacyNotice: 1, memory: { enabled: true } })
  await side.put('cards/c/card.json', card('c', 'Window'))
  const tree = nodes('start', 'reply')
  tree.n1.display = 'reply'
  tree.n1.memory = snapshotOf(Array.from({ length: count }, (_, i) => item('e' + i)), { turns: 1, by: 'edit' })
  await side.put('chats/h.json', chat('h', 'c', tree))
  const open = async () => {
    const page = await openPage('http://127.0.0.1:' + side.app.bound().port + '/?mute', { width: 390, height: 844 })
    t.after(() => page.close())
    await page.resize(390, 844)
    await page.click('#card-list li[data-id=c]')
    await page.until("document.querySelector('#chat-title').textContent === 'chat h'")
    await page.click('#memory-book')
    await page.until(`document.querySelectorAll('#memory-list .memory-entry').length === ${count}`)
    return page
  }
  return { open, read: async () => (await side.ok('/api/chats/h/memory')).entries }
}

const area = "document.querySelector('#memory-list .editing textarea')"
const status = "document.querySelector('#memory-status').textContent"
const submit = page => page.click('#memory-list .editing .primary')
async function add(page, title) {
  await page.click('#memory-add')
  await page.evaluate(`document.querySelector('#memory-list .editing input').value = '${title}'; ${area}.value = '${title}'`)
  await submit(page)
}
const saved = page => page.until('!' + area, 6000)

test('independent drafts save across two windows; a real conflict keeps the text in the second window', { skip: !browserPath() }, async t => {
  const { open, read } = await book(t, 1)
  const left = await open()
  const right = await open()
  await add(left, 'first-note')
  await saved(left)
  await add(right, 'second-note')
  await saved(right)
  assert.deepEqual((await read()).map(e => e.title), ['e0', 'first-note', 'second-note'])
  for (const page of [left, right]) {
    await page.clickWhen("[...document.querySelectorAll('#memory-list .memory-entry button')].find(b => b.textContent === '修改' && b.closest('article').querySelector('strong').textContent === 'e0')")
  }
  // left's book predates the second addition but its target e0 is unchanged.
  await left.evaluate(area + ".value = 'left edit'")
  await submit(left)
  await saved(left)
  await right.evaluate(area + ".value = 'right draft'")
  await submit(right)
  await right.until(status + ".includes('复制草稿')", 6000)
  assert.equal(await right.evaluate(area + '.value'), 'right draft')
  assert.deepEqual((await read()).map(e => e.text), ['left edit', 'first-note', 'second-note'])
})

test('the 1001st manual note stays in the mobile editor with an explicit message', { skip: !browserPath() }, async t => {
  const { open, read } = await book(t, 1000)
  const page = await open()
  await add(page, 'draft-1001')
  await page.until(status + ".includes('已满')", 6000)
  assert.equal(await page.evaluate(area + '.value'), 'draft-1001')
  assert.ok(await page.evaluate("document.querySelector('#memory-meta').textContent.includes('1000 / 1000')"))
  assert.equal((await read()).length, 1000)
})

test('多选: entries ticked across two searches are deleted at once, and one press brings them back', { skip: !browserPath() }, async t => {
  const { open, read } = await book(t, 12)
  const page = await open()
  const search = text => page.evaluate(`(() => { const box = document.querySelector('#memory-filters input[type=search]'); box.value = '${text}'; box.dispatchEvent(new Event('input')) })()`)
  const picked = () => page.evaluate("document.querySelector('#memory-picked').textContent")
  await page.clickWhen("[...document.querySelectorAll('#memory-filters button')].find(b => b.textContent === '多选')")
  assert.equal(await page.evaluate("document.querySelector('#memory-pick-delete').disabled && document.querySelector('#memory-add').disabled"), true)
  assert.equal(await page.evaluate("document.querySelectorAll('#memory-list .memory-actions').length"), 0)
  await page.click('#memory-list .memory-pick')
  assert.equal(await picked(), '已选 1 条')
  await search('e1')
  assert.equal(await page.evaluate("document.querySelector('#memory-pick-all').textContent"), '全选下面 3 条')
  await page.click('#memory-pick-all')
  assert.equal(await picked(), '已选 4 条，其中 1 条不在下面的筛选结果里')
  assert.equal(await page.evaluate("document.querySelector('#memory-pick-all').textContent"), '取消全选')
  assert.ok(await page.evaluate("document.querySelector('#memory-form').scrollWidth <= document.querySelector('#memory-form').clientWidth"))
  await page.evaluate("window.asked = []; window.confirm = text => { window.asked.push(text); return true }")
  await search('')
  await page.click('#memory-pick-delete')
  await page.until("document.querySelectorAll('#memory-list .memory-entry').length === 8", 6000)
  assert.match(await page.evaluate('window.asked[0]'), /删除选中的 4 条？\n其中4 条是你改过的。/)
  assert.ok(await page.evaluate("document.body.textContent.includes('已删除 4 条，可以在「最近修改与撤销」里撤回')"))
  assert.equal(await page.evaluate("document.querySelector('#memory-pick-box').hidden"), true)
  assert.deepEqual((await read()).map(e => e.id), ['e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8', 'e9'])
  await page.evaluate("document.querySelector('#memory-list > details').open = true")
  await page.clickWhen("[...document.querySelectorAll('#memory-list details button')].find(b => b.textContent === '撤销这次修改（4 条）')")
  await page.until("document.querySelectorAll('#memory-list .memory-entry').length === 12", 6000)
  assert.deepEqual((await read()).map(e => e.id), Array.from({ length: 12 }, (_, i) => 'e' + i))
})

test('合并条目: the number asked for, how many calls, and the merged book in the window', { skip: !browserPath() }, async t => {
  const side = await instance(t)
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const asked = JSON.parse(body).messages.at(-1).content
    const rows = [...asked.slice(0, asked.indexOf('怎么合并：')).matchAll(/^#(\d+) \[事件\] (.+?) \|/gm)]
    const merged = []
    for (let i = 0; i + 1 < rows.length; i += 2) merged.push(`[事件] ${rows[i][2]}与${rows[i + 1][2]}\n@合并 #${rows[i][1]} #${rows[i + 1][1]}\n两件事。`)
    await new Promise(resolve => setTimeout(resolve, 1800))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: `<记忆条目>\n${merged.join('\n')}\n</记忆条目>` }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => model.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await side.app.store.saveProviders([provider])
  await side.app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/m1`, memory: { enabled: true } })
  await side.put('cards/c/card.json', card('c', 'Window'))
  const tree = nodes('start', 'reply')
  tree.n1.display = 'reply'
  tree.n1.memory = snapshotOf(Array.from({ length: 24 }, (_, i) => ({ id: 'e' + i, kind: 'event', title: '第' + (i + 1) + '件', text: '发生了第' + (i + 1) + '件事。', keys: [], pinned: i === 0 })), { turns: 1, by: 'tidy' })
  await side.put('chats/h.json', chat('h', 'c', tree))
  const page = await openPage('http://127.0.0.1:' + side.app.bound().port + '/?mute', { width: 390, height: 844 })
  t.after(() => page.close())
  await page.resize(390, 844)
  await page.click('#card-list li[data-id=c]')
  await page.until("document.querySelector('#chat-title').textContent === 'chat h'")
  await page.click('#memory-book')
  await page.until("document.querySelectorAll('#memory-list .memory-entry').length === 24")
  await page.click('#memory-condense')
  const note = "document.querySelector('#memory-condense-note').textContent"
  assert.equal(await page.evaluate("document.querySelector('#memory-condense-target').value"), '12')
  assert.match(await page.evaluate(note), /现在 24 条。大约调用模型 1 次/)
  const type = value => page.evaluate(`(() => { const box = document.querySelector('#memory-condense-target'); box.value = '${value}'; box.dispatchEvent(new Event('input')) })()`)
  await type(1)
  assert.match(await page.evaluate(note), /可以填 2 到 23/)
  assert.equal(await page.evaluate("document.querySelector('#memory-condense-go').disabled"), true)
  await type(14)
  await page.click('#memory-condense-go')
  await page.until("document.querySelector('#memory-status').textContent.includes('正在合并条目')", 6000)
  await page.until("document.querySelectorAll('#memory-list .memory-entry').length === 14", 12000)
  assert.match(await page.evaluate("document.querySelector('#memory-meta').textContent"), /14 \/ 1000/)
  assert.ok((await side.ok('/api/chats/h/memory')).entries.some(e => e.id === 'e0' && e.pinned))
})
