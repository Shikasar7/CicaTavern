// @ts-check
// 游戏规则 in play: what the page shows of them. Loaded only for a chat whose card has rules, or that
// has used them. The sums are in shared/game/, the same the server makes, so the die lands on what the
// model is told.
import { t } from '/i18n.js'
export { albumOf as resonanceAlbum } from '/shared/game/resonance.js'
import { reachedWith } from '/shared/game/achievements.js'
import { foeSheets } from '/shared/game/battle.js'
import { changeWords, choiceChecks, choiceFights, choiceKey, cutAtGate, parseChoice, replyMarks, withoutGameMarks } from '/shared/game/marks.js'
import { AID_BONUS, ATTRIBUTES, MAX_FIELDED, aidFor, applyOps, bestiaryName, chanceFor, checkExperience, checkLine, dcFor, effectOf, fieldedOf, foldOps, gateKinds, knowsOf, leftOut, levelNeeds, nothingToRestore, rankNow, rollCheck, sheetOf, sheetOnPath, startSheet, turnSheet, usableNow } from '/shared/game/sheet.js'
import { beneath, beyond, chanceToWin, encounterSetup, foesLine, playedOut, sparDayOf, sparRefused } from '/shared/game/encounter.js'
import { ailsOn, modifierOf, riskOf } from '/shared/game/dice.js'
import { DOOM } from '/shared/game/plight.js'
import { latestPlace, matchScene, normalizePlace, sceneTime, visitedPlaces } from '/shared/vn.js'
import { turnBare, turnDie, turnPan } from '/game-dice.js'
import { ailName, banner, countWord, currentLook, fitFigure, heroNow, letters } from '/game-look.js'
import { noteChips } from '/vn-hud.js'
import { growthNotes, levelUpCard, pendingOf } from '/game-growth.js'
import * as growth from '/game-growth.js'
import { birthWords, raisesOn, worthChange } from '/game-raise.js'
import { heroSheet, rosterOf, switchedTo } from '/shared/game/heroes.js'

export { createSound } from '/game-sound.js'
export { growth, levelUpCard, pendingOf }
export const fighterShown = growth.fighterShown
export { ACHIEVEMENTS, tallyOf, reachedBy } from '/shared/game/achievements.js'
export { TALENT, TEACH, refinable, refinersOf, teachGuess } from '/shared/game/sheet.js'
export { frameSheet } from '/shared/game/sheet-view.js'
export { heroSheet, rosterOf }
export { bestiaryName, noteChips, latestPlace, matchScene, normalizePlace, sceneTime, visitedPlaces, applyOps, beneath, beyond, playedOut, changeWords, checkExperience, choiceChecks, choiceFights, choiceKey, checkLine, chanceToWin, cutAtGate, effectOf, encounterSetup, foldOps, gateKinds, nothingToRestore, parseChoice, rankNow, rollCheck, turnSheet, usableNow, withoutGameMarks, knowsOf, leftOut, sparDayOf, sparRefused }

const TIER_WORDS = () => ({ crit: t`大成功`, success: t`成功`, close: t`险胜`, fail: t`失败` })
const TIER_HINTS = () => ({ crit: t`超出预期`, success: '', close: t`差一点，做到了但有代价`, fail: t`没做到` })
const RISK_WORDS = () => ({ safe: t`把握大`, risky: t`有风险`, danger: t`危险` })
const FOE_TIERS = () => ({ minion: t`杂兵`, normal: t`普通`, elite: t`精英`, boss: t`首领` })
const FIGHT_TIERS = { won: 'success', lost: 'fail', fled: 'close', story: 'close' }
const GAP_NOTES = () => ({ [-2]: t`远弱于你`, [-1]: t`稍弱于你`, 1: t`稍强于你`, 2: t`强于你`, 3: t`远强于你` })
// From here on a foe is shown as a danger.
const STRONG = 2
const OUT_OF_REACH = 3
const UNKNOWN = '？' // i18n-ignore: a sign, the same in any language
// The die of each look with a frame of its own, in the page's colours.
const pageColour = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim().split(/\s+/).map(Number)
const DIE_LOOKS = {
  console: () => ({ shaded: [24, 42, 140], lit: [120, 150, 255], edge: [255, 255, 255], number: [255, 255, 255], face: [255, 207, 74], onFace: [13, 21, 71], weight: 800, alpha: 1 }),
  bold: () => {
    const [hot, gold, ink, cream] = ['--look-hot-c', '--gold-c', '--deep-c', '--bone-c'].map(pageColour)
    return { shaded: ink.map((value, i) => Math.round(value + (hot[i] - value) * 0.34)), lit: hot, edge: gold, number: cream, face: gold, onFace: ink, weight: 400, alpha: 1 }
  },
  glass: () => ({ shaded: [70, 71, 78], lit: [172, 173, 182], edge: [255, 255, 255], number: [255, 255, 255], face: [242, 242, 246], onFace: [29, 29, 31], weight: 600, alpha: 0.92 }),
}
const SPIN_MS = 1500
// From the die at rest to the word: the stat's bonus is added on the ring first.
const SETTLE_MS = { plain: 460, console: 900, bold: 640, glass: 520 }
const HOLD_MS = 1500
const FADE_MS = 300

