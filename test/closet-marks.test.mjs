// 自己加的表情和动作 in the story (plans/85): a mark's word found among the speaker's own (web/shared/vn.js, group.js),
// kept on the stage (stage.js), offered by name in the turn's message (server/prompt.mjs, engine.mjs), labelled by the
// helper, and drawn in the group chat and on the status bar (web/group-chat.js, web/card-art.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { withMoods } from '../web/shared/closet.js'
import { castOf, chatBeats, faceWord } from '../web/shared/group.js'
import { dialogueFormatText, expressionRequest, parseExpressionLabels, stageAt } from '../web/shared/stage.js'
import { joinTwins, markFace, saidSex, speakerNames, splitLines, takeMarks } from '../web/shared/vn.js'
import { buildTurnPrompt, dialogueFormat, groupFormat } from '../server/prompt.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createStore } from '../server/store.mjs'
import { initTemplates } from '../server/template.mjs'

await initTemplates()
// The page's modules, from their folder; what draws and measures heads needs a browser, and none of it is asked here.
const web = new URL('../web/', import.meta.url).href
register(`data:text/javascript,${encodeURIComponent(`export function resolve(specifier, context, next) {
  if (specifier === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const lang = "zh"; export const zh = x => x; export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), "")' }
  if (specifier === '/game-look.js') return { shortCircuit: true, url: 'data:text/javascript,export const headIn = async () => null' }
  return next(specifier.startsWith('/') && !specifier.startsWith('//') ? ${JSON.stringify(web)} + specifier.slice(1) : specifier, context)
}`)}`)

const GRIN = 'xaaaaaaaaa'
const ARMS = 'xbbbbbbbbb'
const SWORD = 'xccccccccc'
const pic = name => ({ file: `${name}.png` })
const roster = [
  { id: 'nian01', name: '沈念念', aliases: '念念、师妹', kind: 'girl', wardrobe: [{ id: 'gown01', name: '礼服', tags: 'gown', when: '' }] },
  { id: 'lan001', name: '沈岚', kind: 'girl' },
  { id: 'me0001', name: '主角', player: true },
]
const moods = {
  nian01: [{ id: GRIN, name: '坏笑', kind: 'face', tags: 'smirk' }, { id: ARMS, name: '抱臂', kind: 'pose', tags: 'crossed arms' }],
  me0001: [{ id: SWORD, name: '拔剑', kind: 'pose', tags: 'drawing a sword' }],
}
const plainNames = () => speakerNames({ char: '听雨楼', user: '阿明', roster, self: 'none' })
const names = withMoods(plainNames(), { moods })
const faces = (text, options = {}) => splitLines(text, { names, ...options }).filter(line => line.kind === 'dialogue').map(line => [line.speaker, line.expression ?? null])
const bubbles = (text, options = {}, cast = names) => chatBeats(text, cast, options)?.filter(beat => beat.kind === 'say').map(beat => [beat.name, beat.face])

test('a mark keeps its word as written; whose word it is decides what it means', () => {
  assert.deepEqual(takeMarks('【念念| 坏笑 】「哼。」').says, [{ at: 0, name: '念念', face: 'smile', word: '坏笑' }])
  assert.deepEqual(takeMarks('【沈念念|抱臂】').lone, { name: '沈念念', face: null, word: '抱臂' })
  const nian = names.find(entry => entry.name === '沈念念')
  assert.equal(markFace({ face: 'smile', word: '坏笑' }, nian), GRIN)
  assert.equal(markFace({ face: 'smile', word: '坏笑' }, { name: '沈岚' }), 'smile')
  assert.equal(markFace({ face: 'smile', word: '坏笑' }, undefined), 'smile')
})

test('the visual novel: her own by its very name, by any name of hers; a near word and other people as before', () => {
  assert.deepEqual(faces([
    '【沈念念|坏笑】「哼。」',
    '【念念|抱臂】「等你很久了。」',
    '【师妹|微笑】「师兄。」',
    '【沈念念|苦笑】「唉。」',
    '【沈念念|冷冰冰】「嗯。」',
    '【沈念念|】「哦。」',
    '【沈岚|坏笑】「有意思。」',
    '【沈岚|抱臂】「说吧。」',
    '【小满|坏笑】「嘿。」',
    '【阿明|拔剑】「退后！」',
  ].join('\n')), [
    ['沈念念', GRIN], ['沈念念', ARMS], ['沈念念', 'smile'], ['沈念念', 'smile'], ['沈念念', null], ['沈念念', null],
    ['沈岚', 'smile'], ['沈岚', null], ['小满', 'smile'], ['阿明', SWORD],
  ])
})

