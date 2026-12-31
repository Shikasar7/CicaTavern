import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { applyStateUpdates, readUpdates, updateSteps } from '../server/state.mjs'
import { applyScripts, normalizeScripts, PLACEMENT, regexFromString } from '../web/shared/regex.js'
import { formatValue, replaceVariableMacros } from '../web/shared/vars.js'
import { compileEjs, initTemplates, renderTemplate } from '../server/template.mjs'
import { normalizeBook, constantEntries, dynamicEntries } from '../server/worldbook.mjs'
import { buildSystemPrompt, renderEntry } from '../server/prompt.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { greetingState } from '../server/chats.mjs'
import { createApp } from '../server/http.mjs'

before(() => initTemplates())

test('MVU JSON Patch: replace / add / remove / delta, stat_data prefix, <update> spelling', () => {
  const state = { 角色: { 好感度: 10, 标签: ['a'] }, 金钱: 5, 临时: 1 }
  const reply = `正文
<UpdateVariable>
<Analysis>好感上升</Analysis>
<JSONPatch>
[
  { "op": "replace", "path": "/角色/好感度", "value": 15 },
  { "op": "add", "path": "/角色/标签/-", "value": "b" },
  { "op": "remove", "path": "/临时" },
  { "op": "delta", "path": "/stat_data/金钱", "value": -2 },
]
</JSONPatch>
</UpdateVariable>`
  const { state: next, changes } = applyStateUpdates(state, reply)
  assert.deepEqual(next, { 角色: { 好感度: 15, 标签: ['a', 'b'] }, 金钱: 3 })
  assert.deepEqual(changes, ['角色.好感度', '角色.标签.-', '临时', '金钱'])
  const lower = applyStateUpdates({ x: 1 }, '<update><JSONPatch>[{"op":"replace","path":"/x","value":2}]</JSONPatch></update>')
  assert.equal(lower.state.x, 2)
  assert.deepEqual(state.角色.好感度, 10, 'input state is not mutated')
})

test('MVU calls: sums are worked out, // inside a string is kept, what cannot be read is said so rather than cut short', () => {
  const block = body => `正文。\n<UpdateVariable>\n${body}\n</UpdateVariable>`
  assert.deepEqual(applyStateUpdates({ a: 1 }, block("_.set('a', 1, 20 + 3);//加了三")).state, { a: 23 })
  assert.deepEqual(applyStateUpdates({ a: 1 }, block("_.set('a', (10 - 2) * 1.5);")).state, { a: 12 })
  assert.deepEqual(applyStateUpdates({}, block("_.set('网址', 'https://a.b/c'); // 记下地址")).state, { 网址: 'https://a.b/c' })
  // A value followed by something that is not one: not taken as the part before it.
  const read = readUpdates({ a: 1 }, block("_.set('a', 20 天);"))
  assert.deepEqual(read.state, { a: 1 })
  assert.equal(read.unread, true)
  assert.deepEqual(updateSteps({ a: 1 }, block("_.set('a', 20 天);")).lost, ["_.set('a', 20 天);"])
})

test('an opening\'s own <initvar> loses MVU\'s marks for what may grow, as the world book\'s initial variables do', () => {
  const greeting = `<initvar>
背包:
  $meta: { extensible: true }
  苹果: 2
见闻: ['$__META_EXTENSIBLE__$', 雨夜]
</initvar>
门开了。`
  assert.deepEqual(greetingState({ 背包: {} }, greeting), { 背包: { 苹果: 2 }, 见闻: ['雨夜'] })
})

