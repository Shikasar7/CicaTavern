// 插件挑记忆 (plans/91): CicaTavern.memory.provideRecall in the server's real sandbox, along whole turns: what the model
// is sent, what is kept, and that a plugin without the ability, one that throws, answers nonsense or runs out of time
// leaves the turn as it is without plugins.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createStore } from '../server/store.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { activePath } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createFrameStorage } from '../server/frame-storage.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { mergeChat, partHashes, partsOf } from '../server/sync/parts.mjs'
import { createTransport } from '../server/transport.mjs'
import { registersRecall, registersTransport, scriptKind } from '../server/helper-scripts.mjs'
import { cleanPluginFile, scanPlugin } from '../server/plugins.mjs'
import { scanPieces } from '../server/workshop/scan.mjs'
import { abilitiesSince } from '../web/shared/abilities.js'
import { SINCE_4_0_1 } from '../web/shared/plugin-api.js'
import { ENTRIES, pastOf, picks, setup, textOf } from './plugin-recall-setup.mjs'


// ─── The scan ───────────────────────────────────────────────────────────────

test('scan: a plugin calling CicaTavern.memory.provideRecall has `recall`, by the whole name only; it runs on the server and needs this app', () => {
  for (const code of [picks('return []'), 'CicaTavern?.memory?.provideRecall?.(f)', "CicaTavern['memory']['provideRecall'](f)", '`${CicaTavern.memory.provideRecall(f)}`']) {
    assert.equal(registersRecall(code), true, code)
    assert.equal(scriptKind('x', code), 'recall', code)
  }
  for (const code of ['CicaTavern.memory.list()', '// CicaTavern.memory.provideRecall(f)', "'CicaTavern.memory.provideRecall(f)'", 'memory.provideRecall(f)', 'CicaTavern.memory.provideRecall']) assert.equal(registersRecall(code), false, code)
  const both = `${picks('return []')}; CicaTavern.transport.register({})`
  assert.equal(registersTransport(both) && registersRecall(both), true)
  assert.equal(scriptKind('x', both), 'transport')
  assert.equal(scriptKind('x', `${picks('return []')}; eventOn('compacted', f)`), 'recall')
  const file = cleanPluginFile({ format: 'cicatavern-plugin', version: 1, name: '挑', scripts: [{ name: 'a', content: picks('return []') }] })
  const scan = scanPlugin(file)
  assert.deepEqual(scan.uses, ['system', 'recall'])
  assert.deepEqual([scan.server, scan.page], [1, 0])
  assert.deepEqual(abilitiesSince(scan.uses), { version: SINCE_4_0_1, codes: ['recall'] })
  const piece = [{ where: 'script', name: 'a', code: picks('return []') }]
  assert.ok(!scanPieces(piece).uses.includes('recall') && !scanPieces(piece, { card: true }).uses.includes('recall'), 'only a plugin\'s')
})

// ─── Whole turns ────────────────────────────────────────────────────────────


/** What of a turn the player's message and the request hold of its memories. */
const seenOf = ({ node, prompt }) => ({ prompt, kept: node.prompt, recalled: node.recalled, titles: node.recalledTitles, by: node.recalledBy })

