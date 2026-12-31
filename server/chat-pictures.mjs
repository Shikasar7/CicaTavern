// @ts-check
// 聊天发图 (plans/73 第二版): the pictures a player's message carries, for the model to look at.
//
// They are on the message as node.pictures = [{ file, w, h, bytes }], apart from the pictures drawn for a reply
// (node.media.images): those are drawn again, picked from and deleted, while these are what the model was shown.
// The files are beside the drawn ones, in media/<chat>/, named by what is in them and never written over, so a turn
// sent again uses the same file.
//
// Whatever needs to know which files a chat refers to (the share package, a fork, sync) asks here.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'
import { MAX_PICTURES, picturesOn } from '../web/shared/chat-pictures.js'

export { activePictures, MAX_PICTURES, picturesOn, sentPictures } from '../web/shared/chat-pictures.js'

/** @import { Chat, SentPicture } from '../types/chat.d.ts' */
/** A picture of a request, by its file, before it is read. @typedef {{ file: string, chat: string }} PictureRef */
/** The same read, `data` base64. @typedef {{ type: string, data: string }} PictureData */

export const MAX_PICTURE_BYTES = 3 * 1024 * 1024
const FILE = /^[\w-]{1,64}\.(png|jpg|jpeg|webp)$/

const mediaDir = (/** @type {any} */ store, /** @type {string} */ chatId) => path.join(store.dirs.root, 'media', chatId)

/** Every picture file the messages show: the ones drawn for replies and the player's. Old ones (抽图历史) are draw-history.mjs's. @param {Chat} chat @returns {string[]} */
export function chatPictureFiles(chat) {
  const files = Object.values(chat.nodes ?? {}).flatMap(node => [...(node?.media?.images ?? []), ...picturesOn(node)].map(picture => picture?.file))
  return [...new Set(files)].filter(file => FILE.test(file ?? ''))
}

/** A JPEG's { w, h }, or null when it is not one (the page sends nothing else: it draws every picture again as JPEG). @param {Buffer} buffer */
export function jpegSize(buffer) {
  if (buffer.length < 4 || buffer.readUInt16BE(0) !== 0xffd8) return null
  for (let at = 2; at + 9 <= buffer.length;) {
    if (buffer[at] !== 0xff) return null
    const marker = buffer[at + 1]
    // Fill bytes before a marker.
    if (marker === 0xff) {
      at++
      continue
    }
    // SOF0–SOF15 hold the size; C4, C8 and CC are other things in the same range.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const h = buffer.readUInt16BE(at + 5)
      const w = buffer.readUInt16BE(at + 7)
      return w && h ? { w, h } : null
    }
    at += 2 + buffer.readUInt16BE(at + 2)
  }
  return null
}

/**
 * The pictures sent with a message, each `{ data }` (base64 JPEG) or `{ file }`, one this chat already has (编辑重发).
 * All are checked first, then the new ones written: a turn that goes on has its files. One written for a turn that then
 * fails stays, and is used when the turn is sent again; deleting the chat takes it.
 * @param {any} store
 * @param {Chat} chat
 * @param {unknown} list
 * @returns {Promise<SentPicture[]>} what goes on the message: [{ file, w, h, bytes }].
 */
export async function takePictures(store, chat, list) {
  const sent = Array.isArray(list) ? list : []
  if (sent.length > MAX_PICTURES) throw httpError(400, msg`一条消息最多带 ${MAX_PICTURES} 张图片`)
  const dir = mediaDir(store, chat.id)
  /** @type {{ picture: SentPicture, buffer?: Buffer }[]} */
  const taken = []
  for (const item of sent) {
    if (typeof item?.file === 'string') {
      const known = Object.values(chat.nodes ?? {}).flatMap(picturesOn).find(picture => picture.file === item.file)
      const there = known && await stat(path.join(dir, known.file)).then(info => info.isFile(), () => false)
      if (!there) throw httpError(409, msg`有一张图片已经不在这个对话里了，请重新选图`)
      const { file, w, h, bytes } = known
      taken.push({ picture: { file, w, h, bytes } })
      continue
    }
    const buffer = Buffer.from(String(item?.data ?? ''), 'base64')
    if (buffer.length > MAX_PICTURE_BYTES) throw httpError(413, msg`图片太大了，一张最多 ${MAX_PICTURE_BYTES / 1024 / 1024} MB`)
    const size = jpegSize(buffer)
    if (!size) throw httpError(400, msg`有一张图片读不出来，请换一张`)
    const file = `u-${createHash('sha256').update(buffer).digest('hex').slice(0, 24)}.jpg`
    taken.push({ picture: { file, ...size, bytes: buffer.length }, buffer })
  }
  // The same picture twice is sent once.
  const pictures = taken.filter(({ picture }, i) => taken.findIndex(other => other.picture.file === picture.file) === i)
  if (pictures.some(({ buffer }) => buffer)) await mkdir(dir, { recursive: true })
  for (const { picture, buffer } of pictures) {
    if (!buffer) continue
    const target = path.join(dir, picture.file)
    // Compared rather than trusted: a write that was cut off leaves the name with half the picture.
    const same = await readFile(target).then(old => old.equals(buffer), () => false)
    if (!same) await writeFile(target, buffer)
  }
  return pictures.map(({ picture }) => picture)
}

