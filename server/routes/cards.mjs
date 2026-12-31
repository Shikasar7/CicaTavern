// @ts-check
// Cards themselves: the list, 分组, import and export, 资源包, what the editor shows and saves, the avatar and the cover.
import { readFile, rm } from 'node:fs/promises'
import { editCard } from '../../web/shared/card-edit.js'
import { normalizeScripts, withUniqueIds } from '../../web/shared/regex.js'
import { cardRaw, cardSummary, cleanGroup, exportCard, greetingsOf, keepCardSource, orderCards, organizeCard, previousVersion, sillyTavernCard, writeCardPng } from '../cards.mjs'
import { newChatPicks } from '../chats.mjs'
import { madeAt } from '../draw-history.mjs'
import { forSillyTavern } from '../forge/st-export.mjs'
import { msg } from '../i18n.mjs'
import { drawChoiceOf } from '../media.mjs'
import { readEndings } from '../plot-endings.mjs'
import { replaceMacros } from '../prompt.mjs'
import { attachedSummary } from '../regex.mjs'
import { httpError } from '../store.mjs'

const PNG_IMAGE = /^data:image\/png;base64,([A-Za-z0-9+/=\s]+)$/

const JPEG_IMAGE = /^data:image\/jpeg;base64,([A-Za-z0-9+/=\s]+)$/

const MAX_AVATAR = 15 * 1024 * 1024

