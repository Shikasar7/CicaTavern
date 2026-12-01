// 按角色定开局 (plans/27): a model reads who the player is and says how strong they are; the rules roll the numbers,
// and the chat's opening keeps them. A card left on its own opening starts as it always did.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { TIERS, TIER_TABLE, cleanPick, startPickSheet, pickLevel, rebased, rollAttributes } from '../web/shared/game/start.js'
import { applyOps, cleanRulebook, settleReply, sheetOf, startSheet, withOwn } from '../web/shared/game/sheet.js'
import { encounterSetup } from '../web/shared/game/encounter.js'
import { startRequest, parseStart } from '../server/game.mjs'

const RANKS = ['炼气', '筑基', '金丹', '元婴']
const total = attributes => Object.values(attributes).reduce((sum, value) => sum + value - 10, 0)

test('what a model says of the player is kept within what its 档 allows', () => {
  assert.equal(cleanPick({ tier: 'god' }), null)
  assert.equal(cleanPick('expert'), null)
  const pick = cleanPick({
    tier: 'skilled',
    reason: '  练过几年刀  ',
    rank: '金丹中期',
    strong: ['body', 'body', 'luck', 'grace', 'mind'],
    weak: ['body', 'charm'],
    skills: [
      { name: '劈山刀', kind: 'strike', adds: [{ id: 'bleed', size: 'large' }, { id: 'expose', size: 'large' }, { id: 'multi', value: 4 }] },
      { name: '护身', kind: 'phase' },
      { name: '劈山刀', kind: 'sweep' },
      { name: '回风', kind: 'heal', adds: [{ id: 'expose', size: 'small' }] },
      { name: '第四招', kind: 'strike' },
      { kind: 'strike' },
    ],
  }, RANKS)
  assert.equal(pick.reason, '练过几年刀')
  assert.equal(pick.rank, '金丹中期')
  assert.deepEqual(pick.strong, ['body', 'grace'], 'two at most, of the four')
  assert.deepEqual(pick.weak, ['charm'], 'what stands out is not also weak')
  assert.deepEqual(pick.skills.map(skill => skill.name), ['劈山刀', '护身', '回风'], 'as many as the 档 knows, each name once')
  assert.equal(pick.skills[1].kind, 'strike', 'a kind only an author picks is not the model\'s')
  assert.ok(pick.skills[0].adds.every(add => add.id !== 'multi' && add.value === undefined), 'nor an add only an author picks, nor a number of its own')
  assert.equal(pick.skills[2].adds, undefined, 'only the first ones carry adds')
  assert.equal(cleanPick({ tier: 'peak', rank: '大罗金仙' }, RANKS).rank, undefined, 'a rank the card has not')
})

test('the dice give each 档 its points, a 长项 more often, a 短板 less, the same for the same seed', () => {
  for (const tier of TIERS) {
    const { points, most } = TIER_TABLE[tier]
    for (let seed = 0; seed < 60; seed++) {
      const plain = rollAttributes(cleanPick({ tier }), seed)
      assert.ok(total(plain) >= points[0] && total(plain) <= points[1], `${tier} ${JSON.stringify(plain)}`)
      assert.ok(Object.values(plain).every(value => value >= 10 && value <= most))
      const shaped = rollAttributes(cleanPick({ tier, strong: ['mind'], weak: ['body'] }), seed)
      assert.ok(shaped.body < 10 && shaped.body >= 7, 'weak, but not ruined')
      assert.ok(Object.values(shaped).every(value => value <= most))
    }
  }
  const pick = cleanPick({ tier: 'expert', strong: ['mind'] })
  assert.deepEqual(rollAttributes(pick, 'c:0'), rollAttributes(pick, 'c:0'))
  const rolls = new Set(Array.from({ length: 20 }, (_, i) => JSON.stringify(rollAttributes(pick, `c:${i}`))))
  assert.ok(rolls.size > 10, 'another try rolls otherwise')
  const minds = Array.from({ length: 200 }, (_, i) => rollAttributes(cleanPick({ tier: 'skilled', strong: ['mind'] }), i))
  const average = id => minds.reduce((sum, attributes) => sum + attributes[id], 0) / minds.length
  assert.ok(average('mind') > average('body') + 2, 'what stands out gets most of it')
})

test('the level a pick starts at: the rank it names, else its 档\'s, no higher than the ladder', () => {
  assert.equal(pickLevel(cleanPick({ tier: 'peak', rank: '金丹中期' }, RANKS), RANKS), 10)
  assert.equal(pickLevel(cleanPick({ tier: 'common', rank: '炼气' }, RANKS), RANKS), 1)
  assert.equal(pickLevel(cleanPick({ tier: 'expert' }), []), 6)
  assert.equal(pickLevel(cleanPick({ tier: 'legend' }), ['铜', '银']), 8, 'the top of a short ladder')
})

