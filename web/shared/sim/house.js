// @ts-check
// 收服进店与背包互通 (docs/2026-12-15_模拟经营重设计 第 5 节): where the venue meets the 游戏规则 of the same card. Whom a
// fight brought to the player's side may stay and work at the venue; whoever is out fighting beside the player, or
// hurt, is not at their post; one of the card's own people beaten is nobody's to take, but comes by a day later
// (不打不相识); and things go between the store and the bag. The venue reads the sheet through `gameView`, never the
// sheet itself, and what of it a turn went by is kept with the turn (`seenBy`), so a reply made again settles the same.
// Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { crewAt, goneFrom, hasLeft, inCrew, leavePlace } from './crew.js'
import { bondTiersOf } from './effects.js'
import { changeRep, factionOf, factionTiersOf, memberNames, neutralRank } from './factions.js'
import { bedsLeft, takeOn } from './staff.js'
import { pileOf, stuffOf } from './stuff.js'

/** What a foe beaten is worth as 伙计: by how strong a one it was. A 首领 is nobody's to tame. */
const TIER_STARS = { minion: 1, normal: 2, elite: 3 }
/** 声望 lost with a side for beating its people in earnest. */
const BEATEN_REP = -5
/** How long after a fight the one beaten comes by, and how long before another fight brings them again. */
const MEET_AFTER = 1
const MEET_AGAIN = 10
const MAX_SCHEDULED = 8
/** What a thing the venue has no price for fetches: odds and ends. */
const ODD_PRICE = 20
const ODDS = '杂货' // i18n-ignore: a tag the stock keeps

/** Whether the card's staff and its party are the same people: only a card that takes people on. */
export const sharesParty = book => Boolean(book?.recruits?.length)

/**
 * The player's sheet as the venue sees it, or null with the 游戏规则 off.
 * → { away: { name: 'out' | 'hurt' }, folk: { name: { level, body, own? } }, things: { name: count } }
 * `away`: who is out fighting beside the player, or hurt. `folk`: everyone in the party or boarded out (one of the
 * heroes is nobody's staff). `things`: the bag, but for what is being worn.
 * @param fielded - the names of those who go into a fight with the player (sheet.js fieldedOf).
 */
export function gameView(sheet, gameBook, fielded = []) {
  if (!sheet || !gameBook || gameBook.level === 'off') return null
  const party = (sheet.party ?? []).filter(member => !member.hero)
  const away = {}
  for (const name of fielded) if (party.some(member => member.name === name)) away[name] = 'out'
  for (const member of party) if (member.hurt) away[member.name] = 'hurt'
  const folk = {}
  for (const member of [...party, ...(sheet.box ?? [])]) {
    folk[member.name] = { level: member.level ?? 1, body: member.attributes?.body ?? 10, ...(gameBook.companions?.[member.name] ? { own: true } : {}) }
  }
  const worn = {}
  for (const one of [sheet, ...party]) for (const name of Object.values(one.gear ?? {})) worn[name] = (worn[name] ?? 0) + 1
  const things = {}
  for (const thing of sheet.things ?? []) {
    const left = thing.count - (worn[thing.name] ?? 0)
    if (left > 0) things[thing.name] = left
  }
  return { away, folk, things }
}

/** What of the sheet a turn's operations went by, to settle them the same again: who was away, and whom and what they named. */
export function seenBy(view, ops = []) {
  if (!view) return null
  const folk = {}
  const things = {}
  for (const op of ops) {
    if (op.op === 'house' && view.folk[op.who]) folk[op.who] = view.folk[op.who]
    if (op.op === 'from_bag' && view.things[op.name]) things[op.name] = view.things[op.name]
  }
  return { away: view.away, folk, things }
}

/** Who is away, put on the board (in place), and taken off their posts. `view` undefined: not known now, so as it was. */
export function syncAway(sim, book, view) {
  if (view === undefined) return
  if (!view || !sharesParty(book)) {
    delete sim.away
    return
  }
  const away = Object.fromEntries(Object.entries(view.away).filter(([name]) => sim.staff?.[name]))
  if (Object.keys(away).length) sim.away = away
  else delete sim.away
  for (const slot of sim.slots ?? []) for (const name of crewAt(slot)) if (away[name]) leavePlace(slot, name)
}

// ─── Who may be in the party ───────────────────────────────────────────────

