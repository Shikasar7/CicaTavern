// 游戏规则的标记: what the model writes for the rules, in the 【类别|值】 form the 视觉小说 marks use.
//   【检定|灵巧|DC12】              a roll: at the end of a reply, or at the end of an action choice
//   【检定|灵巧|DC12|绳索】          with a thing that helps, if the player has it
//   【检定|心智|DC12|需要:铜钥匙】    with a thing it cannot be done without
//   【战斗|灰狼×2:杂兵|狼王:精英】   a fight: at the end of a reply (no way round it), or of an action choice (the player's to take)
//   【战斗|魔修长老:精英:远强】       how strong a foe is, after its tier: a word beside the player, or a rank of the card's
//   【战斗|狼王:精英|开局:先手、狼王血60】   what the way in gives or costs: 先手 破绽 强化 被偷袭, 敌血70 (all of them) or 名字血60 (one)
//   【战斗|白缨:精英|切磋】          a 切磋 (点到为止 too): a bout between friends, nothing of it lasts (encounter.js fightResult)
//   【获得|铜钥匙×1】 【失去|伞】     things
//   【任务|新|标题|一句话】 【任务|完成|标题】 【任务|失败|标题】
//   【受伤|轻】 【恢复|中】           life outside a fight (轻 中 重; 满 for all of it back)
//   【恢复|满|三尾狐】 【受伤|轻|全队】   one of the party's, or everyone's (全队), or the party's only (同伴)
//   【恢复|中|三尾狐|气力】          their 气力 (魔力, 法力… by the world's word) rather than their life; 满 alone is both
//   【学会|技能名】 【学会|技能名|同伴名】
//   【同伴|加入|温小棠】 【同伴|离开|温小棠】 【同伴|负伤|楚怀瑾】 【同伴|归队|楚怀瑾】   who travels with the player
//   【异常|扭伤左脚|灵巧|中】 【异常|解除|扭伤左脚】   what holds the player back, on one attribute or all of them (轻 中 重)
//   【晋升|筑基】                    the player has risen to a rank of the card's
//   【进化|火芽兽|炎角兽】 【进化|炎角兽】   one of the party (or the player) has come to a 形态 of the card's
//   【理智|中】 【理智|回复|轻】       the mind shaken or calmed, on a card that counts it (轻 中 重)
//   【印记|沉沦|媚印】 【印记|淡去|媚印】   a 印记 the player has (plans/29): given in to of their own will, or eased by the story
//   【视角|切换|苏晚】 【视角|苏晚】     群像 (plans/30): the story turns to another of its heroes, whom the player plays from then on
//   【领悟|鬼影缠丝|3】              领悟 (plans/38): the story taught the player so many points of a 擒技 (1–10). Without a number it is the card's own words (【领悟|落英剑法|第三式】), left as they are
// A mark that makes no sense stays in the text as it was: it may be the card's own. Numbers are never
// the model's: it writes sizes and names, and the rules work out the rest.
import { clampDc } from './dice.js'
import { cleanOpening } from './battle.js'
import { REASONING, SELF_CHECK_BLOCK, asideBlocks, choicesOf, optionWords, otherChoices, outsideReasoning, replyBlocks } from '../basic.js'

