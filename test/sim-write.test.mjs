// 创作向导的经营内容 (docs/2026-12-15_模拟经营重设计 第 8 节): which parts a card has, each written in a request of its own
// after the plan and cleaned into its book, kept when the plan is revised, edited on the plan page; a new card from one
// of the player's; 模拟检查, and what points at nobody; CicaTavern.simAct; and the kit's own example.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { createForge } from '../server/forge/index.mjs'
import { cardMaterial, cardSource } from '../server/forge/novel.mjs'
import { cleanCardOptions, keepSimParts, optionLines, reviseRequest, withCardOptions, normalizePlan } from '../server/forge/prompts.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { cleanSimParts, debtOf, readSimBatch, scaleFrom, simBatchRequest, simBatches } from '../server/sim-write.mjs'
import { createStore } from '../server/store.mjs'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { playGame, simProblems, tally, trialBook, trialGames } from '../web/shared/sim/trial.js'

const PEOPLE = {
  start: ['阿渡'],
  factions: [{ name: '船帮', members: ['老橹', '阿渡'], likes: ['茶'], rivals: ['税吏'] }, { name: '税吏', members: ['周簿'], rivals: ['船帮'] }],
  recruit: { token: '招工帖' },
  recruits: [{ name: '老橹', star: 4, lean: 'arms', canJoin: true }, { name: '半仙', star: 3, lean: 'wits' }, { names: ['小五', '石榴'], star: 1, role: '跑堂', lean: 'host' }, { name: '何三', star: 2, lean: 'arms', foe: '水匪' }],
  slots: [{ id: 'gate', name: '门口', kind: 'guard', unlocked: true }, { id: 'x', name: '又一间茶座', kind: 'service' }],
}
const event = (id, more = {}) => ({ id, title: `事件${id}`, text: '……', options: [{ label: '答应', win: [{ id: 'flag', name: `标记${id}` }] }, { label: '不答应', win: [] }], ...more })
const EVENTS = [event('a'), event('b', { who: '老橹' }), event('c', { kind: 'crisis' })]
const MORE = [event('a'), event('d', { when: { flags: ['标记a'] } })]
const ENDINGS = { length: 56, debt: { name: '赎回铺子', to: '当铺', size: 'medium', due: 49 }, endings: [{ id: 'kept', name: '铺子还在', when: { debt: 'paid' }, text: '茶还是热的。' }, { id: 'lost', name: '换了招牌', kind: 'bad', when: { debt: 'owed', minDay: 49 }, text: '招牌摘了。' }, { id: 'two', name: '两碗茶', kind: 'bond', who: '阿渡', text: '两碗茶。' }] }
const SIM = { archetype: 'estate', words: { venue: '渡口茶铺', money: '文' }, usual_price: 11, slots: [{ id: 'hall', name: '茶座', kind: 'service' }, { id: 'stove', name: '灶间', kind: 'craft' }, { id: 'yard', name: '后院', kind: 'grow' }], catalog: [{ id: 'leaf', name: '粗茶叶', kind: 'crop', tags: ['茶'] }, { id: 'tea', name: '热茶', kind: 'product', from: 'leaf', tags: ['茶'] }] }
const PLAN = {
  name: '渡口', summary: '渡口边的一间茶铺。', user_role: { identity: '接手茶铺的人' },
  world: { kind: '架空', overview: '大河边的渡口', places: [{ name: '渡口', description: '船来船往' }], factions: [{ name: '船帮', description: '跑船的人', members: ['老橹'] }] },
  characters: [{ name: '阿渡', kind: 'core', identity: '茶铺的伙计' }, { name: '老橹', kind: 'core', identity: '船帮的老人' }],
  tracking: { enabled: true, variables: [{ path: '阿渡.好感', label: '好感', type: 'number', initial: '10', range: '0~100' }] },
  greetings: [{ title: '开张', scene: '清早', situation: '第一天' }], sim: SIM,
}
const OPTIONS = { play: ['sim'], simParts: ['staff', 'events', 'factions', 'endings'], format: 'mvu-ui' }
const answer = value => `好的。\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\``

