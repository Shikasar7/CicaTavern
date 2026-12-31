// Read-only recall from synthetic snapshots. No provider, storage or application state.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RECALL_MAX, bigrams, fitRecall, memoryText, recallEntries, recallKey } from '../server/memory-recall.mjs'

const entry = (id, extra) => ({ id, kind: 'event', title: '往事' + id, text: '地点是旧码头。', keys: ['渡口'], from: 1, ...extra })
const pick = (entries, extra) => recallEntries({ entries }, { compactedTurns: 10, ...extra })
const ids = (entries, extra) => pick(entries, extra).map(e => e.id)

test('no recall before compaction; edits have their own key, pins cannot bypass the gates', () => {
  const old = entry('a', { pinned: true })
  const future = entry('b', { from: 11, pinned: true })
  const changed = entry('c', { correction: 'op3', edited: true })
  assert.equal(recallKey(old), 'a')
  assert.equal(recallKey(changed), 'c:op3')
  assert.deepEqual(ids([old, changed], { compactedTurns: 0, inputText: '渡口' }), [])
  const options = { recalled: new Set(['a', 'c', 'c:op1']), inputText: '渡口' }
  assert.deepEqual(ids([old, future, changed], options), ['c'])
  assert.deepEqual([...options.recalled], ['a', 'c', 'c:op1'], 'selection does not mark anything sent')
  options.recalled.add('c:op3')
  assert.deepEqual(ids([old, future, changed], options), [])
})

test('visibility covers headings, labels and body, even for pinned entries and mixed speakers', () => {
  const pin = entry('p', { pinned: true })
  const secret = entry('s', { pinned: true, title: '灯塔', text: '钥匙藏在塔顶。', story: { knownBy: ['青禾', '沈砚'], when: '第三夜', basis: 'fact' } })
  const hidden = entry('h', { pinned: true, story: { muted: true } })
  const review = entry('r', { pinned: true, story: { knownBy: [] } })
  const entries = [pin, secret, hidden, review]
  for (const viewers of [undefined, [], ['阿澈'], ['沈砚', '阿澈']]) {
    assert.deepEqual(ids(entries, { viewers, inputText: '沈砚去灯塔，钥匙还在塔顶吗？' }), ['p'])
    assert.equal(memoryText(entries, viewers), memoryText([pin]))
    assert.equal(memoryText([secret], viewers), '')
  }
  const viewers = ['青禾', '沈砚']
  assert.deepEqual(ids(entries, { viewers }), ['p', 's'])
  assert.match(memoryText(entries, viewers), /【事件｜灯塔】〔第三夜 · 事实〕钥匙藏在塔顶。/)
  assert.doesNotMatch(memoryText(entries, viewers), /青禾|沈砚/)
})

test('direct title, alias and involved person beat any number of old window matches', () => {
  const stale = Array.from({ length: 10 }, (_, i) =>
    entry('stale' + i, { keys: ['渡口', '码头', '木桥', '车站'], edited: true, to: 9 }))
  const direct = [
    entry('t', { title: '灯塔' }),
    entry('k', { keys: ['引路人'] }),
    entry('n', { story: { people: ['青禾'] } }),
  ]
  const pin = entry('p', { keys: [], pinned: true })
  const inputText = '青禾带引路人去灯塔。'
  const scanText = '渡口、码头、木桥、车站。' + inputText
  assert.deepEqual(ids([...stale, ...direct, pin], { inputText, scanText }).slice(0, 4), ['p', 't', 'k', 'n'])
  const allPins = [...stale, ...direct].map(e => ({ ...e, pinned: true }))
  assert.deepEqual(ids(allPins, { inputText, scanText }).slice(0, 3), ['t', 'k', 'n'], 'among pins the current question still wins')
  assert.deepEqual(ids([...stale, direct[2]], { inputText, scanText, budget: memoryText([direct[2]]).length }), ['n'])
  assert.deepEqual(ids([entry('x', { story: { people: ['甲'] } })], { inputText: '甲去哪了？' }), ['x'])
  assert.deepEqual(ids([entry('y', { keys: ['ANN'] })], { inputText: 'Ann 在哪儿？' }), ['y'])
})

