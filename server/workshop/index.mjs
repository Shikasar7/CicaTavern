// 工坊 (plans/19, M1): browse, install, update and roll back what a signed source lists. Only reads:
// nothing here uploads anything, and nothing connects before the player has read the first page and
// said yes (agree). All of it goes through the app's 网络代理; the page never connects out itself.
//
// The data folder's workshop/:
//   sources.json    the player's yes, 显示 15+ 内容, and per source the highest serial seen
//   installed.json  what was installed from where: version, the file's SHA-256, the local copy and its
//                   fingerprint then (to tell 本地改过), the versions before, a malicious warning shown
//   cache/<source>/ the last verified source.json and its signature, shards, 下架表, files and pictures,
//                   each under its SHA-256 (pictures under their path's)
//
// A SOURCE NEVER DELETES OR CHANGES ANYTHING OF THE PLAYER'S. What its 下架表 can do is mark an
// installed item (下架, and for malicious ones a warning shown once); updates, rollbacks, removals
// and the undo happen only when the player asks for them (test/workshop.test.mjs).
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, readFileSync } from 'node:fs'
import { mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { AsyncLocalStorage } from 'node:async_hooks'
import { agentFor } from '../providers.mjs'
import { keptAgent, staleReuse } from './agents.mjs'
import { tuned } from '../update/content/tune.mjs'
import { httpError, readJsonFile, writeJson } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { compareVersions } from '../update/release.mjs'
import { readPackage } from '../extension-format.mjs'
import { moreAccess, sameAccess } from '../../web/shared/extension-access.js'
import { scanCard, scanPromptCode, unionScripts } from './scan.mjs'
import { abilityPlan, cleanPluginFile } from '../plugins.mjs'
import { addedBy, upgradeDiff } from '../../web/shared/abilities.js'
import { cardFileOfPackFile, checkCicapack } from './publish.mjs'
import { diskFile, hashFile } from './zip-source.mjs'
import { deltaTo } from './delta.mjs'
import { applyMod, createLayers, modAsCard, readModFile } from './mods.mjs'
import { parseCardFile, writeCardPng } from '../cards.mjs'
import { createPrintBook } from './print-book.mjs'
import { ABYSS_OPEN, badSourcesOf, isOfficial, keyPrint, OFFICIAL_ADULT, RATINGS, thirdPartyId } from './format.mjs'
import { appFeatures, cardPrint, checkAuthor, checkRequires, cleanAuthors, cleanHeader, cleanItem, cleanRevoked, DAY_MS, fileKind, fileUrl, HEADER_FILE, MAX_HEADER, MAX_PICTURE, maxFileOf, MAX_SHARD, OFFICIAL, OFFICIAL_MAX_PACK_FILE, packLike, revokedFor, runsCode, scriptSigns, SIGNATURE_FILE, sha256, sourceUrl, verifyHeader, versionInRange } from './format.mjs'

const TIMEOUT_MS = 20_000
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
const isLoopbackUrl = href => {
  try {
    return LOOPBACK.has(new URL(href).hostname)
  } catch {
    return false
  }
}
const KEEP_VERSIONS = 3
// After the first address's listing holds, how long the others are waited for (newestHeader: the highest serial wins).
const HEADER_GRACE = 4000
// An official source's listing and its signature are uploaded one after the other, and a CDN keeps each up to 300 s
// (scripts/workshop-adult-publish.mjs): a pair that does not match is first taken as caught mid-update. Fetched once
// more after SIGNATURE_RETRY_MS; still wrong with a verified listing kept, said as 正在更新 until it has been wrong
// for LISTING_SETTLE_MS (past the CDN's 300 s), and only then as tampered with. What is used never changes: a listing
// that does not verify is never taken. A third-party source stays strict.
const SIGNATURE_RETRY_MS = 5000
// A 文件包 or mod bigger than this keeps only one older version in the cache (pruneFiles).
const BIG_KEPT = 100 * 1024 * 1024
const LISTING_SETTLE_MS = 6 * 60 * 1000
// The backend's numbers are a snapshot an hour (UTC hours; the user 2026-12-11: a new like shows within the hour).
const HOUR_MS = 60 * 60 * 1000
const hourStart = time => Math.floor(time / HOUR_MS) * HOUR_MS
// A read of the numbers that failed is tried again no sooner than this, however often the list is read.
const COUNTS_RETRY_MS = 5 * 60 * 1000

/** A source the app may use: the official one, or (tests, a local test instance) one whose addresses are all on this machine. */
export function usableSource(source) {
  if (!source || !Array.isArray(source.addresses) || !source.addresses.length) return false
  return source.addresses.every(address => typeof address.base === 'string' && (address.base.startsWith('https://') || isLoopbackUrl(address.base)) && (!address.files || address.files.startsWith('https://') || isLoopbackUrl(address.files)))
}

/**
 * The sources this app reads: the official one; a test instance may put a local one in its place
 * (CICATAVERN_WORKSHOP_SOURCE: a JSON file with { keys, addresses }, every address on this machine).
 */
export function defaultSources(env = process.env) {
  const file = env.CICATAVERN_WORKSHOP_SOURCE
  if (!file) return [OFFICIAL]
  try {
    const local = JSON.parse(readFileSync(file, 'utf8'))
    const source = { ...OFFICIAL, keys: local.keys, addresses: local.addresses, ratings: local.ratings ?? OFFICIAL.ratings }
    if (!usableSource(source) || !source.addresses.every(address => isLoopbackUrl(address.base))) throw new Error('only addresses on this machine')
    return [source]
  } catch (error) {
    console.warn(`[CicaTavern] CICATAVERN_WORKSHOP_SOURCE not used: ${error.message}`)
    return [OFFICIAL]
  }
}

/**
 * The official 成人源: its key, no address (the backend says where). A test instance may give a local one in the same
 * file as CICATAVERN_WORKSHOP_SOURCE: { …, adult: { keys, addresses } }, every address on this machine.
 */
export function defaultAdult(env = process.env) {
  const file = env.CICATAVERN_WORKSHOP_SOURCE
  if (!file) return OFFICIAL_ADULT
  try {
    const local = JSON.parse(readFileSync(file, 'utf8')).adult
    if (!local) return OFFICIAL_ADULT
    const source = { ...OFFICIAL_ADULT, keys: local.keys, addresses: local.addresses }
    if (!usableSource(source) || !source.addresses.every(address => isLoopbackUrl(address.base))) throw new Error('only addresses on this machine')
    return source
  } catch (error) {
    console.warn(`[CicaTavern] CICATAVERN_WORKSHOP_SOURCE adult not used: ${error.message}`)
    return OFFICIAL_ADULT
  }
}

/** The longest a small file (a listing, a shard, a card's PNG, a pack's JSON) may take, redirects and all. */
export const SMALL_TOTAL_MS = 60_000

/**
 * One GET → { status, bytes }, up to `max` bytes. https, or http on this machine (tests). Redirects followed. Its
 * headers within `headersTimeoutMs`, the whole within `totalMs` from the first request, else it gives up; `signal`
 * stops it at any point (the reviewer's L5 on e0a4c7f: a source that drips held the install queue for good).
 */
function get(href, { proxy, max, signal = null, headersTimeoutMs = HEADERS_TIMEOUT_MS, totalMs = SMALL_TOTAL_MS, startedAt = Date.now(), retried = false }, hops = 0) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error('aborted'))
    const url = new URL(href)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) return reject(new Error(msg`不安全的地址：${url.origin}`))
    const lib = url.protocol === 'https:' ? https : http
    let res = null
    let settled = false
    const finish = (ok, value) => {
      if (settled) return
      settled = true
      clearTimeout(waiting)
      clearTimeout(total)
      signal?.removeEventListener('abort', onAbort)
      ;(ok ? resolve : reject)(value)
    }
    const stop = error => {
      res?.destroy()
      req.destroy()
      finish(false, error)
    }
    const onAbort = () => stop(signal.reason ?? new Error('aborted'))
    // Listings, pictures and small files on kept connections (agents.mjs); big downloads go by openGet, apart.
    const req = lib.get(url, { agent: keptAgent(url, proxy, 'source'), timeout: TIMEOUT_MS, headers: { 'user-agent': 'CicaTavern-workshop', accept: '*/*' } }, answer => {
      res = answer
      clearTimeout(waiting)
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume()
        if (hops >= 5) return finish(false, new Error(msg`重定向太多次`))
        return get(new URL(res.headers.location, url).href, { proxy, max, signal, headersTimeoutMs, totalMs, startedAt }, hops + 1).then(value => finish(true, value), error => finish(false, error))
      }
      const chunks = []
      let length = 0
      res.on('data', chunk => {
        length += chunk.length
        if (length > max) stop(new Error(msg`文件太大`))
        else chunks.push(chunk)
      })
      res.on('end', () => finish(true, { status: res.statusCode, bytes: Buffer.concat(chunks) }))
      res.on('error', error => finish(false, error))
      res.on('close', () => finish(false, Object.assign(new Error(msg`连接断了`), { network: true })))
    })
    const waiting = setTimeout(() => stop(Object.assign(new Error(msg`网络超时`), { network: true })), headersTimeoutMs)
    const total = setTimeout(() => stop(Object.assign(new Error(msg`网络超时`), { network: true })), Math.max(0, startedAt + totalMs - Date.now()))
    signal?.addEventListener('abort', onAbort, { once: true })
    req.on('timeout', () => stop(Object.assign(new Error(msg`网络超时`), { network: true })))
    req.on('error', error => {
      // A kept connection the server had just closed: once more on a new one.
      if (!res && !retried && !settled && staleReuse(req, error)) {
        settled = true
        clearTimeout(waiting)
        clearTimeout(total)
        signal?.removeEventListener('abort', onAbort)
        get(href, { proxy, max, signal, headersTimeoutMs, totalMs, startedAt, retried: true }, hops).then(resolve, reject)
        return
      }
      finish(false, error)
    })
  })
}

/** How long a request may wait for its response's headers (a server that drips them is not waited on for ever). */
export const HEADERS_TIMEOUT_MS = 30_000

/**
 * One GET's response as it arrives (redirects followed), with extra request `headers`. https, or http on this machine.
 * `signal` stops it at any point, every redirect included (with signal.reason); no headers within `headersTimeoutMs`
 * and it gives up.
 */
function openGet(href, { proxy, headers = {}, signal = null, headersTimeoutMs = HEADERS_TIMEOUT_MS }, hops = 0) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const url = new URL(href)
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) return reject(Object.assign(new Error(msg`不安全的地址：${url.origin}`), { final: true }))
    const lib = url.protocol === 'https:' ? https : http
    let waiting = null
    const onAbort = () => req.destroy(signal.reason)
    const settle = () => {
      clearTimeout(waiting)
      signal?.removeEventListener('abort', onAbort)
    }
    const req = lib.get(url, { agent: agentFor(url, proxy), timeout: TIMEOUT_MS, headers: { 'user-agent': 'CicaTavern-workshop', accept: '*/*', ...headers } }, res => {
      settle()
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume()
        if (hops >= 5) return reject(Object.assign(new Error(msg`重定向太多次`), { final: true }))
        return resolve(openGet(new URL(res.headers.location, url).href, { proxy, headers, signal, headersTimeoutMs }, hops + 1))
      }
      resolve(res)
    })
    waiting = setTimeout(() => req.destroy(Object.assign(new Error(msg`网络超时`), { network: true })), headersTimeoutMs)
    signal?.addEventListener('abort', onAbort, { once: true })
    req.on('timeout', () => req.destroy(Object.assign(new Error(msg`网络超时`), { network: true })))
    req.on('error', error => {
      settle()
      reject(error)
    })
  })
}

/** The free room on the disk that holds `dir` (bytes). */
async function freeSpaceOf(dir) {
  const info = await statfs(dir)
  return Number(info.bavail) * Number(info.bsize)
}

/** How many ended installs and updates the 下载列表 keeps. */
const TASKS_KEPT = 30
/** How many times a big download is tried at one address (taken up again where it stopped when the server can). */
const DOWNLOAD_TRIES = 3
/**
 * The slowest a big download may be: fewer than MIN_RATE bytes a second over RATE_WINDOW_MS and this try is dropped
 * (what came is kept, and the next try asks for the rest): a server that drips a byte now and then would otherwise
 * hold every install behind it, and a short dip on a phone's link costs only a try. DEADLINE_RATE sets the hard bound
 * on the whole download (bigFileOf: at least 10 minutes, else twice its size at this rate).
 */
export const MIN_RATE = 8 * 1024
export const RATE_WINDOW_MS = 60_000
export const DEADLINE_RATE = 32 * 1024
/** A resumed try that added at least this much (or 1% of the file) does not count against DOWNLOAD_TRIES. */
const PROGRESS_BYTES = 1024 * 1024
/** The most fetched for one file, every try together, in times its size (or the most it may weigh). */
const BUDGET_TIMES = 3

const cancelledError = () => Object.assign(new Error(msg`已取消下载`), { code: 'cancelled' })
const lateError = () => Object.assign(new Error(msg`下载太久了，停了下来`), { code: 'deadline' })

/**
 * A big file (a 文件包 or a mod: up to 500 MB from the official sources) from each of `urls` in turn into `dest`,
 * never whole in memory: written as it arrives to `dest`.part, its SHA-256 taken from the file as written, renamed
 * into place only when that is `sha`. A try cut off or too slow keeps what came, and the next asks for the rest with a
 * Range for the same file (If-Range; a server that does not take it starts again), DOWNLOAD_TRIES times at each
 * address; a resumed file that does not hold, a 416, or a part file taken away before the rename gets one more try
 * from the start. No more than `size` (the listing's; unknown: the most it may weigh) is taken. `signal` (取消) and
 * `deadline` (a time) stop it at any point, waiting for an answer's headers included. What was written of one that
 * fails is deleted. → resolves, or throws: with each address's reason, or { code: 'cancelled' | 'deadline' }.
 * @param onProgress - (bytes so far), for the page.
 */
export async function downloadTo(urls, dest, { sha, max, size = null, proxy = null, onProgress = () => {}, retryMs = 1000, signal = null, minRate = MIN_RATE, rateWindowMs = RATE_WINDOW_MS, deadline = Infinity, headersTimeoutMs = HEADERS_TIMEOUT_MS }) {
  const part = `${dest}.part`
  // A listing that gives no size (or 0) is taken as not saying: the most the file may weigh.
  const cap = Number.isFinite(size) && size > 0 ? Math.min(max, size) : max
  const reasons = [], failures = []
  // One stop for 取消 and the deadline, from before the first request to the end.
  const stop = new AbortController()
  const cancel = () => stop.abort(cancelledError())
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  const late = Number.isFinite(deadline) ? setTimeout(() => stop.abort(lateError()), Math.max(0, deadline - Date.now())) : null
  const stopped = () => (stop.signal.aborted ? stop.signal.reason : null)
  // All that is fetched for this one file, every try and address together, at most BUDGET_TIMES its size: a server
  // that starts over at each try and breaks off a little later each time is stopped, not followed for ever (the
  // reviewer's M2-a on 6c9102d: 819 MiB fetched for a 40 MiB file).
  const budget = BUDGET_TIMES * cap
  let fetched = 0
  const pause = ms => new Promise(resolve => {
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      stop.signal.removeEventListener('abort', done)
      resolve()
    }
    stop.signal.addEventListener('abort', done, { once: true })
  })
  try {
    for (const url of urls) {
      let lastError = null
      // The first answer's ETag (strong) or Last-Modified: a Range is only for the same file.
      let validator = ''
      // The file on disk was put together from more than one answer; the one try from the start was used.
      let pieced = false
      let fresh = false
      let tries = DOWNLOAD_TRIES
      for (let attempt = 1; attempt <= tries; attempt++) {
        if (attempt > 1) await pause(retryMs)
        if (stopped()) throw stopped()
        let res = null
        let timer = null
        const onStop = () => res?.destroy(stop.signal.reason)
        // What is on disk already: from a try before, or from the address before (asked for the rest here too; a file
        // that does not hold after that is fetched once more from the start).
        let have = 0
        // This try took up where the file stopped (206): only such a try's progress is not counted as a try.
        let resumedNow = false
        try {
          have = await stat(part).then(info => info.size, () => 0)
          res = await openGet(url, { proxy, signal: stop.signal, headersTimeoutMs, headers: have ? { range: `bytes=${have}-`, ...(validator ? { 'if-range': validator } : {}) } : {} })
          if (stopped()) throw stopped()
          stop.signal.addEventListener('abort', onStop, { once: true })
          if (res.statusCode === 416) {
            // The part on disk is not the start of what is there now: once more, from the start.
            res.resume()
            await rm(part, { force: true })
            if (!fresh) {
              fresh = true
              tries = Math.max(tries, attempt + 1)
            }
            throw new Error('HTTP 416')
          }
          const resumed = have > 0 && res.statusCode === 206 && String(res.headers['content-range'] ?? '').startsWith(`bytes ${have}-`)
          resumedNow = resumed
          if (!resumed && res.statusCode !== 200) throw Object.assign(new Error(`HTTP ${res.statusCode}`), { httpStatus: res.statusCode, final: res.statusCode >= 400 && res.statusCode < 500 })
          if (!resumed) {
            const etag = String(res.headers.etag ?? '')
            validator = etag && !etag.startsWith('W/') ? etag : String(res.headers['last-modified'] ?? '')
            pieced = false
            if (Number(res.headers['content-length']) > cap) throw Object.assign(new Error(cap < max && Number(res.headers['content-length']) <= max ? msg`文件比清单里写的大` : msg`文件太大`), { final: true })
          } else pieced = true
          const hash = createHash('sha256')
          let got = 0
          if (resumed) {
            for await (const chunk of createReadStream(part, { highWaterMark: 1024 * 1024 })) hash.update(chunk)
            got = have
          }
          // Too slow over the window: this try is dropped, what came is kept for the next.
          const started = Date.now()
          const samples = [{ at: started, got }]
          timer = setInterval(() => {
            const at = Date.now()
            samples.push({ at, got })
            while (samples.length > 2 && samples[1].at <= at - rateWindowMs) samples.shift()
            if (at - started >= rateWindowMs && got - samples[0].got < (minRate * rateWindowMs) / 1000) res.destroy(new Error(msg`下载太慢，停了下来`))
          }, Math.max(20, Math.min(5000, rateWindowMs / 4)))
          const counter = new Transform({
            transform(chunk, _, next) {
              fetched += chunk.length
              if (fetched > budget) {
                stop.abort(Object.assign(new Error(msg`下了比文件大好几倍的量还没下完，停了下来`), { code: 'budget' }))
                return next(stop.signal.reason)
              }
              got += chunk.length
              if (got > cap) return next(Object.assign(new Error(cap < max && got <= max ? msg`文件比清单里写的大` : msg`文件太大`), { final: true, badContent: true }))
              hash.update(chunk)
              onProgress(got)
              next(null, chunk)
            },
          })
          await pipeline(res, counter, createWriteStream(part, { flags: resumed ? 'a' : 'w' }))
          if (hash.digest('hex') !== sha) {
            // Put together from two answers that were not the same file: once more, from the start.
            if (pieced && !fresh) {
              fresh = true
              tries = Math.max(tries, attempt + 1)
              await rm(part, { force: true })
              throw new Error(msg`指纹对不上，文件可能被人改过`)
            }
            throw Object.assign(new Error(msg`指纹对不上，文件可能被人改过`), { final: true, badContent: true })
          }
          try {
            await rename(part, dest)
          } catch (error) {
            // The part file was taken away before it could be put in place: once more, from the start.
            if (error.code !== 'ENOENT' || fresh) throw Object.assign(error, { final: true })
            fresh = true
            tries = Math.max(tries, attempt + 1)
            throw new Error(msg`下载的文件不见了，重新下载`)
          }
          return
        } catch (error) {
          res?.destroy()
          if (stopped()) throw stopped()
          lastError = error
          if (error.final) break
          // A try that took up where the file stopped and got somewhere (a slow stretch, a dropped link an hour into
          // 500 MB) is not one of the tries. One that started over (200) is, however far it got: else a server that
          // ignores Range and breaks off later each time is fetched again and again. The deadline, 取消 and the budget
          // stay the bounds.
          const now = await stat(part).then(info => info.size, () => 0)
          if (resumedNow && now - have >= Math.max(PROGRESS_BYTES, Number.isFinite(size) && size > 0 ? size / 100 : 0)) tries++
        } finally {
          clearInterval(timer)
          stop.signal.removeEventListener('abort', onStop)
        }
      }
      // What came is kept for the next address (it asks for the rest), unless what came was wrong.
      if (lastError?.badContent) await rm(part, { force: true }).catch(() => {})
      failures.push(lastError)
      reasons.push(`${hostOf(url)}：${lastError?.message ?? ''}`)
    }
    // Every address tried: the run is over, and what it wrote goes.
    await rm(part, { force: true }).catch(() => {})
  } catch (error) {
    await rm(part, { force: true }).catch(() => {})
    throw error
  } finally {
    clearTimeout(late)
    signal?.removeEventListener('abort', cancel)
  }
  throw Object.assign(new Error(reasons.join('；') || msg`现在连不上工坊`), { failures })
}

/**
 * Parts of the one file of `size` bytes at `urls`, for an update by its changed parts (delta.mjs): { fetchRange(from,
 * to), stopped, close }. A part cut off or too slow is taken up where it stopped, DOWNLOAD_TRIES times at each address,
 * the one that answered last first; a server that does not give exactly the part asked for is passed over. `signal` and
 * `deadline` as downloadTo's, and so is the most fetched in all.
 */
