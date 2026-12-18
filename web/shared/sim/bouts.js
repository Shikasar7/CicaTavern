// 动手 (the card's 游戏规则 on its venue's board): what the player settles with their own hands, on the fight screen.
// - 悬赏 (`bounties`): notices pinned to the venue's wall, one at a time. The player goes, or sends someone (a roll). A card
//   that says how hard they are (`rank`) has a wall (`sim.wall`): harder ones as the house rises, room for more at once, and a
//   头目 (`boss`) to each rank, who stays up till they are beaten.
// - 切磋: a bout between friends with whoever of the house or of today's guests the card's bestiary knows.
// - 我来: an option of an event with a `fight` (events.js), the rules' own (寻仇, a night raid) among them.
// The fight is fought before anything is sent; the turn then brings how it went (`battle`, game/encounter.js), and the
// board settles by that instead of a roll. Left to the story, it is the option's roll after all.
// Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { beastFighters, beastFought } from './beasts.js'
import { canWork, gradeOf, inCrew, leavePlace, personOf, postScore } from './crew.js'
import { canReceive } from './dossier.js'
import { tuned, tunedAt } from './tune.js'
import { seasonIndexOf } from './effects.js'
import { chooseSimEvent, cleanSimEvents, fitsDay, pendingEventOf, settleOption, unmet } from './events.js'
import { factionOf, moveBond, repOf } from './factions.js'
import { gainExp } from './staff.js'

const MAX_BOUNTIES = 40
/** A notice goes up from this day on, this many days after the last one came down at the soonest, this often when it may. */
const BOUNTY_FROM = 3
const BOUNTY_GAP = 2
const BOUNTY_CHANCE = 0.7
const BOUNTY_DAYS = 4
/** How long before the same notice goes up again. */
const BOUNTY_AGAIN = 14
const MAX_RANK = 5
/** A 头目 who won is left alone for so many days; what asking about one costs, as a share of the season's money. */
const BOSS_REST = 2
const PROBE = { share: 0.1, wits: 14 }
/** A bout between friends: what it is worth to them both. */
export const SPAR = { ap: 1, bond: 2, exp: 20, hostile: -20 }
/** The other is a shade the better, and gives away the first blow: neither a walk-over nor a wall. */
// `peer`: their own level where the card's rules give one (encounter.js peerGap); without it, a little above the player.
const friendly = (foe, peer = null) => ({ kind: 'battle', foes: [{ name: foe.name, count: 1, tier: 'elite', power: '稍强', ...(peer ? { peer } : {}) }], opening: { first: true, life: 0.85 }, spar: true, alone: true })
/** One of the house's level as a fighter: the card's, and what they have grown at the venue since (as crewMore lifts a helper). */
// In a 切磋 they stand so many levels higher than they would by the side of the player (tune.js fight.sparMore).
const peerLevel = (sim, book, who) => (Number.isFinite(book.helperLevels?.[who]) ? book.helperLevels[who] + crewMore(sim, book, who) + (tuned(book, 'fight.follow') ? 0 : tuned(book, 'fight.sparMore')) : null)

/** Whether the card's rules let the player fight at all; resolveSimBook says so on the book. */
export const fightsOn = book => Array.isArray(book?.fighters)

// ─── 悬赏 ──────────────────────────────────────────────────────────────────

const noticeOf = (raw, i) => {
  const check = dc => ({ stat: 'arms', dc: dc ?? raw.dc })
  const shared = { risk: 'gamble', win: raw.win, cost: { ap: 1 } }
  const lose = Array.isArray(raw.lose) ? raw.lose : []
  const told = { told: raw.told, toldLose: raw.toldLose }
  const when = raw.when && typeof raw.when === 'object' ? raw.when : {}
  return {
    id: `hunt-${raw.id ?? i + 1}`, title: raw.title, text: raw.text, kind: 'daily', when: { cooldown: BOUNTY_AGAIN, ...when },
    options: [
      { label: '派人去', check: { ...check(), by: 'staff' }, ...shared, lose: [{ id: 'rest', size: 'medium' }, ...lose], ...told },
      { label: '亲自去', check: { ...check(), by: 'player' }, fight: raw.fight, ...shared, lose: [{ id: 'fame', size: 'small', minus: true }, ...lose], ...told },
    ],
  }
}

