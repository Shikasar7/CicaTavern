// @ts-check
// Moving a whole chat — every turn, branch and picture — to another device.
// A package is one file: a magic line, the header's byte length on its own line,
// the header JSON, then the pictures back to back (header.media gives each one's
// offset and length after the header). The importing page reads the header,
// creates the chat, then uploads the pictures one request at a time, so a chat
// with a hundred pictures never has to fit in one request.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isProviderRef } from './providers.mjs'
import { httpError, newId } from './store.mjs'
import { msg } from './i18n.mjs'
import { DIRECT_CARD, isBuiltinPreset } from '../web/shared/basic.js'
import { withoutOldImages } from './draw-history.mjs'
import { isPacked } from './chat-form.mjs'
import { chatPictureFiles } from './chat-pictures.mjs'

/** @import { Chat, StoryNode } from '../types/chat.d.ts' */
/** @import { Card } from '../types/card.d.ts' */
/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */

export const PACKAGE_MAGIC = 'AGENT-TAVERN-CHAT 1\n'
export const PACKAGE_FORMAT = 'agent-tavern-chat'
const FILE = /^[\w-]{1,64}\.(png|jpg|jpeg|webp)$/
const NODE_ID = /^[\w-]{1,64}$/

/**
 * A package's nodes as a tree this app can walk, or null: each id its own key, the root without a parent,
 * every other parent there, and every node reaching the root (a loop kept the chat list from ever loading).
 * @param {unknown} nodes
 * @param {string} now - for a node that does not say when it was made.
 * @returns {Record<string, StoryNode> | null}
 */
function cleanTree(nodes, now) {
  if (!nodes || typeof nodes !== 'object' || Array.isArray(nodes)) return null
  /** @type {Record<string, any>} */
  const tree = {}
  for (const [id, node] of Object.entries(nodes)) {
    if (!NODE_ID.test(id) || !node || typeof node !== 'object' || Array.isArray(node) || (node.id ?? id) !== id) return null
    tree[id] = { ...node, id, createdAt: typeof node.createdAt === 'string' ? node.createdAt : now }
  }
  if (!tree.root || tree.root.parent) return null
  const reaches = new Set(['root'])
  for (const start of Object.values(tree)) {
    const trail = new Set()
    for (let node = start; !reaches.has(node.id); node = tree[node.parent]) {
      if (trail.has(node.id) || typeof node.parent !== 'string' || !tree[node.parent]) return null
      trail.add(node.id)
    }
    for (const id of trail) reaches.add(id)
  }
  return tree
}

const mediaDir = (/** @type {Store} */ store, /** @type {string} */ chatId) => path.join(store.dirs.root, 'media', chatId)

/** The package for one chat, as a Buffer. Pictures missing on disk are left out. @param {Store} store @param {string} chatId @param {Chat} [snapshot] - the chat as the caller has it; absent: read here. */
export async function chatPackage(store, chatId, snapshot) {
  const chat = snapshot ?? await store.getChat(chatId)
  const card = await store.getCard(chat.cardId).catch(() => null)
  const main = {
    format: PACKAGE_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    cardName: card?.name ?? chat.names?.char ?? '',
    presetName: chat.presetName ?? null,
    // The pictures in use only: their old ones (抽图历史) stay on this device.
    chat: { ...chat, tips: {}, nodes: withoutOldImages(chat.nodes) },
  }
  // importPackageFile posts this part (pictures follow separately) to the 40 MiB JSON route.
  const json = JSON.stringify(main)
  const bytes = Buffer.byteLength(json) + Buffer.byteLength(JSON.stringify({ cardId: 'x'.repeat(64), header: null })) - 4
  const excess = bytes - 40 * 1024 * 1024
  if (excess > 0) throw httpError(413, '对话展开后超过对话包导入上限 ' + excess + ' 字节，请保留原文件。')
  const blobs = []
  const media = []
  let offset = 0
  for (const file of chatPictureFiles(chat)) {
    const buffer = await readFile(path.join(mediaDir(store, chat.id), file)).catch(() => null)
    if (!buffer) continue
    media.push({ file, offset, length: buffer.length })
    blobs.push(buffer)
    offset += buffer.length
  }
  const header = Buffer.from(json.slice(0, -1) + ',"media":' + JSON.stringify(media) + '}', 'utf8')
  return Buffer.concat([Buffer.from(`${PACKAGE_MAGIC}${header.length}\n`, 'utf8'), header, ...blobs])
}

/** chats.mjs loreStamp with its books by the ids `as` gives them. @param {Record<string, string>} stamp @param {(id: string) => string} as */
const stampAs = (stamp, as) => Object.fromEntries(Object.entries(stamp).map(([key, hash]) => {
  const at = key.lastIndexOf('/')
  return [`${as(key.slice(0, at))}${key.slice(at)}`, hash]
}))

/**
 * Create the chat from a package header. The card is the one with the same
 * name, else `cardId`; the preset the same id or name, else none (reported);
 * the model is kept only when it names a provider this device has.
 * @param {Store} store
 * @param {{ header: any, cardId?: string }} given - header: as the file has it, unchecked.
 * @returns {Promise<{ chat: Chat, card: Card, missingPreset: string | null }>}
 */