export function rangesOf(urls, { size, proxy = null, signal = null, deadline = Infinity, retryMs = 1000, minRate = MIN_RATE, rateWindowMs = RATE_WINDOW_MS, headersTimeoutMs = HEADERS_TIMEOUT_MS } = {}) {
  const stop = new AbortController()
  const cancel = () => stop.abort(cancelledError())
  if (signal?.aborted) cancel()
  signal?.addEventListener('abort', cancel, { once: true })
  const late = Number.isFinite(deadline) ? setTimeout(() => stop.abort(lateError()), Math.max(0, deadline - Date.now())) : null
  const stopped = () => (stop.signal.aborted ? stop.signal.reason : null)
  let first = 0
  let fetched = 0
  async function* fetchRange(from, to) {
    let at = from
    let lastError = null
    for (let i = 0; i < urls.length; i++) {
      const which = (first + i) % urls.length
      for (let left = DOWNLOAD_TRIES; left > 0; left--) {
        if (lastError) await new Promise(resolve => setTimeout(resolve, retryMs))
        if (stopped()) throw stopped()
        const before = at
        let res = null
        let timer = null
        const onStop = () => res?.destroy(stop.signal.reason)
        try {
          res = await openGet(urls[which], { proxy, signal: stop.signal, headersTimeoutMs, headers: { range: `bytes=${at}-${to - 1}` } })
          if (stopped()) throw stopped()
          stop.signal.addEventListener('abort', onStop, { once: true })
          if (res.statusCode !== 206 || String(res.headers['content-range'] ?? '') !== `bytes ${at}-${to - 1}/${size}`) throw Object.assign(new Error(`HTTP ${res.statusCode}`), { final: true })
          let seen = at
          timer = setInterval(() => {
            if (at - seen < (minRate * rateWindowMs) / 1000) res.destroy(new Error(msg`下载太慢，停了下来`))
            seen = at
          }, rateWindowMs)
          for await (const chunk of res) {
            fetched += chunk.length
            if (at + chunk.length > to || fetched > BUDGET_TIMES * size) throw Object.assign(new Error(msg`文件比清单里写的大`), { final: true })
            at += chunk.length
            yield chunk
          }
          if (at === to) {
            first = which
            return
          }
          throw new Error('cut off')
        } catch (error) {
          if (stopped()) throw stopped()
          lastError = error
          if (error.final) break
          if (at - before >= PROGRESS_BYTES) left++
        } finally {
          clearInterval(timer)
          stop.signal.removeEventListener('abort', onStop)
          res?.destroy()
        }
      }
    }
    throw lastError ?? new Error('no address')
  }
  return {
    fetchRange, stopped,
    close: () => {
      clearTimeout(late)
      signal?.removeEventListener('abort', cancel)
    },
  }
}

/** A try that never got through to the server. */
const notReached = error => Boolean(error?.network || /^(?:EAI_AGAIN|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EPIPE)$/.test(error?.code))

const errorText = error => String(error?.code ?? error?.cause?.code ?? error?.message ?? error).slice(0, 120)
const hostOf = href => {
  try {
    return new URL(href).host
  } catch {
    return ''
  }
}

// What was installed from a file on this device (a mod tried before it is handed in, 第三期 1): its records' source.
// Nobody reviewed it; it has no listing, no updates, and is never counted.
export const LOCAL_SOURCE = 'local'

function failure(status, message, extra = {}) {
  return Object.assign(httpError(status, message), extra)
}

/** The pictures a source may serve: their first bytes say which. */
function pictureType(bytes) {
  if (bytes.length > 8 && bytes.readUInt32BE(0) === 0x89504e47) return 'image/png'
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  if (bytes.length > 6 && bytes.toString('ascii', 0, 4) === 'GIF8') return 'image/gif'
  return null
}

/**
 * @param local - server/workshop/local.mjs: puts files where the app keeps them, reads them back.
 * @param sources - [{ id, keys, addresses, ratings }]; the official one unless a test says otherwise.
 * @param proxy - the app's proxy right now, or null.
 * @param adult - the official 成人源 (its key; addresses only where a test gives them).
 * @param adultAddresses - () → where the 成人源 is, asked of the backend once the player has confirmed being an adult.
 * @param tune - () → the parameters of this run (server/update/content/tune.mjs).
 * @param adultOffered - whether this platform offers the 成人源 at all (plans/19 十.7).
 * @param extensions - whether this edition of the app has 扩展 (edition.mjs): where it has not, none is listed at all.
 * @param report - (ids) → the anonymous 安装计数, sent after an install (unless the player turned it off).
 * @param stats - (kind: 'normal' | 'adult') → the backend's stats.json, or null.
 */
// Opening the workshop window reads the sources again once the last read is older than this (the player chose 1 hour).
export const OPEN_REFRESH_MS = 60 * 60 * 1000