/**
 * A card's `bounties`: [{ id, title, text, from? (who put it up), fight: [{ name, count?, tier?, power? }], dc?, win, lose?,
 * told?, toldLose?, when?, days? }]. Kept as written but cleaned; one without a foe or a reward is left out.
 */
export function cleanBounties(raw) {
  const out = []
  const seen = new Set()
  for (const [i, item] of (Array.isArray(raw) ? raw : []).entries()) {
    if (!item || typeof item !== 'object' || out.length >= MAX_BOUNTIES) continue
    const [event] = cleanSimEvents([noticeOf(item, i)]).events
    const own = event?.options[1]
    if (!own?.fight || !own.win.length || seen.has(event.id)) continue
    seen.add(event.id)
    const lose = list => (list ?? []).filter(effect => !(effect.id === 'rest' || (effect.id === 'fame' && effect.minus) || effect.id === 'money'))
    const days = Math.round(Number(item.days))
    const from = typeof item.from === 'string' ? item.from.trim().slice(0, 24) : ''
    out.push({
      id: event.id.slice(5), title: event.title, text: event.text, ...(from ? { from } : {}), fight: own.fight, dc: own.check.dc, win: own.win,
      ...(lose(own.lose).length ? { lose: lose(own.lose) } : {}),
      ...(own.told ? { told: own.told } : {}), ...(own.toldLose ? { toldLose: own.toldLose } : {}),
      when: event.when ?? {},
      ...(Number.isFinite(days) && days >= 2 && days <= 14 ? { days } : {}),
      // How hard it is, 1 to 5; a 头目 (its weak spot, told to who asks about), one of a string of three.
      ...(Number(item.rank) >= 1 ? { rank: Math.min(MAX_RANK, Math.round(Number(item.rank))) } : {}),
      ...(item.boss === true ? { boss: true, rank: Math.max(1, Math.min(MAX_RANK, Math.round(Number(item.rank)) || 1)), ...(typeof item.weak === 'string' && item.weak.trim() ? { weak: item.weak.trim().slice(0, 80) } : {}) } : {}),
      // The master of a place gone out to (trek.js): up once the keeper has found where they are.
      ...(item.boss === true && typeof item.area === 'string' && item.area.trim() ? { area: item.area.trim().slice(0, 24) } : {}),
      ...(typeof item.chain === 'string' && item.chain.trim() && Number(item.step) >= 1 ? { chain: item.chain.trim().slice(0, 24), step: Math.min(9, Math.round(Number(item.step))) } : {}),
    })
  }
  return out
}

/** A notice as the event it is settled as: [send someone, go yourself]. */
export function bountyEvent(bounty) {
  if (!bounty) return null
  const [event] = cleanSimEvents([noticeOf(bounty, 0)]).events
  return event ? { ...event, builtin: 'hunt', own: true, ...(bounty.from ? { from: bounty.from } : {}) } : null
}

// ─── The wall ──────────────────────────────────────────────────────────────

