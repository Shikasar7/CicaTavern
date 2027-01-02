// @ts-check
// Chats: the list, a chat's floors and what is changed on them, its variables, books and regex, 长期记忆, pictures and voices. A turn itself is streamed (http.mjs streamTurn).
import { DIRECT_CARD } from '../../web/shared/basic.js'
import { cleanHideKeep } from '../../web/shared/hide-floors.js'
import { cleanAvatar } from '../../web/shared/personas.js'
import { pluginRunnable } from '../../web/shared/plugin-state.js'
import { TAVERN_EVENTS } from '../../web/shared/th-api.js'
import { patchVars } from '../../web/shared/vars.js'
import { artStyleView, changeArtStyle } from '../art-styles.mjs'
import { BASIC_ID } from '../basic.mjs'
import { blockSent } from '../blockwords.mjs'
import { chatPictureFiles, setPictureOff } from '../chat-pictures.mjs'
import { activePath, booksForCard, chatRegexes, chatSummary, createChat, deleteMessage, dropCompaction, exportSillyTavern, exportStory, forkChat, hideRound, importSillyTavern, importStory, loreBehind, memoryView, notePluginWrite, presetFor, rebuildPrompt, restoreFolded, rollbackTo, saveMemory, selectNode, switchOpening, switchPicks } from '../chats.mjs'
import { dropImage, dropOldImage, oldImageFiles, pickImage, redrawImage } from '../draw-history.mjs'
import { bindChatBook, bookByName, chatBookFor, chatBooks, createChatBook, fieldChange, setFrameVars, thEntry, withChatChanges, writeChatBook } from '../frames.mjs'
import { anchorOf, changeGuide } from '../guide-text.mjs'
import { msg } from '../i18n.mjs'
import { injectPrompts, uninjectPrompts, waitingActs } from '../injections.mjs'
import { DECLARED_MAX, declaredKey, declaredMacro, MACRO_POLICY } from '../macros.mjs'
import { memoryWorldFile } from '../memory.mjs'
import { changePlot, chatPlot, refreshPlot } from '../plot.mjs'
import { builtinToRead, thPresetWhole } from '../preset-scripts.mjs'
import { CHAT_THINKING } from '../providers.mjs'
import { WARDROBE_MAX } from '../roster.mjs'
import { stPreset } from '../st-library.mjs'
import { httpError } from '../store.mjs'
import { importChatPackage, reattachChat } from '../transfer.mjs'
import { grantsNow, transportGrants } from '../transport-grants.mjs'
import { changeWear, wearView } from '../wear.mjs'

