// @ts-check
// A plugin's fetch in its background task (plans/91): made here with nobody at the page to ask, so it goes only to the
// hosts the plugin declared and never to this computer or the local network. Without a proxy it connects to the very
// address that was checked; through the app's proxy the name goes to the proxy, as for a page (relay.mjs), and a name
// this computer itself finds on the local network is refused all the same. The request and its redirects: relaySend.
import { isIP } from 'node:net'
import { promisify } from 'node:util'
import { brotliDecompress, unzip } from 'node:zlib'
import { checkedTarget } from './asset-cache.mjs'
import { msg } from './i18n.mjs'
import { withCode } from './providers.mjs'
import { publicLookup, relayMethod, relaySend, relayTarget } from './relay.mjs'

const ANSWER_MAX = 4 * 1024 * 1024
const TIMEOUT_MS = 30 * 1000
// identity is asked for; a server that compresses anyway is undone here (the plugin gets text, no browser does it).
const DECODERS = { gzip: promisify(unzip), 'x-gzip': promisify(unzip), deflate: promisify(unzip), br: promisify(brotliDecompress) }

/** What the plugin reads: error.code, as in the page's own interfaces. */
const refused = (message, code) => Object.assign(new Error(message), { code })
const unreached = (host, error) => refused(withCode(msg`后台任务连接 ${host} 没有连上：${error.message}`, error), 'network')

/** The answer's body as text, the byte order mark dropped as a browser's text() does. */
async function readText(upstream, host) {
  const tooLarge = () => refused(msg`${host} 的回答超过 ${ANSWER_MAX / 1024 / 1024} MB，已经断开`, 'too-large')
  const parts = []
  let length = 0
  for await (const part of upstream) {
    length += part.length
    if (length > ANSWER_MAX) throw tooLarge()
    parts.push(part)
  }
  let bytes = Buffer.concat(parts)
  const encoding = String(upstream.headers['content-encoding'] ?? '').trim().toLowerCase()
  // An answer without a body (to HEAD, a 204) may still name an encoding.
  if (bytes.length && encoding && encoding !== 'identity') {
    if (!Object.hasOwn(DECODERS, encoding)) throw refused(msg`${host} 用了不支持的压缩方式：${encoding}`, 'network')
    bytes = await DECODERS[encoding](bytes, { maxOutputLength: ANSWER_MAX }).catch(error => { throw error.code === 'ERR_BUFFER_TOO_LARGE' ? tooLarge() : error })
  }
  // Android's Node build has no ICU: not TextDecoder.
  return bytes.toString('utf8').replace(/^\uFEFF/, '')
}

/**
 * @param ask - { url, method, headers: [[name, value]], body: a string or null }
 * @param hosts - the hosts the plugin declared, as it runs now (none once 联网 is off).
 * @param denied - the origins the player said no to for this plugin.
 * @param proxy - the app's proxy, or null.
 * @param signal - stops it, whatever it is waiting for.
 * @param resolve, publicResolve, dial, timeoutMs - tests replace them: the name lookup, the one over HTTPS behind
 *   fake-IP DNS, the lookup a direct connection uses, the time allowed.
 * @returns {Promise<{ status: number, statusText: string, url: string, redirected: boolean, headers: [string, string][], body: string }>}
 * @throws an error whose `code` is invalid, undeclared, not-allowed, private-address, timeout, too-large, network or stopped.
 */
export async function backgroundFetch(ask, { hosts, denied = [], proxy = null, signal, resolve, publicResolve = publicLookup, dial, timeoutMs = TIMEOUT_MS }) {
  let first
  let method
  try {
    first = new URL(String(ask.url))
    method = relayMethod(ask.method)
  } catch (error) {
    throw refused(error.status ? error.message : msg`地址不对`, 'invalid')
  }
  if (!/^https?:$/.test(first.protocol)) throw refused(msg`只能转发 http 和 https 的地址`, 'invalid')

  /** Where a hop goes, checked: the first and every redirect alike. */
  const check = async url => {
    if (!hosts.includes(url.hostname)) throw refused(msg`插件没有写要连接 ${url.origin}，没有连`, 'undeclared')
    if (denied.includes(url.origin)) throw refused(msg`玩家没有允许连接 ${url.origin}，没有连`, 'not-allowed')
    const target = href => relayTarget(href, { proxy, ...(resolve ? { resolve } : {}) })
    try {
      return await (proxy ? target(url.href) : checkedTarget(url.href, { target, lookup: publicResolve }))
    } catch (error) {
      // Only the proxy can look this name up: left to it. An address written out has nothing to look up.
      if (proxy && error.unverified && !isIP(url.hostname.replace(/^\[|\]$/g, ''))) return { url, addresses: null, local: false }
      throw error.status === 403 ? refused(msg`${url.host} 指向这台电脑、局域网或保留的地址，或者查不到它实际指向哪里，后台任务不能连`, 'private-address') : unreached(url.host, error.cause ?? error)
    }
  }

  const run = async stop => {
    const payload = typeof ask.body === 'string' && ask.body ? Buffer.from(ask.body, 'utf8') : null
    const { upstream, headers, url, redirected } = await relaySend(await check(first), { method, headers: [['user-agent', 'CicaTavern'], ...(ask.headers ?? [])], payload }, {
      proxy,
      signal: stop,
      follows: next => hosts.includes(next.hostname),
      check,
      failed: (error, at) => unreached(at.host, error),
      ...(dial ? { dial } : {}),
    })
    const body = await readText(upstream, url.host).catch(error => { throw ['too-large', 'network'].includes(error.code) ? error : unreached(url.host, error) })
    return { status: upstream.statusCode, statusText: upstream.statusMessage ?? '', url: url.href, redirected, headers, body }
  }

  // Ended by the time allowed or by `signal`, in any stage (a name lookup takes no signal: it is left behind).
  const control = new AbortController()
  /** @type {Promise<never>} */
  const halted = new Promise((_, reject) => control.signal.addEventListener('abort', () => reject(control.signal.reason), { once: true }))
  const stopped = () => control.abort(refused(msg`已取消`, 'stopped'))
  const timer = setTimeout(() => control.abort(refused(msg`${first.host} 超过 ${timeoutMs / 1000} 秒没有答完，已经断开`, 'timeout')), timeoutMs)
  signal?.addEventListener('abort', stopped, { once: true })
  if (signal?.aborted) stopped()
  try {
    return await Promise.race([halted, run(control.signal)])
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stopped)
    // Whatever is still open is closed: an answer cut at 4 MB, a redirect's body never read.
    control.abort()
  }
}