/** Whether a card has a wall of notices of several ranks, not one at a time. */
export const wallOn = book => fightsOn(book) && (book.bounties ?? []).some(item => item.rank)
const given = (sim, book, id) => (book?.grades ?? []).slice(0, gradeOf(sim) + 1).flatMap(step => step?.gives ?? []).filter(give => give.id === id).map(give => give.value)
/** How hard a notice the house is trusted with: by its 品级, where the card's steps say so (`wall`), else any. */
export const wallRank = (sim, book) => ((book?.grades ?? []).some(step => step?.gives?.some(give => give.id === 'wall')) ? Math.max(1, ...given(sim, book, 'wall')) : MAX_RANK)
/** How many hang at once: one, or as many as a 地契 makes room for. */
export const wallRoom = (sim, book) => Math.max(1, ...(book?.deeds ?? []).filter(deed => (sim?.deeds ?? []).includes(deed.id)).map(deed => deed.opens.wall ?? 1))
const blankWall = () => ({ up: [], gone: -99 })
const bossesOf = sim => sim?.bosses ?? []
export const beatBoss = (sim, rank) => bossesOf(sim).includes(rank)
/** Whether a 头目 is done with, and whether the house has come to where they go up on the wall. */
const bossDone = (sim, item) => (item.area ? (sim.trek?.won ?? []).includes(item.area) : beatBoss(sim, item.rank))
const bossOut = (sim, book, item) => (item.area ? (sim.trek?.found ?? []).includes(item.area) : item.rank <= wallRank(sim, book) && (item.when?.minDay ?? 1) <= sim.day)
/** Puts up every 头目 whose time has come and who is not up yet (in place). */
export function postBosses(sim, book) {
  if (!wallOn(book)) return
  const wall = { ...blankWall(), ...(sim.wall ?? {}) }
  wall.up = [...wall.up, ...book.bounties.filter(item => item.boss && bossOut(sim, book, item) && !bossDone(sim, item) && !wall.up.some(up => up.id === item.id)).map(item => ({ id: item.id, until: 9999 }))]
  sim.wall = wall
}

/**
 * Every notice up now, a 头目 last: [{ bounty, event, left (days, today among them; 0 for a 头目, who stays), sent? (who was sent today),
 * rest? (days before that 头目 can be tried again), probed? }].
 */
export function wallNow(sim, book) {
  if (!wallOn(book)) {
    const up = sim?.bounty
    const bounty = fightsOn(book) && up?.id && up.until >= sim.day ? (book.bounties ?? []).find(item => item.id === up.id) : null
    return bounty ? [{ bounty, event: bountyEvent(bounty), left: up.until - sim.day + 1, ...(up.sent ? { sent: up.sent } : {}) }] : []
  }
  return (sim?.wall?.up ?? []).map(up => {
    const bounty = book.bounties.find(item => item.id === up.id)
    if (!bounty || (!bounty.boss && up.until < sim.day)) return null
    const rest = bounty.boss ? (sim.wall.rest?.[up.id] ?? 0) - sim.day : 0
    return { bounty, event: bountyEvent(bounty), left: bounty.boss ? 0 : up.until - sim.day + 1, ...(up.sent ? { sent: up.sent } : {}), ...(rest > 0 ? { rest } : {}), ...(bounty.boss && sim.wall.probed?.includes(up.id) ? { probed: true } : {}) }
  }).filter(Boolean).sort((a, b) => Number(Boolean(a.bounty.boss)) - Number(Boolean(b.bounty.boss)))
}
/** One notice that is up: the one named, or the first. → as wallNow has it, or null */
export const bountyNow = (sim, book, id = '') => wallNow(sim, book).find(up => !id || up.bounty.id === id) ?? null

/** A notice comes down (in place). */
function down(sim, book, id) {
  if (wallOn(book)) sim.wall = { ...sim.wall, up: sim.wall.up.filter(up => up.id !== id), gone: sim.day }
  else sim.bounty = { gone: sim.day }
}

/** The wall as the day begins (in place): an old notice comes down, and now and then a new one goes up. */
export function postBounty(sim, book, seedBase = 'sim') {
  const list = fightsOn(book) ? book.bounties ?? [] : []
  if (!list.length) return
  if (wallOn(book)) return postWall(sim, book, seedBase)
  if (sim.bounty?.id) {
    if (sim.bounty.until >= sim.day) return
    down(sim, book)
  }
  if (sim.day < BOUNTY_FROM || sim.day - (sim.bounty?.gone ?? -99) < BOUNTY_GAP) return
  const rand = randomFrom(seedOf('sim-bounty', seedBase, String(sim.day)))
  if (rand() >= BOUNTY_CHANCE) return
  const pool = list.filter(item => fitsDay(sim, book, { id: `hunt-${item.id}`, when: item.when }, sim.day))
  if (!pool.length) return
  const bounty = pool[Math.floor(rand() * pool.length)]
  sim.bounty = { id: bounty.id, until: sim.day + (bounty.days ?? BOUNTY_DAYS) - 1 }
}

