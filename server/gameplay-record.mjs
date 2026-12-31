// @ts-check
import { withoutGameMarks } from '../web/shared/game/marks.js'
import { sheetOnPath } from '../web/shared/game/sheet.js'
import { simOnPath, withoutSimMarks } from '../web/shared/sim/engine.js'

// 3.2 wire/storage adapter. Never migrate an old save simply by viewing it.
export function playerRecord({ rules, sim }) {
  return {
    ...(rules?.check ? { check: rules.check } : {}),
    ...(rules?.battle ? { battle: rules.battle } : {}),
    ...(rules?.auto ? { auto: true } : {}),
    // 切磋 asked for from the card's page: its reply ends on the 切磋 (sparGated), regenerated too.
    ...(rules?.spar ? { spar: rules.spar } : {}),
    ...(rules?.ops.length ? { gameOps: rules.ops } : {}),
    ...(rules?.writes.length ? { gameWrites: rules.writes } : {}),
    // 模拟经营: what the player did on the board, and what it came to in the card's variables (played back, never twice).
    ...(sim?.ops.length ? { simOps: sim.ops } : {}),
    ...(sim?.writes.length ? { simWrites: sim.writes } : {}),
    ...(sim?.seen ? { simSeen: sim.seen } : {}),
  }
}

export function turnWritesOf(node) {
  return [...(node?.templateWrites ?? []), ...(node?.gameWrites ?? []), ...(node?.simWrites ?? [])]
}

// Reassert numeric sheet writes only. Money and bond tips still belong to the story.
export function authorityOf(node) {
  return (node.gameWrites ?? []).filter(write => typeof write.value === 'number')
}

export function projectRecord(node) {
  return {
    game: node.game ?? undefined,
    sim: node.sim ?? undefined,
    gate: node.gate ?? undefined,
    check: node.check ?? undefined,
    battle: node.battle ?? undefined,
    gameOps: node.gameOps ?? undefined,
    simOps: node.simOps ?? undefined,
    auto: node.auto ?? undefined,
  }
}

export function readBoards(archive, isPlainObject) {
  return {
    game: isPlainObject(archive.game) && Array.isArray(archive.game.things) && Array.isArray(archive.game.quests) ? archive.game : null,
    // Read as it is: a damaged one is mended when the board reads it (web/shared/sim/engine.js simStateOf).
    sim: isPlainObject(archive.sim) ? archive.sim : null,
  }
}

export function boardFields({ game, sim }) {
  return { ...(game ? { game } : {}), ...(sim ? { sim } : {}) }
}

export function archiveBoards(path) {
  return boardFields({ game: sheetOnPath(path), sim: simOnPath(path) })
}

export function storyText(text, game, sim) {
  const shown = game ? withoutGameMarks(text) : text
  return sim ? withoutSimMarks(shown) : shown
}