/** The sheet the story stands at (or would start with), the card's variables read, with the turn's operations done. */
export function sheetFor(chat, book, ops = []) {
  const reply = chat.path.findLast(node => node.role === 'assistant')
  return applyOps(sheetOf(book, sheetOnPath(chat.path), reply?.state), book, ops).sheet
}

/** The attributes as the 游戏菜单 shows them. */
/** An attribute's name as the card calls it (sheet.named, from sheetOf), else the rules' own. */
const attributeName = (sheet, id) => sheet?.named?.[id] || ATTRIBUTES.find(item => item.id === id)?.name

export const attributesOf = sheet => ATTRIBUTES.map(item => ({ id: item.id, name: attributeName(sheet, item.id), value: sheet.attributes[item.id], modifier: modifierOf(sheet.attributes[item.id]) }))

/** 养成: what a fight's outcome makes of the party, for the fight's last screen: who rose, and who was caught. Null on a card that does not raise. */
export function fightSettled(chat, book, ops, op) {
  if (!raisesOn(book)) return null
  const before = sheetFor(chat, book, ops)
  const after = applyOps(before, book, [op]).sheet
  const rows = (after.party ?? []).flatMap(member => {
    const was = (before.party ?? []).find(other => other.name === member.name)
    return was && member.level > was.level ? [t`${member.name} Lv.${was.level} → ${member.level}`] : []
  })
  const held = new Set([...(before.party ?? []), ...(before.box ?? [])].map(member => member.name))
  const come = op.tamed ? [...(after.party ?? []), ...(after.box ?? [])].find(member => !held.has(member.name)) : null
  return { rows, caught: come?.raised ? { member: come, book, boxed: !(after.party ?? []).includes(come) } : null }
}

/** A word the card has its own name for (book.words), else the app's: the caller gives that, in the page's language. */
export const cardWord = (book, key, fallback) => book?.words?.[key] || fallback
export { MAX_FIELDED, fieldedOf, levelNeeds }
export { withOwn } from '/shared/game/sheet.js'

/** 按角色定开局's 强度档 in the page's words (start.js TIERS). */
export const START_TIERS = () => ({ common: t`普通人`, skilled: t`好手`, expert: t`高手`, peak: t`顶尖`, legend: t`传说` })

/** What holds the player back, as the 游戏菜单 shows it. */
export const ailsOf = sheet => (sheet.conditions ?? []).map(item => ({
  name: item.name,
  shown: ailName(item.name),
  effect: `${attributeName(sheet, item.stat) ?? t`所有属性`} −${ailsOn([item], item.stat)[0].by}`,
  days: item.days,
  turns: item.turns,
  // 处境 (plans/29): how deep, and whose.
  ...(item.stacks ? { stacks: item.stacks } : {}),
  ...(item.by ? { by: item.by } : {}),
}))

/** 印记 (plans/29), as the 游戏菜单 shows them: how deep and how often given in to, against what the bad end asks for. */
export const brandsOf = sheet => (sheet.brands ?? []).map(item => ({ name: item.name, layers: item.layers, falls: item.falls, by: item.by ?? [], doom: item.doom === true, most: DOOM }))

const LAYER_WORDS = () => ['', t`一层`, t`二层`, t`三层`]

/** What low sanity does, as the 游戏菜单 shows it. */
export const strainOf = sheet => (sheet.strain ?? []).map(item => t`${ailName(item.name)}：${attributeName(sheet, item.stat)} −${ailsOn([item], item.stat)[0].by}`)

/** The same in a line, for the HUD. */
export const ailLine = sheet => (sheet.conditions ?? []).map(item => (item.stacks ? t`${ailName(item.name)}（${LAYER_WORDS()[item.stacks]}）` : ailName(item.name))).join(t`、`)

