// 遭遇: a fight in the story. Where it comes from (the mark a reply stopped on) and what it comes to (the numbers the
// turn after it settles). The page and the server both work these out from what was done: what the page reports is
// played through again, so what the model is told is what the rules say happened.
import { MAX_LEVELS, MAX_PARTY, alliesOf, attemptSetup, autoCommands, battleSetup, cleanOpening, fieldFoes, foesOf, levelBeside, playerOf, replay, rewardOf, shockOf, simulate, startBattle, step, tameTry } from './battle.js'
import { resonanceSetup } from './resonance.js'
import { modifierOf } from './dice.js'
import { MAX_BOX, alliesFor, helperOf, bestiaryName, effectOf, fieldedOf, gateKinds, guardOn, luresOf, pinnedOf, playerGrowth, rulesOn, typesFor, withOwn } from './sheet.js'
import { INSIGHT } from './guard.js'
import { foesFollow, growsOn, wornWorth } from './growth.js'
import { betterTalent, born, foeGrown, foeLevel, leastTalent, raisesOn, rankOf } from './raise.js'
import { gapBetween, rankPower, standingAt, standingOf, strengthOf } from './rank.js'
import { brandsByKind, leftBy, plightByFoe } from './plight.js'
import { stateTime, storyDay } from '../vn.js'
import { markableName } from './marks.js'

const EXPERIENCE = { minion: 10, normal: 20, elite: 50, boss: 150 }
const CHANCE_RUNS = 200
const ENDS = ['won', 'lost', 'fled', 'story']
const MAX_ACTIONS = 300
const OVER_WORDS = { won: '胜利', lost: '战败', fled: '逃脱' }

/**
 * A foe as the player faces it now. → { foe, met? }. On a card that counts growth, one the story gave only a word
 * for (相当、稍强) follows part of what growing is worth, and is as strong as when the player first met it: a word
 * is how it stood to the player then, not now. `met`: what to remember of it, the first time or when the story says
 * it has grown stronger since. One with a rank of its own is as strong as its rank, always.
 */
/**
 * 切磋 with one of the house (shared/sim/bouts.js friendly): how they stand to the player by their own level, `peer`, the
 * gap whose level shown comes nearest it, so each is as strong as they are, and grows as they do (user 2026-12-17:
 * 切磋的各个角色等级甚至属性都一样).
 */
const PEER_GAPS = [-2, -1, 0, 1, 2, 3]
/**
 * How one at a level of their own stands to the player, finely (battle.js between): { gap (the nearest of GAPS, for what
 * is told and counted by it), fine (where between them) }. Beyond the gaps there are, the last of them.
 */
const PEER_LEVELS = PEER_GAPS.map(gap => levelBeside({ tier: 'normal', gap }, 100) - 100)
export function peerStrength(tier, peer, level) {
  const want = peer - (levelBeside({ tier, gap: 0 }, level))
  let fine = PEER_GAPS[0]
  if (want >= PEER_LEVELS.at(-1)) fine = PEER_GAPS.at(-1)
  else if (want > PEER_LEVELS[0]) {
    const i = PEER_LEVELS.findIndex((at, n) => want >= at && want < PEER_LEVELS[n + 1])
    fine = PEER_GAPS[i] + (want - PEER_LEVELS[i]) / (PEER_LEVELS[i + 1] - PEER_LEVELS[i])
  }
  fine = Math.round(fine * 100) / 100
  return { gap: Math.round(fine), fine }
}
export const peerGap = (tier, peer, level) => PEER_GAPS.reduce((best, gap) => (Math.abs(levelBeside({ tier, gap }, level) - peer) < Math.abs(levelBeside({ tier, gap: best }, level) - peer) ? gap : best), 0)

