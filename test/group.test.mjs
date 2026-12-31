// 群聊显示 (plans/27): a reply cut into what is told and the lines each one says (web/shared/group.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { castOf, chatBeats, faceWord } from '../web/shared/group.js'
import { joinTwins, speakerNames } from '../web/shared/vn.js'

const names = speakerNames({
  char: '林雪', user: '沈梨',
  roster: [{ id: 'a', name: '林雪' }, { id: 'b', name: '沈念念', aliases: '念念' }, { id: 'c', name: '白芷', kind: 'girl' }, { id: 'p', name: '主角', player: true }],
})
const beats = (text, options) => chatBeats(text, names, options)
// [kind, who or '', words] for each beat.
const short = (text, options) => beats(text, options)?.map(beat => (beat.kind === 'say' ? ['say', beat.name, beat.text] : ['told', '', beat.text.trim()]))

test('marked lines become bubbles, the narration around them stays as written', () => {
  assert.deepEqual(short('夕阳从窗帘缝里漏进来。\n\n【林雪|开心】「你可算来了！」\n【念念|无语】「是一比一。」'), [
    ['told', '', '夕阳从窗帘缝里漏进来。'],
    ['say', '林雪', '你可算来了！'],
    ['say', '沈念念', '是一比一。'],
  ])
  const [, first] = beats('看。\n【林雪|开心】「你可算来了！」')
  assert.deepEqual({ id: first.id, face: first.face, player: first.player, open: first.open, cont: first.cont }, { id: 'a', face: 'happy', player: false, open: false, cont: false })
})

test('the same one speaking again with nothing told between: the bubble goes on without its name', () => {
  const said = beats('【林雪|开心】「你可算来了！」\n【林雪|微笑】「你投一票。」\n林雪眨眨眼。\n【林雪|微笑】「快点。」')
  assert.deepEqual(said.map(beat => beat.cont ?? null), [false, true, null, false])
})

test('a marked quote inside a paragraph cuts it in three; the colon before it goes', () => {
  assert.deepEqual(short('白芷没说话，把海报推过来：【白芷|得意】「……我画的。」然后低下头。'), [
    ['told', '', '白芷没说话，把海报推过来'],
    ['say', '白芷', '……我画的。'],
    ['told', '', '然后低下头。'],
  ])
})

test('a mark alone on its line names the quote on the next', () => {
  assert.deepEqual(short('【林雪|开心】\n「你可算来了！」'), [['say', '林雪', '你可算来了！']])
  assert.deepEqual(short('**【林雪｜开心】**\n「你可算来了！」'), [['say', '林雪', '你可算来了！']])
})

test('a script line (名字：台词) is a bubble only for a name the cast knows', () => {
  assert.deepEqual(short('白芷：「我画的。」她笑了。\n时间：傍晚'), [['say', '白芷', '我画的。'], ['told', '', '她笑了。\n时间：傍晚']])
  assert.equal(beats('时间：傍晚\n地点：活动室'), null)
})

test('an unmarked quote alone on its line goes by the visual novel\'s guess; one in a sentence stays in it', () => {
  assert.deepEqual(short('林雪放下杯子，轻声说：\n「你来啦。」'), [['told', '', '林雪放下杯子，轻声说'], ['say', '林雪', '你来啦。']])
  assert.equal(beats('她说：「好」，然后没人说话。'), null)
})

test('the player, and someone the cast has no entry for', () => {
  const [mine] = beats('【沈梨|微笑】「那我投猫。」')
  assert.deepEqual([mine.name, mine.player, mine.id], ['沈梨', true, 'p'])
  const [stranger] = beats('【掌柜|平静】「客官里边请。」')
  assert.deepEqual([stranger.name, stranger.id, stranger.player], ['掌柜', null, false])
  assert.deepEqual(castOf('念念', names), { name: '沈念念', id: 'b', player: false })
})

test('effects, CG, a change of clothes and a card\'s own status line are not speakers', () => {
  assert.deepEqual(short('【效果|震屏】\n【林雪|惊讶】「什么？」\n【换装|林雪|睡衣】'), [['say', '林雪', '什么？']])
  assert.equal(beats('【好感度：85｜心情：开心】'), null)
})

