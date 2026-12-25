// 自己加的表情和动作, each outfit's own faces: the pure part (web/shared/closet.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MOODS_MAX, cleanCloset, cleanMoodName, cleanMoods, closetPictures, faceFor, isFaceKey, nearFace, newMoodId, pictureOf, picturesOf, sendableMoods, withMoods } from '../web/shared/closet.js'

const GRIN = 'xaaaaaaaaa'
const ARMS = 'xbbbbbbbbb'
const pic = name => ({ file: `${name}.png` })
const roster = [{ id: 'nian01', name: '沈念念', wardrobe: [{ id: 'gown01', name: '礼服' }, { id: 'swim01', name: '泳装' }] }, { id: 'lan001', name: '沈岚' }]
const moods = [{ id: GRIN, name: '坏笑', kind: 'face', tags: 'smirk' }, { id: ARMS, name: '抱臂', kind: 'pose', tags: 'crossed arms' }]

test('ids and names a mark, an address and a file name can carry', () => {
  for (let i = 0; i < 50; i++) assert.ok(isFaceKey(newMoodId()))
  assert.deepEqual([isFaceKey('smile'), isFaceKey('neutral'), isFaceKey('grin'), isFaceKey('__proto__'), isFaceKey(null)], [true, false, false, false, false])
  assert.equal(cleanMoodName(' 坏【笑】|\n了 '), '坏 笑 了')
  assert.equal(cleanMoodName('disappointment'), 'disappointment', 'the longest of a SillyTavern pack\'s names whole')
  assert.equal(cleanMoodName('一二三四五六七八九十'.repeat(3)), '一二三四五六七八九十'.repeat(2))
})

test('moods: one of a name, one of an id, at most so many', () => {
  assert.deepEqual(cleanMoods([...moods, { id: GRIN, name: '别的' }, { id: newMoodId(), name: ' 坏笑' }, { id: 'smile', name: '微笑' }, null, 3]), moods)
  assert.equal(cleanMoods(Array.from({ length: 40 }, (_, i) => ({ id: newMoodId(), name: `第${i}` }))).length, MOODS_MAX)
})

test('closet.json: only for people, outfits and moods still there, and pictures the app wrote', () => {
  const closet = cleanCloset({
    moods: { nian01: moods, gone01: moods },
    own: { nian01: { [GRIN]: pic('a'), [ARMS]: { file: '../x.png' }, smile: pic('b'), xzzzzzzzzz: pic('c') }, lan001: { [GRIN]: pic('d') } },
    dressed: { nian01: { gown01: { smile: pic('e'), [ARMS]: pic('f'), neutral: pic('g'), xzzzzzzzzz: pic('h') }, sold01: { smile: pic('i') } } },
  }, roster)
  assert.deepEqual(closet, { moods: { nian01: moods }, own: { nian01: { [GRIN]: pic('a') } }, dressed: { nian01: { gown01: { smile: pic('e'), [ARMS]: pic('f') } } } })
  assert.deepEqual(closetPictures(closet).map(item => item.file), ['a.png', 'e.png', 'f.png'])
  for (const broken of [null, 3, [], { moods: 3, own: [], dressed: 'x' }]) assert.deepEqual(cleanCloset(broken, roster), { moods: {}, own: {}, dressed: {} })
})

test('a mark\'s word: a mood of that very name first, else the nearest of the eight', () => {
  assert.deepEqual([faceFor('坏笑', moods), faceFor('坏笑', []), faceFor(' 抱臂 ', moods), faceFor('抱臂', []), faceFor('微笑', moods), faceFor('', moods)], [GRIN, 'smile', ARMS, null, 'smile', null])
  assert.deepEqual([nearFace(GRIN, moods), nearFace(ARMS, moods), nearFace('sad', moods), nearFace('xzzzzzzzzz', moods)], ['smile', null, 'sad', null])
})

test('two words in one mark, or one in bold: the first that is a mood of theirs; a name that has such a sign in it still whole', () => {
  for (const [word, face] of [['坏笑、抱臂', GRIN], ['抱臂/坏笑', ARMS], ['抱臂·微笑', ARMS], ['微笑，坏笑', GRIN], ['**坏笑**', GRIN], ['微笑、开心', 'happy'], ['苦笑 抱臂', ARMS]]) assert.equal(faceFor(word, moods), face, word)
  assert.equal(faceFor('坏笑、抱臂', []), 'smile', 'with none of their own, as before')
  const both = [...moods, { id: 'xcccccccccc'.slice(0, 10), name: '坏笑·抱臂', kind: 'pose', tags: '' }]
  assert.equal(faceFor('坏笑·抱臂', both), both[2].id)
})

test('which picture shows: the outfit\'s own face, the nearest, the outfit; in the usual clothes the face, the nearest, the 立绘', () => {
  const has = { sprite: pic('usual'), faces: { smile: pic('smile') }, own: { [ARMS]: pic('arms') }, moods, outfits: { gown01: pic('gown') }, dressed: { gown01: { smile: pic('gown-smile'), [ARMS]: pic('gown-arms') } } }
  const file = look => pictureOf(has, look)?.record.file
  assert.equal(file({ face: GRIN }), 'smile.png', 'none of its own yet: the nearest')
  assert.equal(file({ face: ARMS }), 'arms.png')
  assert.equal(file({ face: 'sad' }), 'usual.png')
  assert.equal(file({ outfit: 'gown01', face: GRIN }), 'gown-smile.png')
  assert.equal(file({ outfit: 'gown01', face: 'sad' }), 'gown.png', 'never back into the usual clothes')
  assert.equal(file({ outfit: 'swim01', face: 'smile' }), 'smile.png', 'an outfit nobody has drawn')
  assert.deepEqual([pictureOf(has, { face: 'smile' }).base, pictureOf(has, { face: ARMS }).base, pictureOf(has, { outfit: 'gown01', face: 'smile' }).base, pictureOf(has, { outfit: 'gown01', face: ARMS }).base], [pic('usual'), null, pic('gown'), null], 'a pose borrows no depth or mask')
  assert.deepEqual([pictureOf(has, { face: ARMS }).kind, pictureOf({}, { face: 'smile' })], ['pose', null])
})

test('what the story\'s model is told of: moods with a picture in what is worn now', () => {
  const view = { sprites: {}, expressions: {}, outfits: { nian01: { gown01: pic('gown') } }, closet: { moods: { nian01: moods }, own: { nian01: { [GRIN]: pic('a') } }, dressed: { nian01: { gown01: { [ARMS]: pic('b') } } } } }
  const told = id => sendableMoods(view.closet, roster, new Map([['nian01', { id }]]), view.outfits)
  assert.deepEqual([told('usual'), told('gown01'), told('swim01'), sendableMoods(view.closet, roster)], [{ nian01: ['坏笑'] }, { nian01: ['抱臂'] }, { nian01: ['坏笑'] }, { nian01: ['坏笑'] }])
  assert.deepEqual(picturesOf(view, 'lan001'), { sprite: null, faces: {}, outfits: {}, moods: [], own: {}, dressed: {} })
  const names = [{ name: '沈念念', id: 'nian01' }, { name: '沈岚', id: 'lan001', moods }]
  assert.deepEqual(withMoods(names, view.closet).map(entry => entry.moods ?? null), [moods, null])
})
