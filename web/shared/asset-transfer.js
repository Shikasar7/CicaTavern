// @ts-check
// Same transport rules in the phone/desktop server and the bundled ST extension.
// The manifest owns the primary origin. Mirrors only receive public hash paths.
const MB = 1024 ** 2
export const bundleLimit = 12 * MB
const digest = /^[0-9a-f]{64}$/
// The app and the standalone extension render their own messages.
const transferError = (code, details) => Object.assign(new Error(code), { code }, details)
const invalid = () => { throw transferError('ASSET_CONFIG') }

export function transferOptions(doc, source) {
  if (doc.transfer?.version !== 1) return {}
  const { mirrors = [], bundles = [] } = doc.transfer
  if (!Array.isArray(mirrors) || mirrors.length > 3 || !Array.isArray(bundles) || bundles.length > 2048) invalid()
  const origin = new URL(source).origin
  const origins = new Set([origin])
  for (const host of mirrors) {
    if (typeof host !== 'string' || !/^https:\/\/[a-z0-9.-]+$/.test(host) || host.length > 261 ||
        !/\.[a-z]{2,}$/.test(host) || /\.(local|internal|localhost)$/.test(host) ||
        new URL(host).origin !== host || origins.has(host)) invalid()
    origins.add(host)
  }
  const used = new Set()
  const clean = bundles.map(({ sha256, members, url }) => {
    if (typeof sha256 !== 'string' || !digest.test(sha256) || typeof url !== 'string' ||
        url.length > 2048 || new URL(url).origin !== origin || !url.startsWith(origin + '/') ||
        !url.endsWith('/' + sha256 + '.bin') || /[?#\\]/.test(url) ||
        !Array.isArray(members) || members.length < 2 || members.length > 512) invalid()
    for (const key of members) {
      if (used.size >= 4096 || typeof key !== 'string' || !digest.test(key) || used.has(key)) invalid()
      used.add(key)
    }
    return { sha256, members, url }
  })
  return { transfer: { version: 1, mirrors, bundles: clean } }
}

export function transferPlan(missing, options) {
  const byHash = new Map(missing.map(f => [f.sha256, f]))
  const tasks = []
  for (const b of options?.bundles ?? []) {
    const members = b.members.map(key => byHash.get(key))
    // Never fetch a whole bundle for a small update or to replace local artwork.
    if (!members.every(Boolean)) continue
    const size = members.reduce((n, f) => n + f.size, 0)
    if (size > bundleLimit) continue
    tasks.push({ ...b, members, size, format: 'bin' })
    for (const f of members) byHash.delete(f.sha256)
  }
  return tasks.concat([...byHash.values()])
}

// A single open-ended range needs no preflight in current browsers. A server
// ignoring Range may return 200. Never append that full body to an old prefix.
export async function receive(file, response, { prefix, checkpoint, advance, signal }) {
  let n = 0
  const out = new Uint8Array(file.size)
  if (response.status === 206 && prefix?.length) {
    const range = response.range
    // Content-Range may be hidden by CORS. Exact size and digest are checked
    // before use even when the browser cannot expose this header.
    if (range != null && range !== 'bytes ' + prefix.length + '-' + (file.size - 1) + '/' + file.size)
      throw transferError('ASSET_RANGE', { reset: true })
    out.set(prefix)
    n = prefix.length
  } else if (response.status !== 200) throw transferError('ASSET_HTTP', { httpStatus: response.status, reset: response.status === 416 })
  let saved = n
  advance(n)
  try {
    for await (const chunk of response.body) {
      signal?.throwIfAborted()
      if (n + chunk.length > out.length) throw transferError('ASSET_SIZE')
      out.set(chunk, n)
      n += chunk.length
      advance(n)
      if (checkpoint && n < file.size && n - saved >= 4 * MB) {
        await checkpoint(out.subarray(0, n))
        saved = n
      }
    }
    if (n !== file.size) throw transferError('ASSET_SHORT')
  } catch (error) {
    if (checkpoint && n > saved && n < file.size) await checkpoint(out.subarray(0, n))
    throw error
  }
  return out
}

// Use real downloads for timing, never a separate speed test. Each candidate
// serves a task before we prefer the lowest observed time per MiB.
function routes(mirrors) {
  const pool = ['', ...mirrors].map(origin => ({ origin, cost: 0, active: 0, failed: 0 }))
  return file => {
    const url = new URL(file.url)
    const allowed = !url.search && !url.pathname.startsWith('//') && url.pathname.endsWith('/' + file.sha256 + '.' + file.format)
    const score = r => (r.failed > Date.now() ? 1e9 : 0) + (r.cost || (r.active ? 1e6 : 0)) * (1 + r.active / 4)
    return (allowed ? pool.slice() : [pool[0]]).sort((a,b) => score(a) - score(b))
  }
}

// Adaptive window for small requests. Keep big buffers bounded independently,
// so one large video cannot serialize every icon in a pack.
/** @param {any[]} files @param {any} options @param {{ progress?: (received: number) => void, [way: string]: any }} ways */
export async function transferFiles(files, options, { signal, fetchFile, verify, store, partial, progress = () => {}, retry = true }) {
  const choose = routes(options?.mirrors ?? [])
  const tasks = transferPlan(files, options)
  let window = 4, wins = 0, received = 0
  let failure, inflight = 0, large = 0, reserved = 0
  const pending = new Set()
  async function run(file) {
    let counted = 0
    const advance = n => {
      received += n - counted
      counted = n
      progress(received)
    }
    const cache = file.size >= MB && partial ? partial(file) : null
    const lines = choose(file)
    if (retry && lines.length === 1) lines.push(lines[0])
    let bytes, error
    for (const line of lines) {
      signal?.throwIfAborted()
      line.active++
      let prefix
      try {
        prefix = await cache?.get()
        if (prefix && (!prefix.length || prefix.length >= file.size)) prefix = null
        const url = line.origin ? line.origin + new URL(file.url).pathname : file.url
        const start = Date.now()
        const data = await fetchFile({ ...file, url }, { prefix, advance, signal, checkpoint: cache?.put })
        if (data.length !== file.size || !await verify(file, data)) {
          await cache?.clear()
          throw transferError('ASSET_CHECKSUM')
        }
        const cost = Math.max(1, Date.now() - start) / Math.max(.1, (file.size - (prefix?.length || 0)) / MB)
        line.cost = line.cost ? line.cost * .65 + cost * .35 : cost
        line.failed = 0
        bytes = data
        advance(file.size)
        break
      } catch (err) {
        signal?.throwIfAborted()
        if (err.status === 403 && lines.every(r => r === line)) throw err
        error = err
        advance(0)
        if (prefix && err.reset) await cache.clear()
        line.failed = Date.now() + 30000
        window = Math.max(2, Math.floor(window / 2))
        wins = 0
      } finally { line.active-- }
    }
    if (!bytes) {
      if (!file.members) throw error
      await cache?.clear()
      tasks.push(...file.members)
      return
    }
    if (file.members) {
      let offset = 0
      const parts = []
      for (const member of file.members) {
        const data = bytes.subarray(offset, offset += member.size)
        if (!await verify(member, data)) {
          advance(0)
          await cache?.clear()
          tasks.push(...file.members)
          return
        }
        parts.push([member, data])
      }
      for (const [member, data] of parts) {
        signal?.throwIfAborted()
        await store(member, data)
      }
    } else {
      signal?.throwIfAborted()
      await store(file, bytes)
    }
    await cache?.clear()
    if (++wins >= window) { window = Math.min(10, window + 1); wins = 0 }
  }
  while (tasks.length || pending.size) {
    while (!failure && !signal?.aborted && inflight < window) {
      const index = tasks.findIndex(f => (!inflight || reserved + f.size <= 32 * MB) && (f.size < MB || large < 2))
      if (index < 0) break
      const [file] = tasks.splice(index, 1)
      const big = Number(file.size >= MB)
      inflight++
      large += big
      reserved += file.size
      const work = run(file).catch(e => { if (failure == null) failure = e }).finally(() => {
        pending.delete(work)
        inflight--
        large -= big
        reserved -= file.size
      })
      pending.add(work)
    }
    if (!pending.size) break
    await Promise.race(pending)
  }
  signal?.throwIfAborted()
  if (failure) throw failure
}