export function cardRoutes({
  workshop, store, leftOut, avatarThumbs, uploadedPack, cardRows, takeCard, cardPacks, assetCache, authorizeAssets, downloads, remoteMedia,
  withRulebook, removeCard, forge, drawHistory, writeCoverArt, media, exportedCard, summaryOrNone, readCardUpload, cardEditView,
}) {
  return [
    // A card file that cannot be summed up (damaged, or saved by an older import) is left out, not the whole list.
    // In the list's own order (拖拽排序; cards.mjs orderCards).
    // `workshop`: put in from the workshop. Pictures by address in its stories wait for a click (the player's choice, 2026-12-05).
    ['GET', /^\/api\/cards$/, async () => {
      const ids = (await workshop.localIds()).card ?? new Set()
      // Held by the workshop for now (深渊区 not open, 成人内容 off): `workshopHeld`, its scripts off on the page too.
      // Not read: every card from the workshop held as not known ('unknown'), never let go (the reviewer's L6 on 153d2cf).
      const held = await workshop.heldCards().catch(() => null)
      const heldOf = id => (held ? held.get(id) : 'unknown')
      // Each card's summary as the store keeps it, read again only when its file changed (store.mjs listCardSummaries).
      const rows = await store.listCardSummaries(cardSummary)
      // One whose install has not finished is held as not known, as the server holds it (useHeld).
      const pending = new Set(rows.filter(row => row.workshopPending).map(row => row.id))
      const summaryOf = row => {
        if (row.error) throw row.error
        return row.summary
      }
      const listed = orderCards(rows, await store.getCardOrder()).flatMap(row => summaryOrNone(summaryOf, row, 'card', leftOut))
      // Each avatar's version, for its address in the list (?thumb=1&v=): one that has not changed is not asked for again.
      await Promise.all(listed.map(async card => {
        if (card.hasAvatar) card.avatarVersion = await avatarThumbs.version(card.id)
      }))
      return listed.map(card => (ids.has(card.id) ? { ...card, workshop: true, ...(heldOf(card.id) ? { workshopHeld: heldOf(card.id) } : {}) } : pending.has(card.id) ? { ...card, workshop: true, workshopHeld: 'unknown' } : card))
    }],
    // 拖拽排序: `{ ids }`, every card in the new order; the ones left out (deleted since) drop away.
    ['PUT', /^\/api\/cards\/order$/, async (_, body) => {
      if (!Array.isArray(body?.ids)) throw httpError(400, msg`要怎么排？`)
      const known = new Set((await store.listCardNames()).map(card => card.id))
      return { ids: await store.saveCardOrder(body.ids.filter(id => known.has(id))) }
    }],
    // 拖动分组: `{ names }`, the groups in the new order.
    ['GET', /^\/api\/cards\/group-order$/, async () => ({ names: await store.getGroupOrder() })],
    ['PUT', /^\/api\/cards\/group-order$/, async (_, body) => {
      if (!Array.isArray(body?.names)) throw httpError(400, msg`要怎么排？`)
      return { names: await store.saveGroupOrder(body.names.map(cleanGroup)) }
    }],
    // Which card a file would update: the newest one with the same name apart from its version.
    ['POST', /^\/api\/cards\/inspect$/, async (_, body) => {
      const { card } = readCardUpload(body, uploadedPack(body)?.card)
      const previous = previousVersion(await cardRows(), card)
      return { name: card.name, previous: previous ? { id: previous.id, name: previous.name } : null }
    }],
    // `replace`: update that card in place (its chats, picture and voice settings, cast and
    // linked worldbooks stay). Otherwise a new card, which still takes over the settings and
    // reference pictures of an older version of itself, so deleting that one loses nothing.
    ['POST', /^\/api\/cards\/import$/, (_, body) => takeCard(body)],
    ['GET', /^\/api\/cards\/([\w-]+)\/pack$/, ([id]) => cardPacks.survey(id)],
    ['GET', /^\/api\/cards\/([\w-]+)\/asset-pack\/progress$/, ([id]) => assetCache.progress(id)],
    ['GET', /^\/api\/cards\/([\w-]+)\/asset-pack$/, async ([id]) => assetCache.status(await store.getCard(id))],
    ['POST', /^\/api\/cards\/([\w-]+)\/asset-pack$/, async ([id], body) => {
      const card = body.revision === 'clear' ? await store.getCard(id) : await authorizeAssets(id)
      if (body.checkUrl && body.revision !== 'clear') return assetCache.status(card, body.checkUrl, body.video === true)
      if (body.background === true && /^[a-f0-9]{64}$/.test(body.revision)) {
        return downloads.start(card, body.revision, body.video === true)
      }
      downloads.forget(id)
      return assetCache.update(card, body.revision, body.video === true)
    }],
    ['GET', /^\/api\/cards\/([\w-]+)$/, async ([id]) => {
      const [card, personas, styles] = await Promise.all([store.getCard(id), store.getPersonas(), store.getStyles()])
      // The player as a new chat on the card would have them.
      const names = { char: card.name, user: newChatPicks(card, personas, styles).name }
      return {
        ...cardSummary(card),
        ...(card.assetBindings?.cover ? { remoteCover: !card.coverArt || (await remoteMedia.index(id))?.coverOriginal
          ? (await remoteMedia.index(id))?.cover : undefined } : {}),
        greetingTexts: greetingsOf(card).map(text => replaceMacros(text.replace(/\{\{(?:random|pick)[^}]*\}\}/gi, '…'), names)),
        // 剧本 (web/shared/plot.js): what 新对话 offers and the top bar's 剧本 pill reads.
        plots: card.plots ?? [],
        defaultPlot: card.defaultPlot ?? '',
        // 结局收集: the endings reached on each plot, on this device.
        plotEndings: card.plots?.length ? await readEndings(store, id) : {},
        description: card.description,
        scenario: card.scenario,
        // With ids the editor can tell apart (normalizeScripts: one missing or repeated in an imported file gets its own).
        regexScriptList: withUniqueIds(normalizeScripts(card.regexScripts)),
        statusBar: card.statusBar ?? null,
        cover: card.cover ?? null,
      }
    }],
    ['GET', /^\/api\/cards\/([\w-]+)\/export$/, async ([id]) => {
      const card = await withRulebook(await store.getCard(id))
      return exportCard(card, card.hasAvatar ? await readFile(store.avatarPath(id)).catch(() => null) : null, card.coverArt ? await readFile(store.coverArtPath(id)).catch(() => null) : null)
    }],
    ['DELETE', /^\/api\/cards\/([\w-]+)$/, ([id]) => removeCard(id)],
    // 修改角色卡 (web/card-edit.js): the card's fields, edited in place. It keeps its id, so
    // its chats, cast, sprites, scenes, picture and voice settings stay. `prefix`: the
    // edit reached what a chat freezes when it starts; open chats keep theirs until applied.
    ['GET', /^\/api\/cards\/([\w-]+)\/edit$/, async ([id]) => {
      const card = await store.getCard(id)
      // A card made in 创作角色卡 goes back to its draft's text when saved from there again.
      const drafts = await forge.list().catch(() => [])
      return { ...cardEditView(card), fromForge: drafts.some(draft => draft.savedCardId === id), regexSets: attachedSummary(await store.getRegexSets(), id) }
    }],
    ['PUT', /^\/api\/cards\/([\w-]+)\/edit$/, ([id], body) => store.withItem(`card:${id}`, async () => {
      const card = await store.getCard(id)
      let result
      try {
        result = editCard(card, body ?? {})
      } catch (error) {
        throw error.blankName ? httpError(400, msg`名字不能空着`) : error
      }
      if (result.changed.length) await store.saveCard(card)
      return { ...cardEditView(card), changed: result.changed, prefix: result.prefix }
    })],
    // A new picture (PNG; the page converts others): the card goes into it as SillyTavern
    // keeps it, over what the old picture carried, so an export still has all of it.
    ['PUT', /^\/api\/cards\/([\w-]+)\/avatar$/, ([id], body) => store.withItem(`card:${id}`, async () => {
      const match = PNG_IMAGE.exec(String(body?.image ?? ''))
      if (!match) throw httpError(400, msg`头像要转成 PNG 再保存`)
      const png = Buffer.from(match[1], 'base64')
      if (png.length > MAX_AVATAR) throw httpError(400, msg`图片太大了（15 MB 以内）`)
      const card = await store.getCard(id)
      const old = card.hasAvatar ? await readFile(store.avatarPath(id)).catch(() => null) : null
      const file = writeCardPng(png, sillyTavernCard(await withRulebook(card), await cardRaw(store, card, old)))
      // 抽图历史: a picture taken from there (`history`) is no longer kept there; the one it replaces is.
      if (typeof body.history === 'string' && body.history) await drawHistory.remove(id, body.history).catch(() => {})
      if (old) await drawHistory.push(id, 'avatar', { buffer: old, at: await madeAt(store.avatarPath(id)), source: 'avatar' })
      card.hasAvatar = true
      await store.saveCard(card, file)
      // The picture carries the card now: the JSON kept for want of one is no longer read.
      await keepCardSource(store, id, null, { picture: true })
      return cardEditView(card)
    })],
    // 修改角色卡 → 开场页 → 背景图: a picture of the player's own (JPEG; the page converts others and makes it smaller),
    // shown behind the cover instead of the scene the chat is at. DELETE goes back to that.
    ['PUT', /^\/api\/cards\/([\w-]+)\/cover-art$/, ([id], body) => store.withItem(`card:${id}`, async () => {
      const match = JPEG_IMAGE.exec(String(body?.image ?? ''))
      if (!match) throw httpError(400, msg`开场页的图要转成 JPEG 再保存`)
      const jpeg = Buffer.from(match[1], 'base64')
      if (jpeg.length > MAX_AVATAR) throw httpError(400, msg`图片太大了（15 MB 以内）`)
      const card = await store.getCard(id)
      await writeCoverArt(card, jpeg)
      await store.saveCard(card)
      return cardEditView(card)
    })],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/cover-art$/, ([id]) => store.withItem(`card:${id}`, async () => {
      const card = await store.getCard(id)
      await rm(store.coverArtPath(id), { force: true })
      delete card.coverArt
      await store.saveCard(card)
      return cardEditView(card)
    })],
    // 修改角色卡 → 生成头像: drawn with the 画图方式 and model picked for it, kept in 抽图历史 (its
    // file is `history`); the page shows it, and taking it is PUT /api/cards/:id/avatar like an upload.
    ['POST', /^\/api\/cards\/([\w-]+)\/avatar\/draw$/, ([id], body) => media.drawAvatar(id, AbortSignal.timeout(600000), drawChoiceOf(body))],
    // The card as SillyTavern's JSON, edits included (the PNG is GET /api/cards/:id/png).
    // `?regex=sets`: the 正则集 attached to it go in too, after its own scripts.
    ['GET', /^\/api\/cards\/([\w-]+)\/sillytavern$/, async ([id], _, url) => {
      const card = await exportedCard(id, url)
      const picture = card.hasAvatar ? await readFile(store.avatarPath(id)).catch(() => null) : null
      const raw = await cardRaw(store, card, picture)
      return sillyTavernCard(forSillyTavern(card, raw), raw)
    }],
    // Groups, the archive, 置顶 and 收藏: where a card sits in the list. Nothing else about it changes.
    ['PUT', /^\/api\/cards\/([\w-]+)\/organize$/, ([id], body) => store.withItem(`card:${id}`, async () => {
      const card = organizeCard(await store.getCard(id), { group: body?.group, archived: body?.archived, pinned: body?.pinned, favorite: body?.favorite })
      await store.saveCard(card)
      return cardSummary(card)
    })],
    // Rename a group, or dissolve it (`to` empty): its cards move with it.
    ['POST', /^\/api\/cards\/groups$/, async (_, body) => {
      const from = cleanGroup(body?.from)
      const to = cleanGroup(body?.to)
      if (!from) throw httpError(400, msg`要改哪个分组？`)
      const inIt = card => (card.group ?? '') === from
      const { length: moved } = await store.changeCards(cardSummary, inIt, card => {
        if (!inIt(card)) return false
        card.group = to
      })
      // Renamed, the group keeps its place (merged into another, the higher of the two); dissolved, it leaves the order.
      const order = await store.getGroupOrder()
      if (order.includes(from)) await store.saveGroupOrder(order.map(name => (name === from ? to : name)))
      return { moved }
    }],
  ]
}