function facing(group, sheet, book, difficulty) {
  // 招式效果: what the card's bestiary says this kind does with its blows; the fight keeps what its tier has room for.
  // 异化流浪犬A is one of the bestiary's 异化流浪犬 (bestiaryName).
  const kind = book.foes?.[bestiaryName(book.foes, group.name)]
  const adds = kind?.adds
  // 类型克制: its type, on a card that has types.
  const type = book.types ? kind?.type : ''
  // 擒技: what the bestiary says it can hold the player with, and which of the bestiary it is (what 处境 it left are by that name).
  const holds = kind?.holds
  // 护体 (plans/38): what the bestiary says it has, or none; not said, its tier's own.
  const guard = kind?.guard
  const known = { ...group, ...(adds?.length ? { adds } : {}), ...(type ? { type } : {}), ...(holds?.length ? { holds, from: bestiaryName(book.foes, group.name) } : {}), ...(guard !== undefined ? { guard } : {}) }
  const peer = Number.isFinite(group.peer) ? group.peer : null
  const strength = peer !== null ? peerStrength(group.tier, peer, sheet.level ?? 1) : strengthOf(group.power, sheet, book.ranks, book.rankSpan)
  // 养成: which of the bestiary it is, for one caught under a name of its own (裂地血狼A).
  if (raisesOn(book) && kind && bestiaryName(book.foes, group.name) !== group.name) known.kind = bestiaryName(book.foes, group.name)
  // One of the house is as strong as they are now, never as when first met: they grow too.
  if (!growsOn(book) || strength.rank || peer !== null) return { foe: { ...known, ...strength } }
  const level = sheet.level ?? 1
  const ours = standingOf(sheet, book.ranks)
  const before = sheet.met?.[group.name]
  // 装备: what those who fight have on is followed too, as it was when the foe was first met.
  const worn = wornWorth([sheet, ...fieldedOf(sheet)], book)
  // 养成: what growing is worth there is another matter, and so is what a foe has of it.
  const follow = (since, had) => (raisesOn(book) ? foeGrown(since, difficulty) : foesFollow(since, book, difficulty, undefined, had))
  if (!before || strength.gap > before.gap) return { foe: { ...known, ...strength, up: follow(level, worn) }, met: { at: standingAt(strength.gap, ours, book.rankSpan), gap: strength.gap, level, ...(worn ? { worn } : {}) } }
  const gap = Math.min(strength.gap, gapBetween(before.at, ours, book.rankSpan))
  return { foe: { ...known, gap, up: follow(before.level, before.worn ?? null), ...(before.level < level ? { since: before.level } : {}) } }
}

/** 养成: a foe has a level of its own, and with it what a level is worth to one who is raised. */
function raised(one, sheet, book, difficulty) {
  // 保底: the least 资质 it is caught with, by the rank the story gave it or its kind's, whichever is the better.
  const foe = { ...one, least: betterTalent(leastTalent(book, rankOf(book, one.kind ?? one.name)), leastTalent(book, one.rank ? rankPower(book.ranks ?? [], one.rank) : null)) }
  const level = foeLevel(book, foe)
  // One the story gave a word for follows the player's growing as ever; it only has a level to be caught at.
  if (level === null) return { ...foe, level: levelBeside(foe, sheet.level ?? 1) }
  // What stands above the player is so by its gap already: only as much as the player's own level is worth is added.
  const up = foeGrown(Math.min(level, sheet.level ?? 1), difficulty)
  return { ...foe, level, ...(up ? { up } : {}) }
}

/**
 * 切磋: which day of the story a path of turns has reached (shared/vn.js storyDay), as the server counts it for a new
 * day's rest (game.mjs settledSheet). The page's nodes have the reply as written in `raw`.
 */
export function sparDayOf(path) {
  return storyDay(path.filter(node => node.role === 'assistant').map(node => ({ text: node.raw ?? node.text, time: stateTime(node.state) }))).day
}

/**
 * 切磋: what a bout between friends is worth on the sheet as it stands. The first of a story day is worth experience,
 * won or lost; the rest that day nothing. `day` unknown (null): nothing either, as there is no telling.
 * → { day, first }
 */
export function sparOf(sheet, day) {
  const known = Number.isInteger(day) && day > 0
  return { day: known ? day : null, first: known && !(Number(sheet.sparDay) >= day) }
}