test('timely before stale; manual and recent notes break ties within a level of relevance', () => {
  const entries = [
    entry('past', { story: { state: 'past' }, to: 10, edited: true }),
    entry('old'),
    entry('new', { to: 8 }),
    entry('edited', { edited: true }),
    entry('open', { story: { state: 'open' } }),
  ]
  const copy = structuredClone(entries)
  assert.deepEqual(ids(entries, { inputText: '渡口' }), ['open', 'edited', 'new', 'old', 'past'])
  assert.deepEqual(entries, copy)
  assert.deepEqual(ids([entry('1', { at: '2026-01-01T00:00:00Z' }), entry('2', { at: '2026-01-02T00:00:00Z' })], { scanText: '渡口' }), ['2', '1'])
})

test('identical rendered facts cost one slot; same name with other facts or status survives', () => {
  const a = entry('a', { title: '还钥匙', kind: 'promise' })
  const duplicate = { ...a, id: 'b', edited: true }
  const another = { ...a, id: 'c', text: '地点是新码头。' }
  const old = { ...a, id: 'd', story: { state: 'past' } }
  assert.deepEqual(ids([a, duplicate, another, old], { inputText: '还钥匙' }), ['b', 'c', 'd'])
  for (const entries of [[a, duplicate], [duplicate, a]]) {
    assert.deepEqual(ids(entries, { inputText: '还钥匙', recalled: new Set(['a']) }), [])
  }
})

test('rare Chinese pairs still find the watch without a title match, not common or repeated pairs', () => {
  const watch = entry('w', { title: '祖母的怀表', text: '银色怀表，表盖内侧刻着外婆的名字，停在三点十七分。' })
  const hidden = { ...watch, title: '另一块表', id: 'x', story: { muted: true } }
  const other = [entry('a'), entry('b'), entry('c')]
  const focusText = '你掏出那块表盖内侧刻着字的旧表，它还停在三点十七分吗'
  assert.deepEqual(ids([watch, hidden, ...other], { focusText, scanText: '那块表还停在三点十七分吗' }), ['w'])
  assert.deepEqual(ids([watch, ...other], { focusText: '地点是旧码头' }), [], 'common across this pool')
  assert.deepEqual(ids([watch], { focusText: '银色，银色，银色' }), [], 'repetition does not make three pairs')
  assert.deepEqual([...bigrams('我们，一起。星河🌠星河；灯塔')], ['星河', '灯塔'])
})

test('the exact whole prompt budget includes the intro, line separators, punctuation and story labels', () => {
  const pinned = entry('p', { pinned: true, kind: 'thing', story: { when: '第三夜', basis: 'rumor', state: 'past' } })
  const extra = entry('other', { kind: 'promise', text: '还没还钥匙。' })
  const one = memoryText([pinned]).length
  const two = memoryText([pinned, extra]).length
  assert.deepEqual(ids([pinned], { budget: one - 1 }), [])
  assert.deepEqual(ids([pinned], { budget: one }), ['p'])
  assert.deepEqual(ids([pinned, extra], { scanText: '渡口', budget: two - 1 }), ['p'])
  assert.deepEqual(ids([pinned, extra], { scanText: '渡口', budget: two }), ['p', 'other'])
  assert.deepEqual(ids([pinned, extra], { scanText: '渡口', budget: memoryText([extra]).length }), ['other'], 'skip a long pin without cutting its conditions')
  assert.match(memoryText([pinned]), /〔第三夜 · 传闻 · 过往，非现状〕/)
})

test('diversify among equally relevant memories, then use remaining slots and characters', () => {
  const crowd = Array.from({ length: 12 }, (_, i) => entry('m' + i, { kind: 'thing', text: '这个物品仍放在码头。'.repeat(10) }))
  const promise = entry('promise', { kind: 'promise' })
  const picked = pick([...crowd, promise], { scanText: '渡口', budget: 1000 })
  assert.equal(picked.length, RECALL_MAX)
  assert.equal(RECALL_MAX, 8)
  assert.ok(picked.includes(promise))
  assert.ok(memoryText(picked).length <= 1000)
  const large = entry('large', { text: '长'.repeat(200) })
  const short = entry('short', { kind: 'person' })
  assert.deepEqual(ids([large, short], { scanText: '渡口', budget: 300 }), ['large', 'short'])
})