test('the parts of a venue: on by default, 收服进店 only with fights; a draft from before them has none; the guide asks after those picked', () => {
  assert.deepEqual(cleanSimParts(undefined), ['staff', 'events', 'factions', 'endings'])
  assert.deepEqual(cleanSimParts(['tame', 'events', 'x'], false), ['events'])
  assert.deepEqual(cleanSimParts(['tame', 'events'], true), ['events', 'tame'])
  assert.deepEqual(simBatches(['staff', 'events', 'factions', 'endings']), ['people', 'events', 'events-more', 'endings'])
  assert.deepEqual(simBatches(['events']), ['events', 'events-more'])
  assert.deepEqual(cleanCardOptions({ play: ['sim'] }).simParts, [])
  assert.equal('simParts' in cleanCardOptions({ play: ['bond'], simParts: ['events'] }), false)
  const talk = optionLines(OPTIONS).talk.join('\n')
  assert.match(talk, /伙计从哪来/)
  assert.doesNotMatch(talk, /战斗里收服的人/)
  assert.match(optionLines({ play: ['sim', 'battle'], simParts: ['tame'] }).talk.join('\n'), /战斗里收服的人/)
  assert.doesNotMatch(optionLines({ play: ['sim'], simParts: [] }).talk.join('\n'), /伙计从哪来/)
  // 收服进店 turns 收服 on in the card's rules.
  const tamed = withCardOptions(normalizePlan({ ...PLAN, game: {} }), { play: ['sim', 'battle'], simParts: ['staff', 'tame'] })
  assert.equal(tamed.game.tame, true)
  assert.equal(withCardOptions(normalizePlan({ ...PLAN, game: {} }), { play: ['sim', 'battle'], simParts: ['staff'] }).game.tame, undefined)
})

test('one price from the planner makes the money’s scale; a debt is as heavy as the card says of what there is to earn', () => {
  assert.equal(scaleFrom(11), 0.1)
  assert.equal(scaleFrom(100), 0)
  assert.equal(scaleFrom('x'), 0)
  assert.equal(scaleFrom(1_000_000), 20)
  const plan = withCardOptions(normalizePlan(PLAN), OPTIONS)
  assert.equal(plan.sim.moneyScale, 0.1)
  const book = cleanSimBook({ ...SIM, level: 'on', endings: ENDINGS.endings })
  const [light, heavy] = [debtOf(book, { size: 'small', due: 49 }), debtOf(book, { size: 'large', due: 49 })]
  assert.ok(light >= 200 && heavy > light * 2, `${light}, ${heavy}`)
})

test('each batch is told what the ones before named, and is cleaned into the book; who is of a side is not also of the house', () => {
  const plan = withCardOptions(normalizePlan(PLAN), OPTIONS)
  assert.deepEqual(plan.sim.cast.map(one => one.name), ['阿渡', '老橹'], 'all the core cast to begin with')
  const asked = simBatchRequest('people', { book: plan.sim, material: '渡口', parts: OPTIONS.simParts }).messages[0].content
  assert.match(asked, /hall=茶座（service）/)
  assert.match(asked, /"factions"/)
  assert.doesNotMatch(asked, /"foe"/)
  assert.match(simBatchRequest('people', { book: plan.sim, parts: ['staff', 'tame'], foes: ['水匪'] }).messages[0].content, /这些敌人（水匪）/)
  const people = readSimBatch('people', answer(PEOPLE), plan.sim)
  assert.deepEqual(people.cast.map(one => one.name), ['阿渡'])
  assert.deepEqual(people.factions.map(side => side.members), [['老橹'], ['周簿']], 'one of the house is no guest')
  assert.deepEqual(people.slots.map(slot => slot.id), ['hall', 'stove', 'yard', 'gate'], 'only 护院、打探、练功 are added')
  assert.equal(people.recruit.token, '招工帖')
  const first = readSimBatch('events', answer(EVENTS), people)
  assert.deepEqual(first.events.map(one => one.id), ['a', 'b', 'c'])
  const second = simBatchRequest('events-more', { book: first }).messages[0].content
  assert.match(second, /事件会留下的标记：标记a、标记b、标记c/)
  const all = readSimBatch('events-more', answer({ events: MORE }), first)
  assert.deepEqual(all.events.map(one => one.id), ['a', 'b', 'c', 'd'], 'added to what there is, none twice')
  assert.deepEqual(readSimBatch('events', answer(EVENTS), all).events.map(one => one.id), ['a', 'b', 'c'], 'written again, in its place')
  const done = readSimBatch('endings', answer(ENDINGS), all)
  assert.deepEqual(done.endings.map(one => one.id), ['kept', 'lost', 'two'])
  assert.ok(done.debt.total >= 200 && done.debt.due === 49)
  assert.match(simBatchRequest('endings', { book: all }).messages[0].content, /人：阿渡、老橹、半仙、周簿/)
  // Nothing to keep is nothing written.
  for (const batch of ['people', 'events', 'endings']) for (const text of ['抱歉', '{}', '[]']) assert.equal(readSimBatch(batch, text, plan.sim), null, `${batch} ${text}`)
})

