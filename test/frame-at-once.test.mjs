// What Tavern Helper answers at once, a card's frame answers at once too (web/compat.js frameHolds): the chat's regexes
// and a text through them, the audio lists, whether a model call was stopped. A script goes straight on with the answer
// (`formatAsTavernRegexedString(…).replace(…)`), and with a promise in its place failed, mostly without a word.
import assert from 'node:assert/strict'
import test from 'node:test'
import { audioChannels } from '../web/shared/card-audio.js'
import { applyScripts, frameRegexSource, normalizeScripts, regexTarget, scriptsByScope, chatScriptList } from '../web/shared/regex.js'
import { cardAudio, frameHolds, frameShim, useFrameRegexes } from '../web/compat.js'
import { frame, settle } from './frame-vm.mjs'

const script = (id, findRegex, replaceString, more = {}) => normalizeScripts([{ id, scriptName: id, findRegex, replaceString, placement: [2], ...more }])[0]
const LISTS = {
  global: [script('g', '/雨/g', '雪'), script('off', '/雪/g', '坏', { disabled: true })],
  preset: [
    script('old', '/<outline>([\\s\\S]*?)<\\/outline>/g', '[纪要：$1]', { promptOnly: true, minDepth: 5, trimStrings: ['多余'] }),
    script('body', '/<content>[\\s\\S]*?<\\/content>/g', '', { promptOnly: true, minDepth: 5 }),
    script('shown', '/\\*(.+?)\\*/g', '<i>$1</i>', { markdownOnly: true }),
  ],
  character: [
    script('named', '/(?<who>甲|乙)说/g', '$<who>道（{{match}}）{{user}}'),
    script('mine', '/我/g', '你', { placement: [1] }),
    script('tag', '/<side>[\\s\\S]*?<\\/side>/g', ''),
    script('macro', '{{user}}的伞', '伞', { substituteRegex: 1 }),
  ],
}
const all = [...LISTS.global, ...LISTS.preset, ...LISTS.character]
const TEXTS = [
  '雨停了。甲说，*走吧*。阿雨的伞落在门边。我',
  '<thinking>结尾写 <side>…</side>，还有 <side></thinking><content>正文雨</content>\n<outline>第一天多余</outline><side>旁白</side>尾',
  '', '```html\n<side>\n```\n故事</side>完', '$1 $& $<who> 乙说',
]
const names = { user: '阿雨', char: '店主' }
const macros = text => text.replace(/\{\{user\}\}/gi, names.user).replace(/\{\{char\}\}/gi, names.char)

test('a text through the chat\'s regexes, in a frame: a string at once, the same as the server makes of it', async () => {
  const f = frame({ names, regexes: LISTS })
  for (const text of TEXTS) for (const [source, destination, depth] of [['ai_output', 'prompt', 0], ['ai_output', 'prompt', 9], ['ai_output', 'display', 9], ['user_input', 'prompt', undefined], ['reasoning', 'display', 1]]) {
    f.context.given = { text, source, destination, depth }
    await f.run('globalThis.got = formatAsTavernRegexedString(given.text, given.source, given.destination, { depth: given.depth })')
    assert.equal(typeof f.context.got, 'string')
    assert.equal(f.context.got, applyScripts(text, all, { ...regexTarget(source, destination), depth, macros }), `${source} ${destination} ${depth} ${text.slice(0, 20)}`)
  }
  // What the preset 日月 does with every old floor.
  await f.run(`globalThis.got = formatAsTavernRegexedString('<content>很长的正文</content><outline>第一天</outline>', 'ai_output', 'prompt', { depth: 14 }).replace(/x/g, '')`)
  assert.equal(f.context.got, '[纪要：第一天]')
})

test('the engine goes into a page as a script: nothing in it ends the tag', () => {
  assert.doesNotMatch(frameRegexSource() + audioChannels.toString(), /<\/script|<!--/i)
  const ctx = { names, vars: { latest: {} }, messages: [], viewport: {}, events: {} }
  assert.ok(frameShim({ ...ctx, regexes: LISTS }).length > frameShim(ctx).length + 3000)
  assert.ok(!frameShim(ctx).includes('closedSpans'), 'a frame without the regexes has no engine')
})

test('the lists by scope: at once in any frame that has them, one after another the chat\'s own list, and as they change', async () => {
  const given = { global: LISTS.global, preset: LISTS.preset, card: LISTS.character, cardId: 'c', sets: [{ cardIds: ['c'], scripts: [script('set', '/a/', 'b')] }], changes: { changed: { g: { disabled: true }, old: { replaceString: 'x' } }, added: [script('new', '/n/', 'm')] } }
  assert.deepEqual(Object.values(scriptsByScope(given)).flat(), chatScriptList(given))
  const f = frame({ names, regexes: LISTS })
  await f.run(`globalThis.got = [getTavernRegexes().find(one => one.id === 'named').find_regex, getTavernRegexes({ type: 'global' }).map(one => one.enabled).join()]`)
  assert.deepEqual([...f.context.got], ['/(?<who>甲|乙)说/g', 'true,false'])
  f.deliver({ agentTavernRegexes: scriptsByScope(given) })
  await f.run(`globalThis.got = [formatAsTavernRegexedString('雨', 'ai_output', 'prompt'), getTavernRegexes().at(-1).id]`)
  assert.deepEqual([...f.context.got], ['雨', 'new'])
  // Without them the page is asked, as before.
  const without = frame({ names }, { answer: (op, args) => (op === 'regex' && args.action === 'format' ? '页面的回答' : []) })
  await without.run(`globalThis.got = formatAsTavernRegexedString('雨', 'ai_output', 'prompt')`)
  assert.equal(await without.context.got, '页面的回答')
})