/** 印记 in a line, short enough for the HUD: 媚印 2/5层 沉沦1/3. */
export const brandLine = sheet => (sheet.brands ?? []).filter(item => item.layers || item.falls).map(item => (item.doom ? t`${item.name} ${item.layers} 层（已入魔）` : t`${item.name} ${item.layers}/${DOOM.layers}层 沉沦${item.falls}/${DOOM.falls}`)).join(t`、`)

const PARTY_LABELS = () => ({ join: name => t`${name}入队`, leave: name => t`${name}离队`, bench: name => t`${name}待命`, field: name => t`${name}出战`, up: name => t`${name}前移`, back: name => t`${name}归队`, store: name => t`${name}寄养`, fetch: name => t`接回${name}` })

/** A turn's operation as its tag by the input box. */
export function opLabel(op) {
  // 资质道具: used on one of the party.
  if (op.op === 'use' && op.who) return t`给${op.label ?? op.who}用 ${op.name}`
  if (op.op === 'use') return t`使用 ${op.name}`
  if (op.op === 'gain') return t`添加 ${op.name}`
  if (op.op === 'lose') return t`减少 ${op.name}`
  if (op.op === 'life') return t`生命改为 ${op.value}`
  if (op.op === 'energy') return t`气力改为 ${op.value}`
  if (op.op === 'sanity') return t`理智改为 ${op.value}`
  if (op.op === 'point' && op.who) return t`${op.who}加点 ${ATTRIBUTES.find(item => item.id === op.id)?.name ?? ''}`
  if (op.op === 'point') return t`加点 ${ATTRIBUTES.find(item => item.id === op.id)?.name ?? ''}`
  if (op.op === 'party' && op.act === 'swap') return t`${op.label ?? op.name}和${op.other ?? op.with}换位`
  if (op.op === 'party') return PARTY_LABELS()[op.act]?.(op.name) ?? op.name
  if (op.op === 'mend') return t`解除 ${ailName(op.name)}`
  if (op.op === 'hero') return t`切换到 ${op.name}`
  // 压制技 (plans/38): the two carried into the next fight.
  if (op.op === 'pins') return t`压制技：${op.names.join(t`、`)}`
  if (op.op === 'equip') return op.who ? t`${op.who}装上 ${op.name}` : t`装上 ${op.name}`
  if (op.op === 'unequip') return op.who ? t`${op.who}卸下${growth.PLACE_WORDS()[op.slot]}` : t`卸下${growth.PLACE_WORDS()[op.slot]}`
  if (op.op === 'resonance') return t`${op.name}学会共鸣`
  if (op.op === 'partner') return t`确认共鸣搭档同行`
  if (op.op === 'form') return op.who ? t`${op.who}：${op.label ?? t`进化`}` : op.label ?? t`进化`
  if (op.op === 'perk') return op.skip ? t`不选，换成属性点` : op.who ? t`${op.who}：${op.label ?? op.key}` : op.label ?? op.key
  return op.status === 'new' ? t`新任务 ${op.name}` : op.status === 'done' ? t`完成 ${op.name}` : t`失败 ${op.name}`
}

// Done more than once, these add up: one tag. The order of the others (待命, then 出战) says something.
const ADDING_UP = ['use', 'gain', 'lose', 'point']
// A number set again and again (a held +: 71, 72, 73…) is one tag, what it came to.
const SET_WORDS = book => ({ life: cardWord(book, 'life', t`生命`), energy: t`气力`, sanity: t`理智` })
/**
 * The operations as their tags: [{ label, at: their places in `ops` }]. With `before` (the sheet they are done on),
 * a number set says how far it moved: 「生命 +6 → 77」 (in the card's word for it, from `book`).
 */
export function opTags(ops, before = null, book = null) {
  const words = SET_WORDS(book)
  const tags = new Map()
  ops.forEach((op, i) => {
    const label = opLabel(op)
    const key = words[op.op] ? op.op : ADDING_UP.includes(op.op) ? label : i
    const tag = tags.get(key)
    if (tag) Object.assign(tag, { op, label }).at.push(i)
    else tags.set(key, { op, label, at: [i] })
  })
  return [...tags.values()].map(({ op, label, at }) => {
    const from = Number(before?.[op.op])
    if (words[op.op]) return { label: Number.isFinite(from) ? `${words[op.op]} ${signed(op.value - from)} → ${op.value}` : label, at }
    if (at.length === 1) return { label: op.by ? `${label} · ${op.by}` : label, at }
    return { label: op.op === 'point' ? `${label} +${at.length}` : t`${label}（${at.length} 次）`, at }
  })
}