export async function importChatPackage(store, { header, cardId = '' }) {
  const source = header?.chat
  if (header?.format !== PACKAGE_FORMAT || !source || typeof source !== 'object' || !source.nodes?.root) throw httpError(400, msg`这不是酒馆的对话包`)
  // Every version that reads the second form packs chats in the first: one in it was made by an older app from a file of
  // a newer one, and has only the floor that asks for the newer app.
  if (isPacked(source)) throw httpError(400, msg`这个对话包是旧版应用导出的，里面的对话它读不了。请用新版重新导出`)
  const cards = await store.listCards()
  const card = cards.find(c => c.name === header.cardName) ?? cards.find(c => c.id === cardId)
  if (!card) throw httpError(404, msg`这台设备上没有角色卡「${header.cardName}」，先导入它`)
  // The built-in presets exist on every device.
  const presets = isBuiltinPreset(source.presetId) ? [{ id: source.presetId, name: source.presetName }] : await store.listPresets().catch(() => [])
  const preset = presets.find(p => p.id === source.presetId) ?? presets.find(p => source.presetName && p.name === source.presetName)
  const providers = await store.getProviders()
  const model = typeof source.model === 'string' && isProviderRef(source.model) && providers.some(p => source.model.startsWith(`${p.id}/`)) ? source.model : null
  const now = new Date().toISOString()
  const nodes = cleanTree(structuredClone(source.nodes), now)
  if (!nodes) throw httpError(400, msg`对话包里的对话树是坏的，导入不了`)
  // Not the regex changes its card's script made in that chat: a package from someone else could rewrite the player's own
  // regex or take a workshop copy's mark off that way, and nobody expects regex in a chat package (第八次复核 V1). The
  // card's script makes them again as it runs here.
  const { regexChanges: _dropped, bookIds, loreStamp, ...rest } = structuredClone(source)
  // Which books its prefix was built of (chats.mjs loreBehind): only where they are the same ones, by their ids here.
  const own = (/** @type {string} */ id) => (id === `card-${source.cardId}` ? `card-${card.id}` : id)
  const known = Array.isArray(bookIds) && (await Promise.all(bookIds.map(id => String(id).startsWith('card-') || store.getBook(id).then(() => true, () => false)))).every(Boolean)
  const chat = {
    ...rest,
    ...(known ? { bookIds: bookIds.map(own), ...(loreStamp ? { loreStamp: stampAs(loreStamp, own) } : {}) } : {}),
    nodes,
    id: newId(),
    cardId: card.id,
    presetId: preset?.id ?? null,
    presetName: preset?.name ?? source.presetName ?? null,
    model,
    tips: {},
    importedFrom: { chatId: source.id, exportedAt: header.exportedAt ?? null, at: now },
    createdAt: source.createdAt ?? now,
  }
  await store.saveChat(chat)
  return { chat, card, missingPreset: !preset && source.presetName ? source.presetName : null }
}

/** One picture of an imported chat; only files its messages refer to are accepted. @param {Store} store @param {string} chatId @param {string} file @param {Buffer} buffer */
export async function savePackagePicture(store, chatId, file, buffer) {
  if (!FILE.test(file)) throw httpError(400, msg`文件名不对`)
  const chat = await store.getChat(chatId)
  if (!chatPictureFiles(chat).includes(file)) throw httpError(400, msg`这个对话里没有这张图`)
  await mkdir(mediaDir(store, chatId), { recursive: true })
  await writeFile(path.join(mediaDir(store, chatId), file), buffer)
  return { ok: true }
}

/**
 * 接到另一张卡: a chat whose card was deleted goes on under `cardId` (the same card brought in again has an id of its
 * own). The chat stays as it is, its frozen prefix included; only one whose card is gone, so nothing moves a chat off a
 * card that still has it (a card whose file is damaged is still there). → { id, cardId, cardName }
 * @param {Store} store
 * @param {string} chatId
 * @param {string} cardId
 */
export async function reattachChat(store, chatId, cardId) {
  const chat = await store.getChat(chatId)
  if (chat.trial) throw httpError(400, msg`试玩的对话不能接到别的卡上`)
  const gone = await store.getCard(chat.cardId).then(() => false, error => {
    if (error.status === 404) return true
    throw error
  })
  if (!gone) throw httpError(409, msg`这段对话的角色卡还在，不用接到别的卡上`)
  const card = await store.getCard(cardId)
  if (card.direct || card.id === DIRECT_CARD) throw httpError(400, msg`请选一张角色卡`)
  // The book its old card carried is this card's now: not told as one just mounted (chats.mjs mountChange).
  const own = (/** @type {string} */ id) => (id === `card-${chat.cardId}` ? `card-${card.id}` : id)
  if (Array.isArray(chat.bookIds)) chat.bookIds = chat.bookIds.map(own)
  if (chat.loreStamp) chat.loreStamp = stampAs(chat.loreStamp, own)
  chat.cardId = card.id
  await store.saveChat(chat, { keepTime: true })
  return { id: chat.id, cardId: card.id, cardName: card.name }
}