test('the audio lists: at once, with this frame\'s own calls in them, and as the page says it goes', async () => {
  const now = { playing: false, time: 0, duration: 0, at: Date.now() }
  const lists = audioChannels()
  const f = frame({ audio: { bgm: { ...lists.channel(), now }, ambient: { ...lists.channel(), now } } })
  await f.run(`replaceAudioList('bgm', [{ url: 'https://a.test/one.mp3' }, { url: 'https://a.test/two.mp3', title: '二' }, { url: 'javascript:1' }])
    setAudioSettings('bgm', { volume: 30, mode: 'shuffle' }); playAudio('bgm', { url: 'https://a.test/two.mp3' })
    globalThis.got = JSON.stringify([getAudioList('bgm').map(one => one.title), getAudioSettings('bgm'), getCurrentAudio('bgm'), getAudioList('ambient')])`)
  assert.deepEqual(JSON.parse(f.context.got), [['one.mp3', '二'], { enabled: true, mode: 'shuffle', muted: false, volume: 30 }, { src: 'https://a.test/two.mp3', title: '二', playing: true, progress: 0 }, []])
  f.deliver({ agentTavernAudio: { bgm: { ...lists.channel(), list: [{ url: 'https://a.test/x.mp3', title: 'x' }], index: 0, now: { playing: false, time: 30, duration: 60, at: 0 } }, ambient: { ...lists.channel(), now } } })
  await f.run(`globalThis.got = JSON.stringify(getCurrentAudio('bgm'))`)
  assert.deepEqual(JSON.parse(f.context.got), { src: 'https://a.test/x.mp3', title: 'x', playing: false, progress: 50 })
})

test('the page\'s own player answers its callers as it did', () => {
  cardAudio({ action: 'replace', type: 'bgm', list: [{ url: 'https://a.test/one.mp3' }] }, 'card')
  cardAudio({ action: 'append', type: 'bgm', list: [{ url: 'https://a.test/one.mp3' }, { url: 'https://a.test/two.mp3', title: '二' }] }, 'card')
  assert.deepEqual(cardAudio({ action: 'list', type: 'bgm' }), [{ url: 'https://a.test/one.mp3', title: 'one.mp3' }, { url: 'https://a.test/two.mp3', title: '二' }])
  cardAudio({ action: 'settings', type: 'bgm', settings: { volume: 400, mode: '没有' } })
  assert.deepEqual(cardAudio({ action: 'getSettings', type: 'bgm' }), { enabled: true, mode: 'repeat_all', muted: false, volume: 100 })
  cardAudio({ action: 'play', type: 'bgm', audio: { url: 'https://a.test/two.mp3' } }, 'card')
  assert.equal(cardAudio({ action: 'current', type: 'bgm' }).title, '二')
})

test('stopping a model call says at once whether this frame had it running', async () => {
  let done
  const f = frame({}, { answer: op => (op === 'generate' ? new Promise(resolve => { done = resolve }) : null) })
  await f.run(`globalThis.got = [stopGenerationById('a'), stopAllGeneration()]`)
  assert.deepEqual([...f.context.got], [false, true])
  await f.run(`generate({ generation_id: 'a', user_input: 'x' }); 1`)
  await settle(20)
  const asked = await f.run(`globalThis.got = stopGenerationById('a')`)
  assert.equal(f.context.got, true)
  assert.ok(asked.some(one => one.op === 'stopGenerate' && one.args.id === 'a'))
  done?.('')
})

test('only a frame whose code may ask is given them', () => {
  useFrameRegexes(() => LISTS)
  assert.deepEqual(frameHolds('<div>状态栏</div><script>getVariables()</script>', {}), {})
  assert.deepEqual(Object.keys(frameHolds('<script>formatAsTavernRegexedString(a, b, c)</script>', {})), ['regexes'])
  assert.deepEqual(Object.keys(frameHolds('<script>getCurrentAudio("bgm")</script>', {})), ['audio'])
  // Its code is not all here: with small regexes both; with a card's whole pages in them a message goes without, a script's window has them.
  assert.deepEqual(Object.keys(frameHolds('<script src="https://a.test/x.js"></script>', {})), ['regexes', 'audio'])
  useFrameRegexes(() => ({ ...LISTS, character: [script('page', '/x/', '<div>'.repeat(9000))] }))
  assert.deepEqual(Object.keys(frameHolds('<script src="https://a.test/x.js"></script>', {})), ['audio'])
  assert.deepEqual(Object.keys(frameHolds("import 'https://a.test/x.js'", { scriptFrame: '脚本' })), ['regexes', 'audio'])
  assert.deepEqual(Object.keys(frameHolds('getTavernRegexes()', {})), ['regexes'])
  useFrameRegexes(() => null)
})