const counts = sheet => new Map((sheet?.things ?? []).map(thing => [thing.name, thing.count]))

/** All the experience a sheet has come by, levels included: what is left over goes down at a new level. */
function earnedBy(sheet, book) {
  let total = sheet.experience ?? 0
  for (let level = 1; level < (sheet.level ?? 1); level++) total += levelNeeds(level, book)
  return total
}

/** 成就, in the player's words: a name and what it takes. */
export const achievementWords = () => ({
  'first-win': [t`初战告捷`, t`打赢第一场战斗`],
  veteran: [t`身经百战`, t`打赢 10 场战斗`],
  boss: [t`擒贼擒王`, t`打败一个首领`],
  narrow: [t`死里逃生`, t`生命不到两成时打赢`],
  untouched: [t`毫发无伤`, t`一点伤没受就打赢`],
  escape: [t`走为上策`, t`从战斗里成功逃脱`],
  'first-crit': [t`天赐良机`, t`第一次掷出大成功`],
  lucky: [t`鸿运当头`, t`掷出 5 次大成功`],
  'first-quest': [t`言出必行`, t`完成第一个任务`],
  quests: [t`有始有终`, t`完成 5 个任务`],
  level: [t`小有所成`, t`升到 5 级`],
  places: [t`行遍四方`, t`去过 5 个地方`],
})

/** 成就 the reply at this node brought, as the HUD's notes. */
export function achievementNotes(path, nodeId) {
  const words = achievementWords()
  return reachedWith(path, nodeId).map(item => ({ kind: 'achievement', icon: '🏆', text: t`成就：${words[item.id][0]}` }))
}