test('a card on its own opening starts as it did; a chat read from the player starts as they are', () => {
  const card = { level: 'full', ranks: RANKS, start: { skills: ['强击', '御剑'], things: [{ name: '丹药', count: 2 }] }, skills: { 御剑: 'sweep' }, attributes: { body: 12 } }
  const plain = startSheet(card)
  assert.equal(plain.level, 1)
  assert.equal(plain.own, undefined)
  assert.equal(plain.startPick, undefined)
  assert.equal(cleanRulebook(card).startBy, undefined, 'a card says nothing of it till it is set')
  assert.equal(cleanRulebook({ startBy: 'persona' }).startBy, 'persona')
  assert.equal(cleanRulebook({ startBy: 'anything' }).startBy, undefined)
  const pick = cleanPick({ tier: 'peak', reason: '剑修', rank: '金丹初期', strong: ['grace'], skills: [{ name: '御剑', kind: 'strike' }, { name: '万剑归宗', kind: 'sweep', adds: [{ id: 'expose', size: 'medium' }] }] }, RANKS)
  const sheet = startPickSheet(card, pick, { seed: 'chat', tries: 2 })
  assert.equal(sheet.level, 9)
  assert.deepEqual(sheet.skills, ['御剑', '万剑归宗'])
  assert.deepEqual(sheet.things, plain.things, 'what the card gives to carry is as it was')
  assert.deepEqual(sheet.own, { kinds: { 万剑归宗: 'sweep' }, adds: { 万剑归宗: [{ id: 'expose', size: 'medium' }] } }, 'a skill the card sets itself is the card\'s')
  assert.equal(sheet.startPick.tries, 2)
  assert.equal(sheet.startPick.tier, 'peak')
  assert.deepEqual(sheet.attributes, rollAttributes(pick, 'chat:2'))
  assert.deepEqual(startPickSheet(card, cleanPick({ tier: 'common' })).skills, ['强击', '御剑'], 'no skills said: the card\'s own')
})

test('the skills an opening gave fight as it said, and stay with the sheet as the story goes on', () => {
  const card = cleanRulebook({ level: 'full', start: { skills: ['御剑'] }, skills: { 御剑: 'sweep' } })
  const sheet = startPickSheet(card, cleanPick({ tier: 'expert', skills: [{ name: '御剑', kind: 'heal' }, { name: '寒霜掌', kind: 'poison' }] }))
  assert.equal(withOwn(card, startSheet(card)), card, 'none of its own: the card as it is')
  assert.deepEqual(withOwn(card, sheet).skills, { 寒霜掌: 'poison', 御剑: 'sweep' })
  const setup = encounterSetup(sheet, card, { foes: [{ name: '狼', count: 1, tier: 'normal' }] }, 'c', 'n')
  assert.deepEqual(setup.player.skills.map(skill => [skill.name, skill.kind]), [['御剑', 'sweep'], ['寒霜掌', 'poison']])
  const after = settleReply(applyOps(sheet, card, [{ op: 'use', name: 'nothing' }]).sheet, [{ kind: 'learn', name: '新招' }], { book: card })
  assert.deepEqual(after.own, sheet.own)
  assert.deepEqual(after.startPick, sheet.startPick)
  assert.deepEqual(sheetOf(card, after).own, sheet.own)
})

test('moving the story to another opening keeps what was gained since', () => {
  const card = cleanRulebook({ level: 'full', start: { skills: ['强击'] } })
  const was = startSheet(card)
  const now = startPickSheet(card, cleanPick({ tier: 'expert', skills: [{ name: '剑气', kind: 'strike' }] }))
  const later = { ...was, level: 3, attributes: { ...was.attributes, body: 12 }, skills: ['强击', '偷学的招'], experience: 40, things: [{ name: '剑', count: 1 }] }
  const moved = rebased(later, was, now)
  assert.equal(moved.level, now.level + 2)
  assert.equal(moved.attributes.body, Math.min(20, now.attributes.body + 2))
  assert.deepEqual(moved.skills, ['剑气', '偷学的招'])
  assert.equal(moved.experience, 40)
  assert.deepEqual(moved.things, later.things)
  assert.deepEqual(moved.own, now.own)
  const back = rebased(moved, now, was)
  assert.equal(back.level, 3)
  assert.deepEqual(back.skills, ['强击', '偷学的招'])
  assert.equal(back.own, undefined)
  assert.equal(back.startPick, undefined)
})

test('the helper is asked with the player\'s own words, the card and its ladder; what it answers is read through', () => {
  const card = { description: '修仙界', book: { entries: [{ comment: '境界', content: '炼气筑基金丹' }] } }
  const asked = startRequest(card, { name: '沈剑', description: '{{user}}是金丹剑修' }, cleanRulebook({ ranks: RANKS, start: { skills: ['强击'] }, words: { mind: '神识' } }))
  const text = asked.messages[0].content
  for (const part of ['沈剑', '金丹剑修', '修仙界', '炼气、筑基、金丹、元婴', 'legend', 'mind（神识）', '强击']) assert.ok(text.includes(part), part)
  assert.match(startRequest(card, { name: '', description: '' }, cleanRulebook({})).messages[0].content, /按角色卡里对玩家/)
  assert.doesNotMatch(startRequest(card, { name: '', description: '' }, cleanRulebook({})).messages[0].content, /"rank"/, 'no ladder, no rank asked for')
  assert.equal(parseStart('<think>{"tier":"legend"}</think>好的：{"tier":"expert","strong":["grace"]}', RANKS).tier, 'expert')
  assert.equal(parseStart('不知道'), null)
  assert.equal(parseStart('{"tier": broken'), null)
})