function postWall(sim, book, seedBase) {
  const wall = { ...blankWall(), ...(sim.wall ?? {}) }
  const byId = id => book.bounties.find(item => item.id === id)
  const stays = up => byId(up.id) && (byId(up.id).boss ? !bossDone(sim, byId(up.id)) : up.until >= sim.day)
  if (wall.up.some(up => !stays(up) && !byId(up.id)?.boss)) wall.gone = sim.day
  wall.up = wall.up.filter(stays)
  const open = wallRank(sim, book), room = wallRoom(sim, book)
  const fits = item => fitsDay(sim, book, { id: `hunt-${item.id}`, when: item.when }, sim.day)
  const isUp = id => wall.up.some(up => up.id === id)
  // The 头目 of a rank is up as soon as the house is trusted with it, beside the rest.
  sim.wall = wall
  postBosses(sim, book)
  wall.up = sim.wall.up
  const rand = randomFrom(seedOf('sim-wall', seedBase, String(sim.day)))
  const plain = () => wall.up.filter(up => !byId(up.id).boss).length
  if (sim.day >= BOUNTY_FROM && (room > 1 || sim.day - wall.gone >= BOUNTY_GAP)) {
    // One new a day at most, however much room there is.
    for (let free = Math.min(1, room - plain()); free > 0; free--) {
      if (rand() >= BOUNTY_CHANCE) continue
      const pool = book.bounties.filter(item => !item.boss && (item.rank ?? 1) <= open && !isUp(item.id) && (!item.chain || (wall.chains?.[item.chain] ?? 0) === item.step - 1) && fits(item))
      if (!pool.length) break
      // The harder ones, which pay better, are what such a house is asked to see to first.
      const worth = item => (item.rank ?? 1) ** 2 * (item.chain ? 2 : 1)
      let roll = rand() * pool.reduce((sum, item) => sum + worth(item), 0)
      const bounty = pool.find(item => (roll -= worth(item)) < 0) ?? pool[0]
      wall.up.push({ id: bounty.id, until: sim.day + (bounty.days ?? BOUNTY_DAYS) - 1 })
    }
  }
  sim.wall = wall
}

/** A board's wall put right (in place): the one notice of a board from before there were several is the first of them. */
export function mendWall(sim, book) {
  if (!wallOn(book)) {
    // With only the card's fights off for now, what was won stays won.
    if (!(book.bounties ?? []).some(item => item.rank)) {
      delete sim.wall
      delete sim.bosses
    }
    return
  }
  const old = sim.bounty
  delete sim.bounty
  const wall = sim.wall && typeof sim.wall === 'object' && Array.isArray(sim.wall.up) ? sim.wall : { ...blankWall(), ...(old?.id ? { up: [old] } : {}), ...(Number.isFinite(old?.gone) ? { gone: old.gone } : {}) }
  sim.wall = { ...wall, up: wall.up.filter(up => up && book.bounties.some(item => item.id === up.id) && Number.isFinite(up.until)) }
  if (sim.bosses !== undefined) sim.bosses = (Array.isArray(sim.bosses) ? sim.bosses : []).filter(Number.isInteger)
}

/** What comes of a notice settled (in place): it comes down; a 头目 beaten is written down, one who won is let be for a while. */
function settledNotice(sim, book, up, result) {
  const { bounty } = up
  if (bounty.boss && !result.ok) {
    sim.wall = { ...sim.wall, rest: { ...(sim.wall.rest ?? {}), [bounty.id]: sim.day + BOSS_REST } }
    return
  }
  down(sim, book, bounty.id)
  if (bounty.boss && bounty.area) {
    sim.trek = { ...(sim.trek ?? {}), won: [...new Set([...(sim.trek?.won ?? []), bounty.area])] }
    result.boss = bounty.rank
  } else if (bounty.boss) {
    sim.bosses = [...new Set([...bossesOf(sim), bounty.rank])].sort((a, b) => a - b)
    result.boss = bounty.rank
  }
  if (bounty.chain && result.ok) sim.wall = { ...sim.wall, chains: { ...(sim.wall.chains ?? {}), [bounty.chain]: bounty.step } }
}