test('a mark alone on its row gives the next quote her own face, in the visual novel and in the group chat', () => {
  const text = '【念念|抱臂】\n「等你很久了。」\n她转过身。\n**【沈念念｜坏笑】**：\n「走吧。」'
  assert.deepEqual(faces(text), [['沈念念', ARMS], ['沈念念', GRIN]])
  assert.deepEqual(bubbles(text), [['沈念念', ARMS], ['沈念念', GRIN]])
})

test('a reply coming in: the face is hers as soon as her line is there, and no half mark is ever shown', () => {
  const whole = '【沈念念|坏笑】「你来啦。」\n【沈念念|抱臂】\n「坐吧。」'
  for (let i = 1; i <= whole.length; i++) {
    const part = whole.slice(0, i)
    const lines = splitLines(part, { names, partial: true })
    for (const line of lines) assert.doesNotMatch(line.plain, /【/, part)
    // The visual novel takes a quote for one once it is closed.
    if (part.includes('」')) assert.equal(lines[0].expression, GRIN, part)
    const said = (chatBeats(part, names, { partial: true }) ?? []).filter(beat => beat.kind === 'say')
    for (const beat of said) assert.doesNotMatch(beat.text, /【/, part)
    if (part.includes('「你来啦。')) assert.equal(said[0].face, GRIN, part)
  }
  assert.deepEqual(faces(whole, { partial: true }), [['沈念念', GRIN], ['沈念念', ARMS]])
})

test('the group chat: a bubble\'s face among the speaker\'s own, and the word shown by the name', () => {
  assert.deepEqual(bubbles('【念念|坏笑】「猜猜看。」\n【沈岚|坏笑】「不猜。」\n【掌柜|抱臂】「两位。」'), [['沈念念', GRIN], ['沈岚', 'smile'], ['掌柜', null]])
  assert.deepEqual(castOf('念念', names), { name: '沈念念', id: 'nian01', player: false })
  assert.deepEqual([faceWord(GRIN, moods.nian01), faceWord(GRIN), faceWord(GRIN, null), faceWord('happy', moods.nian01), faceWord('neutral', moods.nian01)], ['坏笑', '', '', '开心', ''])
})

test('someone drawn both ways: the marks find the moods of the one the chat chose', () => {
  const twins = [{ id: 'jiang1', name: '江离' }, { id: 'jiang2', name: '江离·男' }]
  const cast = sex => withMoods(joinTwins(speakerNames({ char: '客栈', user: '阿明', roster: twins, self: 'none' }), name => (name === '江离' ? sex : '')), { moods: { jiang2: moods.nian01 } })
  assert.deepEqual(bubbles('【江离|坏笑】「来了。」', {}, cast('男')), [['江离', GRIN]])
  assert.deepEqual(bubbles('【江离|坏笑】「来了。」', {}, cast('')), [['江离', 'smile']])
})

test('names without moods read a reply exactly as before', () => {
  const text = '【沈念念|坏笑】「哼。」\n她走开了。\n【念念|抱臂】\n「等你。」'
  assert.deepEqual(splitLines(text, { names: plainNames() }), splitLines(text, { names }).map(({ expression, ...line }) => ({ ...line, ...(expression === GRIN ? { expression: 'smile' } : {}) })))
  assert.deepEqual(bubbles(text, {}, plainNames()), [['沈念念', 'smile'], ['沈念念', null]])
})

test('the stage: one of her own is kept till her lines show another, from a mark or the helper\'s label', () => {
  const steps = splitLines('【沈念念|抱臂】「你来了。」\n【念念|】「坐。」\n【沈岚|微笑】「喝茶。」\n【沈念念|生气】「不喝。」', { names }).map(line => ({ type: 'line', ...line }))
  const at = (index, labels = null) => stageAt(steps, index, { names, labels }).members.map(member => [member.name, member.expression])
  assert.deepEqual(at(0), [['沈念念', ARMS]])
  assert.deepEqual(at(2), [['沈念念', ARMS], ['沈岚', 'smile']])
  assert.deepEqual(at(3), [['沈念念', 'angry'], ['沈岚', 'smile']])
  assert.deepEqual(at(1, [null, GRIN]), [['沈念念', GRIN]], 'a label where the line has no mark')
  assert.deepEqual(at(1, ['sad', 'xNOTANID', null]), [['沈念念', ARMS]], 'the mark before the label; no face, nothing')
})

