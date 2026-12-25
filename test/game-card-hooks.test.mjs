// What a card's own pages need of the rules (a 武侠 RPG card's 商铺, 江湖榜, 秘籍): a thing that teaches a skill, the
// card's variables read again when its page changes them, a second kind of money, and the sheet for its pages to read.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { cleanBindings, guessBindings } from '../web/shared/game/bindings.js'
import { DEFAULT_SKILLS, battleSetup } from '../web/shared/game/battle.js'
import { TEACH, WORD_KEYS, applyOps, cleanRulebook, effectOf, nothingToRestore, opWrites, sheetOf, startSheet, teachGuess, usableNow, wordFor } from '../web/shared/game/sheet.js'
import { SHEET_VIEW, frameSheet } from '../web/shared/game/sheet-view.js'
import { frameShim } from '../web/compat.js'

const BOOK = cleanRulebook({
  level: 'full',
  start: { skills: ['破风剑'], things: [{ name: '《踏雪步》残卷', count: 1 }, { name: '金创药', count: 2 }] },
  items: {
    '《踏雪步》残卷': { type: 'teach', skill: '踏雪步', kind: 'phase' },
    '粗浅剑谱': { type: 'teach', skill: '粗浅剑法' },
    '无字天书': { type: 'teach', skill: '  ' },
    '怪书': { type: 'teach', skill: '怪招', kind: 'nonsense' },
    '金创药': { type: 'heal', size: 'small' },
  },
  skills: { 破风剑: 'strike' },
})

test('秘籍: a thing set to teach a skill keeps the skill and, when said, what the skill does', () => {
  assert.deepEqual(BOOK.items['《踏雪步》残卷'], { type: TEACH, skill: '踏雪步', kind: 'phase' })
  assert.deepEqual(BOOK.items['粗浅剑谱'], { type: TEACH, skill: '粗浅剑法' }, 'no kind said: the name says it in a fight')
  assert.equal(BOOK.items['无字天书'], undefined, 'one that teaches nothing is no 秘籍')
  assert.deepEqual(BOOK.items['怪书'], { type: TEACH, skill: '怪招' }, 'a kind the rules do not have is left out')
  assert.equal(BOOK.skills['踏雪步'], 'phase', 'the skill is known to the card by its kind, as one a 天赋 teaches')
  assert.equal(BOOK.skills['粗浅剑法'], undefined)
  // The card's own word for a skill's kind stands over the 秘籍's.
  const own = cleanRulebook({ items: { 残卷: { type: 'teach', skill: '踏雪步', kind: 'phase' } }, skills: { 踏雪步: 'block' } })
  assert.equal(own.skills['踏雪步'], 'block')
  assert.deepEqual(effectOf(BOOK, '《踏雪步》残卷'), BOOK.items['《踏雪步》残卷'])
  assert.equal(usableNow(effectOf(BOOK, '《踏雪步》残卷')), true)
  assert.equal(teachGuess('《踏雪步》残卷'), '踏雪步')
  assert.equal(teachGuess('太玄经秘籍'), '太玄经')
  assert.equal(teachGuess('玉女心法'), '玉女心法', 'a 心法 is often the skill itself')
  assert.equal(teachGuess('粗浅剑谱'), '粗浅剑谱', 'a name that is the skill stays')
})

