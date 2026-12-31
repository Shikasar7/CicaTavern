import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ROSTER_MAX, rosterBatches, rosterDraftRequest, mergeDrafts, chatMaterial, cleanFrame, cleanRoster, countTags, draftMaterial, flattenFrame, freeOutfitName, isFramePrompt, leadOf, lookWordsRequest, naiCharacters, parseFrame, parseLookWords, parseRosterChat, parseRosterDraft, rosterBrief, rosterChatRequest, withSomeone } from '../server/roster.mjs'
import { imagePromptRequest, naiRequest, takesReference, v45Model, withStyle } from '../server/media.mjs'

const ROSTER = cleanRoster([
  { id: 'nian0001', name: '沈念念', aliases: '念念, 小师妹', kind: 'girl', looks: 'black hair, hair bun, white ribbon, dark eyes, dimples', outfit: 'white and pale blue wudang robe' },
  { id: 'mu000001', name: '慕寒漪', kind: 'girl', looks: 'long silver hair, ice blue eyes, tall', outfit: 'white hanfu, sword' },
  { id: 'hero0001', name: '主角', kind: 'boy', player: true, looks: 'black hair, half updo, wooden hairpin, calm eyes, lean', outfit: 'white taoist robe, grey inner clothes' },
])

test('roster: entries cleaned, one player, names and aliases matched', () => {
  const cleaned = cleanRoster([
    { name: '  甲  ', kind: 'nope', player: true },
    { name: '乙', player: true },
    { name: '' },
    { name: '丙' },
    null,
  ])
  assert.equal(cleaned.length, 3)
  assert.equal(cleaned[0].name, '甲')
  assert.equal(cleaned[0].kind, 'girl')
  assert.equal(cleaned[0].player, true)
  assert.equal(cleaned[1].player, false, 'only one player entry')
  assert.match(cleaned[0].id, /^[a-z0-9]{10}$/)
  assert.throws(() => cleanRoster([{ name: '丁', lora: '../../secret.safetensors' }]), /LoRA/)

  const brief = rosterBrief(ROSTER, '大师兄')
  assert.match(brief, /\[沈念念\] girl; usual outfit: white and pale blue wudang robe/)
  assert.match(brief, /\[大师兄\] the player character, boy/, 'the player is named as the chat names them')
})

test('roster: the outfit new chats start in is kept while there is that one', () => {
  const wardrobe = [{ id: 'sleep1', name: '睡衣' }]
  const [entry] = cleanRoster([{ name: '念念', wardrobe, wearStart: 'sleep1' }])
  assert.equal(entry.wearStart, 'sleep1')
  for (const raw of [{ wardrobe }, { wardrobe, wearStart: '' }, { wardrobe, wearStart: 'gone01' }, { wearStart: 'sleep1' }]) assert.equal('wearStart' in cleanRoster([{ name: '念念', ...raw }])[0], false)
})

test('roster: an outfit\'s former names are kept, the last five, never the one it has now', () => {
  const was = ['睡衣', '一', '二', '【三】', '睡衣', '四', '', 3, '五', '丝绸睡衣']
  assert.deepEqual(cleanRoster([{ name: '念念', wardrobe: [{ id: 'sleep1', name: '丝绸睡衣', was }] }])[0].wardrobe[0].was, ['二', '三', '睡衣', '四', '五'])
  for (const none of [undefined, [], 'x', ['丝绸睡衣']]) assert.equal('was' in cleanRoster([{ name: '念念', wardrobe: [{ id: 'sleep1', name: '丝绸睡衣', was: none }] }])[0].wardrobe[0], false)
  assert.equal(freeOutfitName('泳装', new Set()), '泳装')
  assert.equal(freeOutfitName('泳装', new Set(['泳装', '泳装 2'])), '泳装 3')
  const long = '长'.repeat(20)
  assert.equal(freeOutfitName(long, new Set([long])), `${'长'.repeat(18)} 2`, 'still short enough to be a name')
})

