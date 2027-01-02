// @ts-check
// The .cicaaddon file (官方附加包): a part of the app that not everybody wants, given out on its own by the people who make
// the app. It runs in the server, with all the server can do, so only what they signed is taken: there is no way to
// install anybody else's (that is what 插件 and 扩展 are for).
//
//   { "format": "cicatavern-addon", "payload": "<base64>", "signature": "<base64>" }
//
// The payload is JSON: { schema, id, provider, release, api, platforms, words: { zh, en, 'zh-Hant' }, main, files: { name: text } }.
// `provider` is the id its models' names begin with, known while it is switched off too.
// The signature is of its very bytes behind SIGNED_AS, so nothing signed with the same key for another purpose
// (latest.json) passes as one, nor one of these as that.
import { createHash, createPrivateKey, sign } from 'node:crypto'
import { verifyLatest } from './update/release.mjs'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

export const ADDON_FORMAT = 'cicatavern-addon'
export const ADDON_SCHEMA = 1
/** What an add-on is given and what is asked of it (addons.mjs). Raised when either changes so that an older one would not work. */
export const ADDON_API = 1
export const MAX_ADDON = 4 * 1024 * 1024
export const ADDON_ID = /^(?!(?:con|prn|aux|nul|com\d|lpt\d)$)[a-z0-9][a-z0-9-]{1,39}$/
const SIGNED_AS = Buffer.from('cicatavern.addon.v1\n')
const FILE = /^(?!(?:con|prn|aux|nul|com\d|lpt\d)\.)[a-z0-9][a-z0-9-]{0,59}\.(?:mjs|txt)$/
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

/** @typedef {{ name: string, about: string, notice: string[] }} AddonWords */
/** @typedef {{ id: string, provider: string, release: string, api: number, platforms: string[], words: Record<string, AddonWords>, main: string, files: Record<string, string>, print: string }} Addon */

/** @param {string} code @param {string} message */
export const refused = (code, message, status = 400) => Object.assign(httpError(status, message), { apiCode: code })
const isRecord = (/** @type {any} */ value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const signedBytes = (/** @type {Buffer} */ payload) => Buffer.concat([SIGNED_AS, payload])

/** What is wrong with a payload, or ''. For the one who makes the file as much as for the one who reads it. @param {any} data */
export function addonProblem(data) {
  if (!isRecord(data)) return 'not an object'
  if (data.schema !== ADDON_SCHEMA) return 'schema'
  if (typeof data.id !== 'string' || !ADDON_ID.test(data.id)) return 'id'
  if (typeof data.provider !== 'string' || !ADDON_ID.test(data.provider)) return 'provider'
  if (typeof data.release !== 'string' || !/^\d+\.\d+\.\d+$/.test(data.release)) return 'release'
  if (!Number.isInteger(data.api) || data.api < 1) return 'api'
  if (!Array.isArray(data.platforms) || !data.platforms.length || data.platforms.some((/** @type {any} */ one) => typeof one !== 'string')) return 'platforms'
  if (!isRecord(data.words) || !data.words.zh || !data.words.en) return 'words'
  for (const said of Object.values(data.words)) {
    if (!isRecord(said) || !said.name || [said.name, said.about].some(one => typeof one !== 'string')) return 'words'
    if (!Array.isArray(said.notice) || said.notice.some((/** @type {any} */ one) => typeof one !== 'string')) return 'words'
  }
  if (!isRecord(data.files) || Object.entries(data.files).some(([name, text]) => !FILE.test(name) || typeof text !== 'string')) return 'files'
  if (typeof data.main !== 'string' || !data.main.endsWith('.mjs') || !Object.hasOwn(data.files, data.main)) return 'main'
  return ''
}

/** A payload signed with a PKCS#8 PEM key → the file's bytes. @param {any} data @param {string} privateKeyPem */
export function packAddon(data, privateKeyPem) {
  const problem = addonProblem(data)
  if (problem) throw new Error(`the add-on's ${problem} is not right`)
  const payload = Buffer.from(JSON.stringify(data), 'utf8')
  const signature = sign(null, signedBytes(payload), createPrivateKey(privateKeyPem))
  const bytes = Buffer.from(`${JSON.stringify({ format: ADDON_FORMAT, payload: payload.toString('base64'), signature: signature.toString('base64') })}\n`, 'utf8')
  if (bytes.length > MAX_ADDON) throw new Error('the add-on is too large')
  return bytes
}

/**
 * A file's add-on, once its signature holds; throws, in the player's words, on one that is not ours or not for here.
 * Nothing the payload says is looked at before the signature, but which kind of file it is.
 * @param {Buffer} bytes @param {{ publicKey: string, platform?: string }} options
 * @returns {Addon}
 */
export function readAddon(bytes, { publicKey, platform = process.platform }) {
  const notOne = () => refused('not-addon', msg`这不是官方附加包的文件，或者没有下载完整`)
  if (!bytes.length || bytes.length > MAX_ADDON) throw notOne()
  let outer
  try {
    outer = JSON.parse(bytes.toString('utf8'))
  } catch {
    throw notOne()
  }
  if (outer?.format !== ADDON_FORMAT || ![outer.payload, outer.signature].every(one => typeof one === 'string' && BASE64.test(one))) throw notOne()
  const payload = Buffer.from(outer.payload, 'base64')
  if (!verifyLatest(signedBytes(payload), outer.signature, publicKey)) throw refused('bad-signature', msg`这个附加包不是 CicaTavern 官方发布的，或者文件被改过，不能安装。到官方发布页重新下载。`, 403)
  let data
  try {
    data = JSON.parse(payload.toString('utf8'))
  } catch {
    throw notOne()
  }
  if (data?.schema > ADDON_SCHEMA || data?.api > ADDON_API) throw refused('needs-app', msg`这个附加包要更新版本的 CicaTavern，先更新应用`)
  if (addonProblem(data)) throw notOne()
  if (data.api < ADDON_API) throw refused('too-old', msg`这个附加包是给旧版 CicaTavern 做的，到官方发布页下载新的`)
  if (!data.platforms.includes(platform)) throw refused('not-here', msg`这个附加包不能在这台电脑的系统上用`)
  const { id, provider, release, api, platforms, words, main, files } = data
  return { id, provider, release, api, platforms, words, main, files, print: createHash('sha256').update(payload).digest('hex').slice(0, 16) }
}