test('an empty or too-short focus never needs the 300 unmatched note bodies', () => {
  const book = Array.from({ length: 300 }, (_, i) => ({
    ...entry(String(i)),
    get text() { throw new Error('unnecessary body scan') },
  }))
  for (const focusText of ['', '灯塔']) assert.deepEqual(pick(book, { scanText: '火车', focusText }), [])
})

// ─── A plugin's own list (plans/91) ─────────────────────────────────────────

const fitted = (entries, picks, options) => fitRecall(entries, picks, { compactedTurns: 10, ...options })
const idsOf = ({ items }) => items.map(item => item.id ?? item.title)

test('a plugin\'s list: in its order, each once, ids not in the book left out, no limit of eight', () => {
  const book = Array.from({ length: 12 }, (_, i) => entry('e' + i, { text: `第${i}件事。` }))
  assert.deepEqual(idsOf(fitted(book, ['e3', 'gone', 'e1', 'e3', null, 7, {}])), ['e3', 'e1'])
  assert.equal(fitted(book, book.map(one => one.id)).items.length, 12)
  assert.deepEqual(fitted(book, []), { items: [], folded: true })
  const twin = { ...book[0], id: 'twin' }
  assert.deepEqual(idsOf(fitted([...book, twin], ['e0', 'twin'])), ['e0'], 'the same line is not sent twice')
})

test('a plugin\'s list: one that does not fit is passed over, whole, and the next ones are tried', () => {
  const long = entry('long', { text: '长'.repeat(400) })
  const short = entry('short')
  const { items } = fitted([long, short], ['long', 'short'], { budget: 300 })
  assert.deepEqual(items, [short])
  assert.ok(memoryText(items).length <= 300)
  const exact = memoryText([long, short]).length
  assert.equal(fitted([long, short], ['long', 'short'], { budget: exact }).items.length, 2)
  assert.equal(fitted([long, short], ['long', 'short'], { budget: exact - 1 }).items.length, 1)
})

test('a plugin\'s list: 仅留档 never goes; 知情人 only with viewers who all know', () => {
  const muted = entry('muted', { story: { muted: true, knownBy: ['青禾'] } })
  const secret = entry('secret', { text: '钥匙在塔顶。', story: { knownBy: ['青禾', '沈砚'] } })
  const picks = ['muted', 'secret']
  assert.deepEqual(idsOf(fitted([muted, secret], picks)), [], 'nobody said to be speaking')
  assert.deepEqual(idsOf(fitted([muted, secret], picks, { viewers: ['沈砚'] })), ['secret'])
  assert.deepEqual(idsOf(fitted([muted, secret], picks, { viewers: ['沈砚', '阿澈'] })), [])
  const { items } = fitted([secret], ['secret'], { viewers: ['沈砚'] })
  assert.match(memoryText(items, ['沈砚']), /钥匙在塔顶。/)
})

test('a plugin\'s own words: a title on one line, 40 characters of it; none without words; an entry handed back is that entry', () => {
  const book = [entry('a')]
  const { items, folded } = fitted(book, [{ title: '归还\n之约', text: ' 三天后还钥匙。 ' }, { title: '长'.repeat(50), text: '有' }, { title: '空', text: ' ' }, { title: ' ', text: '没有标题' }, { ...book[0] }])
  assert.deepEqual(items.map(item => item.title), ['归还 之约', '长'.repeat(40), '往事a'])
  assert.deepEqual(items.map(item => item.own === true), [true, true, false])
  assert.equal(folded, false)
  const text = memoryText(items, [], { folded })
  assert.match(text, /^以下是更早剧情里和这一轮有关的记忆。用来保持前后一致，不要复述，也不要提到这份记录。\n【归还 之约】三天后还钥匙。\n/)
  assert.doesNotMatch(text, /已经收起/)
})

test('the opening line says the story is folded away only when all of it is', () => {
  const old = entry('old')
  const fresh = entry('fresh', { from: 11, text: '刚说好的事。' })
  assert.equal(fitted([old, fresh], ['old']).folded, true)
  assert.equal(memoryText([old], [], { folded: true }), memoryText([old]), 'word for word as the app\'s own')
  assert.equal(fitted([old, fresh], ['old', 'fresh']).folded, false)
  assert.equal(fitted([old], ['old'], { compactedTurns: 0 }).folded, false, 'nothing compacted yet')
})