test('an outfit, a 表情 or a 动作 in the player\'s words: asked for as its kind, the tags read out of whatever comes back', () => {
  const asked = lookWordsRequest({ kind: 'pose', name: '抱臂', text: '抱着手臂瞪人' }, { kind: 'girl', looks: 'long black hair' }).messages[0].content
  assert.match(asked, /a pose[\s\S]*long black hair[\s\S]*Name: 抱臂[\s\S]*抱着手臂瞪人[\s\S]*No clothes/)
  assert.doesNotMatch(lookWordsRequest({ kind: 'face', name: '坏笑', tags: 'smirk' }).messages[0].content, /Character|What the player|smirk/)
  assert.match(lookWordsRequest({ kind: 'outfit', name: '校服', text: '加一条红围巾', tags: 'sailor shirt' }).messages[0].content, /Its tags now: sailor shirt[\s\S]*加一条红围巾[\s\S]*keep the other tags/)
  for (const [answer, tags] of [
    ['smirk, raised eyebrow', 'smirk, raised eyebrow'],
    ['Smirk, raised eyebrow, :d.', 'Smirk, raised eyebrow, :d'],
    ['<think>smile, no</think>\nHere are the tags for 坏笑:\n\n```\nsmirk, raised eyebrow\n```\nHope this helps!', 'smirk, raised eyebrow'],
    ['**Tags:** `red gown`, gloves.', 'red gown, gloves'],
    ['Sure, here are the tags: red gown, gloves', 'red gown, gloves'],
    ['1. red gown\n2. long gloves\n3. red gown', 'red gown, long gloves'],
    ['{"tags": ["red gown", "gloves"]}', 'red gown, gloves'],
    ['["red gown", "gloves"]', 'red gown, gloves'],
    ['red gown，gloves，红色', 'red gown, gloves'],
    ['red gown, gloves\n\nI kept it to the clothes, as you asked for in the task.', 'red gown, gloves'],
    ['我不能写这个。', ''],
    ['Sorry, I cannot help with that.', ''],
    ['', ''],
    // A pose is told in long ones; a word or two with a full stop is an answer when there is no other.
    ['drawing sword, left hand gripping the scabbard at the waist, right hand on the hilt, body slightly turned, intense gaze', 'drawing sword, left hand gripping the scabbard at the waist, right hand on the hilt, body slightly turned, intense gaze'],
    ['arms crossed, weight on one leg, chin slightly raised, looking at viewer with a cold stare', 'arms crossed, weight on one leg, chin slightly raised, looking at viewer with a cold stare'],
    ['smirk, one eye closed.', 'smirk, one eye closed'],
    ['crossed arms.', 'crossed arms'],
    ['smirk, raised eyebrow\nHope this helps.', 'smirk, raised eyebrow'],
    // A helper that will not, or talks beside the tags, in as many pieces as a list has: nobody's clothes.
    ["I'm sorry, but I can't help with that request, as it violates my policy.", ''],
    ['I’m sorry, but I can’t write tags for this, since it asks for revealing clothing.', ''],
    ["I'm sorry, but I can't assist with creating sexualized content, even in tag form.", ''],
    ["I can't write that one, but I'd be happy to describe a modest swimsuit instead, or a summer dress.", ''],
    ["arms crossed, leaning on wall\nI've kept it to the pose only, without mentioning the face, hair or clothes.", 'arms crossed, leaning on wall'],
    ['She looks at the camera with her arms held up over her head, which I think fits, and it is a very good pose for a girl like this one', ''],
  ]) assert.equal(parseLookWords(answer), tags, answer)
  assert.ok(parseLookWords(Array.from({ length: 90 }, (_, i) => `tag${i}`).join(', ')).split(', ').length <= 30)
  assert.equal(parseLookWords('red gown, gloves', 10), 'red gown')
})

test('roster: a large cast with a picture for every form fits, the rest past the limit is left out', () => {
  assert.equal(ROSTER_MAX, 96)
  const many = Array.from({ length: ROSTER_MAX + 3 }, (_, i) => ({ id: `cast${String(i).padStart(4, '0')}`, name: `角色${i}` }))
  const kept = cleanRoster(many)
  assert.equal(kept.length, ROSTER_MAX)
  assert.equal(kept.at(-1).name, `角色${ROSTER_MAX - 1}`)
})