// Models do write them in the wrong brackets (<检定|灵巧|DC12>): the page would swallow that as a tag, and the story would
// stop with nothing to do. The kind and the bar are what tell it from anything else.
const MARK = /(?:\*\*)?[【<\[［〖〔]\s*(检定|战斗|获得|失去|任务|受伤|恢复|学会|异常|晋升|理智|同伴|进化|印记|视角|领悟)\s*[|｜]\s*([^【】<>\[\]［］〖〗〔〕\n]{0,80}?)\s*[】>\]］〗〕](?:\*\*)?/g
// Where a mark is not the story's: the model's thinking (by any of its names, <think_mist~> too: REASONING), the
// update blocks, the action choices, 写前自查 and 裁判表's judgment (they name the mark they are about to write), and a
// preset's own blocks that are not the story (asideBlocks).
const SEALED = /<(think|thinking|reasoning|choices|judge|UpdateVariable|state)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi
const KEYCAP_LINE = /^[ \t]*[1-9]️?⃣.*$/gm
const DC = /^(?:DC|难度)?\s*[:：=]?\s*(\d{1,3})$/i
const COUNTED = /^(.+?)\s*[×xX*＊]\s*(\d{1,4})$/
const FOE = /^(.+?)\s*[:：]\s*(.*)$/
const NEEDS = /^(?:需要|必须|必需)\s*[:：]\s*(.+)$/
const BONUS = /\s*[+＋]\s*\d+$/
const OPTION_LABEL = /^\s*(?:[-*•]\s*)?(?:[A-Ia-i1-9①-⑨][.、．:：)）]\s*|[1-9]\ufe0f?\u20e3\s*)/
const QUEST = { 新: 'new', 完成: 'done', 失败: 'failed' }
const SIZE = { 轻: 'light', 中: 'medium', 重: 'heavy' }
// 【恢复|满】: all of it back (a doctor, a spring, a long rest). Of a wound it is a heavy one.
const LIFE_SIZE = { ...SIZE, 满: 'full', 全满: 'full', 回满: 'full', 痊愈: 'full' }
// 【恢复|满|全队】 is the player and the party, 【恢复|满|同伴】 the party only; the player by a word is the player.
const EVERYONE = /^(?:全队|全员|全体|所有人|大家|众人|一行人|全部)$/
const COMPANIONS = /^(?:同伴|同伴们|所有同伴|全部同伴|队伍|队友|队友们|伙伴|伙伴们|魔宠|魔宠们|宠物|宠物们)$/
const PLAYER = /^(?:玩家|主角|自己|我|你)$/
const lifeWho = who => (!who || PLAYER.test(who) ? '' : EVERYONE.test(who) ? 'all' : COMPANIONS.test(who) ? 'party' : clip(who))
// 【恢复|中|名字|气力】: the 气力 (by whatever the world calls it) rather than life.
const ENERGY = /^(?:气力|魔力|法力|灵力|内力|真气|精力|体力|能量|蓝|蓝量|mp|MP|SP|sp)$/
const TIERS = { 杂兵: 'minion', 普通: 'normal', 精英: 'elite', 首领: 'boss' }
const PARTY = { 加入: 'join', 入队: 'join', 离开: 'leave', 离队: 'leave', 负伤: 'hurt', 归队: 'back' }
const VIEW = /^(切换|切到|转到|换到)$/

const DEFAULT_DC = 12
const MAX_FOES = 4
const MAX_COUNT = 99
const OPENING = /(?:^|[|｜])\s*开局\s*[:：](.*)$/
// 切磋: a field of its own, anywhere in the mark (after 开局 too).
const SPAR = /^\s*(?:切磋|点到为止)\s*$/
const isSpar = field => SPAR.test(field)
const OPENING_WORDS = [
  [/被偷袭|被伏击|中伏|中埋伏|措手不及|被包围|受制/, 'caught'],
  [/先手|偷袭|突袭|伏击|先发制人|出其不意/, 'first'],
  [/破绽|弱点|失衡/, 'open'],
  [/强化|蓄势|蓄力|增益|士气/, 'boost'],
]
const OPENING_LIFE = /^(.*?)(?:的)?(?:血量|生命|血)\s*[:：]?\s*(\d{1,3})\s*[%％]?$/
const ALL_FOES = /^(?:敌|敌人|敌方|对手|全体|全部|所有敌人)?$/

/** '先手、狼王血60' → { first: true, lives: { 狼王: 0.6 } }: what is not one of the words is left out. */
function readOpening(text, foes) {
  const out = {}
  for (const field of text.split(/[|｜,，、;；]+/)) {
    const part = field.trim()
    if (!part) continue
    const life = OPENING_LIFE.exec(part)
    if (life) {
      const share = Number(life[2]) / 100
      const name = life[1].trim()
      if (!(share > 0 && share < 1)) continue
      if (ALL_FOES.test(name)) out.life = share
      else if (foes.some(foe => foe.name === name)) out.lives = { ...(out.lives ?? {}), [name]: share }
      continue
    }
    const word = OPENING_WORDS.find(([words]) => words.test(part))
    if (word) out[word[1]] = true
  }
  return cleanOpening(out)
}
// A part of the foe list that is really an opening note written without 开局: 「名字血70」 (a number after 血), or one of the
// opening words standing alone (「先手」, not 「伏击者」, which is a foe).
const OPENING_ALONE = new RegExp(`^(?:${OPENING_WORDS.map(([words]) => words.source).join('|')})$`)
const isOpeningPart = part => {
  const text = part.trim()
  return Boolean(text) && (OPENING_LIFE.test(text) || OPENING_ALONE.test(text))
}
const fieldsOf = body => body.split(/[|｜]/).map(field => field.trim())
const clip = text => text.slice(0, 40)