test('update blocks with a stray or missing closing tag: applied when whole, hidden either way, story kept', async () => {
  const { displayText } = await import('../server/state.mjs')
  const { displayOf } = await import('../web/render.js')
  const shown = text => displayOf({ role: 'assistant', raw: text, state: {} }, { scripts: [], names: { char: '她', user: '你' }, depth: 0 })
  const cases = [
    // [reply, state after, why]
    ['她笑了。\n<state>{"好感": 30}</UpdateVariable>', { 好感: 30 }, 'closed with the MVU tag'],
    ['她笑了。\n<UpdateVariable>\n_.set(\'好感\', 10, 30);\n</state>', { 好感: 30 }, 'MVU closed with the state tag'],
    ['她笑了。\n<state>{"好感": 30}', { 好感: 30 }, 'never closed, but whole'],
    ['她笑了。\n<state>{"好感": 3', {}, 'cut off mid-block: nothing applied'],
    ['她笑了。\n<UpdateVariable>\n<JSONPatch>[{"op":"replace","path":"/好感","value":30}]</JSONPatch>\n_.set(\'金', { 好感: 30 }, 'cut off after a whole patch'],
  ]
  for (const [reply, after, why] of cases) {
    assert.deepEqual(applyStateUpdates({}, reply).state, after, why)
    assert.equal(displayText(reply), '她笑了。', why)
    assert.equal(shown(reply), '她笑了。', why)
  }
  // Two blocks, one closed wrong: each read on its own; well-formed replies read as before.
  assert.deepEqual(applyStateUpdates({}, '<state>{"a": 1}</update>正文<state>{"b": 2}</state>').state, { a: 1, b: 2 })
  assert.equal(displayText('<state>{"a": 1}</update>正文<state>{"b": 2}</state>'), '正文')
  assert.equal(displayText('前文<state>{"a": 1}</state>后文'), '前文后文')
})

test('SillyTavern regex rules: parsing, placement, prompt/display split, depth, trim, groups, macros', () => {
  assert.equal(regexFromString('<StatusPlaceHolderImpl/>').source, '<StatusPlaceHolderImpl\\/>')
  assert.equal(regexFromString('/a+/gi').flags, 'gi')
  const scripts = normalizeScripts([
    { scriptName: 'hide', findRegex: '<StatusPlaceHolderImpl/>', replaceString: '', placement: [2], promptOnly: true },
    { scriptName: 'bar', findRegex: '<StatusPlaceHolderImpl/>', replaceString: '[{{user}}的状态]', placement: [2], markdownOnly: true },
    { scriptName: 'wrap', findRegex: '/<b>(.*?)<\\/b>/g', replaceString: '«$1|{{match}}»', trimStrings: ['x'], placement: [2] },
    { scriptName: 'old-only', findRegex: '/旧/g', replaceString: '新', placement: [2], markdownOnly: true, minDepth: 2 },
    { scriptName: 'off', findRegex: '/.+/', replaceString: '', placement: [2], disabled: true },
    { findRegex: '' },
  ])
  assert.equal(scripts.length, 5)
  const macros = t => t.replace('{{user}}', '阿明')
  const text = '旧<b>xab</b><StatusPlaceHolderImpl/>'
  assert.equal(applyScripts(text, scripts, { placement: PLACEMENT.AI_OUTPUT, target: 'prompt', depth: 0, macros }), '旧«ab|<b>ab</b>»')
  assert.equal(applyScripts(text, scripts, { placement: PLACEMENT.AI_OUTPUT, target: 'display', depth: 0, macros }), '旧«ab|<b>ab</b>»[阿明的状态]')
  assert.equal(applyScripts(text, scripts, { placement: PLACEMENT.AI_OUTPUT, target: 'display', depth: 3, macros }), '新«ab|<b>ab</b>»[阿明的状态]')
  assert.equal(applyScripts(text, scripts, { placement: PLACEMENT.USER_INPUT, target: 'display', depth: 0, macros }), text)
})

test('variable macros read stat_data and format structures', () => {
  const state = { 系统: { 时间: '清晨' }, 角色: { 好感度: [12, '0-100'], 物品: ['伞', '钥匙'] } }
  assert.equal(replaceVariableMacros('{{format_message_variable::stat_data.系统.时间}}/{{get_message_variable::stat_data.角色.好感度}}', state), '清晨/12')
  assert.equal(replaceVariableMacros('{{getvar::stat_data.角色.物品}}', state), '["伞","钥匙"]')
  assert.match(formatValue(state), /系统:\n  时间: 清晨\n角色:\n  好感度: 12\n  物品: 伞、钥匙/)
  assert.equal(replaceVariableMacros('{{get_message_variable::stat_data.不存在}}', state), '')
  // getvar and the chat forms read the chat's own variables, the global ones the app's; the state after that.
  const scopes = { local: { 章节: 2 }, global: { 难度: '困难' } }
  assert.equal(replaceVariableMacros('{{getvar::章节}}/{{get_chat_variable::章节}}/{{get_global_variable::难度}}/{{getvar::stat_data.系统.时间}}', state, scopes), '2/2/困难/清晨')
  assert.equal(replaceVariableMacros('{{get_message_variable::章节}}', state, scopes), '', 'a message variable is from the state')
  assert.equal(replaceVariableMacros('{{getvar::章节}}', state), '', 'without them, as before')
})

