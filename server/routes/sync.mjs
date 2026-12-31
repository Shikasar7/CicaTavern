// @ts-check
// The local app API only. The peer protocol and the LAN listener stay in sync/.
export function syncRoutes(sync) {
  return [
    ['GET', /^\/api\/sync$/, () => sync.view()],
    ['PUT', /^\/api\/sync\/device$/, (_, body) => sync.setDevice({ name: body?.name, serve: typeof body?.serve === 'boolean' ? body.serve : undefined })],
    ['POST', /^\/api\/sync\/pairing$/, () => sync.openPairing()],
    ['DELETE', /^\/api\/sync\/pairing$/, async () => {
      await sync.closePairing()
      return { ok: true }
    }],
    ['POST', /^\/api\/sync\/find$/, () => sync.find()],
    ['POST', /^\/api\/sync\/pair$/, (_, body) => sync.pair({ host: body?.host, port: body?.port, code: body?.code })],
    ['PUT', /^\/api\/sync\/peers\/([\w-]+)$/, ([id], body) => sync.updatePeer(id, { include: body?.include, cards: body?.cards, auto: body?.auto })],
    ['DELETE', /^\/api\/sync\/peers\/([\w-]+)$/, ([id]) => sync.unpair(id)],
    ['POST', /^\/api\/sync\/peers\/([\w-]+)\/now$/, ([id]) => sync.syncNow(id)],
    ['POST', /^\/api\/sync\/peers\/([\w-]+)\/conflict$/, ([id], body) => sync.conflictView(id, String(body?.key ?? ''))],
    ['POST', /^\/api\/sync\/peers\/([\w-]+)\/resolve$/, ([id], body) => sync.resolve(id, { key: String(body?.key ?? ''), action: body?.action, side: ['mine', 'theirs', 'newer'].includes(body?.side) ? body.side : 'newer', picks: body?.picks && typeof body.picks === 'object' ? body.picks : {} })],
    ['POST', /^\/api\/sync\/peers\/([\w-]+)\/resolve-all$/, ([id], body) => sync.resolveAll(id, body?.how === 'merge' ? 'merge' : 'newer')],
    ['POST', /^\/api\/sync\/peers\/([\w-]+)\/deletes$/, ([id], body) => sync.confirmDeletes(id, body?.apply === true)],
    ['POST', /^\/api\/sync\/peers\/([\w-]+)\/same$/, ([id], body) => sync.decideSame(id, { local: String(body?.local ?? ''), remote: String(body?.remote ?? ''), link: body?.link === true })],
    ['POST', /^\/api\/sync\/seen$/, (_, body) => {
      sync.seen(body?.visible === true).catch(() => {})
      return { ok: true }
    }],
    ['POST', /^\/api\/sync\/chat-opened$/, (_, body) => sync.chatOpened(String(body?.chatId ?? ''))],
    ['GET', /^\/api\/sync\/history$/, () => sync.history()],
    ['POST', /^\/api\/sync\/history\/([\w-]+)\/undo$/, ([id]) => sync.undo(id)],
    ['GET', /^\/api\/sync\/trash$/, () => sync.trash()],
    ['POST', /^\/api\/sync\/trash\/restore$/, (_, body) => sync.restore(String(body?.batch ?? ''), String(body?.key ?? ''))],
  ]
}