export function createWorkshop({ store, local, version, edition = 'personal', extensions: extensionsOffered = false, sources: base = [OFFICIAL], adult = OFFICIAL_ADULT, adultAddresses = async () => null, tune = tuned, adultOffered = true, abyssAvailable = ABYSS_OPEN, report = async () => {}, stats = async () => null, proxy = () => null, now = () => Date.now(), signatureRetryMs = SIGNATURE_RETRY_MS, freeSpace = freeSpaceOf, downloadRetryMs = 1000, downloadLimits = { minRate: MIN_RATE, rateWindowMs: RATE_WINDOW_MS }, smallLimits = {} }) {
  // The sources read now: the official one(s) given, the 成人源 once turned on, the third-party ones added (第九节).
  // One array, changed in place whenever the player's settings are read.
  const sources = [...base]
  // Use the same address pairs at opt-in and on explicit repair. Never retain a
  // files URL by itself, or feed malformed preferences to the download queue.
  function adultPairs(list) {
    const pairs = new Map()
    const valid = value => {
      if (typeof value !== 'string') return false
      try {
        const url = new URL(value)
        return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopbackUrl(value))
      } catch { return false }
    }
    for (const address of Array.isArray(list) ? list : []) {
      if (!valid(address?.base) || (address.files != null && !valid(address.files))) continue
      const { base, files } = address
      pairs.set(JSON.stringify([base, files]), { name: String(address.name ?? '').slice(0, 40), base, ...(files ? { files } : {}) })
      if (pairs.size === 4) break
    }
    return [...pairs.values()]
  }
  const syncSources = prefs => {
    const adultOn = prefs.adult === true && adultOffered
    const adultSource = adultOn ? { ...adult, addresses: adult.addresses?.length ? adult.addresses : adultPairs(prefs.adultAddresses) } : null
    const third = (prefs.thirdParty ?? []).map(one => ({ id: thirdPartyId(one.print), keys: [one.publicKey], addresses: [{ name: one.name || hostOf(one.base), base: one.base }], ratings: one.ratings, thirdParty: true, label: one.name }))
    sources.splice(0, sources.length, ...base, ...(adultSource ? [adultSource] : []), ...third)
  }
  const dir = path.join(store.dirs.root, 'workshop')
  const prefsFile = path.join(dir, 'sources.json')
  const installedFile = path.join(dir, 'installed.json')
  const cacheOf = id => path.join(dir, 'cache', id)
  const features = appFeatures(edition, { extensions: extensionsOffered })
  // Per source, what its last verified header says: { header, items: Map, revoked, address, from, at, expired }.
  const loaded = new Map()
  let refreshing = null
  let started = false
  // One install, update, rollback or removal at a time.
  let queue = Promise.resolve()
  // The files (by SHA-256) a task under way has fetched or read: not pruned from the cache until that task is done
  // (the reviewer's M1 on e3e140a: a prune from elsewhere took a file away between its download and its use). Counted:
  // each task holds its own (holding), so one ending lets go of only what it took, inside the queue or out of it.
  const inUse = new Map()
  const held = new AsyncLocalStorage()
  const hold = sha => {
    const mine = held.getStore()
    if (!mine) return
    mine.push(sha)
    inUse.set(sha, (inUse.get(sha) ?? 0) + 1)
  }
  // `ticket`: the page's name for the request (install, update), carried to its downloads so it finds every one of
  // them, a dependency's too (downloads()).
  // `since`: when it was asked for, which for one in the queue is before its turn (askAddresses).
  const holding = (work, ticket = '', since = now()) => {
    // Its own stop too: 取消 of one of its downloads stops its small fetches as well (checked).
    const mine = Object.assign([], { ticket, since, controller: new AbortController() })
    return held.run(mine, async () => {
      try {
        return await work()
      } finally {
        for (const sha of mine) {
          const left = (inUse.get(sha) ?? 1) - 1
          if (left > 0) inUse.set(sha, left)
          else inUse.delete(sha)
        }
      }
    })
  }
  // When the player asked, for the many of one 全部更新.
  const asked = new AsyncLocalStorage()
  const oneAtATime = (work, ticket = '') => {
    const since = asked.getStore() ?? now()
    const next = queue.catch(() => {}).then(() => holding(work, ticket, since))
    queue = next
    return next
  }

  // 下载列表 (the user, 2026-12-19): every install, update and 退回 asked for since the app started, by its ticket, for the
  // page to show however it left and came back. An ended one stays till it is cleared (the last TASKS_KEPT of them).
  const jobs = new Map()
  const jobStops = new Map()
  const jobActive = job => ['waiting', 'working'].includes(job.state)
  /**
   * `work(key)` (one of oneAtATime's, under the ticket `key`) kept on the list while it waits, runs and after. It may be
   * stopped while it waits its turn (cancelTask): answered at once, and it does nothing when its turn comes. One that
   * has a question for the player leaves the list, and comes back as the same one when asked again with the answer.
   */
  function tracked(kind, itemId, ticket, work) {
    const key = /^[\w-]{1,40}$/.test(ticket) && !(jobs.has(ticket) && jobActive(jobs.get(ticket))) ? ticket : randomBytes(8).toString('hex')
    const job = { ticket: key, itemId, kind, name: '', state: 'waiting', error: '', at: new Date(now()).toISOString(), ended: null }
    jobs.delete(key)
    // Asked for again: how it ended before says nothing any more.
    for (const one of [...jobs.values()]) if (one.itemId === itemId && !jobActive(one)) jobs.delete(one.ticket)
    jobs.set(key, job)
    const stop = new AbortController()
    jobStops.set(key, stop)
    const stopped = () => failure(409, msg`已取消下载`, { cancelled: true })
    const begin = async () => {
      if (stop.signal.aborted) throw stopped()
      job.state = 'working'
      // Named once it is known to be one the player may see (an id of a closed 分区 says nothing of itself).
      job.name = (await seenItem(itemId).catch(() => null))?.item.name ?? ''
    }
    const end = (state, error = '') => {
      Object.assign(job, { state, error, ended: new Date(now()).toISOString() })
      const ended = [...jobs.values()].filter(one => !jobActive(one))
      for (const one of ended.slice(0, Math.max(0, ended.length - TASKS_KEPT))) jobs.delete(one.ticket)
    }
    return Promise.race([
      work(key, begin),
      new Promise((_, reject) => stop.signal.addEventListener('abort', () => reject(stopped()), { once: true })),
    ]).then(done => {
      end('done')
      return done
    }, error => {
      if (error.needsChoice || error.needsConfirm || error.status === 404) jobs.delete(key)
      else if (error.cancelled) end('cancelled')
      else end('failed', error.message)
      throw error
    }).finally(() => jobStops.delete(key))
  }
  /** The list, oldest first: each with the file it is fetching now (`part`) and whether 取消 can still stop it. */
  function tasks() {
    const parts = [...downloading.values()]
    return [...jobs.values()].map(job => {
      const part = job.state === 'working' ? parts.find(one => one.ticket === job.ticket) ?? null : null
      return {
        ...job, ...(job.state === 'working' && !part && local.snapshotting?.() ? { snapshot: local.snapshotting() } : {}), state: part ? (part.waiting ? 'waiting' : 'downloading') : job.state, cancellable: job.state === 'waiting' || Boolean(part),
        ...(part ? { part: { id: part.id, itemId: part.itemId, name: part.name, received: part.received, total: part.total, whole: part.whole ?? 0 } } : {}),
      }
    })
  }
  function cancelTask(ticket) {
    const job = jobs.get(ticket)
    if (!job || !jobActive(job)) throw failure(404, msg`这个下载已经结束了`)
    if (job.state === 'waiting') {
      jobStops.get(ticket)?.abort()
      return { ok: true }
    }
    const part = [...downloading.values()].find(one => one.ticket === ticket)
    if (!part) throw failure(409, msg`已经下载完、正在装了，停不下来；装好后可以撤销或删除`)
    return cancelDownload(part.id)
  }
  function clearTasks(ticket = null) {
    for (const job of [...jobs.values()]) if (!jobActive(job) && (!ticket || job.ticket === ticket)) jobs.delete(job.ticket)
  }

  // checkAtStart: 启动时检查下架 (隐私与网络), the only connection the workshop makes without being opened.
  // adult: 成人内容 (off, on only after the age confirmation); blur18: 18+ 缩略图打码; report: 安装计数 (on, can be turned off).
  const readPrefs = async () => {
    const prefs = { agreed: false, show15: true, checkAtStart: true, adult: false, blur18: true, report: true, thirdParty: [], sources: {}, ...(await readJsonFile(prefsFile, {})) }
    syncSources(prefs)
    return prefs
  }
  // One write at a time, each on the file as the last one left it: the sources are read side by side and each notes
  // its own seenSerial and checkedAt; read-then-write in parallel lost all but the last (a 成人源 read stayed a day old).
  // `change` is the fields to set, or (prefs) → them, worked out from the prefs as they are at that write.
  let prefsWrites = Promise.resolve()
  const savePrefs = change => {
    const write = prefsWrites.then(async () => {
      const prefs = await readPrefs()
      const next = { ...prefs, ...(typeof change === 'function' ? change(prefs) : change) }
      await writeJson(prefsFile, next)
      syncSources(next)
      return next
    })
    prefsWrites = write.catch(() => {})
    return write
  }
  const readInstalled = async () => {
    const installed = { items: {}, undo: null, ...(await readJsonFile(installedFile, {})) }
    // 扩展: which are here, and in what version, its own list says (extensions.mjs): one deleted, brought back, gone back to
    // before or read in from a backup in its own window is so here too. Only what that list has not (its versions before,
    // its picture) is kept here.
    const here = new Map((await local.extensions?.() ?? []).filter(record => record.workshop).map(record => [record.workshop.item, record]))
    for (const [id, record] of Object.entries(installed.items)) if (record.type === 'extension' && !here.has(id)) delete installed.items[id]
    for (const [id, record] of here) {
      const kept = installed.items[id]
      if (kept && kept.type !== 'extension') continue
      installed.items[id] = {
        id, history: [], thumb: null, scripts: null, name: record.name,
        ...kept,
        source: record.workshop.source, type: 'extension', version: record.workshop.version, serial: 0, fileSha256: record.fileSha256, fileName: `${id}-${record.workshop.version}.cicaext`,
        localId: record.id, label: record.name, localPrint: record.print, installedAt: record.installedAt, ...(record.updatedAt !== record.installedAt ? { updatedAt: record.updatedAt } : {}),
        access: record.access ?? {}, hosts: record.hosts, locked: Boolean(record.locked),
      }
    }
    return installed
  }
  // Cards 多端同步 brought from another device (server/sync/) that the workshop put in there: what they are held to by,
  // { cards: { localId: [record, the card's first, then the mods on it] } }. Not installed here (已安装 and updates are the
  // other device's; a new version comes with the next sync), but held, marked and taken down as what is.
  const syncedFile = path.join(dir, 'synced.json')
  const readSynced = async () => {
    const value = await readJsonFile(syncedFile, {})
    return value?.cards && typeof value.cards === 'object' ? value.cards : {}
  }
  let syncedWrites = Promise.resolve()
  const changeSynced = change => {
    const write = syncedWrites.then(async () => {
      const cards = await readSynced()
      const before = JSON.stringify(cards)
      const result = await change(cards)
      if (JSON.stringify(cards) !== before) await writeJson(syncedFile, { cards })
      return result
    })
    syncedWrites = write.catch(() => {})
    return write
  }
  /** Those records, for cards this device did not install itself: [{ …record, localId }]. */
  async function syncedRecords(installed) {
    const own = new Set(Object.values(installed.items).map(record => record.type === 'card' && record.localId))
    return Object.entries(await readSynced()).filter(([localId]) => !own.has(localId)).flatMap(([localId, records]) => records.map(record => ({ ...record, localId })))
  }
  const cleanOrigin = origin => (Array.isArray(origin) ? origin : []).slice(0, 60).map(record => {
    const text = (value, max = 200) => (typeof value === 'string' ? value.slice(0, max) : '')
    const print = value => (/^[0-9a-f]{64}$/.test(String(value)) ? String(value) : '')
    if (!record || typeof record !== 'object' || !['card', 'mod'].includes(record.type) || !text(record.id) || !text(record.source)) return null
    return {
      type: record.type, id: text(record.id), source: text(record.source), name: text(record.name), version: text(record.version, 60), fileSha256: print(record.fileSha256),
      ...(record.rating ? { rating: text(record.rating, 10) } : {}), ...(record.zone ? { zone: text(record.zone, 40) } : {}),
      // A takedown already answered on the other device (its scripts turned on again knowingly) is not made twice.
      ...(record.scriptsLockedAt ? { scriptsLockedAt: text(record.scriptsLockedAt, 40), lockedBy: record.lockedBy === 'official' ? 'official' : 'source' } : {}),
      history: (Array.isArray(record.history) ? record.history : []).slice(0, 10).map(one => ({ version: text(one?.version, 60), fileSha256: print(one?.fileSha256) })).filter(one => one.fileSha256),
    }
  }).filter(Boolean)

  /** Where a card here came from, to go with it to another device: its records, or null for one of the player's own. */
  async function originOf(localId) {
    const installed = await readInstalled()
    const card = Object.values(installed.items).find(record => record.type === 'card' && record.localId === localId)
    if (!card) return (await readSynced())[localId] ?? null
    return cleanOrigin([card, ...Object.values(installed.items).filter(record => record.type === 'mod' && record.for === card.id && record.enabled !== false)])
  }
  /** A card coming from another device, and where from; kept before its files are, so it is never here without its limits. */
  async function noteCard(localId, origin) {
    const records = cleanOrigin(origin)
    if (records[0]?.type !== 'card' || !/^[\w-]{1,64}$/.test(localId) || localId === '__proto__') return
    await changeSynced(cards => {
      const before = cards[localId] ?? []
      cards[localId] = records.map(record => {
        const was = before.find(one => one.type === record.type && one.id === record.id && one.version === record.version)
        return was?.scriptsLockedAt && !record.scriptsLockedAt ? { ...record, scriptsLockedAt: was.scriptsLockedAt, lockedBy: was.lockedBy } : record
      })
    })
  }

  const saveInstalled = async value => {
    await writeJson(installedFile, value)
    await pruneFiles(value).catch(() => {})
  }

  /**
   * Files in `folder` of a source's cache whose name (hash plus extension) is not one of `keep`, nor in use: removed.
   * A download's part file (`<sha>.<ext>.part`) is left while any download is under way, and otherwise only goes
   * once it is a day old. Only the cache.
   */
  async function prune(sourceId, folder, keep) {
    const at = path.join(cacheOf(sourceId), folder)
    for (const name of await readdir(at).catch(() => [])) {
      if (name.endsWith('.part')) {
        if (downloading.size) continue
        const info = await stat(path.join(at, name)).catch(() => null)
        if (!info || now() - info.mtimeMs < DAY_MS) continue
      } else {
        const hash = name.replace(/\..*$/, '')
        if (keep.has(hash) || inUse.has(hash)) continue
      }
      await rm(path.join(at, name), { force: true }).catch(() => {})
    }
  }

  /**
   * The cache keeps the files of the versions installed and the ones before them (退回上一版), nothing else; of a 文件包
   * or mod over BIG_KEPT only the one version before (a phone's room: 退回 further fetches it again).
   */
  async function pruneFiles(installed) {
    for (const source of sources) {
      const keep = new Set()
      for (const record of Object.values(installed.items)) {
        if (record.source !== source.id) continue
        keep.add(record.fileSha256)
        for (const [i, one] of (record.history ?? []).entries()) {
          if (i >= 1 && packLike(one.fileName ?? '')) {
            const info = await stat(path.join(cacheOf(source.id), 'files', `${one.fileSha256}.${fileKind(one.fileName)}`)).catch(() => null)
            if (info && info.size > BIG_KEPT) continue
          }
          keep.add(one.fileSha256)
        }
      }
      await prune(source.id, 'files', keep)
    }
    // The mods from files: the copy each record installed is kept, one replaced or removed goes (the release review).
    await prune(LOCAL_SOURCE, 'files', new Set(Object.values(installed.items).filter(record => record.source === LOCAL_SOURCE).map(record => record.fileSha256)))
  }

  // What earlier runs left half-downloaded: gone at start (a download is never taken up across runs).
  ;(async () => {
    for (const id of await readdir(path.join(dir, 'cache')).catch(() => [])) {
      const at = path.join(cacheOf(id), 'files')
      for (const name of await readdir(at).catch(() => [])) {
        if (name.endsWith('.part') && !downloading.size) await rm(path.join(at, name), { force: true }).catch(() => {})
      }
    }
  })().catch(() => {})

  // ─── reading a source ─────────────────────────────────────────────────

  /** One address's source.json and signature → { address, header, bytes, signature }, or throws in words. */
  async function headerFrom(source, address, seen) {
    const pair = async () => {
      try {
        const [head, sig] = await Promise.all([HEADER_FILE, SIGNATURE_FILE].map(file => get(sourceUrl(address, file), { proxy: proxy(), max: MAX_HEADER })))
        if (head.status !== 200 || sig.status !== 200) throw new Error(`HTTP ${head.status !== 200 ? head.status : sig.status}`)
        return { bytes: head.bytes, signature: sig.bytes.toString('utf8') }
      } catch (error) {
        throw Object.assign(new Error(msg`连不上（${errorText(error)}）`), { code: 'network' })
      }
    }
    let { bytes, signature } = await pair()
    // An official source's pair caught mid-update: once more, a moment later (SIGNATURE_RETRY_MS).
    if (!source.thirdParty && !verifyHeader(bytes, signature, source.keys)) {
      await new Promise(resolve => setTimeout(resolve, signatureRetryMs))
      ;({ bytes, signature } = await pair())
    }
    // A third-party source is the key it was added with (第九节): another key is someone else, with no 仍然继续.
    if (!verifyHeader(bytes, signature, source.keys)) throw Object.assign(new Error(source.thirdParty ? msg`这个源的签名变了，可能被人改过。删掉它，确认来源可靠后再重新添加` : msg`签名对不上，可能被人改过，没有采用`), { code: 'signature' })
    let header
    try {
      header = cleanHeader(JSON.parse(bytes.toString('utf8')), source.ratings)
    } catch (error) {
      throw Object.assign(new Error(error.code === 'newer' ? msg`这份清单是新格式，要更新应用才能读` : msg`清单读不懂`), { code: error.code ?? 'format' })
    }
    if (header.serial < seen) throw Object.assign(new Error(msg`这是一份旧清单（第 ${header.serial} 版，已经见过第 ${seen} 版），没有采用`), { code: 'serial' })
    if (header.minApp && compareVersions(version, header.minApp) < 0) throw Object.assign(new Error(msg`这份清单要 ${header.minApp} 以上的应用才能读，现在是 ${version}，先更新应用`), { code: 'minApp' })
    return { address, header, bytes, signature }
  }

  /**
   * The newest header that holds among the addresses (all asked at once): the highest serial, never just the first to
   * answer. An address may serve an older signed listing, one where items taken down are back (代码审查第二节); with no
   * serial seen yet (a new install) the addresses are weighed against each other. A slow address is waited for
   * HEADER_GRACE after the first good answer, then left out. Or every address's reason.
   */
  function newestHeader(source, seen) {
    return new Promise((resolve, reject) => {
      const reasons = []
      const good = []
      let left = source.addresses.length
      let timer = null
      const done = () => {
        clearTimeout(timer)
        resolve(good.reduce((best, one) => (one.header.serial > best.header.serial ? one : best)))
      }
      for (const address of source.addresses) {
        headerFrom(source, address, seen).then(found => {
          good.push(found)
          if (--left === 0) done()
          else timer ??= setTimeout(done, HEADER_GRACE)
        }, error => {
          reasons.push({ name: address.name ?? hostOf(address.base), code: error.code, message: error.message })
          if (--left > 0) return
          if (good.length) done()
          else reject(Object.assign(new Error(reasons.map(r => `${r.name}：${r.message}`).join('；')), { reasons }))
        })
      }
    })
  }

  /**
   * A file named by its SHA-256: from the cache, else from each of `urls` in turn. Kept under its hash
   * once it matches; a copy that does not is never kept or used.
   */
  async function checked(source, urls, hash, max, folder, ext = '') {
    const cached = path.join(cacheOf(source.id), folder, `${hash}${ext}`)
    const kept = await readFile(cached).catch(() => null)
    if (kept && sha256(kept) === hash) return kept
    if (typeof urls === 'function') urls = await urls()
    const reasons = [], failures = []
    for (const url of urls) {
      try {
        // Within a task (an install, an update): stopped with it (取消).
        const res = await get(url, { proxy: proxy(), max, signal: held.getStore()?.controller.signal ?? null, ...smallLimits })
        if (res.status !== 200) throw Object.assign(new Error(`HTTP ${res.status}`), { httpStatus: res.status })
        if (sha256(res.bytes) !== hash) throw Object.assign(new Error(msg`指纹对不上，文件可能被人改过`), { badContent: true })
        await mkdir(path.dirname(cached), { recursive: true })
        await writeFile(cached, res.bytes)
        return res.bytes
      } catch (error) {
        failures.push(error)
        reasons.push(`${hostOf(url)}：${error.message}`)
      }
    }
    throw Object.assign(new Error(reasons.join('；') || msg`现在连不上工坊`), { failures })
  }

  /** A file of the source's own (a shard, the 下架表), from each address in turn. */
  const hashed = (source, order, relative, hash, max, folder) => checked(source, order.map(address => sourceUrl(address, relative)), hash, max, folder, '.json')

  const addressOrder = (source, first) => [first, ...source.addresses.filter(address => address !== first)].filter(Boolean)

  /** Everything a verified header names, read and checked → what loaded keeps. */
  async function readSource(source, { header, address }, from) {
    const order = addressOrder(source, address)
    const items = new Map()
    let dropped = 0
    // authors.json, when the header names one: each item must be its author's (第五节 4).
    let authors = null
    if (header.authors) {
      const bytes = await hashed(source, order, header.authors.file, header.authors.sha256, MAX_SHARD, 'authors').catch(error => {
        throw new Error(msg`作者表没取到：${error.message}`)
      })
      try {
        authors = cleanAuthors(JSON.parse(bytes.toString('utf8')))
      } catch {
        throw new Error(msg`作者表读不懂`)
      }
    }
    for (const shard of header.shards) {
      const bytes = await hashed(source, order, shard.file, shard.sha256, MAX_SHARD, 'shards').catch(error => {
        throw new Error(msg`分片 ${shard.file} 没取到：${error.message}`)
      })
      let list
      try {
        list = JSON.parse(bytes.toString('utf8'))
      } catch {
        throw new Error(msg`分片 ${shard.file} 读不懂`)
      }
      for (const raw of Array.isArray(list) ? list : list?.items ?? []) {
        // An item of a rating this source may not carry (18+ in the 全年龄 and 15+ one) is dropped here.
        // One whose author is not in authors.json, or whose author signature does not hold, too.
        const clean = cleanItem(raw, header.ratings)
        const item = clean && authors ? checkAuthor(clean, authors) : clean
        if (item && !items.has(item.id)) items.set(item.id, item)
        else dropped++
      }
    }
    let revoked = []
    let badSources = []
    if (header.revoked) {
      const bytes = await hashed(source, order, header.revoked.file, header.revoked.sha256, MAX_SHARD, 'revoked').catch(error => {
        throw new Error(msg`下架表没取到：${error.message}`)
      })
      try {
        const json = JSON.parse(bytes.toString('utf8'))
        revoked = cleanRevoked(json)
        // Only the official 下架表 may name a third-party source as malicious.
        if (isOfficial(source.id)) badSources = badSourcesOf(json)
      } catch {
        throw new Error(msg`下架表读不懂`)
      }
    }
    // An item on the 下架表 is not offered, even if a shard still lists it. One taken down as malicious leaves the prints of
    // its files (every version listed), so trust kept for copies of it counts for nothing (trustMarks).
    // The prints the 下架表 gives itself come first (an item no longer listed anywhere: 第 8 条 on 838d06d).
    const maliciousPrints = []
    for (const entry of revoked) {
      if (entry.reason === 'malicious') maliciousPrints.push(...(entry.prints ?? []))
      if (entry.versions) continue
      const item = items.get(entry.id)
      if (item && entry.reason === 'malicious') for (const one of [item, ...(item.older ?? [])]) if (one.file?.sha256) maliciousPrints.push(one.file.sha256)
      items.delete(entry.id)
    }
    return { header, items, revoked, badSources, maliciousPrints, address, from, dropped, at: now(), expired: Boolean(header.expiresAt && Date.parse(header.expiresAt) < now()) }
  }

  /** The source as last verified, from the cache (works without a network). */
  async function fromCache(source, seen) {
    const folder = cacheOf(source.id)
    const bytes = await readFile(path.join(folder, HEADER_FILE)).catch(() => null)
    const signature = await readFile(path.join(folder, SIGNATURE_FILE), 'utf8').catch(() => null)
    if (!bytes || !signature || !verifyHeader(bytes, signature, source.keys)) return null
    try {
      const header = cleanHeader(JSON.parse(bytes.toString('utf8')), source.ratings)
      if (header.serial < seen) return null
      // Shards from the cache only: no address to fetch from.
      return await readSource({ ...source, addresses: [] }, { header, address: null }, 'cache')
    } catch {
      return null
    }
  }

  async function refreshSource(source) {
    const prefs = await readPrefs()
    const seen = prefs.sources[source.id]?.seenSerial ?? 0
    const note = patch => savePrefs(prefs => ({ sources: { ...prefs.sources, [source.id]: { ...(prefs.sources[source.id] ?? {}), ...patch } } }))
    // No key (the official one before it opens), or nowhere to read it from (the 成人源 the backend could not place).
    if (!source.keys?.length || !source.addresses?.length) {
      if (source.id === OFFICIAL_ADULT.id && loaded.get(source.id)?.header) return
      loaded.set(source.id, { closed: true })
      return
    }
    try {
      const found = await newestHeader(source, seen)
      // A listing and signature that hold: whatever fails after (a shard), the pair was not mid-update.
      if (prefs.sources[source.id]?.mismatchSince) await note({ mismatchSince: null })
      const state = await readSource(source, found, 'network')
      await mkdir(cacheOf(source.id), { recursive: true })
      await writeFile(path.join(cacheOf(source.id), HEADER_FILE), found.bytes)
      await writeFile(path.join(cacheOf(source.id), SIGNATURE_FILE), found.signature)
      loaded.set(source.id, state)
      // The shards and 下架表 of older headers go; what this one names stays.
      await prune(source.id, 'shards', new Set(found.header.shards.map(shard => shard.sha256)))
      await prune(source.id, 'revoked', new Set(found.header.revoked ? [found.header.revoked.sha256] : []))
      await prune(source.id, 'authors', new Set(found.header.authors ? [found.header.authors.sha256] : []))
      // The backend it names is remembered too: a later run asks the backend before reading the source again.
      await note({ seenSerial: Math.max(seen, found.header.serial), checkedAt: now(), error: null, mismatchSince: null, via: found.address.name ?? hostOf(found.address.base), ...(source.id === OFFICIAL.id ? { backend: state.header?.backend ?? [] } : {}) })
    } catch (error) {
      const kept = loaded.get(source.id)?.header ? loaded.get(source.id) : await fromCache(source, seen)
      // An official source whose listing and signature do not match, with a verified one kept: 正在更新 until a
      // mismatch has been seen at two checks LISTING_SETTLE_MS apart. When it was first seen is kept across restarts
      // and across checks that failed some other way (a dropped connection says nothing of whether the pair matched);
      // only a listing read and verified clears it.
      const reasons = error.reasons ?? []
      const signature = !source.thirdParty && reasons.some(reason => reason.code === 'signature')
      // First seen more than a day ago (an old note, a clock moved): taken as seen now.
      const first = prefs.sources[source.id]?.mismatchSince
      const since = signature ? (first && now() - first < DAY_MS && now() >= first ? first : now()) : null
      const message = signature && kept && now() - since < LISTING_SETTLE_MS
        ? reasons.map(reason => `${reason.name}：${reason.code === 'signature' ? msg`清单正在更新，稍后再试` : reason.message}`).join('；')
        : error.message
      const unreached = reasons.length > 0 && reasons.every(reason => reason.code === 'network')
      loaded.set(source.id, kept ? { ...kept, error: message, unreached } : { error: message, reasons, unreached })
      await note({ checkedAt: now(), error: message, ...(signature ? { mismatchSince: since } : {}) })
    }
  }

  // Where the 成人源 is, asked of the backend: one ask at a time, whoever waits for it. After one that failed, the same
  // install or update (全部更新 among them) does not ask again till the cooldown is over; what the player asked for after
  // it is their own try again.
  let asking = null
  let askFailed = null
  async function askAddresses() {
    const since = held.getStore()?.since ?? Infinity
    if (askFailed !== null && since <= askFailed && now() - askFailed < tune()['workshop.addressRefreshCooldownSec'] * 1000) return []
    asking ??= Promise.resolve().then(adultAddresses).catch(() => null).then(list => {
      const pairs = adultPairs(list)
      askFailed = pairs.length ? null : now()
      return pairs
    }).finally(() => { asking = null })
    return await asking
  }

  /**
   * None of the addresses the 成人源 has (`tried`) answered: where it is now, asked once. → the ones not tried yet, the
   * new list kept in the place of the old; [] when it is where it was, nobody says, or the player turned it off meanwhile.
   */
  async function adultMoved(tried) {
    if (!tune()['workshop.retryChangedAddress'] || adult.addresses?.length) return []
    const before = await readPrefs()
    const allowed = current => current.agreed && adultOpen(current) && current.adultAt === before.adultAt
    if (!allowed(before)) return []
    const pairs = await askAddresses()
    if (held.getStore()?.controller.signal.aborted) throw cancelledError()
    const fresh = pairs.filter(one => !tried.some(old => old.base === one.base && old.files === one.files))
    if (!fresh.length) return []
    let kept = false
    await savePrefs(current => {
      kept = allowed(current)
      return kept ? { adultAddresses: pairs } : {}
    })
    return kept ? fresh : []
  }

  // Called only after explicit refresh or a verified file-cache miss.
  async function adultForDownload() {
    const prefs = await readPrefs()
    const allowed = current => current.agreed && adultOpen(current)
    if (!allowed(prefs)) throw failure(403, msg`工坊里没有这个条目（可能已经下架）`)
    const source = sourceOf(OFFICIAL_ADULT.id)
    if (source?.addresses.length) return source
    const pairs = await askAddresses()
    if (held.getStore()?.controller.signal.aborted) throw cancelledError()
    if (!pairs.length) throw failure(502, msg`没取到成人源地址`)
    await savePrefs(current => {
      if (!allowed(current) || current.adultAt !== prefs.adultAt) throw failure(403, msg`没取到成人源地址`)
      return adultPairs(current.adultAddresses).length ? {} : { adultAddresses: pairs }
    })
    return sourceOf(OFFICIAL_ADULT.id)
  }

  /** Reads every source again (force), or once after the app starts. */
  async function refresh({ force = false, manual = false } = {}) {
    if (!(await readPrefs()).agreed) throw failure(403, msg`先看完工坊的说明并同意，工坊才会联网`)
    if (!force && started) return
    const source = sourceOf(OFFICIAL_ADULT.id)
    let addressError
    if (manual && source && !source.addresses.length) {
      try { await adultForDownload() } catch (error) { addressError = error }
      if (refreshing) await refreshing
    }
    started = true
    refreshing ??= Promise.all(sources.map(refreshSource)).then(applyTakedowns).then(async () => updateCounts(await readPrefs()).catch(() => {})).finally(() => {
      refreshing = null
    })
    await refreshing
    if (addressError) throw addressError
    // Its listing was reached at none of the addresses it had: it may be elsewhere now.
    const missed = sourceOf(OFFICIAL_ADULT.id)
    if (manual && missed?.addresses.length && loaded.get(missed.id)?.unreached && (await adultMoved(missed.addresses)).length) {
      await refreshSource(sourceOf(missed.id))
      await applyTakedowns()
    }
  }

  /**
   * The list's first read in this run: what was verified and kept, without waiting on the network when every source has
   * it (refreshIfStale reads again when it is old); read for real only when something was never kept (or nothing can be).
   */
  async function ensureRead() {
    if (started) return
    await fromCacheOnly()
    const readable = sources.filter(source => source.keys?.length && source.addresses?.length)
    if (readable.length && readable.every(source => loaded.get(source.id)?.header)) {
      // The sources with nothing to read are said closed, as a read would.
      for (const source of sources) if (!readable.includes(source) && !loaded.has(source.id)) loaded.set(source.id, { closed: true })
      started = true
      await applyTakedowns()
      return
    }
    await refresh()
  }

  /**
   * The workshop window opened (the player's ask, 2026-12-06: it only ever showed what was read when the app started):
   * the sources are read again when any of them was last read more than `maxAge` ago, in the background of the page.
   * Not before the player has agreed. Sources with nothing to read (the official one before it opens) do not count.
   * → whether they were read.
   */
  async function refreshIfStale(maxAge = OPEN_REFRESH_MS) {
    const prefs = await readPrefs()
    if (!prefs.agreed) return false
    const readable = sources.filter(source => source.keys?.length && source.addresses?.length)
    if (!readable.some(source => now() - (prefs.sources[source.id]?.checkedAt ?? 0) > maxAge)) return false
    await refresh({ force: true })
    return true
  }

  /** Each source as last verified, from the cache, where it was not read in this run yet: no connection. */
  async function fromCacheOnly() {
    const prefs = await readPrefs()
    for (const source of sources) {
      if (loaded.get(source.id)?.header || !source.keys?.length) continue
      const kept = await fromCache(source, prefs.sources[source.id]?.seenSerial ?? 0)
      if (kept) loaded.set(source.id, kept)
    }
  }

  /**
   * When the app starts (plans/19 七.4): with something installed, the player's yes, 启动时检查下架 on, and the
   * last read more than a day ago, the sources are read again (a header and the 下架表, mostly from the cache).
   * Otherwise only what was kept. → the installed list, with a malicious 下架 to tell once.
   */
  async function atStart() {
    const [prefs, installed] = await Promise.all([readPrefs(), readInstalled()])
    const due = sources.some(source => now() - (prefs.sources[source.id]?.checkedAt ?? 0) > DAY_MS)
    await fromCacheOnly()
    // A source something installed came from, its list not kept any more (the cache cleared): read now, not a day later,
    // or all from it would be held as not read till then.
    // Once a day at most: a source that does not answer (and so is never kept) is not read at every start (the
    // reviewer's 第 13 条 on 9473618).
    const lost = now() - (prefs.lostReadAt ?? 0) > DAY_MS && Object.values(installed.items).some(record => {
      const source = sourceOf(record.source)
      return Boolean(source?.keys?.length && source.addresses?.length && !loaded.get(source.id)?.header)
    })
    // An extension from a file too: it may be one the list names malicious.
    const any = Object.keys(installed.items).length || (await syncedRecords(installed)).length || (await local.extensions?.() ?? []).length
    if (prefs.agreed && prefs.checkAtStart !== false && any && (due || lost)) {
      if (lost) await savePrefs({ lostReadAt: now() })
      await refresh().catch(() => {})
    }
    await applyTakedowns()
    return installedList()
  }

  // ─── what a 下架 does ─────────────────────────────────────────────────
  // All a source can do to what the player has (plans/19 第三节 2): stop offering an item, mark it, and for a
  // malicious one turn its card's scripts off. Nothing else: no file of the player's is deleted, no setting changed,
  // nothing updated. The player turns the scripts on again knowingly (the card's ⋯) and deletes what they want to.

  // Marked malicious itself, or from a source the official 下架表 names as malicious (设计稿第八节 5).
  const malicious = record => {
    const revoked = loaded.get(record.source)?.revoked
    return (revoked ? revokedFor(revoked, record.id, record.version) : null)?.reason === 'malicious' || badSourceOf(record.source)
  }

  /**
   * The same for cards that came with 多端同步: the device they were installed on may be off, or never see the list. By
   * the lists as kept; no connection.
   */
  async function lockSynced(installed) {
    const fromSync = new Set((await syncedRecords(installed)).filter(record => !record.scriptsLockedAt && malicious(record)).map(record => record.localId))
    if (fromSync.size) await changeSynced(async cards => {
      for (const localId of fromSync) {
        try {
          await local.lockScripts(localId, 'malicious')
        } catch (error) {
          // Not here (yet): looked at again once it is.
          if (error.status === 404) continue
          throw error
        }
        for (const record of cards[localId] ?? []) if (!record.scriptsLockedAt && malicious(record)) Object.assign(record, { scriptsLockedAt: new Date(now()).toISOString(), lockedBy: isOfficial(record.source) || badSourceOf(record.source) ? 'official' : 'source' })
      }
    })
  }
  async function checkCards() {
    await fromCacheOnly().catch(() => {})
    await lockSynced(await readInstalled())
  }

  /** A card installed from the workshop and since marked malicious, in the version it has: its scripts off, once. */
  async function applyTakedowns() {
    const installed = await readInstalled()
    let changed = false
    for (const record of Object.values(installed.items)) {
      if (!['card', 'mod', 'plugin'].includes(record.type) || record.scriptsLockedAt) continue
      if (!malicious(record)) continue
      // A malicious mod: the scripts of the card it is on (the player takes the mod off themself).
      const localId = record.type === 'mod' ? installed.items[record.for]?.localId : record.localId
      if (!localId) continue
      try {
        // A plugin: off and held off (its switch in 设置 → 更多 → 插件 says why).
        if (record.type === 'plugin') await local.lockPlugin(localId, 'malicious')
        else await local.lockScripts(localId, 'malicious')
      } catch (error) {
        if (error.status !== 404) throw error
      }
      record.scriptsLockedAt = new Date(now()).toISOString()
      // Whose word it was: the official 下架表's (its own item, or a source it names) is remembered for good; a third-party
      // source's own holds only what came from it (trustMarks).
      record.lockedBy = isOfficial(record.source) || badSourceOf(record.source) ? 'official' : 'source'
      changed = true
    }
    if (changed) await saveInstalled(installed)
    await lockSynced(installed)
    // What is known to be malicious now is remembered for good (trustMarks).
    await rememberBlocked().catch(() => {})
    // An extension: by its item, or by its file's print wherever it came from; off and held off on every device.
    await local.lockExtensions?.()
    // And what the sources say now holds a plugin from 成人源 or 深渊区, or lets it go.
    await syncHolds().catch(() => {})
  }

  /**
   * Whether an extension's file or version is named malicious → { note } or null: by the lists as last read and the record
   * kept for good, so with no connection too (extensions.mjs asks before it installs one and whenever its version changes).
   */
  async function maliciousExtension({ fileSha256 = '', workshop = null }) {
    await fromCacheOnly().catch(() => {})
    const named = workshop && loaded.get(workshop.source)?.revoked ? revokedFor(loaded.get(workshop.source).revoked, workshop.item, workshop.version) : null
    if (named?.reason === 'malicious') return { note: named.note }
    if (!fileSha256) return null
    const { permanent, listed } = await marksNow()
    if (!permanent.has(fileSha256) && (listed.has(fileSha256) || !(await book.read())?.has(fileSha256))) return null
    for (const { revoked = [] } of loaded.values()) for (const entry of revoked ?? []) if (entry.reason === 'malicious' && entry.prints?.includes(fileSha256)) return { note: entry.note }
    return { note: '' }
  }

  /** The official item an extension's manifest id belongs to, by the lists as last read, or null: one id, one item. */
  async function extensionItem(id) {
    await fromCacheOnly().catch(() => {})
    return allItems().find(entry => isOfficial(entry.source.id) && entry.item.extension?.id === id)?.item.id ?? null
  }

  // ─── what the page sees ───────────────────────────────────────────────

  const sourceOf = id => sources.find(source => source.id === id)

  /** Every item of every source read: [{ source, item }]. */
  function allItems() {
    const out = []
    for (const source of sources) {
      const state = loaded.get(source.id)
      if (!state?.items) continue
      for (const item of state.items.values()) out.push({ source, state, item })
    }
    return out
  }

  function findItem(id) {
    const found = allItems().find(entry => entry.item.id === id)
    if (!found) throw failure(404, msg`工坊里没有这个条目（可能已经下架）`)
    return found
  }

  // 成人内容, and 深渊区 behind it (设计稿第十节 3, the player's choice 2026-12-06: the same standard as the three NSFW
  // zones, one more door: confirmed once more in 源, its thumbnails always blurred).
  const adultOpen = prefs => prefs.adult === true && adultOffered
  // Not while it is not open at all (format.mjs ABYSS_OPEN): one turned on before is taken as off.
  const abyssOpen = prefs => abyssAvailable && adultOpen(prefs) && prefs.abyss === true
  /** Whether the player sees an item: 18+ with 成人内容 on, 深渊区 with it open too. */
  const visible = (item, prefs) => (item.rating !== '18' || adultOpen(prefs)) && (item.zone !== 'abyss' || abyssOpen(prefs)) && offered(item)
  /** Whether this edition has such things at all: where there are no 扩展, none is listed (an iPhone's). */
  const offered = item => item.type !== 'extension' || extensionsOffered
  /** An item as findItem gives it, refused (as not there) when the player does not see it. */
  async function seenItem(id) {
    const entry = findItem(id)
    if (!visible(entry.item, await readPrefs())) throw failure(404, msg`工坊里没有这个条目（可能已经下架）`)
    return entry
  }
  const ABYSS_SEALED = () => msg`深渊区条目（未开启）`
  /**
   * Why something installed is held now, or null: 'adult' (from the 成人源, or 18+, with 成人内容 off), 'abyss' (from 深渊区
   * while it is not open). One that is both says 'adult' (成人内容 off closes 深渊区 too). Its record says, else its listing.
   */
  const heldWhy = (record, prefs) => {
    // The listing as read now first (an item moved to 深渊区 since it was installed is held as one): the reviewer's L6.
    const listing = loaded.get(record.source)?.items?.get(record.id)
    if ((record.source === OFFICIAL_ADULT.id || (listing?.rating ?? record.rating) === '18') && !adultOpen(prefs)) return 'adult'
    if ((listing?.zone ?? record.zone) === 'abyss' && !abyssOpen(prefs)) return 'abyss'
    return null
  }
  /**
   * Cards installed from the workshop held now (heldWhy): card id → 'adult' | 'abyss'. Their scripts do not run, here or
   * on the page, till that opens again; the cards stay (the reviewer's 第 14 条 on 9473618, the player's choice).
   */
  async function heldCards() {
    const prefs = await readPrefs()
    const installed = await readInstalled()
    const out = new Map()
    const hold = (localId, why) => {
      // Both: 成人内容 says it (it closes 深渊区 too).
      if (localId && why && out.get(localId) !== 'adult') out.set(localId, why)
    }
    for (const record of Object.values(installed.items)) {
      if (record.type === 'card') hold(record.localId, heldWhy(record, prefs))
      // A mod on it that is on, held: its scripts are the card's now, so the card is held (the reviewer's M3 on 153d2cf).
      else if (record.type === 'mod' && record.enabled !== false) hold(installed.items[record.for]?.localId, heldWhy(record, prefs))
    }
    for (const record of await syncedRecords(installed)) hold(record.localId, heldWhy(record, prefs))
    return out
  }

  /**
   * Plugins installed from 成人源 or 深渊区 held while that is closed, their switch put back once it opens (plugins.mjs
   * hold; the reviewer's M3 on 153d2cf). After the switches change, a read of the sources, and at the start.
   */
  async function syncHolds() {
    const prefs = await readPrefs()
    if (extensionsOffered) await local.holdExtensions?.(new Map(Object.values((await readInstalled()).items).filter(record => record.type === 'extension').map(record => [record.localId, heldWhy(record, prefs)])))
    for (const record of Object.values((await readInstalled()).items)) {
      if (record.type !== 'plugin' || !record.localId) continue
      await local.holdPlugin?.(record.localId, heldWhy(record, prefs)).catch(error => {
        if (error.status !== 404) throw error
      })
    }
  }
  // A sealed item's id as the page gets it: keyed by a secret of this run, so it cannot be worked back to the real one.
  const sealedKey = randomBytes(32)
  const sealedId = entry => `sealed-${createHmac('sha256', sealedKey).update(`${entry.source.id}\n${entry.item.id}`).digest('hex').slice(0, 24)}`

  /**
   * An item's own requirements plus its 依赖 in the same source. `abyss`: 深渊区 open: a 依赖 there is named and installed
   * only then (else it is a sealed name, and the item waits: abyss-closed).
   */
  function requirementsOf(entry, installed, { abyss = false } = {}) {
    const check = checkRequires(entry.item, { version, features, official: isOfficial(entry.source.id) })
    // From a source the official 下架表 names as malicious: nothing is installed or updated (设计稿第八节 5).
    if (badSourceOf(entry.source.id)) check.blocks.push({ code: 'bad-source' })
    const deps = []
    // A mod: its card is a 必须 依赖, of the versions it names; the card must take mods, and let itself be adapted
    // unless the mod is its own author's (第八节 3).
    if (entry.item.type === 'mod') {
      const forId = entry.item.for.id
      const range = entry.item.for.version
      const have = installed.items[forId]
      const listed = entry.state.items.get(forId)
      // Its card in 深渊区 while that is not open: a sealed 依赖 (the reviewer's 第 2 条 on 7f7de80): not named, not
      // installed with it, the mod waits (abyss-closed) unless the card is in already.
      const sealed = listed?.zone === 'abyss' && !abyss
      const there = sealed ? null : listed
      const cardName = sealed ? ABYSS_SEALED() : there?.name ?? have?.name ?? forId
      const met = Boolean(have && versionInRange(have.version, range))
      if (sealed && !met) {
        check.blocks.push({ code: 'abyss-closed' })
        check.needs.push({ kind: 'item', id: '', name: cardName, range, met: false, available: false, sealed: 'abyss' })
      } else {
        if (have) {
          if (!versionInRange(have.version, range)) check.blocks.push({ code: 'mod-version', item: cardName, range, have: have.version, newer: Boolean(there && versionInRange(there.version, range)) })
        } else if (!there || there.type !== 'card' || !versionInRange(there.version, range)) check.blocks.push({ code: 'missing-item', item: cardName })
        else deps.push({ id: forId, range, name: cardName, type: 'card', installed: false, available: true, forCard: true })
        // The card's own listing says whether it takes mods: the one in its own source when the card here came from
        // another (a third-party mod for an official card). An author's name is only the same author within one source.
        const sameSource = !have || have.source === entry.source.id
        const listing = sameSource ? listed : entryOf(have)?.item ?? null
        const own = Boolean(listing) && sameSource && listing.author.handle === entry.item.author.handle
        if (!listing && have && !sameSource) check.blocks.push({ code: 'mods-refused', item: cardName })
        else if (listing && !own && listing.mods === false) check.blocks.push({ code: 'mods-refused', item: cardName })
        else if (listing && !own && !listing.terms?.remix) check.blocks.push({ code: 'no-remix', item: cardName })
        check.needs.push({ kind: 'item', id: sealed ? '' : forId, name: cardName, range, met, available: Boolean(there), ...(sealed ? { sealed: 'abyss' } : {}) })
      }
    }
    for (const dep of entry.item.requires.items) {
      const listed = entry.state.items.get(dep.id)
      const have = installed.items[dep.id]
      // In 深渊区 while it is not open: not named, not installed with it.
      const sealed = listed?.zone === 'abyss' && !abyss
      const there = sealed ? null : listed
      const usable = there && versionInRange(there.version, dep.version)
      const name = sealed ? ABYSS_SEALED() : there?.name ?? dep.id
      deps.push({ id: sealed ? '' : dep.id, range: dep.version, name, type: there?.type ?? null, installed: Boolean(have && versionInRange(have.version, dep.version)), available: Boolean(usable), ...(sealed ? { sealed: 'abyss' } : {}) })
      // An extension is never put in along with something else: its own window says what it can do first.
      if (there?.type === 'extension' && !(have && versionInRange(have.version, dep.version))) {
        check.blocks.push({ code: 'needs-extension', item: name })
        check.needs.push({ kind: 'item', id: dep.id, name, range: dep.version, met: false, available: true })
        continue
      }
      if (sealed && !(have && versionInRange(have.version, dep.version))) {
        check.blocks.push({ code: 'abyss-closed' })
        check.needs.push({ kind: 'item', id: '', name, range: dep.version, met: false, available: false, sealed: 'abyss' })
        continue
      }
      if (!(have && versionInRange(have.version, dep.version)) && !usable) check.blocks.push({ code: 'missing-item', item: dep.id })
      else if (!have && there) {
        const inner = checkRequires(there, { version, features, official: isOfficial(entry.source.id) })
        if (inner.blocks.length) check.blocks.push({ code: 'dep-blocked', item: dep.id })
      }
      check.needs.push({ kind: 'item', id: dep.id, name: there?.name ?? dep.id, range: dep.version, met: Boolean(have && versionInRange(have.version, dep.version)), available: Boolean(usable) })
    }
    return { ...check, deps }
  }

  /** The badges an item gets: from which source it came and that its signature held, never from what the item says of itself. */
  function badgeOf(entry, modified) {
    const official = isOfficial(entry.source.id)
    return {
      reviewed: official,
      scriptsRead: official && Boolean(entry.item.scripts?.read),
      modified: official && modified,
      reviewedAt: official ? entry.item.review.at : null,
      // 第三方 · 未审核: from where it came, never from what the item says of itself.
      thirdParty: Boolean(entry.source.thirdParty),
    }
  }

  /** An installed item's state now: latest, update, revoked, modified, missing (deleted here), gone (no longer listed). */
  async function installedView(record, installed = null) {
    const source = sourceOf(record.source)
    const state = loaded.get(record.source)
    const current = state?.items?.get(record.id) ?? null
    const revoked = state?.revoked ? revokedFor(state.revoked, record.id, record.version) : null
    // A mod has no copy of its own: it is there while its card is, and its card says whether it was changed.
    const card = record.type === 'mod' ? (installed ?? (await readInstalled())).items[record.for] ?? null : null
    const print = record.type === 'mod' ? (card ? 'mod' : null) : await local.print(record.type, record.localId)
    const missing = print === null
    const modified = record.type !== 'mod' && !missing && print !== record.localPrint
    // In 深渊区 while it is not open (or 18+ with 成人内容 off): no update offered, none fetched (the reviewer's 第 6 条 on
    // 9473618); it is held as it is till that opens.
    const shut = Boolean(current) && !visible(current, await readPrefs())
    // An extension's version is its manifest's: that alone says which is newer.
    const newer = !shut && Boolean(current && ((record.type !== 'extension' && current.serial > record.serial) || compareVersions(current.version, record.version) > 0))
    const versions = current ? [{ version: current.version, file: current.file }, ...current.older] : []
    const back = versions.filter(one => compareVersions(one.version, record.version) < 0).sort((a, b) => compareVersions(b.version, a.version))[0] ?? null
    const fromFile = record.source === LOCAL_SOURCE
    const status = revoked ? 'revoked' : missing ? 'missing' : modified ? 'modified' : newer ? 'update' : current ? 'latest' : fromFile ? 'local' : 'gone'
    return {
      id: record.id,
      type: record.type,
      name: current?.name ?? record.name,
      version: record.version,
      source: record.source,
      sourceName: fromFile ? msg`本地文件` : state?.header?.name ?? source?.id ?? record.source,
      // From a third-party source: nobody reviewed it (工坊 → 已安装 asks before trusting it).
      thirdParty: !isOfficial(record.source),
      // The SHA-256 of the file installed: what the page trusted it for (its trust is taken back when it is named malicious).
      // A mod's too: the regex it brings are copies under its print (mods.mjs restorePack, the reviewer's 第 5 条).
      filePrint: record.fileSha256 ?? null,
      localId: record.localId,
      label: record.label,
      installedAt: record.installedAt,
      updatedAt: record.updatedAt ?? null,
      adopted: record.adopted === true,
      status,
      modified,
      missing,
      newer: newer ? { version: current.version, changes: current.changes } : null,
      back: back ? back.version : null,
      revoked: revoked ? { reason: revoked.reason, note: revoked.note, at: revoked.at, whole: !revoked.versions } : null,
      // Its source is named malicious by the official 下架表: { note, at } (no updates from it; its scripts held off).
      badSource: badSourceOf(record.source),
      promptCode: record.promptCode ?? null,
      // A 过期 header is not trusted to say nothing was 下架.
      stale: Boolean(state?.expired),
      thumb: current?.thumb ? { source: record.source, path: current.thumb } : record.thumb ?? null,
      ...(record.type === 'mod'
        ? {
            for: record.for,
            cardLabel: card?.label ?? card?.name ?? record.for,
            enabled: record.enabled !== false,
            order: record.order ?? 0,
            // Not put on: the card's version installed is not one it is for (it waits, it is not taken off).
            fits: Boolean(card && versionInRange(card.version, record.forVersion ?? '')),
            notes: record.notes ?? [],
            // Tried from a file: the card versions it says it is for, when the card installed is not one of them.
            ...(fromFile && record.wantVersion && card && !versionInRange(card.version, record.wantVersion) ? { wants: { range: record.wantVersion, have: card.version } } : {}),
          }
        : {}),
      ...(record.type === 'card' && record.modded ? { modded: true } : {}),
      ...(record.type === 'extension' ? { locked: record.locked === true, more: newer ? moreAccess(record, current) : null } : {}),
    }
  }

  async function itemView(entry, installed, { full = false, abyss = false } = {}) {
    // A mod tried from its file under the same id is not this item installed: installing this one takes its place.
    const tried = triedFor(installed, entry)
    const record = tried ? null : installed.items[entry.item.id]
    const view = record ? await installedView(record) : null
    const check = requirementsOf(entry, installed, { abyss })
    const { description, older, review, ...rest } = entry.item
    // What it points to in 深渊区 while that is not open is not named (the reviewer's 第 2、3 条 on 7f7de80): its card
    // (a mod), what it needs, what it conflicts with, what it is based on.
    const sealedHere = id => !abyss && entry.state.items.get(id)?.zone === 'abyss'
    if (rest.for && sealedHere(rest.for.id)) rest.for = { id: '', version: rest.for.version, sealed: 'abyss' }
    if (rest.conflicts) rest.conflicts = rest.conflicts.filter(id => !sealedHere(id))
    if (rest.requires?.items?.some(dep => sealedHere(dep.id))) rest.requires = { ...rest.requires, items: rest.requires.items.map(dep => (sealedHere(dep.id) ? { id: '', version: dep.version, sealed: 'abyss' } : dep)) }
    if (rest.terms?.basedOn && sealedHere(rest.terms.basedOn)) rest.terms = { ...rest.terms, basedOn: null }
    return {
      ...rest,
      ...(full ? { description, older: older.map(one => ({ version: one.version, size: one.file.size, changes: one.changes })) } : {}),
      source: entry.source.id,
      sourceName: entry.state.header.name || entry.source.label || '',
      badge: badgeOf(entry, view?.modified ?? false),
      // 装的次数 and 喜欢 (第十二节 6): the backend's daily numbers, for the official sources only; none when not read.
      counts: countsOf(entry),
      blocks: check.blocks,
      lacks: check.lacks,
      ...(full ? { needs: check.needs, deps: check.deps } : {}),
      installable: check.blocks.length === 0,
      installed: view ? { version: view.version, status: view.status, label: view.label, localId: view.localId } : null,
      ...(tried ? { triedLocally: true } : {}),
      revoked: view?.revoked ?? (entry.state.revoked ? revokedFor(entry.state.revoked, entry.item.id, entry.item.version) : null),
    }
  }

  const hosts = () => [...new Set(sources.flatMap(source => source.addresses.flatMap(address => [hostOf(address.base), address.files ? hostOf(address.files) : null]).filter(Boolean)))]

  async function status() {
    const prefs = await readPrefs()
    return {
      agreed: prefs.agreed === true,
      show15: prefs.show15 !== false,
      checkAtStart: prefs.checkAtStart !== false,
      adult: adultOpen(prefs),
      // 深渊区: open only with 成人内容 on and confirmed once more in 源.
      abyss: abyssOpen(prefs),
      // Whether it can be turned on at all (the 源 page shows its switch greyed out, 暂未开放, while not).
      abyssAvailable,
      adultOffered,
      // Whether 扩展 are a kind here at all (the page has no such choice where they are not).
      extensions: extensionsOffered,
      blur18: prefs.blur18 !== false,
      report: prefs.report !== false,
      hosts: hosts(),
      open: sources.some(source => source.keys?.length),
      sources: sources.map(source => {
        const state = loaded.get(source.id) ?? {}
        const header = state.header
        return {
          id: source.id,
          official: isOfficial(source.id),
          adult: source.id === OFFICIAL_ADULT.id,
          thirdParty: Boolean(source.thirdParty),
          print: source.thirdParty ? keyPrint(source.keys[0]) : null,
          address: source.thirdParty ? source.addresses[0]?.base ?? '' : null,
          // The official 下架表 names this third-party source as malicious: said, the player decides.
          bad: source.thirdParty ? badSourceNote(keyPrint(source.keys[0])) : null,
          name: header?.name ?? source.label ?? '',
          about: header?.about ?? '',
          closed: Boolean(state.closed || !source.keys?.length),
          read: Boolean(header),
          from: state.from ?? null,
          via: prefs.sources[source.id]?.via ?? null,
          serial: header?.serial ?? null,
          updatedAt: header?.updatedAt ?? null,
          expiresAt: header?.expiresAt ?? null,
          expired: Boolean(state.expired),
          error: state.error ?? null,
          dropped: state.dropped ?? 0,
          notices: (header?.notices ?? []).filter(notice => !notice.until || Date.parse(notice.until) + DAY_MS > now()),
          // Not one in 深渊区 while it is not open, nor 18+ with 成人内容 off (the reviewer's 第 7 条 on 9473618).
          // Only items this source lists (the reviewer's L7 on 153d2cf).
          featured: (header?.featured ?? []).filter(id => state.items?.get(id) && visible(state.items.get(id), prefs)),
        }
      }),
    }
  }

  // `offline`: the app's start with the window closed (cachedCatalog), which connects to nothing, counts included.
  async function catalog({ offline = false } = {}) {
    const [prefs, installed] = await Promise.all([readPrefs(), readInstalled()])
    await loadCounts()
    if (!offline) freshenCounts(prefs)
    const items = []
    for (const entry of allItems()) {
      if (!offered(entry.item)) continue
      if (entry.item.rating === '15' && prefs.show15 === false) continue
      // 18+ only with 成人内容 on, whichever source lists it (a third-party one too).
      if (entry.item.rating === '18' && !adultOpen(prefs)) continue
      // 深渊区 not open: only that there is one, and whose (an author's page and 关注 say 「深渊区条目（未开启）」): no name,
      // no picture, nothing of what it is.
      if (entry.item.zone === 'abyss' && !abyssOpen(prefs)) {
        // Its id is the author's own name for it: an opaque one, the same through this run (the reviewer's 第 3 条).
        items.push({ id: sealedId(entry), sealed: 'abyss', zone: 'abyss', rating: '18', source: entry.source.id, author: { handle: entry.item.author.handle, name: entry.item.author.name }, updatedAt: entry.item.updatedAt ?? null })
        continue
      }
      items.push(await itemView(entry, installed, { abyss: abyssOpen(prefs) }))
    }
    return { ...(await status()), items }
  }

  /**
   * The catalog from what is kept on this device only (no source read, no counts fetched): the app's start with the
   * window closed asks this (the release check on 7dbcef5: a source never verified here was read at every start,
   * though 启动时检查下架 was off and the settings say nothing connects then).
   */
  async function cachedCatalog() {
    await fromCacheOnly()
    return catalog({ offline: true })
  }

  /**
   * 我的发布, for a 投稿 handed in as a file (只导出文件: the backend has no record of it): what an official source kept
   * on this device lists under `id` — its version, its author's key print, its 下架 — or null. Taken down whole, it is
   * no longer listed: only its 下架 then (no version, no key). The 成人源 only with 成人内容 on; never a connection.
   */
  async function officialListing(id) {
    await fromCacheOnly()
    const prefs = await readPrefs()
    const seen = source => kindOf(source.id) === 'normal' || (kindOf(source.id) === 'adult' && adultOpen(prefs))
    const found = allItems().find(entry => entry.item.id === id && seen(entry.source))
    if (found) return { version: found.item.version, key: found.item.author?.key ?? null, scripts: found.item.scripts ? { uses: found.item.scripts.uses ?? [], hosts: found.item.scripts.hosts ?? [] } : null, revoked: found.state.revoked ? revokedFor(found.state.revoked, found.item.id, found.item.version) : null }
    for (const source of sources.filter(seen)) {
      const whole = (loaded.get(source.id)?.revoked ?? []).find(entry => entry.id === id && !entry.versions)
      if (whole) return { version: null, key: null, revoked: revokedFor([whole], id, null) ?? whole }
    }
    return null
  }

  /**
   * 接着发 on a device with no record of the work: what its 信息 were, as an official source kept here lists it (as the
   * 发布 page's form has them), or null. The 成人源 only with 成人内容 on; never a connection.
   */
  async function listedInfo(id) {
    await fromCacheOnly()
    const prefs = await readPrefs()
    const item = allItems().find(entry => entry.item.id === id && (kindOf(entry.source.id) === 'normal' || (kindOf(entry.source.id) === 'adult' && adultOpen(prefs))))?.item
    if (!item) return null
    const { name, summary, description, rating, zone, ratingWhy, tags, language, terms, conflicts } = item
    return { name, summary, description, rating, zone, ratingWhy, tags, language, terms, credits: item.credits ?? [], conflicts, scriptsWhy: item.scripts?.why ?? {}, requiresItems: item.requires?.items ?? [], ...(item.type === 'card' ? { mods: item.mods !== false } : {}), ...(item.type === 'mod' ? { forVersion: item.for?.version ?? '' } : {}), ...(item.type === 'extension' ? { access: item.access, hosts: item.hosts } : {}) }
  }

  /**
   * 发布新版本 on a device that kept no pictures of the last one (another device, or published before they were kept):
   * the item's thumbnail and previews as an official source read here has them in its cache (data URLs), only what is
   * there; never a connection. The 成人源 only with 成人内容 on.
   */
  async function cachedPictures(id) {
    await fromCacheOnly()
    const prefs = await readPrefs()
    const found = allItems().find(entry => entry.item.id === id && (kindOf(entry.source.id) === 'normal' || (kindOf(entry.source.id) === 'adult' && adultOpen(prefs))))
    if (!found) return null
    const read = async relative => {
      if (!relative) return null
      const bytes = await readFile(path.join(cacheOf(found.source.id), 'pictures', createHash('sha256').update(relative).digest('hex'))).catch(() => null)
      const type = bytes ? pictureType(bytes) : null
      return type && type !== 'image/gif' ? `data:${type};base64,${bytes.toString('base64')}` : null
    }
    return { thumb: await read(found.item.thumb), previews: (await Promise.all((found.item.previews ?? []).map(read))).filter(Boolean) }
  }

  async function detail(id) {
    const entry = await seenItem(id)
    return itemView(entry, await readInstalled(), { full: true, abyss: abyssOpen(await readPrefs()) })
  }

  // ─── 装的次数和喜欢 (第十二节 6) ───────────────────────────────────────
  // The backend's stats.json for each official source, read with the sources and again when the list is read in a later
  // UTC hour (the backend makes one an hour), and kept in workshop/stats-<kind>.json: the list shows the numbers kept (0
  // for what they leave out), and nothing when none were read.
  const statsFile = kind => path.join(dir, `stats-${kind}.json`)
  const counted = { normal: null, adult: null }
  const kindOf = sourceId => (sourceId === OFFICIAL_ADULT.id ? 'adult' : isOfficial(sourceId) ? 'normal' : null)
  // Read for its source, an item the numbers leave out has none yet (the backend lists only what is above 0): 0 and 0.
  function countsOf(entry) {
    const kind = kindOf(entry.source.id)
    const all = kind ? counted[kind]?.items : null
    if (!all || typeof all !== 'object') return null
    const one = all[entry.item.id]
    return { installs: one?.installs ?? 0, likes: one?.likes ?? 0 }
  }
  async function loadCounts() {
    for (const kind of ['normal', 'adult']) counted[kind] ??= await readJsonFile(statsFile(kind), null)
  }
  const countKinds = prefs => (prefs.adult === true && adultOffered ? ['normal', 'adult'] : ['normal'])
  // Read in this UTC hour (and not in the future: a clock put back): the backend has nothing newer.
  const readThisHour = kept => Boolean(kept) && (kept.fetchedAt ?? 0) >= hourStart(now()) && (kept.fetchedAt ?? 0) <= now()
  let countsReading = null
  let countsTriedAt = 0
  /** The list read in a later hour than the numbers kept: read them again meanwhile, the next look shows them. */
  function freshenCounts(prefs) {
    if (!prefs.agreed || countsReading || now() - countsTriedAt < COUNTS_RETRY_MS) return
    if (countKinds(prefs).every(kind => readThisHour(counted[kind]))) return
    countsTriedAt = now()
    countsReading = updateCounts(prefs).catch(() => {}).finally(() => { countsReading = null })
  }
  async function updateCounts(prefs) {
    for (const kind of countKinds(prefs)) {
      const kept = await readJsonFile(statsFile(kind), null)
      if (readThisHour(kept)) {
        counted[kind] = kept
        continue
      }
      const fresh = await stats(kind).catch(() => null)
      if (!fresh || typeof fresh.items !== 'object' || !fresh.items) continue
      const items = {}
      for (const [id, one] of Object.entries(fresh.items).slice(0, 100_000)) {
        if (one && typeof one === 'object') items[id] = { installs: Math.max(0, Math.floor(Number(one.installs) || 0)), likes: Math.max(0, Math.floor(Number(one.likes) || 0)) }
      }
      counted[kind] = { at: String(fresh.at ?? '').slice(0, 10), fetchedAt: now(), items }
      await writeJson(statsFile(kind), counted[kind])
    }
  }

  /** Which official source an item is in ('normal' | 'adult'), for 喜欢 and 计数; null for a third-party one or none. */
  function officialKindOf(id) {
    const found = allItems().find(entry => entry.item.id === id)
    return found ? kindOf(found.source.id) : null
  }

  /**
   * An item of an official source the player sees → { kind: 'normal' | 'adult' }, or null (not an official source's, or
   * not seen now: its comments wait on that, the reviewer's 第 7 条 on 7f7de80).
   */
  async function officialSeen(id) {
    const found = allItems().find(entry => entry.item.id === id)
    const kind = found ? kindOf(found.source.id) : null
    if (!kind) return null
    // One the player does not see (深渊区 not open, 18+ with 成人内容 off) is answered as one not there: an answer of its
    // own would say a guessed id is one (the reviewer's 第 7 条 on 9473618).
    if (!visible(found.item, await readPrefs())) return null
    return { kind }
  }

  /**
   * The official sources' items the player sees in the list now (as catalog shows them: 15+ by its switch, 18+ with
   * 成人内容, 深渊区 open): the only ids sent to the backend for 最近回复 (plans/19 第十节), so none of 深渊区 while it is
   * closed is ever named there.
   */
  async function shownOfficialIds() {
    const prefs = await readPrefs()
    return allItems().filter(entry => kindOf(entry.source.id) && visible(entry.item, prefs) && !(entry.item.rating === '15' && prefs.show15 === false)).map(entry => entry.item.id)
  }

  /** Of item ids (the backend's list of what the player liked): only those listed now that the player sees. */
  async function seenIds(ids) {
    const prefs = await readPrefs()
    const shown = new Set(allItems().filter(entry => visible(entry.item, prefs)).map(entry => entry.item.id))
    return (Array.isArray(ids) ? ids : []).filter(id => shown.has(id))
  }

  const badSourceNote = print => loaded.get(OFFICIAL.id)?.badSources?.find(one => one.print === print) ?? null
  /**
   * A third-party source the official 下架表 names as malicious (by its key) → that note, else null. Nothing is installed or
   * updated from it; what was installed from it is marked, and its scripts and plugins are turned off and held off until the
   * player turns them on knowingly (设计稿第八节 5; the player's choice 2026-12-05).
   */
  const badSourceOf = id => {
    // A third-party source's id is its key's fingerprint (thirdPartyId): what was installed from it says which key, even
    // once the player removed the source (第九次复核 X4).
    if (typeof id === 'string' && /^tp-[a-f0-9]{16}$/.test(id)) return badSourceNote(id.slice(3))
    const source = sourceOf(id)
    return source?.thirdParty && source.keys?.length ? badSourceNote(keyPrint(source.keys[0])) : null
  }

  /** Why an item cannot be installed, in words. */
  function blockText(block) {
    switch (block.code) {
      case 'app': return msg`需要 ${block.need} 以上的应用，现在是 ${block.have}，先到 设置 → 更多 → 更新 更新应用`
      case 'feature': return msg`这个平台没有「${block.feature}」功能`
      case 'unknown-feature': return msg`需要这个版本还不认识的功能「${block.feature}」，先更新应用`
      case 'missing-item': return msg`需要的「${block.item}」在工坊里找不到了`
      case 'dep-blocked': return msg`需要的「${block.item}」在这里装不了`
      case 'bad-source': return msg`官方把这个源标为恶意，不能从它安装或更新`
      case 'cicapack': return msg`带素材的卡要更新的版本才能从工坊安装`
      case 'remote': return msg`这个条目会从网上加载代码运行，官方的工坊不收这种`
      case 'unread': return msg`这一版的脚本还没有人工读过，暂时不能安装`
      case 'pack-scripts': return msg`带脚本的内容包还不能从工坊安装`
      case 'abyss-closed': return msg`它需要一个深渊区的条目：先在「源」里开启深渊区`
      case 'size': return msg`文件太大`
      case 'no-extensions': return msg`这个版本的应用不能装扩展`
      case 'third-party-extension': return msg`第三方源里的扩展没有人替你读过代码，不能从工坊安装。信得过作者的话，向他要 .cicaext 文件自己装`
      case 'needs-extension': return msg`它要用扩展「${block.item}」：先把那个扩展装上`
      case 'mod-version': return block.newer ? msg`这个 mod 适用「${block.item}」${block.range}，你装的是 ${block.have}，先更新那张卡` : msg`这个 mod 适用「${block.item}」${block.range}，你装的是 ${block.have}`
      case 'mods-refused': return msg`「${block.item}」的作者不接受别人做的 mod`
      case 'no-remix': return msg`「${block.item}」的许可不允许改编，别人不能给它做 mod`
      default: return block.code
    }
  }

  // ─── installing ───────────────────────────────────────────────────────

  /**
   * An item's file (this version, or `file` of an older one), fetched and checked against its SHA-256: its bytes, or
   * for a 文件包 or mod a DiskFile (zip-source.mjs), kept in the cache and read from there, never whole in memory.
   * Each may weigh what its source may carry (maxFileOf: 500 MB from the official ones, 100 MB from a third party).
   */
  async function fileOf(entry, file = entry.item.file) {
    // Of the 成人源: the addresses it had, all of them tried; null when it was just asked where it is.
    let tried = null
    const urls = async () => {
      const had = entry.source.id === OFFICIAL_ADULT.id && sourceOf(OFFICIAL_ADULT.id)?.addresses.length > 0
      const source = entry.source.id === OFFICIAL_ADULT.id ? await adultForDownload() : entry.source
      if (had) tried = source.addresses
      const preferred = source.addresses.find(a => a.base === entry.state.address?.base && a.files === entry.state.address?.files)
      return addressOrder(source, preferred).map(address => fileUrl(address, file))
    }
    const max = maxFileOf(file.name, isOfficial(entry.source.id))
    // Not pruned from the cache while an install or update has it in hand (the reviewer's M1 on e3e140a).
    hold(file.sha256)
    try {
      const fetched = from => (packLike(file.name) ? bigFileOf(entry, file, from, max) : checked(entry.source, from, file.sha256, max, 'files', `.${fileKind(file.name)}`))
      try {
        return await fetched(urls)
      } catch (error) {
        // Nobody answered at the addresses it had: once more at the ones it has now, if they are others.
        const moved = tried && error.failures?.length && error.failures.every(notReached) ? await adultMoved(tried) : []
        if (!moved.length) throw error
        return await fetched(async () => moved.map(address => fileUrl(address, file)))
      }
    } catch (error) {
      // Not enough room: said as it is.
      if (error.status) throw error
      if (error.code === 'cancelled' || held.getStore()?.controller.signal.aborted) throw failure(409, msg`已取消下载`, { cancelled: true })
      if (error.failures?.length) {
        if (error.failures.some(e => e?.badContent)) throw failure(502, msg`下载失败：文件校验没通过，指纹对不上`)
        if (error.failures.every(e => e?.httpStatus === 404)) throw failure(502, msg`下载失败：该版本文件不存在`)
        if (error.failures.every(notReached)) throw failure(502, msg`下载失败：连不上下载服务器`)
      }
      throw failure(502, msg`下载失败：${error.message}`)
    }
  }

  /**
   * 共同更新: the file of an item as an official source lists it now (to compare an update handed in against), fetched as
   * installing fetches it (kept in the cache). → { name, data, version }; not listed in an official source: 404.
   */
  async function listedFile(itemId) {
    await ensureRead()
    const entry = allItems().find(one => isOfficial(one.source.id) && one.item.id === itemId)
    if (!entry) throw failure(404, msg`官方工坊里找不到这个作品（可能还没刷新到）`)
    return { name: entry.item.file.name, data: await fileOf(entry), version: entry.item.version, type: entry.item.type, title: entry.item.name }
  }

  // Big downloads one at a time (a phone has one connection and little room), and what each has got so far, for the
  // page (downloads()), each under its own id, with what stops it (cancelDownload).
  let bigLane = Promise.resolve()
  const downloading = new Map()
  const stoppers = new Map()
  // The task each download is part of (its stop: holding).
  const downloadTasks = new Map()

  /** A cached big file still holds what it should: its size, then its SHA-256 read as a stream. → its path, or null. */
  async function keptFile(sourceId, sha, ext, size = null) {
    const file = path.join(cacheOf(sourceId), 'files', `${sha}.${ext}`)
    const info = await stat(file).catch(() => null)
    if (!info?.isFile() || (size && info.size !== size)) return null
    return (await hashFile(file).catch(() => null)) === sha ? diskFile(file, info.size) : null
  }

  /**
   * A 文件包 or mod: from the cache when it is there and holds, else downloaded to it (downloadTo) after the room for it
   * is checked: about 2.5 times its size (the file, and what it unpacks to), 1.5 times when it is kept already. The
   * download takes at most the listed size (a server saying more is refused before it is read), so the room checked
   * is enough. It may be stopped (cancelDownload) waiting or under way; it stops itself when too slow, or past a
   * deadline that grows with its size.
   */
  async function bigFileOf(entry, file, addresses, max) {
    const ext = fileKind(file.name)
    // A listing that gives no size: taken as the most such a file may weigh, for the room, the deadline (the page then
    // shows how much has come, with no share of a whole).
    const known = Number.isFinite(file.size) && file.size > 0
    const weight = known ? file.size : max
    const kept = await keptFile(entry.source.id, file.sha256, ext, known ? file.size : null)
    if (kept) {
      await roomFor(entry.item.name, kept.size * 1.5)
      return kept
    }
    const id = randomBytes(8).toString('hex')
    const stop = new AbortController()
    stoppers.set(id, stop)
    downloading.set(id, { id, itemId: entry.item.id, ticket: held.getStore()?.ticket ?? '', name: entry.item.name, received: 0, total: known ? file.size : 0, waiting: true })
    downloadTasks.set(id, held.getStore()?.controller ?? null)
    const run = bigLane.then(async () => {
      if (stop.signal.aborted) throw cancelledError()
      downloading.set(id, { ...downloading.get(id), waiting: false })
      // One that came in while this waited.
      const again = await keptFile(entry.source.id, file.sha256, ext, known ? file.size : null)
      if (again) return again
      // The room looked at now, after the download before this one has taken its share.
      await roomFor(entry.item.name, weight * 2.5)
      const urls = await addresses()
      if (stop.signal.aborted) throw cancelledError()
      const dest = path.join(cacheOf(entry.source.id), 'files', `${file.sha256}.${ext}`)
      await mkdir(path.dirname(dest), { recursive: true })
      const deadline = Date.now() + Math.max(10 * 60 * 1000, (2 * weight * 1000) / DEADLINE_RATE)
      // An update: only the parts of it that are not in the version kept here (增量更新), where that can be; else whole.
      const say = change => downloading.has(id) && downloading.set(id, { ...downloading.get(id), ...change })
      const base = known ? await oldFileOf(entry) : null
      if (base) {
        const parts = rangesOf(urls, { size: file.size, proxy: proxy(), retryMs: downloadRetryMs, signal: stop.signal, deadline, ...downloadLimits })
        let need = file.size
        try {
          if (await deltaTo(base, dest, { sha: file.sha256, size: file.size, fetchRange: parts.fetchRange, stopped: parts.stopped, onPlan: bytes => { need = bytes; say({ total: bytes, whole: file.size }) }, onProgress: received => say({ received }) })) {
            const job = jobs.get(downloading.get(id)?.ticket)
            if (job) job.partial = { fetched: need, whole: file.size }
            return diskFile(dest, file.size)
          }
        } finally {
          parts.close()
        }
        say({ received: 0, total: file.size, whole: 0 })
      }
      await downloadTo(urls, dest, { sha: file.sha256, max, size: known ? file.size : null, proxy: proxy(), retryMs: downloadRetryMs, signal: stop.signal, deadline, ...downloadLimits, onProgress: received => downloading.set(id, { ...downloading.get(id), received }) })
      return diskFile(dest, (await stat(dest)).size)
    })
    bigLane = run.catch(() => {})
    // 取消 while it waits behind another (one for 做成 mod, outside the queue, say) takes effect at once: it is not
    // waited for. When its turn comes it sees it was stopped and does nothing.
    const stopped = new Promise((_, reject) => stop.signal.addEventListener('abort', () => reject(cancelledError()), { once: true }))
    try {
      return await Promise.race([run, stopped])
    } finally {
      downloading.delete(id)
      stoppers.delete(id)
      downloadTasks.delete(id)
    }
  }

  /** The version of `entry`'s 文件包 or mod installed here, or one before it, still kept on disk: its path, or null. */
  async function oldFileOf(entry) {
    const record = (await readInstalled()).items[entry.item.id]
    if (record?.source !== entry.source.id) return null
    for (const one of [record, ...(record.history ?? [])]) {
      if (!packLike(one.fileName ?? '')) continue
      const file = path.join(cacheOf(entry.source.id), 'files', `${one.fileSha256}.${fileKind(one.fileName)}`)
      if (!(await stat(file).catch(() => null))?.isFile()) continue
      hold(one.fileSha256)
      return file
    }
    return null
  }

  /** Stops the download `id` (waiting or under way): what it wrote is deleted, its install says 已取消下载. */
  function cancelDownload(id) {
    const stop = stoppers.get(id)
    if (!stop) throw failure(404, msg`这个下载已经结束了`)
    stop.abort()
    // The rest of what it was for (an install's other files) stops too.
    downloadTasks.get(id)?.abort(cancelledError())
    return { ok: true }
  }

  /** Throws (507) when the disk the app keeps its data on has less than `need` bytes free. Unknown free room: goes on. */
  async function roomFor(name, need) {
    const free = await freeSpace(store.dirs.root).catch(() => Infinity)
    if (!(free < need)) return
    const mb = bytes => `${Math.ceil(bytes / 1048576)} MB`
    throw failure(507, msg`存储空间不够：装「${name}」要大约 ${mb(need)}，现在只剩 ${mb(free)}。清出一些空间再试`)
  }

  /** What is being downloaded now: [{ id, itemId, ticket, name, received, total, waiting }]. */
  const downloads = () => [...downloading.values()]

  /**
   * The file still says what the item says. A pack with code is not installed; a card's code is read here again and
   * joined with what the item lists (第九节: the union counts) → the card's scripts, or null. A card with code its
   * item does not declare (`declared`: the current version), or that loads code from the web, is not installed.
   */
  async function checkContent(entry, bytes, declared = true, kind = fileKind(entry.item.file.name)) {
    if (kind === 'cicaext') return extensionContent(entry, bytes, declared)
    let json = null
    // A 文件包 or mod may weigh what its source may carry; it unpacks to at most twice that.
    const max = maxFileOf(`file.${kind}`, isOfficial(entry.source.id))
    if (kind === 'cicamod') {
      // A mod: its code is counted as a card's would be (its scripts, HTML openings and regex); every file checked first.
      const read = await readModFile(bytes, { max })
      await read.close()
      if (read.mod.for !== entry.item.for.id) throw failure(400, msg`这个 mod 的文件写的卡和清单里的不一样，没有安装`)
      json = modAsCard(read.mod)
    } else if (kind === 'cicapack') {
      // A 文件包: every file as its files.json says before anything in it is read; the card inside is what is scanned.
      await checkCicapack(bytes, max)
      json = await local.packCardJson(bytes)
    } else if (kind === 'json' && entry.item.type !== 'card') {
      try {
        json = JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''))
      } catch {
        throw failure(400, msg`工坊里的这个文件不是 JSON`)
      }
    } else json = cardRawOf(kind === 'png' ? 'card.png' : 'card.json', bytes)
    // What cannot be read is not taken for "no code": the import would read it another way, or not at all.
    if (!json || typeof json !== 'object') throw failure(400, msg`读不出这个文件的内容，没有安装`)
    if (entry.item.type === 'plugin') {
      // A plugin: its scripts and pages read as a card's code is; the union of what the source lists and what is found.
      const plugin = cleanPluginFile(json)
      if (!plugin) throw failure(400, msg`这不是 CicaTavern 的插件文件`)
      const { scripts: found } = abilityPlan(plugin)
      if (found && declared && !entry.item.scripts) throw failure(400, msg`这个文件里有脚本，但清单里没写，没有安装`)
      const scripts = unionScripts(declared ? entry.item.scripts : null, found)
      if (scripts?.remote) throw failure(400, msg`这个条目会从网上加载代码运行，官方的工坊不收这种`)
      return scripts
    }
    if (entry.item.type !== 'card' && entry.item.type !== 'mod') {
      if (runsCode(scriptSigns(entry.item.type, json))) throw failure(400, msg`带脚本的内容包还不能从工坊安装`)
      return null
    }
    const found = scanCard(json)
    if (found && declared && !entry.item.scripts) throw failure(400, msg`这个文件里有脚本，但清单里没写，没有安装`)
    const scripts = unionScripts(declared ? entry.item.scripts : null, found)
    if (scripts?.remote) throw failure(400, msg`这个条目会从网上加载代码运行，官方的工坊不收这种`)
    return scripts
  }

  /**
   * An extension's file says what the item says (`declared`: the version listed now): the same id, version, uses and
   * addresses as the review passed. → its { access, hosts }.
   */
  async function extensionContent({ item }, bytes, declared) {
    const { manifest } = await readPackage(bytes).catch(error => {
      throw failure(400, msg`读不出这个扩展，没有安装：${error.message}`)
    })
    if (manifest.id !== item.extension.id) throw failure(400, msg`这个文件是扩展「${manifest.id}」，清单里写的是「${item.extension.id}」，没有安装`)
    if (declared && manifest.release !== item.version) throw failure(400, msg`这个文件的版本是 ${manifest.release}，清单里写的是 ${item.version}，没有安装`)
    if (declared && !sameAccess(manifest, item)) throw failure(400, msg`这个文件写的「会用到什么」和清单里的不一样，没有安装`)
    return { access: manifest.access ?? {}, hosts: manifest.hosts }
  }

  /**
   * Text in a card, preset or world book that may lead the model to write a page with a script (专门复核 W3, a known
   * limit): { count, where } or null. Read from the file itself, whatever its listing says; never a reason to refuse.
   */
  async function promptCodeOf(entry, bytes, kind) {
    if (!['card', 'preset', 'worldbook', 'style'].includes(entry.item.type)) return null
    try {
      const json = kind === 'cicapack' ? await local.packCardJson(bytes)
        : kind === 'json' && entry.item.type !== 'card' ? JSON.parse(bytes.toString('utf8').replace(/^﻿/, ''))
          : cardRawOf(kind === 'png' ? 'card.png' : 'card.json', bytes)
      return scanPromptCode(entry.item.type, json)
    } catch {
      return null
    }
  }

  async function putEntry(entry, { file = entry.item.file, version = entry.item.version, serial = entry.item.serial, replace = null, record = null, installed, device = null, snapshot = true }) {
    const bytes = await fileOf(entry, file)
    const scripts = await checkContent(entry, bytes, file.sha256 === entry.item.file.sha256, fileKind(file.name))
    const promptCode = await promptCodeOf(entry, bytes, fileKind(file.name))
    if (entry.item.type === 'mod') {
      // A mod is only recorded here; stack() puts it on its card.
      const at = new Date(now()).toISOString()
      const others = Object.values(installed.items).filter(one => one.type === 'mod' && one.for === entry.item.for.id && one.id !== entry.item.id)
      installed.items[entry.item.id] = {
        id: entry.item.id,
        source: entry.source.id,
        type: 'mod',
        name: entry.item.name,
        version,
        serial,
        fileSha256: file.sha256,
        fileName: file.name,
        for: entry.item.for.id,
        forVersion: entry.item.for.version,
        enabled: record ? record.enabled !== false : true,
        order: record?.order ?? others.reduce((most, one) => Math.max(most, one.order ?? 0), 0) + 1,
        localId: null,
        label: entry.item.name,
        installedAt: record?.installedAt ?? at,
        ...(record ? { updatedAt: at } : {}),
        history: record ? [{ version: record.version, fileSha256: record.fileSha256, fileName: record.fileName, at: record.updatedAt ?? record.installedAt }, ...(record.history ?? [])].slice(0, KEEP_VERSIONS - 1) : [],
        thumb: entry.item.thumb ? { source: entry.source.id, path: entry.item.thumb } : null,
        scripts: scripts ? { uses: scripts.uses, hosts: scripts.hosts, sha256: scripts.sha256 } : null,
        notes: record?.notes ?? [],
      }
      return installed.items[entry.item.id]
    }
    const put = await local.put(entry.item.type, bytes, { name: entry.item.name, fileName: file.name, replace, sha256: file.sha256, ...(entry.item.type === 'extension' ? { device, snapshot, workshop: { item: entry.item.id, source: entry.source.id, version } } : {}) })
    if (entry.item.type === 'card') await local.cardScripts(put.localId, { scripts, official: isOfficial(entry.source.id), update: Boolean(replace) })
    // A plugin from the official source was read by a person before it was listed (checkRequires: unread); any other is 未审核.
    if (entry.item.type === 'plugin') await local.pluginScripts(put.localId, { scripts, reviewed: isOfficial(entry.source.id), before: replace ? record?.scripts ?? null : null })
    const localPrint = await local.print(entry.item.type, put.localId)
    const at = new Date(now()).toISOString()
    const history = record ? [{ version: record.version, fileSha256: record.fileSha256, fileName: record.fileName, at: record.updatedAt ?? record.installedAt }, ...(record.history ?? [])].slice(0, KEEP_VERSIONS - 1) : []
    installed.items[entry.item.id] = {
      id: entry.item.id,
      source: entry.source.id,
      type: entry.item.type,
      name: entry.item.name,
      version,
      serial,
      fileSha256: file.sha256,
      // The file's name says its kind: a card's mods are put over this file again (stack).
      fileName: file.name,
      localId: put.localId,
      label: put.label,
      localPrint,
      installedAt: record?.installedAt ?? at,
      ...(record ? { updatedAt: at } : {}),
      history,
      ...(put.adopted ? { adopted: true } : {}),
      thumb: entry.item.thumb ? { source: entry.source.id, path: entry.item.thumb } : null,
      // Its 分区 and 分级: from 深渊区, or 18+, held while that is not open (heldWhy).
      ...(entry.item.zone ? { zone: entry.item.zone } : {}),
      rating: entry.item.rating,
      // What its code may do, as confirmed by installing it: an update that can do more asks again (第八节 2.4).
      ...(entry.item.type === 'extension' ? { access: scripts.access, hosts: scripts.hosts } : {}),
      scripts: scripts && entry.item.type !== 'extension' ? { uses: scripts.uses, hosts: scripts.hosts, sha256: scripts.sha256 } : null,
      // Text that may lead the model to write a page with a script (专门复核 W3): said in 已安装, never a refusal.
      ...(promptCode ? { promptCode } : {}),
    }
    return installed.items[entry.item.id]
  }

  /** What 安装 would do, for the page to show before it does it. */
  async function preview(id) {
    const entry = await seenItem(id)
    const installed = await readInstalled()
    // A mod for a card the player imported by hand, byte for byte a version reviewed: that card is taken, not a new one.
    const abyss = abyssOpen(await readPrefs())
    const adoptable = entry.item.type === 'mod' ? await adoptableCard(installed, entry, abyss) : null
    if (adoptable) adopt(installed, entry, adoptable.match, adoptable.card)
    const view = await itemView(entry, installed, { full: true, abyss })
    const toInstall = view.deps.filter(dep => !dep.installed && dep.available).map(dep => {
      const item = entry.state.items.get(dep.id)
      return { id: item.id, name: item.name, type: item.type, version: item.version, size: item.file.size }
    })
    const conflicts = []
    for (const other of [entry.item, ...toInstall.map(dep => entry.state.items.get(dep.id))]) {
      for (const otherId of other.conflicts) if (installed.items[otherId]) conflicts.push({ item: other.id, with: otherId, name: installed.items[otherId].name })
      for (const record of Object.values(installed.items)) {
        const there = loaded.get(record.source)?.items?.get(record.id)
        if (there?.conflicts.includes(other.id)) conflicts.push({ item: other.id, with: record.id, name: record.name })
      }
    }
    const record = triedFor(installed, entry) ? null : installed.items[id]
    const changes = [
      ...(record
        ? [{ kind: 'replace', type: entry.item.type, name: record.label ?? record.name, modified: view.installed?.status === 'modified' }]
        : [{ kind: 'add', type: entry.item.type, name: entry.item.name }]),
      ...(adoptable ? [{ kind: 'adopt', type: 'card', name: adoptable.card.name }] : []),
      ...toInstall.map(dep => ({ kind: 'add', type: dep.type, name: dep.name })),
    ]
    // A new card's 世界书 and 正则集 it needs, coming with it or here already: offered to be put on it, ticked (the
    // player's choice, 2026-12-07, 3.0.0 screenshots: 雁回关's 北境设定集 was put on no card). The page puts them on
    // once the card is in. An update keeps them where the player has them.
    // One here already under that id but from another source (a third-party copy, say) is not the one the card was
    // made with: offered unticked, saying whose it is (the reviewer's 3-a on e1f3ca7).
    const attach = entry.item.type === 'card' && !record
      ? view.deps.filter(dep => ['worldbook', 'regex'].includes(dep.type) && dep.available && !dep.sealed).map(dep => {
        const have = installed.items[dep.id]
        const same = !have || have.source === entry.source.id
        return {
          id: dep.id, type: dep.type, name: dep.name,
          localId: have?.localId ?? null,
          ticked: same,
          ...(same ? {} : { fromName: loaded.get(have.source)?.header?.name || sourceOf(have.source)?.label || have.source }),
        }
      })
      : []
    // An extension: the one of its id here from elsewhere (a file, another item), whose place it takes.
    const other = entry.item.type === 'extension' ? (await local.extensions()).find(one => one.id === entry.item.extension.id && one.workshop?.item !== id) ?? null : null
    return { item: view, ...(other ? { replaces: { name: other.name, release: other.release, workshop: other.workshop?.item ?? null } } : {}), deps: toInstall, attach, conflicts, changes, blocks: view.blocks.map(block => ({ ...block, text: blockText(block) })), lacks: view.lacks, size: entry.item.file.size + toInstall.reduce((sum, dep) => sum + dep.size, 0) }
  }

  /**
   * 安装: the item and (unless said otherwise) the 依赖 it lacks. The page can undo it once.
   * An extension: switched on for `device`, a snapshot made first unless `snapshot` is false; over one of its id from
   * elsewhere only once the page has said so (`replaceOther`: preview's `replaces`).
   */
  function install(id, { withDeps = true, choice = null, ticket = '', device = '', snapshot = true, replaceOther = false } = {}) {
    return tracked('install', id, ticket, (key, begin) => oneAtATime(async () => {
      await begin()
      const entry = await seenItem(id)
      const abyss = abyssOpen(await readPrefs())
      const installed = await readInstalled()
      // A mod tried from its file under this id: the workshop's takes its place, on or off as it was (第三期 1).
      const tried = triedFor(installed, entry)
      // A try-out under this id that is not this mod for this card: two things under one id (the release review).
      if (installed.items[id]?.source === LOCAL_SOURCE && !tried) throw failure(409, msg`编号「${id}」已经被另一个装过的条目用了`)
      if (installed.items[id] && !tried) throw failure(409, msg`已经装过了，用「更新」`)
      if (tried) delete installed.items[id]
      const adoptable = entry.item.type === 'mod' ? await adoptableCard(installed, entry, abyss) : null
      const done = []
      if (adoptable) {
        adopt(installed, entry, adoptable.match, adoptable.card)
        done.push(entry.item.for.id)
      }
      const check = requirementsOf(entry, installed, { abyss })
      if (check.blocks.length) {
        if (adoptable) delete installed.items[entry.item.for.id]
        throw failure(400, blockText(check.blocks[0]), { blocks: check.blocks })
      }
      const other = entry.item.type === 'extension' ? (await local.extensions()).find(one => one.id === entry.item.extension.id) ?? null : null
      if (other && !replaceOther) throw failure(409, msg`已经装了一个编号相同的扩展「${other.name}」，装上会换掉它`, { replaces: { name: other.name, release: other.release, workshop: other.workshop?.item ?? null } })
      try {
        if (withDeps) {
          for (const dep of check.deps.filter(one => !one.installed)) {
            const depEntry = { ...entry, item: entry.state.items.get(dep.id) }
            if (installed.items[dep.id]) continue
            await putEntry(depEntry, { installed })
            done.push(dep.id)
          }
        }
        await putEntry(entry, { installed, device, snapshot })
        // The one whose place it took, from another item: that item is not installed any more.
        if (other?.workshop && other.workshop.item !== id) delete installed.items[other.workshop.item]
        if (tried) Object.assign(installed.items[id], { enabled: tried.enabled !== false, order: tried.order ?? installed.items[id].order })
        done.push(id)
        // A mod: put on its card now. What its code can do was on the page that asked (预览), so that is the yes.
        if (entry.item.type === 'mod') await stack(installed, entry.item.for.id, { choice, confirmMore: true })
      } catch (error) {
        // What this install put in already comes out again: it is all or nothing.
        for (const doneId of done) {
          const record = installed.items[doneId]
          if (record && !record.adopted && record.type !== 'mod') await local.remove(record.type, record.localId, { bin: false }).catch(() => {})
          delete installed.items[doneId]
        }
        throw error
      }
      // Undoing this install takes the workshop's off; the try-out stays gone (its file is the player's to install again).
      // Not over an extension that was here before: its own 退回 brings that one back.
      installed.undo = other ? null : { at: new Date(now()).toISOString(), ids: done }
      await saveInstalled(installed)
      // 安装计数: the ids from the official sources, nothing else, unless the player turned it off. Never waited for.
      const prefs = await readPrefs()
      const reported = done.filter(doneId => isOfficial(installed.items[doneId]?.source))
      if (prefs.report !== false && reported.length) Promise.resolve().then(() => report(reported)).catch(() => {})
      return { installed: await Promise.all(done.map(doneId => installedView(installed.items[doneId], installed))), undo: installed.undo, ...(tried ? { replaced: 'local' } : {}) }
    }, key))
  }

  /**
   * 从文件装 mod (plans/35 第三节 1): a .cicamod made on this device (by its author, or their agent), put on the card it
   * names as the workshop's mods are, to try before it is handed in. Only on a card installed from the workshop (or one
   * imported by hand that is, byte for byte, a version the official source reviewed): a mod is the difference from that
   * file. Recorded as LOCAL_SOURCE: 「本地 · 未审核」, no listing, no updates, never counted. Its card's scripts are held
   * off as a third-party mod's are. One with the same id (mod.json's own `id`, else the file's name) takes the place of
   * the one there, on or off as it was. The card versions it says it is for are said, not enforced (an author tries the
   * edge of them). Asks first (409) as installing does: the card changed here, its code able to do more.
   * → { installed: view, replaced: 'local' | 'workshop' | null, notices: [text] }
   */
  function installModFile(bytes, fileName, { choice = null, confirmMore = false } = {}) {
    return oneAtATime(async () => {
      let mod
      try {
        const read = await readModFile(bytes, { max: OFFICIAL_MAX_PACK_FILE })
        mod = read.mod
        await read.close?.()
      } catch (error) {
        throw failure(400, msg`读不出这个 mod：${error.message}`)
      }
      if (scanCard(modAsCard(mod))?.remote) throw failure(400, msg`这个 mod 会从网上加载代码运行，不能装`)
      const installed = await readInstalled()
      let card = installed.items[mod.for]?.type === 'card' ? installed.items[mod.for] : null
      if (!card) {
        // A card imported by hand that is a version the official source reviewed: taken as installed from there.
        const match = (await sameAsReviewed(installed)).find(one => one.id === mod.for)
        const listed = match && allItems().find(one => isOfficial(one.source.id) && one.item.id === mod.for)
        if (listed) {
          adopt(installed, { source: listed.source, state: listed.state }, match, await store.getCard(match.cardId))
          card = installed.items[mod.for]
        }
      }
      if (!card) {
        const name = allItems().find(one => one.item.id === mod.for)?.item.name ?? mod.for
        throw failure(404, msg`这个 mod 是给「${name}」的：先从工坊装上这张卡`)
      }
      const base = String(fileName ?? '').replace(/\.cicamod$/i, '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48)
      const id = mod.id ?? `${LOCAL_SOURCE}.${base || sha256(bytes).slice(0, 12)}`
      const before = installed.items[id] ?? null
      if (before && before.type !== 'mod') throw failure(409, msg`编号「${id}」已经被另一个装过的条目用了`)
      if (before && before.for !== mod.for) throw failure(409, msg`编号「${id}」已经是给另一张卡的 mod 了：先卸载那个`)
      const sha = sha256(bytes)
      const at = new Date(now()).toISOString()
      const others = Object.values(installed.items).filter(one => one.type === 'mod' && one.for === mod.for && one.id !== id)
      const label = String(fileName ?? '').replace(/\.cicamod$/i, '').slice(0, 80) || id
      installed.items[id] = {
        id,
        source: LOCAL_SOURCE,
        type: 'mod',
        name: label,
        version: '',
        serial: 0,
        fileSha256: sha,
        fileName: `${id}.cicamod`,
        for: mod.for,
        // Put on whatever version of the card is installed; the versions it names are only said.
        forVersion: '',
        wantVersion: mod.forVersion,
        enabled: before ? before.enabled !== false : true,
        order: before?.order ?? others.reduce((most, one) => Math.max(most, one.order ?? 0), 0) + 1,
        localId: null,
        label,
        installedAt: at,
        history: [],
        thumb: null,
        scripts: null,
        notes: [],
      }
      // Kept as an installed file is (keptBytes reads it from here), before its card is stacked with it.
      await mkdir(path.join(cacheOf(LOCAL_SOURCE), 'files'), { recursive: true })
      await writeFile(path.join(cacheOf(LOCAL_SOURCE), 'files', `${sha}.cicamod`), bytes)
      hold(sha)
      await stack(installed, mod.for, { choice, confirmMore })
      // 撤销 is the last install's, and this changed what it would undo (a card under a try-out taken away, the try-out
      // itself): gone, as a mod switched on or off clears it (setMod; the release review on 5e29318).
      installed.undo = null
      await saveInstalled(installed)
      const notices = []
      if (before) notices.push(before.source === LOCAL_SOURCE ? msg`替换了本地测试版` : msg`替换了工坊版`)
      if (mod.forVersion && !versionInRange(card.version, mod.forVersion)) notices.push(msg`这个 mod 写的是给 ${mod.forVersion} 版本的，你装的是 ${card.version}`)
      return { installed: await installedView(installed.items[id], installed), replaced: before ? (before.source === LOCAL_SOURCE ? 'local' : 'workshop') : null, notices }
    })
  }

  /**
   * 更新 to the version listed now, or 回到上一版 (`back`). Changed here since it was installed, the
   * player chooses first: 'overwrite' (the new version over the changes), 'new' (installed beside it,
   * the changed one left as the player's own) or nothing (409, which says so; 不更新 is not asking).
   */
  function update(id, { choice = null, back = false, confirmMore = false, ticket = '', snapshot = true } = {}) {
    return tracked(back ? 'rollback' : 'update', id, ticket, (key, begin) => oneAtATime(async () => {
      await begin()
      // Nothing of 深渊区 fetched while it is not open (nor of 18+ with 成人内容 off): no update, no going back; and
      // answered as for an id that is not there, before anything else, so a guess learns nothing (the reviewer's M5).
      const entry = await seenItem(id)
      const installed = await readInstalled()
      const record = installed.items[id]
      if (!record) throw failure(404, msg`还没装过这个条目`)
      const view = await installedView(record)
      let target = { file: entry.item.file, version: entry.item.version, serial: entry.item.serial }
      if (back) {
        const older = entry.item.older.find(one => one.version === view.back) ?? (view.back === entry.item.version ? { version: entry.item.version, file: entry.item.file } : null)
        if (!older) throw failure(400, msg`工坊里已经没有更早的版本了`)
        target = { file: older.file, version: older.version, serial: 0 }
      } else {
        if (!view.newer) throw failure(400, msg`已经是最新版`)
        const check = requirementsOf(entry, installed, { abyss: abyssOpen(await readPrefs()) })
        if (check.blocks.length) throw failure(400, blockText(check.blocks[0]), { blocks: check.blocks })
      }
      const modded = record.type === 'card' && (record.modded || modsOf(installed, id).length > 0)
      if ((view.modified || (modded && (await layers.changed(record.localId)))) && !['overwrite', 'new'].includes(choice)) throw failure(409, msg`这个条目在本地改过`, { needsChoice: true, ...(record.type === 'mod' ? { modsOnly: true } : {}) })
      // A version whose code can do more than the one installed: said first, installed only on a yes (第八节 2.4).
      const next = await checkContent(entry, await fileOf(entry, target.file), target.file.sha256 === entry.item.file.sha256, fileKind(target.file.name))
      if (record.type === 'mod') {
        // A mod's new version: recorded, then its card stacked again (which asks when the code can do more).
        const before = JSON.stringify(installed)
        const saved = await putEntry(entry, { ...target, record, installed })
        try {
          await stack(installed, record.for, { choice, confirmMore })
        } catch (error) {
          Object.assign(installed, JSON.parse(before))
          throw error
        }
        installed.undo = null
        await saveInstalled(installed)
        return { installed: await installedView(saved, installed) }
      }
      if (record.type === 'extension') {
        // Said first when it uses more; its switches stay as they are, on every device.
        const more = moreAccess(record, next)
        if (more && !confirmMore) throw failure(409, msg`新版本用到的东西变多了`, { needsConfirm: true, more })
        const saved = await putEntry(entry, { ...target, replace: record.localId, record, installed, snapshot })
        installed.undo = null
        await saveInstalled(installed)
        return { installed: await installedView(saved, installed) }
      }
      const diff = upgradeDiff(record.scripts, next)
      if (diff.more && !confirmMore) throw failure(409, msg`新版本的脚本多了能力`, { needsConfirm: true, more: addedBy(diff) })
      // A card with mods: the new version with them over it is what is asked about, before anything is written.
      const confirmed = record.scripts
      if (modded) {
        const trial = JSON.parse(JSON.stringify(installed))
        Object.assign(trial.items[id], { fileSha256: target.file.sha256, fileName: target.file.name, version: target.version })
        await stack(trial, id, { choice: 'overwrite', confirmMore, confirmed, dryRun: true })
        // Its pictures back to its own (a 文件包's new version puts its own over them); the copy let go.
        if (choice !== 'new' && !view.missing) await layers.restore(record.localId)
        await layers.forget(record.localId)
      }
      const replace = view.missing || choice === 'new' ? null : record.localId
      const saved = await putEntry(entry, { ...target, replace, record, installed })
      if (choice === 'new') saved.keptLocal = record.localId
      if (modded) await stack(installed, id, { choice: 'overwrite', confirmMore: true, confirmed })
      installed.undo = null
      await saveInstalled(installed)
      // The mods that are on but not for this version: they wait (第八节 3), and the page says so.
      const paused = modsOf(installed, id).filter(one => one.enabled !== false && !versionInRange(saved.version, one.forVersion ?? '')).map(one => one.name)
      return { installed: await installedView(saved, installed), ...(paused.length ? { paused } : {}) }
    }, key))
  }

  /** 撤销这次安装: what the last install put in comes out, once, if nothing was installed or updated since. */
  function undo() {
    return oneAtATime(async () => {
      const installed = await readInstalled()
      if (!installed.undo?.ids?.length) throw failure(400, msg`没有可以撤销的安装`)
      const removed = []
      // The mods first, each card stacked again without them while it is still recorded (one adopted, below, goes
      // back to the player's file as it was); then the rest.
      const ids = installed.undo.ids.filter(id => installed.items[id])
      const restack = new Set()
      for (const id of ids.filter(one => installed.items[one].type === 'mod')) {
        restack.add(installed.items[id].for)
        delete installed.items[id]
        removed.push(id)
      }
      for (const cardId of restack) if (installed.items[cardId]) await stack(installed, cardId, { choice: 'overwrite', confirmMore: true })
      for (const id of ids.filter(one => installed.items[one])) {
        const record = installed.items[id]
        if (!record.adopted) await local.remove(record.type, record.localId).catch(error => {
          if (error.status !== 404) throw error
        })
        if (record.type === 'card') await layers.forget(record.localId)
        delete installed.items[id]
        removed.push(id)
      }
      installed.undo = null
      await saveInstalled(installed)
      return { removed }
    })
  }

  /** 删除 in 已安装: the local copy goes too (`keep`: only the record), as 删除 in its own window would. */
  function remove(id, { keep = false, choice = null } = {}) {
    return oneAtATime(async () => {
      const changeId = await removeOne(await readInstalled(), id, { keep, choice })
      return { removed: id, ...(changeId ? { changeId } : {}) }
    })
  }

  /** One item of `installed` out, saved: in this device's turn already (remove, removeSeveral). What it deletes goes through local.remove. → its record in 改动和回收站, for one that went to the bin. */
  async function removeOne(installed, id, { keep = false, choice = null } = {}) {
    const record = installed.items[id]
    if (!record) throw failure(404, msg`还没装过这个条目`)
    let gone = null
    if (record.type === 'mod') {
      // A mod comes off: its card stacked again without it.
      const before = JSON.stringify(installed)
      delete installed.items[id]
      if (installed.items[record.for]) {
        try {
          await stack(installed, record.for, { choice, confirmMore: true })
        } catch (error) {
          Object.assign(installed, JSON.parse(before))
          throw error
        }
      }
    } else {
      if (!keep && !record.adopted) gone = await local.remove(record.type, record.localId).catch(error => {
        if (error.status !== 404) throw error
      })
      // A card's mods go with it (kept, the card stays as they left it, its own now).
      if (record.type === 'card') {
        for (const one of modsOf(installed, id)) delete installed.items[one.id]
        await layers.forget(record.localId)
      }
      delete installed.items[id]
    }
    if (installed.undo?.ids?.includes(id)) installed.undo = null
    await saveInstalled(installed)
    return gone?.changeId ?? null
  }

  /** Those of `ids` installed here, each once. */
  const recordsOf = (installed, ids) => [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter(id => Object.hasOwn(installed.items, id)).map(id => installed.items[id])

  /**
   * 批量卸载, before it: what each of `ids` is and what uses it → { items: [{ id, type, name, adopted (only the record
   * goes), modified, missing, uses: { chats, cards, global, default } (in-use.mjs), mods: [names that go with a card],
   * cardLabel (a mod's card) }] }. One no longer installed is left out. Nothing is changed.
   */
  async function checkRemoval(ids) {
    const installed = await readInstalled()
    const records = recordsOf(installed, ids)
    const cardOf = record => (record.type === 'mod' ? installed.items[record.for] ?? null : null)
    // A mod is used by the chats of its card, while it is on.
    const uses = await local.inUse(records.map(record => {
      const card = cardOf(record)
      return record.type !== 'mod' ? { type: record.type, localId: record.localId } : { type: card && record.enabled !== false ? 'card' : 'mod', localId: card?.localId ?? null }
    }))
    const views = await Promise.all(records.map(record => installedView(record, installed)))
    return {
      items: records.map((record, i) => ({
        id: record.id,
        type: record.type,
        name: record.type === 'mod' ? views[i].name : record.label ?? views[i].name,
        adopted: record.adopted === true,
        modified: views[i].modified,
        missing: views[i].missing,
        // Its own copy stays, or is gone already: nothing loses anything.
        uses: record.adopted || views[i].missing ? { chats: 0, cards: [], global: false, default: false } : uses[i],
        mods: record.type === 'card' ? modsOf(installed, record.id).map(one => one.name) : [],
        ...(cardOf(record) ? { cardLabel: cardOf(record).label ?? cardOf(record).name } : {}),
      })),
    }
  }

  /**
   * 批量卸载: each of `ids` out as 删除 takes it, in one turn, the record saved after each (stopped part-way, what is
   * listed is still what is here). One that cannot go stays, and the rest go on. The cards first: their mods go with
   * them, and are not stacked again one by one. → { removed: [ids], failed: [{ id, name, error, needsChoice? }] }.
   */
  function removeSeveral(ids) {
    return oneAtATime(async () => {
      const installed = await readInstalled()
      const removed = []
      const failed = []
      for (const record of recordsOf(installed, ids).sort((a, b) => (a.type === 'card' ? 0 : 1) - (b.type === 'card' ? 0 : 1))) {
        try {
          if (installed.items[record.id]) await removeOne(installed, record.id)
          removed.push(record.id)
        } catch (error) {
          failed.push({ id: record.id, name: record.label ?? record.name, error: error.message, ...(error.needsChoice ? { needsChoice: true } : {}) })
        }
      }
      return { removed, failed }
    })
  }

  // ─── mods (第八节 3) ──────────────────────────────────────────────────

  const layers = createLayers({ store, dir: path.join(dir, 'mods'), restorePack: (cardId, pack, options) => local.restorePack(cardId, pack, options) })

  /** A file installed, from the cache (it keeps what is installed), else fetched again while the source still lists it. */
  async function keptBytes(record, sha = record.fileSha256, name = record.fileName) {
    // Not pruned while the task that reads it is under way.
    hold(sha)
    for (const ext of name ? [fileKind(name)] : ['png', 'cicapack', 'cicamod']) {
      // A 文件包 or mod stays on disk (a DiskFile), checked as a stream.
      if (packLike(`file.${ext}`)) {
        const kept = await keptFile(record.source, sha, ext)
        if (kept) return { bytes: kept, name: name ?? `file.${ext}` }
        continue
      }
      const kept = await readFile(path.join(cacheOf(record.source), 'files', `${sha}.${ext}`)).catch(() => null)
      if (kept && sha256(kept) === sha) return { bytes: kept, name: name ?? `file.${ext}` }
    }
    // Not kept here, and from 深渊区 while it is closed (or 18+ with 成人内容 off): not fetched (the reviewer's L7).
    if (heldWhy(record, await readPrefs())) throw failure(409, msg`「${record.label ?? record.name}」现在关着（深渊区或成人内容没开），没有去取它的文件`)
    const state = loaded.get(record.source)
    const item = state?.items?.get(record.id)
    const file = item && [item.file, ...item.older.map(one => one.file)].find(one => one.sha256 === sha)
    if (!file) throw failure(409, msg`「${record.label ?? record.name}」装的那一版的文件不在了，先更新它`)
    return { bytes: await fileOf({ source: sourceOf(record.source), state, item }, file), name: file.name }
  }

  const modsOf = (installed, cardItemId) => Object.values(installed.items).filter(one => one.type === 'mod' && one.for === cardItemId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0))

  /** A mod tried from its file that this workshop item takes the place of: the same id, a mod, for the same card. */
  const triedFor = (installed, entry) => {
    const record = installed.items[entry.item.id]
    return record?.source === LOCAL_SOURCE && record.type === 'mod' && entry.item.type === 'mod' && entry.item.for?.id === record.for ? record : null
  }

  /** An item's entry in the source it came from, if it is still listed. */
  const entryOf = record => {
    const state = loaded.get(record.source)
    const item = state?.items?.get(record.id)
    return item ? { source: sourceOf(record.source), state, item } : null
  }

  /**
   * The card as installed, with every mod that is on and is for its version put over it in order (第八节 3): its text
   * rebuilt from the file installed, its pictures from the copy kept of its own. Asks first (409) when the card was
   * changed here since (`choice` 'overwrite' goes on) or its code would do more than `confirmed` (`confirmMore`).
   * Changes the records in `installed`; the caller saves them.
   */
  async function stack(installed, cardItemId, { choice = null, confirmMore = false, confirmed = undefined, dryRun = false } = {}) {
    const card = installed.items[cardItemId]
    if (!card || card.type !== 'card') throw failure(404, msg`还没装过这张卡`)
    const view = await installedView(card, installed)
    if (view.missing) throw failure(409, msg`这张卡已经删掉了`)
    const mods = modsOf(installed, cardItemId)
    const on = mods.filter(one => one.enabled !== false && versionInRange(card.version, one.forVersion ?? ''))
    if ((view.modified || (await layers.changed(card.localId))) && choice !== 'overwrite') throw failure(409, msg`这张卡在本地改过`, { needsChoice: true, modsOnly: true })

    // The text: the file installed, each mod over it in order.
    const base = await keptBytes(card)
    let cardFile = base
    if (fileKind(base.name) === 'cicapack') {
      const inner = await cardFileOfPackFile(base.bytes)
      if (!inner) throw failure(400, msg`文件包里没有角色卡`)
      cardFile = { bytes: inner.data, name: inner.name }
    }
    const png = fileKind(cardFile.name) === 'png'
    let raw = cardRawOf(cardFile.name, cardFile.bytes)
    const read = []
    const notes = {}
    // The mods' files (read from disk when downloaded), let go of once their pictures are on the card.
    const opened = []
    try {
      return await stackWith({ installed, card, mods, on, raw, cardFile, png, read, notes, opened, confirmMore, confirmed, dryRun })
    } finally {
      for (const close of opened) await close().catch(() => {})
    }
  }

  async function stackWith({ installed, card, mods, on, raw, cardFile, png, read, notes, opened, confirmMore, confirmed, dryRun }) {
    for (const one of on) {
      const kept = await keptBytes(one)
      // A mod from a file was taken up to what the official sources carry (installModFile): read again by the same.
      const { mod, file, close } = await readModFile(kept.bytes, { max: maxFileOf(kept.name, isOfficial(one.source) || one.source === LOCAL_SOURCE) })
      opened.push(close)
      const applied = applyMod(raw, mod, one.id)
      raw = applied.raw
      notes[one.id] = applied.notes
      read.push({ id: one.id, mod, file, record: one })
    }

    // What its code can do now: what the card and each mod list, joined with what is there to read.
    const cardEntry = entryOf(card)
    const listed = [cardEntry?.item.file.sha256 === card.fileSha256 ? cardEntry.item.scripts : null, ...read.map(one => entryOf(one.record)?.item.scripts ?? null)].filter(Boolean)
    const scripts = unionScripts(listed.reduce((all, one) => unionScripts(all, one), null), scanCard(raw))
    if (scripts?.remote) throw failure(400, msg`装上这些 mod 后卡会从网上加载代码运行，官方的工坊不收这种`)
    const diff = upgradeDiff(confirmed === undefined ? card.scripts : confirmed, scripts)
    const more = addedBy(diff)
    if (diff.more && !confirmMore) throw failure(409, msg`装上 mod 后卡的脚本多了能力`, { needsConfirm: true, more })
    if (dryRun) return { more }

    // Written: pictures back to the card's own, the text, the mods' pictures over it, what the code may do.
    await layers.restore(card.localId)
    const bytes = png ? writeCardPng(cardFile.bytes, raw) : Buffer.from(JSON.stringify(raw))
    await local.put('card', bytes, { name: card.name, fileName: cardFile.name, replace: card.localId })
    await layers.apply(card.localId, read)
    // A mod from a source not the official one that brings code: the card's scripts off, as such a card's would be.
    // Any mod from a source not the official one, code found in it or not, holds the card as a third-party card is
    // (第二次复核 R6): its addresses, its scripts off when that mod first goes on (later the player's switch is kept).
    const thirdParty = read.some(one => !isOfficial(one.record.source))
    const thirdPartyNew = read.some(one => !isOfficial(one.record.source) && !one.record.appliedAt)
    await local.cardScripts(card.localId, { scripts, official: isOfficial(card.source) && !thirdParty, update: !thirdPartyNew })
    card.localPrint = await local.print('card', card.localId)
    card.scripts = scripts ? { uses: scripts.uses, hosts: scripts.hosts, sha256: scripts.sha256 } : null
    if (read.length) card.modded = true
    else delete card.modded
    const at = new Date(now()).toISOString()
    for (const one of mods) {
      one.notes = notes[one.id] ?? []
      if (notes[one.id] && !one.appliedAt) one.appliedAt = at
    }
    return { notes }
  }

  /**
   * 做成 mod (M4b): the card the workshop installed as `localId`, as its file was → { record: { id, name, version },
   * raw }. Only a card from the workshop with no mod on it: a mod is the difference from the version installed.
   */
  function cardBase(localId) {
    return holding(() => cardBaseOf(localId))
  }

  async function cardBaseOf(localId) {
    const installed = await readInstalled()
    const card = Object.values(installed.items).find(one => one.type === 'card' && one.localId === localId)
    if (!card) throw failure(400, msg`这张卡不是从工坊装的：mod 要做在从工坊装的卡上，好和装的那一版比出差别`)
    if (card.modded || modsOf(installed, card.id).some(one => one.enabled !== false)) throw failure(409, msg`这张卡上开着别的 mod：先在「工坊 → 已安装」里关掉，再做自己的 mod`)
    const base = await keptBytes(card)
    let file = base
    if (fileKind(base.name) === 'cicapack') {
      const inner = await cardFileOfPackFile(base.bytes)
      if (!inner) throw failure(400, msg`文件包里没有角色卡`)
      file = { bytes: inner.data, name: inner.name }
    }
    const raw = cardRawOf(file.name, file.bytes)
    return { record: { id: card.id, name: entryOf(card)?.item.name ?? card.name, version: card.version }, raw }
  }

  /** 开 / 关 a mod, or move it up (-1) or down (+1) among its card's: the card stacked again. */
  function setMod(id, { enabled, move = 0, choice = null, confirmMore = false } = {}) {
    return oneAtATime(async () => {
      const installed = await readInstalled()
      const record = installed.items[id]
      if (record?.type !== 'mod') throw failure(404, msg`还没装过这个 mod`)
      const before = JSON.stringify(installed)
      if (enabled !== undefined) record.enabled = enabled !== false
      if (move) {
        const list = modsOf(installed, record.for)
        const at = list.indexOf(record)
        const other = list[at + Math.sign(move)]
        if (other) [record.order, other.order] = [other.order ?? at + 1 + Math.sign(move), record.order ?? at + 1]
      }
      try {
        await stack(installed, record.for, { choice, confirmMore })
      } catch (error) {
        Object.assign(installed, JSON.parse(before))
        throw error
      }
      installed.undo = null
      await saveInstalled(installed)
      return { installed: await Promise.all(modsOf(installed, record.for).map(one => installedView(one, installed))) }
    })
  }

  /**
   * A mod's card the player imported by hand whose file is, byte for byte, a version the official source reviewed and
   * that was not changed since (sameAsReviewed), of a version the mod is for → { match, card }, or null.
   */
  async function adoptableCard(installed, entry, abyss) {
    const forId = entry.item.for.id
    if (installed.items[forId] || !isOfficial(entry.source.id)) return null
    // Not a card in 深渊区 while that is not open (it would be put on the list as installed from there).
    if (entry.state.items.get(forId)?.zone === 'abyss' && !abyss) return null
    const match = (await sameAsReviewed(installed)).find(one => one.id === forId && versionInRange(one.version, entry.item.for.version))
    if (!match) return null
    return { match, card: await store.getCard(match.cardId) }
  }

  /** That card recorded as installed from the workshop, `adopted`: removing the record never deletes the player's card. */
  function adopt(installed, modEntry, match, card) {
    const item = modEntry.state.items.get(match.id)
    const file = [{ version: item.version, file: item.file }, ...item.older].find(one => one.version === match.version)?.file
    const at = new Date(now()).toISOString()
    installed.items[item.id] = {
      id: item.id,
      source: modEntry.source.id,
      type: 'card',
      name: item.name,
      version: match.version,
      serial: match.version === item.version ? item.serial : 0,
      fileSha256: file.sha256,
      fileName: file.name,
      localId: card.id,
      label: card.name,
      localPrint: cardPrint(card),
      installedAt: at,
      history: [],
      adopted: true,
      thumb: item.thumb ? { source: modEntry.source.id, path: item.thumb } : null,
      scripts: match.version === item.version && item.scripts ? { uses: item.scripts.uses, hosts: item.scripts.hosts, sha256: item.scripts.sha256 } : null,
    }
  }

  /**
   * 全部更新 (十.3): every item with a newer version that needs no question — not changed here, no more its code can do,
   * no mod to ask about. The others are left, each with why, for the player to update one by one.
   */
  /** `except`: those whose newer version the player ignores (忽略这一版): left as they are, not said either. */
  const updateAll = options => asked.run(now(), () => updateEach(options))
  async function updateEach({ except = [] } = {}) {
    const list = await installedList()
    list.items = list.items.filter(one => !except.includes(one.id))
    const updated = []
    // Changed here and with a newer version: not tried, said (the player chooses 覆盖 or a new card one by one).
    const skipped = list.items.filter(one => one.status === 'modified' && one.newer).map(one => ({ id: one.id, name: one.name, why: 'modified', message: '' }))
    for (const view of list.items.filter(one => one.status === 'update')) {
      try {
        const done = await update(view.id)
        updated.push({ id: view.id, name: view.name, version: done.installed.version, paused: done.paused ?? [] })
      } catch (error) {
        skipped.push({ id: view.id, name: view.name, why: error.needsChoice ? 'modified' : error.needsConfirm ? 'more' : 'error', message: error.message })
      }
    }
    return { updated, skipped }
  }

  async function installedList() {
    const installed = await readInstalled()
    const list = await Promise.all(Object.values(installed.items).map(record => installedView(record, installed)))
    // A malicious one is told once, here, until the player has seen it.
    // (An extension's is the extensions' own to say, with more to it: web/extensions.js sayLocked.)
    const warnings = list.filter(view => view.type !== 'extension' && (view.revoked?.reason === 'malicious' || view.badSource) && !installed.items[view.id].warnedAt)
    const same = await sameAsReviewed(installed)
    await local.keepPrints()
    return { items: list, undo: installed.undo, warnings, same }
  }

  /**
   * Cards imported by hand whose file is, byte for byte, a version the official source reviewed, and that were not
   * changed here since: 「和工坊里审核过的版本相同」 (plans/19 十.4). → [{ cardId, id, name, version }].
   */
  async function sameAsReviewed(installed) {
    const known = new Map()
    const prefs = await readPrefs()
    for (const { source, item } of allItems()) {
      // Not one the player does not see now (深渊区 closed): it would be named (the reviewer's L7 on 153d2cf).
      if (!isOfficial(source.id) || item.type !== 'card' || !visible(item, prefs)) continue
      if (stateOf(source).revoked && revokedFor(stateOf(source).revoked, item.id, item.version)) continue
      for (const one of [{ version: item.version, file: item.file }, ...item.older]) known.set(one.file.sha256, { id: item.id, name: item.name, version: one.version })
    }
    if (!known.size) return []
    const fromWorkshop = new Set(Object.values(installed.items).map(record => record.localId))
    const out = []
    for (const card of await local.unchangedCards()) {
      const match = fromWorkshop.has(card.id) ? null : known.get(card.file)
      if (match) out.push({ cardId: card.id, ...match })
    }
    return out
  }
  const stateOf = source => loaded.get(source.id) ?? {}

  async function acknowledge(id) {
    const installed = await readInstalled()
    if (installed.items[id]) installed.items[id].warnedAt = new Date(now()).toISOString()
    await saveInstalled(installed)
    return { ok: true }
  }

  // ─── pictures ─────────────────────────────────────────────────────────

  /** A picture the source lists (an item's thumb or preview), fetched once and kept. → { type, bytes }. */
  async function picture(sourceId, relative) {
    const source = sourceOf(sourceId)
    if (!source) throw failure(404, msg`没有这个源`)
    const state = loaded.get(sourceId)
    const listed = [...(state?.items?.values() ?? [])].some(item => item.thumb === relative || item.previews.includes(relative))
    const record = Object.values((await readInstalled()).items).find(one => one.thumb?.source === sourceId && one.thumb.path === relative)
    if (!listed && !record) throw failure(404, msg`没有这张图`)
    const cached = path.join(cacheOf(sourceId), 'pictures', createHash('sha256').update(relative).digest('hex'))
    let bytes = await readFile(cached).catch(() => null)
    if (!bytes) {
      for (const address of addressOrder(source, state?.address)) {
        const res = await get(sourceUrl(address, relative), { proxy: proxy(), max: MAX_PICTURE }).catch(() => null)
        if (res?.status === 200 && pictureType(res.bytes)) {
          bytes = res.bytes
          break
        }
      }
      if (!bytes) throw failure(404, msg`图没取到`)
      await mkdir(path.dirname(cached), { recursive: true })
      await writeFile(cached, bytes)
    }
    const type = pictureType(bytes)
    if (!type) throw failure(404, msg`不是图片`)
    return { type, bytes }
  }

  async function agree({ show15, report: reportOn } = {}) {
    await savePrefs({ agreed: true, ...(show15 !== undefined ? { show15: show15 !== false } : {}), ...(reportOn !== undefined ? { report: reportOn !== false } : {}) })
    return status()
  }

  /**
   * The workshop's switches. 成人内容 goes on only with `adultConfirmed` (the page's age confirmation, 十.5); turned on,
   * the backend is asked where the 成人源 is, and it is read. Off, its items are not shown (what was installed stays).
   */
  async function settings({ show15, checkAtStart, adult: adultOn, adultConfirmed, abyss, abyssConfirmed, blur18, report: reportOn } = {}) {
    if (show15 !== undefined) await savePrefs({ show15: show15 !== false })
    if (checkAtStart !== undefined) await savePrefs({ checkAtStart: checkAtStart !== false })
    if (blur18 !== undefined) await savePrefs({ blur18: blur18 !== false })
    if (reportOn !== undefined) await savePrefs({ report: reportOn !== false })
    if (adultOn === false) {
      // 深渊区 goes off with it: turned on again, it is confirmed again.
      await savePrefs({ adult: false, abyss: false })
      loaded.delete(OFFICIAL_ADULT.id)
    } else if (adultOn === true) {
      if (!adultOffered) throw failure(400, msg`这个平台没有成人内容`)
      if (adultConfirmed !== true) throw failure(400, msg`打开成人内容前要先确认已成年`, { needsAdult: true })
      let addresses = (await readPrefs()).adultAddresses ?? null
      if (!adult.addresses?.length) {
        // Where it is now, asked each time it is turned on: the backend may have moved it.
        const asked = await adultAddresses().catch(() => null)
        const usable = adultPairs(asked)
        if (usable.length) addresses = usable
      }
      await savePrefs({ adult: true, adultAddresses: addresses, adultAt: new Date(now()).toISOString() })
      const prefs = await readPrefs()
      const source = sources.find(one => one.id === OFFICIAL_ADULT.id)
      if (prefs.agreed && source) await refreshSource(source)
      await updateCounts(prefs).catch(() => {})
    }
    if (abyss === false) await savePrefs({ abyss: false })
    else if (abyss === true) {
      if (!abyssAvailable) throw failure(400, msg`深渊区暂未开放`)
      if (!adultOpen(await readPrefs())) throw failure(400, msg`先打开成人内容，才能开启深渊区`)
      if (abyssConfirmed !== true) throw failure(400, msg`开启深渊区前要再确认一次`, { needsAbyss: true })
      await savePrefs({ abyss: true, abyssAt: new Date(now()).toISOString() })
    }
    // Plugins from there held, or let go (syncHolds).
    if (adultOn !== undefined || abyss !== undefined) await syncHolds()
    return status()
  }

  // ─── third-party sources (第九节) ──────────────────────────────────────

  const MAX_THIRD_PARTY = 10

  /**
   * A link to someone's source (`https://…/source.json#key=<fingerprint>`) → what the confirmation page shows: its name,
   * maintainer, address, the key's fingerprint and whether the link's matched it, its ratings. Its header must verify
   * with the key it carries; nothing is kept yet.
   */
  async function inspectSource(link) {
    let url
    try {
      url = new URL(String(link ?? '').trim())
    } catch {
      throw failure(400, msg`这不是一个网址`)
    }
    const want = /(?:^|&)key=([0-9a-f]{16})(?:&|$)/i.exec(url.hash.slice(1))?.[1]?.toLowerCase() ?? null
    url.hash = ''
    url.search = ''
    const baseUrl = url.href.replace(/\/source\.json$/i, '').replace(/\/+$/, '')
    if (!usableSource({ addresses: [{ base: baseUrl }] })) throw failure(400, msg`源的地址要以 https:// 开头`)
    let bytes
    let signature
    try {
      const [head, sig] = await Promise.all([HEADER_FILE, SIGNATURE_FILE].map(file => get(`${baseUrl}/${file}`, { proxy: proxy(), max: MAX_HEADER })))
      if (head.status !== 200 || sig.status !== 200) throw new Error(`HTTP ${head.status !== 200 ? head.status : sig.status}`)
      bytes = head.bytes
      signature = sig.bytes.toString('utf8')
    } catch (error) {
      throw failure(502, msg`连不上这个源（${errorText(error)}）`)
    }
    let json
    try {
      json = JSON.parse(bytes.toString('utf8'))
    } catch {
      throw failure(400, msg`这个源的清单读不懂`)
    }
    const publicKey = typeof json?.publicKey === 'string' ? json.publicKey.slice(0, 200) : ''
    if (!publicKey) throw failure(400, msg`这个源的清单里没有写公钥，加不了`)
    if (!verifyHeader(bytes, signature, [publicKey])) throw failure(400, msg`这个源的签名对不上，没有添加`)
    const print = keyPrint(publicKey)
    if (want && want !== print) throw failure(400, msg`钥匙指纹和链接里写的不一样（链接里是 ${want}，源是 ${print}），可能被人改过，没有添加`)
    if ([...OFFICIAL.keys, ...adult.keys].includes(publicKey)) throw failure(400, msg`这是官方的源，不用添加`)
    let header
    try {
      header = cleanHeader(json, RATINGS)
    } catch (error) {
      throw failure(400, error.code === 'newer' ? msg`这份清单是新格式，要更新应用才能读` : msg`这个源的清单读不懂`)
    }
    return { base: baseUrl, print, publicKey, matched: Boolean(want), name: header.name, maintainer: header.maintainer, about: header.about, ratings: header.ratings, adult: header.ratings.includes('18'), bad: badSourceNote(print) }
  }

  /** 添加源: kept with its key (every later header must be signed with it), and read now. */
  async function addSource(link, { adultConfirmed = false, print = null } = {}) {
    const found = await inspectSource(link)
    // The key the player was shown (查看) is the one added: a link without #key= is read again here, and a source that
    // answers this time with another key is not taken.
    if (print && print !== found.print) throw failure(409, msg`这个源的钥匙和刚才看到的不一样（刚才是 ${print}，现在是 ${found.print}），没有添加`)
    const prefs = await readPrefs()
    if (prefs.thirdParty.some(one => one.print === found.print)) throw failure(409, msg`这个源已经添加过了`)
    if (prefs.thirdParty.length >= MAX_THIRD_PARTY) throw failure(400, msg`最多添加 ${MAX_THIRD_PARTY} 个第三方源`)
    // A source with 18+ asks for the age confirmation too; its 18+ items still follow 成人内容.
    if (found.adult && adultConfirmed !== true && prefs.adult !== true) throw failure(409, msg`这个源里有 18+ 的内容，添加前要先确认已成年`, { needsAdult: true })
    // The key kept is the one whose signature and fingerprint inspectSource checked: never one read again afterwards.
    await savePrefs(current => ({ thirdParty: [...current.thirdParty, { print: found.print, publicKey: found.publicKey, base: found.base, name: found.name, maintainer: found.maintainer, ratings: found.ratings, addedAt: new Date(now()).toISOString() }] }))
    const source = sources.find(one => one.id === thirdPartyId(found.print))
    if (source) await refreshSource(source)
    return status()
  }

  /** 删掉 a third-party source: its listing and cache go; what was installed from it stays the player's. */
  async function removeSource(id) {
    const prefs = await readPrefs()
    const left = prefs.thirdParty.filter(one => thirdPartyId(one.print) !== id)
    if (left.length === prefs.thirdParty.length) throw failure(404, msg`没有这个源`)
    await savePrefs(current => ({ thirdParty: current.thirdParty.filter(one => thirdPartyId(one.print) !== id), sources: Object.fromEntries(Object.entries(current.sources).filter(([key]) => key !== id)) }))
    loaded.delete(id)
    await rm(cacheOf(id), { recursive: true, force: true }).catch(() => {})
    return status()
  }

  /** Forget the cache (a source's files can be fetched again); installed.json stays. */
  async function clearCache() {
    // Everything kept, but what a download under way is writing and what a task under way has in hand (the reviewer's
    // low on 9955ab3): those it would pull out from under them.
    const keep = name => (name.endsWith('.part') && downloading.size > 0) || inUse.has(name.replace(/\..*$/, ''))
    // Nor the mods from files (cache/local): nothing could fetch them again (the release review on 5e29318).
    const local = cacheOf(LOCAL_SOURCE)
    const sweep = async at => {
      for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) {
        const full = path.join(at, entry.name)
        if (full === local) continue
        if (entry.isDirectory()) await sweep(full)
        else if (!keep(entry.name)) await rm(full, { force: true }).catch(() => {})
      }
    }
    await sweep(path.join(dir, 'cache'))
    loaded.clear()
    started = false
    // Read again at once, with the player's yes: else every installed item said 「清单没读到」 though nothing failed (the
    // reviewer's 第 8 条 on 1328aa4). Not read (no connection), they are held as not known, rightly.
    if ((await readPrefs()).agreed) await refresh({ force: true }).catch(() => {})
    return status()
  }

  /**
   * The official source's backend, the one place every backend call takes its address from: its header as read in this
   * run; else as verified and kept (the cache); else as remembered from the last good read. Not the built-in default
   * while any of those says otherwise: right after a start nothing is read yet, and a login begun before it still polls.
   */
  async function backendAddresses() {
    if (!loaded.get(OFFICIAL.id)?.header) await fromCacheOnly().catch(() => {})
    const header = loaded.get(OFFICIAL.id)?.header
    if (header) return Array.isArray(header.backend) && header.backend.length ? header.backend : null
    const kept = (await readPrefs()).sources[OFFICIAL.id]?.backend
    return Array.isArray(kept) && kept.length ? kept : null
  }

  /**
   * The local ids of what the workshop put in, by type: { card: Map, regex: Map, preset: Map, … }, each localId → the
   * SHA-256 of the file installed. The page holds their pictures back, and trusts a regex set or preset from the
   * workshop for that file only, asking again once an update brings another (第五次复核 Q2).
   */
  async function localIds() {
    const out = {}
    // `thirdParty`: `type|localId` of what came from a third-party source, which nobody reviewed (the page asks before
    // trusting it, wherever its trust card is).
    const thirdParty = new Set()
    // `items`: `type|localId` → the item it is, as its source lists it.
    const items = new Map()
    // `sources`: the same → the source it is from.
    const sources = new Map()
    const installed = await readInstalled()
    for (const [id, record] of Object.entries(installed.items)) {
      if (!record.localId) continue
      items.set(`${record.type}|${record.localId}`, id)
      sources.set(`${record.type}|${record.localId}`, record.source)
    }
    for (const record of [...Object.values(installed.items), ...(await syncedRecords(installed)).filter(record => record.type === 'card')]) {
      if (!record.localId) continue
      ;(out[record.type] ??= new Map()).set(record.localId, record.fileSha256 ?? '')
      if (!isOfficial(record.source)) thirdParty.add(`${record.type}|${record.localId}`)
    }
    Object.defineProperty(out, 'thirdParty', { value: thirdParty })
    Object.defineProperty(out, 'items', { value: items })
    Object.defineProperty(out, 'sources', { value: sources })
    return out
  }

  // Files known to be malicious, remembered for good (print-book.mjs): only what the official 下架表 says (its own items,
  // with the prints it gives, and the sources it names as malicious), never a third-party source's word about a file an
  // official source lists (the reviewer's 第 1 条 on 838d06d: one could otherwise bar an official file for good).
  const book = createPrintBook(path.join(dir, 'blocked-prints.json'))

  /**
   * What the sources and the installed list say now → Sets of file prints (SHA-256):
   * - `permanent`: for the record: taken down as malicious by the official 下架表 (every version, mods too, those it no
   *   longer lists), or from a source it names as malicious (an official file excepted), or locked here on its word;
   * - `session`: a third-party source's own malicious 下架 of what was installed from it (an official file excepted): held
   *   now, not remembered;
   * - `reviewed`: official ones;
   * - `unread`: installed from a source whose list is not read or does not verify now (whether it was taken down is not
   *   known: held); `adultOff`: from the 成人源 while 成人内容 is off (held); `abyssOff`: from 深渊区 while it is not open
   *   (held; one from the 成人源 with 成人内容 off is only `adultOff`); `gone`: from a third-party source the player
   *   removed (asked about before it is trusted, as what nobody reviewed).
   */
  async function marksNow() {
    const prefs = await readPrefs()
    const adultOn = prefs.adult === true && adultOffered
    const abyssOn = abyssOpen(prefs)
    const permanent = new Set()
    const own = new Set()
    const bad = new Set()
    const official = new Set()
    // What an official source lists now (as read), not taken down: never barred, whatever else says so (the record drops
    // it: rememberBlocked). Only what is read now: an installed record says nothing of what the list says today.
    const listed = new Set()
    // Every official file known here, those installed included.
    const officialAny = new Set()
    // Those installed from an official source (the 成人源 too) that it did not take down as malicious: never barred on a
    // malicious source's word either, though no list read now has them (withdrawn since, an old version no longer in
    // `older`, the 成人源 not read): the reviewer's M6 on 153d2cf.
    const installedOfficial = new Set()
    const reviewed = new Set()
    const unread = new Set()
    const adultOff = new Set()
    const abyssOff = new Set()
    const gone = new Set()
    const takenDown = (sourceId, id, version) => {
      const revoked = loaded.get(sourceId)?.revoked
      return revoked ? revokedFor(revoked, id, version)?.reason === 'malicious' : false
    }
    for (const [sourceId, state] of loaded) {
      if (!isOfficial(sourceId)) continue
      for (const print of state?.maliciousPrints ?? []) permanent.add(print)
      for (const item of state?.items?.values?.() ?? []) {
        // Listed in 深渊区 while it is not open, or 18+ with 成人内容 off: held as what is installed from there is, so a
        // copy that came some other way is not trusted with no question either (the reviewer's 第 8 条 on 9473618).
        const off = item.rating === '18' && !adultOn ? adultOff : item.zone === 'abyss' && !abyssOn ? abyssOff : null
        for (const one of [item, ...(item.older ?? [])]) {
          const print = one.file?.sha256
          if (!print) continue
          if (takenDown(sourceId, item.id, one.version)) permanent.add(print)
          else {
            listed.add(print)
            if (off) off.add(print)
            else official.add(print)
          }
        }
      }
    }
    const installedNow = await readInstalled()
    for (const record of [...Object.values(installedNow.items), ...(await syncedRecords(installedNow))]) {
      const versions = [{ version: record.version, print: record.fileSha256 }, ...(record.history ?? []).map(one => ({ version: one.version, print: one.fileSha256 }))].filter(one => one.print)
      const locked = Boolean(record.scriptsLockedAt)
      for (const { version, print } of versions) {
        // From the 成人源 while 成人内容 is off: held, never reviewed (the reviewer's 第 1 条 on 1328aa4: turned off, the
        // source is not read, and its prints went to `gone` and to `reviewed`, and kept running).
        // From 深渊区 while it is not open (the player's choice 2026-12-06, through the design session): held the same way,
        // its own notice; from the 成人源 with 成人内容 off, the 成人内容 one says it (heldWhy).
        const why = heldWhy(record, prefs)
        const offAdult = why === 'adult'
        const offAbyss = why === 'abyss'
        if (isOfficial(record.source)) {
          officialAny.add(print)
          if ((locked && record.lockedBy !== 'source') || takenDown(record.source, record.id, version)) permanent.add(print)
          else {
            installedOfficial.add(print)
            if (!offAdult && !offAbyss) official.add(print)
          }
        } else if (badSourceOf(record.source) || (locked && record.lockedBy === 'official')) bad.add(print)
        else if (locked || takenDown(record.source, record.id, version)) own.add(print)
        // Whether it can be known now that it was not taken down.
        if (offAdult) adultOff.add(print)
        else if (offAbyss) abyssOff.add(print)
        else if (!sourceOf(record.source)) gone.add(print)
        else if (!loaded.get(record.source)?.header) unread.add(print)
      }
    }
    // What the sources the official 下架表 names as malicious list.
    for (const [sourceId, state] of loaded) {
      if (isOfficial(sourceId) || !badSourceOf(sourceId)) continue
      for (const item of state?.items?.values?.() ?? []) for (const one of [item, ...(item.older ?? [])]) if (one.file?.sha256) bad.add(one.file.sha256)
    }
    // A file an official source lists now is never barred on another source's word; anything else a source the official
    // 下架表 names lists is written down for good (the reviewer's 第 3 条 on 9473618: while the 成人源 was not read,
    // nothing of theirs was, and their files were trusted again once the official list could not be read). A copy of a
    // 成人源 file written down while that source is not read comes out again once it is (rememberBlocked).
    for (const print of official) officialAny.add(print)
    for (const print of listed) officialAny.add(print)
    const session = new Set()
    for (const print of bad) if (!listed.has(print) && !installedOfficial.has(print)) permanent.add(print)
    for (const print of own) if (!officialAny.has(print) && !permanent.has(print)) session.add(print)
    for (const print of official) if (!permanent.has(print)) reviewed.add(print)
    for (const set of [adultOff, abyssOff]) for (const print of permanent) set.delete(print)
    return { permanent, session, reviewed, unread, adultOff, abyssOff, gone, listed }
  }

  /** What is known for good now added to the record. → all of it, or null while the record is broken. */
  async function rememberBlocked(now = null) {
    const { permanent, listed } = now ?? (await marksNow())
    // What an official source lists now, as read now (not what an installed record says: the reviewer's 第 9 条 on
    // 9473618), not taken down, is not barred: a print written down before (a malicious source's copy of a 成人源 file
    // while that source was not read) is taken out again.
    const kept = await book.remember(permanent, { drop: [...listed].filter(print => !permanent.has(print)) })
    return kept
  }

  /**
   * What the page's trust goes by, besides what it keeps: file prints → { blocked, reviewed, unread, adultOff, abyssOff, gone,
   * broken }. `blocked`: the record and a third-party source's own 下架 of what came from it; trust kept for one counts for
   * nothing, on every device and every tab. `unread`, `adultOff`: held, the page says why; `gone`: asked about first;
   * `reviewed`: official ones, trusted with no question. `broken`: the record does not read: the page holds everything
   * from the workshop until it is rebuilt (rebuildMarks). From the sources as last verified and kept: no connection, so
   * the page has it before it draws a chat.
   */
  async function trustMarks() {
    await fromCacheOnly().catch(() => {})
    const now = await marksNow()
    const kept = await rememberBlocked(now)
    const blocked = new Set([...(kept ?? now.permanent), ...now.session])
    const held = new Set([...blocked, ...now.unread, ...now.adultOff, ...now.abyssOff])
    const list = set => [...set].sort()
    return {
      blocked: list(blocked),
      reviewed: list([...now.reviewed].filter(print => !held.has(print))),
      unread: list([...now.unread].filter(print => !blocked.has(print))),
      adultOff: list([...now.adultOff].filter(print => !blocked.has(print))),
      abyssOff: list([...now.abyssOff].filter(print => !blocked.has(print))),
      gone: list([...now.gone].filter(print => !held.has(print))),
      broken: kept === null,
    }
  }

  /** 重新整理: the record made again from what can be worked out now, only when it does not read. */
  async function rebuildMarks() {
    await fromCacheOnly().catch(() => {})
    const now = await marksNow()
    const made = await book.rebuild(now.permanent, new Date(Date.now()).toISOString().replace(/[:.]/g, '-'))
    if (!made) throw failure(409, msg`恶意文件的记录读得出来，不用重新整理`)
    return trustMarks()
  }

  return { backendAddresses, listedFile, status, atStart, refresh, downloads, cancelDownload, tasks, cancelTask, clearTasks, ensureRead, refreshIfStale, catalog, cachedCatalog, detail, preview, install, installModFile, update, undo, remove, checkRemoval, removeSeveral, setMod, cardBase, localIds, originOf, noteCard, checkCards, installed: installedList, updateAll, acknowledge, picture, agree, settings, inspectSource, addSource, removeSource, officialKindOf, officialSeen, officialListing, listedInfo, cachedPictures, seenIds, shownOfficialIds, heldCards, syncHolds, clearCache, blockText, trustMarks, rebuildMarks, maliciousExtension, extensionItem }
}

function parseJson(bytes) {
  try {
    return JSON.parse(Buffer.from(bytes).toString('utf8').replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

// A card file read as 导入角色卡 reads it (cards.mjs parseCardFile: ccv3 before chara, tEXt and iTXt, base64 or plain
// JSON, a workspace wrapper taken off) → the card JSON. What it cannot read it refuses: a scan that found nothing in a
// card it could not read would let code through that the import then reads and runs.
function cardRawOf(name, bytes) {
  let raw
  try {
    raw = parseCardFile(name, Buffer.from(bytes)).raw
  } catch {
    raw = null
  }
  if (!raw || typeof raw !== 'object') throw failure(400, msg`读不出这张卡的内容`)
  return raw
}