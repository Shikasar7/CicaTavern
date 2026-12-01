// 穿书 (server/forge/crossbook.mjs): a card made from several novels, the player crossing between their worlds. Each
// book goes in at a detail of its own; its 梗概 only while the player is in it.
import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import { TIER_RULES, bookList, cleanBookName, crossbookEntries, crossbookMaterial, loadBooks, mergedSource, needsShorter, openingBook, readShorter, shorterRequest, sourceSummary, summaryTotals, tierDigest, tierEntries, tierStats, trimTo } from '../server/forge/crossbook.mjs'
import { cleanCardOptions, discussRequest, normalizePlan, optionLines, planRequest, withCardOptions } from '../server/forge/prompts.mjs'
import { sourceBlock } from '../server/forge/source.mjs'
import { cardJson, newCard } from '../server/forge/write.mjs'
import { novelBook } from '../server/forge/novel.mjs'
import { carriedCounts, crossbookTotals } from '../web/shared/crossbook.js'
import { initTemplates, renderTemplate } from '../server/template.mjs'

before(() => initTemplates())

const people = (book, n, parts = i => n - i) => Array.from({ length: n }, (_, i) => ({ type: '人物', name: `${book}人${i}`, aliases: [], content: `${book}的第 ${i} 个人。${'他做过很多事。'.repeat(60)}`, parts: parts(i) }))

const RAIN = {
  name: '雨宿',
  digest: `## 世界\n多雨的港城。\n## 主线\n${'她在雨夜来，又在晴天走。'.repeat(400)}`,
  entries: [
    { type: '人物', name: '林小雨', aliases: ['小雨'], content: '只在雨夜出现的女孩，怕晴天。', parts: 99 },
    { type: '地点', name: '晴空便利店', aliases: ['便利店'], content: '街角那家，二十四小时开着。', parts: 5 },
    { type: '物品', name: '伞', aliases: [], content: '一把透明的伞。', parts: 1 },
    ...people('雨', 30),
    ...Array.from({ length: 30 }, (_, i) => ({ type: '事件', name: `雨事${i}`, aliases: [], content: `第 ${i} 件事。`, parts: 1 })),
  ],
}
const SWORD = {
  name: '雁回关',
  digest: '## 世界\n边关武侠，雁回关下。',
  entries: [
    { type: '人物', name: '沈照', aliases: ['沈校尉'], content: '雁回关的校尉，左手使刀。', parts: 7 },
    { type: '势力', name: '镇北军', aliases: [], content: '守关的军队。', parts: 3 },
  ],
}

test('a detail keeps a book\'s entries that matter most, each cut at a sentence; full keeps all as they are', () => {
  const lean = tierEntries(RAIN.entries, 'lean')
  // 人物: 20 at most, the ones noted most; no 事件; 物品 3 at most.
  assert.equal(lean.filter(entry => entry.type === '人物').length, TIER_RULES.lean.most.人物)
  assert.equal(lean.filter(entry => entry.type === '事件').length, 0)
  assert.ok(lean.some(entry => entry.name === '林小雨'), 'the one noted most is kept')
  assert.ok(!lean.some(entry => entry.name === '雨人29'), 'the one noted least is not')
  assert.ok(lean.every(entry => entry.content.length <= TIER_RULES.lean.each))
  // In the book's order still.
  assert.deepEqual(lean.slice(0, 2).map(entry => entry.name), ['林小雨', '晴空便利店'])
  const standard = tierEntries(RAIN.entries, 'standard')
  assert.equal(standard.filter(entry => entry.type === '事件').length, 20)
  assert.equal(standard.filter(entry => entry.type === '人物').length, 31)
  assert.deepEqual(tierEntries(RAIN.entries, 'full'), RAIN.entries)
  assert.notEqual(tierEntries(RAIN.entries, 'full')[0], RAIN.entries[0], 'copies, not the book\'s own')
  // A book from a worldbook keeps no counts: the longest are taken as the ones that matter.
  const flat = Array.from({ length: 25 }, (_, i) => ({ type: '人物', name: `平${i}`, aliases: [], content: '字'.repeat(10 + i), parts: 1 }))
  assert.deepEqual(tierEntries(flat, 'lean').map(entry => entry.name), flat.slice(5).map(entry => entry.name))
  assert.equal(trimTo('一句。两句。三句很长很长。', 8), '一句。两句。')
  assert.equal(trimTo('没有句号的一段很长的话', 6), '没有句号的…')
  assert.equal(trimTo('短', 0), '短')
})