test('EJS runs in the QuickJS sandbox: getvar branches, whitespace control, no host access, time limit', () => {
  const template = [
    '<%_ const 好感 = getvar("stat_data.角色.好感度") _%>',
    '<%_ if (好感 >= 50) { _%>',
    '亲密阶段：<%= 好感 %>',
    '<%_ } else { _%>',
    '陌生阶段：<%= 好感 %>',
    '<%_ } _%>',
    '<%# 注释 %>结束',
  ].join('\n')
  const vars = hp => ({ stat_data: { 角色: { 好感度: hp } } })
  assert.equal(renderTemplate(template, { variables: vars(70) }).text, '亲密阶段：70\n结束')
  assert.equal(renderTemplate(template, { variables: vars(10) }).text, '陌生阶段：10\n结束')
  assert.equal(renderTemplate('<%= typeof process %>/<%= typeof require %>/<%= typeof fetch %>', { variables: {} }).text, 'undefined/undefined/undefined')
  const loop = renderTemplate('<% while (true) {} %>', { variables: {} })
  assert.equal(loop.text, null)
  assert.match(loop.error, /interrupt/i)
  assert.match(compileEjs('a<%% b'), /<%/)
  const variables = { stat_data: { 金钱: 5 } }
  assert.equal(renderTemplate('<% setvar("stat_data.金钱", 1) %><%= getvar("stat_data.金钱") %>', { variables }).text, '1', 'setvar holds while the turn renders')
  assert.equal(variables.stat_data.金钱, 5, 'the variables passed in stay as they were (the session hands writes back, see template.test.mjs)')
})

test('ST-Prompt-Template: getwi pulls entries in (title, pattern, uid, another book, nested), await, chat matching, define and setvar across entries', async () => {
  const { templateSession } = await import('../server/template.mjs')
  const books = [
    {
      name: '卡书',
      entries: [
        { uid: '4', comment: '场景_和室_夜', content: '夜里的和室' },
        { uid: '1', comment: '场景_和室', content: '和室，<%= getvar("stat_data.时段") %>' },
        { uid: '2', comment: '驱魔_Boss_雪女(B3)', content: '雪女' },
        { uid: '3', comment: '嵌套', content: '[<%- await getwi("场景_和室") %>]' },
      ],
    },
    { name: '外书', entries: [{ uid: '9', comment: '外书条目', content: '外' }] },
  ]
  const messages = [{ role: 'user', text: '早' }, { role: 'assistant', text: '她留下了遗言' }, { role: 'user', text: '继续' }]
  const session = templateSession({ variables: { stat_data: { 场景: '和室', 时段: '傍晚' } }, names: { char: 'C', user: 'U' }, books, messages })
  try {
    const r = text => session.render(text)
    assert.deepEqual(r('<%_ { let s = getvar("stat_data.场景"); _%><%- await getwi(null, "场景_" + s) %><%_ } _%>'), { text: '和室，傍晚', error: null }, 'an exact title before a pattern; a block across tags')
    assert.equal(r('<%- await getwi(null, `^${_.escapeRegExp("驱魔_Boss_雪女(B3)")}$`) %>').text, '雪女', 'a string title is a pattern, as there')
    assert.equal(r('<%- await getwi("嵌套") %>|<%- await getwi(4) %>|<%- await getwi("外书条目") %>|<%- await getwi("外书", "外书条目") %>|<%- await getwi("没有这条") %>').text, '[和室，傍晚]|夜里的和室|外|外|')
    assert.equal(
      r('<%= matchChatMessages(["遗言", "初代"]) %>/<%= matchChatMessages("早") %>/<%= matchChatMessages("早", { start: -3 }) %>/<%= lastUserMessage %>/<%= lastCharMessage %>').text,
      'true/false/true/继续/她留下了遗言',
      'the last two messages unless told otherwise',
    )
    assert.equal(r('<% console.log("ok"); define("共用", 2); setvar("stat_data.临时", 7) %><%= getvar("stat_data.临时") %>').text, '7')
    assert.equal(r('<%= 共用 %>/<%= getvar("stat_data.临时") %>').text, '2/7', 'carried to the next entry of the turn')
    assert.equal(r('<%= _.sum([1, 2]) %>/<%= _.includes(["a"], "a") %>/<%= _.find([{ n: 1 }, { n: 2 }], { n: 2 }).n %>/<%= _.sortBy([3, 1, 2]).join("") %>/<%= _.random(1, 1) %>/<%= _.isEmpty({}) %>').text, '3/true/2/123/1/true')
    assert.match(r('<% while (true) {} %>').error, /interrupt/i)
    assert.equal(r('<%= 1 + 1 %>').text, '2', 'a template stopped for time does not stop the next')
  } finally {
    session.dispose()
  }
})

