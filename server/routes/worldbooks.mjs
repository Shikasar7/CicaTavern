// @ts-check
// Card-owned books and standalone books share editing and export semantics.
import { cardSummary } from '../cards.mjs'
import { mountChange } from '../chats.mjs'
import { ensureBook } from '../forge/edit.mjs'
import { msg } from '../i18n.mjs'
import { httpError, newId } from '../store.mjs'
import { addEntries, bookCounts, editBook, editBookInfo, emptyBook, inPrefix, worldFile } from '../worldbook.mjs'

/** An imported book in the list (世界书 window, 设置 → 挂载的世界书). */
const bookSummary = b => ({ id: b.id, name: b.name, description: b.description ?? '', scanDepth: b.scanDepth ?? null, ...bookCounts(b), importedAt: b.importedAt })

export function worldbookRoutes({ store, bookView, ownBookCopy, decodeUpload, importBookJson, removeBook }) {
  return [
    ['PUT', /^\/api\/cards\/([\w-]+)\/worldbooks$/, ([id], body) => store.withItem(`card:${id}`, async () => {
      const card = await store.getCard(id)
      card.worldbookIds = Array.isArray(body.ids) ? body.ids.filter(x => typeof x === 'string') : []
      await store.saveCard(card)
      // The open chat (`chatId`) of this card keeps the constant entries it started with until its prefix is rebuilt.
      const chat = typeof body.chatId === 'string' ? await store.getChat(body.chatId).catch(() => null) : null
      return { ...cardSummary(card), prefixChange: chat?.cardId === card.id ? await mountChange(store, chat, card) : null }
    })],

    // A card's own worldbook entry by entry (worldbook.mjs editBook); chats know it as card-<id>.
    ['GET', /^\/api\/cards\/([\w-]+)\/book$/, async ([id]) => {
      const card = await store.getCard(id)
      if (!card.book) throw httpError(404, msg`这张卡没有自带世界书`)
      return bookView(card.book, `card-${card.id}`)
    }],
    ['PUT', /^\/api\/cards\/([\w-]+)\/book$/, ([id], body) => store.withItem(`card:${id}`, async () => {
      const card = await store.getCard(id)
      // A card without a book of its own gets one with its first entry (修改角色卡).
      if (!card.book && body?.add) ensureBook(card)
      if (!card.book) throw httpError(404, msg`这张卡没有自带世界书`)
      const { prefix, added } = editBook(card.book, body ?? {})
      await store.saveCard(card)
      return { ...bookView(card.book, `card-${card.id}`), prefix, added, card: cardSummary(card) }
    })],
    // A card's own worldbook out of the card: as SillyTavern's world file (导出), or as an
    // imported book of its own (抽出, named `name`) that other cards can mount or every
    // chat can use (全局). The card keeps its own.
    ['GET', /^\/api\/cards\/([\w-]+)\/book\/export$/, async ([id]) => worldFile(await ownBookCopy(id))],
    ['POST', /^\/api\/cards\/([\w-]+)\/book\/extract$/, async ([id], body) => {
      const book = await store.saveBook(await ownBookCopy(id, body?.name))
      return { ...bookSummary(book), global: false }
    }],

    // Imported books as whole books (web/books.js, 世界书): which cards use one is
    // each card's worldbookIds, which the page has in its card list.
    ['GET', /^\/api\/worldbooks$/, async () => {
      const { globalBookIds } = await store.getSettings()
      return (await store.listBookSummaries(bookSummary)).map(book => ({ ...book, global: globalBookIds.includes(book.id) }))
    }],
    ['POST', /^\/api\/worldbooks$/, async (_, body) => bookSummary(await store.saveBook(emptyBook(body?.name)))],
    ['GET', /^\/api\/worldbooks\/([\w-]+)$/, async ([id]) => bookView(await store.getBook(id))],
    // Entries as for a card's own book, and the book's name, description and scan depth.
    ['PUT', /^\/api\/worldbooks\/([\w-]+)$/, ([id], body) => store.withItem(`book:${id}`, async () => {
      const book = editBookInfo(await store.getBook(id), body ?? {})
      const { prefix, added } = editBook(book, body ?? {})
      await store.saveBook(book)
      return { ...bookView(book), prefix, added }
    })],
    // 全局: every chat uses the book, mounted or not. `prefix`: it has constant
    // entries, so open chats keep their prefix as it was until it is applied again.
    ['PUT', /^\/api\/worldbooks\/([\w-]+)\/global$/, async ([id], body) => {
      const book = await store.getBook(id)
      const global = body?.global === true
      const { globalBookIds } = await store.getSettings()
      if (globalBookIds.includes(id) !== global) {
        await store.updateSettings(current => ({ globalBookIds: [...current.globalBookIds.filter(x => x !== id), ...(global ? [id] : [])] }))
      }
      return { id, global, prefix: book.entries.some(inPrefix) }
    }],
    ['GET', /^\/api\/worldbooks\/([\w-]+)\/export$/, async ([id]) => worldFile(await store.getBook(id))],
    // A copy to change apart from the original; no card uses it yet.
    ['POST', /^\/api\/worldbooks\/([\w-]+)\/copy$/, async ([id]) => {
      const book = await store.getBook(id)
      const copy = { ...structuredClone(book), id: newId(), name: msg`${book.name}（副本）`, importedAt: new Date().toISOString() }
      return bookSummary(await store.saveBook(copy))
    }],
    // The cards that use a book, ticked at once: `{ ids }` is all of them.
    // Their open chats keep the constant entries they started with until applied.
    ['PUT', /^\/api\/worldbooks\/([\w-]+)\/cards$/, async ([id], body) => {
      await store.getBook(id)
      const wanted = new Set(Array.isArray(body?.ids) ? body.ids.map(String) : [])
      const other = card => (card.worldbookIds ?? []).includes(id) !== wanted.has(card.id)
      const saved = await store.changeCards(cardSummary, other, card => {
        if (!other(card)) return false
        const ids = card.worldbookIds ?? []
        card.worldbookIds = wanted.has(card.id) ? [...ids, id] : ids.filter(x => x !== id)
      })
      return { changed: saved.map(card => card.id) }
    }],
    /**
     * Entries copied or moved (`move`) out of a book into another, a card's
     * own one (card-<id>; made if it has none) or an imported one on either
     * side, or into a new one (`to` empty, named `name`). The copy is saved
     * before anything leaves the source.
     */
    ['POST', /^\/api\/worldbooks\/transfer$/, async (_, body) => {
      const from = String(body?.from ?? '')
      const ownCard = from.startsWith('card-') ? await store.getCard(from.slice(5)) : null
      if (ownCard && !ownCard.book) throw httpError(404, msg`这张卡没有自带世界书`)
      const source = ownCard ? ownCard.book : await store.getBook(from)
      const uids = new Set(Array.isArray(body?.uids) ? body.uids.map(String) : [])
      const picked = source.entries.filter(e => uids.has(e.uid))
      if (!picked.length) throw httpError(400, msg`没选条目`)
      const to = String(body?.to ?? '')
      if (to === from) throw httpError(400, msg`已经在这本里了`)
      const toCard = to.startsWith('card-') ? await store.getCard(to.slice(5)) : null
      if (toCard?.direct) throw httpError(404, msg`这张卡没有自带世界书`)
      const target = toCard ? ensureBook(toCard) : to ? await store.getBook(to) : emptyBook(body?.name)
      const { added, prefix: targetPrefix } = addEntries(target, picked)
      if (toCard) await store.saveCard(toCard)
      else await store.saveBook(target)
      let sourcePrefix = false
      if (body?.move === true) {
        sourcePrefix = editBook(source, { remove: picked.map(e => e.uid) }).prefix
        if (ownCard) await store.saveCard(ownCard)
        else await store.saveBook(source)
      }
      return {
        from: { ...bookView(source, from), prefix: sourcePrefix, ...(ownCard ? { card: cardSummary(ownCard) } : {}) },
        to: { ...bookSummary(target), ...(toCard ? { id: to, card: cardSummary(toCard) } : {}), prefix: targetPrefix, added },
      }
    }],
    ['POST', /^\/api\/worldbooks\/import$/, async (_, body) => {
      const { filename, buffer } = decodeUpload(body)
      let json
      try {
        json = JSON.parse(buffer.toString('utf8').replace(/^﻿/, ''))
      } catch {
        throw httpError(400, msg`无法解析世界书 JSON`)
      }
      const book = await importBookJson(json, filename.replace(/\.json$/i, ''))
      return { id: book.id, name: book.name, entries: book.entries.length }
    }],
    // The cards it was attached to let go of it too, and the global list (chats already skip a missing book).
    ['DELETE', /^\/api\/worldbooks\/([\w-]+)$/, ([id]) => removeBook(id)],
  ]
}
