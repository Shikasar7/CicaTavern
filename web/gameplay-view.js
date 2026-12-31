// @ts-check
// 3.2 projections. A frame must never receive the internal book or mutable queue.
export function frameBoards(sheet, sim) {
  return { sheet, sim }
}

export function turnActions({ check, ops, safe, own }, simOps) {
  return {
    ...(check || ops.length || safe || own ? { game: { check, ops, safe, own } } : {}),
    ...(simOps.length ? { sim: { ops: simOps } } : {}),
  }
}

export function gameplayViews({
  current, rules, rulesRunning, queueOf, sim, simRunning, simQueueOf, simSourcesFor, broadcastSheet, broadcastSim,
}) {
  // CicaTavern.sheet() in a card's frames (web/shared/game/sheet-view.js): the sheet as the 游戏菜单 shows it, worked out
  // once for each chat as the page holds it and each set of the turn's operations, however many frames ask.
  const frameSheets = new WeakMap()
  function frameSheetFor(chat) {
    if (!chat || !rulesRunning() || rules.cardId !== chat.cardId || !rules.play.frameSheet) return null
    const ops = queueOf(chat)
    const key = JSON.stringify(ops)
    const held = frameSheets.get(chat)
    if (held && held.book === rules.book && held.key === key) return held.sheet
    // 切磋: whether today's experience is still to be had, by the story's day as the server counts it.
    const sheet = rules.play.frameSheet(rules.play.sheetFor(chat, rules.book, ops), rules.book, { day: rules.play.sparDayOf(chat.path) })
    frameSheets.set(chat, { book: rules.book, key, sheet })
    return sheet
  }
  // What the frames were last told, so a redraw that changed nothing on the sheet tells them nothing.
  let sheetTold = ''
  function pushSheet() {
    const sheet = frameSheetFor(current())
    const told = JSON.stringify([current()?.id ?? '', sheet])
    if (told === sheetTold) return
    sheetTold = told
    broadcastSheet(sheet)
  }

  let simTold = ''
  function frameSimFor(chat) {
    if (!chat || !simRunning() || sim.cardId !== chat.cardId || !sim.mod?.frameSimView) return null
    const ops = simQueueOf(chat)
    try {
      const { book, preview } = sim.mod.previewSimFor(chat, sim.book, ops, simSourcesFor(chat))
      return sim.mod.frameSimView(preview, book, chat.id)
    } catch (error) {
      console.error(error)
      return null
    }
  }

  function pushSim() {
    const view = frameSimFor(current())
    const told = JSON.stringify([current()?.id ?? '', view])
    if (told === simTold) return
    simTold = told
    broadcastSim(view)
  }

  return { frameSheetFor, frameSimFor, pushSheet, pushSim }
}