/** What a reply changed on the sheet, as the HUD's notes (web/vn-hud.js): life, growth, things, quests, what was learned, what holds the player back. */
export function sheetNotes(sheetBefore, after, book, replyText = '') {
  if (!after) return []
  const notes = []
  // The first reply has only the rule book's opening sheet to go by. 群像: another of the heroes played now is told
  // apart from what they had themselves, not from the one before (whose bag is not theirs).
  const prior = sheetBefore ?? startSheet(book)
  const switched = after.hero && prior.hero && after.hero !== prior.hero ? switchedTo(prior, book, after.hero) : null
  if (after.hero && prior.hero && after.hero !== prior.hero) notes.push({ kind: 'level', icon: '👁', text: t`视角：${after.hero}` })
  const before = switched ?? prior
  const bindings = book.bindings ?? {}
  // A field the card keeps itself says so through its own variable.
  const moved = (field, label) => {
    const delta = (after[field] ?? 0) - (before[field] ?? 0)
    if (delta && !bindings[field]) notes.push({ kind: delta > 0 ? 'up' : 'down', field, label, delta })
  }
  moved('life', cardWord(book, 'life', t`生命`))
  if (after.sanity !== undefined && before.sanity !== undefined) {
    // Broken by a shock it comes back up a little: no gain to report.
    const broke = after.sanity > before.sanity && replyMarks(replyText).some(mark => mark.kind === 'sanity' && !mark.back)
    if (broke && !bindings.sanity) notes.push({ kind: 'lose', icon: '🧠', text: t`理智崩溃` })
    else moved('sanity', t`理智`)
  }
  if (book.level === 'full') {
    moved('energy', book.energyName || t`气力`)
    // A rank the story raised is no experience earned, whatever the levels add up to.
    const earned = replyMarks(replyText).some(mark => mark.kind === 'promote') ? 0 : earnedBy(after, book) - earnedBy(before, book)
    if (earned > 0) notes.push({ kind: 'up', field: 'experience', label: cardWord(book, 'experience', t`经验`), delta: earned })
    // A card that counts growth says what the level brought under the reply (levelUpCard): here only that it came.
    if ((after.level ?? 1) > (before.level ?? 1) && !bindings.level && !bindings.rank) notes.push({ kind: 'level', icon: '⭐', text: growth.growsOn(book) ? t`升到 ${after.level} 级` : t`升到 ${after.level} 级，有属性点可以加` })
    const rank = rankNow(after, book)
    if (rank !== rankNow(before, book) && !bindings.level && !bindings.rank) notes.push({ kind: 'level', icon: '⭐', text: t`晋升：${rank}` })
  }
  const [had, has] = [counts(before), counts(after)]
  for (const [item, count] of has) if (count > (had.get(item) ?? 0)) notes.push({ kind: 'gain', item, count: count - (had.get(item) ?? 0) })
  for (const [item, count] of had) if (count > (has.get(item) ?? 0)) notes.push({ kind: 'lose', item, count: count - (has.get(item) ?? 0) })
  for (const quest of after.quests) {
    const was = before.quests.find(item => item.title === quest.title)
    if (was?.status === quest.status) continue
    const text = quest.status === 'new' ? t`新任务：${quest.title}` : quest.status === 'done' ? t`任务完成：${quest.title}` : t`任务失败：${quest.title}`
    notes.push({ kind: quest.status === 'failed' ? 'lose' : 'gain', icon: '📜', text })
  }
  for (const skill of after.skills) if (!before.skills.includes(skill)) notes.push({ kind: 'gain', icon: '✨', text: t`学会：${skill}` })
  // 队伍: who came, who went, who is hurt, and what they learned or rose to.
  const was = new Map((before.party ?? []).map(member => [member.name, member]))
  const now = new Map((after.party ?? []).map(member => [member.name, member]))
  for (const [name, member] of now) {
    const old = was.get(name)
    if (!old) {
      if (member.hero) notes.push({ kind: 'gain', icon: '🤝', text: book.words?.party ? t`${name}汇合，加入了${book.words.party}` : t`${name}汇合，加入了队伍` })
      else notes.push({ kind: 'gain', icon: '🤝', text: book.words?.party ? t`${name}加入了${book.words.party}` : t`${name}加入了队伍` })
      if (member.raised) notes.push({ kind: 'level', icon: '⭐', text: [`Lv.${member.level}`, birthWords(member)].filter(Boolean).join(' · ') })
      if (member.points) notes.push({ kind: 'level', icon: '⭐', text: t`${name}有 ${member.points} 点属性可以加` })
    } else {
      if (member.hurt && !old.hurt) notes.push({ kind: 'lose', icon: '🩹', text: t`${name}负伤，暂时不能上场` })
      if (!member.hurt && old.hurt) notes.push({ kind: 'gain', icon: '🌿', text: t`${name}伤好了` })
      if (member.level > old.level) notes.push({ kind: 'level', icon: '⭐', text: t`${name}升到 ${member.level} 级` + (member.form === old.form ? worthChange(old, member, book) : '') })
      for (const skill of member.skills) if (!old.skills.includes(skill)) notes.push({ kind: 'gain', icon: '✨', text: t`${name}学会：${skill}` })
    }
  }
  // 寄养: one caught with no room for it, or left behind by choice, is not gone.
  const kept = new Set((after.box ?? []).map(member => member.name))
  const keptBefore = new Set((before.box ?? []).map(member => member.name))
  for (const name of kept) if (!keptBefore.has(name)) notes.push({ kind: 'gain', icon: '🏡', text: t`${name}寄养起来了` })
  for (const name of was.keys()) if (!now.has(name) && !kept.has(name)) notes.push({ kind: 'lose', icon: '👋', text: book.words?.party ? t`${name}离开了${book.words.party}` : t`${name}离开了队伍` })
  notes.push(...growthNotes(before, after, book))
  const named = (list, item) => (list ?? []).some(other => other.name === item.name)
  for (const item of after.conditions ?? []) if (!named(before.conditions, item)) notes.push({ kind: 'lose', icon: '🩹', text: t`状态：${ailName(item.name)}` })
  for (const item of before.conditions ?? []) if (!named(after.conditions, item)) notes.push({ kind: 'gain', icon: '🌿', text: t`恢复：${ailName(item.name)}` })
  // The story spent something that was never in the bag: the player should know the two have parted.
  if (!bindings.things) {
    const marks = replyMarks(replyText)
    const gained = new Set(marks.filter(mark => mark.kind === 'gain').map(mark => mark.name))
    for (const mark of marks) if (mark.kind === 'lose' && !had.has(mark.name) && !gained.has(mark.name)) notes.push({ kind: 'lose', icon: '⚠', text: t`背包里没有${mark.name}` })
  }
  return notes
}

/** A choice's label: 灵巧 · 成功率 65% · 有风险, `short` for one line on a phone. → { text, short, risk } */
export function checkNote(sheet, book, check) {
  const percent = chanceFor(sheet, book, check)
  const risk = riskOf(percent)
  const { lacks } = aidFor(sheet, check)
  return { text: [check.stat, bagWords(sheet, check), t`成功率 ${percent}%`, RISK_WORDS()[risk]].filter(Boolean).join(' · '), short: lacks ? t`缺${lacks}` : `${percent}%`, risk }
}