test('the stage: one of her own with no picture gives way to the label or the narration', () => {
  const steps = splitLines('【沈念念|抱臂】「哼，不理你了。」她气得别过脸去。', { names }).map(line => ({ type: 'line', ...line }))
  const at = (options = {}) => stageAt(steps, 0, { names, ...options }).members[0].expression
  assert.equal(at(), ARMS)
  const asked = []
  assert.equal(at({ shows: (name, face) => (asked.push([name, face]), false) }), 'angry')
  assert.deepEqual(asked, [['沈念念', ARMS]])
  const shows = (_, face) => face === GRIN
  assert.equal(at({ shows, labels: [GRIN] }), GRIN)
  assert.equal(at({ shows, labels: ['sad'] }), 'sad', 'one of the eight is never asked about')
  const quiet = splitLines(`【沈念念|坏笑】「好。」\n【沈念念|抱臂】「嗯。」`, { names }).map(line => ({ type: 'line', ...line }))
  assert.equal(stageAt(quiet, 1, { names, shows }).members[0].expression, ARMS, 'nothing else says one: the plain 立绘, not the face before')
  const plain = splitLines('【沈念念|微笑】「好。」', { names }).map(line => ({ type: 'line', ...line }))
  assert.equal(stageAt(plain, 0, { names, shows: () => false }).members[0].expression, 'smile')
})

const OWN = '除了上面的表情，下面的人物还可以用自己的，别人不能用：沈念念：坏笑、抱臂；沈岚：叹气。这些词照抄，每句只写一个，是动作的也写在表情的位置，例如【沈念念|坏笑】「……」。'
const offered = { 沈念念: ['坏笑', '抱臂'], 沈岚: ['叹气'], 小满: [] }

test('both formats say who may use which words of their own, after the eight; with none, not a word changes', () => {
  for (const [ask, first] of [[dialogueFormatText, '<对白格式>'], [dialogueFormat, '<对白格式>'], [groupFormat, '<群聊格式>']]) {
    const before = ask().split('\n')
    assert.equal(before[0], first)
    const lines = ask({ moods: offered }).split('\n')
    assert.equal(lines[2], OWN)
    assert.deepEqual(lines.filter((_, i) => i !== 2), before)
    for (const none of [{}, null, { 沈念念: [] }]) assert.equal(ask({ moods: none }), ask())
  }
  assert.equal(groupFormat({ names: ['沈念念'], moods: offered }).split('\n')[2], OWN, 'before the list of names')
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`人${i}`, ['笑']]))
  assert.equal(dialogueFormatText({ moods: many }).match(/人\d+：/g).length, 24)
})

test('the turn\'s message: offered with either format, once, and never without one', () => {
  const turn = options => buildTurnPrompt({ names: { char: '听雨楼', user: '阿明' }, input: '嗨', moods: offered, ...options })
  assert.match(turn({ marks: true }), /<对白格式>[\s\S]*沈念念：坏笑、抱臂[\s\S]*<\/对白格式>/)
  assert.equal(turn({ marks: true, group: { names: ['沈念念'] } }).split(OWN).length, 2)
  assert.doesNotMatch(turn({}), /坏笑/)
  assert.doesNotMatch(turn({ marks: 'cg', cgs: ['雨夜'] }), /坏笑/)
})

test('the helper\'s labels: her own offered by id with the name, to those who speak; an id only of those given', () => {
  const lines = [{ speaker: '沈念念', text: '「猜猜看。」' }, null, { speaker: '沈岚', text: '「不猜。」' }]
  const own = { 沈念念: moods.nian01, 沈岚: [{ id: 'smile', name: '别的' }, null], 阿明: moods.me0001 }
  const asked = expressionRequest(lines, own).messages[0].content
  assert.match(asked, new RegExp(`instead:\\n沈念念: ${GRIN} \\(坏笑\\), ${ARMS} \\(抱臂\\)\\nReply with one line`))
  assert.doesNotMatch(asked, /拔剑|别的/)
  for (const none of [undefined, null, {}, { 阿明: moods.me0001 }, 'x', { 沈念念: 3 }]) assert.deepEqual(expressionRequest(lines, none), expressionRequest(lines))
  assert.deepEqual(parseExpressionLabels(`0: ${GRIN}\n1: xzzzzzzzzz\n2: smile`, 3, own), [GRIN, null, 'smile'])
  assert.deepEqual(parseExpressionLabels(`0: ${GRIN}\n2: Sad`, 3), [null, null, 'sad'])
})

