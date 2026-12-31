// A card's cast for pictures: who can appear, their fixed looks and an
// optional reference picture each (one entry may be the player character).
// The helper model only says who is in the frame and what they do, as
//   场景: <setting, camera, light>
//   [沈念念] <outfit now, pose, action, expression> | left
// and the looks are filled in from here, so a face stays the same picture
// after picture and several people in one frame do not swap features.
import { randomBytes } from 'node:crypto'
import { WARDROBE_MAX } from '../web/shared/closet.js'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

// Enough for a large cast and creatures with a picture for every form (a form takes the picture of the entry named like it).
export const ROSTER_MAX = 96
const KINDS = ['girl', 'boy', 'other']
const ID = /^[a-z0-9]{6,16}$/
// At most this many [Name] lines are used; more people go unnamed into the scene.
const FRAME_MAX = 6

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** A LoRA file name from ComfyUI's loras folder, or ''. */
export function cleanLora(value) {
  const lora = text(value, 200)
  if (lora && (!/\.(safetensors|pt|ckpt)$/i.test(lora) || /(^|[\\/])\.\.([\\/]|$)/.test(lora))) throw httpError(400, msg`LoRA 要填 ComfyUI loras 文件夹里的文件名（.safetensors）`)
  return lora
}

export function cleanStrength(value, fallback = 0.8) {
  const strength = Number(value)
  return Number.isFinite(strength) ? Math.min(2, Math.max(0, Math.round(strength * 100) / 100)) : fallback
}

// How loud a cast member is read, in percent of what the voice gives after levelling (web/media.js): 100 is left unsaid.
export const VOLUME_MIN = 25
export const VOLUME_MAX = 200

/** A cast member's 默认语气: a few words on how to say their lines, as a reply's voice tag would (no brackets, no colon). */
export const TONE_MAX = 40
export function cleanTone(value) {
  return typeof value === 'string' ? value.replace(/[[\]【】:：]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TONE_MAX) : ''
}

/** A cast member's 音量 in percent, whole and within VOLUME_MIN–VOLUME_MAX; 100 when it is not a number. */
export function cleanVolume(value) {
  const volume = Number(value)
  return Number.isFinite(volume) ? Math.min(VOLUME_MAX, Math.max(VOLUME_MIN, Math.round(volume))) : 100
}

// 衣柜 (wear.mjs): what they can wear besides the usual outfit.
export { WARDROBE_MAX }

/** An outfit's name as the marks and the lists can carry it (【换装|名字|套名】). */
export const cleanOutfitName = value => text(value, 20).replace(/[【】|｜；;、，,（）()\n]/g, '').trim()

// How many of an outfit's former names are kept (`was`).
const FORMER_MAX = 5

/** An outfit's name when it is free, else with the next number that is (泳装 → 泳装 2), still short enough to be one. */
export function freeOutfitName(name, taken) {
  for (let n = 2, next = name; ; n++) {
    if (!taken.has(next)) return next
    next = `${name.slice(0, 20 - ` ${n}`.length).trim()} ${n}`
  }
}

/**
 * Outfits about to take the place of `before` (the same ones by id): a name that changed is kept in `was`, for the marks
 * the story already has (【换装|念念|睡衣】) and the chats that name it. A form that sends the list back does not send it.
 */
export function withFormerNames(wardrobe, before) {
  return wardrobe.map(item => {
    const old = item?.id ? (before ?? []).find(one => one.id === item.id) : null
    return old ? { ...item, was: [...(old.was ?? []), ...(Array.isArray(item.was) ? item.was : []), old.name] } : item
  })
}

/**
 * A cast member as a page sends them back, with what its form says nothing of kept from `before`, the saved one: 新对话
 * 默认穿 (set in the 换装间), 取景 (set in 立绘; null takes it back), outfits' former names, and the outfits put in since the form was read, on another device or in
 * another tab: `knownOutfits`, the ids the form has had, tells those from the ones taken out in it.
 */
export function keptBeside(entry, before) {
  if (!entry || typeof entry !== 'object' || !before) return entry
  const sent = (Array.isArray(entry.wardrobe) ? entry.wardrobe : []).filter(item => item && typeof item === 'object')
  const known = Array.isArray(entry.knownOutfits) ? new Set([...entry.knownOutfits, ...sent.map(item => item.id)]) : null
  const names = new Set(sent.map(item => cleanOutfitName(item.name)))
  const since = known ? (before.wardrobe ?? []).filter(item => !known.has(item.id)).map(item => {
    const name = freeOutfitName(item.name, names)
    names.add(name)
    return { ...item, name }
  }) : []
  return {
    ...entry,
    wardrobe: withFormerNames([...sent, ...since], before.wardrobe),
    ...(entry.wearStart === undefined && before.wearStart ? { wearStart: before.wearStart } : {}),
    ...(entry.whole === undefined && typeof before.whole === 'boolean' ? { whole: before.whole } : {}),
  }
}

/** The names an outfit had before, newest last, without the one it has now. */
function cleanFormer(input, name) {
  const names = (Array.isArray(input) ? input : []).map(cleanOutfitName).filter(one => one && one !== name)
  return names.filter((one, i) => names.lastIndexOf(one) === i).slice(-FORMER_MAX)
}

/**
 * A cast member's other outfits: { id, name, tags, when, was? }, each with a name of its own (平时 is the usual one's).
 * `was`: the names it had before (withFormerNames), which the story's older marks still say.
 */
function cleanWardrobe(input) {
  const out = []
  const ids = new Set(['usual'])
  const names = new Set(['平时'])
  for (const raw of Array.isArray(input) ? input : []) {
    if (out.length >= WARDROBE_MAX) break
    const name = cleanOutfitName(raw?.name)
    if (!name || names.has(name)) continue
    let id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : ''
    if (!id || ids.has(id)) id = randomBytes(5).toString('hex')
    ids.add(id)
    names.add(name)
    const was = cleanFormer(raw.was, name)
    out.push({ id, name, tags: text(raw.tags, 400), when: text(raw.when, 40).replace(/[（）()\n]/g, ' ').trim(), ...(was.length ? { was } : {}) })
  }
  return out
}