test('秘籍: used, the skill is learned and the thing goes; one who knows it already cannot use it', () => {
  const sheet = startSheet(BOOK)
  const done = applyOps(sheet, BOOK, [{ op: 'use', name: '《踏雪步》残卷' }])
  assert.deepEqual(done.sheet.skills, ['破风剑', '踏雪步'])
  assert.equal(done.sheet.things.some(thing => thing.name === '《踏雪步》残卷'), false, 'used up')
  assert.deepEqual(done.spent, ['《踏雪步》残卷'])
  assert.match(done.lines[0], /学会了技能「踏雪步」/)
  // The card's word for 技能 in what the model is told.
  const named = cleanRulebook({ ...BOOK, words: { skill: '武学' } })
  assert.match(applyOps(startSheet(named), named, [{ op: 'use', name: '《踏雪步》残卷' }]).lines[0], /学会了武学「踏雪步」/)
  // A second copy, the skill known: nothing to learn, so nothing is used.
  const twice = { ...done.sheet, things: [...done.sheet.things, { name: '《踏雪步》残卷', count: 1 }] }
  assert.equal(nothingToRestore(effectOf(BOOK, '《踏雪步》残卷'), twice), true)
  const again = applyOps(twice, BOOK, [{ op: 'use', name: '《踏雪步》残卷' }])
  assert.equal(again.dropped.length, 1)
  assert.equal(again.sheet.things.find(thing => thing.name === '《踏雪步》残卷').count, 1)
  // Not held: nothing.
  assert.equal(applyOps(done.sheet, BOOK, [{ op: 'use', name: '粗浅剑谱' }]).dropped.length, 1)
})

test('秘籍: one who fought with the rules\' two skills keeps them beside the new one', () => {
  const book = cleanRulebook({ level: 'full', start: { things: [{ name: '残卷', count: 1 }] }, items: { 残卷: { type: 'teach', skill: '踏雪步' } } })
  const done = applyOps(startSheet(book), book, [{ op: 'use', name: '残卷' }])
  assert.deepEqual(done.sheet.skills, [...DEFAULT_SKILLS, '踏雪步'])
})

test('秘籍: in the card\'s own 行囊 it is written out of the variable, and it is no use in a fight', () => {
  const book = cleanRulebook({ ...BOOK, bindings: { things: '主角.背包' } })
  const state = { 主角: { 背包: { '《踏雪步》残卷': 1, 金创药: 2 } } }
  const before = sheetOf(book, null, state)
  const { sheet: after, ops } = applyOps(before, book, [{ op: 'use', name: '《踏雪步》残卷' }])
  assert.deepEqual(opWrites(book, state, before, after, ops), [{ op: 'replace', path: '主角.背包', value: { 金创药: 2 } }])
  const setup = battleSetup(startSheet(BOOK), { foes: [], seed: 's', effects: name => effectOf(BOOK, name), kinds: BOOK.skills })
  assert.deepEqual(setup.player.things.map(thing => thing.name), ['金创药'])
})

test('a card\'s page changes its 行囊 and 银两: the sheet read from the variables has them at once, and a use of what was sold is dropped', () => {
  const book = cleanRulebook({ ...BOOK, bindings: { money: '主角.银两', things: '主角.背包' } })
  const before = { 主角: { 银两: 50, 背包: { 金创药: 2 } } }
  // As the 游戏菜单 reads it (game-play.js sheetFor): the latest reply's game, the latest variables, the queued operations.
  const read = (state, ops = []) => applyOps(sheetOf(book, startSheet(book), state), book, ops)
  assert.equal(read(before).sheet.money, 50)
  // The page bought a sword and sold the medicine, between two turns.
  const after = { 主角: { 银两: 26, 背包: { 精钢长剑: 1 } } }
  const now = read(after, [{ op: 'use', name: '金创药' }])
  assert.equal(now.sheet.money, 26)
  assert.deepEqual(now.sheet.things.map(thing => thing.name), ['精钢长剑'])
  assert.equal(now.dropped.length, 1, 'the medicine queued to be used is gone with what the page sold')
})