/** An app of its own with the cast above, its card's closet and pictures as given: preview(options) → the turn's message. */
async function story(t, { closet, outfits = {}, cast = roster, cover = null } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-moods-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '听雨楼', description: '楼里有一对姐妹。', first_mes: '雨打芭蕉。' } })
  card.media = { ...card.media, roster: cast }
  if (cover) card.cover = cover
  await store.saveCard(card)
  const folder = path.join(root, 'cards', card.id)
  await mkdir(folder, { recursive: true })
  if (closet !== undefined) await writeFile(path.join(folder, 'closet.json'), typeof closet === 'string' ? closet : JSON.stringify(closet))
  await writeFile(path.join(folder, 'sprites.json'), JSON.stringify({ sprites: {}, expressions: {}, outfits }))
  const engine = createEngine(store, { proxy: null })
  const chat = await createChat(store, card.id)
  chat.names = { ...chat.names, user: '阿明' }
  await store.saveChat(chat)
  const change = async fn => {
    const now = await store.getChat(chat.id)
    fn(now)
    await store.saveChat(now)
  }
  return { folder, change, preview: async options => (await engine.previewTurn(chat.id, { parentId: 'root', input: '坐下', ...options })).prompt }
}

const CLOSET = { moods, own: { nian01: { [GRIN]: pic('grin') }, me0001: { [SWORD]: pic('sword') } }, dressed: { nian01: { gown01: { [ARMS]: pic('gown-arms') } } } }

test('a turn: those with a picture in what she wears now, by the names the marks use, and only when marks are asked for', async t => {
  const { change, preview } = await story(t, { closet: CLOSET, outfits: { nian01: { gown01: pic('gown') } } })
  // The visual novel's format has no list of names: the player's own goes by the name they play under.
  assert.match(await preview({ marks: true }), /别人不能用：沈念念：坏笑；阿明：拔剑。/)
  assert.doesNotMatch(await preview({}), /坏笑|拔剑/)
  // In other clothes, what those have.
  await change(chat => { chat.nodes.root.wear = { nian01: { id: 'gown01', name: '礼服' } } })
  assert.match(await preview({ marks: true }), /别人不能用：沈念念：抱臂；阿明：拔剑。/)
  // The group chat's list of names leaves the player out, and so does this.
  await change(chat => { chat.group = { on: true } })
  assert.match(await preview({}), /<群聊格式>[\s\S]*别人不能用：沈念念：抱臂。[\s\S]*名字照这份名单写：沈念念、沈岚；/)
})

test('someone drawn both ways: told of once, under the name the story uses, with the moods of the way the variables say', async t => {
  const cast = [{ id: 'jiang1', name: '江离' }, { id: 'jiang2', name: '江离·男' }, { id: 'anna01', name: '安娜' }, { id: 'anna02', name: '安娜·李' }]
  const all = { jiang1: [moods.nian01[0]], jiang2: moods.me0001, anna01: [{ id: 'xddddddddd', name: '叹气', kind: 'face', tags: 'sigh' }], anna02: [{ id: 'xeeeeeeeee', name: '挑眉', kind: 'face', tags: 'raised eyebrow' }] }
  const own = Object.fromEntries(Object.entries(all).map(([id, [mood]]) => [id, { [mood.id]: pic(id) }]))
  const { change, preview } = await story(t, { cast, closet: { moods: all, own, dressed: {} } })
  const others = '安娜：叹气；安娜·李：挑眉。'
  const told = async () => /别人不能用：(.*?。)/.exec(await preview({ marks: true }))[1]
  assert.equal(await told(), `江离：坏笑；${others}`, 'nothing says he is the other')
  await change(chat => { chat.nodes.root.state = { 故人: { 江离: { 性别: '男' } } } })
  assert.equal(await told(), `江离：拔剑；${others}`)
  await change(chat => { chat.nodes.root.state = { 江离: { 性别: '女' } } })
  assert.equal(await told(), `江离：坏笑；${others}`)
})