/** '铜钥匙×2' → { name, count }; a count that makes no sense is 1. */
function counted(text) {
  const match = COUNTED.exec(text)
  const count = match ? Math.min(MAX_COUNT, Number(match[2])) : 1
  return { name: clip(match ? match[1].trim() : text), count: count >= 1 ? count : 1 }
}

// The format's own words copied as they are (【战斗|敌人×数量:档位】): no foe, no count, no tier.
const PLACEHOLDER_FOE = /^(?:敌人|敌方|对手|敌人名[字称]?|名字|名称|怪物名?)$/
const PLACEHOLDER_COUNT = /\s*[×xX*＊]\s*(?:数量|个数|N|n)$/
const PLACEHOLDER_WORD = /^(?:档位|实力|强弱)$/

function readFoes(body) {
  const foes = []
  let left = MAX_FOES
  for (const field of body.split(/[|｜,，、]/)) {
    const part = field.trim()
    if (!part || !left) continue
    const tiered = FOE.exec(part)
    const { name, count } = counted((tiered ? tiered[1].trim() : part).replace(PLACEHOLDER_COUNT, ''))
    if (!name || PLACEHOLDER_FOE.test(name)) continue
    const taken = Math.min(count, left)
    left -= taken
    const words = (tiered?.[2] ?? '').split(/[:：]/).map(word => word.trim()).filter(word => word && !PLACEHOLDER_WORD.test(word))
    const tier = words.find(word => TIERS[word])
    const power = words.find(word => word !== tier)
    foes.push({ name, count: taken, tier: TIERS[tier] ?? 'normal', ...(power ? { power: clip(power) } : {}) })
  }
  return foes
}

/** One mark as data, or null when it makes no sense. */
function readMark(kind, body) {
  const fields = fieldsOf(body)
  if (kind === '检定') {
    const dcField = fields.find(field => DC.test(field))
    const [stat = '', ...rest] = fields.filter(field => field && field !== dcField)
    const item = rest.find(field => !NEEDS.test(field))?.replace(BONUS, '').trim()
    const needs = rest.map(field => NEEDS.exec(field)?.[1].trim()).find(Boolean)
    return { kind: 'check', stat: clip(stat), dc: dcField ? clampDc(Number(DC.exec(dcField)[1])) : DEFAULT_DC, ...(item ? { item: clip(item) } : {}), ...(needs ? { needs: clip(needs) } : {}) }
  }
  if (kind === '战斗') {
    // 开局 is the last field, and has the same separators the foes do: it is read apart from them.
    const cut = OPENING.exec(body)
    const head = (cut ? body.slice(0, cut.index) : body).split(/[|｜]/)
    const spar = head.some(isSpar) || Boolean(cut && cut[1].split(/[|｜]/).some(isSpar))
    // The model sometimes leaves 开局: out and writes 「…|宁玄霄血70】」 or 「…|先手】」 among the foes (红尘剑心录 real-model run,
    // 2026-12-11): that is an opening note, not one more foe.
    const parts = head.filter(field => !isSpar(field)).flatMap(field => field.split(/[,，、]/))
    const stray = parts.filter(isOpeningPart)
    const foes = readFoes(parts.filter(part => !isOpeningPart(part)).join('|'))
    const openingText = [cut?.[1], ...stray].filter(Boolean).join('、')
    const opening = openingText ? readOpening(openingText, foes) : null
    return foes.length ? { kind: 'battle', foes, ...(opening ? { opening } : {}), ...(spar ? { spar: true } : {}) } : null
  }
  if (kind === '获得' || kind === '失去') {
    const { name, count } = counted(fields[0])
    return name ? { kind: kind === '获得' ? 'gain' : 'lose', name, count } : null
  }
  if (kind === '任务') {
    const status = QUEST[fields[0]]
    return status && fields[1] ? { kind: 'quest', status, title: clip(fields[1]), note: (fields[2] ?? '').slice(0, 120) } : null
  }
  if (kind === '受伤' || kind === '恢复') {
    // Whom: one of the party by name, the party, or everyone; nobody named is the player. The size may come second.
    // 气力 rather than life, wherever in the mark it is said.
    const energy = fields.some(field => ENERGY.test(field))
    const rest = fields.filter(field => !ENERGY.test(field))
    const [size, who] = LIFE_SIZE[rest[0]] || !LIFE_SIZE[rest[1]] ? rest : [rest[1], rest[0]]
    const whom = lifeWho(who)
    return { kind: kind === '受伤' ? 'hurt' : 'heal', size: (kind === '受伤' && LIFE_SIZE[size] === 'full' ? 'heavy' : LIFE_SIZE[size]) ?? 'light', ...(whom ? { who: whom } : {}), ...(energy ? { what: 'energy' } : {}) }
  }
  if (kind === '晋升') return fields[0] ? { kind: 'promote', name: clip(fields[0]) } : null
  if (kind === '进化') return fields[1] ? { kind: 'form', who: clip(fields[0]), name: clip(fields[1]) } : fields[0] ? { kind: 'form', name: clip(fields[0]) } : null
  if (kind === '理智') return { kind: 'sanity', back: fields.includes('回复'), size: SIZE[fields.find(field => SIZE[field])] ?? 'light' }
  if (kind === '异常') {
    if (fields[0] === '解除') return fields[1] ? { kind: 'mend', name: clip(fields[1]) } : null
    const size = fields.slice(1).find(field => SIZE[field])
    return fields[0] ? { kind: 'ail', name: clip(fields[0]), stat: fields.slice(1).find(field => field && field !== size) ?? '', size: SIZE[size] ?? 'light' } : null
  }
  if (kind === '领悟') {
    const points = /^[+＋]?\s*(\d{1,3})\s*点?$/.exec(fields[1] ?? '')?.[1]
    return fields[0] && points ? { kind: 'insight', name: clip(fields[0]).slice(0, 12), points: Math.min(10, Math.max(1, Number(points))) } : null
  }
  if (kind === '印记') return (fields[0] === '沉沦' || fields[0] === '淡去') && fields[1] ? { kind: 'brand', act: fields[0] === '沉沦' ? 'fall' : 'ease', name: clip(fields[1]) } : null
  if (kind === '同伴') return PARTY[fields[0]] && fields[1] ? { kind: 'party', act: PARTY[fields[0]], name: clip(fields[1]) } : null
  if (kind === '视角') return VIEW.test(fields[0]) ? (fields[1] ? { kind: 'view', name: clip(fields[1]) } : null) : fields[0] ? { kind: 'view', name: clip(fields[0]) } : null
  return fields[0] ? { kind: 'learn', name: clip(fields[0]), ...(fields[1] ? { who: clip(fields[1]) } : {}) } : null
}