test('a 梗概 at a detail: the shorter one written for it, else cut at a paragraph; what each detail comes to', () => {
  assert.ok(needsShorter(RAIN, 'lean') && needsShorter(RAIN, 'standard') && !needsShorter(RAIN, 'full'))
  assert.ok(!needsShorter(SWORD, 'lean'), 'short enough as it is')
  const cut = tierDigest(RAIN, 'lean')
  assert.ok(cut.length <= TIER_RULES.lean.digest && cut.startsWith('## 世界'))
  const written = { ...RAIN, digests: { lean: '短的梗概。' } }
  assert.equal(tierDigest(written, 'lean'), '短的梗概。')
  assert.ok(!needsShorter(written, 'lean'))
  assert.equal(tierDigest(RAIN, 'full'), RAIN.digest.trim())
  const stats = tierStats(RAIN)
  // Not written shorter yet: counted at what the detail allows.
  assert.equal(stats.lean.digestChars, TIER_RULES.lean.digest)
  assert.ok(stats.lean.entries < stats.standard.entries && stats.standard.entries < stats.full.entries)
  assert.ok(stats.lean.entryTokens < stats.standard.entryTokens && stats.standard.entryTokens < stats.full.entryTokens)
  assert.equal(stats.full.entries, RAIN.entries.length)
  // The request that writes it shorter, and its answer read back.
  const request = shorterRequest(RAIN, 1500)
  assert.match(request.messages[0].content, /写短到 1500 字以内/)
  assert.equal(readShorter('```\n短了。\n```', 1500), '短了。')
})

test('the totals: every turn the list and the longest 梗概; a turn about that and a few entries; the card all of them', () => {
  const summary = sourceSummary([{ ...RAIN, bookId: 'a', tier: 'full' }, { ...SWORD, bookId: 'b', tier: 'lean' }])
  assert.equal(summary.from, 'crossbook')
  assert.equal(summary.name, '《雨宿》《雁回关》')
  assert.deepEqual(summary.books.map(book => [book.name, book.tier, book.count]), [['雨宿', 'full', RAIN.entries.length], ['雁回关', 'lean', 2]])
  const full = summaryTotals(summary)
  assert.equal(full.entries, RAIN.entries.length + 2)
  assert.equal(full.constantTokens, summary.listTokens + summary.books[0].tiers.full.digestTokens)
  assert.ok(full.typicalTokens > full.constantTokens && full.mostTokens > full.typicalTokens)
  const lean = crossbookTotals(summary.books.map(book => ({ ...book, tier: 'lean' })), summary.listTokens)
  assert.ok(lean.constantTokens < full.constantTokens && lean.entryTokens < full.entryTokens)
  assert.equal(crossbookTotals([]).entries, 0)
})

const PLAN = {
  name: '穿书客',
  summary: '在雨宿和雁回关之间穿越。',
  user_role: { identity: '穿书的人' },
  world: { kind: '架空', overview: '两本书', rules: ['靠一把伞穿越'], places: [], factions: [], history: [] },
  characters: [{ name: '林小雨', kind: 'core', aliases: ['小雨'], gender: '女', identity: '雨女', relationship: '第一个遇见的人', personality: { base: '孤独', main: ['温柔'] } }],
  style: { perspective: '第二人称', tone: '轻快', mood: '奇幻' },
  greetings: [{ title: '雨夜', start: '凌晨两点', scene: '便利店', situation: '你醒在便利店里', length: 300 }],
  tracking: { enabled: true, variables: [{ path: '主角.当前世界', label: '所在', type: 'string', initial: '雁回关', range: '', check: '穿越时改', show: 'text' }] },
}