test('a turn renders a card\'s EJS controllers with its own book and this input; an unplayed chat can switch openings', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-stpt-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
  const post = async (p, body) => (await send(p, body)).json()
  const raw = {
    spec: 'chara_card_v2',
    data: {
      name: '千夏',
      first_mes: '[欢迎面板]',
      alternate_greetings: ['蝉鸣。'],
      character_book: {
        entries: [
          { id: 0, comment: '[InitVar]', content: '世界:\n  当前场景: 缘侧', enabled: false },
          { id: 1, comment: '场景控制器', constant: true, enabled: true, content: '<%_ { const s = getvar("stat_data.世界.当前场景") || "院子"; _%><%- await getwi(null, "场景_" + s) %><%_ } _%><% if (matchChatMessages("西瓜")) { %>（有西瓜）<% } %>' },
          { id: 2, comment: '场景_缘侧', enabled: false, content: '缘侧的风铃' },
        ],
      },
    },
  }
  const card = await post('/api/cards/import', { filename: '千夏.json', data: Buffer.from(JSON.stringify(raw)).toString('base64') })
  const chat = await post('/api/chats', { cardId: card.id })
  const preview = await post(`/api/chats/${chat.id}/preview`, { parentId: 'root', input: '吃西瓜' })
  assert.deepEqual(preview.templateErrors, [])
  assert.match(preview.prompt, /<动态设定>[\s\S]*缘侧的风铃（有西瓜）[\s\S]*<\/动态设定>/)

  // A welcome page switching the first message, as SillyTavern's swipes do.
  assert.equal((await post(`/api/chats/${chat.id}/opening`, { index: 1 })).path[0].text, '蝉鸣。')
  assert.equal((await send(`/api/chats/${chat.id}/opening`, { index: 5 })).status, 400)
  // A start page that had the model write the opening and set it as floor 0: its update blocks give the variables.
  const written = await post(`/api/chats/${chat.id}/opening`, { text: '院子里很热。\n<UpdateVariable>\n[{"op":"replace","path":"/世界/当前场景","value":"院子"}]\n</UpdateVariable>' })
  assert.match(written.path[0].text, /^院子里很热。/)
  assert.equal(written.path[0].state.世界.当前场景, '院子')
  assert.equal((await send(`/api/chats/${chat.id}/opening`, { text: '  ' })).status, 400)
  // What the variables of the opening before broke of the card's rules goes with it.
  await app.store.withChat(chat.id, async () => {
    const kept = await app.store.getChat(chat.id)
    kept.nodes.root.schemaProblem = '好感度：太大'
    await app.store.saveChat(kept)
  })
  assert.equal((await post(`/api/chats/${chat.id}/opening`, { index: 0 })).path[0].schemaProblem, undefined)
  const { switchOpening } = await import('../server/chats.mjs')
  const played = { ...chat, nodes: { root: chat.path[0], turn: { id: 'turn', parent: 'root', role: 'user', text: '你好' } } }
  await assert.rejects(switchOpening({ getCard: async () => ({}) }, played, 1), /已经开始/)
})