test('a plugin replaces the list: the model reads it in <往事>, the message keeps it with the plugin\'s name; a regenerate and a continue send the same without asking; the next turn\'s history has it', async t => {
  const { engine, turn, install, asked, chatId, tip, transport, problems, store, call } = await setup(t)
  const id = await install('剧情手记', picks(`globalThis.n = (globalThis.n || 0) + 1; return [ctx.getEntries().find(one => one.story && one.story.state === 'open').id, ...ctx.picked, { title: '第' + n + '次', text: ctx.input + '，三天后还。' }]`))
  assert.deepEqual((await call('/api/plugins/transport')).ask, [], 'nothing is asked of the player')
  const first = await turn('怀表还在走吗', tip)
  assert.equal(pastOf(first.prompt), `以下是更早剧情里和这一轮有关的记忆。用来保持前后一致，不要复述，也不要提到这份记录。
【约定与伏笔｜看海之约】〔待办〕周末一起去看海。
【物品与地点｜祖母的怀表】银色，停在三点十七分。
【第1次】怀表还在走吗，三天后还。`)
  assert.deepEqual([first.node.recalled, first.node.recalledTitles, first.node.recalledBy], [['promise', 'watch'], ['看海之约', '祖母的怀表', '第1次'], ['剧情手记']])
  assert.deepEqual((await call(`/api/chats/${chatId}`)).path.at(-2).recalledBy, ['剧情手记'])
  assert.deepEqual(transport.lastRun(id).calls.map(row => [row.hook, row.status]), [['provideRecall', 'changed']])

  await engine.runTurn(chatId, { userNodeId: first.node.id }, () => {})
  assert.equal(textOf(asked.at(-1).messages.at(-1).content), first.prompt)
  const { nodeId } = await engine.runTurn(chatId, { continueId: first.nodeId }, () => {})
  assert.ok(asked.at(-1).messages.some(message => textOf(message.content) === first.prompt))
  await engine.previewTurn(chatId, { parentId: nodeId, input: '出门' })

  // A turn of the app's own words after it: the message before goes as it went, and the plugin was asked once for each new turn.
  const next = await turn('出门', nodeId)
  assert.match(next.prompt, /【第2次】出门，三天后还。/)
  assert.ok(asked.at(-1).messages.some(message => textOf(message.content).includes(pastOf(first.prompt))), 'the history has it word for word')
  assert.deepEqual(problems, [])
  assert.equal((await store.getChat(chatId)).nodes[nodeId].api.transport, undefined, 'it is no request hook')
})

test('what a plugin without the ability, one that throws, never ends, or answers nonsense does to a turn: nothing', async t => {
  const { turn, install, off, tip, problems, call, transport } = await setup(t)
  const asIs = seenOf(await turn('怀表还在走吗', tip))
  assert.match(pastOf(asIs.prompt), /^以下是更早剧情里和这一轮有关的记忆（那部分对话已经收起，模型看不到原文）。[^\n]*\n【物品与地点｜祖母的怀表】银色，停在三点十七分。\n【约定与伏笔｜看海之约】〔待办〕周末一起去看海。$/)
  assert.deepEqual([asIs.titles, asIs.by], [['祖母的怀表', '看海之约'], undefined])
  assert.deepEqual(transport.sandboxes(), { kept: 0, alive: 0 }, 'no plugin, no sandbox')
  const same = async (name, code, pattern, options) => {
    const id = await install(name, code, options)
    problems.length = 0
    const started = Date.now()
    assert.deepEqual(seenOf(await turn('怀表还在走吗', tip)), asIs, name)
    if (pattern) assert.ok(problems.length === 1 && pattern.test(problems[0]), `${name}: ${problems.join(' / ')}`)
    else assert.deepEqual(problems, [], name)
    await off(id)
    return { id, ms: Date.now() - started }
  }
  // Without it: the player turned it off; or its code says nothing of it, while its request hooks are allowed.
  const switched = await install('关掉挑记忆', picks('return []'))
  assert.equal(seenOf(await turn('怀表还在走吗', tip)).titles, undefined, 'on, it takes them all away')
  await call(`/api/plugins/${switched}/abilities`, 'PUT', { code: 'recall', on: false })
  assert.deepEqual(seenOf(await turn('怀表还在走吗', tip)), asIs, 'turned off')
  await off(switched)
  await same('没有声明', "CicaTavern.transport.register({ beforeRequest: () => null }); CicaTavern['mem' + 'ory']['provide' + 'Recall'](() => [])", null, { allow: true })

  await same('抛错', picks("throw new Error('坏了')"), /^抛错：「provideRecall」出错了，这一次跳过它：坏了$/)
  await same('读错', picks('return ctx.getEntries().nothing.id'), /^读错：「provideRecall」出错了/)
  const { ms } = await same('死循环', picks('for (;;);'), /^死循环：「provideRecall」超过 1500 毫秒，被打断了/)
  assert.ok(ms < 6000, String(ms))
  await same('等不到', 'CicaTavern.memory.provideRecall(() => new Promise(() => {}))', /^等不到：「provideRecall」出错了.*没有返回/)
  for (const answer of ['7', "'watch'", '{}', "{ viewers: ['林雪'] }", "{ entries: ['watch'], viewers: '林雪' }"]) await same(`格式 ${answer}`, picks(`return ${answer}`), /返回的东西格式不对/)
  await same('不改', picks('return null'), null)
  await same('原样', picks('return ctx.picked'), null)
  await same('没有函数', 'CicaTavern.memory.provideRecall({})', /没有加载上：.*要传一个函数/)
})