test('the options carry the books; the plan has the variable that says which book, its first value one of them', () => {
  const options = cleanCardOptions({ format: 'text', crossbook: ['雨宿', '雁回关', ''] })
  assert.deepEqual(options.crossbook, ['雨宿', '雁回关'])
  assert.equal(options.format, 'mvu-ui', 'which book is a variable: a text card has some all the same')
  assert.equal(cleanCardOptions({ format: 'text' }).format, 'text')
  assert.equal(cleanCardOptions({}).crossbook, undefined)
  const lines = optionLines(options)
  assert.ok(lines.talk.some(line => /穿书卡.*《雨宿》《雁回关》/.test(line)))
  assert.ok(lines.plan.some(line => /path 写 主角\.当前世界/.test(line)))
  const plan = withCardOptions(normalizePlan(PLAN), options)
  const world = plan.tracking.variables.find(v => v.path === '主角.当前世界')
  assert.deepEqual([world.type, world.initial, world.show, plan.tracking.enabled], ['string', '雁回关', 'badge', true], 'the planner\'s pick of where to start is kept')
  assert.match(world.check, /雨宿、雁回关/)
  const elsewhere = withCardOptions(normalizePlan({ ...PLAN, tracking: { enabled: false, variables: [] } }), options)
  assert.equal(elsewhere.tracking.variables[0].initial, '雨宿', 'none written: the first book')
  assert.ok(elsewhere.tracking.enabled)
  assert.equal(withCardOptions(normalizePlan(PLAN), { format: 'mvu-ui' }).tracking.variables[0].label, '所在', 'not a 穿书 card: as the planner wrote it')
})

