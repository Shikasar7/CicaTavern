// Deliberately cannot sign with an existing key or bind to a public address.
import { generateKeyPairSync } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { signLatest } from '../server/update/release.mjs'
import { TUNES } from '../server/update/content/tune.mjs'
import { emptyContent, hash, identifier, pack, readFeed, validateContent, MAX_PACKAGE } from '../server/update/content/format.mjs'

const files = new Map([
  ['layout/memory.story.rowGapPx', ['layout', 'memory.story.rowGapPx']],
  ...['zh-Hans', 'zh-Hant', 'en'].map(lang => ['text/' + lang + '/help.patch.nextBoot', ['text', lang, 'help.patch.nextBoot']]),
  ['images/help.patch.preview', ['images']],
  ...TUNES.map(name => ['tune/' + name, ['tune', name]]),
])

// The input is a list, not a directory walk. null explicitly retires a previous override.
export function prepare(changes, previous = null) {
  if (!Array.isArray(changes) || !changes.length) throw new Error('缺少改动')
  const content = structuredClone(previous?.content ?? emptyContent())
  validateContent(content)
  let png = previous?.png ?? null
  const seen = new Set()
  const full = []
  for (const change of changes) {
    const { key, value } = change
    if (typeof key !== 'string' || seen.has(key) || value === undefined || Object.keys(change).length !== 2 || !/^[\w.-]+(\/[\w.-]+)*$/.test(key) || key.split('/').some(k => k === '..' || k === '.')) throw new Error('重复或无效改动')
    seen.add(key)
    if (!files.has(key)) {
      if (/^(server|bin|web|android|ios|launcher|runtime)\//.test(key)) {
        full.push(key)
        continue
      }
      throw new Error('未登记的资源：' + key)
    }
    const [kind, id, label] = files.get(key)
    if (kind === 'images') {
      if (value !== null && (typeof value !== 'string' || Buffer.from(value, 'base64').toString('base64') !== value)) throw new Error('配图需为 PNG 的 base64')
      png = value === null ? null : Buffer.from(value, 'base64')
      if (png?.length > MAX_PACKAGE) return { route: 'full', reason: '配图超过小修复上限' }
      content.images = png ? [{ id: 'help.patch.preview', type: 'image/png', bytes: png.length, sha256: hash(png) }] : []
    } else {
      const part = kind === 'tune' ? (content.tune ??= {}) : label ? (content.text[id] ??= {}) : content.layout
      if (value === null) delete part[label ?? id]
      else part[label ?? id] = value
      if (label && !Object.keys(part).length) delete content.text[id]
    }
  }
  // With a parameter it is schema 2; the last one taken out, schema 1 again.
  if (content.tune && !Object.keys(content.tune).length) delete content.tune
  content.schema = content.tune ? 2 : 1
  validateContent(content)
  if (full.length) return { route: 'full', reason: '包含程序改动，整体转正式包', full }
  let bytes
  try {
    bytes = pack(content, png)
  } catch (error) {
    if (error.message.includes('超过小修复上限')) return { route: 'full', reason: error.message }
    throw error
  }
  return { route: 'content', content, png, bytes, sha256: hash(bytes) }
}

export async function localFeed(baseId, now = Date.now) {
  if (!identifier(baseId)) throw new Error('无效的演练构建号')
  const pair = generateKeyPairSync('ed25519')
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
  const privateKey = pair.privateKey.export({ type: 'pkcs8', format: 'pem' })
  const trust = { baseId, publicKey, channel: 'local-test' }
  const objects = new Map()
  const revisions = new Map()
  const requests = []
  let target = null
  let fallback = null
  let sequence = 0
  const revoked = new Set()
  const server = createServer((req, res) => {
    requests.push(req.url)
    const bytes = objects.get(req.url)
    if (!bytes || req.method !== 'GET') return res.writeHead(404).end()
    res.writeHead(200, { 'content-length': bytes.length, 'cache-control': 'no-store' })
    res.end(bytes)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port

  function envelope(fields) {
    const bytes = Buffer.from(JSON.stringify(fields))
    return Buffer.from(JSON.stringify({ payload: bytes.toString('base64'), signature: signLatest(bytes, privateKey) }))
  }
  function issue(next, previous, note, percent, withdraw = null) {
    const index = {
      schema: 1, purpose: 'cicatavern.content', baseId, channel: trust.channel,
      sequence: sequence + 1, expiresAt: new Date(now() + 30 * 86400000).toISOString(),
      rollout: { seed: 'revision-' + (next?.revision ?? 0), percent },
      target: next, fallback: previous, revoked: [...revoked, ...(withdraw ? [withdraw] : [])], note,
    }
    const signed = envelope(index)
    readFeed(signed, trust)
    if (withdraw) revoked.add(withdraw)
    target = next
    fallback = previous
    sequence = index.sequence
    objects.set('/index.json', signed)
    return index
  }
  return {
    origin, trust, objects, requests, envelope,
    config: root => ({ ...trust, root, sources: [origin] }),
    publish(candidate, revision, note, percent = 100) {
      if (candidate.route !== 'content' || hash(candidate.bytes) !== candidate.sha256 || revision <= Math.max(0, ...revisions.keys())) throw new Error('候选无效或补丁号未递增')
      const ref = { revision, sha256: candidate.sha256, bytes: candidate.bytes.length }
      if (objects.has('/' + ref.sha256 + '.zip')) throw new Error('相同内容请使用放量或撤回')
      const result = issue(ref, target, note, percent)
      revisions.set(revision, ref)
      objects.set('/' + ref.sha256 + '.zip', Buffer.from(candidate.bytes))
      return result
    },
    promote(percent) {
      if (!target) throw new Error('没有可放量的补丁')
      const current = readFeed(objects.get('/index.json'), trust).index
      return issue(target, fallback, current.note, percent)
    },
    revoke(revision) {
      const bad = revisions.get(revision)
      if (!bad || revoked.has(bad.sha256)) throw new Error('没有可撤回的补丁')
      return issue(target === bad ? fallback : target, target === bad || fallback === bad ? null : fallback, '撤回补丁 ' + revision, 100, bad.sha256)
    },
    async close() {
      if (!server.listening) return
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections?.()
      await closed
    },
  }
}
