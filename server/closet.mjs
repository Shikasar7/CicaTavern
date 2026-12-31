// @ts-check
// cards/<id>/closet.json: the 表情 and 动作 a player added to the cast, and the pictures of each outfit's faces (plans/85;
// what it holds: web/shared/closet.js). Changed with the 立绘 (scenes.mjs changeSprites), whose folder has its pictures.
import path from 'node:path'
import { rm } from 'node:fs/promises'
import { stylesOf } from '../web/shared/art-styles.js'
import { cleanCloset, closetPictures } from '../web/shared/closet.js'
import { cleanLive } from '../web/shared/sprite-live.js'
import { readJsonFile, writeJson } from './store.mjs'

export const CLOSET_FILE = 'closet.json'
export const closetFile = (dirs, cardId) => path.join(dirs.cards, cardId, CLOSET_FILE)
const FILE = /^[\w-]{1,64}\.(png|jpg|webp)$/

/** A picture's record with its 立绘微动 pictures and its other styles kept to what the app would write. */
export function keptPicture(record) {
  const one = value => {
    const { live: _live, styles: _styles, ...rest } = value
    const live = cleanLive(value.live)
    return live ? { ...rest, live } : rest
  }
  const styles = Object.fromEntries(Object.entries(stylesOf(record)).filter(([, value]) => FILE.test(value?.file ?? '')).map(([id, value]) => [id, one(value)]))
  return { ...one(record), ...(Object.keys(styles).length ? { styles } : {}) }
}

/** The card's closet as it may be used: { moods, own, dressed }, of the people and outfits still in its cast. */
export async function readCloset(dirs, cardId, roster) {
  return cleanCloset(await rawCloset(dirs, cardId).catch(() => null), roster, keptPicture)
}

/** closet.json as it stands, or null; a read that fails is thrown (scenes.mjs changes it: nothing may be written over it then). */
export const rawCloset = (dirs, cardId) => readJsonFile(closetFile(dirs, cardId), null)

/** Saved whole; with nothing in it the file goes. */
export async function writeCloset(dirs, cardId, { moods = {}, own = {}, dressed = {} }) {
  const empty = !Object.values(moods).some(list => list?.length) && !closetPictures({ own, dressed }).length
  if (empty) await rm(closetFile(dirs, cardId), { force: true })
  else await writeJson(closetFile(dirs, cardId), { moods, own, dressed })
}