/** 打探: what asking about a 头目 costs now: nothing with a good pair of ears at an `intel` post. */
export const probeCost = (sim, book, moneyBase) => (postScore(sim, book, 'intel') >= PROBE.wits ? 0 : Math.max(5, Math.round(moneyBase * PROBE.share)))
/** Their weak spot asked after (in place). → { bounty, paid } or null */
export function probe(sim, book, id, moneyBase) {
  const up = bountyNow(sim, book, id)
  const cost = probeCost(sim, book, moneyBase)
  if (!up?.bounty.boss || !up.bounty.weak || up.probed || sim.funds < cost) return null
  sim.funds -= cost
  sim.wall = { ...sim.wall, probed: [...(sim.wall.probed ?? []), up.bounty.id] }
  return { bounty: up.bounty, paid: cost }
}

/** Someone sent after the one on the notice (in place). → { ok, result? }, as chooseSimEvent. */
export function sendHunter(sim, book, op, options) {
  const up = bountyNow(sim, book, op.id)
  // Nobody is sent after a 头目: the keeper goes.
  if (!up || up.sent || up.bounty.boss) return { ok: false }
  const settled = settleOption(sim, book, up.event, 0, { ...options, who: op.who })
  if (settled.ok) {
    if (settled.result) settledNotice(sim, book, up, settled.result)
    else if (wallOn(book)) sim.wall = { ...sim.wall, up: sim.wall.up.map(one => (one.id === up.bounty.id ? { ...one, sent: op.who } : one)) }
    else sim.bounty = { ...sim.bounty, sent: op.who }
  }
  return settled
}

// ─── 切磋 ──────────────────────────────────────────────────────────────────

/** Why there can be no bout with someone now, or '': 'foe' (not one the rules know), 'away', 'done' (today already), 'tired', 'sides', 'ap'. */
export function sparBars(sim, book, who) {
  if (!fightsOn(book) || !book.fighters.includes(who)) return 'foe'
  if (!canReceive(sim, book, who)) return 'away'
  if (sim.sparred?.day === sim.day && sim.sparred.who.includes(who)) return 'done'
  const crew = inCrew(sim, book, who)
  if (crew && !canWork(sim, book, who)) return 'tired'
  const side = crew ? null : factionOf(book, who)
  if (side && repOf(sim, book, side.id) <= SPAR.hostile) return 'sides'
  return sim.ap < SPAR.ap ? 'ap' : ''
}

function settleSpar(sim, book, who, battle) {
  if (sparBars(sim, book, who)) return { ok: false }
  sim.ap -= SPAR.ap
  sim.sparred = { day: sim.day, who: [...(sim.sparred?.day === sim.day ? sim.sparred.who : []), who] }
  const crew = inCrew(sim, book, who)
  if (crew && sim.cast?.[who]) sim.cast[who].energy = Math.max(0, (sim.cast[who].energy ?? 3) - 1)
  // Put off after all: nothing was learned of each other.
  if (!battle || battle.over === 'story') return { ok: true }
  const effects = [{ id: 'bond', size: 'small', who, amount: moveBond(sim, book, who, SPAR.bond) }]
  if (crew && sim.staff?.[who]) {
    const levels = gainExp(sim, book, who, SPAR.exp)
    effects.push({ id: 'exp', size: 'small', who, amount: SPAR.exp, ...(levels ? { level: sim.staff[who].level } : {}) })
  }
  const won = battle.over === 'won'
  // The first time they are beaten (plans/65): a day to remember, for them too.
  if (won && !(sim.sparWon ?? []).includes(who)) {
    sim.sparWon = [...(sim.sparWon ?? []), who]
    const more = tuned(book, 'fight.sparFirstWin')
    if (more > 0) effects.push({ id: 'bond', size: 'small', who, amount: moveBond(sim, book, who, more), first: true })
  }
  const result = { id: `spar-${who}`.slice(0, 24), builtin: 'spar', title: `和${who}切磋`, who, option: 0, label: '点到为止', fought: foughtOf(battle), tier: won ? 'success' : 'fail', ok: won, effects, day: sim.day }
  sim.eventResult = result
  return { ok: true, result }
}

// ─── The fight ─────────────────────────────────────────────────────────────