test('nothing anyone says the way it can tell: null (shown as it always was)', () => {
  assert.equal(beats('风停了。\n\n她没有回头。'), null)
  assert.equal(beats(''), null)
})

test('a reply coming in: a half-written mark never shows, a quote not closed yet is an open bubble', () => {
  assert.equal(beats('【林雪|开', { partial: true }), null)
  assert.equal(beats('【林雪|开心】', { partial: true }), null)
  const [open] = beats('【林雪|开心】「你可算来', { partial: true })
  assert.deepEqual([open.name, open.text, open.open], ['林雪', '你可算来', true])
  // A whole reply, every way it can stop halfway: never a throw, never half a mark in what is shown.
  const whole = '风从窗外吹进来。\n\n【林雪|开心】「你可算来了！」\n【念念|无语】\n「是一比一。」\n白芷：「我画的。」她笑了。'
  for (let i = 1; i <= whole.length; i++) {
    const cut = beats(whole.slice(0, i), { partial: true }) ?? []
    for (const beat of cut) assert.ok(!/【/.test(beat.text), `${i}: ${beat.text}`)
  }
})

test('the expression word by a name: none for calm or no mark', () => {
  assert.equal(faceWord('happy'), '开心')
  assert.equal(faceWord('neutral'), '')
  assert.equal(faceWord(null), '')
})

test('the turn asks for the group chat format where the chat has it on, instead of the visual novel\'s', async () => {
  const { buildTurnPrompt, groupFormat } = await import('../server/prompt.mjs')
  const names = { user: '沈梨', char: '林雪' }
  const turn = (marks, group) => buildTurnPrompt({ names, input: '嗨', marks, group, cgs: marks ? ['雨夜'] : [] })
  const on = turn(false, { names: ['林雪', '沈念念'] })
  assert.match(on, /<群聊格式>[\s\S]*【名字\|表情】「台词」[\s\S]*名字照这份名单写：林雪、沈念念[\s\S]*<\/群聊格式>/)
  assert.doesNotMatch(on, /【效果\|震屏】|<对白格式>/)
  // With the visual novel's format on too: this one, with its effects, and the card's CG after it.
  const both = turn(true, { names: ['林雪'] })
  assert.doesNotMatch(both, /<对白格式>/)
  assert.match(both, /<群聊格式>[\s\S]*【效果\|震屏】[\s\S]*<\/群聊格式>\n\n<CG>[\s\S]*雨夜/)
  assert.doesNotMatch(turn(true, null), /<群聊格式>/)
  // No cast to name: no list.
  assert.doesNotMatch(groupFormat({ names: [] }), /名单/)
  assert.equal(groupFormat({ names: Array.from({ length: 30 }, (_, i) => `人${i}`) }).match(/人\d+/g).length, 24)
})

test('a voice tag after a line goes with it (read aloud with its emotion), never into what is told between', () => {
  const said = beats('【伊芙琳|生气】「走。」[voice:严厉冷硬:]\n【伊芙琳|平静】「快点。」[voice:严厉冷硬:]\n\n希尔薇探出半边脸。')
  assert.deepEqual(said.map(beat => [beat.kind, beat.text, beat.quote ?? null, beat.cont ?? null]), [
    ['say', '走。', '「走。」[voice:严厉冷硬:]', false],
    ['say', '快点。', '「快点。」[voice:严厉冷硬:]', true],
    ['narration', '\n希尔薇探出半边脸。', null, null],
  ])
  // A script line with no quote marks is read as a line too.
  assert.equal(beats('白芷：我画的')[0].quote, '「我画的」')
})

test('表情包: a sticker sent is a beat of its own, after the line on its row, the same one\'s carrying on', () => {
  const said = beats('【林雪|开心】「好呀！」\n【表情包|林雪|比心】\n\n沈念念翻了个白眼。\n【表情包|念念|无语】\n【沈念念|平静】「随你。」【表情包|沈念念|嫌弃】')
  assert.deepEqual(said.map(beat => [beat.kind, beat.name ?? '', beat.mood ?? beat.text.trim(), beat.cont ?? null]), [
    ['say', '林雪', '好呀！', false],
    ['sticker', '林雪', '比心', true],
    ['narration', '', '沈念念翻了个白眼。', null],
    ['sticker', '沈念念', '无语', false],
    ['say', '沈念念', '随你。', true],
    ['sticker', '沈念念', '嫌弃', true],
  ])
  // A reply of stickers alone is a group chat's too; half a mark coming in shows nothing.
  assert.equal(beats('【表情包|林雪|害羞】')[0].kind, 'sticker')
  assert.equal(beats('【表情包|林雪|害', { partial: true }), null)
})