/** After the chat is saved: the files of pictures no longer on some message go, unless another message has the same one. @param {any} store @param {Chat} chat @param {string[]} files */
export async function removeUnusedPictures(store, chat, files) {
  const used = new Set(chatPictureFiles(chat))
  for (const file of new Set(files)) {
    if (FILE.test(file) && !used.has(file)) await rm(path.join(mediaDir(store, chat.id), file), { force: true }).catch(() => {})
  }
}

/** 以后不发给模型, or sent again: one picture of a message, by its file. @param {Chat} chat @param {string} nodeId @param {string} file @param {boolean} off */
export function setPictureOff(chat, nodeId, file, off) {
  const picture = picturesOn(chat.nodes?.[nodeId]).find(one => one.file === file)
  if (!picture) throw httpError(404, msg`没有这张图`)
  if (off) picture.off = true
  else delete picture.off
}

/** Whether every one of `files` is on this device (a chat synced or restored without them has only their names). @param {any} store @param {string} chatId @param {string[]} files */
export async function picturesHere(store, chatId, files) {
  const found = await Promise.all(files.map(file => stat(path.join(mediaDir(store, chatId), file)).then(info => info.isFile(), () => false)))
  return found.every(Boolean)
}

// ─── In a request ─────────────────────────────────────────────────────────
// A message of a request keeps its words as text in `content`; its pictures are beside it, `pictures: [{ file, chat }]`,
// so that everything that works on the words (presets, depth, 屏蔽词, the plugins' hooks) goes on as it was. The files
// are read last (loadPictures), and each protocol writes them its own way (provider-protocols).

const BLANK_INPUT = /<玩家输入>\n\s*<\/玩家输入>/
// What a message of pictures alone says: some APIs refuse one without words. In the request only, never kept.
const ASK = '请结合当前对话回应上面的图片。'
/** What stands for pictures the model does not get. */
const unseen = (/** @type {number} */ count) => (count > 1 ? `（这里有 ${count} 张图片，现在看不到了）` : '（这里有一张图片，现在看不到了）')
/** The same for a message quoted as text (an archive's last turns). */
export const pictureNote = (/** @type {any} */ node) => (picturesOn(node).length ? `（发了 ${picturesOn(node).length} 张图片）` : '')

const above = (/** @type {string} */ line, /** @type {unknown} */ text) => (String(text).trim() ? `${line}\n\n${text}` : line)

/**
 * A player's message as a request has it: { content, pictures? }.
 * @param {string} chatId
 * @param {string} content - its prompt
 * @param {{ text?: string, pictures?: SentPicture[] }} node - what the player wrote and sent
 * @param {string[]} files - those that go
 * @returns {{ content: string, pictures?: PictureRef[] }}
 */
export function pictureMessage(chatId, content, node, files) {
  const own = picturesOn(node)
  if (!own.length) return { content }
  const words = String(node.text ?? '').trim() ? content
    : BLANK_INPUT.test(content) ? content.replace(BLANK_INPUT, `<玩家输入>\n${ASK}\n</玩家输入>`)
      : content.trim() ? `${content}\n\n${ASK}` : ASK
  const left = own.length - files.length
  return {
    content: left ? above(unseen(left), words) : words,
    ...(files.length ? { pictures: files.map(file => ({ file, chat: chatId })) } : {}),
  }
}

/** The pictures of messages being made one, in order: { pictures } to spread into it, or {}. @param {({ pictures?: any[] } | null | undefined)[]} messages */
export function joinedPictures(...messages) {
  const pictures = messages.flatMap(message => message?.pictures ?? [])
  return pictures.length ? { pictures } : {}
}

/**
 * A request's messages with their pictures read: { type, data (base64) } each. Where the model cannot look at pictures
 * (`sees` false), or a file is not here, a line says there was one.
 * @template {{ pictures?: PictureRef[], content?: any }} M
 * @param {any} store
 * @param {M[]} messages
 * @param {{ sees?: boolean }} [options]
 * @returns {Promise<{ messages: (Omit<M, 'pictures'> & { pictures?: any[] })[], sent: number, left: number }>} how many pictures go and how many do not; the messages themselves when none has any
 */
export async function loadPictures(store, messages, { sees = true } = {}) {
  if (!messages?.some(message => message.pictures?.length)) return { messages, sent: 0, left: 0 }
  let sent = 0
  let left = 0
  const out = await Promise.all(messages.map(async ({ pictures, ...message }) => {
    if (!pictures?.length) return message
    const read = await Promise.all(pictures.map(async ({ file, chat }) => {
      if (!sees || !FILE.test(file)) return null
      const data = await readFile(path.join(mediaDir(store, chat), file)).catch(() => null)
      return data && { type: `image/${path.extname(file).slice(1).replace('jpg', 'jpeg')}`, data: data.toString('base64') }
    }))
    const loaded = read.filter(Boolean)
    sent += loaded.length
    left += read.length - loaded.length
    // A plugin may have made the words a list of text parts.
    const words = Array.isArray(message.content) ? message.content.map((/** @type {any} */ part) => part?.text ?? '').join('\n\n') : message.content
    return { ...message, content: loaded.length < read.length ? above(unseen(read.length - loaded.length), words) : words, ...(loaded.length ? { pictures: loaded } : {}) }
  }))
  return { messages: out, sent, left }
}
