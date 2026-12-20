import { choiceFights, replyMarks } from '../web/shared/game/marks.js'
import { formsTold, growsOn, perkOf, perksOn } from '../web/shared/game/growth.js'
import { applyOps, joinsTurnedAway, checkExperience, checkLine, checkPractice, cleanCheck, cleanOps, doomReached, fieldedOf, formWrites, gateKinds, opWrites, pausesOn, rankNow, rollCheck, rulesOn, sheetOf, sheetOnPath } from '../web/shared/game/sheet.js'
import { cleanFight, encounterSetup, fightLine, fightResult, sparDayOf, sparRefused } from '../web/shared/game/encounter.js'
import { asksForFight, turnedAwayLine, mayAskForFight } from './game.mjs'
import { heroesTold, withWrites } from '../web/shared/game/heroes.js'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

// 存储和聊天树由调用方处理，页面和应用按同一组操作重放。
export function gameTurn({book, path, builtin, chat, parent, input, game, innFor = null, bout = null, partyBar = null}) {
  // 切磋 asked for from the card's page (CicaTavern.spar): one of the bestiary, on a new turn, where fights are on.
  const spar = typeof game?.spar === 'string' ? game.spar.trim() : ''
  if (spar && (game?.settle === true || sparRefused(book, spar))) throw httpError(400, msg`现在不能切磋：要开着完整的游戏规则，对手要在敌人图鉴里`)
  if (!rulesOn(book)) return null
  const before = sheetOf(book, sheetOnPath(path), parent.state)
  // 入队: on a card with a venue only whom the venue lets (sim.mjs simPartyBar); the page lets no other through, so one here was not sent by it.
  const queued = applyOps(before, book, cleanOps(game?.ops), { bar: partyBar })
  // Whom the reply before said joined and the venue would not have: the model is told, so the story does not go on as if they had.
  const turnedAway = partyBar ? turnedAwayLine(joinsTurnedAway(before, book, replyMarks(parent.text ?? ''), partyBar), partyBar.venue) : ''
  const settling = game?.settle === true
  const fights = gateKinds(book).includes('battle')
  const choice = String(game?.choice ?? '').trim()
  const chosen = settling && !parent.gate && fights ? choiceFights(parent.text).get(choice) ?? null : null
  if (bout && (parent.gate || !fights)) throw httpError(400, msg`故事正停在一个检定或战斗上，先把它了结`)
  const gate = bout?.gate ?? parent.gate ?? chosen
  if (settling && !gate) throw httpError(400, msg`这条回复没有待掷的检定`)
  // 切磋: its experience goes by the story's day, counted here.
  const fight = settling && gate.kind === 'battle' ? settleFight(queued.sheet, book, chat, gate, bout ? `${parent.id}:${bout.spot}` : chosen ? `${parent.id}:${choice}` : parent.id, game.battle, gate.spar ? sparDayOf(path) : null, innFor?.(queued.sheet) ?? null, bout?.crew ?? []) : null
  const asked = fight ? null : settling ? gate : cleanCheck(game?.check)
  const check = asked ? rollCheck(queued.sheet, book, asked, chat.id, parent.id, settling ? '' : String(input ?? '').trim()) : null
  const earned = check ? checkExperience(book, check) : 0
  // 历练: a roll that came off leaves its mark on the attribute, with the experience or without.
  const practice = check ? checkPractice(queued.sheet, book, asked, check) : null
  const settled = fight?.op ?? (earned || practice ? { op: 'grow', experience: earned, ...(practice ?? {}) } : null)
  const { sheet, ops, lines } = settled ? applyOps(queued.sheet, book, [settled]) : { ...queued, ops: [], lines: [] }
  const done = [...queued.ops, ...ops]
  const writes = [...opWrites(book, parent.state, before, sheet, done), ...formWrites(book, parent.state, before, sheet)]
  const own = game?.own === true && !settling && !check
  const wantsFight = fights && !settling && !check && !spar && asksForFight(input)
  return {
    sheet,
    before,
    rank: fights ? rankNow(sheet, book) : '',
    ranks: fights ? book.ranks : [],
    check,
    battle: fight?.battle ?? null,
    ops: done,
    // A 坏结局 the reply before came to by the story is told now, as a fight's is in its own turn.
    lines: [doomReached(book, path), turnedAway, ...queued.lines, ...lines].filter(Boolean),
    writes,
    bound: Object.keys(book.bindings),
    auto: settling && !chosen,
    input: chosen ? null : fight ? fightLine(fight.battle) : settling ? checkLine(check) : null,
    pausing: pausesOn(book, builtin),
    fights,
    fightRate: book.fightRate,
    // Those with a picture first: they are the ones the story should call by the bestiary's names.
    foes: Object.keys(book.foes).sort((a, b) => Boolean(book.foes[b].file) - Boolean(book.foes[a].file)),
    wantsFight,
    mayFight: fights && own && !spar && !wantsFight && mayAskForFight(input),
    spar,
    own,
    safe: game?.safe === true && !settling,
    spot: `${chat.id}:${parent.id}`,
    companions: Object.keys(book.companions ?? {}).length > 0,
    words: book.words ?? {},
    perks: perksOn(book) ? (sheet.perks ?? []).map(key => perkOf(book, key)?.name).filter(Boolean) : [],
    grows: growsOn(book),
    gear: growsOn(book) ? Object.values(sheet.gear ?? {}) : [],
    forms: formsTold(sheet, book),
    lead: book.lead === 'command' && fieldedOf(sheet).length > 0,
    tame: book.tame === true,
    // 入队 only for the venue's staff, where they and the party are the same people (sim.mjs simPartyBar).
    venueParty: partyBar?.venue ?? '',
    // 群像: who is played, and where the others are once this turn's switch is made.
    heroes: heroesTold(sheet, book, withWrites(parent.state, writes)),
  }
}

/** 背包互通 (shared/sim/house.js): things moved between the venue's store and the bag this turn, done to the sheet with the rest of the turn's. The venue's summary tells the model of them, so the rules add no line. */
export function movedByVenue(rules, book, parent, moves) {
  const { sheet, ops } = applyOps(rules.sheet, book, moves)
  const done = [...rules.ops, ...ops]
  return { ...rules, sheet, ops: done, writes: [...opWrites(book, parent.state, rules.before, sheet, done), ...formWrites(book, parent.state, rules.before, sheet)] }
}

/** The stops a turn's reply can make (engine callers check the level and a fight first); a 切磋 asked for stops on its fight alone. */
export function turnStops(book, turn) {
  if (turn?.spar && gateKinds(book).includes('battle')) return ['battle']
  return gateKinds(book).filter(kind => kind !== 'check' || !turn?.check)
}

/** The fight a reply stopped on or offered (`spot` tells them apart), as the page reports it, played through again here. */
function settleFight(sheet, book, chat, gate, spot, report, day = null, inn = null, crew = []) {
  const fight = cleanFight(report)
  if (!fight) throw httpError(400, msg`这场战斗的记录对不上，重打一次吧`)
  try {
    return fightResult(encounterSetup(sheet, book, gate, chat.id, spot, { day, inn, crew }), fight)
  } catch {
    throw httpError(400, msg`这场战斗的记录对不上，重打一次吧`)
  }
}