/**
 * Why a 切磋 cannot be asked for now (CicaTavern.spar, the page and the server alike), or '' when it can: 'card' (not
 * this chat's card's own page), 'closed' (a plugin, and the card lets none act on its game), 'rules' (the rules off, or short of fights), 'foe' (none of the bestiary, or a name
 * that cannot stand in a mark), 'busy' (a reply being written, or a fight under way).
 */
export function sparRefused(book, name, { ownCard = true, plugin = false, busy = false } = {}) {
  if (!ownCard) return 'card'
  if (plugin && book?.plugins === false) return 'closed'
  if (!rulesOn(book) || !gateKinds(book).includes('battle')) return 'rules'
  if (!markableName(name) || !bestiaryName(book.foes, name)) return 'foe'
  return busy ? 'busy' : ''
}

/**
 * The fight a reply stopped on, for the sheet as it stands.
 * @param day - the story's day where it stopped (sparDayOf), for a 切磋's experience; left out, a 切磋 is worth none.
 * @param crew - 带人去 (shared/sim/bouts.js): who of the venue comes along: [{ name, more (levels above the card's) }].
 * @param inn - 收服进店 (shared/sim/house.js innOf), on a card whose venue takes people on: one tamed may stay and work there.
 */
export function encounterSetup(sheet, rulebook, gate, chatId, nodeId, { day = null, inn = null, crew = [] } = {}) {
  // 按角色定开局: the skills this chat's opening gave fight as it said.
  const book = withOwn(rulebook, sheet)
  // 切磋: a bout between friends starts fresh, whatever the last real fight left (2026-12-11: a hero at 30 life and 0 内力
  // after a lost fight lost the 切磋 in 4 rounds). Only the bout sees it: afterSpar leaves the sheet's life and energy as they were.
  const rested = member => ({ ...member, life: member.maxLife ?? member.life, ...(member.maxEnergy != null ? { energy: member.maxEnergy } : {}) })
  if (gate.spar) sheet = rested(sheet)
  const own = sheet
  if (gate.alone) sheet = { ...sheet, party: [] }
  // 带人去: who comes along from the venue, beside those of the party; for this fight alone.
  const along = crew.filter(one => !fieldedOf(own).some(member => member.name === one.name)).map(one => helperOf(book, one.name, one.more)).filter(Boolean).slice(0, MAX_PARTY - 1 - fieldedOf(own).length)
  if (along.length) sheet = { ...sheet, party: [...(sheet.party ?? []).filter(member => !along.some(one => one.name === member.name)), ...along] }
  // `alone`: the venue's own 切磋 (shared/sim/bouts.js) is between two. Whoever the bout is with is on nobody's side.
  const allies = gate.alone ? [] : alliesFor(sheet, book).filter(member => !gate.spar || !gate.foes.some(foe => foe.name === member.name)).slice(0, MAX_PARTY - 1).map(member => (gate.spar ? rested(member) : member))
  const difficulty = book.fightDifficulty ?? book.difficulty
  const faced = gate.foes.map(foe => facing(foe, sheet, book, difficulty))
  // 切磋: the player goes first, against one not quite whole, only where the other is the stronger.
  const peers = faced.filter(one => Number.isFinite(one.foe.peer))
  const opening = peers.length && !peers.some(one => one.foe.peer > (sheet.level ?? 1)) ? null : cleanOpening(gate.opening)
  const met = Object.fromEntries(faced.filter(one => one.met).map(one => [one.foe.name, one.met]))
  // 指挥: the player leads from behind where someone stands with them; alone, they fight as ever.
  const lead = book.lead === 'command' && allies.length ? 'command' : ''
  const foes = fieldFoes(faced.map(one => one.foe), { members: (lead ? 0 : 1) + allies.length }).map(foe => (raisesOn(book) ? raised(foe, sheet, book, difficulty) : foe))
    // 切磋: shown at their own level; the gap that comes nearest it is what they are worth in the fight.
    .map(foe => { const peer = peers.find(one => one.foe.name === foe.name)?.foe.peer; return peer && !raisesOn(book) ? { ...foe, level: peer } : foe })
  const types = typesFor(book, sheet)
  // 收服: a roll on the player's 魅力, where there is room for one more.
  // 切磋: nobody is caught in a bout between friends.
  const berth = (own.party ?? []).length < 8 || (raisesOn(book) && (sheet.box ?? []).length < MAX_BOX)
  // 收服进店: who each foe would be at the venue. Those the card names are nobody's to tame; with no room in the party,
  // only one there is a place for at the venue.
  const places = inn && !gate.spar ? Object.fromEntries([...new Set(foes.map(foe => foe.name))].map(name => [name, inn.housed(name)]).filter(([, who]) => who)) : {}
  const barred = inn ? [...inn.named, ...(berth ? [] : foes.map(foe => foe.name).filter(name => !places[name]))] : []
  const room = !gate.spar && (berth || Object.keys(places).length > 0)
  // Only the card can opt a named boss in. Never trust a flag in a story mark or player action.
  const bosses = foes.filter(foe => foe.tier === 'boss' && book.foes?.[foe.name]?.tameBoss === true).map(foe => foe.name)
  const tame = book.tame && room ? { ...(Object.keys(places).length ? { house: { venue: inn.venue, names: places } } : {}), ...(berth ? {} : { crowded: true }), charm: modifierOf(sheet.attributes?.charm ?? 10), have: [...new Set([...(sheet.party ?? []), ...(sheet.box ?? [])].map(member => member.name).concat(Object.keys(book.companions ?? {})).flatMap(name => (raisesOn(book) ? [name, ...(book.forms?.[name] ?? []).map(form => form.name)] : [name])).concat(barred))], ...(raisesOn(book) ? { raise: true } : {}), ...(luresOf(sheet, book).length ? { lures: luresOf(sheet, book) } : {}) } : null
  if (tame && bosses.length) tame.bosses = bosses
  // 擒技 (plans/29): the player's own, what the foes' left on them, and whether it is told without adult content.
  const plight = plightByFoe(sheet)
  const brands = brandsByKind(sheet)
  const holding = { ...(book.skillHolds ? { holds: book.skillHolds } : {}), ...(Object.keys(plight).length ? { plight } : {}), ...(Object.keys(brands).length ? { brands } : {}), ...(book.adult === false ? { plain: true } : {}) }
  // 护体、劲路、压制技 (plans/38), on a card that has them.
  if (guardOn(book)) holding.guard = { ...(book.guards ? { table: book.guards } : {}), as: book.skillAs ?? {}, pins: pinnedOf(sheet, book) }
  return { ...resonanceSetup(sheet, book, allies), ...battleSetup(sheet, { foes, seed: `${chatId}:${nodeId}`, difficulty, effects: name => effectOf(book, name), kinds: book.skills, allies, ...holding, ...(book.skillAdds ? { adds: book.skillAdds } : {}), ...(book.skillTune ? { tunes: book.skillTune } : {}), ...playerGrowth(sheet, book), ...(types ? { types } : {}), ...(lead ? { lead } : {}), ...(tame ? { tame } : {}) }), ...(opening ? { opening } : {}), ...(Object.keys(met).length ? { met } : {}), ...(gate.spar ? { spar: sparOf(sheet, day) } : {}), ...(along.length ? { crew: along.map(one => one.name) } : {}) }
}