test('a revision keeps the people, events and endings, which it is not shown; the venue itself is the revision’s', () => {
  const before = withCardOptions(normalizePlan(PLAN), OPTIONS)
  before.sim = readSimBatch('endings', answer(ENDINGS), readSimBatch('events', answer(EVENTS), readSimBatch('people', answer(PEOPLE), before.sim)))
  const sent = reviseRequest([{ user: { text: '做茶铺' }, assistant: { reply: '好' } }], before, { text: '改成河边' }).messages[0].content
  assert.doesNotMatch(sent, /事件a|铺子还在|半仙/)
  assert.match(sent, /茶座/)
  const revised = withCardOptions(normalizePlan({ ...PLAN, sim: { ...SIM, words: { venue: '河边茶铺', money: '文' } } }), OPTIONS)
  const kept = keepSimParts(revised, before.sim)
  assert.equal(kept.sim.words.venue, '河边茶铺')
  assert.deepEqual([kept.sim.events.length, kept.sim.endings.length, kept.sim.recruits.length], [3, 3, 5])
  assert.ok(kept.sim.slots.some(slot => slot.kind === 'guard'))
  assert.deepEqual(kept.sim.cast.map(one => one.name), ['阿渡'])
  // Going through the picks again puts nobody back in the house.
  assert.deepEqual(withCardOptions(kept, OPTIONS).sim.cast.map(one => one.name), ['阿渡'])
})

test('模拟检查: games to their endings, the same each time; what nobody reaches and what points at nobody is said', () => {
  const book = cleanSimBook({ ...readSimBatch('endings', answer(ENDINGS), readSimBatch('events', answer(EVENTS), readSimBatch('people', answer(PEOPLE), withCardOptions(normalizePlan(PLAN), OPTIONS).sim))), endings: [...ENDINGS.endings, { id: 'never', name: '谁也到不了', when: { flags: ['没人会留下的'] } }] })
  const games = [...trialGames(book, 20)]
  assert.deepEqual(games, [...trialGames(book, 20)])
  const result = tally(book, games)
  assert.equal(result.runs, 20)
  assert.ok(result.never.includes('never'))
  assert.equal(result.endings.filter(one => one.kind !== 'bond').reduce((sum, one) => sum + one.count, 0), 20, 'every game has an ending')
  assert.deepEqual(simProblems(book), [{ in: 'ending', id: 'never', title: '谁也到不了', kind: 'flag', name: '没人会留下的' }])
  const wrong = cleanSimBook({ ...book, events: [event('z', { who: '路人', options: [{ label: '甲', win: [{ id: 'rep', faction: '没有这家', size: 'small' }, { id: 'ending', ending: 'nope' }] }, { label: '乙', win: [{ id: 'bond', who: '谁', size: 'small' }], when: { rep: { 船帮: '>=没这档' } } }] })] })
  assert.deepEqual(simProblems(wrong).filter(one => one.in === 'event').map(one => `${one.kind}:${one.name}`).sort(), ['ending:nope', 'faction:没有这家', 'tier:没这档', 'who:谁', 'who:路人'])
  // A card with no endings is followed for eight weeks.
  const plain = playGame(trialBook({ level: 'on', cast: [{ name: '甲' }] }), 1)
  assert.equal(plain.ending, '')
  assert.ok(plain.day >= 56)
})