// ─── the chat's own opening, over the server ───

async function tavern(t, replies) {
  const sent = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    sent.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: replies.shift() ?? '……' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-opening-'))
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
  const call = async (pathname, body, method = body === undefined ? 'GET' : 'POST') => {
    const res = await fetch(base + pathname, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await res.text()
    try {
      return { status: res.status, body: JSON.parse(text) }
    } catch {
      return { status: res.status, body: text }
    }
  }
  const provider = (await call('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'x', models: ['writer'] })).body
  await call('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const file = Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '青云宗', description: '一个修仙门派', first_mes: '山门前云雾缭绕。' } })).toString('base64')
  const card = (await call('/api/cards/import', { filename: 'c.json', data: file })).body
  return { call, card, sent }
}

test('a chat\'s opening is read from the player, rolled again, moved under the turns since, and given back to the card', async t => {
  const answer = JSON.stringify({ tier: 'peak', reason: '金丹剑修，同辈第一', rank: '金丹中期', strong: ['grace'], weak: ['charm'], skills: [{ name: '青冥剑诀', kind: 'strike', adds: [{ id: 'expose', size: 'medium' }] }, { name: '御风', kind: 'sweep' }] })
  const { call, card, sent } = await tavern(t, [answer, '你走进山门。'])
  await call(`/api/cards/${card.id}/game`, { level: 'full', ranks: RANKS, startBy: 'persona', start: { skills: ['强击'] } }, 'PUT')
  const persona = (await call('/api/personas', { name: '沈剑', description: '{{user}}是金丹中期的剑修，同辈第一，不善言辞' })).body
  await call(`/api/personas/${persona.item?.id ?? persona.id}/default`, {})
  const chat = (await call('/api/chats', { cardId: card.id })).body
  assert.equal((await call(`/api/chats/${chat.id}/game/start`, { action: 'roll' })).status, 409, 'nothing to roll again yet')
  assert.equal((await call(`/api/chats/${chat.id}/game/start`, { action: 'fly' })).status, 400)

  const read = await call(`/api/chats/${chat.id}/game/start`, { action: 'read' })
  assert.equal(read.status, 200)
  const first = read.body.path[0].game
  assert.equal(first.level, 10)
  assert.equal(first.startPick.tier, 'peak')
  assert.deepEqual(first.skills, ['青冥剑诀', '御风'])
  assert.deepEqual(first.own.kinds, { 青冥剑诀: 'strike', 御风: 'sweep' })
  assert.ok(first.attributes.charm < 10)
  assert.match(JSON.stringify(sent[0].messages), /不善言辞/, 'it reads the player')
  assert.match(JSON.stringify(sent[0].messages), /一个修仙门派/, 'and the card')

  const again = (await call(`/api/chats/${chat.id}/game/start`, { action: 'roll' })).body.path[0].game
  assert.equal(again.startPick.tries, 1)
  assert.equal(again.level, 10)
  assert.equal(sent.length, 1, 'rolling again asks no model')
  assert.equal(total(again.attributes) - total(first.attributes) <= 4 && total(again.attributes) - total(first.attributes) >= -4, true)

  // A turn on it: the reply starts from the chat's opening, and goes back with it to the card's.
  const turn = await call(`/api/chats/${chat.id}/turn`, { parentId: 'root', input: '拜见掌门' })
  assert.match(String(turn.body), /"type":"done"/)
  const played = (await call(`/api/chats/${chat.id}`)).body
  assert.equal(played.path.at(-1).game.level, 10)
  const back = (await call(`/api/chats/${chat.id}/game/start`, { action: 'card' })).body
  assert.equal(back.path[0].game, undefined)
  assert.equal(back.path.at(-1).game.level, 1)
  assert.deepEqual(back.path.at(-1).game.skills, ['强击'])
  assert.equal(back.path.at(-1).game.own, undefined)
})

test('改开局: those who came with the player at the start move to the new start\'s level, gains kept; one who joined later stays', async () => {
  const { rebased } = await import('../web/shared/game/start.js')
  const attributes = { body: 10, grace: 10, mind: 10, charm: 10 }
  const was = { level: 15, attributes, skills: [], party: [{ name: '苏挽霜', level: 15 }] }
  const now = { level: 1, attributes, skills: [], party: [{ name: '苏挽霜', level: 1 }] }
  const game = { level: 16, attributes, skills: [], party: [{ name: '苏挽霜', level: 17 }, { name: '路人', level: 9 }] }
  const after = rebased(game, was, now)
  assert.equal(after.level, 2)
  assert.deepEqual(after.party.map(member => [member.name, member.level]), [['苏挽霜', 3], ['路人', 9]])
})