/** Whether a fight is beyond the player: a foe in it stands well above them. Such a one can be left to the story even when the story forced it. */
export const beyond = setup => setup.foes.some(foe => (foe.gap ?? 0) >= 2)

/** Whether a fight is one not worth the playing: every foe far below the player, none of them more than an ordinary one. */
export const beneath = setup => setup.foes.length > 0 && setup.foes.every(foe => (foe.gap ?? 0) <= -2 && (foe.tier === 'minion' || foe.tier === 'normal'))

/** A fight played through as 自动 would, for one settled without the screen: what the page would have reported. */
export function playedOut(setup) {
  let state = startBattle(setup)
  const actions = []
  while (!state.over) {
    const action = autoCommands(state)
    actions.push(action)
    state = step(state, action).state
  }
  return { over: state.over, attempt: 0, actions }
}

/** The foes in a line: 灰狼 ×2、狼王. */
export function foesLine(foes) {
  const counts = new Map()
  for (const foe of foes) counts.set(foe.name, (counts.get(foe.name) ?? 0) + 1)
  return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join('、') // i18n-ignore: names from the story
}

/** The chance of winning as 自动 would play it, in percent. */
export const chanceToWin = setup => Math.round(simulate(setup, CHANCE_RUNS).chance)

/**
 * How much a fight that was won is worth to the story: 'small' for one against the ordinary, 'fair' for one that took
 * some winning (an elite, or anything above the player), 'great' for a 首领 or what stood well above the player.
 */