/** Entries from the form or a draft. Whether one has a reference picture is the file's business, not stored here. */
export function cleanRoster(input) {
  if (!Array.isArray(input)) return []
  const out = []
  const ids = new Set()
  let player = false
  for (const raw of input) {
    if (out.length >= ROSTER_MAX) break
    if (!raw || typeof raw !== 'object') continue
    const isPlayer = raw.player === true && !player
    const name = text(raw.name, 40)
    if (!name && !isPlayer) continue
    let id = typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : ''
    if (!id || ids.has(id)) id = randomBytes(5).toString('hex')
    ids.add(id)
    player ||= isPlayer
    const wardrobe = cleanWardrobe(raw.wardrobe)
    out.push({
      id,
      name: name || '主角',
      aliases: text(raw.aliases, 120),
      kind: KINDS.includes(raw.kind) ? raw.kind : 'girl',
      player: isPlayer,
      looks: text(raw.looks, 600),
      outfit: text(raw.outfit, 400),
      ...(wardrobe.length ? { wardrobe } : {}),
      // 新对话默认穿 (plans/85): the outfit a new chat starts them in (wear.mjs startWear), while there is that one.
      ...(wardrobe.some(item => item.id === raw.wearStart) ? { wearStart: raw.wearStart } : {}),
      // A variable of the card's own that says what they wear (wear.mjs).
      ...(text(raw.wearPath, 120) ? { wearPath: text(raw.wearPath, 120).replace(/[<>\n「」]/g, '') } : {}),
      lora: cleanLora(raw.lora),
      loraTrigger: text(raw.loraTrigger, 80),
      loraStrength: cleanStrength(raw.loraStrength),
      // Their lines read aloud in this voice ('' = the card's dialogue voice); as long as a card's.
      voice: text(raw.voice, 250),
      ...(cleanVolume(raw.volume) !== 100 ? { volume: cleanVolume(raw.volume) } : {}),
      // How their lines are said when a reply gives no [voice:语气:] of its own ('' = as the voice says them).
      ...(cleanTone(raw.tone) ? { tone: cleanTone(raw.tone) } : {}),
      // 取景: true, drawn and shown as a whole figure (a 形态, a beast's stage: 创作角色卡 says so); false, from the thighs
      // up; none, drawn from the thighs up and shown as the picture is (web/shared/cutout.js endsAtThigh).
      ...(typeof raw.whole === 'boolean' ? { whole: raw.whole } : {}),
    })
  }
  return out
}

export function isRosterId(id) {
  return typeof id === 'string' && ID.test(id)
}

/** Every name an entry answers to; the player entry also to the chat's player name. */
function namesOf(entry, userName) {
  const names = [String(entry.name ?? ''), ...String(entry.aliases ?? '').split(/[,，、/|]+/)]
  if (entry.player && userName) names.push(userName)
  return names.map(n => n.trim().toLowerCase()).filter(Boolean)
}

export function findEntry(roster, name, userName) {
  const wanted = String(name ?? '').trim().toLowerCase()
  if (!wanted) return null
  return roster.find(entry => namesOf(entry, userName).includes(wanted)) ?? null
}

/** How the helper refers to an entry: the player by the chat's player name. */
export function nameFor(entry, userName) {
  return entry.player && userName ? userName : entry.name
}

const CHARACTER_LINE = /^\s*[[【]([^\]】]{1,40})[\]】]\s*(.*)$/
const SCENE_LABEL = /^\s*(?:场景|画面|scene|setting)\s*[:：]\s*/i
const SCENE_WORD = /^(?:场景|画面|scene|setting)$/i
// How a model may wrap a line of the format: a list item (`1. [苏晚] …`), or `苏晚: …` and `苏晚 …` without the brackets.
const LIST_MARK = /^(?:[-*•·]|\d{1,2}[.)、．])\s*/
const NAME_LABEL = /^([^:：,，\s]{1,20})[\s:：,，]+(.+)$/
const PLAYER_WORD = /^(?:你|玩家|主角|you|player|<user>|\{\{user\}\})$/i

/** Does the text use the cast format (a [Name] line)? */
export function isFramePrompt(textValue) {
  return String(textValue ?? '').split(/\r?\n/).some(line => CHARACTER_LINE.test(line))
}

function positionOf(value) {
  const v = String(value ?? '').trim().toLowerCase()
  if (/^(left|左)/.test(v)) return 'left'
  if (/^(right|右)/.test(v)) return 'right'
  if (/^(center|centre|middle|中)/.test(v)) return 'center'
  return ''
}

/**
 * The cast-format prompt → { scene, characters: [{ entry, action, position }] }.
 * A [Name] that is not on the roster stays in the scene, without the name.
 */
