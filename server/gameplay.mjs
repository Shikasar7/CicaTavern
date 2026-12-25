import { createResolution } from './gameplay-resolution.mjs'
import { surelyAtGate } from './reply-end.mjs'
import { withoutHidden } from './recap.mjs'
import { gamePrompt } from './game.mjs'
import { gameTurn, movedByVenue, turnStops } from './game-turn.mjs'
import { cutAtGate } from '../web/shared/game/marks.js'
import { picturesOn } from './chat-pictures.mjs'
import { pathTo } from './chats.mjs'
import { DIRECT_CARD } from '../web/shared/basic.js'
import { keptSheet, pausesOn, rulesOn } from '../web/shared/game/sheet.js'
import { simBout, simInn, simPartyBar, simTurn, simPeople, simPrompt } from './sim.mjs'
import { simOn } from '../web/shared/sim/archetypes.js'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

// Internal gameplay protocol. The host owns reservations and persistence.
// No command may be re-applied for regenerate or continue. The venue answers
// capacity *after* queued sheet operations and receives the resulting battle.
export function createGameplay({ store, rulebooks, simbooks, ownPreset, keptToSchema }) {
  /** @param pictures - the message carries pictures: it may then have no words. */
  async function plan({ chat, parent, userNode, input, game, simPayload, pictures = false }) {
    const simBookAhead = !userNode && chat.cardId !== DIRECT_CARD ? await simbooks?.read(chat.cardId).catch(() => null) : null
    const cardAhead = !userNode && simOn(simBookAhead) ? await store.getCard(chat.cardId).catch(() => null) : null
    // With 游戏规则 on too, the venue's money is the variable the rules call money (sim.mjs resolvedSimBook).
    // Both simulations see one rulebook and the same parent branch.
    const gameBookAhead = userNode ? null : await rulebooks?.read(chat.cardId).catch(() => null)
    const venue = cardAhead ? { simBook: simBookAhead, card: cardAhead, path: pathTo(chat, parent.id), gameBook: gameBookAhead } : null
    // 收服进店: a fight asks whom the venue has a place for, before it is settled.
    // 动手 (shared/sim/bouts.js): a fight fought over something on the venue's board, settled in the turn that tells of it.
    const bout = venue && game?.settle === true ? simBout(chat, parent, simPayload, venue) : null
    if (bout === false) throw httpError(409, msg`盘面上这件事已经变了，刷新一下再看`)
    const ruled = userNode ? null : gameTurn({
      book: gameBookAhead, chat, parent, input, game, builtin: ownPreset(chat),
      path: venue?.path ?? (rulesOn(gameBookAhead) ? pathTo(chat, parent.id) : null),
      innFor: venue ? sheet => simInn(chat, parent, { ...venue, sheet }) : null,
      bout, partyBar: venue ? simPartyBar(chat, parent, venue) : null,
    })
    const sim = venue ? simTurn(chat, parent, ruled?.input ?? input, simPayload, { ...venue, sheet: ruled?.sheet ?? null, battle: ruled?.battle ?? null }) : null
    const rules = ruled && sim?.gameOps.length ? movedByVenue(ruled, gameBookAhead, parent, sim.gameOps) : ruled
    const text = userNode ? userNode.text : sim?.input ?? rules?.input ?? String(input ?? '').trim()
    if (!text && !(userNode ? picturesOn(userNode).length : pictures)) throw httpError(400, msg`输入不能为空`)
    return { rules, sim, text }
  }

  // Preview never consumes a queue or does a second, live execution.
  async function preview(chat, parent, input) {
    const path = pathTo(chat, parent.id)
    const book = await rulebooks?.read(chat.cardId).catch(() => null)
    const rules = gameTurn({ book, path, chat, parent, input, game: null, builtin: ownPreset(chat) })
    const simBook = chat.cardId !== DIRECT_CARD ? await simbooks?.read(chat.cardId).catch(() => null) : null
    const simCard = simOn(simBook) ? await store.getCard(chat.cardId).catch(() => null) : null
    const sim = simTurn(chat, parent, rules?.input ?? input, null, { simBook, card: simCard, path, gameBook: simCard ? book : null, sheet: rules?.sheet ?? null })
    return { rules, sim }
  }

  function prompt({ rules, sim }, { preset, path, start }) {
    // 缠斗 (plans/29): the built-in preset set to 克制 tells them without adult content, as a card that says so does.
    const restrained = rules && preset?.builtin && preset.options.intimacy === 'restrained'
    const game = rules ? gamePrompt(restrained ? { ...rules, plain: true } : rules, withoutHidden(path.slice(start + 1))) : null
    const simBlock = sim ? simPrompt(sim, withoutHidden(path.slice(start + 1))) : ''
    const atVenue = simPeople(sim).join('\n')
    const writes = [...(rules?.writes ?? []), ...(sim?.writes ?? [])]
    return { blocks: { game: game?.text, sim: simBlock }, reminder: game?.reminder, present: atVenue, writes }
  }

  function live({ rules }) {
    return rules ? { sheet: keptSheet(rules.sheet) } : {}
  }

  async function stopsAhead(chat, userNode, { rules }) {
    const turn = userNode ?? rules
    const book = await rulebooks?.read(chat.cardId).catch(() => null)
    return rulesOn(book) && pausesOn(book, ownPreset(chat)) && !turn?.battle ? turnStops(book, turn) : []
  }

  // Continuing checks the persisted battle, not the newly computed one.
  async function stopsAtMark(chat, userNode, { rules }, text) {
    const book = await rulebooks?.read(chat.cardId).catch(() => null)
    return rulesOn(book) && pausesOn(book, ownPreset(chat)) && !userNode?.battle && Boolean(cutAtGate(text, turnStops(book, { spar: (userNode ?? rules)?.spar })).gate)
  }

  const resolution = createResolution({ store, rulebooks, simbooks, ownPreset, keptToSchema, turnStops })
  return { plan, preview, prompt, live, liveGate: surelyAtGate, stopsAhead, stopsAtMark, ...resolution }
}