export function worthOf(downed) {
  const weight = foe => ({ minion: 0, normal: 0, elite: 1, boss: 2 })[foe.tier] + Math.max(0, foe.gap ?? 0)
  const most = Math.max(0, ...downed.filter(foe => (foe.gap ?? 0) > -2).map(weight))
  return most >= 2 ? 'great' : most >= 1 ? 'fair' : 'small'
}

/** What the page reports of a fight, cleaned: { over, attempt, actions }, or null. */
export function cleanFight(value) {
  if (!value || !ENDS.includes(value.over)) return null
  // A skill's 倍率 tier (0 the first) goes with it: replayed without it, every blow was the first tier's and the fight
  // did not come out the way it was played.
  const level = action => (Number.isInteger(action?.level) && action.level > 0 && action.level < MAX_LEVELS ? { level: action.level } : {})
  // 缠斗: a QTE's outcome on the screen (ok, perfect), on the dice (auto), or given in to (give).
  const qte = action => (action?.kind === 'qte' ? Object.fromEntries(['ok', 'perfect', 'auto', 'give'].filter(key => action[key] === true).map(key => [key, true])) : {})
  const one = action => ({ ...(action?.who ? { who: String(action.who) } : {}), kind: String(action?.kind ?? ''), ...(action?.name ? { name: String(action.name) } : {}), ...(action?.target ? { target: String(action.target) } : {}), ...level(action), ...qte(action) })
  // A party's round is a command for each of them.
  const actions = Array.isArray(value.actions) ? value.actions.slice(0, MAX_ACTIONS).map(action => (Array.isArray(action) ? action.slice(0, MAX_PARTY).map(one) : one(action))) : []
  const name = word => (typeof word === 'string' && word.trim() ? word.trim().slice(0, 40) : '')
  // 收服: whom the player tried for, with which thing, and the thing a go before this one came to nothing with.
  return { over: value.over, attempt: Number.isInteger(value.attempt) && value.attempt >= 0 ? value.attempt : 0, actions, ...(name(value.tame) ? { tame: name(value.tame), ...(name(value.lure) ? { lure: name(value.lure) } : {}), ...(value.house === true ? { house: true } : {}) } : {}), ...(name(value.spent) ? { spent: name(value.spent) } : {}) }
}

/**
 * What a fight came to. → { battle (kept with the turn, for the model and the transcript), op (the sheet's change, or
 * null for one left to the story) }. Throws when what was reported does not play through to that end.
 */