/**
 * 入队: why someone may not join the player's party, or go into a fight beside them, as the venue stands; '' when
 * nothing of the venue's is in the way. The one judgement of it: the 游戏菜单 (web/game-bag.js), the turn on the
 * server (sheet.js applyOps `bar`) and the venue's own tidying (`partySync`) all go by this.
 *   'left'     let go by the keeper (crew.js hasLeft), until called back
 *   'run'      of the house, but on the road with a load (shadow.js)
 *   'held'     of the house, but held
 *   'stranger' not of the house, on a card whose staff and party are the same people (`sharesParty`): a guest, one
 *              of a side's people, someone not taken on yet
 *   'beast'    one of the house's 活物 (beasts.js), on such a card: it comes along to a fight (bouts.js escorts), and is in no party
 * A card whose venue takes nobody on keeps its companions apart from its partners: they join as they always did.
 */
export function partyBar(sim, book, name) {
  if (!sim || !name) return ''
  if (hasLeft(sim, name)) return 'left'
  if (inCrew(sim, book, name)) return goneFrom(sim, name)
  if (!sharesParty(book)) return ''
  return (book.beasts ?? []).some(beast => beast.name === name) ? 'beast' : 'stranger'
}
/** Those reasons that keep someone already in the party out of a fight too: a stranger who is in it (tamed, there from the start) fights on. */
export const barsField = why => why === 'left' || why === 'run' || why === 'held'

/**
 * What the venue's day is to the party (sheet.js applyOps, by the caller, with the rest of `gameOps`): whoever was of
 * the house when the turn began and is not now (let go, walked out) leaves it; whoever is on the road or held stands
 * by until back. One not in the party is no change, and the sheet leaves it out.
 * @param was - the names of the house as the turn began
 */
export function partySync(sim, book, was = []) {
  const gone = was.filter(name => !inCrew(sim, book, name))
  const away = [...(sim?.shadow?.runs ?? []), ...(sim?.shadow?.held ?? [])].map(one => one.who).filter(name => name && !gone.includes(name))
  return [...gone.map(name => ({ op: 'party', act: 'leave', name, via: 'sim' })), ...[...new Set(away)].map(name => ({ op: 'party', act: 'bench', name, via: 'sim' }))]
}

// ─── Staying at the venue ──────────────────────────────────────────────────

/** Everyone the card names for the venue: its partners, its sides' people, those it lets be taken on but as a kind of foe. */
const namedIn = book => [...(book?.cast ?? []).map(member => member.name), ...memberNames(book), ...(book?.recruits ?? []).filter(person => !person.foe).map(person => person.name)]

/**
 * Who a foe beaten would be at the venue: one of those the card wrote for that kind of foe (`recruits` with `foe`) who
 * is not there yet, else the foe by its own name. null with no room, or no one left to be.
 */
export function housedAs(sim, book, foe, { seedBase = 'sim' } = {}) {
  if (!sharesParty(book) || !bedsLeft(sim, book)) return null
  const written = (book.recruits ?? []).filter(person => person.foe && String(foe).startsWith(person.foe))
  const free = written.filter(person => !inCrew(sim, book, person.name))
  if (free.length) return free[Math.floor(randomFrom(seedOf('sim-house', seedBase, String(sim.day), String(foe)))() * free.length)].name
  return written.length || inCrew(sim, book, foe) ? null : String(foe)
}

/** What a fight needs to know of the venue (encounter.js encounterSetup): what it is called, who cannot be tamed, and who each foe would be there. */
export function innOf(sim, book, { seedBase = 'sim' } = {}) {
  if (!sim || !sharesParty(book)) return null
  return { venue: book.words?.venue ?? '', named: namedIn(book), housed: foe => housedAs(sim, book, foe, { seedBase }) }
}

/** Those of the party and the boarded out who could stay and work at the venue too. */
export const housable = (sim, book, view) => (view && sharesParty(book) && bedsLeft(sim, book) ? Object.keys(view.folk).filter(name => !inCrew(sim, book, name) && !hasLeft(sim, name)) : [])

/** One of the party stays and works at the venue as well (in place). → the record, or null. */
export function houseOne(sim, book, name, view, { seedBase = 'sim' } = {}) {
  const known = view?.folk?.[name]
  if (!known || !sharesParty(book)) return null
  return takeOn(sim, book, name, 'tame', { seedBase, star: known.own ? 3 : 2, level: known.level, arms: known.body, lean: 'arms' })
}

// ─── After a fight ─────────────────────────────────────────────────────────

/** The foes brought down, by name: encounter.js keeps them in a line, 灰狼 ×2、狼王. */
const downedOf = battle => String(battle?.downed ?? '').split('、').map(part => part.replace(/ ×\d+$/, '').trim()).filter(Boolean)

const meetId = name => `meet-${name.slice(0, 19)}`

/**
 * What a fight of the turn comes to at the venue (in place): whom it brought to work there, the 声望 it cost, and who
 * of the card's people will come by after it. A fight left to the story, or not won, comes to nothing here.
 * → { hires: [{ name, star, kind: 'tame', foe }] }
 */
