// @ts-check
// 创作: the drafts and everything done to one, and 剧本 written beside a card, a chat or a draft.
import { workModel } from '../story-session.mjs'

export function forgeRoutes({ forge, store, plotDraft }) {
  return [
    // Creating a card by talking it through (forge/): the model calls run in the
    // background; the page polls GET /api/forge/:id while one is going.
    ['GET', /^\/api\/forge$/, () => forge.list()],
    ['POST', /^\/api\/forge$/, (_, body) => forge.create(body ?? {})],
    ['POST', /^\/api\/forge\/ideas$/, (_, body) => forge.ideas(body ?? {})],
    // 穿书: what the books picked come to at each detail, before there is a draft (forge/crossbook.mjs).
    ['POST', /^\/api\/forge\/crossbook$/, (_, body) => forge.crossbookEstimate(body ?? {})],
    // Material for a card (forge/references.mjs): read for the page before there is a draft, or kept on the draft.
    ['POST', /^\/api\/forge\/references$/, (_, body) => forge.readReference(body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/references$/, ([id], body) => forge.addReference(id, body ?? {})],
    ['GET', /^\/api\/forge\/([\w-]+)\/references\/([\w-]+)$/, ([id, reference]) => forge.referenceText(id, reference)],
    ['PUT', /^\/api\/forge\/([\w-]+)\/references\/([\w-]+)$/, ([id, reference], body) => forge.setReferenceMode(id, reference, body ?? {})],
    ['DELETE', /^\/api\/forge\/([\w-]+)\/references\/([\w-]+)$/, ([id, reference]) => forge.dropReference(id, reference)],
    ['GET', /^\/api\/forge\/([\w-]+)$/, ([id]) => forge.get(id)],
    ['PUT', /^\/api\/forge\/([\w-]+)$/, ([id], body) => forge.update(id, body ?? {})],
    ['DELETE', /^\/api\/forge\/([\w-]+)$/, ([id]) => forge.remove(id)],
    ['POST', /^\/api\/forge\/([\w-]+)\/say$/, ([id], body) => forge.say(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/retry$/, ([id], body) => forge.retry(id, body ?? {})],
    ['GET', /^\/api\/forge\/([\w-]+)\/retry$/, ([id], _, url) => forge.retryEstimate(id, { model: String(url.searchParams.get('model') ?? '') })],
    ['POST', /^\/api\/forge\/([\w-]+)\/undo$/, ([id]) => forge.undo(id)],
    ['POST', /^\/api\/forge\/([\w-]+)\/plan$/, ([id], body) => forge.plan(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/revise$/, ([id], body) => forge.revise(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/sim$/, ([id], body) => forge.writeSim(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/write$/, ([id], body) => forge.write(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/rewrite$/, ([id], body) => forge.rewrite(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/preview$/, ([id], body) => forge.preview(id, body ?? {})],
    ['PUT', /^\/api\/forge\/([\w-]+)\/card$/, ([id], body) => forge.editCard(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/avatar$/, ([id], body) => forge.drawAvatar(id, body ?? {})],
    ['PUT', /^\/api\/forge\/([\w-]+)\/avatar$/, ([id], body) => forge.uploadAvatar(id, body ?? {})],
    // 抽图历史: a draft's old avatars (GET …/history/:file is the picture).
    ['POST', /^\/api\/forge\/([\w-]+)\/history\/([\w.-]+)\/use$/, ([id, file]) => forge.useKeptAvatar(id, file)],
    ['DELETE', /^\/api\/forge\/([\w-]+)\/history\/([\w.-]+)$/, ([id, file]) => forge.dropKeptAvatar(id, file)],
    ['POST', /^\/api\/forge\/([\w-]+)\/save$/, async ([id], body) => {
      const result = await forge.saveCard(id, body ?? {})
      // 高级选项 → 剧本: the guide writes the card one in the background (plot-draft.mjs, kind whole), into the card once
      // done; not for a card that already has one.
      if (result.card && result.draft?.options?.plot && !result.draft?.plots?.length) {
        const card = await store.getCard(result.card.id).catch(() => null)
        if (card && !card.plots?.length) {
          const idea = result.draft.rounds?.[0]?.user?.text ?? ''
          result.plotWriting = await plotDraft.ask(`card-${card.id}`, { kind: 'whole', auto: true, text: idea }, { model: result.draft.model || await workModel(store) }).then(() => true, () => false)
        }
      }
      return result
    }],
    ['POST', /^\/api\/forge\/([\w-]+)\/stop$/, ([id]) => forge.stop(id)],
    // 定制外观 in the plan's status bar: a look a model writes, a draft beside the draft till it is put on (PUT /api/forge/:id look).
    ['GET', /^\/api\/forge\/([\w-]+)\/skin$/, ([id]) => forge.skinGet(id)],
    ['POST', /^\/api\/forge\/([\w-]+)\/skin$/, ([id], body) => forge.skinAsk(id, body ?? {})],
    ['POST', /^\/api\/forge\/([\w-]+)\/skin\/stop$/, ([id]) => forge.skinStop(id)],
    ['DELETE', /^\/api\/forge\/([\w-]+)\/skin$/, ([id]) => forge.skinDrop(id)],
    // 让向导写剧本、改剧本 (plot-draft.mjs): `key` is card-<id> (the card's plots) or chat-<id> (a chat's copy); the page
    // reads it again while `job` is there, and takes what it wants of the result itself.
    ['GET', /^\/api\/plot-drafts\/((?:card|chat|forge)-[\w-]+)$/, ([key], _, url) => plotDraft.view(key, { chatId: String(url.searchParams.get('chat') ?? '') })],
    ['POST', /^\/api\/plot-drafts\/((?:card|chat|forge)-[\w-]+)$/, ([key], body) => plotDraft.ask(key, body ?? {})],
    ['POST', /^\/api\/plot-drafts\/((?:card|chat|forge)-[\w-]+)\/stop$/, ([key]) => plotDraft.stop(key)],
    ['DELETE', /^\/api\/plot-drafts\/((?:card|chat|forge)-[\w-]+)$/, ([key]) => plotDraft.clear(key)],
    // 创作角色卡 → 剧本: the plots of the card being made (forge/index.mjs), saved with it.
    ['GET', /^\/api\/forge\/([\w-]+)\/plots$/, ([id]) => forge.plots(id)],
    ['PUT', /^\/api\/forge\/([\w-]+)\/plots$/, ([id], body) => forge.savePlots(id, body ?? {})],
  ]
}