export function fightResult(setup, fight) {
  const foesAll = foesLine(setup.foes)
  if (fight.over === 'story') return { battle: { over: 'story', foes: foesAll, ...(beyond(setup) ? { beyond: true } : {}), ...(setup.spar ? { spar: sparWord(setup.spar) } : {}) }, op: null }
  const state = replay(attemptSetup(setup, fight.attempt), fight.actions)
  if (state.over !== fight.over) throw new Error('battle: the report does not match')
  const player = playerOf(state)
  const downed = foesOf(state).filter(foe => foe.life === 0)
  const experience = fight.over === 'lost' ? 0 : downed.reduce((sum, foe) => sum + Math.round(EXPERIENCE[foe.tier] * rewardOf(foe)), 0)
  const shock = setup.player.counts?.sanity ? Math.max(0, ...setup.foes.map(shockOf)) : 0
  const party = alliesOf(state).map(ally => ({ name: ally.name, life: ally.life, maxLife: ally.maxLife, ...(ally.fell ? { fell: true } : {}), skills: ally.usedSkills ?? [], ...(setup.grows && ally.uses ? { uses: ally.uses } : {}) }))
  // 临时进化: who took another form for this fight, for the story to show.
  const shifted = [player, ...alliesOf(state)].filter(unit => unit.shifted ?? unit.reverted).map(unit => ({ ...(unit.id === 'player' ? {} : { who: unit.name }), form: unit.shifted ?? unit.reverted }))
  // 收服: one of those brought down, tried for once the fight was won. The roll is the rules', not the page's.
  const wanted = fight.over === 'won' && fight.tame ? downed.find(foe => foe.name === fight.tame && !(setup.allies ?? []).some(ally => ally.name === foe.name)) : null
  // 收服道具: gone whether or not it came off, the one of a go before too; only what there is.
  const lures = new Map((setup.tame?.lures ?? []).map(thing => [thing.name, thing.count]))
  const lost = {}
  const spend = name => {
    if (!name || !lures.get(name)) return ''
    lures.set(name, lures.get(name) - 1)
    lost[name] = (lost[name] ?? 0) + 1
    return name
  }
  spend(fight.spent)
  const lure = wanted && fight.lure ? spend(fight.lure) : ''
  const tried = wanted ? tameTry(setup, wanted, { lure, attempt: fight.attempt }) : null
  const tame = tried ? { name: wanted.name, ok: tried.ok, roll: tried.roll, total: tried.total, dc: tried.dc, ...(lure ? { lure } : {}) } : null
  // 养成: what was caught, as it stood: its level, and what it was born with.
  // 收服进店: kept at the venue and not in the party, if the player said so or the party has no room.
  const housed = tame?.ok && (fight.house || setup.tame.crowded) ? setup.tame.house?.names[wanted.name] ?? '' : ''
  if (housed) Object.assign(tame, { housed, venue: setup.tame.house.venue, tier: wanted.tier, level: setup.foes[foesOf(state).indexOf(wanted)]?.level ?? setup.player.level })
  const met = tame?.ok && setup.tame.raise ? setup.foes[foesOf(state).indexOf(wanted)] : null
  const birth = met ? born(setup.seed, wanted.name) : null
  const caught = met ? { level: met.level ?? setup.player.level, ...birth, talent: betterTalent(birth.talent, met.least) } : null
  // Told to the story too: a rank it does not hear of it makes up.
  if (caught) Object.assign(tame, caught, met.rank ? { rank: met.rank } : {}, met.type ? { type: met.type } : {})
  const used = {}
  const skills = []
  // How often each skill was used: what 熟练 grows from, on a card that counts growth.
  const uses = {}
  for (const [name, count] of Object.entries(state.used)) {
    if (name.startsWith('skill:')) {
      skills.push(name.slice(6))
      uses[name.slice(6)] = count
    } else used[name] = count
  }
  for (const [name, count] of Object.entries(lost)) used[name] = (used[name] ?? 0) + count
  const holding = holdsOutcome(setup, state, fight.over)
  if (setup.spar) return sparResult(setup, fight, state, { foes: foesAll, downed, used, uses, skills, party, holding })
  return {
    battle: { over: fight.over, foes: foesAll, downed: foesLine(downed), rounds: state.round, before: setup.player.life, life: player.life, maxLife: player.maxLife, used, skills, moments: state.moments.slice(0, 3), ...(state.resonanceReport ? { resonance: state.resonanceReport } : {}), experience, ...(setup.crew ? { crew: party.filter(one => setup.crew.includes(one.name)).map(one => ({ name: one.name, ...(one.fell ? { fell: true } : {}), ...(one.skills.length ? { skills: one.skills.slice(0, 4) } : {}) })) } : {}), ...(shifted.length ? { shifted } : {}), ...(tame ? { tame } : {}), ...(player.commander ? { commanded: true } : {}), ...(fight.over === 'won' ? { worth: worthOf(downed) } : {}), ...(state.cured.length ? { cured: state.cured.slice() } : {}), ...(state.rallied ? { rallied: true } : {}), ...(shock ? { shock } : {}), ...(party.length ? { party: party.map(({ uses: counted, ...member }) => member) } : {}), ...holding.battle },
    op: { op: 'battle', over: fight.over, life: player.life, energy: player.energy, used, experience, ...(tame?.ok && !housed ? { tamed: met?.kind && !(setup.tame.have ?? []).includes(met.kind) ? met.kind : tame.name } : {}), ...(caught && !housed ? { caught } : {}), ...(player.commander ? { commanded: true } : {}), ...(state.rallied ? { rallied: true } : {}), ...(state.cured.length ? { cured: state.cured } : {}), ...(shock ? { shock } : {}), ...(setup.grows && Object.keys(uses).length ? { uses } : {}), ...(setup.met ? { met: setup.met } : {}), ...(party.length ? { party: party.map(({ name, life, fell, uses: used }) => ({ name, life, ...(fell ? { fell } : {}), ...(used ? { uses: used } : {}) })) } : {}), ...holding.op },
  }
}