test('表情包: out of the text everywhere else (the story, the visual novel), a row it was alone on too', async () => {
  const { markSpeakers, splitLines } = await import('../web/shared/vn.js')
  assert.equal(markSpeakers('【林雪|开心】「好呀！」\n【表情包|林雪|比心】\n她笑了。'), '林雪：「好呀！」\n她笑了。')
  assert.deepEqual(splitLines('【林雪|开心】「好呀！」\n【表情包|林雪|比心】', { names }).map(beat => beat.plain), ['「好呀！」'])
  // One part only is no sticker of ours (a card's own 【表情|开心】).
  assert.equal(markSpeakers('【表情|开心】今天也很好。'), '【表情|开心】今天也很好。')
})

test('表情包: a mood written by the model, matched to one of the pack\'s', async () => {
  const { moodIn, cleanPack, sendable } = await import('../web/shared/stickers.js')
  const items = [{ id: 'a', mood: '开心', file: 'a.png' }, { id: 'b', mood: '害羞' }, { id: 'c', mood: '才不是', file: 'c.png' }]
  assert.equal(moodIn(items, '开心').id, 'a')
  assert.equal(moodIn(items, '哈哈大笑').id, 'a')
  assert.equal(moodIn(items, '脸红').id, 'b')
  assert.equal(moodIn(items, '脸红', { drawn: true }), null)
  assert.equal(moodIn(items, '才不是呢').id, 'c')
  assert.equal(moodIn(items, '困了'), null)
  assert.deepEqual(cleanPack({ style: 'x', items: [{ id: 'a', mood: ' 开心 ', file: '../x.png' }, { id: 'b', mood: '开心' }, { id: 'c', mood: '' }] }), { style: 'half', extra: '', items: [{ id: 'a', mood: '开心' }] })
  const roster = [{ id: 'p', name: '我', player: true }, { id: 'x', name: '林雪' }, { id: 'y', name: '白芷' }]
  assert.deepEqual(sendable({ p: { items: [{ mood: '开心', file: 'p.png' }] }, x: { items }, y: { items: [{ mood: '哭哭' }] } }, roster), { 林雪: ['开心', '才不是'] })
})

test('表情包: the turn offers only the moods with a picture, by name', async () => {
  const { groupFormat } = await import('../server/prompt.mjs')
  assert.match(groupFormat({ names: ['林雪'], stickers: { 林雪: ['开心', '才不是'] } }), /【表情包\|名字\|情绪】[\s\S]*能发的表情包：林雪：开心、才不是。/)
  assert.doesNotMatch(groupFormat({ names: ['林雪'], stickers: {} }), /表情包/)
})