/** What the bag does for a check, in words: 绳索 +2, 缺铜钥匙. */
function bagWords(sheet, check) {
  const { aid, lacks } = aidFor(sheet, check)
  return [lacks ? t`缺${lacks}` : check.needs ? t`有${check.needs}` : '', aid ? `${aid} +${AID_BONUS}` : ''].filter(Boolean).join(' · ')
}

/** A choice with no roll, beside those with one: it will work, and go only so far. */
export const safeNote = () => ({ text: t`稳妥`, risk: 'safe' })

/** How strong a fight's foes are in a word: the strongest of them, a 首领 not known. */
function foesLevel(setup) {
  const foes = foeSheets(setup)
  return foes.some(foe => foe.tier === 'boss') ? UNKNOWN : Math.max(...foes.map(foe => foe.level))
}

/** 开局 in a few words: 先手、敌人只剩 70%. What the way into a fight gives or costs, '' when it is a plain one. */
export function openingWords(setup) {
  const opening = setup.opening
  if (!opening) return ''
  const share = value => Math.round(value * 100)
  return [
    opening.first ? t`先手` : '',
    opening.open ? t`敌人有破绽` : '',
    opening.boost ? t`开场强化` : '',
    opening.life ? t`敌人只剩 ${share(opening.life)}%` : '',
    ...Object.entries(opening.lives ?? {}).map(([name, value]) => t`${name}只剩 ${share(value)}%`),
    opening.caught ? t`被偷袭` : '',
  ].filter(Boolean).join(t`、`)
}
const withOpening = (text, setup) => (openingWords(setup) ? t`${text} · 开局：${openingWords(setup)}` : text)

/** A fight among the choices: ⚔ 战斗：灰狼 ×2 · 等级 1 · 胜算约 85%. → { text, short, risk }, `risk` as the note's classes. */
export const fightNote = (setup, chance) => ({ text: withOpening(t`⚔ 战斗：${foesLine(setup.foes)} · 等级 ${foesLevel(setup)} · 胜算约 ${chance}%`, setup), short: t`战斗 ${chance}%`, risk: `${riskOf(chance)} fight` })

/** What is waiting at a fight: 灰狼 ×2、狼王 · 胜算约 95%. */
export const encounterLine = (setup, chance) => withOpening(t`${foesLine(setup.foes)} · 胜算约 ${chance}%`, setup)

/** The panel in front of a fight: each kind of foe, its level and what it is made of. A 首领's numbers are found out by fighting it. */
/** A foe's picture, its white taken off as soon as that is done. */
function cutOutImage(el, picture) {
  const image = el('img', { src: picture, alt: '' })
  import('/game-battle.js').then(({ cutPicture }) => cutPicture(picture)).then(cut => { if (cut) image.src = cut })
  return image
}

/** What the player should know before going in: how far out of reach this is. */
function encounterWarning(foes) {
  const worst = Math.max(...foes.map(foe => foe.gap))
  if (worst < STRONG) return ''
  if (worst < OUT_OF_REACH) return t`对手比你强得多，打起来很危险。`
  return foes.some(foe => foe.noEscape) ? t`差距太大，硬打赢不了，也逃不掉。想想别的办法。` : t`差距太大，硬打赢不了。打不过就逃，或者想想别的办法。`
}