/** 带人去: how many of the house may come along, and what it is worth to each of them. */
export const crewMost = book => tuned(book, 'fight.crewMost')
const CREW = { bond: 2, exp: 30, rest: 1 }

/** How far above the level the card gives them someone of the house fights: a level for each three they came up here, one for each star and 突破. */
export function crewMore(sim, book, name) {
  const record = sim.staff?.[name]
  if (!record) return 0
  const star = personOf(book, name)?.star ?? record.star
  return Math.floor(((record.level ?? 1) - 1) / 3) + Math.max(0, (record.star ?? star) - star) + Math.floor((record.rank ?? 0) / 2)
}

/** Who could come along to a fight today: those of the house the card's rules know as 同伴, up to it, and not in the player's party already. */
export const escorts = (sim, book) => (fightsOn(book) ? (book.helpers ?? []).filter(name => canWork(sim, book, name)).map(name => ({ name, more: crewMore(sim, book, name) })).concat(beastFighters(sim, book).filter(one => (book.helpers ?? []).includes(one.name))) : [])

/** Those an operation names, as the fight takes them; null when one of them cannot come. */
export function crewOfBout(sim, book, op) {
  const names = [...new Set(op?.crew ?? [])].slice(0, crewMost(book))
  if (!names.length || op.kind === 'spar') return []
  const able = escorts(sim, book)
  const found = names.map(name => able.find(one => one.name === name))
  return found.every(Boolean) ? found : null
}

/** What going along came to for each who did (in place): tired, a little closer, a little better; one who fell rests a day. → effects */
function crewAfter(sim, book, names, battle) {
  const out = []
  for (const name of names) {
    if (beastFighters(sim, book).some(one => one.name === name) && (!battle || battle.over === 'story')) continue
    const beast = beastFought(sim, book, name, battle?.over === 'won')
    if (beast) {
      if (beast.levels) out.push({ id: 'exp', size: 'small', who: name, level: beast.level })
      continue
    }
    const st = sim.cast?.[name]
    if (st) st.energy = Math.max(0, (st.energy ?? 3) - 1)
    if (!battle || battle.over === 'story') continue
    out.push({ id: 'bond', size: 'small', who: name, amount: moveBond(sim, book, name, CREW.bond) })
    if (battle.over === 'won' && sim.staff?.[name]) {
      const levels = gainExp(sim, book, name, CREW.exp)
      if (levels) out.push({ id: 'exp', size: 'small', who: name, amount: CREW.exp, level: sim.staff[name].level })
    }
    if (st && (battle.crew ?? []).some(one => one.name === name && one.fell)) {
      st.rest = Math.max(st.rest ?? 0, CREW.rest)
      st.energy = 0
      for (const slot of sim.slots ?? []) leavePlace(slot, name)
      out.push({ id: 'rest', size: 'small', who: name, days: CREW.rest })
    }
  }
  return out
}

const foughtOf = battle => ({ over: battle.over, foes: String(battle.foes ?? '').slice(0, 80), ...(Number.isFinite(battle.rounds) ? { rounds: battle.rounds } : {}), ...(battle.crew?.length ? { crew: battle.crew.map(one => one.name) } : {}) })

/** The notice the player may go after in person now, or null. */
function huntable(sim, book, op) {
  const up = bountyNow(sim, book, op.id)
  return up && !up.sent && !up.rest ? up : null
}
// ─── How strong a foe is (plans/65) ───────────────────────────────────────

/** The words a fight may say a foe is by (events.js FOE_POWERS), weakest first. */
const POWERS = ['远弱', '稍弱', '相当', '稍强', '强', '远强']
/**
 * The level a foe of the 经营's fights stands at: by the rank of the notice or place it is part of (a 头目 a little
 * above), else by the season, and the word it is written with; never by how strong the player is now, so that what
 * the player grows into makes the same fight easier (user 2026-12-18: 花了钱和精力培养武力和等级，但是发现敌人也变强了).
 * The card's 数值表 says how strong (tune.js fight.*).
 */