test('what the variables say someone is: where a choice on the cover points, else a 性别 under their name', () => {
  const choices = [{ who: '江离', path: '故人.性别' }]
  assert.equal(saidSex(choices, { 故人: { 性别: ['男', '江离是男是女'] }, 江离: { 性别: '女' } }, '江离'), '男')
  assert.equal(saidSex(choices, { 江离: { 性别: ' 女 ' } }, '江离'), '女')
  assert.equal(saidSex(null, { 众人: { 江离: { gender: '男' } } }, '江离'), '男')
  for (const state of [null, {}, { 江离: '男' }, { a: { b: { c: { d: { e: { 江离: { 性别: '男' } } } } } } }]) assert.equal(saidSex(undefined, state, '江离'), '')
})

test('a turn without a closet, with nothing drawn, or with a closet.json nobody can read says what it always did', async t => {
  const { preview: plain } = await story(t)
  const wanted = await plain({ marks: true })
  assert.match(wanted, /<对白格式>/)
  for (const closet of [{ moods, own: {}, dressed: {} }, '{"moods":', '[]', { moods: 3, own: 'x', dressed: [] }]) {
    const { preview } = await story(t, { closet })
    assert.equal(await preview({ marks: true }), wanted, JSON.stringify(closet))
  }
  const { folder, preview } = await story(t, { closet: CLOSET })
  await writeFile(path.join(folder, 'sprites.json'), 'broken')
  assert.match(await preview({ marks: true }), /沈念念：坏笑/, 'the pictures\' list broken: as if in the usual clothes')
  assert.ok((await readdir(folder)).includes('closet.json'))
})

/** card-art.js over a server that answers with these: its views once everything has come in. */
async function pictures(answers) {
  const { initCardArt } = await import('../web/card-art.js')
  let loaded
  const ready = new Promise(resolve => { loaded = resolve })
  const art = initCardArt({ api: async address => answers[address.split('/').at(-1)] ?? {}, onLoaded: loaded, sexIn: () => '' })
  art.cast({ id: 'c1' }, null)
  await ready
  return art
}

const VIEW = { sprites: { nian01: pic('nian'), lan001: pic('lan') }, expressions: { nian01: { smile: pic('nian-smile') } }, outfits: { nian01: { gown01: pic('gown') } }, closet: CLOSET }
const card = { id: 'c1', name: '听雨楼' }
const chat = { names: { char: '听雨楼', user: '阿明' }, path: [] }

test('the group chat\'s bubble: her own mood\'s name beside hers, the face the 立绘 as ever', async () => {
  const art = await pictures({ media: { roster, cardSelf: 'none' }, sprites: VIEW })
  const { bubbleHtml } = await import('../web/group-chat.js')
  const cast = art.cast(card, chat)
  const beats = chatBeats('【念念|坏笑】「猜猜看。」\n【沈岚|坏笑】「不猜。」', cast.names)
  const html = beats.map(beat => bubbleHtml(beat, beat.quote, cast, text => String(text)))
  assert.match(html[0], /data-face="坏笑">沈念念</)
  assert.match(html[0], /\/api\/sprites\/c1\/nian\.png/)
  assert.match(html[1], /data-face="微笑">沈岚</)
})

test('the bubbles are drawn again when a mood is renamed, not for a card that has none', async () => {
  const stamp = async closet => (await pictures({ media: { roster, cardSelf: 'none' }, sprites: { ...VIEW, closet } })).cast(card, chat).stamp
  const renamed = { ...CLOSET, moods: { ...moods, nian01: [{ ...moods.nian01[0], name: '偷笑' }, moods.nian01[1]] } }
  assert.notEqual(await stamp(CLOSET), await stamp(renamed))
  assert.equal(await stamp(undefined), await stamp({ moods: {}, own: {}, dressed: {} }))
})

test('the status bar\'s portrait: a mood the card\'s variable names, the nearest of the eight without its picture, else as before', async () => {
  const art = await pictures({ media: { roster, cardSelf: 'none' }, sprites: VIEW })
  const spec = { portrait: true, fields: [{ path: '沈念念.心情', label: '心情', show: 'text' }] }
  const shown = mood => art.barArt(card, spec, chat, { state: { 沈念念: { 心情: mood } } }).portrait
  assert.equal(shown('坏笑'), '/api/sprites/c1/grin.png')
  assert.equal(shown('苦笑'), '/api/sprites/c1/nian-smile.png')
  assert.equal(shown('抱臂'), '/api/sprites/c1/nian.png', 'drawn only in the gown, which the bar has never followed')
  assert.equal(shown('生气'), '/api/sprites/c1/nian.png')
  assert.equal(shown(3), '/api/sprites/c1/nian.png')
})
