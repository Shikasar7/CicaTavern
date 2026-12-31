// @ts-check
// Keys locked with a passphrase, inside a file the player takes elsewhere (a backup's data/sealed/keys.json, a provider
// file's `sealed`): scrypt and AES-256-GCM, as the author key's export (workshop/author.mjs, whose own format stays).
// The passphrase is kept nowhere: one forgotten costs the keys, never the rest of the file.
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from 'node:crypto'
import { promisify } from 'node:util'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

export const SEALED_FORMAT = 'cicatavern-sealed'
const VERSION = 1
const COST = { N: 1 << 15, r: 8, p: 1 }
const MAX_MEMORY = 128 * 1024 * 1024
const TAG = { authTagLength: 16 }

// Not the Sync one: on a phone it takes a while, and a reply may be being written.
/** @type {(passphrase: string, salt: Buffer, length: number, options: import('node:crypto').ScryptOptions) => Promise<Buffer>} */
const derive = promisify(scrypt)
const refused = (code, message) => Object.assign(httpError(400, message), { apiCode: code })
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** The passphrase as both sides take it ('' for none): a phone's keyboard adds a space after a word by itself. */
export const cleanPassphrase = value => String(value ?? '').normalize('NFC').trim()

/** `value` (JSON) locked with `passphrase` → the box as it goes into a file. `names`: told without the passphrase. */
export async function seal(value, passphrase, names = {}) {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = await derive(cleanPassphrase(passphrase), salt, 32, { ...COST, maxmem: MAX_MEMORY })
  const cipher = createCipheriv('aes-256-gcm', key, iv, TAG)
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return { format: SEALED_FORMAT, version: VERSION, kdf: 'scrypt', ...COST, salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64'), names }
}

/**
 * What is in `box`. Throws 400: apiCode 'passphrase' when it is wrong or missing, 'newer' when a later app made the
 * box, 'broken' when it is no box at all (no passphrase would open it).
 */
export async function unseal(box, passphrase) {
  if (!isRecord(box) || box.format !== SEALED_FORMAT || !Number.isInteger(box.version)) throw refused('broken', msg`文件里加密的密钥坏了，读不出来`)
  if (box.version > VERSION) throw refused('newer', msg`这份密钥是更新版本加密的，先更新 CicaTavern`)
  const typed = cleanPassphrase(passphrase)
  if (!typed) throw refused('passphrase', msg`文件里的密钥加了口令，要先填口令`)
  try {
    const key = await derive(typed, Buffer.from(box.salt, 'base64'), 32, { N: box.N, r: box.r, p: box.p, maxmem: MAX_MEMORY })
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'), TAG)
    decipher.setAuthTag(Buffer.from(box.tag, 'base64'))
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, 'base64')), decipher.final()]).toString('utf8'))
  } catch {
    throw refused('passphrase', msg`口令不对，或者文件坏了`)
  }
}