test('frame: cast lines parsed, looks filled in per character, nobody else named', () => {
  const text = [
    '场景: misty stone steps, dawn, low angle',
    '[念念] crouching, tying his leg wrap, sweet smile | left',
    '[大师兄] standing, looking down at her | 右',
    '[路人甲] a monk sweeping in the distance',
    '[沈念念] duplicate line ignored',
  ].join('\n')
  assert.ok(isFramePrompt(text))
  assert.ok(!isFramePrompt('1girl, smile'))
  const frame = parseFrame(text, ROSTER, '大师兄')
  assert.deepEqual(frame.characters.map(c => [c.entry.name, c.position]), [['沈念念', 'left'], ['主角', 'right']])
  assert.equal(frame.scene, 'misty stone steps, dawn, low angle, a monk sweeping in the distance, duplicate line ignored')
  assert.equal(countTags(frame.characters), '1girl, 1boy')

  const chars = naiCharacters(frame)
  assert.equal(chars[0].prompt, 'girl, black hair, hair bun, white ribbon, dark eyes, dimples, crouching, tying his leg wrap, sweet smile')
  assert.deepEqual([chars[0].x, chars[1].x, chars[0].positioned], [0.3, 0.7, true])

  assert.equal(
    flattenFrame(frame, 'tags'),
    '1girl, 1boy, misty stone steps, dawn, low angle, a monk sweeping in the distance, duplicate line ignored, black hair, hair bun, white ribbon, dark eyes, dimples, crouching, tying his leg wrap, sweet smile, black hair, half updo, wooden hairpin, calm eyes, lean, standing, looking down at her',
  )
  assert.match(flattenFrame(frame, 'natural'), /^misty stone steps.*\. A girl \(on the left\) with black hair.*: crouching/)

  const body = naiRequest({ model: 'nai-diffusion-5-full', prompt: 'base', negative: 'neg', width: 832, height: 1216, seed: 1, characters: chars })
  assert.equal(body.parameters.v4_prompt.use_coords, true)
  assert.deepEqual(body.parameters.v4_prompt.caption.char_captions[1], { char_caption: chars[1].prompt, centers: [{ x: 0.7, y: 0.5 }] })
  assert.equal(body.parameters.v4_negative_prompt.caption.char_captions.length, 2)
  assert.equal(body.parameters.characterPrompts.length, 2)
  assert.equal(body.parameters.director_reference_images, undefined)

  const withRef = naiRequest({ model: v45Model('nai-diffusion-5-full'), prompt: 'p', negative: 'n', width: 832, height: 1216, seed: 1, reference: { image: 'QUJD', fidelity: 0.8, style: false } })
  assert.equal(withRef.model, 'nai-diffusion-4-5-full')
  assert.equal(v45Model('nai-diffusion-5-curated'), 'nai-diffusion-4-5-curated')
  assert.deepEqual(withRef.parameters.director_reference_images, ['QUJD'])
  assert.equal(withRef.parameters.director_reference_descriptions[0].caption.base_caption, 'character')
  assert.deepEqual(withRef.parameters.director_reference_secondary_strength_values, [0.2])
  assert.deepEqual(withRef.parameters.director_reference_strength_values, [1])

  // V5's: a strength of its own, no fidelity, and whether the clothes in the picture come along (V4.5 has no word for it).
  const asked = (model, reference) => {
    const { parameters } = naiRequest({ model, prompt: 'p', negative: 'n', width: 832, height: 1216, seed: 1, reference: { image: 'QUJD', fidelity: 0.8, strength: 2.5, ...reference } })
    return [parameters.director_reference_descriptions[0].caption.base_caption, parameters.director_reference_strength_values[0], parameters.director_reference_secondary_strength_values[0]]
  }
  assert.deepEqual(asked('nai-diffusion-5-full', { style: false, keepOutfit: false }), ['character', 2.5, 0])
  assert.deepEqual(asked('nai-diffusion-5-curated', { style: false, keepOutfit: true }), ['character_mainoutfit', 2.5, 0])
  assert.deepEqual(asked('nai-diffusion-5-full', { style: true, keepOutfit: false }), ['character&style_anyoutfit', 2.5, 0])
  assert.deepEqual(asked('nai-diffusion-5-full', { style: true, keepOutfit: true }), ['character&style', 2.5, 0])
  assert.deepEqual(asked('nai-diffusion-4-5-full', { style: false, keepOutfit: true }), ['character', 1, 0.2])
  assert.deepEqual(asked('nai-diffusion-4-5-full', { style: true, keepOutfit: false }), ['character&style', 1, 0.2])
  assert.deepEqual(['nai-diffusion-5-full', 'nai-diffusion-4-5-curated', 'nai-diffusion-4-full', 'nai-diffusion-3'].map(takesReference), [true, true, false, false])
})