export function foeLevelOf(sim, book, foe, { rank = 0, boss = false } = {}) {
  const base = rank > 0 ? tunedAt(book, 'fight.rankLevels', rank - 1) + (boss ? tuned(book, 'fight.bossMore') : 0) : tunedAt(book, 'fight.seasonLevels', seasonIndexOf(sim?.day ?? 1, book))
  const step = POWERS.includes(foe?.power) ? tunedAt(book, 'fight.powerSteps', POWERS.indexOf(foe.power)) : 0
  return Math.max(1, Math.round(base + step))
}
/** Foes as fought: each at a level of its own (`peer`, encounter.js), unless the card keeps the old way (fight.follow). */
const levelled = (sim, book, foes, at = {}) => foes.map(foe => (Number.isFinite(foe.peer) || tuned(book, 'fight.follow') ? { ...foe } : { ...foe, peer: foeLevelOf(sim, book, foe, at) }))

/** Where the player would fight for this operation ({ op: 'bout', kind: 'event' | 'hunt' | 'spar', … }), as a stop of the story's, or null when there is nothing to fight. */
export function boutGate(sim, book, op) {
  if (!fightsOn(book) || !sim) return null
  // One the rules give no level of their own stands as one of the season, a little above (plans/65), unless the card keeps the old way.
  if (op?.kind === 'spar') return sparBars(sim, book, op.who) ? null : friendly({ name: op.who }, peerLevel(sim, book, op.who) ?? (tuned(book, 'fight.follow') ? null : foeLevelOf(sim, book, { power: '稍强' }) + tuned(book, 'fight.sparMore')))
  const up = op?.kind === 'hunt' ? huntable(sim, book, op) : null
  const event = op?.kind === 'hunt' ? up?.event : op?.kind === 'event' && !sim.pending?.chosen ? pendingEventOf(sim, book) : null
  if (!event || (op.kind === 'event' && event.id !== op.eventId)) return null
  const option = event.options[op.kind === 'hunt' ? 1 : op.option]
  if (!option?.fight || unmet(sim, book, option.when).length) return null
  const at = up ? { rank: up.bounty.rank ?? 0, boss: Boolean(up.bounty.boss) } : {}
  if (option.spar) {
    const foe = option.fight[0]
    return friendly(foe, peerLevel(sim, book, foe.name) ?? (tuned(book, 'fight.follow') ? null : foeLevelOf(sim, book, foe, at)))
  }
  return { kind: 'battle', foes: levelled(sim, book, option.fight, at) }
}
/** What such a fight is kept and seeded by, beside the reply it was fought after. */
export const boutSpot = op => `bout:${op.kind}:${op.kind === 'spar' ? op.who : op.kind === 'hunt' ? op.id || 'wall' : `${op.eventId}:${op.option}`}${op.crew?.length ? `:${op.crew.join(',')}` : ''}`

/** The turn's fight on the board (in place), by how it went. → { ok, result? }. */
export function settleBout(sim, book, op, battle, options) {
  const crew = crewOfBout(sim, book, op)
  if (!crew) return { ok: false }
  const settled = settledBout(sim, book, op, battle, options)
  if (settled.ok && settled.result && crew.length) settled.result.effects = [...settled.result.effects, ...crewAfter(sim, book, crew.map(one => one.name), battle)]
  return settled
}

function settledBout(sim, book, op, battle, options) {
  if (op.kind === 'spar') return settleSpar(sim, book, op.who, battle)
  const fought = battle && battle.over !== 'story' ? foughtOf(battle) : null
  if (op.kind === 'hunt') {
    const up = huntable(sim, book, op)
    if (!up) return { ok: false }
    const settled = settleOption(sim, book, up.event, 1, { ...options, fought })
    if (settled.ok && settled.result) settledNotice(sim, book, up, settled.result)
    return settled
  }
  return pendingEventOf(sim, book)?.options[op.option]?.fight ? chooseSimEvent(sim, book, op, { ...options, fought }) : { ok: false }
}

/** An event or a notice with only what can be fought here: its fights go where the rules are off or do not know the foe (it is a roll then). */
export function fightable(option, fighters) {
  if (!option.fight || (fighters && option.fight.every(foe => fighters.includes(foe.name)))) return option
  const { fight: _, spar: __, ...rest } = option
  return rest
}
