// One change to a document, and taking it back with what was changed since staying (server/sync/parts.mjs changeOf, takeBack).
import test from 'node:test'
import assert from 'node:assert/strict'
import { changeOf, takeBack } from '../server/sync/parts.mjs'

const prompt = (id, content = id) => ({ id, name: id, content })
const preset = (ids, more = {}) => ({ preset: { id: 'p', name: '甲', prompts: ids.map(one => (typeof one === 'string' ? prompt(one) : one)), params: { temperature: 1, topP: 1 }, ...more }, scripts: [] })
const ids = doc => doc.preset.prompts.map(p => p.id).join('')
const text = (doc, id) => doc.preset.prompts.find(p => p.id === id)?.content
/** What is left once `before` → `after` is taken back from `now`. */
const back = (before, after, now, options, kind = 'preset-change') => takeBack(now, changeOf(before, after, kind), kind, options)

test('nothing changed is no change; taken back with nothing since, the document is the one before, to the letter', () => {
  const before = preset(['a', 'b', 'c'])
  assert.equal(changeOf(before, structuredClone(before), 'preset-change'), null)
  for (const after of [
    preset(['a', { ...prompt('b'), content: '改过' }, 'c']),
    preset(['a', 'c']), preset(['c', 'b', 'a']), preset(['a', 'x', 'b', 'c']), preset(['c', 'x', 'a']),
    preset(['a', 'b', 'c'], { params: { temperature: 2, topP: 1 }, quick: ['a'] }), { ...before, scripts: [{ id: 's', content: '1' }] },
    preset([]), preset(['c', 'a'], { name: '乙' }),
  ]) {
    const { doc, conflicts, lost } = back(before, after, structuredClone(after))
    assert.equal(JSON.stringify(doc), JSON.stringify(before))
    assert.deepEqual([conflicts, lost], [[], []])
  }
})

test('what the player changed elsewhere stays', () => {
  const before = preset(['a', 'b', 'c'])
  const after = preset(['a', { ...prompt('b'), content: '插件' }, 'c'], { params: { temperature: 2, topP: 1 } })
  const now = structuredClone(after)
  now.preset.prompts[0].content = '玩家'
  now.preset.params.topP = 0.5
  now.preset.prompts.push(prompt('n'))
  const { doc, conflicts } = back(before, after, now)
  assert.deepEqual([ids(doc), text(doc, 'a'), text(doc, 'b'), doc.preset.params, conflicts], ['abcn', '玩家', 'b', { temperature: 1, topP: 0.5 }, []])
})

test('the same entry changed again: nothing decided for the player, and either answer keeps the rest right', () => {
  const before = preset(['a', 'b', 'c'])
  const after = preset(['a', { ...prompt('b'), content: '插件' }, { ...prompt('c'), content: '插件' }])
  const now = structuredClone(after)
  now.preset.prompts[1].content = '玩家'
  const mine = back(before, after, now)
  assert.deepEqual(mine.conflicts.map(one => [one.now.content, one.before.content]), [['玩家', 'b']])
  assert.deepEqual([text(mine.doc, 'b'), text(mine.doc, 'c')], ['玩家', 'c'])
  assert.deepEqual([text(back(before, after, now, { pick: 'before' }).doc, 'b')], ['b'])
})

test('entries taken out, put in and moved: each order comes back, around what the player did', () => {
  // Taken out by the plugin, others moved by the player since: back beside what it stood after.
  assert.equal(ids(back(preset(['a', 'b', 'c', 'd']), preset(['a', 'c', 'd']), preset(['d', 'a', 'c'])).doc), 'dabc')
  // Moved by the plugin, one added by the player.
  assert.equal(ids(back(preset(['a', 'b', 'c']), preset(['c', 'b', 'a']), preset(['c', 'n', 'b', 'a'])).doc), 'abcn')
  // Put in by the plugin, moved around by the player.
  assert.equal(ids(back(preset(['a', 'b']), preset(['a', 'x', 'b']), preset(['b', 'x', 'a'])).doc), 'ba')
  // The first one taken out.
  assert.equal(ids(back(preset(['a', 'b', 'c']), preset(['b', 'c']), preset(['b', 'n', 'c'])).doc), 'abnc')
  // Moved by both: asked about, an order as its lists.
  const both = [preset(['a', 'b', 'c']), preset(['c', 'b', 'a']), preset(['b', 'c', 'a'])]
  const asked = back(...both)
  assert.deepEqual(asked.conflicts.map(one => [one.now.join(''), one.before.join('')]), [['bca', 'abc']])
  assert.equal(ids(asked.doc), 'bca')
  assert.equal(ids(back(...both, { pick: 'before' }).doc), 'abc')
})