test('a second kind of money: bound, read, guessed, and called by the card\'s names', () => {
  assert.deepEqual(cleanBindings({ money: '主角.银两', money2: '主角.灵石', nonsense: 'x' }), { money: '主角.银两', money2: '主角.灵石' })
  const book = cleanRulebook({ bindings: { money: '主角.银两', money2: '主角.灵石' }, words: { money: '银两', money2: '灵石' } })
  const sheet = sheetOf(book, null, { 主角: { 银两: 120, 灵石: 3 } })
  assert.equal(sheet.money, 120)
  assert.equal(sheet.money2, 3)
  assert.deepEqual(sheetOf(book, null, { 主角: { 银两: 120, 灵石: '许多' } }).broken, ['money2'])
  assert.ok(WORD_KEYS.includes('money') && WORD_KEYS.includes('money2'))
  assert.equal(wordFor(book, 'money2'), '灵石')
  assert.equal(wordFor(cleanRulebook({}), 'money'), '金钱')
  // By the names: the player's own two, the first found first.
  assert.deepEqual(guessBindings({ 主角: { 银两: 10, 灵石: 2, 生命: 100 }, 世界: { 灵石: 99 } }), { life: '主角.生命', money: '主角.银两', money2: '主角.灵石' })
  assert.equal(guessBindings({ 主角: { 银两: 10 }, 世界: { 灵石: 99 } }).money2, undefined, 'one that is not the player\'s is no second purse')
})

test('the sheet for a card\'s pages: level, rank, attributes, skills, gear, party, money, in the card\'s words', () => {
  const book = cleanRulebook({
    level: 'full',
    ranks: ['后天', '先天', '宗师'],
    growth: { level: 'standard', power: true },
    words: { body: '根骨', skill: '武学', money: '银两', money2: '灵石', weapon: '兵器' },
    bindings: { money: '主角.银两', money2: '主角.灵石' },
    start: { skills: ['破风剑'], things: [{ name: '精钢长剑', count: 1 }], party: ['苏晚晴'] },
    items: { 精钢长剑: { type: 'gear', slot: 'weapon', rarity: 'common', effects: [{ id: 'attack', size: 'medium' }] } },
    skills: { 破风剑: 'strike' },
    companions: { 苏晚晴: { keys: [], attributes: { grace: 14 }, skills: { 柳絮剑: 'flurry' } } },
  })
  const sheet = applyOps(sheetOf(book, startSheet(book), { 主角: { 银两: 88, 灵石: 4 } }), book, [{ op: 'equip', name: '精钢长剑' }]).sheet
  const view = frameSheet(sheet, book)
  assert.equal(view.v, SHEET_VIEW)
  assert.equal(view.level, 1)
  assert.equal(view.rank, '后天')
  assert.equal(view.nextLevel, 100)
  assert.equal(view.attributes.find(item => item.id === 'body').name, '根骨')
  assert.deepEqual(view.skills.map(skill => [skill.name, skill.kind]), [['破风剑', 'strike']])
  assert.equal(view.skills[0].stage, 1, 'with growth on, how far each skill has come')
  assert.deepEqual(view.gear, { weapon: '精钢长剑' })
  assert.ok(view.power > 100, 'a sword on: stronger than an ordinary person')
  assert.deepEqual(view.money, [{ id: 'money', name: '银两', value: 88 }, { id: 'money2', name: '灵石', value: 4 }])
  assert.deepEqual(view.party.map(member => [member.name, member.fielded, member.skills.map(skill => skill.name)]), [['苏晚晴', true, ['柳絮剑']]])
  assert.equal(view.party[0].attributes.find(item => item.id === 'grace').value, 14)
  assert.equal(view.words.skill, '武学')
  assert.deepEqual(view.things, [{ name: '精钢长剑', count: 1, type: 'gear' }])
  assert.doesNotThrow(() => JSON.stringify(view))
  assert.equal(frameSheet(null, book), null)
  // A level the card keeps itself: no experience to the next.
  assert.equal(frameSheet(sheet, { ...book, bindings: { ...book.bindings, rank: '主角.境界' } }).nextLevel, null)
})