/** The mark of a 切磋 with one of the bestiary, as the server puts it on a reply that did not write it (engine.mjs). */
export const sparMark = name => `【战斗|${name}:精英|切磋】`

/** Whether a name can stand in a mark as it is: nothing in it that the mark reads as its own. */
export const markableName = name => typeof name === 'string' && /^[^|｜:：【】<>[\]［］〖〗〔〕,，、\n]{1,40}$/.test(name)

const blank = text => text.replace(/[^\n]/g, ' ')

/** The text with everything that is not the story blanked out, so places in it are places in the text. */
function storyOnly(source, blocks) {
  let open = source.replace(REASONING, blank).replace(SELF_CHECK_BLOCK, blank).replace(SEALED, blank).replace(KEYCAP_LINE, blank)
  for (const block of asideBlocks(source, blocks)) open = open.slice(0, block.start) + blank(open.slice(block.start, block.end)) + open.slice(block.end)
  const { choices } = otherChoices(open)
  if (!choices.length) return open
  return open.split('\n').map(line => (choices.some(choice => line.includes(choice)) ? blank(line) : line)).join('\n')
}

function storyMarks(text) {
  const source = String(text ?? '')
  const blocks = replyBlocks(source)
  const marks = []
  for (const match of storyOnly(source, blocks).matchAll(MARK)) {
    const mark = readMark(match[1], match[2])
    if (mark) marks.push({ mark, start: match.index, end: match.index + match[0].length })
  }
  return { source, marks, blocks }
}

const GATES = ['check', 'battle']
const isGate = mark => GATES.includes(mark.kind)

/** What this reply stops on: its first 【检定】 or 【战斗】 in the story, or null. */
export function gateOf(text) {
  return storyMarks(text).marks.find(item => isGate(item.mark))?.mark ?? null
}

/**
 * A reply cut after the mark it stops on: what the model wrote past it is not kept. → { text, gate }
 * @param kinds - the stops that count this turn; any other mark of the kind is left to fall out of what is shown.
 */