export function encounterCards(el, setup, /** @type {(name: string) => { picture: string }} */ shown = () => ({ picture: '' }), words = {}) {
  const kinds = new Map()
  const foes = foeSheets(setup)
  for (const foe of foes) {
    const key = `${foe.name}:${foe.tier}`
    if (kinds.has(key)) kinds.get(key).count += 1
    else kinds.set(key, { ...foe, count: 1 })
  }
  const stat = (label, value) => el('span', { class: 'encounter-stat' }, [el('small', { text: label }), el('b', { text: String(value) })])
  const warning = encounterWarning(foes)
  return el('div', { class: 'encounter' }, [...[...kinds.values()].map(foe => {
    const known = foe.tier !== 'boss'
    const { picture } = shown(foe.name)
    const traits = [foe.type ? t`${foe.type}系` : '', foe.charges ? t`会蓄力` : '', foe.noEscape ? t`逃不掉` : '', growth.foeAddsLine(foe.adds)].filter(Boolean).join(t`、`)
    return el('div', { class: `encounter-foe tier-${foe.tier}${foe.gap >= STRONG ? ' strong' : ''}` }, [
      el('span', { class: 'encounter-face', 'aria-hidden': 'true' }, picture ? cutOutImage(el, picture) : foe.name.slice(0, 1)),
      el('span', { class: 'encounter-who' }, [
        el('b', { text: foe.count > 1 ? `${foe.name} ×${foe.count}` : foe.name }),
        el('small', { text: [words[foe.tier] || FOE_TIERS()[foe.tier], foe.rank, GAP_NOTES()[foe.gap], traits, foe.since ? t`${foe.since} 级时交过手` : ''].filter(Boolean).join(' · ') }),
      ]),
      stat(t`等级`, known ? foe.level : UNKNOWN),
      stat(words.life || t`生命`, known ? foe.life : UNKNOWN),
      stat(t`攻击`, known ? foe.attack : UNKNOWN),
    ])
  }), warning ? el('p', { class: 'encounter-warn', text: warning }) : null].filter(Boolean))
}

const FIGHT_ENDS = () => ({ won: t`胜利`, lost: t`战败`, fled: t`逃脱` })

/** A fight as the transcript shows it, life and experience in the card's words (`book`). */
export function battleLine(battle, book = null) {
  if (battle.over === 'story') return battle.spar ? t`没有切磋下去：${battle.foes}` : t`没有开打，交给了剧情：${battle.foes}`
  const report = battle.resonance ? ' · ' + battle.resonance : ''
  const gained = battle.experience ? ` · ${cardWord(book, 'experience', t`经验`)} +${battle.experience}` : ''
  // 切磋: nothing of it stays, so no life to show; another that day is worth no experience, and says so.
  if (battle.spar) return t`切磋 · ${FIGHT_ENDS()[battle.over]} · ${battle.rounds} 回合${gained}${battle.spar === 'again' ? t` · 今天已经切磋过，不长经验` : ''}` + report
  return t`战斗 · ${FIGHT_ENDS()[battle.over]} · ${battle.rounds} 回合 · ${cardWord(book, 'life', t`生命`)} ${battle.life}/${battle.maxLife}${gained}` + report
}

/** A roll in words: 掷出 14，灵巧 +2，共 16，需要 12. */
function rollSum(result) {
  const added = addedTo(result).map(([label, value]) => `${label} ${value}`)
  return [t`掷出 ${result.roll}`, ...added, ...(added.length ? [t`共 ${result.total}`] : []), t`需要 ${result.dc}`, ...(result.lacks ? [t`缺${result.lacks}`] : [])].join(t`，`)
}

const signed = number => `${number < 0 ? '−' : '+'}${Math.abs(number)}`

/** What went on top of the die: the attribute, the thing that helped, then what held the player back. → [[label, value]] */
function addedTo(result) {
  const ails = result.ails ?? []
  const own = result.modifier + ails.reduce((sum, ail) => sum + ail.by, 0) - (result.aid?.by ?? 0)
  return [...(own ? [[result.stat || t`加成`, signed(own)]] : []), ...(result.aid ? [[result.aid.name, signed(result.aid.by)]] : []), ...ails.map(ail => [ailName(ail.name), signed(-ail.by)])]
}

/** A roll as the transcript shows it. */
export function rollLine(result) {
  const stat = result.stat ? t`${result.stat}检定` : t`检定`
  return `${stat} · ${rollSum(result)} · ${TIER_WORDS()[result.tier]}`
}

/** What kept showing while the model writes on from a roll. → { tier, text } */
export function rollOutcome(result, book) {
  const earned = checkExperience(book, result)
  return { tier: result.tier, text: `${rollLine(result)}${earned ? ` · ${cardWord(book, 'experience', t`经验`)} +${earned}` : ''}` }
}

/** The same for a fight. `over` is how it ended. → { tier, text } */
export const fightOutcome = over => ({ tier: FIGHT_TIERS[over], text: over === 'story' ? t`没有开打，交给了剧情` : t`战斗 · ${FIGHT_ENDS()[over]}` })

/** How hard a roll is, in a word. */
function difficultyWord(dc) {
  return dc <= 9 ? t`容易` : dc <= 13 ? t`一般` : dc <= 17 ? t`困难` : t`极难`
}