test('two plugins: by priority, the later one reads what the earlier one chose; one out of time does not take the other\'s', async t => {
  const { turn, install, tip, problems } = await setup(t)
  await install('后', picks("return [...ctx.picked, { title: '看到', text: JSON.stringify(ctx.picked) }]"))
  await install('先', picks("return ['snow', 'gone', { title: '便条', text: '记着' }]", '{ priority: 1 }'))
  await install('卡住', picks('for (;;);', '{ priority: 50 }'))
  const { node, prompt } = await turn('怀表还在走吗', tip)
  assert.deepEqual([node.recalledTitles, node.recalledBy], [['林雪', '便条', '看到'], ['先', '后']])
  assert.match(prompt, /【看到】\["snow",\{"title":"便条","text":"记着"\}\]/)
  assert.equal(problems.length, 1)
})

test('知情人 and 仅留档: only with every speaker among them; a muted entry is neither shown to the plugin nor sent', async t => {
  const { turn, install, off, tip } = await setup(t)
  const titles = async code => {
    const id = await install('挑', code)
    const { node } = await turn('走吧', tip)
    await off(id)
    return node.recalledTitles ?? []
  }
  assert.deepEqual(await titles(picks("return ['secret', 'muted', 'snow']")), ['林雪'])
  assert.deepEqual(await titles(picks("return { entries: ['secret', 'muted', 'snow'], viewers: ['林雪'] }")), ['塔顶', '林雪'])
  assert.deepEqual(await titles(picks("return { entries: ['secret', 'snow'], viewers: ['林雪', '沈砚'] }")), ['林雪'])
  assert.deepEqual(await titles(picks("return [{ title: '看到的', text: ctx.getEntries().map(one => one.id).join() }]")), ['看到的'])
  assert.deepEqual(await titles(picks('return ctx.getEntries()')), ['祖母的怀表', '林雪', '看海之约'])
})

test('its request hooks in the same script run only when the player allowed them; the memories are picked either way', async t => {
  const { turn, install, tip, asked, call } = await setup(t)
  const code = `${picks("return ['snow']")}; CicaTavern.transport.register({ beforeRequest: ctx => ({ system: ctx.system + '【改过】' }) })`
  const id = await install('两样', code)
  const system = () => JSON.stringify(asked.at(-1).messages[0])
  assert.deepEqual((await turn('走吧', tip)).node.recalledTitles, ['林雪'])
  assert.doesNotMatch(system(), /改过/, 'not answered yet')
  await call(`/api/plugins/${id}/transport`, 'PUT', { decision: 'deny' })
  assert.deepEqual((await turn('走吧', tip)).node.recalledTitles, ['林雪'])
  assert.doesNotMatch(system(), /改过/)
  await call(`/api/plugins/${id}/transport`, 'PUT', { decision: 'allow' })
  assert.deepEqual((await turn('走吧', tip)).node.recalledTitles, ['林雪'])
  assert.match(system(), /改过/)
  await call(`/api/plugins/${id}/abilities`, 'PUT', { code: 'recall', on: false })
  assert.equal((await turn('走吧', tip)).node.recalledBy, undefined)
  assert.match(system(), /改过/, 'the hooks go on')
})

test('asked before any compaction and with 长期记忆 off: its own words go, from its own storage; no entries are given then', async t => {
  const code = picks("return [...ctx.getEntries().map(one => one.id), { title: '手记', text: [ctx.enabled, ctx.turn, ctx.compactedTurns, ctx.getEntries().length, ctx.getEntries().filter(one => one.inContext).length, ctx.getMessages(2).map(one => one.role + ':' + one.text).join('/'), ctx.getLineage().path.length, ctx.getStorage('k'), ctx.getChatStorage('c')].join('|') }]")
  for (const [enabled, seen] of [[false, 'false|3|0|0|0'], [true, 'true|3|0|4|4']]) {
    const { turn, install, tip, frameStorage, chatId } = await setup(t, { memory: { enabled }, compacted: false })
    const id = await install('手记', code)
    await frameStorage.change(`plugin:${id}`, [{ key: 'k', value: '设置' }])
    await frameStorage.plugin(id, chatId, { op: 'write', entries: [['c', '本段']] })
    const { node, prompt } = await turn('走吧', tip)
    assert.ok(pastOf(prompt).endsWith(`【手记】${seen}|user:约好看海/assistant:雪还在下。|2|设置|本段`), prompt)
    assert.match(pastOf(prompt), /^以下是更早剧情里和这一轮有关的记忆。用来/)
    assert.doesNotMatch(prompt, /已经收起/)
    assert.deepEqual(node.recalled, enabled ? ['watch', 'snow', 'promise'] : [])
    assert.deepEqual(node.recalledBy, ['手记'])
  }
})