test('以一张已有的卡为底: its worldbook, its people, its opening and its variables, without what only runs it', () => {
  const card = normalizeCard({ spec: 'chara_card_v2', data: {
    name: '江湖录', description: '一个江湖。', first_mes: '雪停了。',
    character_book: { entries: [
      { keys: ['秦三娘'], content: '镖头，使枪。', comment: '秦三娘', enabled: true },
      { keys: ['古道'], content: '古道上只有一家客栈。', comment: '地点：古道客栈', enabled: true },
      { keys: [], content: '<% if (x) %>', comment: '分阶段', enabled: true },
      { keys: [], content: '银两: 10', comment: '[InitVar]初始', enabled: false },
    ] },
  } })
  card.media = { ...card.media, roster: [{ name: '秦三娘' }] }
  const source = cardSource(card, { 主角: { 银两: 10 } })
  assert.deepEqual(source.entries.map(entry => [entry.type, entry.name]), [['人物', '秦三娘'], ['地点', '古道客栈']])
  assert.match(source.digest, /一个江湖。[\s\S]*雪停了。[\s\S]*"银两":10/)
  assert.match(cardMaterial(source), /^这是一份「小说资料」，整理自角色卡《江湖录》/)
})

test('the kit’s own example is all kept, and nothing in it points at nobody', async () => {
  const text = await readFile(new URL('../creator-kit/tutorial/04a-模拟经营.md', import.meta.url), 'utf8')
  const raw = JSON.parse(/```json\r?\n([\s\S]*?)\r?\n```/.exec(text)[1])
  const book = cleanSimBook(raw)
  for (const key of ['slots', 'catalog', 'cast', 'factions', 'endings']) assert.equal(book[key].length, raw[key].length, key)
  assert.equal(book.recruits.length, 6)
  assert.deepEqual([book.events.length, book.moods.length], [1, 1])
  assert.deepEqual([book.length, book.debt, book.goals.seasons, book.moneyScale], [56, raw.debt, raw.goals.seasons, 0.1])
  assert.deepEqual(simProblems(book), [])
  const result = tally(book, [...trialGames(book, 30)])
  assert.ok(result.endings.filter(ending => ending.count).length >= 2, JSON.stringify(result.endings))
})

// ─── through the forge ────────────────────────────────────────────────────

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))