/** A window for the frame's shim, as in test/th-api.test.mjs: whatever it touches is there. */
function frameWindow() {
  const anything = () => {
    const proxy = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : proxy), apply: () => proxy, construct: () => proxy })
    return proxy
  }
  const box = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, Promise, URL, URLSearchParams, structuredClone, TextEncoder, TextDecoder,
    parent: anything(), document: anything(), addEventListener() {}, removeEventListener() {}, postMessage() {},
    location: { href: 'about:srcdoc' }, navigator: { userAgent: 'node' }, fetch: async () => ({}), Headers: class {}, Response: class {}, Request: class {},
    screen: { height: 800, width: 1200 }, innerHeight: 800, innerWidth: 1200, matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: fn => setTimeout(fn, 16),
  }
  box.window = box
  box.self = box
  box.top = box.parent
  return vm.createContext(box)
}

test('CicaTavern.sheet() in a card\'s frame: a copy of the sheet it was made with, then each one the page sends', () => {
  const first = { v: 1, level: 3, rank: '后天', skills: [{ name: '破风剑', kind: 'strike' }], money: [{ id: 'money', name: '银两', value: 50 }] }
  const context = frameWindow()
  const listeners = []
  context.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn) }
  const page = context.parent
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0, sheet: first })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  assert.deepEqual(read('CicaTavern.sheet()'), first)
  // A copy: what the page's code does to it stays there.
  vm.runInContext('CicaTavern.sheet().level = 99', context)
  assert.equal(read('CicaTavern.sheet().level'), 3)
  vm.runInContext('globalThis.heard = []; globalThis.stop = CicaTavern.onSheet(sheet => heard.push(sheet && sheet.money[0].value))', context)
  const send = data => listeners.forEach(fn => fn({ source: page, data }))
  send({ agentTavernSheet: { sheet: { ...first, money: [{ id: 'money', name: '银两', value: 26 }] } } })
  assert.equal(read('CicaTavern.sheet().money[0].value'), 26)
  assert.deepEqual(read('heard'), [26])
  // Only the page's word counts: a message from anywhere else is not.
  listeners.forEach(fn => fn({ source: {}, data: { agentTavernSheet: { sheet: { level: 1 } } } }))
  assert.equal(read('CicaTavern.sheet().level'), 3)
  vm.runInContext('stop()', context)
  send({ agentTavernSheet: { sheet: null } })
  assert.equal(read('CicaTavern.sheet()'), null, 'the rules turned off')
  assert.deepEqual(read('heard'), [26], 'stopped: heard no more')
  assert.equal(vm.runInContext('typeof CicaTavern.onSheet(1)', context), 'function')
})

test('CicaTavern.sheet() is null in a frame made without one', () => {
  const context = frameWindow()
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  assert.equal(vm.runInContext('CicaTavern.sheet()', context), null)
})

test('legacy venue bridge: clone, one notification, unsubscribe and unchanged simAct envelope', async () => {
  const first = { v: 1, day: 3, funds: 18 }
  const context = frameWindow()
  const listeners = []
  context.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn) }
  const posted = []
  const page = context.parent = { postMessage(message) { posted.push(message) } }
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0, sim: first })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  const send = data => listeners.forEach(fn => fn({ source: page, data }))
  vm.runInContext('CicaTavern.sim().day = 100; globalThis.heard = []; globalThis.off = CicaTavern.onSim(sim => heard.push(sim.day))', context)
  assert.deepEqual(read('CicaTavern.sim()'), first)
  send({ agentTavernSim: { sim: { ...first, day: 4 } } })
  vm.runInContext('off()', context)
  send({ agentTavernSim: { sim: null } })
  assert.deepEqual(read('heard'), [4])
  assert.equal(read('CicaTavern.sim()'), null)
  const promise = vm.runInContext("CicaTavern.simAct({op:'assign',slotId:'s',who:'Lin'})", context)
  const request = posted.find(m => m.op === 'simAct')
  assert.deepEqual(JSON.parse(JSON.stringify(request.args)), { op: { op:'assign', slotId:'s', who:'Lin' } })
  send({ agentTavernReply:'f1', id:request.id, ok:true, value:false })
  assert.equal(await promise, false)
})