// 切磋: how its experience stands, for the story and the transcript. 'first': the day's first, worth experience;
// 'again': another that day, worth none; 'plain': the day unknown (a build that does not say it), worth none.
const sparWord = spar => (spar.first ? 'first' : spar.day ? 'again' : 'plain')

/**
 * 切磋 (plans/29-切磋): a bout between friends, stopped short. The 缠斗 and their QTE and CG were played as in any fight,
 * but nothing of it stays: life and energy are as they were before it, no 处境, no 印记, no 沉沦, no 重伤, no 透支, no
 * blow to the mind, nobody caught; what was used up is used up. The day's first is worth the foes' experience if won,
 * half of it if not, to the party too; any other that day nothing.
 */
function sparResult(setup, fight, state, { foes, downed, used, uses, skills, party, holding }) {
  const player = playerOf(state)
  const worth = foesOf(state).reduce((sum, foe) => sum + Math.round(EXPERIENCE[foe.tier] * rewardOf(foe)), 0)
  const experience = setup.spar.first ? (fight.over === 'won' ? worth : Math.floor(worth / 2)) : 0
  // What the story hears of the 缠斗: how they went, not what they would have left.
  // 领悟 too stays out of it: a bout between friends teaches nothing that lasts.
  const { brand, fell, insight, ...told } = holding.battle
  return {
    battle: { over: fight.over, spar: sparWord(setup.spar), foes, downed: foesLine(downed), rounds: state.round, before: setup.player.life, life: player.life, maxLife: player.maxLife, used, skills, moments: state.moments.slice(0, 3), ...(state.resonanceReport ? { resonance: state.resonanceReport } : {}), experience, ...(player.commander ? { commanded: true } : {}), ...(state.cured.length ? { cured: state.cured.slice() } : {}), ...(party.length ? { party: party.map(({ uses: counted, ...member }) => member) } : {}), ...told, ...(fell ? { fell: { by: fell.by, name: fell.name } } : {}) },
    op: { op: 'battle', spar: true, over: fight.over, life: setup.player.life, energy: setup.player.energy, used, experience, ...(setup.spar.first ? { sparDay: setup.spar.day } : {}), ...(player.commander ? { commanded: true } : {}), ...(state.cured.length ? { cured: state.cured } : {}), ...(setup.grows && Object.keys(uses).length ? { uses } : {}), ...(setup.met ? { met: setup.met } : {}), ...(party.length ? { party: party.map(({ name, life, fell: down, uses: done }) => ({ name, life, ...(down ? { fell: down } : {}), ...(done ? { uses: done } : {}) })) } : {}) },
  }
}

/**
 * 缠斗 (plans/29): what the story hears of them, and what the sheet keeps. battle: { holds (each 缠斗: who, which
 * 擒技, how deep, how it ended), fell?, gave?, plain? }. op: { fell? (the 处境 a 沦陷 leaves), brand? (the 印记 a fight
 * lost to a foe with a 擒技 brands), gave? (times given in), eased? (foes beaten whose 处境 lighten) }.
 */