export function cutAtGate(text, kinds = GATES) {
  const { source, marks, blocks } = storyMarks(text)
  const found = marks.find(item => kinds.includes(item.mark.kind))
  if (!found) return { text: source, gate: null }
  // A stop inside the story's wrapper (<content>…) keeps its closing tag: a preset's regex looks for the pair.
  const closing = blocks.filter(block => block.start < found.end && found.end <= block.close && block.end > block.close).map(block => source.slice(block.close, block.end))
  return { text: [source.slice(0, found.end).trimEnd(), ...closing].join('\n'), gate: found.mark }
}

/** What the reply's story changes: the marks that are not a stop. */
export function replyMarks(text) {
  return storyMarks(text).marks.map(item => item.mark).filter(mark => !isGate(mark))
}

/**
 * Where a reply's first change comes (a thing gained, a wound, a quest): the last line of the story before it, the
 * marks left out. '' for a reply that opens on one, null for one with none.
 */
export function changeWords(text) {
  const { source, marks } = storyMarks(text)
  const first = marks.find(item => !isGate(item.mark))
  if (!first) return null
  return withoutGameMarks(source.slice(0, first.start)).split('\n').map(line => line.trim()).filter(Boolean).at(-1) ?? ''
}

/** An action choice as shown and sent, with the roll or the fight it asks for. */
export function parseChoice(text) {
  let check = null
  let fight = null
  const rest = String(text ?? '').replace(MARK, (whole, kind, body) => {
    const mark = readMark(kind, body)
    if (!mark) return whole
    if (mark.kind === 'check') check = check ?? (mark)
    if (mark.kind === 'battle') fight = fight ?? (mark)
    return ''
  })
  return { text: rest.trim(), check, ...(fight ? { fight } : {}) }
}

/**
 * A choice as compared: its words only, so the same choice sent by a preset's own page (the words in its <font>,
 * maybe with the mark) or by a button (the words, the label taken off) finds what it asks for.
 */
export const choiceKey = text => optionWords(parseChoice(text).text.replace(OPTION_LABEL, '')).replace(/[^0-9A-Za-z㐀-鿿豈-﫿]/g, '')

/** A reply's choices by their words as shown, found by those or by anything with the same choiceKey. */
class ChoiceMap extends Map {
  #loose = new Map()
  set(key, value) {
    const loose = choiceKey(key)
    if (loose && !this.#loose.has(loose)) this.#loose.set(loose, key)
    return super.set(key, value)
  }
  #own(key) {
    return super.has(key) ? key : this.#loose.get(choiceKey(key))
  }
  get(key) {
    const own = this.#own(key)
    return own === undefined ? undefined : super.get(own)
  }
  has(key) {
    return this.#own(key) !== undefined
  }
}

/** What a reply's action choices ask for, by the choice's text as shown. Thinking that names one is no choice. */
function choiceMarks(text, kind) {
  const found = new ChoiceMap()
  const source = outsideReasoning(text).replace(SELF_CHECK_BLOCK, '')
  const lines = source.split('\n')
  // A wrapped action can span lines, or share one with a different action. Index the same items as the
  // buttons too, retaining the old line lookup for custom card controls outside the list.
  if (/<(?:option|choice|li)[\s>]/i.test(source)) {
    const builtIn = choicesOf(source)
    lines.push(...(builtIn.length ? builtIn : otherChoices(source).choices))
  }
  for (const line of lines) {
    const choice = parseChoice(line)
    if (choice[kind]) found.set(optionWords(choice.text.replace(OPTION_LABEL, '')), choice[kind])
  }
  return found
}

/** The rolls of a reply's choices. Every line is looked at, so a card's own options count as well as the <choices> of the built-in presets. */
export const choiceChecks = text => choiceMarks(text, 'check')

/** The fights of a reply's choices, the same way. */
export const choiceFights = text => choiceMarks(text, 'fight')

/** 【战斗|敌人×数量:档位】 copied as the format is: no fight, and not the card's own either: it goes from what is shown. */
const copiedFight = (kind, body) => kind === '战斗' && /敌人|档位|数量/.test(body)

/** The text without the marks; a line that held nothing else goes with them. */
export function withoutGameMarks(text) {
  return String(text ?? '').split('\n').flatMap(line => {
    const rest = line.replace(MARK, (whole, kind, body) => (readMark(kind, body) || copiedFight(kind, body) ? '' : whole))
    return rest === line ? [line] : rest.trim() ? [rest.trimEnd()] : []
  }).join('\n')
}
