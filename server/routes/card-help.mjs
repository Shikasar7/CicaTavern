// @ts-check
// Help with a card: 修改角色卡 by talking (assistant), 体检 (check) and 试玩 (trial).


export function cardHelpRoutes({ forge, chatView, cardEditView }) {
  return [
    // 修改角色卡 → 对话修改: the card's edit session (forge/edit.mjs), run like a draft's jobs.
    ['GET', /^\/api\/cards\/([\w-]+)\/assistant$/, ([id]) => forge.talkGet('card', id)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/assistant$/, ([id], body) => forge.talkUpdate('card', id, body ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/assistant$/, ([id], body) => forge.talkAsk('card', id, body ?? {})],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/assistant$/, ([id]) => forge.talkClear('card', id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/assistant\/retry$/, ([id], body) => forge.talkRetry('card', id, body ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/assistant\/stop$/, ([id]) => forge.talkStop('card', id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/assistant\/discard$/, ([id]) => forge.talkDiscard('card', id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/assistant\/apply$/, async ([id], body) => {
      const { session, subject, applied, prefix, chat, lost } = await forge.talkApply('card', id, body ?? {})
      return { session, applied, prefix, card: cardEditView(subject), ...(chat ? { chat: chatView(chat), lost } : {}) }
    }],
    ['POST', /^\/api\/cards\/([\w-]+)\/assistant\/undo$/, async ([id]) => {
      const { session, subject, prefix, chatKept } = await forge.talkUndo('card', id)
      return { session, prefix, chatKept, card: cardEditView(subject) }
    }],
    // 角色卡自检 (web/card-check.js): what the program finds, worked out on each read; the model is asked only by /ask.
    ['GET', /^\/api\/cards\/([\w-]+)\/check$/, ([id]) => forge.checkGet(id)],
    // Only the status bar part (修改角色卡 → 状态栏); taken in and back through /apply and /undo like the rest.
    ['GET', /^\/api\/cards\/([\w-]+)\/check\/status$/, ([id]) => forge.checkStatus(id)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/check$/, ([id], body) => forge.checkUpdate(id, body ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/check\/ask$/, ([id], body) => forge.checkAsk(id, body ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/check\/stop$/, ([id]) => forge.checkStop(id)],
    // 加玩法积木: a model fills in one brick for this card; it comes back as a suggestion in the check's list.
    ['POST', /^\/api\/cards\/([\w-]+)\/check\/brick$/, ([id], body) => forge.checkBrick(id, body ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/check\/interview$/, ([id], body) => forge.checkInterview(id, body ?? {})],
    // 定制外观 (状态栏): a look a model writes for the card's bar, a draft till the bar is saved with it; sent only by POST.
    ['GET', /^\/api\/cards\/([\w-]+)\/check\/skin$/, ([id]) => forge.checkSkinGet(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/check\/skin$/, ([id], body) => forge.checkSkinAsk(id, body ?? {})],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/check\/skin$/, ([id]) => forge.checkSkinDrop(id)],
    // 试玩体检 (web/trial.js): the card played for a few rounds in a chat nobody sees; sent only by /run.
    ['GET', /^\/api\/cards\/([\w-]+)\/trial$/, ([id]) => forge.trialGet(id)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/trial$/, ([id], body) => forge.trialUpdate(id, body ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/trial\/run$/, ([id]) => forge.trialRun(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/trial\/stop$/, ([id]) => forge.trialStop(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/check\/apply$/, async ([id], body) => {
      const { view, card, applied, taken, skipped, prefix, chatGaps } = await forge.checkApply(id, body ?? {})
      return { check: view, card: cardEditView(card), applied, taken, skipped, prefix, chatGaps }
    }],
    ['POST', /^\/api\/cards\/([\w-]+)\/check\/undo$/, async ([id], body) => {
      const { view, card, prefix } = await forge.checkUndo(id, body ?? {})
      return { check: view, card: cardEditView(card), prefix }
    }],
    // What to read beside the card (forge/references.mjs): a file, another card, or a stretch of one of its chats.
    ['POST', /^\/api\/cards\/([\w-]+)\/assistant\/references$/, ([id], body) => forge.talkReference('card', id, body ?? {})],
    ['GET', /^\/api\/cards\/([\w-]+)\/assistant\/references\/([\w-]+)$/, ([id, reference]) => forge.talkReferenceText('card', id, reference)],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/assistant\/references\/([\w-]+)$/, ([id, reference]) => forge.talkDropReference('card', id, reference)],
  ]
}