test('a turn that fails before its request, or is stopped, lets go of the sandbox', async t => {
  const { engine, install, off, tip, chatId, store, transport, asked, hangs } = await setup(t)
  const id = await install('挑', picks("return ['snow']"))
  const settings = await store.getSettings()
  await store.saveSettings({ ...settings, model: 'gone/m1' })
  await assert.rejects(engine.runTurn(chatId, { parentId: tip, input: '走吧' }, () => {}))
  await store.saveSettings(settings)
  hangs(true)
  const before = asked.length
  const running = engine.runTurn(chatId, { parentId: tip, input: '走吧' }, () => {}).then(() => 'done', error => error.status)
  while (asked.length === before) await new Promise(resolve => setTimeout(resolve, 10))
  engine.stop(chatId)
  assert.equal(await running, 499)
  assert.deepEqual(transport.sandboxes(), { kept: 1, alive: 1 })
  await off(id)
  await transport.forTurn({ chatId })
  assert.deepEqual(transport.sandboxes(), { kept: 0, alive: 0 }, 'nothing holds it')
})

test('the kit\'s sample: a promise still open that this turn speaks of comes first, else the app\'s own', async t => {
  const { turn, install, tip } = await setup(t)
  await install('记着约定', await readFile(new URL('../creator-kit/templates/plugin-recall/src/recall.js', import.meta.url), 'utf8'))
  const named = (await turn('怀表先放着，我们去看海', tip)).node
  assert.deepEqual([named.recalledTitles, named.recalledBy], [['看海之约', '祖母的怀表'], ['记着约定']])
  assert.equal((await turn('怀表先放着', tip)).node.recalledBy, undefined)
})

test('a book of 1000 entries of 600 characters is read whole within the time', async t => {
  const entries = Array.from({ length: 1000 }, (_, i) => ({ id: `e${i}`, kind: 'event', title: `事件${i}`, keys: [`钥匙${i}`], text: `第${i}件。${'风雪夜归人，灯火照归途。'.repeat(50)}`, from: 1, to: 1 }))
  const { turn, install, tip, problems, transport } = await setup(t, { entries })
  const id = await install('全读', picks("return ctx.getEntries().filter(one => one.text.includes('第999件') || one.keys[0] === '钥匙500').map(one => one.id)"))
  const { node } = await turn('走吧', tip)
  assert.deepEqual(problems, [])
  assert.deepEqual(node.recalledTitles, ['事件500', '事件999'])
  t.diagnostic(`${JSON.stringify(transport.lastRun(id).calls[0])}`)
})

test('two devices\' versions of a chat put together keep who chose the memories', () => {
  const node = { id: 'u1', parent: 'root', role: 'user', text: '走吧', sel: 'a1', recalled: ['snow'], recalledTitles: ['林雪', '便条'], recalledBy: ['手记'] }
  const chat = (more = {}) => ({ id: 'c', rootSel: 'u1', nodes: { root: { id: 'root', role: 'assistant', text: '雪', sel: 'u1' }, u1: { ...node }, a1: { id: 'a1', parent: 'u1', role: 'assistant', text: '好', sel: null }, ...more } })
  const side = doc => ({ doc, files: {} })
  const merged = mergeChat({ base: partHashes(partsOf(chat(), 'chat'), 'chat'), mine: side(chat({ a2: { id: 'a2', parent: 'u1', role: 'assistant', text: '甲', sel: null } })), theirs: side(chat({ a3: { id: 'a3', parent: 'u1', role: 'assistant', text: '乙', sel: null } })), primary: 'theirs' }).doc
  assert.ok(merged.nodes.a2 && merged.nodes.a3)
  assert.deepEqual(merged.nodes.u1.recalledBy, ['手记'])
})
