// Cards made in RisuAI: their regex comes in as the card's scripts, their {{#if}} / {{#when}} and comparisons are
// worked out wherever the usual macros are (web/shared/risu.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { risuBlocks, risuScripts } from '../web/shared/risu.js'
import { normalizeCard } from '../server/cards.mjs'
import { replaceMacros, renderEntry } from '../server/prompt.mjs'
import { expandMacros } from '../server/presets.mjs'
import { displayOf } from '../web/render.js'
import { applyScripts, PLACEMENT } from '../web/shared/regex.js'

const NAMES = { char: '小雨', user: '旅人' }

const RISU = [
  { comment: '状态面板', in: '【状态面板】', out: '<div class="panel">{{#if {{getvar::醒着}}}}醒着{{:else}}睡着{{/if}}</div>', type: 'editdisplay', ableFlag: false },
  { comment: '', in: '\\[OOC:[\\s\\S]*?\\]', out: '', type: 'editprocess', ableFlag: true, flag: 'gi<order 2>' },
  { comment: '改称呼', in: '主人', out: '$&大人', type: 'editoutput' },
  { comment: '输入', in: '^/me ', out: '*', type: 'editinput', ableFlag: true, flag: 'm' },
  { comment: '表情', in: '<emo>', out: '@@emo happy', type: 'editdisplay' },
  { comment: '翻译', in: 'x', out: 'y', type: 'edittrans' },
  { comment: '空', in: '', out: 'y', type: 'editoutput' },
]

test('risuScripts: each kind as SillyTavern placements, RisuAI flags and commands left out', () => {
  const scripts = risuScripts(RISU)
  assert.deepEqual(scripts.map(s => s.scriptName), ['状态面板', 'RisuAI 2', '改称呼', '输入'])
  const [panel, ooc, title, input] = scripts
  assert.equal(panel.findRegex, '/【状态面板】/g')
  assert.deepEqual([panel.placement, panel.markdownOnly, panel.promptOnly], [[1, 2], true, false])
  assert.equal(ooc.findRegex, '/\\[OOC:[\\s\\S]*?\\]/gi')
  assert.deepEqual([ooc.placement, ooc.markdownOnly, ooc.promptOnly], [[1, 2], false, true])
  assert.equal(title.replaceString, '{{match}}大人')
  assert.deepEqual(title.placement, [2])
  assert.equal(input.findRegex, '/^\\/me /m'.replace('\\/', '/'))
  assert.deepEqual(input.placement, [1])
  assert.equal(applyScripts('主人，早', [title], { placement: PLACEMENT.AI_OUTPUT, target: 'display' }), '主人大人，早')
  // One the card already has as a SillyTavern script is not added twice.
  assert.equal(risuScripts(RISU, [{ findRegex: '/主人/g', replaceString: '{{match}}大人' }]).some(s => s.scriptName === '改称呼'), false)
  assert.deepEqual(risuScripts(null), [])
})

test('normalizeCard: a RisuAI card keeps its regex after its SillyTavern scripts', () => {
  const card = normalizeCard({
    spec: 'chara_card_v3',
    data: {
      name: '小雨',
      extensions: {
        regex_scripts: [{ id: 'own', scriptName: '自己的', findRegex: '/a/g', replaceString: 'b', placement: [2] }],
        risuai: { customScripts: RISU },
      },
    },
  })
  assert.deepEqual(card.regexScripts.map(s => s.scriptName), ['自己的', '状态面板', 'RisuAI 2', '改称呼', '输入'])
  assert.equal(new Set(card.regexScripts.map(s => s.id)).size, 5)
  // Read again (an export from here carries them as SillyTavern scripts too): not twice.
  const again = normalizeCard({ spec: 'chara_card_v3', data: { name: '小雨', extensions: { regex_scripts: card.regexScripts, risuai: { customScripts: RISU } } } })
  assert.equal(again.regexScripts.length, 5)
})