test('through the forge: the plan, then its venue batch by batch; one that fails leaves the plan; written again by itself; edited; saved with the card', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-write-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  let broken = true
  const asked = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const said = textOf(JSON.parse(body).messages.at(-1).content)
    const kind = /写这家店周围的人/.test(said) ? 'people' : /这是第二批/.test(said) ? 'more' : /写店里会遇上的事/.test(said) ? 'events' : /写这一局会怎样收场/.test(said) ? 'endings' : /写出创作方案/.test(said) ? 'plan' : 'talk'
    asked.push(kind)
    const reply = { people: answer(PEOPLE), events: answer(EVENTS), more: broken ? '写不出来。' : answer(MORE), endings: answer(ENDINGS), plan: `<plan>${JSON.stringify(PLAN)}</plan>`, talk: '<reply>想开在哪？</reply><questions>[]</questions>' }[kind]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const forge = createForge(store)
  const settled = async id => {
    for (let i = 0; i < 400; i++) {
      const draft = await forge.get(id)
      if (!draft.job) return draft
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    throw new Error('still going')
  }
  const { id } = await forge.create({ text: '做一间渡口茶铺', options: OPTIONS })
  await settled(id)
  await forge.plan(id)
  const planned = await settled(id)
  assert.deepEqual(asked, ['talk', 'plan', 'people', 'events', 'more'])
  assert.equal(planned.error, null, 'the plan is there')
  assert.match(planned.simError, /读不出来/)
  assert.deepEqual([planned.plan.sim.events.length, planned.plan.sim.recruits.length, planned.plan.sim.endings], [3, 5, undefined])

  broken = false
  await forge.writeSim(id, { batch: 'events-more' })
  assert.equal((await settled(id)).plan.sim.events.length, 4)
  await forge.writeSim(id, { batch: 'endings', note: '要有一个和阿渡的' })
  const whole = await settled(id)
  assert.equal(whole.simError, null)
  assert.equal(whole.plan.sim.endings.length, 3)
  assert.equal(whole.plan.sim.goals.seasons.length, 4)
  await assert.rejects(forge.writeSim(id, { batch: 'x' }), /没有这一批/)

  const edited = await forge.update(id, { sim: { ...whole.plan.sim, endings: whole.plan.sim.endings.slice(0, 2) } })
  assert.equal(edited.plan.sim.endings.length, 2)
  assert.equal((await forge.get(id)).plan.sim.endings.length, 2)

  // A new one from a card that is here: that card is as it was.
  const base = normalizeCard({ spec: 'chara_card_v2', data: { name: '江湖录', description: '一个江湖。', first_mes: '雪停了。', character_book: { entries: [{ keys: ['秦三娘'], content: '镖头。', comment: '秦三娘' }] } } })
  await store.saveCard(base)
  const was = JSON.stringify(await store.getCard(base.id))
  const derived = await forge.create({ source: { cardId: base.id }, options: OPTIONS })
  const talked = await settled(derived.id)
  assert.deepEqual([talked.source.from, talked.source.name, talked.source.count], ['card', '江湖录', 1])
  assert.match(talked.rounds[0].user.text, /以《江湖录》这张卡为底/)
  assert.equal(JSON.stringify(await store.getCard(base.id)), was)
  await assert.rejects(forge.create({ source: { cardId: 'nobody' } }), /找不到这张角色卡/)
})

test('a tier the card does not have is one no side is in: an ending or an event that asks for it does not come about', () => {
  const book = cleanSimBook({ level: 'on', factions: [{ id: 'a', name: '船帮' }], endings: [{ id: 'x', name: '烧了', kind: 'bad', when: { rep: { 船帮: '<=没这档' } } }] })
  const games = [...trialGames(book, 4)]
  assert.ok(games.every(game => game.ending !== 'x'), JSON.stringify(games.map(game => game.ending)))
})

test('someone the card is about whom the answer left out of the venue is still to be met: taken on, not lost', () => {
  const book = cleanSimBook({ ...SIM, level: 'on', cast: [{ name: '阿渡' }, { name: '老橹' }, { name: '沈船娘' }] })
  const next = readSimBatch('people', answer(PEOPLE), book)
  assert.deepEqual(next.cast.map(one => one.name), ['阿渡'])
  const found = next.recruits.find(one => one.name === '沈船娘')
  assert.equal(found?.star, 3)
  assert.equal(found.canJoin, true)
  assert.equal(next.recruits.filter(one => one.name === '老橹').length, 1)
  assert.match(simBatchRequest('people', { book }).messages[0].content, /阿渡、老橹、沈船娘，都是要紧的人，一个都不能漏/)
})

test('people keeps every existing place and adds only what fits', () => {
  const slots = Array.from({ length: 14 }, (_, i) => ({ id: 'plot' + i, kind: i ? 'grow' : 'service', name: '园' + i }))
  for (const n of [12, 14]) {
    const next = readSimBatch('people', answer({ ...PEOPLE, slots: [{ kind: 'guard', name: '门', id: 'gate' }] }), { ...SIM, slots: slots.slice(0, n) })
    assert.deepEqual(next.slots.map(one => one.id), [...slots.slice(0, n).map(one => one.id), ...(n < 14 ? ['gate'] : [])])
  }
})