test('表情包: a pack made, a picture put in, renamed, taken out, the pack deleted with its files', async t => {
  const { mkdtemp, rm, readdir } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const { createStore } = await import('../server/store.mjs')
  const { normalizeCard } = await import('../server/cards.mjs')
  const { createStickers, sendableStickers } = await import('../server/stickers.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-stickers-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ name: '社团' })
  card.media = { roster: [{ id: 'lx', name: '林雪' }, { id: 'me', name: '我', player: true }] }
  await store.saveCard(card)
  const stickers = createStickers(store)
  const made = await stickers.create(card.id, 'lx')
  assert.equal(made.packs.lx.items.length, 15)
  await assert.rejects(stickers.create(card.id, 'nobody'), /名单里没有/)
  const happy = made.packs.lx.items.find(item => item.mood === '开心')
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
  const set = await stickers.setPicture(card.id, 'lx', happy.id, png)
  const file = set.packs.lx.items.find(item => item.id === happy.id).file
  assert.ok(await stickers.readPicture(card.id, file))
  await assert.rejects(stickers.setPicture(card.id, 'lx', happy.id, Buffer.from('not a picture')), /PNG/)
  assert.deepEqual(await sendableStickers(store.dirs, await store.getCard(card.id)), { 林雪: ['开心'] })
  await assert.rejects(stickers.updateItem(card.id, 'lx', happy.id, { mood: '害羞' }), /已经有/)
  const renamed = await stickers.updateItem(card.id, 'lx', happy.id, { mood: '超开心' })
  assert.equal(renamed.packs.lx.items.find(item => item.id === happy.id).mood, '超开心')
  await stickers.addItem(card.id, 'lx', '才不是')
  await stickers.clearPicture(card.id, 'lx', happy.id)
  assert.equal(await stickers.readPicture(card.id, file), null)
  await stickers.setPicture(card.id, 'lx', happy.id, png)
  const gone = await stickers.remove(card.id, 'lx')
  assert.deepEqual(gone.packs, {})
  assert.deepEqual(await readdir(path.join(root, 'cards', card.id, 'stickers')), [])
})

test('一键画: drawn one at a time from the 名册 picture, missing or all but the locked; a failure says why; 停下; a restart leaves no slot waiting', async t => {
  const { mkdtemp, rm, mkdir, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const { createStore } = await import('../server/store.mjs')
  const { normalizeCard } = await import('../server/cards.mjs')
  const { createStickers } = await import('../server/stickers.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sticker-draw-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ name: '社团' })
  card.media = { roster: [{ id: 'lx', name: '林雪' }, { id: 'bz', name: '白芷' }] }
  await store.saveCard(card)
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
  const asked = []
  let fail = ''
  let release = null
  const media = {
    drawSticker: async (cardId, entryId, look, pack, base, signal, choice) => {
      asked.push([entryId, look.mood, look.tags ?? '', pack.style, choice.backend])
      if (release) await release
      if (fail && look.mood === fail) throw new Error('接口超时')
      return { buffer: png, backend: 'fake', note: '' }
    },
  }
  const stickers = createStickers(store, { media })
  await stickers.create(card.id, 'lx')
  await stickers.create(card.id, 'bz')
  // Nothing to draw from yet.
  await assert.rejects(stickers.draw(card.id, 'lx', 'missing'), /先给林雪画或上传立绘/)
  await mkdir(path.join(root, 'cards', card.id, 'roster'), { recursive: true })
  await writeFile(path.join(root, 'cards', card.id, 'roster', 'lx.png'), png)
  // Up to 10 s: a slow CI runner (Windows, under load) took longer than 2 s to finish the queue.
  const settle = async () => {
    for (let i = 0; i < 1000; i++) {
      const view = await stickers.view(card.id)
      if (!view.waiting) return view
      await new Promise(done => setTimeout(done, 10))
    }
    throw new Error('still drawing')
  }
  fail = '卖萌'
  const queued = await stickers.draw(card.id, 'lx', 'missing', { backend: 'comfy' })
  assert.equal(queued.queued, 15)
  assert.ok(queued.minutes >= 1)
  let view = await settle()
  assert.equal(asked.length, 15)
  assert.deepEqual(asked[0], ['lx', '开心', 'laughing, closed eyes, happy', 'half', 'comfy'])
  const items = view.packs.lx.items
  assert.equal(items.filter(item => item.file && item.source === 'drawn' && item.backend === 'fake').length, 14)
  assert.match(items.find(item => item.mood === '卖萌').error, /没画成：接口超时/)
  assert.equal(items.find(item => item.mood === '卖萌').state, 'failed')
  await assert.rejects(stickers.draw(card.id, 'lx', 'missing').then(() => stickers.draw(card.id, 'lx', 'missing')), /没有要画的了/)
  view = await settle()
  // 全部重画 leaves the locked one.
  fail = ''
  asked.length = 0
  const happy = view.packs.lx.items.find(item => item.mood === '开心')
  await stickers.updateItem(card.id, 'lx', happy.id, { locked: true })
  await stickers.draw(card.id, 'lx', 'all')
  // Looked at all the while: one finished at that very moment is not taken for one the app stopped in.
  for (let view = null; !view || view.waiting;) {
    view = await stickers.view(card.id)
    assert.deepEqual(view.packs.lx.items.filter(item => item.error), [])
  }
  assert.equal(asked.length, 14)
  assert.ok(!asked.some(([, mood]) => mood === '开心'))
  // 停下: the one being drawn finishes, the rest go back to waiting for nothing.
  let open
  release = new Promise(done => { open = done })
  asked.length = 0
  await stickers.draw(card.id, 'lx', 'all')
  const stopped = await stickers.stop(card.id, 'lx')
  assert.equal(stopped.packs.lx.items.filter(item => item.state === 'queued').length, 0)
  assert.equal(stopped.packs.lx.items.filter(item => item.state === 'drawing').length, 1)
  assert.equal(stopped.waiting, 1)
  open()
  release = null
  await settle()
  assert.equal(asked.length, 1)
  // A slot left waiting by an app that stopped: failed when next looked at.
  const left = (await stickers.view(card.id)).packs.lx.items[3]
  const kept = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(root, 'cards', card.id, 'stickers.json'), 'utf8'))
  kept.packs.lx.items[3].state = 'drawing'
  await writeFile(path.join(root, 'cards', card.id, 'stickers.json'), JSON.stringify(kept))
  const after = createStickers(store, { media })
  assert.match((await after.view(card.id)).packs.lx.items.find(item => item.id === left.id).error, /应用重启了/)
})

test('表情包 in the visual novel: one alone on its row goes with the line before it, a name and a mood', async () => {
  const { splitLines } = await import('../web/shared/vn.js')
  const steps = splitLines('【林雪|开心】「好呀！」\n【表情包|林雪|比心】\n她笑了。', { names })
  assert.deepEqual(steps.map(step => step.effects?.sticker ?? null), [[{ name: '林雪', mood: '比心' }], null])
  assert.deepEqual(splitLines('【表情包|林雪|比心】\n她笑了。', { names })[0].effects.sticker, [{ name: '林雪', mood: '比心' }])
})

test('群聊显示: a status row is not a line, someone named after a cast member is not them, a line over rows is one bubble', () => {
  const names = [{ name: '林雪', keys: ['林雪'], id: 'lx' }, { name: '林夏', keys: ['林夏'], player: true }]
  const kinds = text => chatBeats(text, names)?.map(beat => [beat.kind, beat.name ?? null, beat.text]) ?? null
  assert.deepEqual(kinds('林雪：好感度 60/100\n林雪：「你来了。」'), [['narration', null, '林雪：好感度 60/100'], ['say', '林雪', '你来了。']])
  const mother = chatBeats('【林夏的妈妈|微笑】「回来啦」', names)[0]
  assert.deepEqual([mother.name, mother.player, mother.id], ['林夏的妈妈', false, null])
  assert.equal(chatBeats('【林雪姐|微笑】「嗯」', names)[0].name, '林雪', 'a way of calling her is still her')
  assert.deepEqual(kinds('【林雪|平静】「第一段话。\n第二段话。」她停了停。'), [['say', '林雪', '第一段话。\n第二段话。'], ['narration', null, '她停了停。']])
  // A quote never closed does not take the rest of the reply with it.
  assert.deepEqual(kinds('【林雪|平静】「没收尾\n这是旁白。'), [['say', '林雪', '没收尾'], ['narration', null, '这是旁白。']])
})

test('群聊显示: someone drawn both ways (江离, 江离·男) is one person, and the chat says which face their bubble takes', () => {
  const roster = [{ id: 'j', name: '江离' }, { id: 'jm', name: '江离·男' }]
  const names = joinTwins(speakerNames({ char: '红尘客栈', user: '掌柜', roster, self: 'none' }), name => (name === '江离' ? '男' : ''))
  const beats = chatBeats('【江离|微笑】「回来了。」', names)
  assert.equal(beats.filter(beat => beat.kind === 'say').length, 1, 'one bubble, not two people')
  assert.equal(beats[0].name, '江离')
  assert.equal(beats[0].id, 'jm', 'the face is the one the chat chose')
  const plain = joinTwins(speakerNames({ char: '红尘客栈', user: '掌柜', roster, self: 'none' }), () => '')
  assert.equal(chatBeats('【江离|微笑】「回来了。」', plain)[0].id, 'j', 'none chosen: the bare name\'s own picture')
})