test('state-dependent entries stay out of the frozen prefix and render with current state', () => {
  const book = normalizeBook({
    entries: [
      { keys: [], content: '世界观：静态设定', constant: true, comment: '世界' },
      { keys: [], content: '<status>\n{{format_message_variable::stat_data}}\n</status>', constant: true, comment: '变量列表' },
      { keys: [], content: '<% if (getvar("stat_data.阶段") === 2) { %>第二阶段<% } else { %>第一阶段<% } %>', constant: true, comment: '阶段' },
    ],
  })
  const books = [{ ...book, id: 'b' }]
  assert.deepEqual(constantEntries(books).map(e => e.comment), ['世界'])
  assert.deepEqual(dynamicEntries(books).map(e => e.comment), ['变量列表', '阶段'])
  const card = normalizeCard({ name: 'c', description: 'd', first_mes: 'hi' })
  const system = buildSystemPrompt({ card, persona: { name: 'u' }, settings: {}, books, hasState: true })
  assert.match(system, /静态设定/)
  assert.doesNotMatch(system, /format_message_variable|第二阶段|第一阶段/)
  const names = { char: 'c', user: 'u' }
  assert.equal(renderEntry(dynamicEntries(books)[1], { state: { 阶段: 2 }, names }).text, '第二阶段')
  assert.match(renderEntry(dynamicEntries(books)[0], { state: { 好感: 3 }, names }).text, /好感: 3/)
})

test('display segments: prose stays prose, HTML blocks (even across blank lines) become frames', async () => {
  const { segments, streamingText } = await import('../web/render.js')
  const parts = segments('正文一。\n\n<details><summary>更新</summary>\n\n<div>好感 +1</div>\n\n</details>\n\n尾声。\n\n```\n<div>状态栏</div>\n```\n\n```js\nconst a = 1\n```')
  assert.deepEqual(parts.map(p => p.kind), ['story', 'html', 'story', 'html', 'code'])
  assert.match(parts[1].body, /<\/details>$/)
  const styled = segments('正文。\n\n<div class="x">块</div>\n\n<style>.x{color:red}</style>\n\n尾声。')
  assert.deepEqual(styled.map(p => p.kind), ['story', 'html', 'story'], 'a style-only chunk joins its markup instead of becoming an empty frame')
  assert.match(styled[1].body, /<div class="x">块<\/div>\n+<style>/)
  const lone = segments('<div class="y">块</div>\n\n正文。\n\n<style>.y{}</style>')
  assert.deepEqual(lone.map(p => p.kind), ['html', 'story'], 'a style chunk with no adjacent markup is dropped')
  assert.equal(streamingText('正文<UpdateVariable><Analysis>想'), '正文', 'an unfinished update block is hidden while streaming')
  assert.equal(streamingText('正文<state>{}</state>后文'), '正文后文')
  // A card's page that names the update block in its own code (a prompt it sends) keeps all of itself.
  const page = '```html\n<html><body><script>const ask = "写 <UpdateVariable> 块"</script><p>页</p></body></html>\n```\n\n尾声。'
  assert.equal(streamingText(`开场。\n\n${page}`), `开场。\n\n${page}`)
  assert.equal(streamingText('正文<UpdateVariable>\n```yaml\na: 1\n```\n</UpdateVariable>后文'), '正文后文', 'a code block inside an update block goes with it')
  // A model that fenced its update block: the fence holds nothing else, so it goes with the block.
  assert.equal(streamingText('正文。\n\n```xml\n<UpdateVariable>\n_.set(\'a\', 1, 2);\n</UpdateVariable>\n```'), '正文。')
  // A code block inside a block still open (a card's <details> folding its update block) folds with it.
  const folded = segments('故事。\n\n<details><summary>行卷</summary>\n\n```yaml\na: <1>\n\nb: 2\n```\n\n</details>\n\n尾声。')
  assert.deepEqual(folded.map(p => p.kind), ['story', 'html', 'story'])
  assert.match(folded[1].body, /<pre><code>a: &lt;1&gt;\n\nb: 2<\/code><\/pre>\n\n<\/details>$/)
  // A regex's status bar right under the story, no blank line between: only the bar is a frame; the story keeps its
  // own lines (line breaks, bold, quotes), before and after it.
  const close = segments('她抬起头。\n「你来了。」**很好**\n<div class="bar">\n<span>好感 3</span>\n</div>\n后来的话\n又一行')
  assert.deepEqual(close.map(p => [p.kind, p.body]), [['story', '她抬起头。\n「你来了。」**很好**'], ['html', '<div class="bar">\n<span>好感 3</span>\n</div>'], ['story', '后来的话\n又一行']])
  // A tag opened over two lines, and two blocks with a blank line between: one frame.
  const split = segments('正文。\n<div\n  class="a">甲</div>\n\n<div>乙</div>\n尾。')
  assert.deepEqual(split.map(p => p.kind), ['story', 'html', 'story'])
  assert.match(split[1].body, /^<div\n {2}class="a">甲<\/div>\n\n<div>乙<\/div>$/)
})