test('risuBlocks: #if, #if_pure, #unless, #when, else, nesting and comparisons', () => {
  assert.equal(risuBlocks('{{#if 1}}有{{/if}}|{{#if 0}}有{{/if}}|{{#if true}}真{{/}}'), '有||真')
  assert.equal(risuBlocks('{{#if 0}}是{{:else}}否{{/if}}'), '否')
  assert.equal(risuBlocks('[{{#if_pure 1}} 留着空格 {{/if_pure}}][{{#if 1}} 去掉 {{/if}}]'), '[ 留着空格 ][去掉]')
  assert.equal(risuBlocks('{{#unless 0}}没有{{/unless}}'), '没有')
  assert.equal(risuBlocks('{{#if 1}}外{{#if 0}}内{{:else}}别{{/if}}{{/if}}'), '外别')
  assert.equal(risuBlocks('{{#if {{equal::晴::晴}}}}晴天{{/if}}{{#if {{greater::3::10}}}}大{{:else}}小{{/if}}'), '晴天小')
  assert.equal(risuBlocks('{{and::1::{{not::0}}}}{{or::0::0}}{{all::1::1::0}}{{any::0::true}}'), '1001')
  assert.equal(risuBlocks('{{#when::50::>=::30}}够{{:else}}不够{{/when}}'), '够')
  assert.equal(risuBlocks('{{#when::a::isnot::b}}不同{{/when}}{{#when::not::1}}不{{/when}}{{#when::keep::1}} 空 {{/when}}'), '不同 空 ')
  assert.equal(risuBlocks('{{#when 1}}行{{/when}}'), '行')
  // What it cannot tell is left as written: a condition still holding a macro, a block never closed.
  assert.equal(risuBlocks('{{#if {{getvar::x}}}}甲{{/if}}'), '{{#if {{getvar::x}}}}甲{{/if}}')
  assert.equal(risuBlocks('{{#if 1}}没收尾'), '{{#if 1}}没收尾')
  assert.equal(risuBlocks('没有宏的字'), '没有宏的字')
  assert.equal(risuBlocks('{{getvar::好感}}'), '{{getvar::好感}}')
})

test('the conditions are worked out in prompts, preset macros, worldbook entries and what is shown', () => {
  assert.equal(replaceMacros('{{#if {{equal::{{user}}::旅人}}}}你好，{{user}}{{/if}}', NAMES), '你好，旅人')
  const ctx = { names: NAMES, vars: {} }
  assert.equal(expandMacros('{{setvar::好感::80}}{{#if {{greater::{{getvar::好感}}::60}}}}亲近{{:else}}疏远{{/if}}', ctx), '亲近')
  const entry = { uid: 1, comment: '', content: '{{#if {{getvar::stat_data.醒着}}}}她醒着{{:else}}她睡着{{/if}}', keys: [] }
  assert.equal(renderEntry(entry, { state: { 醒着: 1 }, names: NAMES }).text, '她醒着')
  const [panel] = risuScripts(RISU)
  const shown = state => displayOf({ role: 'assistant', raw: '正文\n【状态面板】', state }, { scripts: [panel], names: NAMES, depth: 0, withStatus: false, variables: { local: state } })
  assert.match(shown({ 醒着: '1' }), /<div class="panel">醒着<\/div>/)
  assert.match(shown({ 醒着: '0' }), /<div class="panel">睡着<\/div>/)
})

test('a built-in preset\'s chat: a card field\'s {{#if}} reading a variable is worked out as the chat starts', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const { createStore } = await import('../server/store.mjs')
  const { createChat } = await import('../server/chats.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-risu-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ spec: 'chara_card_v3', data: { name: '夏洛', description: '看守灯塔。{{#if {{equal::{{getvar::天气}}::雾}}}}雾夜不语。{{:else}}晴天哼歌。{{/if}}', first_mes: '门开着。' } })
  await store.saveCard(card)
  const chat = await createChat(store, card.id)
  const system = (await store.getChat(chat.id)).systemPrompt
  assert.match(system, /看守灯塔。晴天哼歌。/)
  assert.doesNotMatch(system, /\{\{#if|\{\{equal|雾夜不语/)
})