test('an entry the plugin put in and the player rewrote; one it took out and the player put back; one both deleted', () => {
  const before = preset(['a', 'b'])
  const put = preset(['a', 'b', 'x'])
  const rewritten = preset(['a', 'b', { ...prompt('x'), content: '玩家' }])
  assert.equal(back(before, put, rewritten).conflicts.length, 1)
  assert.equal(ids(back(before, put, rewritten).doc), 'abx')
  assert.equal(ids(back(before, put, rewritten, { pick: 'before' }).doc), 'ab')
  assert.equal(ids(back(before, preset(['a']), preset(['a', 'b'])).doc), 'ab')
  const deleted = back(before, preset(['a', { ...prompt('b'), content: '插件' }]), preset(['a']))
  assert.deepEqual([deleted.conflicts[0].now, deleted.conflicts[0].before.content], [undefined, 'b'])
})

test('a card: its book, a book that came, lists without ids whole, mounts one by one', () => {
  const card = { id: 'k', name: '卡', firstMes: '一', alternateGreetings: ['二', '三'], worldbookIds: ['w1', 'w2'], book: { name: 'b', entries: [{ uid: '1', content: 'x' }, { uid: '2', content: 'y' }] }, regexScripts: [] }
  const doc = more => ({ card: { ...structuredClone(card), ...more } })
  const edited = doc({ alternateGreetings: ['二', '插件写的'], worldbookIds: ['w1'], book: { name: 'b', entries: [{ uid: '1', content: 'x' }, { uid: '2', content: '插件' }, { uid: '3', content: 'z' }] } })
  const now = structuredClone(edited)
  now.card.worldbookIds.push('w9')
  now.card.book.entries[0].content = '玩家'
  const taken = back(doc(), edited, now, {}, 'card-change')
  assert.deepEqual(taken.doc.card.worldbookIds, ['w1', 'w2', 'w9'])
  assert.deepEqual(taken.doc.card.book.entries.map(entry => entry.content), ['玩家', 'y'])
  assert.deepEqual([taken.doc.card.alternateGreetings, taken.conflicts], [['二', '三'], []])
  // One opening changed by each: the list is one thing, so it is asked about, never made into three openings.
  now.card.alternateGreetings[1] = '玩家写的'
  assert.deepEqual(back(doc(), edited, now, {}, 'card-change').conflicts.map(one => one.key), ['["k:card","k:alternateGreetings"]'])
  // A book the plugin made; and one the player took out since: what was in it has nowhere to go back to.
  assert.equal(back(doc({ book: null }), doc(), doc(), {}, 'card-change').doc.card.book, null)
  const gone = structuredClone(edited)
  gone.card.book = null
  const left = back(doc(), edited, gone, { pick: 'before' }, 'card-change')
  assert.deepEqual([left.doc.card.book, left.lost.length], [null, 1])
})

test('picks: a default, a card and a regex set each on its own', () => {
  const picks = { globalBookIds: ['a', 'b'], presetId: 'p', cardPresets: { c1: 'p', c2: 'q' }, personaDefault: 'x', personaCards: { c1: 'x' }, styleDefault: 's', styleCards: {}, regexCards: ['r1/c1', 'r2/c1', 'r2/c2'] }
  const after = { ...picks, presetId: '', cardPresets: { c2: 'q' }, regexCards: ['r2/c2'], globalBookIds: ['b'] }
  const now = { ...structuredClone(after), presetId: 'z', cardPresets: { c2: 'q', c3: 'q' }, regexCards: ['r2/c2', 'r1/c3'] }
  const { doc, conflicts } = back(picks, after, now, {}, 'picks')
  assert.deepEqual(conflicts.map(one => one.key), ['["k:presetId"]'])
  assert.deepEqual([doc.presetId, doc.cardPresets, doc.globalBookIds, doc.regexCards], ['z', { c1: 'p', c2: 'q', c3: 'q' }, ['a', 'b'], ['r1/c1', 'r2/c1', 'r2/c2', 'r1/c3']])
})
