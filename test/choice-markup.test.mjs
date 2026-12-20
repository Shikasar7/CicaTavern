// Exercise the shared parser: the same strings go to buttons, the input and direct send.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { choicesOf, choicesByName, otherChoices } from '../web/shared/basic.js'
import { choiceChecks, choiceFights, gateOf } from '../web/shared/game/marks.js'
import { extractChoices } from '../server/basic.mjs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const items = ['😏 冷笑一声，拿起退婚书。', '🥺 “不能留在这里吗？”', '😈 盯着钥匙串。']
const body = items.map(word => `<option>${word}</option>`).join('\n')

test('wrapper removal is shared across standard, preset-specific and named containers', () => {
  assert.deepEqual(choicesOf(`<choices>\n${body}\n</choices>`), items)
  for (const tag of ['options', 'w2g', '选项', 'selection', 'opt_sel', '行动选项']) {
    assert.deepEqual(otherChoices(`故事。\n<${tag}>\n${body}\n</${tag}>`), { text: '故事。', choices: items }, tag)
  }
  assert.deepEqual(choicesByName(`<pick>${body}</pick>`, ['pick']), items)
  assert.deepEqual(otherChoices(body.split('\n').map((line, i) => 'ABC'[i] + '. ' + line).join('\n')).choices, items)
  assert.deepEqual(otherChoices('请选择：\n- <option>🌙 夜行</option>\n- <option>☀️ 等天亮</option>').choices, ['🌙 夜行', '☀️ 等天亮'])
})

test('numbering on either side, styling, adjacent and multiline items; rewrite saves clean choices', () => {
  const raw = '<choices>A. <OPTION value="x">😏 <font color="red">先问</font></OPTION><br>\n<choice>B. 轻声\n问好</choice><option>离开</option></choices>'
  assert.deepEqual(choicesOf(raw), ['😏 先问', '轻声 问好', '离开'])
  assert.equal(extractChoices(raw), '<choices>\nA. 😏 先问\nB. 轻声 问好\nC. 离开\n</choices>')
  assert.deepEqual(choicesOf('<choices>A. 普通\nB. <option>有标签</option>\nC. 仍然普通</choices>'), ['普通', '有标签', '仍然普通'])
  assert.deepEqual(choicesOf('<choices>\n<option>继续</option>\n<option>写到一半'), ['继续', '写到一半'])
  assert.deepEqual(choicesOf('<choices>' + '<option>走</option>'.repeat(12) + '</choices>'), Array(9).fill('走'))
})

test('ordinary formatting and literal tags are not rewritten; HTML is not promoted to action buttons', () => {
  const html = '<select>\n<option>春</option>\n<option>夏</option>\n</select>'
  assert.deepEqual(otherChoices(html), { text: html, choices: [] })
  assert.deepEqual(choicesOf('<choices>\nA. 比较 1 < 2 和 3 > 2\nB. 解释 <option> 标签\nC. 按下 <Enter>\n</choices>'), ['比较 1 < 2 和 3 > 2', '解释 <option> 标签', '按下 <Enter>'])
  assert.deepEqual(choicesOf('<think><choices>' + body + '</choices></think>正文。'), [])
  assert.deepEqual(otherChoices(html + '\n<options>' + body + '</options>').text, html)
})

test('adjacent options keep their own roll and battle; they never trigger a story gate', () => {
  const reply = '正文。\n<choices><option>翻墙【检定|灵巧|DC12】</option><option>拔刀【战斗|黑衣人:杂兵】</option></choices>'
  assert.equal(gateOf(reply), null)
  assert.equal(choiceChecks(reply).get('翻墙')?.dc, 12)
  assert.equal(choiceFights(reply).get('拔刀')?.foes[0].name, '黑衣人')
  assert.equal(choiceChecks(reply).has('拔刀'), false)
  assert.equal(choiceFights(reply).has('翻墙'), false)
  const multiline = '正文。\n<options><option>走近\n断崖【检定|灵巧|DC13】</option><option>回家</option></options>'
  assert.equal(choiceChecks(multiline).get('走近 断崖')?.dc, 13)
  assert.equal(gateOf(multiline), null)
})

test('phone: keep the imported preset interface, opt out of duplicate buttons, restore the same reply', { skip: !browserPath(), timeout: 60000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'choice-markup-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const root = 'http://127.0.0.1:' + server.address().port
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const request = async (route, method = 'GET', body) => {
    const res = await fetch(root + route, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    assert.ok(res.ok, route + ': ' + res.status)
    return res.json()
  }
  const json = data => ({ filename: 'sample.json', data: Buffer.from(JSON.stringify(data)).toString('base64') })
  const preset = await request('/api/presets/import', 'POST', json({
    prompts: [{ identifier: 'main', name: '主要', role: 'system', content: '故事' }, { identifier: 'chatHistory', marker: true }],
    extensions: { regex_scripts: [{ scriptName: '自带选项', findRegex: '/<choices>[\\s\\S]*?<\\/choices>/g', replaceString: '<div style="color:green"><button>自带选择</button></div>', placement: [2], markdownOnly: true }] },
  }))
  await request('/api/settings', 'PUT', { privacyNotice: 1, presetId: preset.id, webFonts: false })
  const first = '故事。\n<choices>\n' + body + '\n</choices>'
  const card = await request('/api/cards/import', 'POST', json({ spec: 'chara_card_v2', data: { name: '阿雨', first_mes: first, extensions: {} } }))
  const chat = await request('/api/chats', 'POST', { cardId: card.id })
  const page = await openPage(root + '/?mute', { width: 390, height: 844 })
  t.after(() => page.close())
  await page.clickWhen("document.querySelector('#chat-list li .item-title')")
  const buttons = "[...document.querySelectorAll('#transcript .choice-text')].map(s => s.textContent)"
  const own = "document.querySelector('#transcript .msg-body iframe.card-frame')"
  await page.until(buttons + '.length === 3', 6000)
  assert.deepEqual(await page.evaluate(buttons), items)
  await page.until(own, 6000)
  assert.equal((await request('/api/presets/' + preset.id)).hideChoiceButtons, false)
  await page.clickWhen("document.querySelector('#transcript .choice-fill')")
  assert.equal(await page.evaluate("document.getElementById('input').value"), items[0])
  await page.click('#open-presets')
  const toggle = "document.querySelector('#preset-main .preset-choices input[type=checkbox]')"
  await page.until(toggle, 6000)
  await page.evaluate("document.querySelector('#preset-main .preset-choices').open = true")
  for (const hide of [true, false]) {
    await page.clickWhen(toggle)
    await page.clickWhen("document.querySelector('#preset-main .preset-choice-row button')")
    await page.until(buttons + '.length === ' + (hide ? 0 : 3), 6000)
    assert.equal((await request('/api/presets/' + preset.id)).hideChoiceButtons, hide)
    assert.equal(await page.evaluate('Boolean(' + own + ')'), true)
  }
  assert.deepEqual(await page.evaluate(buttons), items)
  const node = (await request('/api/chats/' + chat.id)).path[0]
  assert.equal(node.raw ?? node.text, first)
})