export function chatRoutes({
  chatView, asAsked, engine, store, rulebooks, media, artStyles, prompts, gallery, cardCgs, forge, writersOf, guide, plotDraft, tools,
  afterMessages, notice, tellPages, apiPlugin, putState, frameInfoOf, pageAsks, library, shownRegex, macroRulesOf, plugins, views, tidyState,
  stockName, regexShown, modelRef, turnMarks,
}) {
  function noteShown(chatId, preset, list) {
    const base = JSON.stringify([preset.id, preset.regexScripts])
    const known = regexShown.get(chatId)
    const lists = known?.base === base ? known.lists : []
    regexShown.delete(chatId)
    regexShown.set(chatId, { base, lists: [...lists.filter(one => JSON.stringify(one) !== JSON.stringify(list)), list].slice(-6) })
    if (regexShown.size > 20) regexShown.delete(regexShown.keys().next().value)
  }

  /**
   * The presets as a chat's scripts see them (Tavern Helper's preset functions): the one in use whole, the others by
   * name; and the chat's regex as getTavernRegexes hands them over, at once ({ global, preset, character }).
   */
  async function thPresetInfo(chat) {
    const [list, regexes] = await Promise.all([store.listPresets(), chatRegexes(store, chat)])
    const own = list.find(p => p.id === chat.presetId)
    const loaded = own ? own.name : stockName(chat)
    const regex = Object.fromEntries(['global', 'preset', 'character'].map(type => [type, regexes.get({ type })]))
    const preset = await presetFor(store, chat.presetId ?? BASIC_ID) ?? await presetFor(store, BASIC_ID)
    const read = preset.builtin ? builtinToRead(preset, (await store.getSettings()).language) : preset
    const scripts = preset.builtin ? [] : await store.getPresetScripts(preset.id)
    const inUse = thPresetWhole(read, scripts)
    inUse.extensions.regex_scripts = regex.preset
    if (own) noteShown(chat.id, own, regex.preset)
    // The same as SillyTavern's preset file; the entries' texts and the scripts, which can be megabytes, are in `inUse`
    // (web/compat.js stInUse puts them in).
    const st = stPreset(read, scripts)
    for (const prompt of st.prompts) delete prompt.content
    if (st.extensions.tavern_helper) st.extensions.tavern_helper = null
    return { names: list.map(p => p.name), loaded, inUse, st, editable: Boolean(own), regexes: regex }
  }

  /** The 记忆簿 window's view: the book, the 长期记忆 settings, a tidy under way. */
  async function memoryReply(id, chat) {
    const settings = await store.getSettings()
    return { ...memoryView(chat), settings: settings.memory, ...tidyState(id) }
  }

  /** 换画风: the chat's styles at its newest message, for those of its cast with a 立绘 (art-styles.mjs artStyleView). */
  async function artStyleOfChat(chat) {
    const [art, card, drawn] = await Promise.all([artStyles.read(chat.cardId), store.getCard(chat.cardId), views.sprites(chat.cardId).catch(() => ({}))])
    const listed = new Set(Object.keys(drawn.sprites ?? {}))
    return artStyleView(activePath(chat), art, media.cardMediaOf(card).roster, { listed, userName: chat.names?.user ?? '' })
  }

  /**
   * A card frame reads or writes one of its chat's books (Tavern Helper getWorldbook / replaceWorldbook,
   * /setentryfield) or makes one (createWorldbook). Writes are the chat's own changes; one reaching the
   * frozen prefix rebuilds it.
   * @param body - { action: 'get' | 'replace' | 'field' | 'create' | 'bind' | 'chat', name, entries?, uid?, field?, value? }
   */
  async function frameBook(chatId, body) {
    const chat = await store.getChat(chatId)
    const [card, settings] = await Promise.all([store.getCard(chat.cardId), store.getSettings()])
    const books = [...await booksForCard(store, card, settings), ...chatBooks(chat)]
    if (body.action === 'create') {
      if (engine.isRunning(chatId)) throw httpError(409, msg`正在生成，先停止`)
      const created = createChatBook(chat, body.name, books)
      if (created) await store.saveChat(chat)
      return { created, updatedAt: chat.updatedAt }
    }
    // getOrCreateChatWorldbook: the chat's own book, made and bound when it has none. Reading which it is may be done
    // while a reply is written; making one may not, as above.
    if (body.action === 'chat') {
      const trial = chatBookFor(structuredClone(chat), body.name, books)
      if (trial.created && engine.isRunning(chatId)) throw httpError(409, msg`正在生成，先停止`)
      const before = chat.boundBook
      const { name, created } = chatBookFor(chat, body.name, books)
      if (created || chat.boundBook !== before) await store.saveChat(chat)
      return { name, created, updatedAt: chat.updatedAt }
    }
    // setChatLorebook(null): the chat has no book of its own any more (one the card made stays, and is still read).
    if (body.action === 'bind' && body.name === null) {
      if (bindChatBook(chat, null)) await store.saveChat(chat)
      return { bound: '', updatedAt: chat.updatedAt }
    }
    // A book of the library the chat does not use is read by name too, as Tavern Helper reads any imported book (诡秘之主
    // reads its companion books so); it stays out of the prompt, and what the card writes to it is this chat's.
    const wanted = String(body.name ?? '').trim()
    const base = bookByName(books, body.name, card) ?? (wanted && body.action !== 'bind' ? (await store.listBooks()).find(book => book.name === wanted) ?? null : null)
    if (!base) throw httpError(404, msg`这个对话没有用名为「${String(body.name ?? '')}」的世界书`)
    // Tavern Helper's rebindChatWorldbook: a card that makes one of the books this chat reads its chat book. In
    // SillyTavern a chat book that is also the character's is read once, so nothing in the prompt changes; the name
    // is kept for getChatWorldbookName, so the card finds it bound when it looks again (诡秘之主 binds at each start).
    if (body.action === 'bind') {
      if (bindChatBook(chat, base)) await store.saveChat(chat)
      return { bound: base.name, updatedAt: chat.updatedAt }
    }
    const [current] = withChatChanges([base], chat)
    if (body.action === 'get') return { entries: current.entries.map(thEntry) }
    if (engine.isRunning(chatId)) throw httpError(409, msg`正在生成，先停止`)
    let entries = body.entries
    if (body.action === 'field') {
      const list = current.entries.map(thEntry)
      const at = list.findIndex(e => e.uid === Number(body.uid))
      if (at < 0) throw httpError(404, msg`世界书「${base.name}」里没有 uid 为 ${String(body.uid)} 的条目`)
      list[at] = { ...list[at], ...fieldChange(body.field, body.value), strategy: { ...list[at].strategy, ...(fieldChange(body.field, body.value).strategy ?? {}) } }
      entries = list
    } else if (body.action !== 'replace') throw httpError(400, msg`不认识的世界书操作`)
    const written = writeChatBook(chat, base, entries)
    if (written.prefix) await rebuildPrompt(store, chat)
    await store.saveChat(chat)
    // The save's time too, as frame-vars gives it: the page that wrote keeps its copy of the chat current and does not
    // take its own save for a change made elsewhere, drawing the chat again and restarting the frame that wrote (an
    // opening page that writes the player into the book, then goes on to its next screen).
    return { ...written, updatedAt: chat.updatedAt }
  }

  return [
    // 按角色定开局: a chat's player read from who they are, rolled again, or back to the card's own opening.
    ['POST', /^\/api\/chats\/([\w-]+)\/game\/start$/, async ([id], body) => chatView(await asAsked(body?.auto !== true, () => engine.setStart(id, String(body?.action ?? ''))))],
    // 敌人图鉴 (game.mjs): what the helper says of foes (the page asks as they are met, nobody clicked), and a picture of
    // one by hand; drawing one is a slow call below.
    ['POST', /^\/api\/chats\/([\w-]+)\/game\/foes$/, async ([id], body) => {
      const names = (Array.isArray(body?.names) ? body.names : []).filter(name => typeof name === 'string' && name.trim()).map(name => name.trim().slice(0, 40)).slice(0, 8)
      const { cardId } = await store.getChat(id)
      return names.length ? rulebooks.learnFoes(cardId, await asAsked(false, () => engine.describeFoes(id, names))) : rulebooks.read(cardId)
    }],
    // What the story's things do, asked once by the page as the bag opens and kept in the rule book; what the player set stays.
    ['POST', /^\/api\/chats\/([\w-]+)\/game\/things$/, async ([id], body) => {
      const things = (Array.isArray(body?.things) ? body.things : []).slice(0, 40)
        .filter(thing => typeof thing?.name === 'string' && thing.name.trim())
        .map(thing => ({ name: thing.name.trim().slice(0, 40), note: String(thing.note ?? '').slice(0, 120) }))
      const { cardId } = await store.getChat(id)
      const { tame } = await rulebooks.read(cardId)
      const sorted = things.length ? await asAsked(false, () => engine.sortThings(id, things, { tame: tame === true })) : {}
      return rulebooks.change(cardId, { items: { ...sorted, ...(await rulebooks.read(cardId)).items } })
    }],
    // 换衣服: who wears what at the newest message, and the player's own change there (wear.mjs). ?all=1: the whole cast.
    ['GET', /^\/api\/chats\/([\w-]+)\/wear$/, async ([id], _, url) => {
      const chat = await store.getChat(id)
      const card = await store.getCard(chat.cardId)
      return { people: wearView(chat, activePath(chat), media.cardMediaOf(card).roster, { all: url.searchParams.get('all') === '1' }) }
    }],
    ['PUT', /^\/api\/chats\/([\w-]+)\/wear$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const { roster } = media.cardMediaOf(await store.getCard(chat.cardId))
      const path = activePath(chat)
      if (!changeWear(chat, path.at(-1), roster, body?.wear)) throw httpError(400, msg`没选要换的衣服`)
      const saved = await store.saveChat(chat)
      return { people: wearView(saved, activePath(saved), roster), chat: { ...chatView(saved), running: engine.isRunning(id) } }
    })],
    // 换画风 (plans/37, art-styles.mjs): the card's styles at the newest message, and the player's own choice there.
    ['GET', /^\/api\/chats\/([\w-]+)\/art-style$/, async ([id]) => {
      const chat = await store.getChat(id)
      return artStyleOfChat(chat)
    }],
    ['PUT', /^\/api\/chats\/([\w-]+)\/art-style$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const art = await artStyles.read(chat.cardId)
      const { roster } = media.cardMediaOf(await store.getCard(chat.cardId))
      if (!changeArtStyle(activePath(chat).at(-1), art, roster, body)) throw httpError(400, msg`没选要换的画风`)
      const saved = await store.saveChat(chat)
      return { ...(await artStyleOfChat(saved)), chat: { ...chatView(saved), running: engine.isRunning(id) } }
    })],
    // 收进衣柜: an outfit of this chat's alone kept in the card's 名册.
    ['POST', /^\/api\/chats\/([\w-]+)\/wear\/keep$/, async ([id], body) => {
      const chat = await store.getChat(id)
      const card = await store.getCard(chat.cardId)
      const { roster } = media.cardMediaOf(card)
      const entry = roster.find(item => item.id === body?.id)
      const temp = entry && chat.wardrobe?.[entry.id]?.find(item => item.name === body?.name)
      if (!temp) throw httpError(404, msg`没有这套衣服`)
      if ((entry.wardrobe?.length ?? 0) >= WARDROBE_MAX) throw httpError(400, msg`${entry.name} 的衣柜满了（除平时外最多 ${WARDROBE_MAX} 套）`)
      await media.saveCardMedia(chat.cardId, { ...card.media, roster: roster.map(item => (item.id === entry.id ? { ...item, wardrobe: [...(item.wardrobe ?? []), { name: temp.name, tags: temp.tags }] } : item)) })
      return { people: wearView(chat, activePath(chat), media.cardMediaOf(await store.getCard(chat.cardId)).roster) }
    }],
    ['DELETE', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/image$/, ([id, nodeId], _, url) => store.withChat(id, async () => {
      const file = String(url.searchParams.get('file') ?? '')
      const chat = await store.getChat(id)
      const node = chat.nodes[nodeId]
      if (!node?.media?.images) throw httpError(404, msg`没有这张图`)
      // `old`: one of its old pictures (抽图历史); without it, the picture and all of them.
      const old = url.searchParams.get('old')
      const result = old ? dropOldImage(node.media.images, file, old) : dropImage(node.media.images, file)
      if (!result) throw httpError(404, msg`这张旧图已经不在了`)
      node.media.images = result.images
      for (const gone of result.dropped) {
        await media.removeImage(id, gone.file)
        await prompts.forgetPicture(id, gone.file).catch(() => {})
      }
      return chatView(await store.saveChat(chat))
    })],
    // 选图: a picture from 图库 (`gallery`: its id) or the player's own (`image`: a data URL) as the reply's picture,
    // added, or (`replace`) in that picture's place, which becomes one of its old ones as when it is drawn again.
    ['POST', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/image\/put$/, async ([id, nodeId], body) => {
      let buffer = null
      let prompt = ''
      if (typeof body?.gallery === 'string' && body.gallery) {
        const item = (await gallery.list()).items.find(entry => entry.id === body.gallery)
        // A card's video CG (动态 CG) is in 图库 too, but a reply's picture is a picture.
        if (item && /\.(mp4|webm)$/i.test(item.id)) throw httpError(400, msg`配图要是 PNG、JPG 或 WebP`)
        buffer = item ? await gallery.read(item.id) : null
        if (!buffer) throw httpError(404, msg`这张图已经不在了`)
        prompt = item.kind === 'reply' ? item.prompt : ''
      } else {
        const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body?.image ?? ''))
        if (!match) throw httpError(400, msg`配图要是 PNG、JPG 或 WebP`)
        buffer = Buffer.from(match[1], 'base64')
      }
      const chat = await store.getChat(id)
      if (chat.nodes[nodeId]?.role !== 'assistant') throw httpError(404, msg`这条叙述不存在`)
      const image = await media.putImage(chat, buffer, { prompt, source: body?.gallery ? 'gallery' : 'upload' })
      const replace = typeof body?.replace === 'string' ? body.replace : ''
      const keep = replace ? (await media.settings()).drawHistory : 0
      let dropped = []
      const saved = await store.withChat(id, async () => {
        const fresh = await store.getChat(id)
        const target = fresh.nodes[nodeId]
        if (!target) throw httpError(404, msg`这条叙述已经不在了`)
        const redrawn = replace ? redrawImage(target.media?.images, replace, image, keep) : null
        dropped = redrawn?.dropped ?? []
        target.media = { ...(target.media ?? {}), images: redrawn?.images ?? [...(target.media?.images ?? []), image] }
        return store.saveChat(fresh)
      })
      for (const gone of dropped) {
        await media.removeImage(id, gone.file).catch(() => {})
        await prompts.forgetPicture(id, gone.file).catch(() => {})
      }
      return { image, chat: { ...chatView(saved), running: engine.isRunning(id) } }
    }],
    // 存为 CG: a reply's picture copied into the card's CG, a group it has or a new one (card-cgs.mjs keep).
    ['POST', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/image\/cg$/, async ([id, nodeId], body) => {
      const chat = await store.getChat(id)
      if (chat.cardId === DIRECT_CARD) throw httpError(400, msg`直连对话没有角色卡，存不了 CG`)
      const file = String(body?.file ?? '')
      if (!chat.nodes[nodeId]?.media?.images?.some(image => image.file === file)) throw httpError(404, msg`没有这张图`)
      const buffer = await media.readImage(id, file).catch(() => null)
      if (!buffer) throw httpError(404, msg`没有这张图`)
      return cardCgs.keep(chat.cardId, buffer, { groupId: String(body?.groupId ?? ''), name: body?.name, note: body?.note })
    }],
    // 抽图历史: one of a picture's old ones shown again in its place; the one shown now becomes an old one.
    ['POST', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/image\/use$/, ([id, nodeId], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const node = chat.nodes[nodeId]
      const images = pickImage(node?.media?.images, String(body?.file ?? ''), String(body?.old ?? ''))
      if (!images) throw httpError(404, msg`这张旧图已经不在了`)
      node.media.images = images
      return chatView(await store.saveChat(chat))
    })],

    // A 试玩体检's chat is the window's, and goes when it ends, or here when the app did not live through it.
    ['GET', /^\/api\/chats$/, async (_, __, url) => {
      const heads = await store.chatHeads(url.searchParams.get('cardId'), chatSummary)
      for (const head of heads) if (head.trial && !forge.trialRunning(head.cardId)) await store.deleteChat(head.id).catch(() => {})
      return heads.filter(head => !head.trial).map(head => head.summary)
    }],
    ['POST', /^\/api\/chats$/, async (_, body) => chatView(await createChat(store, String(body.cardId), Number(body.greetingIndex) || 0, { plotId: typeof body.plotId === 'string' ? body.plotId : '' }))],
    // A card's welcome page switching the first message to another of its openings (before the first turn), or to
    // one it wrote itself (`text`: an opening it had the model write).
    ['POST', /^\/api\/chats\/([\w-]+)\/opening$/, ([id], body) => {
      // The first turn being written answers the opening it was sent with.
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const text = typeof body?.text === 'string' ? body.text : undefined
      return store.withChat(id, async () => {
        const chat = await switchOpening(store, await store.getChat(id), Number(body?.index), text)
        // An opening a plugin's frame wrote: kept on it (专门复核 W1).
        const by = text !== undefined ? await writersOf(body?.by) : null
        const opening = by ? activePath(chat).find(node => node.role === 'assistant') : null
        if (opening) {
          notePluginWrite(chat, by, opening.id)
          return chatView(await store.saveChat(chat))
        }
        return chatView(chat)
      })
    }],
    ['PUT', /^\/api\/chats\/([\w-]+)$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      if (typeof body.title === 'string' && body.title.trim()) chat.title = body.title.trim().slice(0, 80)
      // A chat's own model; empty follows the global default. Caches are per model,
      // so switching costs one full cache write on the next turn.
      if (body.model !== undefined) chat.model = body.model ? modelRef(body.model) : null
      // 联网: the provider searches the web for this chat's turns when the model asks (models that can).
      if (body.webSearch !== undefined) chat.webSearch = Boolean(body.webSearch)
      // 应用帮助 (直连对话): the assistant answers about the app from its help docs and source (help.mjs).
      if (body.appHelp !== undefined) chat.appHelp = Boolean(body.appHelp)
      // 群聊显示 (plans/27): how the chat shows its replies, kept with it.
      if (body.group !== undefined) chat.group = body.group ? { on: true } : null
      // 我的头像 for this chat alone; '' follows its persona's. Only how it shows.
      if (body.avatar !== undefined) chat.avatar = cleanAvatar(body.avatar) || null
      // Its own 思考 for its replies (providers.mjs chatReasoning); empty follows the provider and the settings.
      if (body.thinking !== undefined) chat.thinking = CHAT_THINKING.includes(body.thinking) ? body.thinking : null
      return { ...chatView(await store.saveChat(chat)), running: engine.isRunning(id) }
    })],
    ['DELETE', /^\/api\/chats\/([\w-]+)$/, async ([id]) => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      await store.deleteChat(id)
      await guide.drop(id).catch(() => {})
      await plotDraft.clear(`chat-${id}`).catch(() => {})
      await tools.dropChat(id).catch(() => {})
      await prompts.adoptChat(id).catch(() => {})
      await media.removeChatMedia(id)
      return { ok: true }
    }],
    ['POST', /^\/api\/chats\/([\w-]+)\/select$/, ([id], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      selectNode(chat, String(body.nodeId))
      await afterMessages(chat, TAVERN_EVENTS.MESSAGE_SWIPED, String(body.nodeId))
      const saved = await store.saveChat(chat)
      notice(saved, 'reload')
      return chatView(saved)
    })],
    // Rollback hides the later turns (kept as a branch); the next message forks
    // the SDK session at that point, so the cache up to there still hits.
    ['POST', /^\/api\/chats\/([\w-]+)\/rollback$/, ([id], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      rollbackTo(chat, String(body.nodeId))
      await afterMessages(chat, TAVERN_EVENTS.MESSAGE_DELETED, String(body.nodeId))
      const saved = await store.saveChat(chat)
      notice(saved, 'reload')
      return chatView(saved)
    })],
    ['PUT', /^\/api\/chats\/([\w-]+)\/plot$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const active = activePath(chat)
      if (body?.action === 'use') {
        if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
        const card = await store.getCard(chat.cardId)
        const plot = card.plots?.find(item => item.id === body.plotId)
        if (!plot) throw httpError(404, msg`这个剧本不在了`)
        chat.plot = chatPlot(plot, { start: body.start, spoiler: plot.source === 'imported' ? 'blind' : 'all' })
      } else if (body?.action === 'refresh') {
        // 换成新版: the card's plot as it is now in place of the chat's copy; the progress follows where it fits.
        if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
        if (!chat.plot?.copy) throw httpError(409, msg`这段对话没有在用剧本`)
        refreshPlot(chat, (await store.getCard(chat.cardId)).plots)
      } else {
        if ((body?.action === 'edit' || body?.action === 'detour') && engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
        // 回到岔路口: the change goes with an earlier reply on the way, the one the next turn is sent from.
        const tip = body?.after ? active.find(node => node.id === body.after && node.role === 'assistant') : active.at(-1)
        if (!tip) throw httpError(400, msg`这条回复不在当前这条路上`)
        changePlot(chat, body, tip)
      }
      return chatView(await store.saveChat(chat))
    })],
    // 剧情向导 (plans/21): the guide's talk (guide.mjs, written in the background: the page reads it again while `job` is
    // there), the model it uses, and the plan the story follows (chat.guide, guide-text.mjs changeGuide).
    ['GET', /^\/api\/chats\/([\w-]+)\/guide$/, ([id]) => guide.view(id)],
    ['POST', /^\/api\/chats\/([\w-]+)\/guide$/, ([id], body) => guide.ask(id, body)],
    ['POST', /^\/api\/chats\/([\w-]+)\/guide\/retry$/, ([id], body) => guide.retry(id, body)],
    ['POST', /^\/api\/chats\/([\w-]+)\/guide\/stop$/, ([id]) => guide.stop(id)],
    ['PUT', /^\/api\/chats\/([\w-]+)\/guide\/model$/, ([id], body) => guide.setModel(id, body.model)],
    ['DELETE', /^\/api\/chats\/([\w-]+)\/guide$/, ([id]) => guide.clear(id)],
    ['PUT', /^\/api\/chats\/([\w-]+)\/guide\/active$/, async ([id], body) => {
      const { chat, note } = await store.withChat(id, async () => {
        const chat = await store.getChat(id)
        const before = chat.guide?.active?.plan?.goal ?? ''
        chat.guide = changeGuide(chat.guide, body, anchorOf(activePath(chat)))
        const pace = { hint: msg`只铺垫`, steady: msg`自然推进`, soon: msg`尽快引爆` }[chat.guide.active?.strength] ?? ''
        const note = body.action === 'adopt' ? msg`开始引导（${pace}）：${chat.guide.active.plan.goal}`
          : body.action === 'done' ? msg`已经演到：${before}`
          : body.action === 'stop' ? msg`停止引导：${before}`
          : ''
        return { chat: await store.saveChat(chat), note }
      })
      if (note) await guide.note(id, note).catch(() => {})
      return { chat: chatView(chat), guide: await guide.view(id) }
    }],
    // 长期记忆（Beta）: the 记忆簿 in force on the chat's active path (chats.mjs memoryView), the player's edits
    // to it, a tidy now (engine.tidyMemory, `force`), stopping one, and the book as a SillyTavern world file.
    ['GET', /^\/api\/chats\/([\w-]+)\/memory$/, async ([id]) => memoryReply(id, await store.getChat(id))],
    ['PUT', /^\/api\/chats\/([\w-]+)\/memory$/, async ([id], body) => {
      const chat = await store.withChat(id, async () => {
        const chat = await store.getChat(id)
        if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
        saveMemory(chat, body)
        return store.saveChat(chat)
      })
      notice(chat, 'memory')
      return memoryReply(id, chat)
    }],
    ['POST', /^\/api\/chats\/([\w-]+)\/memory\/tidy$/, async ([id]) => {
      const chat = await store.getChat(id)
      const reply = activePath(chat).findLast(node => node.role === 'assistant')
      if (!reply || reply.id === 'root') throw httpError(400, msg`还没有可以整理的剧情`)
      if (engine.isTidying(id)) throw httpError(409, msg`正在整理记忆`)
      const wrote = await engine.tidyMemory(id, reply.id, { force: true, onStart: () => tellPages({ kind: 'chat', id }) })
      const error = engine.tidyError(id)
      if (!wrote && error) throw httpError(502, error)
      return { ...(await memoryReply(id, await store.getChat(id))), wrote }
    }],
    // 合并条目: the book brought to about `target` entries (engine.condenseMemory), as many model calls as it takes.
    ['POST', /^\/api\/chats\/([\w-]+)\/memory\/condense$/, async ([id], body) => {
      const result = await engine.condenseMemory(id, body.target, { onStart: () => tellPages({ kind: 'chat', id }) })
      return { ...(await memoryReply(id, await store.getChat(id))), condensed: result }
    }],
    ['POST', /^\/api\/chats\/([\w-]+)\/memory\/cancel$/, async ([id]) => ({ cancelled: engine.cancelTidy(id) })],
    ['GET', /^\/api\/chats\/([\w-]+)\/memory\/worldbook$/, async ([id]) => {
      const chat = await store.getChat(id)
      return memoryWorldFile(memoryView(chat).entries.map(({ sourceId, ...entry }) => entry), msg`${chat.title} · 记忆簿`)
    }],
    // 隐藏这一轮: a round kept and shown but no longer sent (chats.mjs hideRound); `hidden: false` sends it again.
    // `nodeIds`: many at once (/hide 1-80 typed in the input box), saved once. `keep`: the 隐藏楼层 panel's 只留最近 N 层,
    // kept with the chat and as the last one anywhere (the panel opens on it next time: web/shared/hide-floors.js).
    ['POST', /^\/api\/chats\/([\w-]+)\/hide$/, ([id], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      const ids = Array.isArray(body.nodeIds) ? body.nodeIds.slice(0, 5000).map(String) : body.nodeId === undefined ? [] : [String(body.nodeId)]
      for (const nodeId of ids) hideRound(chat, nodeId, body.hidden !== false)
      const keep = cleanHideKeep(body.keep)
      if (keep !== null) {
        chat.hideKeep = keep
        await store.saveSettings({ hideKeep: keep })
      }
      return chatView(await store.saveChat(chat))
    })],
    // 删除: one message, a reply or the player's (chats.mjs deleteMessage); `deleted: false` brings it back.
    ['POST', /^\/api\/chats\/([\w-]+)\/delete-message$/, ([id], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      const floor = activePath(chat).filter(node => !node.deleted).findIndex(node => node.id === String(body.nodeId))
      deleteMessage(chat, String(body.nodeId), body.deleted !== false)
      if (body.deleted !== false) await afterMessages(chat, TAVERN_EVENTS.MESSAGE_DELETED, String(body.nodeId), floor)
      return chatView(await store.saveChat(chat))
    })],
    // 直连对话: what came with a message, for 编辑重发 to send it again.
    ['GET', /^\/api\/chats\/([\w-]+)\/messages\/([\w-]+)\/files$/, async ([id, nodeId]) => ({ files: (await store.getChat(id)).nodes[nodeId]?.files ?? [] })],
    // 聊天发图: 以后不发给模型, and back.
    ['PUT', /^\/api\/chats\/([\w-]+)\/messages\/([\w-]+)\/pictures\/([\w-]+\.\w+)$/, ([id, nodeId, file], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      setPictureOff(chat, nodeId, file, body?.off === true)
      return chatView(await store.saveChat(chat))
    })],
    // Rewrite one message (shown and sent from now on); see engine.editMessage.
    ['PUT', /^\/api\/chats\/([\w-]+)\/messages\/([\w-]+)$/, async ([id, nodeId], body) => {
      const { chat, ...outcome } = await engine.editMessage(id, nodeId, body.text)
      // The text of a reply that had only its thinking made another version, and its scripts have heard MESSAGE_RECEIVED:
      // one that listens for both events would work the turn out twice.
      const written = outcome.nodeId ?? nodeId
      const after = await store.withChat(id, async () => {
        const fresh = await store.getChat(id)
        // A plugin's frame wrote it (the page says which, from the frame): kept on the message (专门复核 W1).
        const by = await writersOf(body?.by)
        const byPlugin = Boolean(by)
        if (byPlugin) notePluginWrite(fresh, by, written)
        return (!outcome.settled && (await afterMessages(fresh, TAVERN_EVENTS.MESSAGE_EDITED, nodeId))) || byPlugin ? store.saveChat(fresh) : chat
      })
      return { ...chatView(after), edit: outcome }
    }],
    // A new chat with only the turns up to this reply; the original is untouched.
    ['POST', /^\/api\/chats\/([\w-]+)\/fork$/, async ([id], body) => {
      const source = await store.getChat(id)
      const chat = forkChat(source, String(body.nodeId))
      await media.copyChatMedia(source.id, chat.id, [...chatPictureFiles(chat), ...oldImageFiles(chat)])
      return chatView(await store.saveChat(chat))
    }],
    ['POST', /^\/api\/chats\/([\w-]+)\/restore$/, ([id]) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      restoreFolded(chat)
      return chatView(await store.saveChat(chat))
    })],
    // Manual compaction: one summary call, then the next turn starts a new session (see recap.mjs).
    // With `model`, another model writes the archive; with `keepRecent`, none does (engine.compactAt). With `plugin`, that
    // plugin has written it: `summary` and maybe `memory`, and the `base` compact-input gave with the story.
    ['POST', /^\/api\/chats\/([\w-]+)\/compact$/, async ([id], body) => {
      const plugin = typeof body?.plugin === 'string' && body.plugin ? await apiPlugin(body.plugin, 'compact') : null
      const again = body?.again === true
      const options = plugin
        ? { again, base: String(body.base ?? ''), writer: { id: plugin.id, name: plugin.name, memory: plugin.uses.includes('memoryWrite'), write: async () => ({ summary: body.summary, memory: body.memory && typeof body.memory === 'object' ? body.memory : null }) } }
        : { model: typeof body?.model === 'string' ? body.model : '', keepRecent: body?.keepRecent === true, again }
      return { ...chatView(await engine.compactChat(id, options)), running: false }
    }],
    // What a plugin writes an archive from (CicaTavern.compaction.provide, web/plugin-compaction.js).
    ['POST', /^\/api\/chats\/([\w-]+)\/compact-input$/, async ([id], body) => {
      const plugin = await apiPlugin(String(body?.plugin ?? ''), 'compact')
      return engine.compactInput(id, { nodeId: typeof body.nodeId === 'string' ? body.nodeId : '', again: body.again === true, memory: plugin.uses.includes('memoryWrite') })
    }],
    ['GET', /^\/api\/chats\/([\w-]+)\/compact$/, async ([id]) => ({ parts: engine.compactProgress(id) })],
    // 补写变量: the latest reply of an MVU card came without its update block.
    ['POST', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/fill-update$/, async ([id, nodeId]) => ({ ...chatView(await engine.fillUpdate(id, nodeId)), running: false })],
    // 修好这轮变量 / 核对这轮变量, and taking it back.
    ['POST', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/fix-update$/, async ([id, nodeId]) => ({ ...chatView(await engine.fixUpdate(id, nodeId)), running: false })],
    ['POST', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/undo-fix$/, async ([id, nodeId]) => ({ ...chatView(await engine.undoFix(id, nodeId)), running: false })],
    ['POST', /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/rewrite-choices$/, async ([id, nodeId]) => ({ ...chatView(await engine.rewriteChoices(id, nodeId)), running: false })],
    ['PUT', /^\/api\/chats\/([\w-]+)\/compaction$/, async ([id], body) => {
      const { chat, ...outcome } = await engine.editArchive(id, String(body.nodeId), body.summary)
      return { ...chatView(chat), edit: outcome }
    }],
    // Story archive: the summary, the last turns verbatim and the variables, to
    // carry a story into a new chat (another card version, another machine).
    ['GET', /^\/api\/chats\/([\w-]+)\/archive$/, async ([id], _, url) => exportStory(await store.getChat(id), url.searchParams.get('nodeId'))],
    // A whole chat from another device (transfer.mjs); its pictures follow one PUT each.
    ['POST', /^\/api\/chats\/import-package$/, async (_, body) => {
      const { chat, card, missingPreset } = await importChatPackage(store, { header: body.header, cardId: String(body.cardId ?? '') })
      return { chat: chatView(chat), cardId: card.id, cardName: card.name, missingPreset }
    }],
    // 使用空间 → 接过去: a chat whose card was deleted, under another card.
    ['POST', /^\/api\/chats\/([\w-]+)\/reattach$/, ([id], body) => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      return store.withChat(id, () => reattachChat(store, id, String(body?.cardId ?? '')))
    }],
    ['POST', /^\/api\/chats\/import$/, async (_, body) => chatView(await importStory(store, String(body.cardId ?? ''), body.archive))],
    // The chat on screen as a SillyTavern chat file (.jsonl, chats.mjs exportSillyTavern) → { text, filename, worlds? }. The
    // worldbooks it reads are named in each reply's MVU variables: SillyTavern's MVU then leaves them set up. A card's
    // own book is named there as SillyTavern names it when the card comes without one ("<card>'s Lorebook").
    ['GET', /^\/api\/chats\/([\w-]+)\/sillytavern$/, async ([id]) => {
      const chat = await store.getChat(id)
      const card = await store.getCard(chat.cardId).catch(() => null)
      const books = card ? (await booksForCard(store, card, null, chat)).map(book => book.name) : []
      if (card?.book) books.push(`${card.name}'s Lorebook`)
      return exportSillyTavern(chat, { books })
    }],
    // A SillyTavern chat file (.jsonl, sent as text): every turn, under the chosen card (st-chat.mjs).
    ['POST', /^\/api\/chats\/import-sillytavern$/, async (_, body) => {
      const { chat, turns, chars, pendingInput } = await importSillyTavern(store, String(body.cardId ?? ''), { text: body.text, filename: typeof body.filename === 'string' ? body.filename : '' })
      return { ...chatView(chat), imported: { turns, chars, pendingInput } }
    }],
    ['DELETE', /^\/api\/chats\/([\w-]+)\/compaction$/, ([id], _, url) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      const keptMemory = dropCompaction(chat, String(url.searchParams.get('nodeId')))
      const saved = await store.saveChat(chat)
      notice(saved, 'compactionDropped', String(url.searchParams.get('nodeId')))
      return { ...chatView(saved), keptMemory }
    })],
    // Another persona or style for a chat ('' for what its card picks now, else the default): its prefix is
    // built again, so the next turn writes the cache once more.
    ['POST', /^\/api\/chats\/([\w-]+)\/picks$/, ([id], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      await switchPicks(store, chat, { personaId: body?.personaId, styleId: body?.styleId })
      return { ...chatView(await store.saveChat(chat)), running: false }
    })],
    // Switch a chat's preset (or re-render its prefix after editing the one it
    // uses). Costs one cache write on the next turn.
    ['POST', /^\/api\/chats\/([\w-]+)\/preset$/, ([id], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      await rebuildPrompt(store, chat, typeof body.presetId === 'string' ? body.presetId : chat.presetId ?? '')
      return { ...chatView(await store.saveChat(chat)), running: false }
    })],
    ['POST', /^\/api\/chats\/([\w-]+)\/stop$/, ([id]) => ({ stopped: engine.stop(id) })],
    ['PUT', /^\/api\/chats\/([\w-]+)\/state$/, ([id], body) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      if (!body.state || typeof body.state !== 'object' || Array.isArray(body.state)) throw httpError(400, msg`状态必须是 JSON 对象`)
      const chat = await store.getChat(id)
      notePluginWrite(chat, await writersOf(body.by))
      const lost = await putState(chat, body.state)
      return { ...chatView(await store.saveChat(chat)), lost }
    })],
    ['POST', /^\/api\/chats\/([\w-]+)\/preview$/, ([id], body) =>
      engine.previewTurn(id, { parentId: String(body.parentId), input: body.input, marks: turnMarks(body.marks) })],
    // 楼层渲染: { nodeId, texts } → { texts, errors? }, the EJS in what a card's display regex made
    // for one message, rendered at that message; nothing the templates write is kept (engine.renderForDisplay).
    ['POST', /^\/api\/chats\/([\w-]+)\/display-render$/, ([id], body) => engine.renderForDisplay(id, body ?? {})],
    // ── What a card's own HTML reads and writes besides the turns (server/frames.mjs, web/compat.js) ──
    // The names of the books this chat uses, the app's global variables, the player's description.
    ['GET', /^\/api\/chats\/([\w-]+)\/frame-info$/, async ([id]) => frameInfoOf(await store.getChat(id))],
    // 世界书改了还没应用: the constant entries the chat's prefix no longer has as the books do → { behind }, null when none.
    ['GET', /^\/api\/chats\/([\w-]+)\/lore-behind$/, async ([id]) => ({ behind: await loreBehind(store, await store.getChat(id)) })],
    // A card frame's Tavern Helper regex functions (compat.js): the chat's lists, a replacement kept as the chat's own
    // changes (chats.mjs chatRegexes), text run through them. → { value, chat? } (chat: after a replacement).
    ['POST', /^\/api\/chats\/([\w-]+)\/regexes$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const regexes = await chatRegexes(store, chat)
      if (body?.action === 'get') return { value: regexes.get(body.option) }
      if (body?.action === 'format') return { value: regexes.format(body.text, body.source, body.destination, body.depth) }
      if (body?.action !== 'replace') throw httpError(400, msg`不认识的正则操作`)
      // A change keeps one writer: one it cannot tell before any other, so it is held (针对性复核 G4).
      const writers = await writersOf(body.by)
      if (!regexes.replace(body.list, body.option, { by: writers ? (writers.includes('plugin:unknown') ? 'plugin:unknown' : writers[0]) : null })) return { value: null }
      return { value: null, chat: chatView(await store.saveChat(chat)) }
    })],
    // A card frame's injectPrompts / uninjectPrompts (compat.js): kept on the chat for its next turns (injections.mjs).
    ['POST', /^\/api\/chats\/([\w-]+)\/injections$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const at = activePath(chat).findLast(node => node.role === 'assistant')?.id ?? ''
      const changed = Array.isArray(body?.uninject) ? uninjectPrompts(chat, body.uninject) : injectPrompts(chat, body?.prompts, { once: body?.once === true, withMessage: body?.withMessage === true, at, from: typeof body?.from === 'string' ? body.from : null, writing: engine.isRunning(id) })
      if (changed) await store.saveChat(chat)
      return { injections: chat.scriptInjections ?? [], acts: waitingActs(chat, at) }
    })],
    // A card frame's event of the card's own (compat.js eventEmit, a name that is none of SillyTavern's or MVU's) to the
    // card's scripts on the server; what they make of the latest floor's variables is saved as 编辑状态 saves it.
    // → { handled, chat?, notes? }
    ['POST', /^\/api\/chats\/([\w-]+)\/script-event$/, ([id], body) => store.withChat(id, async () => {
      const type = typeof body?.type === 'string' ? body.type.slice(0, 120) : ''
      if (!type) throw httpError(400, msg`缺少事件名`)
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      const card = await store.getCard(chat.cardId)
      const args = Array.isArray(body.args) ? body.args.slice(0, 20) : []
      if (JSON.stringify(args).length > 100_000) throw httpError(400, msg`事件带的数据太大`)
      const path = activePath(chat).filter(node => !node.deleted)
      // A 脚本按钮's press: only the scripts of the card, the preset or the global ones it belongs to.
      const only = ['card', 'preset', 'global'].includes(body.owner) ? body.owner : null
      const result = await engine.cardScripts.emit(card, chat, type, args, path, only)
      if (!result.handled) return { handled: false }
      if (result.state) await putState(chat, result.state)
      return { handled: true, notes: result.notes, chat: chatView(await store.saveChat(chat)) }
    })],
    // Tavern Helper's preset functions (getPreset, getLoadedPresetName, getPresetNames) read what this returns once,
    // when a script's frame is made: { names, loaded, inUse (Tavern Helper's shape), editable }.
    // What the page's scripts made of the request a turn under way asked them about (page-request.mjs), or the story
    // archive a plugin there wrote for it (turnCompactor).
    ['POST', /^\/api\/chats\/([\w-]+)\/page-request$/, async ([id], body) => ({ taken: pageAsks.answer(id, String(body?.id ?? ''), body?.answer) })],
    ['GET', /^\/api\/chats\/([\w-]+)\/th-preset$/, async ([id]) => thPresetInfo(await store.getChat(id))],
    // replacePreset / setPreset / updatePresetWith: { name ('in_use' or a preset's name), preset (Tavern Helper's
    // shape) } put into that imported preset; the chat's fixed prefix is built again when it is the one in use.
    // `by`: whose frame asks (its owner), as the change is recorded (changes.mjs). → { changed, rebuilt, info, chat?, change? }
    ['PUT', /^\/api\/chats\/([\w-]+)\/th-preset$/, async ([id], body) => {
      const { cardId, systemPrompt } = await store.getChat(id)
      const { changeId, change, chat } = await library.write({
        owner: typeof body?.by === 'string' && body.by ? body.by : cardId, what: 'replacePreset', chatId: id,
        args: [typeof body?.name === 'string' ? body.name : 'in_use', body?.preset],
      }, { shownRegex: shownRegex(id) })
      const now = await store.getChat(id)
      const inUse = change?.items.some(item => item.key === `preset:${now.presetId}`)
      return { changed: Boolean(changeId), ...(inUse ? { rebuilt: now.systemPrompt !== systemPrompt, chat: chat ?? chatView(now) } : {}), info: await thPresetInfo(now), ...(change ? { change } : {}) }
    }],
    // 宏统一 (plans/58 第 1.6 节): which macro rules a chat is on, and whether its books or preset use what only the new
    // know (the page offers to rebuild it on them). POST: the player's 「用新规则重建」: on the new rules, the prefix
    // rebuilt, the next turn's <动态设定> sent whole. An automatic rebuild never does this.
    ['GET', /^\/api\/chats\/([\w-]+)\/macro-policy$/, async ([id]) => {
      return macroRulesOf(await store.getChat(id))
    }],
    ['POST', /^\/api\/chats\/([\w-]+)\/macro-policy$/, ([id]) => store.withChat(id, async () => {
      if (engine.isRunning(id)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(id)
      chat.macroPolicy = MACRO_POLICY
      chat.dynamicFull = true
      await rebuildPrompt(store, chat)
      return chatView(await store.saveChat(chat))
    })],
    // 声明式的脚本宏 (plans/58 第 1.5 节): registerMacroLike({ name, text | replace }) from a script running on the page
    // (`owner` the frame's, as the page has it; `script` its name), kept on the chat so a turn puts it in with no page
    // open. Those of a script no longer on are dropped here, and not put in meanwhile (card-scripts.mjs applyMacros).
    ['POST', /^\/api\/chats\/([\w-]+)\/script-macros$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const card = await store.getCard(chat.cardId)
      const owner = typeof body?.owner === 'string' ? body.owner : ''
      const script = typeof body?.script === 'string' ? body.script : ''
      const live = await engine.cardScripts.pageScriptKeys(card, chat)
      if (!live.has(`${owner}\u0000${script}`)) throw httpError(400, msg`只有正在页面上运行的脚本能注册宏`)
      const name = typeof body?.name === 'string' ? body.name.trim() : ''
      const kept = (Array.isArray(chat.scriptMacros) ? chat.scriptMacros : []).filter(macro => live.has(declaredKey(macro)) && !(macro.owner === owner && macro.script === script && macro.name.toLowerCase() === name.toLowerCase()))
      if (body?.remove !== true) {
        const macro = declaredMacro(body)
        if (!macro) throw httpError(400, msg`宏的写法不对：要 { name, text } 或 { name, replace: '变量路径' }，名字不超过 40 个字`)
        if (kept.length >= DECLARED_MAX) throw httpError(409, msg`这个对话注册的宏太多了（最多 ${DECLARED_MAX} 个）`)
        kept.push({ owner, script, ...macro })
      }
      // The same again (a script registers its macros each time the chat opens): nothing saved, the page not redrawn.
      if (JSON.stringify(kept) === JSON.stringify(chat.scriptMacros ?? [])) return { macros: kept.length, updatedAt: chat.updatedAt }
      if (kept.length) chat.scriptMacros = kept
      else delete chat.scriptMacros
      // Kept without a new time: it is not a change of the story, and the page does not take it for one.
      await store.saveChat(chat, { keepTime: true })
      return { macros: kept.length, updatedAt: chat.updatedAt }
    })],
    // Tavern Helper's chat variables (the templates' local scope): `vars` whole, or a card UI's
    // { set, unset } over those saved now (patchVars), so two UIs open at once keep each other's keys.
    ['PUT', /^\/api\/chats\/([\w-]+)\/frame-vars$/, ([id], body) => store.withChat(id, async () => {
      const chat = await store.getChat(id)
      const vars = body?.vars !== undefined ? body.vars : patchVars(chat.frameVars, body)
      if (JSON.stringify(vars) !== JSON.stringify(chat.frameVars ?? {})) notePluginWrite(chat, await writersOf(body?.by))
      setFrameVars(chat, vars)
      await store.saveChat(chat)
      // The save's time too: the page that wrote them keeps its copy of the chat current, and does not take its own
      // save for a change made elsewhere (and draw the chat again, restarting the frame that wrote them).
      return { vars: chat.frameVars, updatedAt: chat.updatedAt }
    })],
    // A book as Tavern Helper's entries: read ('get'), or written ('replace', or one field as
    // /setentryfield does) as this chat's own changes; the book itself is not touched.
    ['POST', /^\/api\/chats\/([\w-]+)\/worldbook$/, async ([id], body) => frameBook(id, { ...body, action: 'get' })],
    ['PUT', /^\/api\/chats\/([\w-]+)\/worldbook$/, ([id], body) => store.withChat(id, () => frameBook(id, body ?? {}))],
    ['GET', /^\/api\/chats\/([\w-]+)\/prompt$/, async ([id]) => {
      const [chat, words] = await Promise.all([store.getChat(id), store.getBlockWords()])
      // The newest message as it went: 同酒馆's entries as the messages of their own they went as (engine turnShown).
      const lastTurn = await engine.lastTurnShown(id)
      // 分项大小 (engine.promptBreakdown): left out when it cannot be worked out, the texts still shown.
      const parts = await engine.promptBreakdown(id).catch(error => {
        console.warn(`[CicaTavern] prompt breakdown: ${error.message}`)
        return null
      })
      // Constant entries that go with the next message and are in neither text shown here: a chat not begun, or its prefix
      // built again since its newest message.
      const toCome = await engine.loreToCome(id).catch(error => {
        console.warn(`[CicaTavern] lore to come: ${error.message}`)
        return []
      })
      // As the model gets them: with the 屏蔽词.
      // The preview runs no plugin's request hooks: it names the ones that will change the request as it goes out.
      const list = await plugins.list()
      const grants = grantsNow(await transportGrants(store), list)
      const transportPlugins = list.filter(plugin => pluginRunnable(plugin) && plugin.uses.includes('transport') && grants[plugin.id] === 'allow').map(plugin => plugin.name)
      // The preset's 用户 / AI 助手 entries before the history and what stands among them (the card, the constant lore): they go
      // between the prefix and the history, so they are shown there.
      const lead = (chat.presetLead ?? []).filter(m => String(m.content ?? '').trim()).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: blockSent(m.content, words) }))
      return { systemPrompt: blockSent(chat.systemPrompt, words), ...(lead.length ? { lead } : {}), lastTurnPrompt: blockSent(lastTurn, words), ...(toCome.length ? { toCome } : {}), parts, ...(transportPlugins.length ? { transportPlugins } : {}) }
    }],
  ]
}
