import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { ALL_GROUPS, DUCKS, RECIPES, SYNTH_FALLBACK, cleanIndex, layersFor, pickIndex, rateFor } from '../web/shared/game/sfx.js'

// The sounds made in the page (game-sound.js EFFECTS): that file imports by the server's paths, so read its names.
const page = readFileSync(new URL('../web/game-sound.js', import.meta.url), 'utf8')
const EFFECTS = [...page.slice(page.indexOf('export const EFFECTS'), page.indexOf('/** Rain as a loop')).matchAll(/^  (\w+)\(ctx, out, at\)/gm)].map(match => match[1])

const seq = (...values) => { let i = 0; return () => values[i++ % values.length] }

test('音效：同一组不会连着放同一个文件', () => {
  let last = -1
  for (let n = 0; n < 200; n++) {
    const next = pickIndex(5, last)
    assert.ok(next >= 0 && next < 5)
    assert.notEqual(next, last)
    last = next
  }
  assert.equal(pickIndex(1, 0), 0)
  assert.equal(pickIndex(0, -1), -1)
})

test('音效：音高按半音换算成播放速度', () => {
  assert.equal(rateFor([0, 0]), 1)
  assert.ok(Math.abs(rateFor([12, 12]) - 2) < 1e-9)
  assert.ok(Math.abs(rateFor([-12, 12], () => 0) - 0.5) < 1e-9)
})

test('音效：只放有文件的那几层，缺的组跳过', () => {
  const have = { 'impact-flesh': ['flesh-1.mp3', 'flesh-2.mp3'], 'whoosh-light': ['whoosh-1.mp3'] }
  const last = {}
  const layers = layersFor('hit', have, last, seq(0.5))
  assert.deepEqual(layers.map(layer => layer.group), ['whoosh-light', 'impact-flesh'])
  assert.equal(layers[1].at, 0.07)
  assert.ok(layers.every(layer => layer.gain > 0 && layer.rate > 0.5 && layer.rate < 2))
  // The next time, the other file of the group.
  const again = layersFor('hit', have, last, seq(0.5))
  assert.notEqual(again[1].file, layers[1].file)
  assert.deepEqual(layersFor('hit', {}, {}), [])
  assert.deepEqual(layersFor('nothing-like-this', have, {}), [])
})

test('音效：每个配方都有合成音兜底或者本来就可以安静', () => {
  for (const name of Object.keys(SYNTH_FALLBACK)) assert.ok(EFFECTS.includes(SYNTH_FALLBACK[name]), name)
  for (const name of Object.keys(DUCKS)) assert.ok(RECIPES[name], name)
  // The sounds the fight asks for by name all have a recipe.
  const asked = [...readFileSync(new URL('../web/game-battle.js', import.meta.url), 'utf8').matchAll(/sound\?\.play\('([a-zA-Z]+)'\)|'([a-zA-Z]+)' : '([a-zA-Z]+)'/g)]
  for (const name of ['block', 'hurt', 'hurtCrit', 'guard', 'dodge', 'down', 'charge', 'poison', 'stun', 'debuff', 'buff', 'hold', 'holding', 'holdMiss', 'free', 'fall', 'subdue', 'flee', 'skill', 'item', 'potion', 'qteTick', 'qteGood', 'qtePerfect', 'qteFail']) assert.ok(RECIPES[name], name)
  assert.ok(asked.length > 20)
})

test('音效：素材清单只认规矩的组名和文件名', () => {
  const kept = cleanIndex({ groups: { 'impact-flesh': ['a-1.mp3', '../x.mp3', 'B.MP3', 3], Bad: ['a.mp3'], 'ui-tap': [] } })
  assert.deepEqual(kept, { 'impact-flesh': ['a-1.mp3'] })
  assert.deepEqual(cleanIndex(null), {})
})

test('音效：随包的素材清单里的文件都在、配方要的组都有', () => {
  const index = new URL('../web/sounds/index.json', import.meta.url)
  if (!existsSync(index)) return
  const have = cleanIndex(JSON.parse(readFileSync(index, 'utf8')))
  for (const files of Object.values(have)) for (const file of files) assert.ok(existsSync(new URL(`../web/sounds/${file}`, import.meta.url)), file)
  const missing = ALL_GROUPS.filter(group => !have[group])
  assert.deepEqual(missing, [], `没有素材的组：${missing.join('、')}`)
  assert.ok(existsSync(new URL('../web/sounds/CREDITS.md', import.meta.url)))
})
