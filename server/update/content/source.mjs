// @ts-check
import http from 'node:http'
import https from 'node:https'
import { agentFor } from '../../providers.mjs'
import { MAX_FEED, chooseFeed, readFeed, unpack } from './format.mjs'

// Targets come exclusively from the host, not from the envelope or an API parameter.
// No redirects, including to another apparently trusted mirror.
async function get(origin, name, limit, proxy, signal) {
  const url = new URL(name, origin + '/')
  const transport = url.protocol === 'https:' ? https : http
  const res = await new Promise((resolve, reject) => {
    transport.get(url, { agent: agentFor(url, proxy), signal, headers: { 'cache-control': 'no-cache' } }, resolve).on('error', reject)
  })
  if (res.statusCode !== 200 || Number(res.headers['content-length']) > limit) {
    res.destroy()
    throw new Error('下载源未返回预期文件')
  }
  const parts = []
  let received = 0
  for await (const part of res) {
    received += part.length
    if (received > limit) throw new Error('下载超出声明大小')
    parts.push(part)
  }
  return Buffer.concat(parts)
}

export function validateSources(sources, channel) {
  if (!Array.isArray(sources) || !sources.length || sources.length > 2) throw new Error('缺少小修复来源')
  for (const origin of sources) {
    const url = new URL(origin)
    const test = channel === 'local-test'
    const canonical = url.origin + (url.pathname === '/' ? '' : url.pathname)
    if (canonical !== origin || origin.endsWith('/') || /[%\\]/.test(origin) ||
        !(test ? url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port : url.protocol === 'https:')) throw new Error('小修复来源不匹配')
  }
  if (new Set(sources).size !== sources.length) throw new Error('小修复来源重复')
}

// Timeouts apply to each attempt, not the whole check. Comparing two signed indexes
// must never consume the time needed to retrieve a file from the responsive source.
async function attempt(parent, ms, work) {
  const child = new AbortController()
  const abort = () => child.abort()
  if (parent.aborted) abort()
  parent.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, ms)
  try {
    return await work(child.signal)
  } finally {
    clearTimeout(timer)
    parent.removeEventListener('abort', abort)
  }
}

export function contentSource(config) {
  const { sources, channel, proxy = () => null } = config
  validateSources(sources, channel)
  let preferred = sources
  return {
    async latest(prior, now, signal) {
      const results = await Promise.allSettled(sources.map(origin => attempt(signal, config.indexTimeout ?? 6000, async child => {
        const bytes = await get(origin, 'index.json', MAX_FEED, proxy(), child)
        return readFeed(bytes, config)
      })))
      const feeds = results.filter(r => r.status === 'fulfilled').map(r => r.value)
      if (!feeds.length) throw /** @type {PromiseRejectedResult} */ (results[0]).reason
      const best = chooseFeed(feeds, prior, now())
      const first = sources[results.findIndex(result => /** @type {{ value?: unknown }} */ (result).value === best)]
      preferred = [first, ...sources.filter(origin => origin !== first)]
      return best
    },
    async download(ref, signal) {
      let failure
      for (const origin of preferred) {
        signal.throwIfAborted()
        try {
          const bytes = await attempt(signal, config.downloadTimeout ?? 30000, child =>
            get(origin, ref.sha256 + '.zip', ref.bytes, proxy(), child))
          unpack(bytes, ref, config.platform)
          return bytes
        } catch (error) {
          failure = error
        }
      }
      throw failure
    },
  }
}