test('cast-format answers cleaned; style goes first in the scene line', () => {
  const answer = '<think>hmm</think>\nHere you go:\n```\n场景: forest, night\n- [沈念念] running, laughing | center\n[主角] chasing her\n```\nHope it helps!'
  assert.equal(cleanFrame(answer), '场景: forest, night\n[沈念念] running, laughing | center\n[主角] chasing her')
  assert.equal(cleanFrame('1girl, forest'), null)
  assert.equal(withStyle('场景: forest\n[沈念念] running', 'anime coloring', 'tags'), '场景: anime coloring, forest\n[沈念念] running')
  assert.equal(withStyle('[沈念念] running', 'anime coloring', 'tags'), '场景: anime coloring\n[沈念念] running')
  assert.equal(withStyle('1girl', 'anime coloring', 'tags'), 'anime coloring, 1girl')
  assert.equal(withStyle('1girl', 'anime coloring', 'natural'), '1girl')

  const request = imagePromptRequest({ card: { description: 'x' }, names: { char: '沈念念', user: '大师兄' }, reply: '……', input: '', state: {}, style: '', promptStyle: 'tags', roster: ROSTER })
  assert.match(request.messages[0].content, /<cast>\n- \[沈念念\]/)
  assert.match(request.messages[0].content, /Never describe their hair, eyes, face or body/)
  assert.doesNotMatch(request.messages[0].content, /Keep the character's looks consistent/)
  assert.match(request.messages[0].content, /Somebody is always in the picture: the people <latest_passage> shows at that moment/)
})

test('an illustration always has somebody in it: the card\'s own character joins an empty scene', () => {
  // The helper wrote only the setting (or an empty room as plain tags): 沈念念, the card's character, stands in it.
  assert.equal(withSomeone('场景: dark bedroom, messy bed, night', ROSTER, '大师兄', '沈念念 - 武当'), '场景: dark bedroom, messy bed, night\n[沈念念] white and pale blue wudang robe | center')
  assert.equal(withSomeone('scenery, no humans, bedroom', ROSTER, '大师兄', '武当'), '场景: scenery, bedroom\n[沈念念] white and pale blue wudang robe | center', 'no card name match: the first one who is not the player')
  assert.match(withSomeone('A quiet bedroom at night. No people.', ROSTER, '大师兄', '沈念念'), /^场景: A quiet bedroom at night\.?\n\[沈念念\] white and pale blue wudang robe \| center$/)
  // Posed by the scene alone: "bending over" is not drawn as someone standing and looking out.
  assert.equal(withSomeone('场景: bending over, looking down at the palm', ROSTER.map(entry => ({ ...entry, outfit: '' })), '大师兄', '沈念念'), '场景: bending over, looking down at the palm\n[沈念念] | center')
  // Somebody is already there: a [Name] line (the player counts), a head count, a person in the words.
  for (const prompt of ['场景: forest\n[主角] walking', '1girl, forest', 'A girl waits under the tree.', '场景: market\n[掌柜] counting coins']) {
    assert.equal(withSomeone(prompt, ROSTER, '大师兄', '沈念念'), prompt)
  }
  assert.equal(withSomeone('', ROSTER, '大师兄', '沈念念'), '', 'no prompt stays no prompt')
  assert.equal(withSomeone('bedroom', [], '大师兄', '沈念念'), 'bedroom', 'no cast: left to the instructions')
  // A [Name] line in bold is still a [Name] line.
  assert.equal(cleanFrame('**场景:** forest\n**[沈念念]** running'), '场景: forest\n[沈念念] running')
})

test('roster draft: material ranks looks-heavy entries first, JSON pulled out of chatter', () => {
  const card = {
    description: '武当山上的故事。',
    book: {
      entries: [
        { comment: '战斗', content: '境界与劲力相克。'.repeat(50), enabled: true },
        { comment: '慕寒漪', content: '蓬莱剑仙，银发冰眸，白衣佩剑，身材高挑。', enabled: true },
        { comment: '关掉的', content: '银发', enabled: false },
      ],
    },
  }
  const material = draftMaterial(card, [], 400)
  assert.ok(material.indexOf('慕寒漪') < material.indexOf('战斗') || !material.includes('战斗'))
  assert.ok(!material.includes('关掉的'))

  const roster = parseRosterDraft('好的：\n```json\n[{"name":"慕寒漪","kind":"girl","looks":"silver hair","outfit":"white hanfu"},{"name":"主角","kind":"boy","player":true,"id":"evil/../x"}]\n```')
  assert.deepEqual(roster.map(e => [e.name, e.player]), [['慕寒漪', false], ['主角', true]])
  assert.match(roster[1].id, /^[a-z0-9]{10}$/)
  assert.deepEqual(parseRosterDraft('no json here'), [])
})

test('leadOf: the one person, or the one besides the player', () => {
  const her = { id: 'a', player: false }
  const him = { id: 'b', player: true }
  const other = { id: 'c', player: false }
  assert.equal(leadOf([{ entry: her }]), her)
  assert.equal(leadOf([{ entry: him }]), him)
  assert.equal(leadOf([{ entry: her }, { entry: him }]), her)
  assert.equal(leadOf([{ entry: her }, { entry: other }]), null)
  assert.equal(leadOf([{ entry: her }, { entry: other }, { entry: him }]), null)
})

test('从对话里补充: the last turns as shown, newest kept when long; the request names who the list has', () => {
  const path = [
    { role: 'assistant', display: '开场。' },
    { role: 'user', text: '你好' },
    { role: 'assistant', display: '老周撑着船过来。', text: '老周撑着船过来。<state>{}</state>' },
    { role: 'user', text: '' },
  ]
  assert.equal(chatMaterial(path), '<reply>\n开场。\n</reply>\n\n<player>\n你好\n</player>\n\n<reply>\n老周撑着船过来。\n</reply>')
  assert.equal(chatMaterial(path, { turns: 1 }), '<reply>\n老周撑着船过来。\n</reply>', 'the newest turns')
  assert.equal(chatMaterial(path, { budget: 30 }), '<reply>\n老周撑着船过来。\n</reply>', 'over the budget: the newest kept')
  const request = rosterChatRequest('<reply>…</reply>', { cast: [{ name: '林雪', aliases: '雪儿, 林警官', player: false }, { name: '主角', aliases: '', player: true }], userName: '阿明', setting: '民国，上海' })
  const asked = request.messages[0].content
  assert.ok(asked.startsWith('<setting>\n民国，上海\n</setting>'))
  assert.ok(asked.includes('- 林雪 (also: 雪儿, 林警官)\n- 主角 = the player character (also: 阿明)\n'), 'the list with every name it goes by')
  assert.match(asked, /"fix": \[\{"name"/)
  assert.match(rosterChatRequest('x').messages[0].content, /\(nobody yet\)/)
})

test('从对话里补充: newcomers, and for the list\'s people the names the story calls them now; nobody gets a name that is taken', () => {
  const cast = [
    { id: 'aaaaaa01', name: '林清禾', aliases: '清禾', player: false },
    { id: 'aaaaaa02', name: '沈念念', aliases: '', player: false },
    { id: 'aaaaaa03', name: '主角', aliases: '', player: true },
  ]
  const found = {
    new: [
      { name: '老周', aliases: '船夫', kind: 'boy', looks: 'old man', outfit: 'straw hat' },
      { name: '小师妹', aliases: '沈念念', kind: 'girl', looks: 'pink hair' },
      { name: '阿明', kind: 'boy' },
      { name: '周伯', aliases: '老周', kind: 'boy' },
    ],
    fix: [
      { name: '林清禾', rename: '林青禾', aliases: '青禾, 林姑娘, 清禾' },
      { name: '主角', rename: '少爷', aliases: '少爷' },
      { name: '没这个人', aliases: '某人' },
      { name: '沈念念', aliases: '念念, 林姑娘' },
    ],
  }
  const { roster, fixes } = parseRosterChat(`<think>…</think>\n\`\`\`json\n${JSON.stringify(found)}\n\`\`\``, cast, '阿明')
  assert.deepEqual(roster.map(e => [e.name, e.player, e.lora]), [['老周', false, '']], 'one under a name the list has is that person; the player is nobody new; two under one name, the first')
  assert.deepEqual(fixes, [
    { id: 'aaaaaa01', name: '林清禾', rename: '林青禾', aliases: ['林清禾', '青禾', '林姑娘'] },
    { id: 'aaaaaa03', name: '主角', rename: '', aliases: ['少爷'] },
    { id: 'aaaaaa02', name: '沈念念', rename: '', aliases: ['念念', '小师妹'] },
  ], 'the old name kept when renamed; the player keeps its name; a name another already took goes to nobody')

  assert.deepEqual(parseRosterChat('[{"name":"老周","kind":"boy"}]', cast).roster.map(e => e.name), ['老周'], 'an array is the newcomers alone')
  assert.deepEqual(parseRosterChat('没有新人。', cast), { roster: [], fixes: [] })
  const many = Array.from({ length: 30 }, (_, i) => `外号${i}`).join(',')
  const full = parseRosterChat(JSON.stringify({ fix: [{ name: '沈念念', aliases: many }] }), [{ ...cast[1], aliases: '念念' }])
  assert.ok(full.fixes[0].aliases.length < 30 && `念念, ${full.fixes[0].aliases.join(', ')}`.length <= 120, 'as many as the field keeps')
})

const PASSAGE = '慕寒漪把剑放下，小师妹没有接话，念念只是低着头。'
const framed = (answer, passage = PASSAGE) => cleanFrame(answer, 'standard', { roster: ROSTER, userName: '大师兄', passage })

test('a cast line written a little differently is still that person: a list item, no brackets, a colon, a word for the player', () => {
  assert.equal(framed('场景: hall\n1. [沈念念] crying | left'), '场景: hall\n[沈念念] crying | left')
  assert.equal(framed('场景: hall\n- 慕寒漪: holding a sword'), '场景: hall\n[慕寒漪] holding a sword')
  assert.equal(framed('[场景] hall, night\n[沈念念]: crying'), '场景: hall, night\n[沈念念] crying')
  assert.equal(framed('[小师妹] crying'), '[沈念念] crying', 'an alias')
  assert.equal(framed('[慕寒漪姑娘] standing'), '[慕寒漪] standing', 'with more around the name')
  assert.equal(framed('[你] watching'), '[大师兄] watching')
  assert.equal(framed('hall: wide and dark\n[沈念念] crying'), '[沈念念] crying', 'a label that is nobody is no line of the format')
  assert.equal(framed('场景: hall\n沈念念 提着灯, crouching'), '场景: hall\n[沈念念] 提着灯, crouching', 'the name, then a space')
  assert.equal(cleanFrame('You stand in a hall', 'standard', { roster: ROSTER, userName: '大师兄', passage: PASSAGE }), null, 'a word for the player only counts in brackets')
  assert.equal(parseFrame('[沈念念]: crying | left', ROSTER, '大师兄').characters[0].action, 'crying')
})

test('a name nobody uses is the person the passage talks about, and one the story does use stays somebody off the list', () => {
  assert.equal(framed('[Gu Niannian] crying'), '[沈念念] crying', 'the most named in the passage')
  assert.equal(framed('[慕寒漪] standing\n[Name] crying'), '[慕寒漪] standing\n[沈念念] crying', 'someone in the frame already is not taken twice')
  assert.equal(framed('[Su Wan] crying', '窗外下着雨。'), '[Su Wan] crying', 'nobody to go by')
  assert.equal(framed('[老周] old man, limping', '老周走进雨里，慕寒漪看着他。'), '[老周] old man, limping')
  assert.deepEqual(parseFrame(framed('[Name] crying'), ROSTER, '大师兄').characters.map(c => c.entry.name), ['沈念念'])
})

test('nobody in the prompt: the person the passage is about, before the card\'s own character', () => {
  assert.match(withSomeone('场景: hall, night', ROSTER, '大师兄', '沈念念', '慕寒漪收了剑，慕寒漪转过身。'), /^场景: hall, night\n\[慕寒漪\] /)
  assert.match(withSomeone('场景: hall, night', ROSTER, '大师兄', '沈念念', '窗外下着雨。'), /\n\[沈念念\] /, 'nobody named: the card\'s own')
})

test('a prompt that left the format keeps its words and gets the looks of those the passage is about', () => {
  const tags = withSomeone('1girl, solo, crying, hall', ROSTER, '大师兄', '武当', PASSAGE)
  assert.equal(tags, '场景: 1girl, solo, crying, hall\n[沈念念]')
  const frame = parseFrame(tags, ROSTER, '大师兄')
  assert.match(flattenFrame(frame, 'tags'), /^1girl, 1girl, solo, crying, hall, black hair, hair bun/)
  const words = withSomeone('Two women stand in a dark hall, one holding a sword.', ROSTER, '大师兄', '武当', PASSAGE)
  assert.equal(words, '场景: Two women stand in a dark hall, one holding a sword.\n[沈念念]\n[慕寒漪]')
  assert.match(flattenFrame(parseFrame(words, ROSTER, '大师兄'), 'natural'), /^Two women stand in a dark hall, one holding a sword\. The girl has black hair.* The girl has long silver hair/)
  assert.equal(withSomeone('1girl, crying', ROSTER, '大师兄', '武当', '窗外下着雨。'), '1girl, crying', 'nobody on the list in the passage')
})

test('the cast\'s names may stay Chinese in an English prompt; without a cast nothing Chinese is asked for', () => {
  const asked = (roster = []) => { const request = imagePromptRequest({ card: { name: '林雪', description: '掌柜' }, names: { char: '林雪', user: '你' }, reply: '下雨了', roster, promptStyle: 'tags' }); return request.messages[0].content }
  assert.ok(!asked(ROSTER).includes('no Chinese'))
  assert.match(asked(ROSTER), /in English except the names in \[ \]/)
  assert.match(asked(ROSTER), /never romanized or translated/)
  assert.match(asked(), /no Chinese/)
  assert.match(asked(ROSTER), /A cast member who is not there stays out, even 林雪/)
  assert.ok(!/at least one/.test(asked(ROSTER)), 'nobody is added to fill the frame')
})

test('draft: a long single lore entry keeps all ten escaped profiles and skips disabled material', () => {
  const names = ['权和归', '姜崔来', '姜崔去', '尹行单', '司许', '时叙寒', '容柯', '边臣', '文在伊', '徐里安']
  const content = names.map((name, i) => '\\# ' + (i + 1) + ' ' + name + '\nappearance: ' + '发'.repeat(450)).join('\n')
  const { batches, truncated } = rosterBatches({ book: { entries: [{ content }, { content: 'disabled', enabled: false }] } })
  assert.equal(truncated, false)
  assert.equal(batches.length, 1)
  assert.ok(batches[0].includes(content))
  assert.ok(!batches[0].includes('disabled'))
  assert.doesNotMatch(rosterDraftRequest(batches[0], 0).messages[0].content, /At most 12/)
})

test('draft: split on numbered profiles, not within them; enforce both limits', () => {
  const profiles = Array.from({ length: 35 }, (_, i) => '# ' + (i + 1) + ' 姓名\n' + '眼'.repeat(800))
  const { batches, truncated } = rosterBatches({ description: profiles.join('\n') })
  assert.equal(truncated, false)
  assert.equal(batches.length, 3)
  for (const profile of profiles) assert.equal(batches.filter(b => b.includes(profile)).length, 1)
  const entries = Array.from({ length: 25 }, (_, i) => ({ content: '姓名' + i + '，银发' }))
  const short = rosterBatches({ book: { entries } })
  assert.equal(short.batches.length, 2)
  assert.ok(short.batches[1].includes('姓名24'))
  const many = rosterBatches({ description: Array.from({ length: 110 }, (_, i) => '# ' + i + ' 人').join('\n') })
  assert.equal(many.batches.length, 6)
  assert.ok(many.truncated)
  for (const n of [120000, 120001]) {
    const long = rosterBatches({}, [{ entries: [{ content: '文'.repeat(n) }] }])
    assert.equal(long.truncated, n > 120000)
    assert.ok(long.batches.every(b => b.length <= 30000))
    assert.equal(long.batches.join('').match(/文/g).length, 120000)
  }
})

test('draft: lore that is not about anybody\'s looks fills a request by its length, not sixteen entries at a time', () => {
  // Places and rules: 发, 眼, 衣, 穿 are in them as in any text (发现, 眼前, 衣服, 穿过), nobody is described.
  const lore = i => '地点' + i + '：旅人在这里发现一座旧城，眼前是穿过山谷的石桥，城里的人靠卖衣服和饰物为生。' + '规'.repeat(150)
  const entries = Array.from({ length: 100 }, (_, i) => ({ content: lore(i) }))
  const { batches, truncated } = rosterBatches({ book: { entries } })
  assert.equal(truncated, false)
  assert.equal(batches.length, 1, 'about 20,000 characters: one request, as before batches')
  for (let i = 0; i < 100; i++) assert.ok(batches[0].includes('地点' + i + '：'))
  // More than a request holds: the next one, still by length (30,000 a request).
  const longer = rosterBatches({ book: { entries: Array.from({ length: 250 }, (_, i) => ({ content: lore(i) })) } })
  assert.equal(longer.truncated, false)
  assert.equal(longer.batches.length, 2)
  // People described among the lore still count: sixteen of them to a request.
  const mixed = rosterBatches({ book: { entries: [...entries.slice(0, 40), ...Array.from({ length: 20 }, (_, i) => ({ content: '角色' + i + '：黑发，蓝色的眼睛' }))] } })
  assert.equal(mixed.truncated, false)
  assert.equal(mixed.batches.length, 2)
})

test('draft: merge aliases, player and missing clothes, keep more than 12 people', () => {
  const groups = [cleanRoster([{ name: '甲', aliases: '阿甲', looks: 'red hair' }, { name: '主角', player: true }]),
    cleanRoster([{ name: '阿甲', outfit: 'coat' }, { name: '乙', player: true }, ...Array.from({ length: 15 }, (_, i) => ({ name: '路人' + i }))])]
  const { roster, truncated } = mergeDrafts(groups)
  assert.equal(truncated, false)
  assert.equal(roster.length, 17)
  assert.equal(roster[0].outfit, 'coat')
  assert.equal(roster[0].looks, 'red hair')
  assert.equal(roster[1].name, '乙')
  assert.equal(roster.filter(e => e.player).length, 1)
})

test('draft: an alias two people share does not make them one person', () => {
  const { roster } = mergeDrafts([
    cleanRoster([{ name: '林晚', aliases: '姐姐, 晚晚', looks: 'black hair' }, { name: '苏青', aliases: '姐姐', looks: 'silver hair' }]),
    // A later section: the same alias again, a name that is another's alias, and an alias that is another's name.
    cleanRoster([{ name: '周岚', aliases: '姐姐', looks: 'red hair' }, { name: '晚晚', outfit: 'school uniform' }, { name: '青姐', aliases: '苏青', outfit: 'lab coat' }]),
  ])
  assert.deepEqual(roster.map(e => e.name), ['林晚', '苏青', '周岚'])
  assert.deepEqual(roster.map(e => e.looks), ['black hair', 'silver hair', 'red hair'])
  assert.equal(roster[0].outfit, 'school uniform')
  assert.equal(roster[1].outfit, 'lab coat')
  assert.match(roster[1].aliases, /青姐/)
})