function holdsOutcome(setup, state, over) {
  const holds = state.holds ?? []
  const units = foesOf(state)
  const holdOf = (from, name) => units.find(foe => (foe.kindName ?? foe.name) === from)?.holds?.find(hold => hold.name === name)
  const battle = {}
  const op = {}
  // What the deepest 层 reached looks like, as the bestiary says: the story writes it so.
  if (holds.length) battle.holds = holds.map(({ from, ...item }) => { const say = (item.to ? null : holdOf(from, item.name))?.stages?.[item.depth - 1]; return { ...item, ...(say ? { say } : {}) } })
  if (state.gave) battle.gave = op.gave = state.gave
  if (setup.plain && holds.length) battle.plain = true
  if (state.fell) {
    const hold = holdOf(state.fell.from, state.fell.name) ?? { kind: state.fell.kind }
    const left = leftBy(hold, setup.plain)
    battle.fell = { by: state.fell.by, name: state.fell.name, after: left.after }
    op.fell = { by: state.fell.from, kind: state.fell.kind, name: left.after, stat: left.stat }
  }
  // 印记: a fight lost to one that can hold the player, by the one that did, or the first standing that could have.
  if (over === 'lost') {
    const by = state.fell ? units.find(foe => (foe.kindName ?? foe.name) === state.fell.from && foe.holds) : units.find(foe => foe.holds && foe.life > 0)
    if (by) {
      const hold = state.fell ? holdOf(state.fell.from, state.fell.name) ?? by.holds[0] : by.holds[0]
      op.brand = { name: leftBy(hold, setup.plain).brand, kind: hold.kind, by: by.kindName ?? by.name }
      battle.brand = op.brand.name
    }
  }
  // 处境: beating the foe that left one takes a 层 off it.
  if (over === 'won' && setup.player.plight) {
    const eased = [...new Set(units.filter(foe => foe.life === 0 && setup.player.plight[foe.kindName ?? foe.name]).map(foe => foe.kindName ?? foe.name))]
    if (eased.length) op.eased = eased
  }
  const subdued = units.filter(foe => foe.subdued).map(foe => foe.name)
  if (subdued.length) battle.subdued = subdued
  // 压制技 (plans/38): what each 降服 came to, for the story.
  const pinnedBy = units.filter(foe => foe.subduedBy).map(foe => ({ foe: foe.name, ...foe.subduedBy }))
  if (pinnedBy.length) battle.pinned = pinnedBy
  const gained = insightGained(setup, state, holdOf)
  if (Object.keys(gained).length) battle.insight = op.insight = gained
  return { battle, op }
}

/**
 * 领悟 (plans/38): what a fight taught of the foes' 擒技. Breaking free of one is worth a point, a 完美 three; 降服 one
 * who has some, four of each. Each time a little more for one quick to learn (悟性). One the card keeps for the story
 * (`learn: 'story'`) is learned only from its 【领悟】 marks. Only in a fight with 护体.
 */
function insightGained(setup, state, holdOf) {
  if (!setup.guard) return {}
  const quick = Math.max(0, setup.player.modifiers?.mind ?? 0)
  const out = {}
  const add = (hold, points) => {
    if (!hold || hold.learn === 'story') return
    out[hold.name] = (out[hold.name] ?? 0) + points + quick
  }
  for (const item of state.holds ?? []) if (!item.to && item.end === 'escape') add(holdOf(item.from, item.name), item.perfect ? INSIGHT.perfect : INSIGHT.escape)
  for (const foe of foesOf(state)) if (foe.subdued) for (const hold of foe.holds ?? []) add(hold, INSIGHT.subdue)
  return out
}

/** A fight in a line: what a settling turn says it was. */
export function fightLine(battle) {
  if (battle.spar) return battle.over === 'story' ? `不切磋了：${battle.foes}` : `切磋：${OVER_WORDS[battle.over]}，${battle.rounds} 回合`
  return battle.over === 'story' ? `不走战斗：${battle.foes}` : `战斗：${OVER_WORDS[battle.over]}，${battle.rounds} 回合`
}
