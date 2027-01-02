// @ts-check
// What a card is played by: 游戏规则, 模拟经营, music, saves, 剧本, its scripts' permissions, and the preset, 你的角色, 文风 and regex it starts with.
import { cleanPlots } from '../../web/shared/plot.js'
import { BASIC_ID, VN_ID } from '../basic.mjs'
import { laterCode } from '../card-scripts.mjs'
import { cardRaw, cardSummary } from '../cards.mjs'
import { childrenOf, rollbackTo, selectNode } from '../chats.mjs'
import { msg } from '../i18n.mjs'
import { readEndings } from '../plot-endings.mjs'
import { readSimEndings } from '../sim-endings.mjs'
import { httpError } from '../store.mjs'

export function cardPlayRoutes({ views, rulebooks, simbooks, store, engine, music, saves, novelVn, notice, chatView, regex, picks, media, scenes, oneAtATime, pageScripts, KIND_OF }) {
  return [
    // 游戏规则 (game.mjs): a card's rule book.
    ['GET', /^\/api\/cards\/([\w-]+)\/game$/, ([id]) => views.game(id)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/game$/, ([id], body) => rulebooks.change(id, body)],
    // 模拟经营 (sim.mjs): a card's book as it is kept. Who can be posted and which variables are bound are read from
    // the card and the story each time, by the page and by a turn alike (web/shared/sim/engine.js resolveSimBook),
    // so neither is in what is sent here or saved back.
    ['GET', /^\/api\/cards\/([\w-]+)\/sim$/, ([id]) => simbooks.read(id)],
    // 结局图鉴: the endings the card's venue has come to, on this device.
    ['GET', /^\/api\/cards\/([\w-]+)\/sim\/endings$/, async ([id]) => {
      await store.getCard(id)
      return readSimEndings(store, id)
    }],
    ['PUT', /^\/api\/cards\/([\w-]+)\/sim$/, ([id], body) => simbooks.change(id, body)],
    ['POST', /^\/api\/cards\/([\w-]+)\/sim\/suggest$/, ([id], body) => engine.suggestSim(id, typeof body?.chatId === 'string' ? body.chatId : '', { batch: body?.batch, book: body?.book, note: body?.note })],
    // 辅助模型配置: a proposal the rule window shows; taking it is a PUT like any other.
    ['POST', /^\/api\/cards\/([\w-]+)\/game\/suggest$/, ([id], body) => engine.suggestRules(id, typeof body?.chatId === 'string' ? body.chatId : '')],
    // 背景音乐 (music.mjs): the player's own tracks, those for every card and a card's own (its list says both).
    ['GET', /^\/api\/music$/, () => music.listShared()],
    ['POST', /^\/api\/music$/, (_, body) => music.addShared(body ?? {})],
    ['PUT', /^\/api\/music\/([\w-]+)$/, ([trackId], body) => music.updateShared(trackId, body ?? {})],
    ['DELETE', /^\/api\/music\/([\w-]+)$/, ([trackId]) => music.removeShared(trackId)],
    ['GET', /^\/api\/cards\/([\w-]+)\/music$/, ([id]) => music.list(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/music$/, ([id], body) => music.add(id, body ?? {})],
    ['PUT', /^\/api\/cards\/([\w-]+)\/music\/([\w-]+)$/, ([id, trackId], body) => music.update(id, trackId, body ?? {})],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/music\/([\w-]+)$/, ([id, trackId]) => music.remove(id, trackId)],
    // 存档 (saves.mjs): a card's save slots for the visual novel mode.
    ['GET', /^\/api\/cards\/([\w-]+)\/saves$/, ([id]) => saves.list(id)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/saves\/slot\/(\w+)$/, ([id, slot], body) => saves.put(id, slot, body)],
    ['POST', /^\/api\/cards\/([\w-]+)\/saves\/auto$/, ([id], body) => saves.auto(id, body)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/saves\/([\w-]+)\/note$/, ([id, saveId], body) => saves.setNote(id, saveId, body?.note)],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/saves\/([\w-]+)$/, ([id, saveId]) => saves.remove(id, saveId)],
    // Loading shows the saved reply: later turns are rolled back (kept as a branch), as 回滚 does.
    ['POST', /^\/api\/cards\/([\w-]+)\/saves\/([\w-]+)\/load$/, async ([id, saveId]) => {
      const save = await saves.get(id, saveId)
      // A book's: its chapter opened, as from 目录. Rolled back, the book's place would stay at a chapter off the path.
      const book = await store.getChat(save.chatId).catch(() => null)
      const chapter = book?.book ? book.nodes[save.nodeId]?.chapter : null
      if (chapter != null) {
        await novelVn.open(id, chapter, { mark: false, plain: null })
        const opened = await store.getChat(save.chatId)
        notice(opened, 'reload')
        return { save, chat: chatView(opened) }
      }
      return store.withChat(save.chatId, async () => {
        if (engine.isRunning(save.chatId)) throw httpError(409, msg`正在生成，先停止`)
        const chat = await store.getChat(save.chatId).catch(() => null)
        if (!chat?.nodes[save.nodeId]) throw httpError(404, msg`这个存档的那一轮已经删掉了`)
        if (childrenOf(chat, save.nodeId).length) rollbackTo(chat, save.nodeId)
        else selectNode(chat, save.nodeId)
        const saved = await store.saveChat(chat)
        notice(saved, 'reload')
        return { save, chat: chatView(saved) }
      })
    }],
    ['PUT', /^\/api\/cards\/([\w-]+)\/regex$/, ([id], body) => store.withItem(`card:${id}`, () => regex.saveCardScripts(id, pageScripts(body?.scripts)))],
    ['PUT', /^\/api\/(personas|styles)\/([\w-]+)\/cards$/, ([kinds, id], body) => picks.setCards(KIND_OF[kinds], id, body?.ids)],
    // 这张卡的新对话用哪个预设: { presetId } ('basic', 'vn' or a preset's id; '' for the default for new chats again).
    // Chats already begun keep theirs. → { cardPresets }
    ['PUT', /^\/api\/cards\/([\w-]+)\/preset$/, async ([id], body) => {
      const card = await store.getCard(id)
      const presetId = typeof body?.presetId === 'string' ? body.presetId : ''
      if (presetId && presetId !== BASIC_ID && presetId !== VN_ID) await store.getPreset(presetId)
      const settings = await store.updateSettings(current => {
        const { [card.id]: _was, ...rest } = current.cardPresets
        return { cardPresets: presetId ? { ...rest, [card.id]: presetId } : rest }
      })
      return { cardPresets: settings.cardPresets }
    }],
    ['PUT', /^\/api\/cards\/([\w-]+)\/picks$/, ([id], body) => picks.setCardPicks(id, body ?? {})],
    ['GET', /^\/api\/cards\/([\w-]+)\/media$/, ([id]) => media.cardMediaView(id)],
    // What the player lets the card's scripts on the server do (检查这张卡): { model }.
    ['GET', /^\/api\/cards\/([\w-]+)\/script-permissions$/, async ([id]) => engine.cardScripts.permissions((await store.getCard(id)).id)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/script-permissions$/, async ([id], body) => engine.cardScripts.permit((await store.getCard(id)).id, { model: body?.model === true })],
    // 脚本按钮: the card's scripts with buttons of their own (card-scripts.mjs buttonsOf). ?later=1: the code of the ones
    // that wait for their button is asked for when it is pressed, by the script's name there.
    ['GET', /^\/api\/cards\/([\w-]+)\/script-buttons$/, async ([id], _, url) => {
      const list = await engine.cardScripts.buttonsOf(await store.getCard(id))
      return url.searchParams.get('later') === '1' ? laterCode(list) : list
    }],
    ['GET', /^\/api\/cards\/([\w-]+)\/script-code$/, async ([id], _, url) => {
      const { page } = await engine.cardScripts.buttonsOf(await store.getCard(id))
      const script = page.find((/** @type {{ name: string }} */ one) => one.name === url.searchParams.get('name'))
      if (!script) throw httpError(404, msg`这张卡没有这段脚本了，请重新打开对话`)
      return { content: script.content, onDemand: script.onDemand ?? '' }
    }],
    // The card's extensions as SillyTavern keeps them (characters[i].data.extensions), read from the picture it came in
    // (the card kept here has only what the app uses): for its page scripts that keep their data there (一箫一剑平生意's
    // fp_card, its whole program). Asked only by a card's script window whose code reads them (card-scripts.js).
    ['GET', /^\/api\/cards\/([\w-]+)\/extensions$/, async ([id]) => {
      const card = await store.getCard(id)
      const raw = await cardRaw(store, card)
      const extensions = (raw?.data ?? raw)?.extensions
      return extensions && typeof extensions === 'object' && !Array.isArray(extensions) ? extensions : {}
    }],
    // The card's own event names its scripts on the server listen for (card-scripts.mjs): a frame's are sent on.
    // ?presetId: the chat's preset's scripts too.
    ['GET', /^\/api\/cards\/([\w-]+)\/script-events$/, async ([id], _, url) => ({ events: await engine.cardScripts.ownEvents(await store.getCard(id), { presetId: url.searchParams.get('presetId') ?? '' }) })],
    ['PUT', /^\/api\/cards\/([\w-]+)\/media$/, async ([id], body) => {
      const view = await media.saveCardMedia(id, body)
      await scenes.dropGoneOutfits(id)
      return view
    }],
    // 脚本 (the card's ⋯, plans/19 第八节 2): off, none of the card's code runs (its scripts here and on the page, its
    // HTML is shown as text); on again. A card the workshop marked malicious goes on only with `confirm`.
    ['PUT', /^\/api\/cards\/([\w-]+)\/scripts$/, ([id], body) => store.withItem(`card:${id}`, async () => {
      const card = await store.getCard(id)
      const on = body?.on === true
      if (on && card.scriptsLock && body?.confirm !== true) throw httpError(409, msg`这张卡被工坊标为恶意内容，确定要打开脚本吗`)
      card.scriptsOff = !on
      if (on) delete card.scriptsLock
      await store.saveCard(card)
      return cardSummary(card)
    })],
    // 剧本 (plans/22, web/shared/plot.js): a card's plots, and a chat's copy of one (plot.mjs): put on, taken off, the
    // player's own changes to where the story is (sent with the next turn), its copy edited.
    ['GET', /^\/api\/cards\/([\w-]+)\/plots$/, async ([id]) => {
      const card = await store.getCard(id)
      return { plots: card.plots ?? [], defaultPlot: card.defaultPlot ?? '', endings: await readEndings(store, id) }
    }],
    ['PUT', /^\/api\/cards\/([\w-]+)\/plots$/, ([id], body) => oneAtATime(`plots:${id}`, async () => {
      const card = await store.getCard(id)
      const now = new Date().toISOString()
      const before = new Map((card.plots ?? []).map(plot => [plot.id, plot]))
      card.plots = cleanPlots(body?.plots).map(plot => (JSON.stringify(before.get(plot.id)) === JSON.stringify(plot) ? plot : { ...plot, updatedAt: now }))
      card.defaultPlot = card.plots.some(plot => plot.id === body?.defaultPlot) ? body.defaultPlot : ''
      await store.saveCard(card)
      return { plots: card.plots, defaultPlot: card.defaultPlot, endings: await readEndings(store, id) }
    })],
  ]
}