/** What is waiting at a stop: 灵巧检定 · 难度一般 · 成功率 65%. */
export function gateLine(sheet, book, check) {
  const stat = check.stat ? t`${check.stat}检定` : t`检定`
  const what = [stat, bagWords(sheet, check)].filter(Boolean).join(' · ')
  return t`${what} · 难度${difficultyWord(dcFor(check.dc, book.difficulty))} · 成功率 ${chanceFor(sheet, book, check)}%`
}

/** What is thrown, as the look has it. */
function dieFor(look, canvas, result, { duration, still, font, told }) {
  if (look === 'ink') return turnPan(canvas, result, { duration, still, font, word: countWord, told })
  if (look === 'plain') return turnDie(canvas, result, { duration, still, font })
  return turnBare(canvas, result, { duration, still, steps: look === 'console' ? 34 : 0, look: { font, ...DIE_LOOKS[look]() } })
}

/**
 * The die across the picture, landing on the roll. A click skips what is left. Timers, not animation frames: a
 * window out of sight still has to finish. `el` is the page's element maker; `book` says what the roll is worth;
 * `into`, a modal window to show over (the page under it is hidden); `hint`, the line under it in place of the tier's.
 * → a promise, when it has gone.
 */
export function showRoll(el, result, sound = null, book = null, { into = null, hint: said = null } = {}) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const { look } = currentLook()
  sound?.play('dice')
  const sum = el('div', { class: 'roll-sum', text: rollSum(result) })
  const tier = el('div', { class: 'roll-tier' }, letters(el, TIER_WORDS()[result.tier]))
  const earned = book ? checkExperience(book, result) : 0
  const hint = said ?? [result.lacks ? t`缺${result.lacks}，做不到` : TIER_HINTS()[result.tier], earned ? `${cardWord(book, 'experience', t`经验`)} +${earned}` : ''].filter(Boolean).join(' · ')
  const dial = el('canvas', { class: 'roll-dial', 'aria-hidden': 'true' })
  const big = el('div', { class: 'roll-big', 'aria-hidden': 'true' })
  const line = (i, label, value) => el('div', { class: 'roll-line', style: `--i: ${i}` }, [el('span', { text: label }), el('b', { text: String(value) })])
  const added = addedTo(result).map(([label, value]) => line(1, label, value))
  const calc = el('div', { class: 'roll-calc', 'aria-hidden': 'true' }, [line(0, t`掷出`, result.roll), ...added, el('hr', { style: '--i: 2' }), line(2, t`合计`, result.total), line(3, t`需要`, result.dc)])
  const figure = look === 'bold' && heroNow() ? el('img', { class: 'look-figure roll-hero', src: heroNow(), alt: '' }) : null
  if (figure) fitFigure(figure, heroNow())
  const layer = el('div', { class: `roll-layer ${result.tier}`, role: 'status' }, [
    figure,
    el('div', { class: 'roll-stage' }, [el('div', { class: 'roll-title' }, letters(el, result.stat ? t`${result.stat}检定` : t`检定`)), el('div', { class: 'roll-dial-box' }, [dial, big]), calc, tier]),
    sum,
    hint ? el('div', { class: 'roll-hint', text: hint }) : null,
  ])
  // Full screen shows only what is inside it.
  ;(into ?? document.fullscreenElement ?? document.body).append(layer)
  const font = getComputedStyle(layer).fontFamily
  const die = dieFor(look, dial, result, { duration: SPIN_MS, still, font, told: n => { big.textContent = countWord(n) } })
  return new Promise(resolve => {
    const timers = []
    const later = (ms, fn) => timers.push(setTimeout(fn, ms))
    const clear = () => timers.splice(0).forEach(clearTimeout)
    const leave = () => {
      clear()
      layer.classList.add('leaving')
      later(FADE_MS, () => {
        die.stop()
        layer.remove()
        resolve()
      })
    }
    const land = () => {
      clear()
      die.rest()
      layer.classList.add('landed')
      later(still ? 0 : SETTLE_MS[look] ?? SETTLE_MS.plain, () => {
        layer.classList.add('settled')
        if (look === 'bold' && !still) banner(el, layer, { text: TIER_WORDS()[result.tier], small: rollSum(result), picture: heroNow(), ms: 1350 })
        later(look === 'bold' && !still ? 1350 + 200 : HOLD_MS, leave)
      })
    }
    layer.addEventListener('click', event => {
      event.stopPropagation()
      return layer.classList.contains('landed') ? leave() : land()
    })
    if (still) return land()
    later(SPIN_MS, land)
  })
}
