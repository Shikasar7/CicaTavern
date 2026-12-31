// @ts-check
import { pathTo } from './chats.mjs'
import { applyWrites } from './state.mjs'
import { newSimEndings, noteSimEndings } from './sim-endings.mjs'
import { heroMarkWrites, settledSheet } from './game.mjs'
import { DIRECT_CARD } from '../web/shared/basic.js'
import { cutAtGate, gateOf, sparMark } from '../web/shared/game/marks.js'
import { formWrites, marksWrites, pausesOn, rulesOn, sheetOf, sheetOnPath } from '../web/shared/game/sheet.js'
import { settledPartyBar, settledSim } from './sim.mjs'
import { simOn } from '../web/shared/sim/archetypes.js'
import { fullBonds } from '../web/shared/sim/factions.js'
import { boardFields, storyText } from './gameplay-record.mjs'

/** @import { VariableWrite } from '../types/chat.d.ts' */

// Lock-time adapter. The caller has re-read the chat. Only note() writes outside it.
/**
 * 切磋 asked for (CicaTavern.spar): the fight its reply stops on is a 切磋 whatever the reply wrote, and is there even
 * where the reply left it out, so it always opens.
 */
function sparGated(cut, turn, stops) {
  if (!turn?.spar || !stops.includes('battle')) return cut
  if (cut.gate?.kind === 'battle') return { ...cut, gate: { ...cut.gate, spar: true } }
  const mark = sparMark(turn.spar)
  return { text: `${cut.text.trimEnd()}\n\n${mark}`, gate: gateOf(mark) }
}

export function createResolution({ store, rulebooks, simbooks, ownPreset, keptToSchema, turnStops }) {
  async function gate(fresh, userNode, written) {
    const book = await rulebooks?.read(fresh.cardId).catch(() => null)
    const ruled = rulesOn(book)
    const stops = ruled && pausesOn(book, ownPreset(fresh)) && !userNode.battle ? turnStops(book, userNode) : []
    return { scope: { book, ruled }, ...sparGated(cutAtGate(written, stops), userNode, stops) }
  }

  async function settle({ scope: { book, ruled }, fresh, parent, userNode, replyText, turnCard, kept }) {
    // 群像 (plans/30): a reply that turned to another of the heroes moves their variables, before the sheet reads them.
    const heroed = /** @type {VariableWrite[]} */ (ruled ? heroMarkWrites(book, pathTo(fresh, parent.id), userNode, replyText, kept.state) : [])
    if (heroed.length) {
      kept = await keptToSchema(fresh, applyWrites(kept.state, heroed), turnCard, { before: parent.state })
    }
    const simBookNow = fresh.cardId !== DIRECT_CARD ? await simbooks?.read(fresh.cardId).catch(() => null) : null
    const simActive = simOn(simBookNow)
    // 入队: on a card with a venue the reply's marks bring in only whom the venue has, as the board stands after this turn.
    const partyBar = ruled && simActive ? settledPartyBar(simBookNow, pathTo(fresh, parent.id), userNode, replyText, kept.state, { card: turnCard, chatId: fresh.id, gameBook: book }) : null
    const sheet = ruled ? settledSheet(book, pathTo(fresh, parent.id), userNode, replyText, kept.state, /** @type {any} */ ({ bar: partyBar })) : null
    // 形态 come to this turn (from the menu, or by the reply's own mark) are in the card's variables too, whether
    // or not the reply remembered to put them there; so are 处境 and 印记 the reply settled (worn off, a story's mark).
    const formed = /** @type {VariableWrite[]} */ (sheet ? [...formWrites(book, kept.state, sheetOf(book, sheetOnPath(pathTo(fresh, parent.id)), parent.state), sheet), ...marksWrites(book, kept.state, sheet)] : [])
    if (formed.length) {
      kept = await keptToSchema(fresh, applyWrites(kept.state, formed), turnCard, { before: parent.state })
    }
    const finalState = kept.state
    const simSettled = simActive ? settledSim(simBookNow, pathTo(fresh, parent.id), userNode, replyText, finalState, { card: turnCard, chatId: fresh.id, gameBook: book }) : null
    return { kept, writes: [...heroed, ...formed], sheet, simSettled, simBookNow, shown: storyText(replyText, ruled, simActive) }
  }

  async function collect(cardId, userNode, { sheet, simSettled, simBookNow }) {
    const album = []
    // 结局图鉴: an ending the venue came to this turn (the venue's, and the two people's with it) is kept for the card.
    if (simSettled?.sim?.lastReport?.ending && simSettled.sim.ending?.day === simSettled.sim.lastReport.day && (userNode.simOps ?? []).some(op => op.op === 'open_day')) {
      const { ending } = simSettled.sim
      const reached = [ending, ...(ending.bond ? [{ ...ending.bond, kind: 'bond' }] : [])]
      album.push(...reached)
      if ((await newSimEndings(store, cardId, reached).catch(() => [])).length) simSettled.sim = { ...simSettled.sim, ending: { ...ending, first: true } }
    }
    // 图鉴 keeps everyone who has come to the last stage of their bond, too (`bond:` and the name).
    const full = simSettled?.sim ? fullBonds(simSettled.sim, simBookNow) : []
    album.push(...full.map(name => ({ id: `bond:${name}`, name, kind: 'full' })))
    // And what has happened there: the card's own events, by what came of them this turn (`event:` and the id).
    const happened = simSettled?.sim?.eventResult
    if (happened && !happened.builtin && happened.day >= simSettled.sim.day - 1) album.push({ id: `event:${happened.id}`, name: happened.title, kind: 'event' })
    return { album, boards: boardFields({ game: sheet, sim: simSettled?.sim }) }
  }

  const note = (cardId, album) => noteSimEndings(store, cardId, album).catch(() => [])
  return { gate, settle, collect, note }
}