test('the status bar goes after the story wherever the model put its placeholder', async () => {
  const { displayOf } = await import('../web/render.js')
  const scripts = normalizeScripts([{ scriptName: 'bar', findRegex: '<StatusPlaceHolderImpl/>', replaceString: '[状态栏]', placement: [2], markdownOnly: true }])
  const names = { char: '小雨', user: '你' }
  const shown = text => displayOf({ role: 'assistant', text, state: {} }, { scripts, names, depth: 0, withStatus: true })
  assert.equal(shown('<StatusPlaceHolderImpl/>\n正文。'), '正文。\n\n[状态栏]')
  assert.equal(shown('正文。<StatusPlaceHolderImpl/>\n<UpdateVariable>x</UpdateVariable>\n尾声。'), '正文。\n\n尾声。\n\n[状态栏]')
  assert.equal(shown('正文。'), '正文。\n\n[状态栏]')
  // An older reply keeps its bar (if the card shows one there), also at the end.
  assert.equal(displayOf({ role: 'assistant', text: '<StatusPlaceHolderImpl/>旧文。', state: {} }, { scripts, names, depth: 4, withStatus: false }), '旧文。\n\n[状态栏]')
})

// End-to-end on the author's own MVU card (test/local-paths.mjs; skipped elsewhere):
// import, open, and preview the first turn without calling the model.
const { realCard: REAL_CARD = '' } = existsSync(new URL('./local-paths.mjs', import.meta.url)) ? await import('./local-paths.mjs') : {}
test('real MVU card: first-turn preview hides placeholders and feeds variables', { skip: !existsSync(REAL_CARD) }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-mvu-'))
  const app = createApp({ dataRoot: root, proxy: 'off' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    server.close()
    await rm(root, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const post = async (p, body) => (await fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) })).json()
  const card = await post('/api/cards/import', { filename: 'c.png', data: readFileSync(REAL_CARD).toString('base64') })
  assert.ok(card.regexScripts >= 5)
  const chat = await post('/api/chats', { cardId: card.id })
  assert.ok(Object.keys(chat.path[0].state).length > 0, 'initvar became the chat state')
  const preview = await post(`/api/chats/${chat.id}/preview`, { parentId: 'root', input: '你好' })
  // The card's own rules (sent each turn at their depth) may name it; the opening's own is what the regex takes out.
  const outsideLore = preview.prompt.replace(/<(世界书·紧挨回复|世界书 深度="\d+")>[\s\S]*?<\/世界书(·紧挨回复)?>/g, '')
  assert.doesNotMatch(outsideLore, /StatusPlaceHolderImpl/, 'prompt-only regex removed the placeholder')
  assert.match(preview.prompt, /<动态设定>[\s\S]*status_current_variable[\s\S]*<\/动态设定>/, 'variable list rendered each turn')
  assert.doesNotMatch(preview.prompt, /format_message_variable|<%/, 'no raw macros or EJS reach the model')
  assert.doesNotMatch(preview.prompt, /<当前状态>/, 'card shows state itself, so ours is skipped')
  assert.deepEqual(preview.templateErrors, [])
  const system = (await (await fetch(`${base}/api/chats/${chat.id}/prompt`)).json()).systemPrompt
  assert.doesNotMatch(system, /format_message_variable|<%/, 'frozen prefix holds only static entries')
})

