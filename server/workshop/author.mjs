// @ts-check
// 工坊 M3 (plans/19 第六节 1): the author key. An Ed25519 pair made on this device the first time the player
// publishes, kept in the data folder's workshop/author.json, its public half registered with the player's login on the
// backend. It signs each 投稿单 and each 撤回声明, so a list that passed through a mirror cannot pass anything off as
// theirs.
// The file is like a provider key: it never goes into a chat package, a backup made for someone else, an export or the
// error log, and nothing here prints it. Taken to another device as a file locked with a passphrase (exportKey).
import { createCipheriv, createDecipheriv, createPrivateKey, createPublicKey, randomBytes, scryptSync } from 'node:crypto'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { httpError, readJsonFile, writeJson } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { keyPrint, newKeyPair, signHeader } from './format.mjs'

export const KEY_FORMAT = 'cicatavern-author-key'
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

/** The key file's place in a data folder. Backups and exports leave it out (backup.mjs SECRET_FILES). */
export const authorFile = root => path.join(root, 'workshop', 'author.json')

export function createAuthorKey(root) {
  const file = authorFile(root)
  const read = async () => {
    const kept = await readJsonFile(file, null)
    return kept?.format === KEY_FORMAT && kept.publicKey && kept.privateKeyPem ? kept : null
  }
  const view = kept => (kept ? { print: keyPrint(kept.publicKey), publicKey: kept.publicKey, createdAt: kept.createdAt, formerPrints: (kept.former ?? []).map(one => keyPrint(one.publicKey)) } : null)

  return {
    /** { print, publicKey, createdAt, formerPrints } or null: never the private half. */
    async status() {
      return view(await read())
    },
    /** The key, made now when there is none. */
    async ensure() {
      const kept = await read()
      if (kept) return view(kept)
      const pair = newKeyPair()
      await writeJson(file, { format: KEY_FORMAT, version: 1, ...pair, createdAt: new Date().toISOString(), former: [] })
      return view(await read())
    },
    /** 换一把钥匙: a new pair; the old one is kept aside (it signed what was published before). */
    async rotate() {
      const kept = await read()
      const pair = newKeyPair()
      const former = kept ? [{ publicKey: kept.publicKey, until: new Date().toISOString() }, ...(kept.former ?? [])].slice(0, 20) : []
      await writeJson(file, { format: KEY_FORMAT, version: 1, ...pair, createdAt: new Date().toISOString(), former })
      return view(await read())
    },
    /** `bytes` signed with the key in use → base64. */
    async sign(bytes) {
      const kept = await read()
      if (!kept) throw httpError(400, msg`还没有作者钥匙`)
      return signHeader(bytes, kept.privateKeyPem)
    },
    /**
     * 导出钥匙: the key locked with `passphrase` (scrypt, AES-256-GCM) → the file's text. Without the passphrase the
     * file is of no use; with it, it is the key.
     */
    async exportKey(passphrase) {
      const kept = await read()
      if (!kept) throw httpError(400, msg`还没有作者钥匙`)
      if (typeof passphrase !== 'string' || passphrase.length < 8) throw httpError(400, msg`口令至少 8 个字`)
      const salt = randomBytes(16)
      const iv = randomBytes(12)
      const key = scryptSync(passphrase, salt, 32, SCRYPT)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const sealed = Buffer.concat([cipher.update(JSON.stringify({ privateKeyPem: kept.privateKeyPem, former: kept.former ?? [] }), 'utf8'), cipher.final()])
      return JSON.stringify({ format: `${KEY_FORMAT}-export`, version: 1, print: keyPrint(kept.publicKey), publicKey: kept.publicKey, kdf: 'scrypt', salt: salt.toString('base64'), iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: sealed.toString('base64') }, null, 1)
    },
    /** 导入钥匙: a file from exportKey and its passphrase; replaces the key here (the one here is kept aside). */
    async importKey(text, passphrase) {
      let file
      try {
        file = JSON.parse(String(text))
      } catch {
        throw httpError(400, msg`不是导出的作者钥匙文件`)
      }
      if (file?.format !== `${KEY_FORMAT}-export`) throw httpError(400, msg`不是导出的作者钥匙文件`)
      let inner
      try {
        const key = scryptSync(String(passphrase ?? ''), Buffer.from(file.salt, 'base64'), 32, SCRYPT)
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(file.iv, 'base64'))
        decipher.setAuthTag(Buffer.from(file.tag, 'base64'))
        inner = JSON.parse(Buffer.concat([decipher.update(Buffer.from(file.data, 'base64')), decipher.final()]).toString('utf8'))
      } catch {
        throw httpError(400, msg`口令不对，或者文件坏了`)
      }
      // The private half must be the public one's: a file put together by hand is refused.
      const publicKey = createPublicKey(createPrivateKey(inner.privateKeyPem)).export({ type: 'spki', format: 'der' }).toString('base64')
      if (publicKey !== file.publicKey) throw httpError(400, msg`钥匙文件对不上`)
      const kept = await read()
      const former = [...(kept && kept.publicKey !== publicKey ? [{ publicKey: kept.publicKey, until: new Date().toISOString() }] : []), ...(inner.former ?? [])].slice(0, 20)
      await writeJson(authorFile(root), { format: KEY_FORMAT, version: 1, publicKey, privateKeyPem: inner.privateKeyPem, createdAt: new Date().toISOString(), former })
      return view(await read())
    },
    async forget() {
      await rm(file, { force: true })
    },
  }
}