export function parseFrame(textValue, roster, userName) {
  const scene = []
  const characters = []
  for (const raw of String(textValue ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const match = CHARACTER_LINE.exec(line)
    if (match) {
      const entry = findEntry(roster, match[1], userName)
      const [action = '', position = ''] = match[2].replace(/^[:：]\s*/, '').split(/\s*[|｜]\s*/)
      if (entry && !characters.some(c => c.entry.id === entry.id) && characters.length < FRAME_MAX) {
        characters.push({ entry, action: action.trim(), position: positionOf(position) })
      } else if (action.trim()) {
        scene.push(action.trim())
      }
      continue
    }
    scene.push(line.replace(SCENE_LABEL, ''))
  }
  return { scene: scene.join(', ').replace(/\s*,\s*,+/g, ',').trim(), characters }
}

/**
 * Whose reference picture goes with a frame: the one person in it, or else the one
 * person besides the player (the player is mostly half in frame, or a thing).
 */
export function leadOf(characters) {
  if (characters.length === 1) return characters[0].entry
  const others = characters.filter(c => !c.entry.player)
  return others.length === 1 ? others[0].entry : null
}

/** "2girls, 1boy" for the people in a frame (NovelAI and booru-trained models count heads first). */
export function countTags(characters) {
  const count = { girl: 0, boy: 0, other: 0 }
  for (const c of characters) count[c.entry.kind] += 1
  return [
    count.girl ? (count.girl === 1 ? '1girl' : `${count.girl}girls`) : '',
    count.boy ? (count.boy === 1 ? '1boy' : `${count.boy}boys`) : '',
    count.other ? `${count.other}other` : '',
  ]
    .filter(Boolean)
    .join(', ')
}

const join = parts => parts.map(p => String(p ?? '').trim().replace(/^[,，\s]+|[,，\s]+$/g, '')).filter(Boolean).join(', ')

/** One prompt for backends without per-character prompts (ComfyUI, image APIs). */
export function flattenFrame(frame, promptStyle = 'tags') {
  const { scene, characters } = frame
  if (promptStyle === 'tags') return join([countTags(characters), scene, ...characters.map(c => join([c.entry.looks, c.action]))])
  const who = { girl: 'A girl', boy: 'A young man', other: 'A figure' }
  const the = { girl: 'The girl', boy: 'The young man', other: 'The figure' }
  const people = characters.map(c => {
    // Nothing of their own to say: the scene already has them in it (withSomeone), this only gives their looks.
    if (!c.action && c.entry.looks) return `${the[c.entry.kind]} has ${c.entry.looks}.`
    const where = c.position ? ` (${c.position === 'center' ? 'in the middle' : `on the ${c.position}`})` : ''
    return `${who[c.entry.kind]}${where}${c.entry.looks ? ` with ${c.entry.looks}` : ''}: ${c.action || 'in the scene'}.`
  })
  return [scene ? `${scene.replace(/[.。]?$/, '.')}` : '', ...people].filter(Boolean).join(' ')
}

const CENTER_X = { left: 0.3, center: 0.5, right: 0.7 }

/** NovelAI per-character prompts with their positions. */
export function naiCharacters(frame) {
  return frame.characters.map(c => ({
    prompt: join([c.entry.kind, c.entry.looks, c.action]),
    x: CENTER_X[c.position] ?? 0.5,
    y: 0.5,
    positioned: Boolean(c.position),
  }))
}

// ─── What the helper is told ────────────────────────────────────────────

/**
 * The cast as the helper sees it: names to use and what each usually wears; of someone with a wardrobe what they wear now,
 * which the program adds (wear.mjs dress).
 * @param worn - wear.mjs wearOn.
 */
export function rosterBrief(roster, userName, worn = null) {
  return roster
    .map(entry => {
      const name = nameFor(entry, userName)
      const who = entry.player ? `the player character, ${entry.kind}` : entry.kind
      const outfit = worn?.get(entry.id)
      if (outfit?.tags) return `- [${name}] ${who}; wears now: ${outfit.name} (clothes filled in automatically, do not write them)`
      if (outfit) return `- [${name}] ${who}; wears now: ${outfit.name} (clothes filled in automatically; nobody has described this outfit yet, so also write one line of its own: 衣服[${name}]: 5-15 English booru tags for it, garments and shoes only, nothing held, no hair)`
      return `- [${name}] ${who}${entry.outfit ? `; usual outfit: ${entry.outfit}` : ''}`
    })
    .join('\n')
}

// How long each line of a cast-format prompt is, by 提示词详细程度 (media.promptDetail).
const FRAME_LENGTH = {
  brief: { sceneTags: '8-15', personTags: '6-12', sceneWords: 'one short English sentence', personWords: 'one short English sentence', scene: 40, person: 30 },
  standard: { sceneTags: '15-30', personTags: '10-25', sceneWords: 'one or two English sentences', personWords: 'one English sentence', scene: 70, person: 50 },
  detailed: { sceneTags: '25-45', personTags: '20-35', sceneWords: 'two or three English sentences', personWords: 'one or two English sentences', scene: 110, person: 80 },
  full: { sceneTags: '30-60', personTags: '25-45', sceneWords: 'three to five English sentences', personWords: 'two to four English sentences', scene: Infinity, person: Infinity },
}
const frameLength = detail => FRAME_LENGTH[detail] ?? FRAME_LENGTH.standard

/** Format rules for a cast-format prompt (English for the image model, labels as given). */
export function frameFormat(promptStyle, detail = 'standard', { dressed = false } = {}) {
  const tags = promptStyle === 'tags'
  const length = frameLength(detail)
  return [
    'Format, one item per line:',
    `场景: ${tags ? `${length.sceneTags} comma-separated English tags` : length.sceneWords} for the shot (close-up, upper body, cowboy shot, full body or wide shot), camera angle, the setting and its objects, time of day, lighting and mood. No people here.`,
    `[Name] ${tags ? `${length.personTags} comma-separated English tags` : length.personWords}: what they are wearing right now (the usual outfit unless the story changed it), pose, action, hands and what they hold, expression, where they look | left, center or right`,
    'One [Name] line for each cast member visible in the frame, at most 4, with the brackets, names exactly as in the cast list, in the same script, never romanized or translated; leave out the rest.',
    'Never describe their hair, eyes, face or body: that is filled in automatically. Refer to other people as him, her or the girl, never by name.',
    dressed ? 'For those whose clothes are filled in automatically, write no clothes either: only what is different about them at this moment (jacket off, soaked through, sleeves rolled up), then pose, action and the rest.' : '',
    'Anyone visible who is not in the cast goes into the 场景 line, briefly.',
  ].filter(Boolean).join('\n')
}

/** The cast the passage talks about, the most named first. Not the player, who is mostly half in frame. */
function mentioned(roster, passage) {
  const text = String(passage ?? '').toLowerCase()
  const times = entry => namesOf(entry).reduce((sum, name) => sum + text.split(name).length - 1, 0)
  return roster.filter(entry => !entry.player).map(entry => ({ entry, count: times(entry) })).filter(item => item.count).sort((a, b) => b.count - a.count).map(item => item.entry)
}

/** Who a name in a [ ] means: as listed, a name with more around it (苏晚姑娘), or the player by a word for one. */
function closestEntry(roster, name, userName) {
  const wanted = String(name ?? '').trim().toLowerCase()
  const near = entry => namesOf(entry, userName).some(known => known.length > 1 && wanted.length > 1 && (wanted.includes(known) || known.includes(wanted)))
  return findEntry(roster, wanted, userName) ?? (PLAYER_WORD.test(wanted) ? roster.find(entry => entry.player) : null) ?? roster.find(near) ?? null
}

/** A line of the answer as the format has it: [场景] as the 场景 line, 苏晚: as [苏晚]. Only a name on the list, as it is listed: any other first word is just a word. */
function formatLine(line, roster, userName) {
  const bracket = CHARACTER_LINE.exec(line)
  if (bracket) return SCENE_WORD.test(bracket[1].trim()) ? `场景: ${bracket[2].replace(/^[:：]\s*/, '')}` : line
  const label = SCENE_LABEL.test(line) ? null : NAME_LABEL.exec(line)
  return label && findEntry(roster, label[1], userName) ? `[${label[1]}] ${label[2]}` : line
}

/**
 * The [Name] lines under the names on the list. A name neither on the list nor in the story is the model's own way
 * of writing somebody (Su Wan, Name, the girl): the person the passage talks about who is not in the frame yet. A
 * name the story does use is somebody off the list, and stays as written.
 */
function settleNames(lines, roster, userName, passage) {
  const people = lines.map(line => {
    const [, name, rest] = CHARACTER_LINE.exec(line)
    return { name, rest: rest.replace(/^[:：]\s*/, ''), entry: closestEntry(roster, name, userName) }
  })
  const placed = new Set(people.map(person => person.entry?.id))
  for (const person of people.filter(person => !person.entry && !String(passage ?? '').includes(person.name))) {
    person.entry = mentioned(roster, passage).find(entry => !placed.has(entry.id)) ?? null
    placed.add(person.entry?.id)
  }
  return people.map(({ name, rest, entry }) => `[${entry ? nameFor(entry, userName) : name}] ${rest}`.trim())
}

/**
 * Strip wrapping and keep the cast-format lines; null when the answer is not in that format.
 * @param options.roster, options.userName, options.passage - to tell who a line means when it is not written as asked.
 */
export function cleanFrame(answer, detail = 'standard', { roster = [], userName = '', passage = '' } = {}) {
  const lines = String(answer ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```\w*/g, '')
    .split(/\r?\n/)
    .map(line => formatLine(line.trim().replace(/\*\*/g, '').replace(LIST_MARK, ''), roster, userName))
    .filter(line => SCENE_LABEL.test(line) || CHARACTER_LINE.test(line))
  if (!lines.some(line => CHARACTER_LINE.test(line))) return null
  const scene = lines.filter(line => SCENE_LABEL.test(line)).slice(0, 1)
  const people = settleNames(lines.filter(line => CHARACTER_LINE.test(line)).slice(0, FRAME_MAX), roster, userName, passage)
  const clip = (line, words) => line.split(/\s+/).slice(0, words).join(' ')
  const length = frameLength(detail)
  return [...scene.map(line => clip(line, length.scene)), ...people.map(line => clip(line, length.person))].join('\n')
}

// Somebody described without a [Name] line: a head count, or a person word in the scene.
const PERSON = /\b(?:\d+\s*(?:girl|boy|other)s?|solo|girls?|boys?|wom[ae]n|m[ae]n|people|person|figure|couple|crowd)\b/i
const NOBODY = /\b(?:no humans|no people|nobody|no one)\b\.?/gi
const ONE_PERSON = /\b(?:solo|1\s*(?:girl|boy|other))\b/i

/**
 * An illustration always has somebody in it. A prompt with nobody in it (only a
 * 场景 line, or an empty room written as a plain prompt) gets the person the passage
 * talks about most, else the card's own character, in the usual outfit; how they hold
 * themselves and where they look is the scene's to say. "no humans" goes. A prompt that describes people without naming them (a
 * model that left the format) keeps its words, and the ones the passage talks about
 * are named under it, for their looks: one where it says so, else two at most.
 * @param passage - the reply the picture is for.
 */
export function withSomeone(prompt, roster, userName, cardName = '', passage = '') {
  const value = String(prompt ?? '').trim()
  if (!value || !roster.length) return value
  const lines = value.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const named = lines.filter(line => CHARACTER_LINE.test(line))
  const scene = lines.filter(line => !CHARACTER_LINE.test(line)).map(line => line.replace(SCENE_LABEL, '')).join(', ')
  if (named.length) return value
  const people = mentioned(roster, passage)
  if (PERSON.test(scene.replace(NOBODY, ''))) {
    if (!people.length) return value
    const shown = people.slice(0, ONE_PERSON.test(scene) ? 1 : 2).map(entry => `[${nameFor(entry, userName)}]`)
    return [`场景: ${scene}`, ...shown].join('\n')
  }
  const lead = people[0] ?? roster.find(entry => !entry.player && cardName.includes(entry.name)) ?? roster.find(entry => !entry.player) ?? roster[0]
  const empty = scene.replace(NOBODY, '').replace(/\s*,\s*(?:,\s*)+/g, ', ').replace(/^[\s,.]+|[\s,]+$/g, '')
  return [empty ? `场景: ${empty}` : '', `[${nameFor(lead, userName)}]${lead.outfit && !lead.wardrobe?.length && !lead.wearPath ? ` ${lead.outfit}` : ''} | center`].filter(Boolean).join('\n')
}

// ─── Drafting a roster from the card ────────────────────────────────────

const LOOKS = /外貌|长相|相貌|容貌|样貌|外形|身材|身高|发|眸|眼|瞳|肤|穿|衣|裙|袍|衫|鞋|饰|appearance|hair|eyes/g

function rankedEntries(card, books) {
  return [...(card.book?.entries ?? []), ...books.flatMap(book => book?.entries ?? [])]
    .filter(e => e && e.enabled !== false && typeof e.content === 'string' && e.content.trim())
    .map(e => ({ title: String(e.comment || (e.keys ?? []).join('/') || '').slice(0, 60), content: e.content, score: (e.content.match(LOOKS) ?? []).length / Math.sqrt(e.content.length + 1) }))
    .sort((a, b) => b.score - a.score)
}

export function draftMaterial(card, books = [], budget = 30000) {
  const entries = rankedEntries(card, books)
  const parts = [
    card.description ? `<description>\n${card.description.slice(0, 6000)}\n</description>` : '',
    card.personality ? `<personality>\n${card.personality.slice(0, 2000)}\n</personality>` : '',
    card.scenario ? `<scenario>\n${card.scenario.slice(0, 2000)}\n</scenario>` : '',
  ].filter(Boolean)
  let used = parts.join('\n').length
  for (const entry of entries) {
    const piece = `<entry title="${entry.title.replace(/"/g, "'")}">\n${entry.content.slice(0, 3000)}\n</entry>`
    if (used + piece.length > budget) continue
    parts.push(piece)
    used += piece.length
  }
  return parts.join('\n\n')
}