export function settleBattle(sim, book, battle, { seedBase = 'sim' } = {}) {
  const hires = []
  if (!battle || battle.over !== 'won' || !sharesParty(book)) return { hires }
  const { tame } = battle
  if (tame?.ok && tame.housed) {
    const record = takeOn(sim, book, tame.housed, 'tame', { seedBase, star: TIER_STARS[tame.tier] ?? 2, level: tame.level ?? 1, lean: 'arms' })
    if (record) hires.push({ name: tame.housed, star: record.star, kind: 'tame', foe: tame.name })
  }
  const downed = downedOf(battle)
  if (!battle.spar) {
    const sides = new Set(downed.map(name => (factionOf(book, name) ?? (book.factions ?? []).find(faction => name.includes(faction.name)))?.id).filter(Boolean))
    for (const id of sides) changeRep(sim, book, id, BEATEN_REP)
  }
  // 不打不相识: one of the card's people, beaten in earnest or in a bout between friends.
  for (const event of meetEvents(book)) {
    if (!downed.includes(event.who) || inCrew(sim, book, event.who) || (sim.scheduled ?? []).some(item => item.id === event.id)) continue
    const last = sim.eventLog?.[event.id]?.last
    if (Number.isFinite(last) && sim.day - last < MEET_AGAIN) continue
    sim.scheduled = [...(sim.scheduled ?? []), { id: event.id, day: sim.day + MEET_AFTER }].slice(-MAX_SCHEDULED)
  }
  return { hires }
}

/**
 * The 不打不相识 events of the card's people: the day after one was beaten they come by, whatever their side thinks of
 * the venue. One the card lets be taken on can be asked to stay, once they are on the second tier with the keeper and
 * their side is neutral or better. Only a fight sets one (`comes`, events.js fits). Added to the book as it is read (engine.js resolveSimBook), never kept.
 */
export function meetEvents(book) {
  if (!sharesParty(book)) return []
  const second = bondTiersOf(book)[1]?.at ?? 20
  const neutral = factionTiersOf(book)[neutralRank(book)].at
  const hired = new Set(book.recruits.filter(person => !person.foe).map(person => person.name))
  return [...new Set([...memberNames(book), ...hired])].filter(name => !(book.cast ?? []).some(member => member.name === name)).map(name => {
    const faction = factionOf(book, name)
    return {
      id: meetId(name),
      builtin: 'meet',
      title: `${name}上门来了`,
      kind: 'story',
      text: `刚动过手的${name}自己推门进来，站在柜台前，不走，也不说来做什么。`,
      who: name,
      comes: true,
      weight: 1,
      options: [
        { label: '请坐，上酒', risk: 'safe', cost: { money: 'small' }, win: [{ id: 'bond', size: 'medium', who: name }] },
        { label: '过去的事就过去了', risk: 'safe', win: [faction ? { id: 'rep', size: 'small', faction: faction.id } : { id: 'bond', size: 'small', who: name }] },
        ...(hired.has(name) ? [{
          label: '问愿不愿意留下做事', risk: 'risky', check: { stat: 'host', by: 'player', dc: 'normal' },
          when: { bond: { [name]: second }, ...(faction ? { rep: { [faction.id]: neutral } } : {}) },
          win: [{ id: 'join', who: name }], lose: [{ id: 'bond', size: 'small', minus: true, who: name }],
        }] : []),
      ],
      ignore: [{ id: 'bond', size: 'small', minus: true, who: name }],
    }
  })
}

// ─── The store and the bag ─────────────────────────────────────────────────

/** A thing of the bag as the store keeps it: one of the card's own goods at their price, anything else as odds and ends. */
export function stockOf(book, name) {
  const stuff = stuffOf(book, name)
  if (stuff) return pileOf(stuff)
  const known = (book?.catalog ?? []).find(item => item.name === name)
  return { itemId: known?.id ?? `story-${name}`.slice(0, 24), name: known?.name ?? name, star: 1, price: known?.price ?? ODD_PRICE, tags: known?.tags ?? [ODDS] }
}

/** Whether the house may sell a thing of its own accord at closing: its goods, not odds and ends the player put by. */
export const forSale = item => !(item.tags ?? []).includes(ODDS)

/** Whether a thing in the store may go into the bag: what the card marks so (`bag`). */
export function baggable(book, itemId, pile) {
  const item = book?.catalog?.find(one => one.id === itemId)
  // The bag stores only names and counts, so it cannot keep a perishable pile's age.
  return Boolean(item?.bag && !pile?.stale && !(item.keeps === 'fresh' && pile?.age > 0))
}