test('the guide reads each book\'s 梗概 and 名录 and the 穿书 rules, not the one-novel ones', () => {
  const material = crossbookMaterial(RAIN, 6000)
  assert.ok(material.length <= 6000)
  assert.match(material, /穿书卡的几本书之一/)
  assert.match(material, /# 名录\n【人物】/)
  const references = [{ id: 'r1', kind: 'novel', name: '雨宿', text: material, chars: material.length, total: material.length }]
  const rounds = [{ user: { text: '想做穿书卡', picks: [] }, assistant: null }]
  const crossing = discussRequest(rounds, { items: [] }, { talk: 'zh', card: 'zh' }, { options: { crossbook: ['雨宿', '雁回关'] }, references })
  assert.match(crossing.system, /这张卡是穿书卡/)
  assert.doesNotMatch(crossing.system, /这张卡照这部小说做/)
  const one = discussRequest(rounds, { items: [] }, { talk: 'zh', card: 'zh' }, { options: {}, references })
  assert.match(one.system, /这张卡照这部小说做/)
  const plan = planRequest(rounds, { items: [] }, { card: 'zh' }, { options: { crossbook: ['雨宿', '雁回关'] }, references })
  assert.match(plan.system, /在这几本书之间穿越的穿书卡/)
  // The writer is told which book an entry of the books is from.
  const merged = mergedSource({ books: [RAIN, SWORD] })
  assert.equal(merged.entries.length, RAIN.entries.length + SWORD.entries.length)
  assert.match(sourceBlock(merged, [{ name: 'x', owner: '沈照', type: '角色' }]), /<entry type="人物" name="沈照" book="雁回关">/)
})

test('saved, the card has the list, each 梗概 only while the player is in that book, and the books\' entries at their detail', () => {
  const options = cleanCardOptions({ format: 'mvu-ui', crossbook: ['雨宿', '雁回关'] })
  const plan = withCardOptions(normalizePlan(PLAN), options)
  const card = newCard(plan)
  for (const entry of card.entries) entry.content ||= '写好了。'
  card.greetings[0].text = '雨下了一夜。'
  const books = [{ ...RAIN, tier: 'lean', digests: { lean: '雨宿的短梗概。' } }, { ...SWORD, tier: 'full' }]
  const source = { ...mergedSource({ books }), books }
  const own = cardJson(plan, card).data.character_book.entries
  const whole = cardJson(plan, card, { source }).data.character_book.entries
  const added = whole.slice(own.length)
  assert.deepEqual(whole.slice(0, own.length), own, 'the card\'s own entries are as they were')
  assert.deepEqual(whole.map(entry => entry.id), whole.map((_, i) => i))
  const [list, rain, sword] = added
  assert.deepEqual([list.comment, list.constant, list.position], ['书目', true, 'before_char'])
  assert.match(list.content, /- 《雨宿》：/)
  assert.match(list.content, /- 《雁回关》：/)
  assert.deepEqual([rain.comment, rain.constant, sword.comment], ['《雨宿》梗概', true, '《雁回关》梗概'])
  assert.match(rain.content, /^@@if String\(getvar\("stat_data\.主角\.当前世界", \{ defaults: "雁回关" \}\)\)[^\n]* === "雨宿"\n<book name="雨宿">\n雨宿的短梗概。\n<\/book>$/)
  // Sent only while the player is in that book; where nothing is set yet, the book the card starts in.
  const at = (text, where) => renderTemplate(text, { variables: where ? { stat_data: { 主角: { 当前世界: where } } } : {} }).text.trim()
  assert.equal(at(rain.content, '雁回关'), '')
  assert.match(at(rain.content, '雨宿'), /雨宿的短梗概/)
  assert.match(at(sword.content, '雁回关'), /边关武侠/)
  assert.match(at(sword.content, null), /边关武侠/)
  assert.equal(at(rain.content, null), '')
  // What the model writes with book marks or spaces is the same book.
  assert.match(at(rain.content, '《雨宿》'), /雨宿的短梗概/)
  assert.match(at(rain.content, ' 雨 宿 '), /雨宿的短梗概/)
  // The books' entries: named after their book, found by name; what the card wrote itself (林小雨) is not there twice.
  const entries = added.slice(3)
  assert.ok(!entries.some(entry => entry.comment === '《雨宿》人物：林小雨'))
  assert.ok(entries.some(entry => entry.comment === '《雁回关》人物：沈照' && entry.keys.includes('沈校尉')))
  assert.ok(entries.every(entry => !entry.constant && entry.position === 'after_char'))
  // 雨宿 at 精简: 20 people at most, no events; 雁回关 at 详细: all of it.
  assert.ok(entries.filter(entry => entry.comment.startsWith('《雨宿》人物')).length <= 20)
  assert.ok(!entries.some(entry => entry.comment.startsWith('《雨宿》事件')))
  assert.equal(entries.filter(entry => entry.comment.startsWith('《雁回关》')).length, 2)
  // A one-character name comes along off.
  assert.equal(entries.find(entry => entry.comment === '《雨宿》物品：伞').enabled, false)
  // No variable to go by (a plan from elsewhere): every 梗概 is sent.
  assert.ok(!crossbookEntries(source, [], {}).some(entry => entry.content.startsWith('@@if')))
  assert.match(bookList(books, true), /book-crossing card/)
})

test('an opening set in another book than the one the card starts in starts in its own (by the names it uses)', () => {
  assert.equal(openingBook('林小雨撑着伞走进晴空便利店。', [RAIN, SWORD]), '雨宿')
  assert.equal(openingBook('沈校尉在雁回关下等你。', [RAIN, SWORD]), '雁回关')
  assert.equal(openingBook('一个陌生的地方。', [RAIN, SWORD]), null, 'none of their names: none of the books')
  assert.equal(openingBook('小雨遇见了沈照。', [RAIN, SWORD]), null, 'as much of each: none')
  const options = cleanCardOptions({ format: 'mvu-ui', crossbook: ['雨宿', '雁回关'] })
  const plan = withCardOptions(normalizePlan({ ...PLAN, greetings: [...PLAN.greetings, { title: '关下', start: '黄昏', scene: '关城', situation: '你醒在关下', length: 300 }] }), options)
  const card = newCard(plan)
  for (const entry of card.entries) entry.content ||= '写好了。'
  card.greetings[0].text = '雨下了一夜，林小雨在晴空便利店门口等你。'
  card.greetings[1].text = '沈照按着刀，雁回关的城门在你身后合上。'
  const books = [RAIN, SWORD]
  const data = cardJson(plan, card, { source: { ...mergedSource({ books }), books } }).data
  // The card starts in 雁回关 (the planner's pick): the 雨宿 opening says it starts in 雨宿; the 雁回关 one needs nothing.
  assert.match(data.first_mes, /<initvar>\n[\s\S]*当前世界: 雨宿/)
  assert.doesNotMatch(data.alternate_greetings[0], /<initvar>/)
  // One the plan set itself is left as it is.
  const own = withCardOptions(normalizePlan({ ...PLAN, greetings: [{ ...PLAN.greetings[0], state: { '主角.当前世界': '雁回关' } }] }), options)
  const ownCard = newCard(own)
  for (const entry of ownCard.entries) entry.content ||= '写好了。'
  ownCard.greetings[0].text = '林小雨在晴空便利店门口等你。'
  assert.match(cardJson(own, ownCard, { source: { ...mergedSource({ books }), books } }).data.first_mes, /当前世界: 雁回关/)
})

test('the books picked: from worldbooks kept here or the novel just read, each once, a few at most', async () => {
  const stored = { a: novelBook('雨宿', RAIN.entries.slice(0, 3), '多雨的港城。'), b: novelBook('雨宿', SWORD.entries, '边关。'), empty: novelBook('空', [], '') }
  const deps = { getBook: async id => (stored[id] ? { ...stored[id], id } : Promise.reject(new Error('no'))), read: async () => ({ name: '刚读完', digest: '梗概', entries: SWORD.entries, stretches: [] }) }
  const books = await loadBooks([{ bookId: 'a', tier: 'lean' }, { bookId: 'a' }, { bookId: 'b', tier: 'odd' }, { bookId: 'novel', tier: 'full' }], deps)
  assert.deepEqual(books.map(book => [book.bookId, book.name, book.tier]), [['a', '雨宿', 'lean'], ['b', '雨宿·2', 'standard'], ['novel', '刚读完', 'full']])
  assert.equal(books[0].digest, '多雨的港城。', 'the 梗概 read back from the worldbook')
  assert.equal(books[0].entries.length, 2, 'one turned off in the worldbook (伞, a name of one character) is not taken')
  await assert.rejects(loadBooks([], deps), /至少选一本/)
  await assert.rejects(loadBooks(Array.from({ length: 5 }, () => ({ bookId: 'a' })), deps), /最多选 4 本/)
  await assert.rejects(loadBooks([{ bookId: 'nope' }], deps), /找不到/)
  await assert.rejects(loadBooks([{ bookId: 'empty' }], deps), /没有能用的条目/)
})

test('穿书: a book’s name without the marks and 作者 a file name carries; two of one name told apart within 40', async () => {
  assert.equal(cleanBookName('《诡秘之主》作者：爱潜水的乌贼'), '诡秘之主')
  assert.equal(cleanBookName('「雨宿」 作者: 某人'), '雨宿')
  assert.equal(cleanBookName('Stand by Me'), 'Stand by Me')
  const long = '长'.repeat(45)
  const books = await loadBooks([{ bookId: 'novel' }, { bookId: 'b' }], {
    read: async () => ({ name: `《${long}》`, digest: '', entries: [{ type: '人物', name: '甲', content: '甲的事。' }] }),
    getBook: async () => { throw new Error('none') },
  }).catch(error => error)
  assert.ok(books instanceof Error, 'a book not found is refused')
  const one = await loadBooks([{ bookId: 'novel' }], { read: async () => ({ name: `《${long}》`, digest: '', entries: [{ type: '人物', name: '甲', content: '甲的事。' }] }), getBook: async () => null })
  assert.equal(one[0].name, long.slice(0, 40))
})

test('穿书: past what a card holds, each book an even share of the entries, not the first book all of them', () => {
  assert.deepEqual(carriedCounts([1900, 300], 1800), [1500, 300])
  assert.deepEqual(carriedCounts([1000, 1000], 1800), [900, 900])
  assert.deepEqual(carriedCounts([10, 20], 1800), [10, 20])
  const totals = crossbookTotals([
    { name: 'A', tier: 'full', tiers: { full: { entries: 1900, entryChars: 19000, entryTokens: 9500 } } },
    { name: 'B', tier: 'full', tiers: { full: { entries: 300, entryChars: 3000, entryTokens: 1500 } } },
  ])
  assert.equal(totals.entries, 1800)
  assert.equal(totals.cut, 400)
})

test('穿书: a carried entry says its book in its text; the writer reads the books by turns', () => {
  const books = [
    { name: '甲书', tier: 'full', digest: '甲的梗概。', entries: [{ type: '事件', name: '甲一', content: '甲书第一件事。' }, { type: '事件', name: '甲二', content: '甲书第二件事。' }] },
    { name: '乙书', tier: 'full', digest: '乙的梗概。', entries: [{ type: '事件', name: '乙一', content: '乙书第一件事。' }] },
  ]
  const carried = crossbookEntries({ books }, [], { world: null })
  const entry = carried.find(item => item.name === '《乙书》事件：乙一')
  assert.equal(entry.content, '【出自《乙书》】\n乙书第一件事。')
  assert.deepEqual(mergedSource({ books }).entries.map(item => item.name), ['甲一', '乙一', '甲二'])
})