// Only roster drafting may make multiple calls. Keep single-shot consumers
// (plots, places, wardrobe and avatar) on their original input budgets.
const BATCH_SIZE = 30000
const MATERIAL_LIMIT = 120000
const MAX_BATCHES = 6
const PROFILES_PER_BATCH = 16
// An entry that describes somebody's looks, so one person towards a batch's PROFILES_PER_BATCH. Words of looks
// only: LOOKS' single characters (发, 眼, 衣, 穿…) are in nearly every entry of lore (发现, 眼前, 穿过), and counting
// those as people cut a worldbook of places and rules into 16 entries a request.
const PROFILE = /外貌|长相|相貌|容貌|样貌|外形|身材|身高|头发|发色|发型|[长短卷直黑白金银红蓝紫粉棕灰绿青橙褐]发|马尾|眼睛|眼眸|瞳|眸|肤色|皮肤|appearance|hair|eyes/i

export function rosterBatches(card, books = []) {
  const batches = []
  let batch = '', used = 0, people = 0
  const flush = () => {
    if (batch) batches.push(batch)
    batch = ''
    people = 0
  }
  function* sources() {
    for (const field of ['description', 'personality', 'scenario']) {
      if (card[field]) yield [field, '', card[field]]
    }
    for (const { title, content } of rankedEntries(card, books)) {
      yield ['entry', ' title="' + title.replace(/"/g, "'") + '"', content]
    }
  }
  for (const [tag, attr, content] of sources()) {
    const open = '<' + tag + attr + '>\n', close = '\n</' + tag + '>'
    const overhead = open.length + close.length + 2
    let offset = 0
    while (offset < content.length) {
      let room = BATCH_SIZE - batch.length - overhead
      const left = content.length - offset
      // Prefer an intact entry over using the last few characters of a batch.
      if (people >= PROFILES_PER_BATCH || (batch && left > room && (left + overhead <= BATCH_SIZE || room < 1500))) {
        flush()
        room = BATCH_SIZE - overhead
      }
      if (used >= MATERIAL_LIMIT || batches.length >= MAX_BATCHES) {
        flush()
        return { batches, truncated: true }
      }
      let end = offset + Math.min(room, MATERIAL_LIMIT - used, left)
      let cut = false
      const part = content.slice(offset, end)
      // Numbered profile headings, including Markdown escaped by an editor.
      const headings = [...part.matchAll(/^[ \t]*\\?#{1,6}[ \t]*\d{1,4}[.、:： \t]+/gm)]
      if (people + headings.length > PROFILES_PER_BATCH) {
        end = offset + headings[PROFILES_PER_BATCH - people].index
        cut = true
      } else if (end < content.length && end - offset === room) {
        const boundary = headings.at(-1)?.index || part.lastIndexOf('\n\n')
        const split = boundary > 0 ? boundary : part.lastIndexOf('\n')
        if (split > room / 3 || (headings.at(-1)?.index > 0 && split > 500)) end = offset + split
        cut = true
      }
      if (end < content.length && /[\uD800-\uDBFF]/.test(content[end - 1])) end--
      if (end === offset && !cut) {
        flush()
        return { batches, truncated: true }
      }
      if (end > offset) {
        batch += (batch ? '\n\n' : '') + open + content.slice(offset, end) + close
        used += end - offset
        people += headings.length || (tag === 'entry' && PROFILE.test(part) ? 1 : 0)
        offset = end
      }
      if (cut) flush()
    }
  }
  flush()
  return { batches: batches.length ? batches : [''], truncated: false }
}

export function mergeDrafts(groups) {
  // The same person when the names are the same, or one's name is among the other's aliases. An alias in common is
  // not enough: two people can both be called 姐姐.
  const roster = [], named = new Map(), called = new Map()
  let player, truncated = false
  for (const entry of groups.flat()) {
    const [name, ...aliases] = [entry.name, ...entry.aliases.split(/[,，、/|]+/)].map(s => s.trim().toLowerCase())
    let match = (entry.player && player) || named.get(name) || called.get(name) || aliases.map(key => key && named.get(key)).find(Boolean)
    if (!match) {
      if (roster.length >= ROSTER_MAX) {
        truncated = true
        continue
      }
      match = { ...entry }
      roster.push(match)
    } else {
      for (const field of ['looks', 'outfit', 'wardrobe']) {
        if (!match[field]?.length && entry[field]?.length) match[field] = entry[field]
      }
      if (entry.player && match.name === '主角') match.name = entry.name
      match.player ||= entry.player
      match.aliases = [...new Set([...match.aliases.split(/[,，、/|]+/), entry.name, ...entry.aliases.split(/[,，、/|]+/)]
        .map(s => s.trim()).filter(s => s && s !== match.name && s !== '主角'))].join(', ').slice(0, 120)
    }
    if (match.player) player = match
    for (const key of [name, match.name.trim().toLowerCase()]) if (key && !named.has(key)) named.set(key, match)
    for (const key of aliases) if (key && !called.has(key)) called.set(key, match)
  }
  return { roster, truncated }
}

export function rosterDraftRequest(material, batchIndex = null) {
  const task = [
    'TASK: list the recurring characters of this story who could appear in pictures, for an anime image generator.',
    batchIndex > 0 ? 'This is a later section. Include the player only if explicitly described here. Return [] if nobody is described.' :
      'Include the player character ({{user}}, the role the player plays) as one entry with "player": true; name it as the story does, or 主角 if it never says.',
    batchIndex === null ? 'Leave out characters with no defined look who only pass by. At most 12 entries.' :
      'Include EVERY named character with a defined appearance, including all numbered profiles and supporting roles. One entry per person, not per language or alias. Keep tags concise.',
    'Reply with a JSON array only, no other text:',
    '[{"name": "Chinese name as in the story", "aliases": "other names, comma-separated", "kind": "girl" | "boy" | "other", "player": false,',
    '  "looks": "8-20 English booru tags for what never changes: apparent age, hair colour and style, eye colour, build, skin, distinctive marks",',
    '  "outfit": "5-15 English booru tags for what they usually wear",',
    '  "wardrobe": [{"name": "short Chinese name of another outfit the story gives them (校服, 睡衣, 礼服…)", "tags": "5-15 English booru tags", "when": "when they wear it, a few Chinese words"}]}]',
    'wardrobe: only outfits the material names or clearly calls for, at most 3, [] when there are none.',
  ].join('\n')
  return {
    system: 'You extract character appearance sheets for an image generator. You reply with JSON only.',
    messages: [{ role: 'user', content: `${material}\n\n${task}` }],
    maxTokens: 8192, boundedOutput: true,
  }
}

/**
 * 从对话里补充: the last few turns of a chat as the helper reads them, the
 * player's words and the replies as shown, oldest first; when they run long the
 * newest are kept.
 * @param path - the chat's nodes from the start to the reply on screen (chats.mjs activePath).
 */
export function chatMaterial(path, { turns = 8, budget = 20000 } = {}) {
  const pieces = []
  let used = 0
  let replies = 0
  for (const node of [...(path ?? [])].reverse()) {
    if (node.role !== 'assistant' && node.role !== 'user') continue
    const text = String(node.role === 'user' ? node.text : node.display ?? node.text ?? '').trim()
    if (!text) continue
    const piece = node.role === 'user' ? `<player>\n${text.slice(0, 2000)}\n</player>` : `<reply>\n${text.slice(0, 8000)}\n</reply>`
    if (used + piece.length > budget && pieces.length) break
    pieces.unshift(piece)
    used += piece.length
    if (node.role === 'assistant' && ++replies >= turns) break
  }
  return pieces.join('\n\n')
}

/** "念念, 小师妹" → the names one by one, as findEntry splits them. */
export const splitNames = value => String(value ?? '').split(/[,，、/|]+/).map(name => name.trim()).filter(Boolean)

/** One line of the cast list the helper compares the turns with: its name, then the others it goes by. */
function castLine(entry, userName) {
  const others = [...splitNames(entry.aliases), ...(entry.player && userName && userName !== entry.name ? [userName] : [])]
  return `- ${entry.name}${entry.player ? ' = the player character' : ''}${others.length ? ` (also: ${others.join(', ')})` : ''}`
}

/**
 * 从对话里补充: the helper's request for what these turns show that the 角色名册
 * lacks: the characters it does not have yet, in the draft's format
 * (rosterDraftRequest), and for those it has, the names the story calls them
 * by now (a nickname, a title, a misspelling) or a name it got wrong.
 * @param cast - the list as the page has it: { name, aliases, player }.
 * @param userName - the player's name in this chat.
 * @param setting - a little of the card, for looks that fit where and when the story is.
 */
export function rosterChatRequest(material, { cast = [], userName = '', setting = '' } = {}) {
  const task = [
    'TASK: compare these recent turns of the story with the cast list of an anime image generator.',
    'Cast list (each name, then the other names it already goes by):',
    cast.length ? cast.map(entry => castLine(entry, userName)).join('\n') : '(nobody yet)',
    '',
    '"new": the characters who take part in these turns and are NOT on the cast list under any name.',
    '- Someone the turns call by a nickname, a title, a pet name, a form of address or a slightly different spelling who is really someone on the list is not new: give that name under "fix".',
    '- Leave out the player character (the one the player plays, written as 你 or by the player\'s name), and anyone only mentioned or passing by without a part in the scene.',
    '- Where the turns do not say what someone looks like, give a plausible look that fits their role, age and the setting. At most 8.',
    '"fix": for people on the list, only what the turns show:',
    '- "aliases": the names the turns use for them that the list does not have (nicknames, titles, how others address them, a misspelling of their name).',
    '- "rename": when the turns keep calling them by another name than the list does (the list has it wrong, or the story renamed them); otherwise "".',
    'Nothing new and nothing to fix is a fine answer: {"new": [], "fix": []}.',
    'Reply with one JSON object only, no other text:',
    '{"new": [{"name": "Chinese name as in the story (or their role, like 掌柜, if they have no name)", "aliases": "other names, comma-separated", "kind": "girl" | "boy" | "other", "player": false,',
    '  "looks": "8-20 English booru tags for what never changes: apparent age, hair colour and style, eye colour, build, skin, distinctive marks",',
    '  "outfit": "5-15 English booru tags for what they usually wear"}],',
    ' "fix": [{"name": "their name exactly as on the cast list", "aliases": "names to add, comma-separated", "rename": ""}]}',
  ].join('\n')
  const context = setting ? `<setting>\n${setting.slice(0, 1500)}\n</setting>\n\n` : ''
  return {
    system: 'You extract character appearance sheets for an image generator. You reply with JSON only.',
    messages: [{ role: 'user', content: `${context}<turns>\n${material}\n</turns>\n\n${task}` }],
    maxTokens: 8192, boundedOutput: true,
  }
}

/**
 * The helper's answer to rosterChatRequest → { roster, fixes }: the newcomers,
 * and for the people on the list, `rename` and the `aliases` to add (with the
 * old name first when renamed, so what was written before still finds them).
 * A newcomer the list has under one of their names after all becomes that
 * person's aliases; a name someone else already goes by is given to nobody;
 * aliases stop where the list's field would cut them (cleanRoster, 120).
 * @param cast - the list as the page has it: { id, name, aliases, player }.
 */
export function parseRosterChat(answer, cast = [], userName = '') {
  const none = { roster: [], fixes: [] }
  const value = String(answer ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const at = value.search(/[[{]/)
  if (at < 0) return none
  let found
  try {
    // An array is the newcomers alone.
    found = value[at] === '[' ? { new: JSON.parse(value.slice(at, value.lastIndexOf(']') + 1)) } : JSON.parse(value.slice(at, value.lastIndexOf('}') + 1))
  } catch {
    return none
  }
  const list = item => (Array.isArray(item) ? item.filter(x => x && typeof x === 'object') : [])
  const key = name => name.trim().toLowerCase()
  // Who each name belongs to: the list's people, then the newcomers as they come.
  const owner = new Map()
  for (const entry of cast) for (const name of [entry.name, ...splitNames(entry.aliases), ...(entry.player && userName ? [userName] : [])]) if (!owner.has(key(name))) owner.set(key(name), entry)
  const changes = new Map()
  const change = entry => changes.get(entry) ?? changes.set(entry, { rename: '', aliases: [] }).get(entry)
  const give = (entry, name) => {
    if (!name || name.length > 40 || owner.has(key(name))) return
    owner.set(key(name), entry)
    change(entry).aliases.push(name)
  }
  for (const fix of list(found.fix)) {
    const entry = owner.get(key(text(fix.name, 40)))
    if (!entry || !cast.includes(entry)) continue
    const rename = text(fix.rename, 40)
    if (rename && !entry.player && !owner.has(key(rename))) {
      owner.set(key(rename), entry)
      change(entry).rename = rename
    }
    for (const name of splitNames(fix.aliases)) give(entry, name)
  }
  const roster = []
  for (const item of cleanRoster(list(found.new).map(raw => ({ ...raw, id: undefined, lora: '', player: false })))) {
    const names = [item.name, ...splitNames(item.aliases)]
    const same = names.map(name => owner.get(key(name))).find(entry => cast.includes(entry))
    if (same) {
      for (const name of names) give(same, name)
      continue
    }
    // Two newcomers under one name: the first.
    if (names.some(name => owner.has(key(name)))) continue
    for (const name of names) owner.set(key(name), item)
    roster.push(item)
  }
  const fixes = []
  for (const [entry, { rename, aliases }] of changes) {
    const adding = rename ? [entry.name, ...aliases] : aliases
    let room = 120 - String(entry.aliases ?? '').trim().length
    const kept = adding.filter(name => {
      const cost = name.length + 2
      if (cost > room) return false
      room -= cost
      return true
    })
    if (rename || kept.length) fixes.push({ id: entry.id, name: entry.name, rename, aliases: kept })
  }
  return { roster, fixes }
}

/** 从卡里找衣服: the outfits the card and its lore name for the cast as it is. */
export function wardrobeDraftRequest(material, roster) {
  const task = [
    'TASK: for each person listed, the outfits this story gives them besides the usual one, for an anime image generator.',
    `People (usual outfit in brackets): ${roster.map(entry => `${entry.name} (${entry.outfit || 'not given'})${entry.wardrobe?.length ? `, already has: ${entry.wardrobe.map(item => item.name).join('、')}` : ''}`).join('; ')}`,
    'Only outfits the material names or clearly calls for (a school uniform for a student, nightwear at home); at most 4 each, none they already have. Leave out people with nothing to add.',
    'Reply with a JSON array only, no other text:',
    '[{"name": "as listed", "wardrobe": [{"name": "short Chinese name, e.g. 校服", "tags": "5-15 English booru tags, garments and colours", "when": "when they wear it, a few Chinese words"}]}]',
  ].join('\n')
  return {
    system: 'You extract clothing sheets for an image generator. You reply with JSON only.',
    messages: [{ role: 'user', content: `${material}\n\n${task}` }],
    maxTokens: 8192, boundedOutput: true,
  }
}

/** Its answer: [{ id, name, wardrobe }] for those on the list, without outfits they have. */
export function parseWardrobeDraft(answer, roster) {
  const value = String(answer ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const start = value.indexOf('[')
  const end = value.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  let list
  try {
    list = JSON.parse(value.slice(start, end + 1))
  } catch {
    return []
  }
  const found = []
  for (const item of Array.isArray(list) ? list : []) {
    const entry = findEntry(roster, item?.name)
    if (!entry || found.some(one => one.id === entry.id)) continue
    const have = new Set((entry.wardrobe ?? []).map(one => one.name))
    const wardrobe = cleanWardrobe(item.wardrobe).filter(one => one.tags && !have.has(one.name)).slice(0, Math.max(0, WARDROBE_MAX - have.size))
    if (wardrobe.length) found.push({ id: entry.id, name: entry.name, wardrobe })
  }
  return found
}

// 换装间 (plans/85): what the helper is told to write for each kind, from the player's own words.
const LOOK_WORDS = {
  outfit: ['an outfit', '5-15 tags for the garments with their colours, materials and the accessories worn. Clothes only: no hair, face, body, pose, held things or background'],
  face: ['a facial expression', '3-8 tags for the expression alone: eyes, brows, mouth, blush, tears, where they look. No clothes, hair, body, hands or background'],
  pose: ['a pose', '4-12 tags for what the body does: the stance, arms and hands, what is held, where they look, then the expression that goes with it. No clothes, hair, background or camera framing'],
}

/**
 * An outfit, a 表情 or a 动作 in the player's words (Chinese will do) → the helper's request for its English tags.
 * @param look - { kind: 'outfit' | 'face' | 'pose', name, text, tags }; `text` may be empty: from the name alone. `tags`:
 *   the ones it has, when `text` may tell only a change of them (加一条红围巾).
 * @param entry - who it is for: their kind and looks, so the tags fit them.
 */
export function lookWordsRequest({ kind, name = '', text: said = '', tags = '' }, entry = null) {
  const [what, wanted] = LOOK_WORDS[kind]
  return {
    system: 'You write English booru tags for an anime image generator. You reply with the tags only, comma-separated, on one line.',
    messages: [{
      role: 'user',
      content: [
        `TASK: write ${what} as English booru tags.`,
        entry ? `Character: ${entry.kind}${entry.looks ? `, ${entry.looks.slice(0, 300)}` : ''} (already drawn, do not repeat their looks)` : '',
        name ? `Name: ${name}` : '',
        said && tags ? `Its tags now: ${tags}` : '',
        said ? `What the player says of it: ${said}` : '',
        said && tags ? 'If the player only names a change or an addition, keep the other tags as they are and apply it; if they describe the whole of it, write the tags anew from what they say.' : '',
        `Write ${wanted}.`,
        'Reply with the tags on one line, nothing else.',
      ].filter(Boolean).join('\n'),
    }],
    maxTokens: 4096, boundedOutput: true,
  }
}

// CJK letters and full-width signs: a piece with these is talk, or a tag left untranslated.
const NOT_ENGLISH = /[\u3000-\u30ff\u3400-\u9fff\uac00-\ud7af\uff01-\uffef]/
const TAG_LABEL = /^[^:：]{0,60}?(?:tags?|prompt|标签|提示词)[^,，:：]{0,20}[:：]\s*/i

/** Its answer as plain comma-separated English tags, whatever stands around them (a fence, a list, a sentence before or after); '' for none. */
export function parseLookWords(answer, max = 400) {
  const value = String(answer ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```\w*/g, '\n').trim()
  // As JSON after all: {"tags": "…"}, {"tags": ["…"]}, ["…"].
  const json = /"tags"\s*:\s*("(?:[^"\\]|\\.)*"|\[[^\]]*\])/.exec(value)?.[1] ?? /^\[\s*"[^\]]*\]/m.exec(value)?.[0]
  const lines = (json ? [json.replace(/[[\]"]/g, ' ')] : value.split(/\r?\n/))
    .map(line => line.trim().replace(LIST_MARK, '').replace(/[*`"“”]/g, '').replace(/，/g, ',').trim())
    .map(line => ({ line: line.replace(TAG_LABEL, ''), said: TAG_LABEL.test(line) }))
  const pieces = line => line.split(',').map(piece => piece.trim().replace(/\.$/, '').trim()).filter(Boolean)
  const lengths = line => pieces(line).map(piece => piece.split(/\s+/).length)
  const asks = line => /[:：!?！？。]$/.test(line)
  // Somebody speaking (I'm sorry, but I can't help with that request, …), however it is cut into pieces: never a tag.
  const talks = line => /\bI(?:['’](?:m|ve|ll|d))?\s|\b(?:[Ss]orry|[Cc]annot|[Cc]an['’]t|[Ww]on['’]t)\b/.test(line)
  // A sentence says so: a colon or a mark at its end, long pieces, or a full stop after one or two pieces (unless the
  // line says it is the tags).
  const isTags = ({ line, said }) => {
    const long = lengths(line)
    if (!long.length || asks(line) || talks(line)) return false
    return Math.max(...long) <= 6 && (said || long.length > 2 || !/\.$/.test(line))
  }
  // Taken when no line is that: a list with some long ones in it, as a pose is told (left hand gripping the scabbard at
  // the waist).
  const isLoose = ({ line, said }) => {
    const long = lengths(line)
    return long.length > 2 && !asks(line) && !talks(line) && (said || !/\.$/.test(line)) && Math.max(...long) <= 12 && long.filter(words => words <= 6).length * 2 >= long.length
  }
  // And when there is not even one of those: a word or two with a full stop (crossed arms.), as talk after the tags has.
  const isShort = ({ line }) => {
    const long = lengths(line)
    return long.length > 0 && long.length <= 2 && !asks(line) && !talks(line) && Math.max(...long) <= 3
  }
  const read = wanted => {
    const out = []
    for (const piece of lines.filter(wanted).flatMap(({ line }) => pieces(line))) {
      if (NOT_ENGLISH.test(piece) || !/[a-z0-9]/i.test(piece) || out.some(have => have.toLowerCase() === piece.toLowerCase())) continue
      if (out.length >= 30 || [...out, piece].join(', ').length > max) break
      out.push(piece)
    }
    return out.join(', ')
  }
  return read(isTags) || read(isLoose) || read(isShort)
}

/** The helper's JSON (possibly fenced or with chatter around it) → roster entries. */
export function parseRosterDraft(answer) {
  const value = String(answer ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const start = value.indexOf('[')
  const end = value.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  try {
    const list = JSON.parse(value.slice(start, end + 1))
    return cleanRoster(Array.isArray(list) ? list.map(item => ({ ...item, id: undefined, lora: '' })) : [])
  } catch {
    return []
  }
}