test('ST-Prompt-Template decorators: @@private is dropped, @@if gates the entry', () => {
  const vars = 阶段 => ({ stat_data: { 阶段 } })
  const priv = '@@private\n---\n<%_ const 阶段 = getvar("stat_data.阶段") _%>\n阶段<%= 阶段 %>'
  assert.equal(renderTemplate(priv, { variables: vars(2) }).text, '---\n阶段2')
  const gated = '@@if getvar("stat_data.阶段", { defaults: 0 }) >= 2\n第二阶段设定'
  assert.equal(renderTemplate(gated, { variables: vars(2) }).text, '第二阶段设定')
  assert.equal(renderTemplate(gated, { variables: vars(1) }).text, '')
  const book = normalizeBook({ entries: [{ keys: [], content: gated, constant: true, comment: '阶段' }] })
  assert.equal(constantEntries([book]).length, 0, 'an @@if entry is dynamic, not part of the frozen prefix')
  assert.equal(dynamicEntries([book]).length, 1)
})

test('the opening cannot be switched while the first turn is being written', async t => {
  let release
  const answered = new Promise(resolve => { release = resolve })
  const model = createServer(async (req, res) => {
    for await (const _ of req) { /* the request */ }
    await answered
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '她抬起头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-opening-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    release()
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
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '千夏', first_mes: '蝉鸣。', alternate_greetings: ['雨声。'] } })).toString('base64') })).json()
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  const turn = send(`/api/chats/${chat.id}/turn`, { parentId: chat.path.at(-1).id, input: '你好' })
  for (let i = 0; i < 100 && !(await (await fetch(`${base}/api/chats/${chat.id}`)).json()).running; i++) await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal((await send(`/api/chats/${chat.id}/opening`, { index: 1 })).status, 409)
  release()
  assert.match(await (await turn).text(), /"type":"done"/)
  const after = await (await fetch(`${base}/api/chats/${chat.id}`)).json()
  assert.deepEqual(after.path.map(node => node.text ?? ''), ['蝉鸣。', '你好', '她抬起头。'])
})

test('MVU classic calls in a reply: _.insert and _.remove on lists and keys, with their other names', () => {
  const state = { 店: { 来客: ['甲'], 账: { 茶: 2 } }, 随身: ['伞', '表'], 好感: 1 }
  const reply = `正文
<UpdateVariable>
_.insert('店.来客', '乙');//来了第二位
_.assign('店.账', '酒', 5);//记一笔
_.remove('随身', '伞');//伞留在门口
_.unset('店.账', '茶');//茶钱结了
_.insert('随身', 0, '钥匙');//放在最前面
_.add('好感', 2);//照旧
_.delete('没有的', 'x');//没有这一项，不算
</UpdateVariable>`
  const { state: next, changes } = applyStateUpdates(state, reply)
  assert.deepEqual(next, { 店: { 来客: ['甲', '乙'], 账: { 酒: 5 } }, 随身: ['钥匙', '表'], 好感: 3 })
  assert.deepEqual(changes, ['店.来客', '店.账', '随身', '好感'])
  assert.deepEqual(state.随身, ['伞', '表'], 'input state is not mutated')
})

test('a fence closes on as many backticks as it opened with: a page in ```` keeps a ``` of its own', async () => {
  const { segments, streamingText } = await import('../web/render.js')
  const page = '````html\n<html><body><div id="app"></div><script>const tip = "用 ```json 包起来"; render(tip)</script></body></html>\n````'
  const parts = segments(`开场。\n\n${page}\n\n尾声。`)
  assert.deepEqual(parts.map(p => p.kind), ['story', 'html', 'story'])
  assert.match(parts[1].body, /render\(tip\)<\/script><\/body><\/html>\n?$/, 'the whole page in one frame, not cut at the inner ```')
  // Kept whole while the story's own blocks are stripped around it, its update-block mention included.
  const named = '````html\n<div>页</div><script>const ask = "写 <UpdateVariable> 块 ```"</script>\n````'
  assert.equal(streamingText(`正文。\n\n${named}`), `正文。\n\n${named}`)
  // Three still close on three, and a longer run of backticks inside a ``` block does not close it early.
  assert.deepEqual(segments('```js\nconst a = "````"\n```\n\n后文。').map(p => p.kind), ['code', 'story'])
})
