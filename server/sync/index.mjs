// 多端同步 (设置 → 更多 → 多端同步, plans/36): paired devices on one local network keep the same cards, chats, books,
// presets, lists and settings. A computer may let others connect (its own port, channel.mjs); the phone app only
// connects out. Whoever connects runs the sync: both sides' items by fingerprint against the base (what both had at
// the last sync, kept per partner), one side changed → that change goes over; both changed → a chat merges into
// branches, anything else waits in 待你决定 for 更新替换 / 合并 / 另存一份. Deletions go to the 同步回收站 and a
// sync that would delete many waits to be confirmed. Every change here is in a batch 撤销这次 can put back.
import { mkdir, open, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { hostname } from 'node:os'
import path from 'node:path'
import { lockFile, writeJson } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { guideFor } from '../guide-session.mjs'
import { unpackChat } from '../chat-form.mjs'
import { builtinBase, isBuiltinCopy } from '../../web/shared/basic.js'
import { lanAddresses } from '../access.mjs'
import { AUTO_KEEP } from '../saves.mjs'
import { canonical, conflictDetail, MEMORY_PART, memoryStamp, needsMemoryUpgrade, mergeChat, mergeParts, mergeSaves, partHash, partHashes, partsOf, rebuild, sha } from './parts.mjs'
import { cleanKinds, createItems, DEFAULT_KINDS, docKindOf, hashFile, isVirtual, KINDS, kindOfKey, leftOut, orderOf, parseKey, validKey } from './items.mjs'
import { createApplier, newBatchId, relBelongs } from './apply.mjs'
import { addressOf, call, CHUNK, createSyncServer, digitSeal, discover, DISCOVERY_PORT, hello, isNonce, newKeyPair, newNonce, pairKey, pairProof, pairSecret, postJson, PROTO, sameProof, startResponder } from './channel.mjs'

const PAIR_MINUTES = 5
const CODE_DIGITS = 6
// A pairing left standing between two digits: some are known by then, so the code is void.
const PAIR_STALL_MS = 20 * 1000
// How long a code that failed here is not taken again (longer than any code lives).
const BURNED_MS = 15 * 60 * 1000
// A document bigger than this goes as files do, in pieces through the staging folder.
const INLINE_DOC = 1024 * 1024
// The base's log is put into its file once it is this long, and half as long as the file.
const BASE_LOG = 256 * 1024
const QUIET_MS = 30 * 1000
const POLL_MS = 5 * 60 * 1000
const SCAN_MS = 60 * 1000
const START_MS = 10 * 1000
const OPEN_WAIT_MS = 1500
const OPEN_OFFLINE_MS = 30_000 // skip repeated discovery only on chat opens
const MANY_DELETES = 10
const MANY_SHARE = 0.3
const STAGING_DAYS = 1

const fpOf = (doc, files) => sha(canonical({ d: doc === null || doc === undefined ? null : sha(canonical(doc)), f: Object.fromEntries(Object.entries(files ?? {}).map(([rel, info]) => [rel, typeof info === 'string' ? info : info.hash])) })).slice(0, 32)
const hashesOf = files => Object.fromEntries(Object.entries(files ?? {}).map(([rel, info]) => [rel, typeof info === 'string' ? info : info.hash]))
// A base entry, as each side keeps it: `fp` its own fingerprint of the item at the last sync, `other` the other side's
// (the same unless the two write a document differently), `parts` the hashes of the document's parts.
const partsEntry = (key, doc, files) => partHashes(partsOf(doc, docKindOf(key), hashesOf(files)), docKindOf(key))
// A card's 存档 list and their pictures are put together save by save (mergeSaves), not taken from one side: the base
// keeps each save's hash beside the parts.
const savesRel = key => `cards/${parseKey(key).id}/saves.json`
const isSaves = (key, rel) => key.startsWith('card:') && (rel === savesRel(key) || rel.startsWith(`cards/${parseKey(key).id}/saves/`))
const savePart = id => JSON.stringify(['v:saves', id])
const savesIn = value => (Array.isArray(value?.saves) ? value.saves.filter(save => save && typeof save.id === 'string') : [])
const swapped = entry => (entry ? { fp: entry.other ?? entry.fp, other: entry.fp, parts: entry.parts } : null)
const HASH = /^[0-9a-f]{64}$/
// The fields a 合并 window names in words (cards, books, presets, settings); others by their own name.
const FIELD_NAMES = () => ({
  name: msg`名字`, description: msg`描述`, personality: msg`性格`, scenario: msg`场景`, firstMes: msg`开场白`, alternateGreetings: msg`其他开场白`,
  mesExample: msg`对话示例`, systemPrompt: msg`系统提示词`, postHistoryInstructions: msg`历史后指令`, creatorNotes: msg`作者备注`, creator: msg`作者`,
  tags: msg`标签`, book: msg`内嵌世界书`, entries: msg`条目`, regexScripts: msg`正则`, helperScripts: msg`助手脚本`, statusBar: msg`状态栏`,
  mvuSchema: msg`变量结构`, userName: msg`玩家名字`, worldbookIds: msg`挂载的世界书`, group: msg`分组`, prompts: msg`提示词`, params: msg`参数`,
  title: msg`标题`, items: msg`条目`, scripts: msg`正则`, words: msg`屏蔽词`, providers: msg`供应商`, appearance: msg`外观`, quickReplies: msg`快捷回复`,
})
// What a broken connection says, in words; anything else as it is.
const BROKEN = new Set(['ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'EPIPE', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN'])
function wordsOf(error) {
  if (BROKEN.has(error?.code)) return msg`连接断了，下次接着传`
  if (error?.code === 'unreadable') return error.remote ? msg`那边的文件现在读不出来，这次没有同步它` : msg`这边的文件现在读不出来，这次没有同步它`
  // Saved (a picture drawn, a 存档 made) while it was being sent.
  if (['changing', 'changed', 'missing'].includes(error?.code)) return error.remote ? msg`那边刚改过，下次再同步` : msg`这边刚改过，下次再同步`
  if (error?.code === 'ENOSPC') return error.remote ? msg`那台设备的存储空间不够` : msg`这台设备的存储空间不够`
  return String(error?.message ?? error)
}
const isDeviceId = value => typeof value === 'string' && /^[\w-]{8,64}$/.test(value)
const sameSet = (a, b) => a.length === b.length && a.every(one => b.includes(one))

/**
 * @param store - createStore()
 * @param options.features - the edition's (edition.mjs): `lan` says whether this device may listen.
 * @param options.isRunning(chatId) - a chat generating: not written meanwhile.
 * @param options.workshop - what the workshop put in here (server/workshop/): owned() → { preset, regex, plugin } local ids
 *   that stay on this device; originOf(cardId) → where a card came from, sent with it; noteCard(cardId, origin) keeps it;
 *   checkCards() holds those cards to what the sources say.
 * @param options.globals - { read(owned), write(doc, owned) }: the player's own global scripts and plugins (plugins.mjs).
 * @param options.onTrouble(error) - sync cannot be used (its folder cannot be written or read): for the error log.
 * @param options.discoveryPort, options.discoveryTargets, options.clock - tests run two instances on one machine.
 */
export function createSync(store, { features = {}, isRunning = () => false, version = '0.0.0', workshop = null, globals = null, discoveryPort = DISCOVERY_PORT, discoveryTargets, timers = true, port: fixedPort, clock = Date.now, openWait = OPEN_WAIT_MS, onTrouble = () => {} } = {}) {
  const root = path.join(store.dirs.root, 'sync')
  const stagingDir = path.join(root, 'staging')
  const owned = async () => (await workshop?.owned()) ?? {}
  const items = createItems(store, { root, owned, globals })
  const isBusy = key => key.startsWith('chat:') && isRunning(parseKey(key).id)
  const applier = createApplier(store, items, { root, isBusy, owned, globals, onSettings: () => emit({ type: 'sync', what: 'settings' }) })
  const canServe = features.lan !== false
  const listeners = new Set()
  const emit = event => {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {}
    }
  }

  // ─── What this device knows: itself, its partners, each partner's base and what waits ───

  let device = null
  let peers = null
  // Why sync cannot be used now: its folder cannot be written (the disk is full, a file of that name) or read.
  let trouble = null
  const inTrouble = error => {
    if (!trouble) Promise.resolve().then(() => onTrouble(error)).catch(() => {})
    trouble = error
  }
  /** A file of this module's, null when there is none or it is damaged. Any other error is thrown: taken as none, the pairings would be written over. */
  async function readKept(file) {
    for (let tries = 0; ; tries++) {
      let text
      try {
        text = await readFile(file, 'utf8')
      } catch (error) {
        if (error.code === 'ENOENT') return null
        if (tries >= 4) throw error
        await new Promise(resolve => setTimeout(resolve, 50 * (tries + 1)))
        continue
      }
      try {
        return JSON.parse(text)
      } catch {
        return null
      }
    }
  }
  async function loadDevice() {
    if (device) return device
    const saved = (await readKept(path.join(root, 'device.json'))) ?? {}
    const fallbackName = features.edition === 'android' ? msg`安卓手机` : (() => {
      try {
        return hostname()
      } catch {
        return 'CicaTavern'
      }
    })()
    if (device) return device
    device = {
      id: isDeviceId(saved.id) ? saved.id : randomBytes(9).toString('hex'),
      name: String(saved.name || fallbackName).slice(0, 40),
      serve: canServe && saved.serve === true,
      port: Number.isInteger(saved.port) ? saved.port : null,
    }
    // Kept or not, this device has an id for as long as the app runs.
    if (device.id !== saved.id) await saveDevice().catch(inTrouble)
    return device
  }
  const saveDevice = () => writeJson(path.join(root, 'device.json'), device)

  async function loadPeers() {
    if (peers) return peers
    const saved = await readKept(path.join(root, 'peers.json'))
    peers ??= (Array.isArray(saved?.peers) ? saved.peers : []).filter(peer => isDeviceId(peer?.id) && typeof peer.key === 'string')
    return peers
  }
  const savePeers = () => writeJson(path.join(root, 'peers.json'), { peers })
  const peerOf = async id => (await loadPeers()).find(peer => peer.id === id) ?? null
  const kindsOf = peer => cleanKinds(peer?.include ?? DEFAULT_KINDS)
  const opensChats = peer => peer.auto !== false && peer.serves && peer.port && kindsOf(peer).has('chats')
  const offlineUntil = new Map()
  const opening = new Map()
  const cooling = id => (offlineUntil.get(id) ?? 0) > clock()
  function notifyPeers(what, peer) {
    offlineUntil.delete(peer.id)
    emit({ type: 'sync', what, peer: peer.id, ...(what === 'paired' ? { name: peer.name } : {}), autoOpen: peers.some(opensChats) })
  }

  // The base of a partner: <id>.json, and what changed since in <id>.log, a line for each item: written whole for every
  // item, a first sync of a thousand chats wrote gigabytes. A line is added only once its item is written, so after a
  // power cut the base may know less than was done (the two then find they agree), never more.
  const baseFile = id => path.join(root, 'base', `${id}.json`)
  const baseLog = id => path.join(root, 'base', `${id}.log`)
  const bases = new Map()
  const loadingBase = new Map()
  const logged = new Map() // id → how big both are
  function loadBase(id) {
    if (bases.has(id)) return Promise.resolve(bases.get(id))
    if (!loadingBase.has(id)) loadingBase.set(id, readBase(id).finally(() => loadingBase.delete(id)))
    return loadingBase.get(id)
  }
  async function readBase(id) {
    // Not read for another reason than that there is none: the sync stops, rather than compare everything as new.
    const textOf = file => readFile(file, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
    const text = await textOf(baseFile(id))
    let saved = {}
    try {
      saved = JSON.parse(text)
    } catch {}
    const log = await textOf(baseLog(id))
    for (const line of log.split('\n')) {
      if (!line) continue
      try {
        const [key, entry] = JSON.parse(line)
        if (entry) saved[key] = entry
        else delete saved[key]
      } catch {
        // Cut off as it was written: that item is compared again.
      }
    }
    logged.set(id, { log: log.length, file: text.length })
    bases.set(id, saved)
    return saved
  }
  async function setBase(id, entries) {
    const base = await loadBase(id)
    let lines = ''
    for (const [key, entry] of Object.entries(entries)) {
      if (!validKey(key)) continue
      const kept = entry && typeof entry.fp === 'string' ? { fp: entry.fp, other: typeof entry.other === 'string' ? entry.other : entry.fp, parts: entry.parts && typeof entry.parts === 'object' ? entry.parts : {}, at: Date.now() } : null
      if (!kept && !base[key]) continue
      // An older client returns node hashes only, even when it just copied
      // an unchanged book. A title edit must not invalidate previous proof.
      if (kept && key.startsWith('chat:') && !kept.parts[MEMORY_PART] && base[key]?.parts?.[MEMORY_PART]) {
        kept.parts = { ...kept.parts, [MEMORY_PART]: base[key].parts[MEMORY_PART] }
      }
      if (kept) base[key] = kept
      else delete base[key]
      // Its line end in front: one cut off before it does not take this one with it.
      lines += `\n${JSON.stringify([key, kept])}`
    }
    if (!lines) return
    await lockFile(baseLog(id), async () => {
      // Unpaired meanwhile.
      if (bases.get(id) !== base) return
      await mkdir(path.dirname(baseLog(id)), { recursive: true })
      const handle = await open(baseLog(id), 'a')
      try {
        await handle.writeFile(lines)
        await handle.datasync()
      } finally {
        await handle.close()
      }
      const size = logged.get(id)
      size.log += lines.length
      if (size.log < Math.max(BASE_LOG, size.file / 2)) return
      // The log into the file. Cut off between the two, the log is read over the file again: the same once more.
      await writeJson(baseFile(id), base)
      await rm(baseLog(id), { force: true })
      Object.assign(size, { log: 0, file: (await stat(baseFile(id))).size })
    })
  }

  // 待你决定: { conflicts: [entry], deletes: { keys, byKind } | null, same: [{ local, remote, name }], notices: [...] }
  const pendingFile = id => path.join(root, 'pending', `${id}.json`)
  const pendings = new Map()
  async function loadPending(id) {
    if (pendings.has(id)) return pendings.get(id)
    let saved = {}
    try {
      saved = JSON.parse(await readFile(pendingFile(id), 'utf8'))
    } catch {}
    const value = { conflicts: Array.isArray(saved.conflicts) ? saved.conflicts : [], deletes: saved.deletes ?? null, same: Array.isArray(saved.same) ? saved.same : [], sameKept: Array.isArray(saved.sameKept) ? saved.sameKept : [] }
    pendings.set(id, value)
    return value
  }
  const savePending = id => writeJson(pendingFile(id), pendings.get(id))
  const pendingCount = value => value.conflicts.length + (value.deletes ? 1 : 0) + value.same.length

  // ─── The staging folder: files on their way in, by hash, kept to go on after a broken connection ───

  const staged = hash => path.join(stagingDir, hash)
  async function stagedSize(hash) {
    if (await stat(staged(hash)).catch(() => null)) return { done: true }
    const part = await stat(`${staged(hash)}.part`).catch(() => null)
    return { done: false, offset: part?.size ?? 0 }
  }
  async function stageChunk(hash, offset, size, chunk) {
    if (!HASH.test(hash)) throw Object.assign(new Error('bad hash'), { status: 400 })
    await mkdir(stagingDir, { recursive: true })
    const part = `${staged(hash)}.part`
    const now = (await stat(part).catch(() => null))?.size ?? 0
    if (offset !== now) return { offset: now }
    const handle = await open(part, 'a')
    try {
      await handle.write(chunk)
      // On disk before anything says it is here: a power cut must not leave a picture of zeros both sides agreed on.
      if (now + chunk.length >= size) await handle.datasync()
    } finally {
      await handle.close()
    }
    const after = now + chunk.length
    if (after < size) return { offset: after }
    // Read as a stream: a video whole in memory is too much for a phone.
    if ((await hashFile(part)) !== hash) {
      await rm(part, { force: true })
      throw Object.assign(new Error(msg`文件传过来和原来的不一样，下次重新传`), { status: 422 })
    }
    await rename(part, staged(hash))
    return { done: true }
  }
  // New local JSON produced by a merge or a copy. Never rewrite a staged
  // source under its original content hash: it may still be in use.
  async function stageJson(value) {
    const text = Buffer.from(JSON.stringify(value, null, 1))
    const hash = sha(text)
    const { done, offset } = await stagedSize(hash)
    if (!done) await stageChunk(hash, offset, text.length, text.subarray(offset))
    return hash
  }

  /** A document that came in pieces (INLINE_DOC), read and gone from the staging folder. */
  async function unpack(hash) {
    if (!HASH.test(String(hash))) throw Object.assign(new Error('bad hash'), { status: 400 })
    const value = JSON.parse(await readFile(staged(hash), 'utf8'))
    await rm(staged(hash), { force: true })
    return value
  }
  async function cleanStaging(now = Date.now()) {
    for (const name of await readdir(stagingDir).catch(() => [])) {
      const info = await stat(path.join(stagingDir, name)).catch(() => null)
      if (info && now - info.mtimeMs > STAGING_DAYS * 24 * 3600 * 1000) await rm(path.join(stagingDir, name), { force: true })
    }
  }

  // ─── The listening side: pairing and the calls of paired devices ───

  let pairing = null
  let server = null
  let incoming = 0
  let responder = null
  let mainPort = 0

  async function openPairing() {
    if (!device.serve) throw Object.assign(new Error(msg`先打开「让别的设备连过来同步」`), { status: 409 })
    pairing = { code: String(randomInt(10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0'), expires: Date.now() + PAIR_MINUTES * 60 * 1000, session: null }
    return { code: pairing.code, expiresAt: new Date(pairing.expires).toISOString() }
  }
  const pairingOpen = () => {
    if (pairing?.session?.begun && Date.now() - pairing.session.last > PAIR_STALL_MS) voidPairing()
    return Boolean(pairing && Date.now() < pairing.expires)
  }
  function closePairing() {
    pairing = null
  }
  /** One wrong digit, or a pairing left halfway: the code is good for nothing any more, whoever it was. */
  function voidPairing() {
    pairing = null
    emit({ type: 'sync', what: 'pair-failed' })
  }
  /** The pairing under way that `body` is the next step of; anything out of turn is refused. */
  function sessionAt(body, step) {
    const session = pairingOpen() ? pairing.session : null
    if (!session || body.pairId !== session.pairId || session.step !== step || (step !== 'finish' && body.index !== session.index)) throw Object.assign(new Error('not pairing'), { status: 403 })
    session.last = Date.now()
    return session
  }

  const hooks = {
    async hello() {
      return { app: 'cicatavern-sync', proto: PROTO, version, deviceId: device.id, name: device.name, time: clock(), pairing: pairingOpen() }
    },
    // The steps of a pairing (channel.mjs digitSeal): keys exchanged, the code digit by digit, the key agreed.
    pair: {
      async start(body, address) {
        if (!pairingOpen()) throw Object.assign(new Error('not pairing'), { status: 403 })
        if (Number(body.proto) !== PROTO) throw Object.assign(new Error('version'), { status: 409 })
        if (!isDeviceId(body.deviceId) || typeof body.pub !== 'string' || body.pub.length > 200) throw Object.assign(new Error('bad request'), { status: 400 })
        // One at a time once digits are being opened: what one pairing showed of the code is no use to another.
        if (pairing.session?.begun) throw Object.assign(new Error('busy'), { status: 409 })
        const mine = newKeyPair()
        const pairId = randomBytes(12).toString('hex')
        const secret = pairSecret(mine.privateKey, body.pub, pairId)
        pairing.session = {
          pairId, secret, step: 'seal', index: 0, begun: false, last: Date.now(),
          client: { id: body.deviceId, name: String(body.name ?? '').slice(0, 40), port: Number.isInteger(body.port) ? body.port : 0, address },
          transcript: [body.deviceId, device.id, body.pub, mine.pub, pairId].join('|'),
        }
        return { deviceId: device.id, name: device.name, pub: mine.pub, pairId }
      },
      async seal(body) {
        const session = sessionAt(body, 'seal')
        Object.assign(session, { begun: true, step: 'open', theirs: String(body.seal ?? ''), nonce: newNonce() })
        return { seal: digitSeal(session.nonce, 'hub', session.index, pairing.code[session.index], session.transcript) }
      },
      async open(body) {
        const session = sessionAt(body, 'open')
        if (!isNonce(body.nonce) || !sameProof(session.theirs, digitSeal(body.nonce, 'client', session.index, pairing.code[session.index], session.transcript))) {
          voidPairing()
          throw Object.assign(new Error('wrong code'), { status: 403 })
        }
        session.index++
        session.step = session.index < CODE_DIGITS ? 'seal' : 'finish'
        return { nonce: session.nonce }
      },
      async finish(body) {
        const session = sessionAt(body, 'finish')
        if (!sameProof(body.proof, pairProof(session.secret, 'client', session.transcript))) {
          voidPairing()
          throw Object.assign(new Error('wrong code'), { status: 403 })
        }
        closePairing()
        const list = await loadPeers()
        const { client } = session
        const peer = { id: client.id, name: client.name || msg`新设备`, key: pairKey(session.secret), host: client.address.replace(/^::ffff:/i, ''), port: client.port, serves: client.port > 0, include: [...DEFAULT_KINDS], cards: null, auto: true, pairedAt: new Date().toISOString(), lastSeen: new Date().toISOString() }
        peers = [...list.filter(one => one.id !== peer.id), peer]
        await savePeers()
        await forgetPeer(peer.id)
        notifyPeers('paired', peer)
        return { proof: pairProof(session.secret, 'hub', session.transcript), deviceId: device.id, name: device.name }
      },
    },
    async keyOf(id) {
      return (await peerOf(id))?.key ?? null
    },
    async call(id, op, args, payload, address) {
      const peer = await peerOf(id)
      if (!peer) throw Object.assign(new Error('unpaired'), { status: 401 })
      offlineUntil.delete(peer.id)
      peer.lastSeen = new Date().toISOString()
      peer.host = String(address ?? peer.host).replace(/^::ffff:/i, '')
      return serveCall(peer, op, args, payload)
    },
  }

  const allowedKinds = (peer, asked) => {
    const mine = kindsOf(peer)
    return new Set([...cleanKinds(asked)].filter(kind => mine.has(kind)))
  }
  const cardsScope = (peer, asked) => {
    const a = Array.isArray(peer.cards) ? peer.cards : null
    const b = Array.isArray(asked) ? asked.map(String) : null
    if (!a) return b
    if (!b) return a
    return a.filter(id => b.includes(id))
  }

  async function serveCall(peer, op, args, payload) {
    const kinds = allowedKinds(peer, args.kinds ?? [])
    const opts = { kinds }
    const allowedKey = key => validKey(key) && kinds.has(kindOfKey(key))
    // 只同步选中的卡 as ticked here holds for every call, not only for the list.
    const scope = Array.isArray(peer.cards) ? new Set(peer.cards) : null
    const allow = async (key, doc = null) => {
      if (allowedKey(key)) {
        if (!scope || !/^(card|chat):/.test(key)) return
        const known = key.startsWith('card:') ? {} : await items.describe(key, opts)
        if ((!known || items.inScope(scope, key, known)) && (!doc || items.inScope(scope, key, doc))) return
      }
      throw Object.assign(new Error(msg`那台设备不同步这一项`), { status: 403, code: 'scope' })
    }
    switch (op) {
      case 'ping':
        return { result: { time: Date.now(), name: device.name } }
      case 'manifest': {
        const cards = cardsScope(peer, args.cards)
        const only = Array.isArray(args.only) ? args.only.filter(allowedKey) : null
        const { items: list, skip } = await items.list(opts, { cards: cards ? new Set(cards) : null, only })
        const base = await loadBase(peer.id)
        const out = {}
        for (const [key, item] of list) out[key] = { fp: item.fp, kind: item.kind, label: item.label, at: item.at, ...(item.cardId !== undefined ? { cardId: item.cardId } : {}), ...(item.sig ? { sig: item.sig } : {}), hurt: await hurtOf(item, base[key]), ...(base[key] ? {} : { fresh: true }), ...lostOf(item, base[key]) }
        await items.flush().catch(() => {})
        // Gone from here because it was damaged, not deleted: the other device gives it back.
        // One this device has no base for too (the last answer never came): nothing here says it was deleted.
        const damaged = []
        for (const key of new Set([...Object.keys(base), ...(await items.movedAside(opts))])) if (!list.has(key) && !skip.has(key) && allowedKey(key) && (!only || only.includes(key)) && (await items.damaged(key, base[key]?.at))) damaged.push(key)
        // Agreed on and no longer here: deleted. Anything else missing was never agreed on, or is not any more.
        const gone = Object.keys(base).filter(key => !list.has(key) && !skip.has(key) && allowedKey(key))
        return { result: { kinds: [...kinds], cards, items: out, skip: Object.fromEntries(skip), damaged, gone, name: device.name } }
      }
      case 'item': {
        await allow(args.key)
        const { item, doc } = await items.readWhole(args.key, opts)
        if (!item) {
          if (await items.damaged(args.key, (await loadBase(peer.id))[args.key]?.at)) throw leftOut('unreadable')
          return { result: null }
        }
        const shared = (await loadBase(peer.id))[args.key]
        // Refuse before the old client applies a lossy merge locally. Other
        // items in this batch (including chats without a changed book) go on.
        if (item.key.startsWith('chat:') && needsMemoryUpgrade(doc, item.fp, shared, args.memoryMerge)) {
          throw Object.assign(new Error(msg`这段对话的记忆簿在新版中改过。为防止覆盖，已暂停同步这段对话。请把两台设备都更新后再同步。`), { status: 409, code: 'memory-update' })
        }
        return { result: { key: item.key, kind: item.kind, label: item.label, at: item.at, fp: item.fp, doc, files: item.files, hurt: await hurtOf(item, shared), ...(await originOf(args.key)) } }
      }
      case 'file': {
        await allow(args.key)
        const item = await items.describe(args.key, opts)
        const info = item?.files?.[args.rel]
        if (!info || info.hash !== args.hash) throw Object.assign(new Error('changed'), { status: 409, code: 'changed' })
        const offset = Math.max(0, Number(args.offset) || 0)
        const length = Math.min(CHUNK, Math.max(0, Number(args.length) || CHUNK))
        const handle = await open(items.at(args.rel), 'r')
        try {
          const buffer = Buffer.alloc(Math.max(0, Math.min(length, info.size - offset)))
          const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset)
          return { result: { size: info.size }, payload: buffer.subarray(0, bytesRead) }
        } finally {
          await handle.close()
        }
      }
      case 'has': {
        await allow(args.key)
        const out = {}
        const current = await items.describe(args.key, opts)
        const own = new Set(Object.values(current?.files ?? {}).map(info => info.hash))
        for (const hash of (Array.isArray(args.hashes) ? args.hashes : []).filter(one => HASH.test(one)).slice(0, 5000)) out[hash] = own.has(hash) ? { done: true } : await stagedSize(hash)
        return { result: out }
      }
      case 'upload':
        return { result: await stageChunk(String(args.hash), Number(args.offset) || 0, Number(args.size) || 0, payload) }
      case 'mend': {
        // Files of an item moved aside here as damaged, from the other device; what there is is never written over.
        await allow(args.key)
        const current = await items.describe(args.key, opts)
        const files = Object.fromEntries(Object.entries(args.files ?? {}).filter(([rel]) => current?.lost[rel]))
        await busyWrite(() => applier.bringBack(args.key, files, sourceFrom(current)))
        const base = await loadBase(peer.id)
        if (base[args.key]) await setBase(peer.id, { [args.key]: base[args.key] })
        return { result: { fp: (await items.describe(args.key, opts))?.fp ?? null } }
      }
      case 'commit': {
        await allow(args.key)
        const sent = args.packed ? await unpack(args.packed) : args
        if (String(args.key).startsWith('chat:')) sent.doc = unpackChat(sent.doc)
        if (!args.delete) await allow(args.key, sent.doc ?? {})
        const batch = await hubBatch(peer, args.batch)
        const incoming = args.delete ? null : { doc: sent.doc ?? null, files: sent.files ?? {} }
        const current = await items.describe(args.key, opts)
        const source = sourceFrom(current)
        if (incoming) await noteOrigin(args.key, args.origin)
        const done = await busyWrite(() => applier.applyItem(batch, args.key, incoming, { source, opts, expect: args.expect ?? null, label: args.label ?? '', note: args.note ?? '' }))
        if (done.ok) {
          // What was sent is what both have; anything else here (a file that lay beside it) is this side's own change.
          if (incoming && !isVirtual(args.key)) done.fp = fpOf(incoming.doc, incoming.files)
          await setBase(peer.id, { [args.key]: incoming && sent.base ? { ...sent.base, fp: done.fp } : null })
          if (incoming && args.origin) await workshop?.checkCards().catch(() => {})
          emit({ type: 'sync', what: 'changed', peer: peer.id })
        }
        return { result: done }
      }
      case 'base':
        for (const key of Object.keys(args.entries ?? {})) if (!allowedKey(key)) delete args.entries[key]
        await setBase(peer.id, args.entries ?? {})
        return { result: { ok: true } }
      case 'unpair':
        peers = (await loadPeers()).filter(one => one.id !== peer.id)
        await savePeers()
        await forgetPeer(peer.id)
        notifyPeers('unpaired', peer)
        return { result: { ok: true } }
      case 'report':
        // What waits on the other device for the player there (the computer's page says so).
        peer.waiting = Math.max(0, Math.floor(Number(args.waiting) || 0))
        peer.lastSync = new Date().toISOString()
        await savePeers()
        // This side tidies up after its partners' syncs too: a computer only phones connect to never runs one itself.
        tidy()
        emit({ type: 'sync', what: 'report', peer: peer.id })
        return { result: { ok: true } }
      default:
        throw Object.assign(new Error('unknown op'), { status: 404 })
    }
  }

  // The batch a partner's commits go into here: one per sync of theirs.
  const hubBatches = new Map()
  async function hubBatch(peer, id) {
    const key = `${peer.id}:${String(id ?? '')}`
    if (!hubBatches.has(key)) {
      if (hubBatches.size > 20) hubBatches.clear()
      hubBatches.set(key, applier.begin({ id: newBatchId(), peer: { id: peer.id, name: peer.name } }))
    }
    return hubBatches.get(key)
  }

  /** An item's files moved aside as damaged since the two last agreed on it. */
  const lostOf = (item, base) => {
    const lost = Object.entries(item.lost ?? {}).filter(([, time]) => time > (base?.at ?? 0)).map(([rel]) => rel)
    return lost.length ? { lost } : {}
  }

  /**
   * An item's files changed since the two last agreed that were damaged meanwhile and read as far as they could be: what
   * is missing from them may be lost, not deleted. Their paths.
   */
  const hurtOf = async (item, base) => {
    if (item.mended) return [item.docRel]
    return base && item.fp !== base.fp ? items.rewritten(item, base.at) : []
  }
  /**
   * The base such an item is merged with: it says nothing of what was damaged, so whatever either side has of that stays.
   * `parts`: the damaged documents' (a chat's other fields are compared as ever, where they are there).
   */
  function hurtBase(key, base, hurt, docRel, parts) {
    if (!base || !hurt.length) return base
    const doc = hurt.includes(docRel)
    if (doc && !key.startsWith('chat:')) return null
    return Object.fromEntries(Object.entries(base).filter(([part]) => {
      if (part.startsWith('["f:')) return !hurt.includes(JSON.parse(part)[0].slice(2))
      return !doc || (!part.startsWith('["k:nodes"') && part !== '["k:cardId"]' && parts.every(one => one.has(part)))
    }))
  }

  /** The base's parts of an item as it was sent or taken, with each 存档 of a card. */
  async function partsFor(key, doc, files) {
    const parts = partsEntry(key, doc, files)
    if (key.startsWith('chat:')) {
      const stamp = memoryStamp(doc)
      if (stamp) parts[MEMORY_PART] = stamp
      return parts
    }
    const rel = savesRel(key)
    const hash = key.startsWith('card:') && hashesOf(files)[rel]
    if (hash && (await items.fileInfo(rel).catch(() => null))?.hash === hash) {
      for (const save of savesIn(JSON.parse(await readFile(items.at(rel), 'utf8')))) parts[savePart(save.id)] = partHash(save)
    }
    return parts
  }

  /** Old batches and what was left on its way, out; in the background. */
  function tidy() {
    applier.prune().catch(() => {})
    cleanStaging().catch(() => {})
  }

  // Where a card from the workshop came from goes with it: the other device holds it to the same limits (成人内容 and
  // 深渊区 as set there, pictures by address waiting for a click) and turns its scripts off on a 下架 itself.
  const originOf = async key => {
    const origin = key.startsWith('card:') ? await workshop?.originOf(parseKey(key).id) : null
    return origin ? { origin } : {}
  }
  const noteOrigin = async (key, origin) => {
    if (origin && key.startsWith('card:')) await workshop?.noteCard(parseKey(key).id, origin)
  }

  /** Where a file with a hash is: staged, or already one of the item's own. → { file, staged } (apply.mjs) */
  const sourceFrom = current => async hash => {
    if (await stat(staged(hash)).catch(() => null)) return { file: staged(hash), staged: true }
    const rel = Object.entries(current?.files ?? {}).find(([, info]) => info.hash === hash)?.[0]
    if (rel) return { file: items.at(rel), staged: false }
    throw Object.assign(new Error('file missing'), { status: 409, code: 'missing' })
  }

  // Writes of this module are not changes of the player's to sync back.
  let writing = 0
  async function busyWrite(work) {
    writing++
    try {
      return await work()
    } finally {
      writing--
    }
  }

  async function forgetPeer(id) {
    bases.delete(id)
    pendings.delete(id)
    await lockFile(baseLog(id), async () => {
      await rm(baseFile(id), { force: true })
      await rm(baseLog(id), { force: true })
    })
    await rm(pendingFile(id), { force: true })
  }

  async function startServer() {
    if (server || !device.serve || !canServe) return
    const first = fixedPort ?? device.port ?? (mainPort ? mainPort + 7 : 8797)
    for (let port = first; port < first + 10; port++) {
      const candidate = createSyncServer(hooks, { clock })
      candidate.on('request', (req, res) => {
        if (req.method !== 'POST') return
        incoming++
        res.once('close', () => { incoming-- })
      })
      const ok = await new Promise(resolve => {
        candidate.once('error', () => resolve(false))
        candidate.listen(port, '0.0.0.0', () => resolve(true))
      })
      // Windows lets a port be taken on all addresses while another program has it on one (127.0.0.1): the other
      // program would answer there. This device must be the one that answers.
      const own = ok && await hello({ host: '127.0.0.1', port: candidate.address().port }, { timeout: 3000 }).then(who => who.deviceId === device.id, () => false)
      if (own) {
        server = candidate
        break
      }
      if (ok) await new Promise(resolve => candidate.close(() => resolve()))
      if (port === 0) break
    }
    if (!server) throw Object.assign(new Error(msg`同步端口都被占用了`), { status: 500 })
    responder = startResponder(async () => ({ proto: PROTO, deviceId: device.id, name: device.name, port: server.address().port, pairing: pairingOpen() }), { port: discoveryPort })
  }
  async function stopServer() {
    responder?.close()
    responder = null
    if (server) {
      const closing = server
      server = null
      closing.closeAllConnections?.()
      await new Promise(resolve => closing.close(() => resolve()))
    }
    closePairing()
  }

  // ─── The asking side ────────────────────────────────────────────────

  /** Reach a partner: its last address, else whoever answers a broadcast with its id. → a connection to call with. */
  async function connect(peer) {
    if (!peer.serves || !peer.port) throw Object.assign(new Error(msg`「${peer.name}」不接受连接，要从它那边发起同步`), { code: 'one-way' })
    const tryAt = async address => {
      const who = await hello(address)
      if (who.deviceId !== peer.id) throw new Error('someone else')
      if (who.proto !== PROTO) throw Object.assign(new Error(msg`「${peer.name}」的 CicaTavern 版本和这台不一样，先把两台都更新到最新版`), { code: 'version' })
      return who
    }
    let address = { host: peer.host, port: peer.port }
    let who
    try {
      who = await tryAt(address)
    } catch (error) {
      if (error.code === 'version') throw error
      const found = (await discover({ port: discoveryPort, wait: 1200, ...(discoveryTargets ? { targets: discoveryTargets } : {}) })).find(one => one.deviceId === peer.id)
      if (!found) throw Object.assign(new Error(msg`连不上「${peer.name}」：两台要在同一个局域网，而且那边开着 CicaTavern`), { code: 'offline' })
      address = { host: found.host, port: found.port }
      who = await tryAt(address)
      peer.host = found.host
      peer.port = found.port
    }
    offlineUntil.delete(peer.id)
    if (who.name && who.name !== peer.name) peer.name = who.name
    return { address, me: device.id, peer: peer.id, key: peer.key, offset: Number(who.time) - Date.now() || 0 }
  }
  async function rpc(conn, op, args, payload, options) {
    // Optional feature bit; pre-3.2.1 responders ignore it.
    if (op === 'item' && args.key.startsWith('chat:')) args = { ...args, memoryMerge: 1 }
    const answer = await call(conn, op, args, payload, options)
    // The other device's times by this one's clock: 较新的 compares them, and a phone an hour slow would always lose.
    const mine = item => {
      if (typeof item?.at === 'number') item.at -= conn.offset
    }
    if (op === 'manifest') Object.values(answer.result?.items ?? {}).forEach(mine)
    if (op === 'item') mine(answer.result)
    // A device gone back to a version before 3.2.1 sends a chat's file as it lies there (chat-form.mjs).
    if (op === 'item' && args.key.startsWith('chat:') && answer.result) answer.result.doc = unpackChat(answer.result.doc)
    return answer
  }

  /** The other device's files of an item, here in the staging folder. → source(hash) */
  async function fetchFiles(conn, key, files, kinds, local) {
    const own = new Map(Object.entries(local?.files ?? {}).map(([rel, info]) => [info.hash, rel]))
    for (const [rel, info] of Object.entries(files ?? {})) {
      if (!relBelongs(key, rel) || !HASH.test(info.hash)) throw Object.assign(new Error('bad file'), { status: 400 })
      if (own.has(info.hash)) continue
      let state = await stagedSize(info.hash)
      while (!state.done) {
        const { result, payload } = await rpc(conn, 'file', { key, rel, hash: info.hash, offset: state.offset, length: CHUNK, kinds: [...kinds] })
        if (!payload.length && state.offset < info.size) throw new Error('empty chunk')
        state = await stageChunk(info.hash, state.offset, result.size, payload)
      }
    }
    return sourceFrom(local)
  }

  /** `size` bytes with this hash into the other device's staging folder from `offset`; `read(offset, length)` gives them. */
  async function upload(conn, hash, size, offset, read) {
    for (;;) {
      const { result } = await rpc(conn, 'upload', { hash, offset, size }, await read(offset, Math.max(0, Math.min(CHUNK, size - offset))))
      if (result.done) return
      offset = result.offset
    }
  }

  /** This device's files of an item, there in the other device's staging folder. */
  async function sendFiles(conn, key, files, where, kinds) {
    const hashes = [...new Set(Object.values(files).map(info => (typeof info === 'string' ? info : info.hash)))]
    if (!hashes.length) return
    const has = {}
    for (let i = 0; i < hashes.length; i += 5000) Object.assign(has, (await rpc(conn, 'has', { key, hashes: hashes.slice(i, i + 5000), kinds: [...kinds] })).result)
    for (const [rel, info] of Object.entries(files)) {
      const hash = typeof info === 'string' ? info : info.hash
      let state = has[hash] ?? { offset: 0 }
      if (state.done) continue
      const file = await where(hash, rel)
      const size = (await stat(file)).size
      const handle = await open(file, 'r')
      try {
        await upload(conn, hash, size, state.offset ?? 0, async (offset, length) => {
          const buffer = Buffer.alloc(length)
          const { bytesRead } = await handle.read(buffer, 0, length, offset)
          return buffer.subarray(0, bytesRead)
        })
      } finally {
        await handle.close()
      }
      has[hash] = { done: true }
    }
  }

  const localSource = local => async (hash, rel) => {
    if (local?.files?.[rel]?.hash === hash) return items.at(rel)
    const other = Object.entries(local?.files ?? {}).find(([, info]) => info.hash === hash)?.[0]
    if (other) return items.at(other)
    if (await stat(staged(hash)).catch(() => null)) return staged(hash)
    throw Object.assign(new Error('file missing'), { status: 409, code: 'missing' })
  }

  // One sync at a time on this device, whoever it is with.
  let queue = Promise.resolve()
  const running = new Map()
  const state = new Map()
  let queued = 0
  function oneAtATime(work) {
    queued++
    const next = queue.catch(() => {}).then(work).finally(() => { queued-- })
    queue = next.catch(() => {})
    return next
  }

  /**
   * One sync with a partner. `only`: just these keys (a chat being opened). → a summary
   * { pulled, pushed, merged, deleted, conflicts, held, errors: [{ key, label, message }] }.
   */
  function syncWith(peerId, { only = null, reason = 'manual' } = {}) {
    if (!only && running.has(peerId)) return running.get(peerId)
    const run = oneAtATime(() => runSync(peerId, { only, reason }))
    if (!only) {
      running.set(peerId, run)
      run.finally(() => running.delete(peerId)).catch(() => {})
    }
    return run
  }

  async function runSync(peerId, { only, reason }) {
    await loadDevice()
    const peer = await peerOf(peerId)
    // An open can have waited behind the first offline probe, or the user
    // changed their mind while it was in the queue. Do not delay manual sync.
    if (reason === 'open' && (!peer || !opensChats(peer) || cooling(peerId))) return null
    if (!peer) throw Object.assign(new Error(msg`没有这台设备`), { status: 404 })
    const activity = { syncing: true, reason, connecting: true }
    state.set(peerId, activity)
    emit({ type: 'sync', what: 'start', peer: peerId })
    const summary = { pulled: 0, pushed: 0, merged: 0, deleted: 0, forked: 0, conflicts: 0, held: 0, errors: [], batch: null }
    let batch = null
    const batchOf = () => (batch ??= applier.begin({ peer: { id: peer.id, name: peer.name } }))
    try {
      const conn = await connect(peer)
      activity.connecting = false
      activity.slowOpen = false
      const asked = [...kindsOf(peer)]
      const { result: manifest } = await rpc(conn, 'manifest', { kinds: asked, cards: peer.cards, only })
      const kinds = new Set(manifest.kinds.filter(kind => kindsOf(peer).has(kind)))
      const opts = { kinds }
      const cards = Array.isArray(manifest.cards) ? new Set(manifest.cards) : null
      const { items: local, skip } = await items.list(opts, { cards, only })
      const remote = new Map(Object.entries(manifest.items ?? {}).filter(([key]) => validKey(key) && kinds.has(kindOfKey(key))))
      const base = await loadBase(peer.id)
      const pending = await loadPending(peer.id)
      const damagedThere = new Set(Array.isArray(manifest.damaged) ? manifest.damaged : [])
      const goneThere = new Set(Array.isArray(manifest.gone) ? manifest.gone : [])
      // What one side cannot read now, or keeps to itself, is left out of this run on both: not known is not deleted.
      const skipped = new Set([...skip.keys(), ...Object.keys(manifest.skip ?? {})])
      for (const key of skipped) {
        const here = skip.get(key) === 'unreadable'
        if (!here && manifest.skip?.[key] !== 'unreadable') continue
        summary.errors.push({ key, kind: kindOfKey(key), label: local.get(key)?.label || remote.get(key)?.label || '', message: wordsOf({ code: 'unreadable', remote: !here }) })
      }
      const keys = [...new Set([...local.keys(), ...remote.keys(), ...(only ? only : Object.keys(base).filter(key => kinds.has(kindOfKey(key))))])].sort((a, b) => orderOf(a) - orderOf(b))
      const firstSync = !Object.keys(base).length
      // Not of the cards synced now: no longer in step, so nothing the two agreed on. Ticked again later, one missing on a
      // side (deleted there to save room) comes back; it was not deleted for both.
      const outside = Object.keys(base).filter(key => skip.get(key) === 'scope' || manifest.skip?.[key] === 'scope')
      if (outside.length) {
        const entries = Object.fromEntries(outside.map(key => [key, null]))
        await setBase(peer.id, entries)
        await rpc(conn, 'base', { entries, kinds: [...kinds] })
      }

      // A list beside a document (the 存档, the guide's talk) moved aside as damaged: back from the side that has it,
      // before the two are compared.
      for (const [key, item] of local) {
        const there = remote.get(key)
        const here = lostOf(item, base[key]).lost ?? []
        if (!there || skipped.has(key) || !(here.length || there.lost?.length)) continue
        try {
          await mend(conn, peer, key, { here, there: there.lost ?? [], opts, local, remote, base })
        } catch (error) {
          if (error.code === 'unpaired') throw error
          skipped.add(key)
          summary.errors.push({ key, kind: kindOfKey(key), label: item.label, message: wordsOf(error) })
        }
      }

      // 同一张卡导入过两次: first sync, a card only here and one only there with the same content.
      if (firstSync && !only && kinds.has('cards')) {
        const mineOnly = [...local.values()].filter(item => item.key.startsWith('card:') && !remote.has(item.key) && item.sig)
        const theirsOnly = [...remote.entries()].filter(([key, item]) => key.startsWith('card:') && !local.has(key) && item.sig)
        for (const mine of mineOnly) {
          const match = theirsOnly.find(([, item]) => item.sig === mine.sig)
          if (!match) continue
          const pair = { local: mine.key, remote: match[0], name: mine.label }
          if (pending.sameKept.some(one => one.local === pair.local && one.remote === pair.remote)) continue
          if (!pending.same.some(one => one.local === pair.local && one.remote === pair.remote)) pending.same.push(pair)
        }
      }
      const heldBySame = new Set(pending.same.flatMap(one => [one.local, one.remote]))

      const plan = []
      const conflicts = []
      for (const key of keys) {
        if (heldBySame.has(key) || skipped.has(key)) continue
        const l = local.get(key)?.fp ?? null
        const r = remote.get(key)?.fp ?? null
        // Missing on one side, and the other no longer counts it as agreed on (its 只同步选中的卡 left it out): it comes back.
        const b = (l === null && remote.get(key)?.fresh) || (l !== null && r === null && !goneThere.has(key)) ? undefined : base[key]
        const info = { key, label: local.get(key)?.label || remote.get(key)?.label || '', kind: kindOfKey(key), mine: l && { fp: l, at: local.get(key).at }, theirs: r && { fp: r, at: remote.get(key).at } }
        if (!b) {
          if (l === r) {
            if (l !== null) plan.push({ ...info, action: 'agree' })
          } else if (l === null) plan.push({ ...info, action: 'pull' })
          else if (r === null) plan.push({ ...info, action: 'push' })
          // The settings both devices have from the start: what one left at the default takes the other's.
          else if (key === 'settings') plan.push({ ...info, action: 'merge-first' })
          else conflicts.push({ ...info, type: 'first' })
          continue
        }
        // Lost to damage on one side since the two last agreed on it: the other side's comes back, whatever it is by now.
        const lostHere = l === null && (await items.damaged(key, b.at))
        const lostThere = r === null && damagedThere.has(key)
        if (lostHere || lostThere) {
          if (lostHere && r !== null) plan.push({ ...info, action: 'pull' })
          else if (lostThere && l !== null) plan.push({ ...info, action: 'push' })
          continue
        }
        const mineChanged = l !== b.fp
        const theirsChanged = r !== (b.other ?? b.fp)
        if (!mineChanged && !theirsChanged) continue
        // Damaged on a side since, and read or written anew from what was left: neither simply takes the other's place. A
        // chat is merged, 存档 are put together, anything else is asked about.
        const hurt = l === null || r === null || l === r ? [] : [...(await hurtOf(local.get(key), b)), ...(remote.get(key).hurt ?? [])]
        if (hurt.length) {
          if (key.startsWith('chat:')) plan.push({ ...info, action: 'merge-chat' })
          else if (key.startsWith('card:') && hurt.every(rel => rel === savesRel(key))) plan.push({ ...info, action: 'merge-saves', both: true })
          else conflicts.push({ ...info, type: 'both' })
          continue
        }
        if (mineChanged && !theirsChanged) plan.push({ ...info, action: l === null ? 'delete-there' : 'push' })
        else if (!mineChanged) plan.push({ ...info, action: r === null ? 'delete-here' : 'pull' })
        else if (l === null && r === null) plan.push({ ...info, action: 'forget' })
        else if (l === r) plan.push({ ...info, action: 'agree' })
        else if (l === null) conflicts.push({ ...info, type: 'deleted-here' })
        else if (r === null) conflicts.push({ ...info, type: 'deleted-there' })
        else if (key.startsWith('chat:')) plan.push({ ...info, action: 'merge-chat' })
        // Field by field, asked about only where both changed the same one.
        else if (key === 'settings') plan.push({ ...info, action: 'merge-first', both: true })
        // Both played it in the visual novel mode: each has 存档 of its own. Asked about only if more than those changed.
        else if (key.startsWith('card:')) plan.push({ ...info, action: 'merge-saves', both: true })
        else conflicts.push({ ...info, type: 'both' })
      }

      // A sync that would delete many waits to be confirmed (a device emptied must not empty the other).
      const allowed = new Set(peer.allowDeletes ?? [])
      const deletes = plan.filter(step => step.action.startsWith('delete-') && !allowed.has(step.key))
      const byKind = {}
      for (const step of deletes) byKind[step.kind] = (byKind[step.kind] ?? 0) + 1
      const many = Object.entries(byKind).some(([kind, count]) => {
        const total = new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)].filter(key => kindOfKey(key) === kind)).size
        return count > MANY_DELETES || (count >= 3 && count / Math.max(1, total) > MANY_SHARE)
      })
      if (!only) pending.deletes = null
      if (many && !only) {
        pending.deletes = { keys: deletes.map(step => step.key), byKind, here: deletes.filter(step => step.action === 'delete-here').length, there: deletes.filter(step => step.action === 'delete-there').length, labels: deletes.slice(0, 20).map(step => step.label) }
        summary.held = deletes.length
      }
      const held = new Set(many ? deletes.map(step => step.key) : [])
      peer.allowDeletes = []

      for (const step of plan) {
        if (held.has(step.key)) continue
        try {
          const done = await runStep(conn, peer, step, { opts, local, remote, base, batchOf })
          if (done === 'conflict' || done?.memoryOverflow) {
            conflicts.push({ ...step, type: step.both || done?.memoryOverflow ? 'both' : 'first', action: undefined, both: undefined,
              ...(done?.memoryOverflow ? { memoryOverflow: done.memoryOverflow } : {}) })
            continue
          }
          if (done === 'pulled') summary.pulled++
          else if (done === 'pushed') summary.pushed++
          else if (done === 'deleted') summary.deleted++
          else if (done?.merged) {
            summary.merged++
            summary.forked += done.forked
          }
        } catch (error) {
          if (error.code === 'unpaired') throw error
          summary.errors.push({ key: step.key, kind: step.kind, label: step.label, message: wordsOf(error) })
        }
      }

      // What waits: this run's conflicts (a run of a few keys keeps the others').
      const fresh = only ? [...pending.conflicts.filter(one => !only.includes(one.key)), ...conflicts] : conflicts
      pending.conflicts = fresh
      summary.conflicts = conflicts.length
      await savePending(peer.id)
      peer.lastSync = new Date().toISOString()
      peer.lastError = null
      if (!only) peer.problems = summary.errors.slice(0, 20)
      await savePeers()
      if (batch?.items.length) summary.batch = batch.id
      if (!only) await rpc(conn, 'report', { waiting: pendingCount(pending) }).catch(() => {})
      await items.flush().catch(() => {})
      return summary
    } catch (error) {
      if (error.code === 'offline') offlineUntil.set(peer.id, clock() + OPEN_OFFLINE_MS)
      peer.lastError = error.code === 'unpaired' ? 'unpaired' : wordsOf(error)
      await savePeers().catch(() => {})
      throw error
    } finally {
      state.set(peerId, { syncing: false })
      emit({ type: 'sync', what: 'done', peer: peerId, summary, pending: await totalPending().catch(() => 0) })
      if (!only || batch?.items.length) tidy()
    }
  }

  async function mend(conn, peer, key, { here, there, opts, local, remote, base }) {
    const { result: theirs } = await rpc(conn, 'item', { key, kinds: [...opts.kinds] })
    const mine = await items.describe(key, opts)
    if (!theirs || !mine) return
    const only = (files, rels) => Object.fromEntries(rels.filter(rel => files[rel]).map(rel => [rel, files[rel]]))
    const back = only(theirs.files, here)
    const source = await fetchFiles(conn, key, back, opts.kinds, mine)
    await busyWrite(() => applier.bringBack(key, hashesOf(back), source))
    if (there.length) {
      const sent = only(mine.files, there)
      await sendFiles(conn, key, sent, localSource(mine), opts.kinds)
      const { result } = await rpc(conn, 'mend', { key, files: hashesOf(sent), kinds: [...opts.kinds] })
      remote.set(key, { ...remote.get(key), fp: result.fp })
    } else remote.set(key, { ...remote.get(key), fp: theirs.fp })
    local.set(key, await items.describe(key, opts))
    // Seen to: a deletion made after this is a deletion.
    if (base[key]) await setBase(peer.id, { [key]: base[key] })
  }

  async function pullItem(conn, peer, key, { opts, expectLocal, batchOf, label, mayDelete = false }) {
    const { result: item } = await rpc(conn, 'item', { key, kinds: [...opts.kinds] })
    const local = await items.describe(key, opts)
    if ((local?.fp ?? null) !== expectLocal) throw new Error(msg`这边刚改过，下次再同步`)
    if (!item) {
      if (!mayDelete) throw new Error(msg`那边刚改过，下次再同步`)
      const done = await busyWrite(() => applier.applyItem(batchOf(), key, null, { source: null, opts, expect: expectLocal, label }))
      if (!done.ok) throw new Error(done.busy ? msg`正在生成，等写完再同步` : msg`这边刚改过，下次再同步`)
      await setBase(peer.id, { [key]: null })
      await rpc(conn, 'base', { entries: { [key]: null }, kinds: [...opts.kinds] })
      return 'deleted'
    }
    const source = await fetchFiles(conn, key, item.files, opts.kinds, local)
    await noteOrigin(key, item.origin)
    const done = await busyWrite(() => applier.applyItem(batchOf(), key, { doc: item.doc, files: hashesOf(item.files) }, { source, opts, expect: expectLocal, label: item.label }))
    if (!done.ok) throw new Error(done.busy ? msg`正在生成，等写完再同步` : msg`这边刚改过，下次再同步`)
    if (item.origin) await workshop?.checkCards().catch(() => {})
    // What came is what both have: a file that lay here besides is this side's change, to go over next.
    const entry = { fp: isVirtual(key) ? done.fp : fpOf(item.doc, item.files), other: item.fp, parts: await partsFor(key, item.doc, item.files) }
    // What is known of the workshop's code here and not there was kept (apply.mjs): a change of this side's, to go over next.
    if (key === 'settings' && (await keptMore(item.doc, opts))) entry.fp = 'kept-more'
    await setBase(peer.id, { [key]: entry })
    await rpc(conn, 'base', { entries: { [key]: swapped(entry) }, kinds: [...opts.kinds] })
    return 'pulled'
  }

  async function keptMore(doc, opts) {
    const here = await items.readDoc('settings', opts)
    return canonical(here.pluginWriters ?? {}) !== canonical(doc?.pluginWriters ?? {}) || (here.workshopRegexSeen ?? []).some(print => !(doc?.workshopRegexSeen ?? []).includes(print))
  }

  async function pushItem(conn, peer, key, { opts, expectRemote, doc, files, local, label, note }) {
    let current = local
    // As it is now, not as it was when the sync was planned: the document and its files of one moment.
    if (doc === undefined) {
      ({ item: current, doc } = await items.readWhole(key, opts))
      if (!current) throw new Error(msg`这边刚改过，下次再同步`)
      files = hashesOf(current.files)
    }
    await sendFiles(conn, key, files, localSource(current), opts.kinds)
    const parts = await partsFor(key, doc, files)
    // As sent: saved again while it was on its way, it goes again next time.
    const mineFp = isVirtual(key) && current ? current.fp : fpOf(doc, files)
    let what = { doc, files, base: { other: mineFp, parts } }
    // A long chat is many megabytes: in pieces, as a file goes.
    const packed = Buffer.from(JSON.stringify(what))
    if (packed.length > INLINE_DOC) {
      const hash = createHash('sha256').update(packed).digest('hex')
      const { result: has } = await rpc(conn, 'has', { key, hashes: [hash], kinds: [...opts.kinds] })
      if (!has[hash]?.done) await upload(conn, hash, packed.length, has[hash]?.offset ?? 0, async (offset, length) => packed.subarray(offset, offset + length))
      what = { packed: hash }
    }
    const { result } = await rpc(conn, 'commit', { key, expect: expectRemote, ...what, batch: conn.batch, kinds: [...opts.kinds], label: label ?? current?.label ?? '', note, ...(await originOf(key)) })
    if (!result.ok) throw new Error(result.busy ? msg`那边正在生成，等写完再同步` : msg`那边刚改过，下次再同步`)
    await setBase(peer.id, { [key]: { fp: mineFp, other: result.fp ?? mineFp, parts } })
    return 'pushed'
  }

  async function runStep(conn, peer, step, { opts, local, remote, base, batchOf }) {
    conn.batch ??= newBatchId()
    const { key } = step
    switch (step.action) {
      case 'agree': {
        const { item, doc } = await items.readWhole(key, opts)
        if (item?.fp !== local.get(key).fp) throw new Error(msg`这边刚改过，下次再同步`)
        const entry = { fp: local.get(key).fp, other: remote.get(key).fp, parts: await partsFor(key, doc, local.get(key).files) }
        await setBase(peer.id, { [key]: entry })
        await rpc(conn, 'base', { entries: { [key]: swapped(entry) }, kinds: [...opts.kinds] })
        return 'agreed'
      }
      case 'forget':
        await setBase(peer.id, { [key]: null })
        await rpc(conn, 'base', { entries: { [key]: null }, kinds: [...opts.kinds] })
        return 'forgot'
      case 'pull':
      case 'delete-here':
        return pullItem(conn, peer, key, { opts, expectLocal: local.get(key)?.fp ?? null, batchOf, label: step.label, mayDelete: step.action === 'delete-here' })
      case 'push':
        return pushItem(conn, peer, key, { opts, expectRemote: remote.get(key)?.fp ?? null, local: local.get(key) })
      case 'delete-there': {
        // Really gone from here, looked at again: a deletion is the one thing the other side cannot check.
        if ((await items.describe(key, opts)) || (await items.damaged(key, base[key]?.at))) throw new Error(msg`这边刚改过，下次再同步`)
        const { result } = await rpc(conn, 'commit', { key, expect: remote.get(key).fp, delete: true, batch: conn.batch, kinds: [...opts.kinds], label: step.label })
        if (!result.ok) throw new Error(msg`那边刚改过，下次再同步`)
        await setBase(peer.id, { [key]: null })
        return 'deleted'
      }
      case 'merge-chat':
        return mergeItem(conn, peer, key, { opts, primary: null, picks: {}, batchOf })
      case 'merge-saves':
        return mergeItem(conn, peer, key, { opts, primary: null, picks: {}, batchOf, cleanOnly: true, oneSided: true })
      case 'merge-first':
        return mergeItem(conn, peer, key, { opts, primary: null, picks: {}, batchOf, cleanOnly: true })
      default:
    }
  }

  /**
   * 合并 one item: both versions, part by part against the base; written on both sides. `cleanOnly`: 'conflict', and
   * nothing done, where both changed one part; `oneSided`: where both changed anything (but a card's 存档).
   */
  async function mergeItem(conn, peer, key, { opts, primary, picks, batchOf, copyElements = false, cleanOnly = false, oneSided = false }) {
    const { result: theirs } = await rpc(conn, 'item', { key, kinds: [...opts.kinds] })
    const { item: mine, doc: mineDoc } = await items.readWhole(key, opts)
    if (!theirs || !mine) throw new Error(msg`有一边已经删掉了，只能选保留哪边`)
    const hurtHere = await hurtOf(mine, (await loadBase(peer.id))[key])
    const hurtThere = theirs.hurt ?? []
    const hurt = [...hurtHere, ...hurtThere]
    const damagedParts = [hurtHere.includes(mine.docRel) && mineDoc, hurtThere.includes(mine.docRel) && theirs.doc].filter(Boolean).map(one => partsOf(one, docKindOf(key)))
    const base = hurtBase(key, await basePartsOf(peer.id, key, opts), hurt, mine.docRel, damagedParts)
    // A chat damaged on one side: where a message differs, the whole one stays in place and the other beside it.
    const whole = key.startsWith('chat:') && Boolean(hurtHere.length) !== Boolean(hurtThere.length) ? (hurtHere.length ? 'theirs' : 'mine') : null
    const side = primary ?? whole ?? (Number(mine.at) >= Number(theirs.at) ? 'mine' : 'theirs')
    let doc
    let files
    let forked = 0
    if (key.startsWith('chat:')) {
      const merged = mergeChat({ base, mine: { doc: mineDoc, files: hashesOf(mine.files) }, theirs: { doc: theirs.doc, files: hashesOf(theirs.files) }, primary: side })
      if (merged.memoryOverflow) {
        if (primary) throw Object.assign(new Error(msg`合并后记忆簿会超出 ${merged.memoryOverflow} 条。请先精简记忆再同步，或另存一份。`), { status: 409 })
        return merged
      }
      ;({ doc, files, forked } = merged)
    } else {
      const kind = docKindOf(key)
      const m = partsOf(mineDoc, kind, withoutSaves(key, hashesOf(mine.files)))
      const t = partsOf(theirs.doc, kind, withoutSaves(key, hashesOf(theirs.files)))
      const result = mergeParts({ base: baseWithoutSaves(key, base), mine: m, theirs: t, kind, primary: side, picks })
      if (cleanOnly && (result.conflicts.length || (oneSided && result.changed.mine && result.changed.theirs))) return 'conflict'
      if (copyElements) copyTheirElements(result, t, peer.name)
      ;({ doc, files } = rebuild(result.parts))
      if (key.startsWith('card:')) Object.assign(files, await joinSaves(conn, key, { base: hurt.includes(savesRel(key)) ? null : base, mine, theirs, opts }))
      // The one background picture the merged settings name, whichever side has it.
      if (key === 'settings') {
        const rel = `ui/${doc.appearance?.backdrop ?? ''}`
        const hash = mine.files[rel]?.hash ?? theirs.files[rel]?.hash
        files = hash ? { [rel]: hash } : {}
      }
    }
    await noteOrigin(key, theirs.origin)
    // The other side's files this merge keeps, here first.
    const theirFiles = Object.fromEntries(Object.entries(theirs.files).filter(([rel, info]) => files[rel] === info.hash && mine.files[rel]?.hash !== info.hash))
    const fetched = await fetchFiles(conn, key, theirFiles, opts.kinds, mine)
    const localDone = await busyWrite(() => applier.applyItem(batchOf(), key, { doc, files }, { source: fetched, opts, expect: mine.fp, label: mine.label, note: 'merge' }))
    if (!localDone.ok) throw new Error(localDone.busy ? msg`正在生成，等写完再同步` : msg`这边刚改过，下次再同步`)
    const after = await items.describe(key, opts)
    await pushItem(conn, peer, key, { opts, expectRemote: theirs.fp, doc, files, local: after, note: 'merge' })
    return { merged: true, forked }
  }

  const withoutSaves = (key, files) => Object.fromEntries(Object.entries(files).filter(([rel]) => !isSaves(key, rel)))
  const baseWithoutSaves = (key, base) => (base && key.startsWith('card:') ? Object.fromEntries(Object.entries(base).filter(([part]) => !part.startsWith('["v:saves"') && !(part.startsWith('["f:') && isSaves(key, JSON.parse(part)[0].slice(2))))) : base)
  /** The 存档 of both sides as one list, ready in the staging folder, and the pictures it names. → { rel: hash } */
  async function joinSaves(conn, key, { base, mine, theirs, opts }) {
    const rel = savesRel(key)
    const [here, there] = [mine.files[rel], theirs.files[rel]]
    const dir = rel.replace(/\.json$/, '/')
    if (!here && !there) return Object.fromEntries(Object.entries({ ...hashesOf(theirs.files), ...hashesOf(mine.files) }).filter(([one]) => one.startsWith(dir)))
    const listOf = async file => savesIn(JSON.parse(await readFile(file, 'utf8')))
    const ours = here ? await listOf(items.at(rel)) : []
    const others = there ? await listOf((await (await fetchFiles(conn, key, { [rel]: there }, opts.kinds, mine))(there.hash, rel)).file) : []
    const before = Object.fromEntries(Object.entries(base ?? {}).filter(([part]) => part.startsWith('["v:saves"')).map(([part, hash]) => [JSON.parse(part)[1], hash]))
    const saves = mergeSaves({ base: before, mine: ours, theirs: others, offset: conn.offset, autos: AUTO_KEEP })
    const hash = await stageJson({ saves })
    const out = { [rel]: hash }
    for (const save of saves) {
      const picture = save.picture ? `${dir}${save.picture}` : ''
      const file = mine.files[picture] ?? theirs.files[picture]
      if (file) out[picture] = file.hash
    }
    return out
  }

  /** 另存一份 for a list: the other side's version of each element both changed, added as one more (new id, marked). */
  function copyTheirElements(result, theirs, peerName) {
    for (const key of result.conflicts) {
      const pathOf = JSON.parse(key)
      const last = pathOf.at(-1)
      const value = theirs.get(key)
      if (!last?.startsWith('e:') || !value || typeof value !== 'object' || typeof value.id !== 'string') continue
      // Made from what it is: pressed again after the connection dropped, it is not added a second time.
      const id = sha(`${key}|${canonical(value)}`).slice(0, 16)
      const copyKey = JSON.stringify([...pathOf.slice(0, -1), `e:${id}`])
      if (result.parts.has(copyKey)) continue
      const copy = { ...value, id }
      for (const field of ['name', 'scriptName', 'title', 'comment']) if (typeof copy[field] === 'string') copy[field] = msg`${copy[field]}（来自 ${peerName}）`
      result.parts.set(copyKey, copy)
      result.parts.get(JSON.stringify([...pathOf.slice(0, -1), '#']))?.order.push(id)
    }
  }

  // ─── Deciding what waits ─────────────────────────────────────────

  /** The base a merge compares with: the last sync's, or for settings never synced, a new device's. */
  async function basePartsOf(peerId, key, opts) {
    const kept = (await loadBase(peerId))[key]?.parts
    if (kept) return kept
    return key === 'settings' ? partHashes(partsOf(items.defaultSettings(opts.kinds), docKindOf(key)), docKindOf(key)) : null
  }

  /** A connection and the kinds both sides sync (the other side may tick fewer). */
  async function session(peer, key) {
    const conn = await connect(peer)
    conn.batch = newBatchId()
    const { result } = await rpc(conn, 'manifest', { kinds: [...kindsOf(peer)], cards: null, only: [key] })
    const kinds = new Set(result.kinds.filter(kind => kindsOf(peer).has(kind)))
    if (!kinds.has(kindOfKey(key))) throw Object.assign(new Error(msg`这一类内容现在不在同步范围里`), { status: 409 })
    return { conn, opts: { kinds }, theirs: result.items?.[key] ?? null }
  }

  /** The parts of one conflict side by side, for the 合并 window: { key, label, kind, canMerge, canCopy, parts: [...] }. */
  async function conflictView(peerId, key) {
    await loadDevice()
    const peer = await peerOf(peerId)
    if (!peer) throw Object.assign(new Error(msg`没有这台设备`), { status: 404 })
    const { conn, opts } = await session(peer, key)
    const { result: theirs } = await rpc(conn, 'item', { key, kinds: [...opts.kinds] })
    const mine = await items.describe(key, opts)
    const out = { key, label: mine?.label || theirs?.label || '', kind: kindOfKey(key), mine: mine && { at: mine.at }, theirs: theirs && { at: theirs.at }, ...abilities(key, mine, theirs), parts: [] }
    if (!mine || !theirs || !out.canMerge) return out
    const kind = docKindOf(key)
    const hurt = [...(await hurtOf(mine, (await loadBase(peer.id))[key])), ...(theirs.hurt ?? [])]
    const base = baseWithoutSaves(key, hurtBase(key, await basePartsOf(peer.id, key, opts), hurt, mine.docRel, []))
    const m = partsOf(await items.readDoc(key, opts), kind, withoutSaves(key, hashesOf(mine.files)))
    const t = partsOf(theirs.doc, kind, withoutSaves(key, hashesOf(theirs.files)))
    out.parts = conflictDetail({ base, mine: m, theirs: t, kind }).map(part => ({ ...part, name: partName(part.path, key, m.get(part.key) ?? t.get(part.key)) }))
    return out
  }

  /** What can be done with a conflict of this key. */
  function abilities(key, mine = true, theirs = true) {
    const { type } = parseKey(key)
    const both = Boolean(mine && theirs)
    const hasDoc = !['draft', 'plib', 'look', 'ui'].includes(type)
    // The global scripts and plugins are one document of this device's (a plugin's scripts go by its id): no second one.
    return { canMerge: both && hasDoc, canCopy: both && !['settings', 'ui', 'frame', 'globals'].includes(type) && (hasDoc || type === 'draft') }
  }

  /** A part's path in words a player knows; `value` names an element by its own name or comment. */
  function partName(pathOf, key, value) {
    const fields = FIELD_NAMES()
    const names = pathOf.map((segment, i) => {
      if (segment.startsWith('f:')) return msg`文件 ${segment.slice(2).split('/').slice(2).join('/') || segment.slice(2)}`
      if (segment.startsWith('e:')) {
        const named = i === pathOf.length - 1 && value && typeof value === 'object' ? value.comment || value.name || value.scriptName || value.title : ''
        return named ? `「${String(named).slice(0, 40)}」` : `#${segment.slice(2)}`
      }
      if (segment.startsWith('s:')) return segment.slice(2)
      return fields[segment.slice(2)] ?? segment.slice(2)
    })
    if (key.startsWith('chat:') && pathOf[0] === 'k:nodes') return msg`一条消息`
    return names.join(' · ')
  }

  /**
   * 更新替换 / 合并 / 另存一份 for one conflict. action 'replace' (side: whose version stays), 'merge' (side: whose wins
   * where both changed, unless `picks` says), 'copy' (the other side's saved as a new item, this side's kept in place).
   */
  async function resolve(peerId, { key, action, side = 'newer', picks = {} }) {
    return oneAtATime(async () => {
      await loadDevice()
      const peer = await peerOf(peerId)
      if (!peer) throw Object.assign(new Error(msg`没有这台设备`), { status: 404 })
      if (!validKey(key)) throw Object.assign(new Error('bad key'), { status: 400 })
      const pending = await loadPending(peer.id)
      const { conn, opts, theirs } = await session(peer, key)
      let batch = null
      const batchOf = () => (batch ??= applier.begin({ peer: { id: peer.id, name: peer.name } }))
      const mine = await items.describe(key, opts)
      const pick = side === 'newer' ? ((mine?.at ?? 0) >= (theirs?.at ?? 0) ? 'mine' : 'theirs') : side === 'theirs' ? 'theirs' : 'mine'
      let done
      // Marked malicious on the side that gives way: the version that stays is not let out of it (keepLock).
      const lock = action === 'replace' && key.startsWith('card:') && mine && theirs ? await lockOf(conn, key, pick === 'mine' ? 'theirs' : 'mine', opts) : null
      if (action === 'replace') {
        if (pick === 'mine') {
          if (mine) done = await pushItem(conn, peer, key, { opts, expectRemote: theirs?.fp ?? null, local: mine })
          else {
            const { result } = await rpc(conn, 'commit', { key, expect: theirs?.fp ?? null, delete: true, batch: conn.batch, kinds: [...opts.kinds] })
            if (!result.ok) throw new Error(msg`那边刚改过，再试一次`)
            await setBase(peer.id, { [key]: null })
          }
        } else done = await pullItem(conn, peer, key, { opts, expectLocal: mine?.fp ?? null, batchOf, label: theirs?.label, mayDelete: !theirs })
        if (lock) await keepLock(parseKey(key).id, lock)
      } else if (action === 'merge') {
        if (!abilities(key, mine, theirs).canMerge) throw Object.assign(new Error(msg`这一项不能合并`), { status: 400 })
        done = await mergeItem(conn, peer, key, { opts, primary: pick, picks, batchOf })
      } else if (action === 'copy') {
        if (!abilities(key, mine, theirs).canCopy) throw Object.assign(new Error(msg`这一项不能另存一份`), { status: 400 })
        done = await copyItem(conn, peer, key, { opts, mine, theirs, batchOf })
      } else throw Object.assign(new Error('bad action'), { status: 400 })
      pending.conflicts = pending.conflicts.filter(one => one.key !== key)
      await savePending(peer.id)
      await items.flush().catch(() => {})
      emit({ type: 'sync', what: 'resolved', peer: peer.id, pending: await totalPending() })
      return { ok: true, done, batch: batch?.id ?? null }
    })
  }

  async function lockOf(conn, key, side, opts) {
    const card = side === 'mine' ? await items.readDoc(key, opts) : (await rpc(conn, 'item', { key, kinds: [...opts.kinds] })).result?.doc
    return card?.scriptsLock ?? null
  }
  /** The card's scripts off and held off here; a change of this side's, so the next run takes it to the other. */
  async function keepLock(cardId, reason) {
    const card = await store.getCard(cardId)
    if (!card.scriptsLock) await store.saveCard({ ...card, scriptsOff: true, scriptsLock: reason })
  }

  /** 另存一份: theirs as a new item here (and there), mine stays in place on both. */
  async function copyItem(conn, peer, key, { opts, mine, theirs, batchOf }) {
    const { type, id } = parseKey(key)
    if (['file', 'providers'].includes(type)) return mergeItem(conn, peer, key, { opts, primary: 'mine', picks: {}, batchOf, copyElements: true })
    const { result: item } = await rpc(conn, 'item', { key, kinds: [...opts.kinds] })
    if (!item) throw new Error(msg`那边已经删掉了`)
    if (item.fp === mine.fp) return { copied: null }
    // The same id when pressed again after a dropped connection: one copy, not two.
    // A built-in preset's 快照 keeps the start of its id, which says what it copies (web/shared/basic.js builtinBase).
    const fresh = `${type === 'preset' && isBuiltinCopy(id) ? `${builtinBase(id)}-` : ''}${sha(`${key}|${item.fp}`).slice(0, 16)}`
    const newKey = `${type}:${fresh}`
    const move = rel => (type === 'card' ? rel.replace(`cards/${id}/`, `cards/${fresh}/`)
      : type === 'chat' ? rel.replace(`media/${id}/`, `media/${fresh}/`).replace(`guides/${id}.json`, `guides/${fresh}.json`)
        : type === 'preset' ? rel.replace(`preset-scripts/${id}.json`, `preset-scripts/${fresh}.json`)
          : type === 'draft' ? rel.replace(`forge/${id}`, `forge/${fresh}`) : rel)
    const suffix = text => msg`${text}（来自 ${peer.name}）`
    let doc = item.doc
    if (doc && typeof doc === 'object') {
      doc = { ...doc, id: fresh }
      if (type === 'chat') doc.title = suffix(doc.title || msg`对话`)
      else if (typeof doc.name === 'string') doc.name = suffix(doc.name)
    }
    const source = await fetchFiles(conn, key, item.files, opts.kinds, null)
    const files = Object.fromEntries(Object.entries(item.files).map(([rel, info]) => [move(rel), info.hash]))
    if (type === 'chat') {
      const rel = `guides/${id}.json`
      if (item.files[rel]) {
        const { file } = await source(item.files[rel].hash)
        const session = JSON.parse(await readFile(file, 'utf8'))
        files[move(rel)] = await stageJson(guideFor(fresh, session))
      }
    }
    await noteOrigin(newKey, item.origin)
    const made = (await items.describe(newKey, opts)) ? { ok: true } : await busyWrite(() => applier.applyItem(batchOf(), newKey, { doc, files }, { source, opts, expect: null, label: doc?.name ?? doc?.title ?? '', note: 'copy' }))
    if (!made.ok) throw new Error(msg`另存失败`)
    // This side's version in place on the other device, and the copy there too.
    await pushItem(conn, peer, key, { opts, expectRemote: theirs.fp, local: mine })
    const copy = await items.describe(newKey, opts)
    try {
      await pushItem(conn, peer, newKey, { opts, expectRemote: null, local: copy })
    } catch (error) {
      // Only the cards ticked there are synced there: the copy stays here.
      if (error.code !== 'scope') throw error
    }
    return { copied: newKey }
  }

  /** 全部用较新的 / 全部合并: every conflict of a partner the same way (a merge that needs picks takes the newer side's). */
  async function resolveAll(peerId, how) {
    const pending = await loadPending(peerId)
    const results = []
    for (const conflict of [...pending.conflicts]) {
      // The bulk fallback to "newer" must never silently discard one book.
      if (conflict.memoryOverflow) continue
      const action = how === 'merge' && abilities(conflict.key, conflict.mine, conflict.theirs).canMerge ? 'merge' : 'replace'
      try {
        await resolve(peerId, { key: conflict.key, action, side: 'newer' })
        results.push({ key: conflict.key, ok: true })
      } catch (error) {
        results.push({ key: conflict.key, ok: false, message: error.message })
      }
    }
    return results
  }

  /** The deletions a sync held: done (apply) or undone here and there (the items come back on the next sync). */
  async function confirmDeletes(peerId, apply) {
    const peer = await peerOf(peerId)
    if (!peer) throw Object.assign(new Error(msg`没有这台设备`), { status: 404 })
    const pending = await loadPending(peerId)
    const keys = pending.deletes?.keys ?? []
    pending.deletes = null
    await savePending(peerId)
    if (apply) {
      peer.allowDeletes = keys
      await savePeers()
    } else {
      // Forget the base of each: the side that still has it gives it back to the other.
      await setBase(peerId, Object.fromEntries(keys.map(key => [key, null])))
      try {
        const conn = await connect(peer)
        await rpc(conn, 'base', { entries: Object.fromEntries(keys.map(key => [key, null])), kinds: [...kindsOf(peer)] })
      } catch {}
    }
    return syncWith(peerId, { reason: 'deletes' })
  }

  /** 同一张卡: link (the other side's card becomes this one: chats move to it, this copy goes) or keep both. */
  async function decideSame(peerId, { local: localKey, remote: remoteKey, link }) {
    const peer = await peerOf(peerId)
    if (!peer) throw Object.assign(new Error(msg`没有这台设备`), { status: 404 })
    const pending = await loadPending(peerId)
    const pair = pending.same.find(one => one.local === localKey && one.remote === remoteKey)
    if (!pair) throw Object.assign(new Error(msg`这一项已经处理过了`), { status: 404 })
    const decided = () => {
      pending.same = pending.same.filter(one => one !== pair)
    }
    if (!link) {
      decided()
      pending.sameKept.push({ local: localKey, remote: remoteKey })
      await savePending(peerId)
      return syncWith(peerId, { reason: 'same' })
    }
    await oneAtATime(async () => {
      const opts = { kinds: kindsOf(peer) }
      const conn = await connect(peer)
      conn.batch = newBatchId()
      let batch = null
      const batchOf = () => (batch ??= applier.begin({ peer: { id: peer.id, name: peer.name } }))
      await pullItem(conn, peer, remoteKey, { opts, expectLocal: null, batchOf })
      const from = parseKey(localKey).id
      const to = parseKey(remoteKey).id
      for (const head of await store.chatHeads('', () => null).catch(() => [])) {
        if (head.cardId !== from) continue
        await busyWrite(() => store.withChat(head.id, async () => {
          const chat = await store.getChat(head.id)
          chat.cardId = to
          await store.saveChat(chat, { keepTime: true })
        }))
      }
      const here = await items.describe(localKey, opts)
      await busyWrite(() => applier.applyItem(batchOf(), localKey, null, { source: null, opts, expect: here?.fp ?? null, label: here?.label ?? '', note: 'same' }))
      // Only once it is done: with the other device out of reach, the question stays.
      decided()
      await savePending(peerId)
    })
    return syncWith(peerId, { reason: 'same' })
  }

  // ─── Automatic sync ──────────────────────────────────────────────

  let quietTimer = null
  let pollTimer = null
  let scanTimer = null
  let startTimer = null
  let lastDigest = null
  let stopped = false

  async function autoPeers() {
    return (await loadPeers()).filter(peer => peer.auto !== false && peer.serves && peer.port)
  }
  // Run by timers, where nobody catches: the pairings not read is said in the window, and must not end the app.
  async function syncAll(reason) {
    if (stopped) return
    try {
      for (const peer of await autoPeers()) await syncWith(peer.id, { reason }).catch(() => {})
      lastDigest = await digest().catch(() => null)
    } catch (error) {
      inTrouble(error)
    }
  }
  async function digest() {
    const kinds = new Set((await loadPeers()).flatMap(peer => [...kindsOf(peer)]))
    if (!kinds.size) return null
    const { items: list } = await items.list({ kinds })
    return sha([...list.values()].map(item => `${item.key}=${item.fp}`).sort().join('\n'))
  }
  function soon() {
    clearTimeout(quietTimer)
    quietTimer = setTimeout(() => syncAll('change'), QUIET_MS)
    quietTimer.unref?.()
  }
  function armTimers() {
    if (!timers || stopped) return
    startTimer = setTimeout(() => syncAll('start'), START_MS)
    startTimer.unref?.()
    pollTimer = setInterval(() => syncAll('poll'), POLL_MS)
    pollTimer.unref?.()
    scanTimer = setInterval(async () => {
      if (!(await autoPeers().catch(() => [])).length) return
      const now = await digest().catch(() => null)
      if (now && lastDigest && now !== lastDigest) soon()
      if (now && !lastDigest) lastDigest = now
    }, SCAN_MS)
    scanTimer.unref?.()
  }
  store.onChange(() => {
    if (writing || stopped) return
    autoPeers().then(list => {
      if (list.length) soon()
    }, () => {})
  })

  async function totalPending() {
    let total = 0
    for (const peer of await loadPeers()) total += pendingCount(await loadPending(peer.id))
    return total
  }

  // ─── What the page asks ───────────────────────────────────────────

  async function view() {
    let list = []
    try {
      await loadDevice()
      list = await loadPeers()
      // Tried again each time the window asks: the disk may have room by now.
      if (trouble) {
        await saveDevice()
        trouble = null
      }
    } catch (error) {
      inTrouble(error)
    }
    const out = []
    for (const peer of list) {
      const pending = await loadPending(peer.id)
      out.push({
        id: peer.id, name: peer.name, address: peer.serves && peer.port ? addressOf({ host: peer.host, port: peer.port }) : '', serves: Boolean(peer.serves && peer.port),
        include: [...kindsOf(peer)], cards: peer.cards ?? null, auto: peer.auto !== false, lastSync: peer.lastSync ?? null, lastSeen: peer.lastSeen ?? null, lastError: peer.lastError ?? null, problems: peer.problems ?? [],
        syncing: Boolean(state.get(peer.id)?.syncing), waitingThere: peer.waiting ?? 0,
        conflicts: pending.conflicts.map(one => ({ ...one, ...abilities(one.key, one.mine, one.theirs), ...(one.memoryOverflow ? { canMerge: false } : {}) })), deletes: pending.deletes, same: pending.same,
      })
    }
    return {
      device: {
        id: device?.id ?? '', name: device?.name ?? '', serve: device?.serve === true, canServe, port: server?.address()?.port ?? null,
        // Where the others reach it: the Wi-Fi, wired and Tailscale addresses first.
        addresses: server ? lanAddresses().addresses.filter(one => one.primary).map(one => addressOf({ host: one.host, port: server.address().port })) : [],
      },
      pairing: pairingOpen() ? { code: pairing.code, expiresAt: new Date(pairing.expires).toISOString() } : null,
      trouble: trouble ? msg`多端同步现在用不了：同步自己的文件夹（数据目录里的 sync）读写不了（${trouble.code ?? trouble.message}）。看看磁盘是不是满了，或者那个文件夹能不能写` : null,
      peers: out,
      kinds: KINDS,
      defaultKinds: DEFAULT_KINDS,
      pending: out.reduce((sum, peer) => sum + peer.conflicts.length + (peer.deletes ? 1 : 0) + peer.same.length, 0),
    }
  }

  async function setDevice({ name, serve }) {
    await loadDevice()
    if (typeof name === 'string' && name.trim()) device.name = name.trim().slice(0, 40)
    if (typeof serve === 'boolean') {
      if (serve && !canServe) throw Object.assign(new Error(msg`这台设备不能让别的设备连过来，请从电脑上发起配对`), { status: 400 })
      device.serve = serve
    }
    await saveDevice()
    if (device.serve) await startServer()
    else await stopServer()
    return view()
  }

  /** 在局域网里找: who answers, paired ones marked. */
  async function find() {
    await loadDevice()
    const list = await loadPeers()
    const found = await discover({ port: discoveryPort, ...(discoveryTargets ? { targets: discoveryTargets } : {}) })
    return found.filter(one => one.deviceId !== device.id).map(one => ({ ...one, paired: list.some(peer => peer.id === one.deviceId) }))
  }

  // Local API metadata only. Nothing here is sent to the other device.
  function pairError(stage, reason, status, message, retryable = false) {
    return Object.assign(new Error(message), { status, syncFailure: { stage, reason, retryable } })
  }

  function connectionFailure(stage, error) {
    if (stage === 'start' && error?.status === 403) return pairError(stage, 'closed', 409, msg`那边没有在等配对：先在那边点「添加设备」拿到配对码`)
    if (stage === 'start' && error?.status === 409 && error.message === 'busy') return pairError(stage, 'busy', 409, msg`对方正在处理另一台设备的配对。请稍后重新打开「添加设备」。`, true)
    if (error?.status) return pairError(stage, 'http', 502, msg`对方返回了非预期的 HTTP 状态。请核对同步地址和端口。`)
    if (error?.code === 'ETIMEDOUT') return pairError(stage, 'timeout', 502, msg`连接超时。请确认两台设备在同一局域网，再核对同步地址。`, true)
    if (error?.code === 'ECONNREFUSED') return pairError(stage, 'refused', 502, msg`对方拒绝连接。请确认电脑已开启同步，并核对同步端口。`, true)
    if (error instanceof SyntaxError) return pairError(stage, 'invalid-response', 502, msg`收到了其他服务的回应。请填写同步端口，不是酒馆网页端口。`)
    return pairError(stage, 'unreachable', 502, stage === 'start' ? msg`开始配对时连接中断。请在对方重新打开「添加设备」。` : msg`连不上这个地址：看看地址对不对、那边是不是开着「让别的设备连过来同步」`, true)
  }

  const burned = new Map() // a code used here → when
  /** Pair with the device at host:port, with the code its screen shows. */
  async function pair({ host, port, code }) {
    await loadDevice()
    const address = { host: String(host ?? '').trim().replace(/^\[|\]$/g, ''), port: Number(port) }
    if (!address.host || !Number.isInteger(address.port) || address.port <= 0 || address.port > 65535) throw pairError('input', 'address', 400, msg`地址不对，要写成 192.168.1.20:8797 这样`)
    if (!/^\d{6}$/.test(String(code ?? '').trim())) throw pairError('input', 'code', 400, msg`配对码是 6 位数字`)
    let who
    try {
      who = await hello(address)
    } catch (error) {
      throw connectionFailure('hello', error)
    }
    if (!who || typeof who !== 'object' || Array.isArray(who)) throw connectionFailure('hello', new SyntaxError())
    if (who.app !== 'cicatavern-sync') throw pairError('hello', 'wrong-service', 502, msg`那个地址上不是 CicaTavern 的同步端口`)
    if (who.proto !== PROTO) throw pairError('hello', 'version', 409, msg`那边的 CicaTavern 版本和这台不一样，先把两台都更新到最新版`)
    if (who.deviceId === device.id) throw pairError('hello', 'self', 400, msg`这是这台设备自己`)
    if (!who.pairing) throw pairError('hello', 'closed', 409, msg`那边没有在等配对：先在那边点「添加设备」拿到配对码`)
    // A code used here once may be partly known to whoever answered: never typed into another try.
    const pin = String(code).trim()
    for (const [one, at] of burned) if (Date.now() - at > BURNED_MS) burned.delete(one)
    if (burned.has(pin)) throw pairError('start', 'used', 409, msg`这个配对码已经作废了：在那边重新点「添加设备」，用新的配对码`)
    const mine = newKeyPair()
    const myPort = device.serve && server ? server.address().port : 0
    let started
    try {
      started = await postJson(address, '/sync/v1/pair/start', { proto: PROTO, deviceId: device.id, name: device.name, pub: mine.pub, port: myPort })
      if (!started || !started.pairId || !isDeviceId(started.deviceId) || typeof started.pub !== 'string') throw new SyntaxError()
    } catch (error) {
      throw connectionFailure('start', error)
    }
    burned.set(pin, Date.now())
    let secret
    try {
      const { pairId } = started
      if (!isDeviceId(started.deviceId)) throw new Error('bad answer')
      secret = pairSecret(mine.privateKey, started.pub, pairId)
      const transcript = [device.id, started.deviceId, mine.pub, started.pub, pairId].join('|')
      for (let index = 0; index < CODE_DIGITS; index++) {
        const nonce = newNonce()
        const { seal } = await postJson(address, '/sync/v1/pair/seal', { pairId, index, seal: digitSeal(nonce, 'client', index, pin[index], transcript) })
        const { nonce: theirs } = await postJson(address, '/sync/v1/pair/open', { pairId, index, nonce })
        if (!isNonce(theirs) || !sameProof(seal, digitSeal(theirs, 'hub', index, pin[index], transcript))) throw new Error('wrong code')
      }
      const finished = await postJson(address, '/sync/v1/pair/finish', { pairId, proof: pairProof(secret, 'client', transcript) })
      if (!sameProof(finished.proof, pairProof(secret, 'hub', transcript))) throw new Error('wrong answer')
    } catch {
      throw pairError('confirm', 'unconfirmed', 403, msg`没配对上：配对码不对，或者中途断了。为了安全，这个配对码已经作废，在那边重新点「添加设备」，用新的配对码`)
    }
    const list = await loadPeers()
    const peer = { id: started.deviceId, name: started.name || who.name || msg`新设备`, key: pairKey(secret), host: address.host, port: address.port, serves: true, include: [...DEFAULT_KINDS], cards: null, auto: true, pairedAt: new Date().toISOString() }
    peers = [...list.filter(one => one.id !== peer.id), peer]
    await savePeers()
    await forgetPeer(peer.id)
    notifyPeers('paired', peer)
    return { id: peer.id, name: peer.name }
  }

  async function updatePeer(id, patch) {
    const peer = await peerOf(id)
    if (!peer) throw Object.assign(new Error(msg`没有这台设备`), { status: 404 })
    if (Array.isArray(patch.include)) {
      const next = [...cleanKinds(patch.include)]
      if (!sameSet(next, [...kindsOf(peer)])) {
        // Kinds no longer ticked leave the base: ticked again later, they are compared as new.
        const kept = cleanKinds(next)
        await setBase(id, Object.fromEntries(Object.keys(await loadBase(id)).filter(key => !kept.has(kindOfKey(key))).map(key => [key, null])))
      }
      peer.include = next
    }
    if (Array.isArray(patch.cards)) {
      // Cards no longer ticked, and their chats, leave the base at once: they may be deleted here before the next sync.
      const scope = new Set(patch.cards.map(String))
      const gone = {}
      for (const key of Object.keys(await loadBase(id))) {
        if (/^(card|chat):/.test(key) && !items.inScope(scope, key, key.startsWith('chat:') ? await items.describe(key, { kinds: kindsOf(peer) }).catch(() => null) : null)) gone[key] = null
      }
      await setBase(id, gone)
    }
    if (patch.cards === null || Array.isArray(patch.cards)) peer.cards = patch.cards ? patch.cards.map(String).filter(one => /^[\w-]{1,64}$/.test(one)).slice(0, 500) : null
    if (typeof patch.auto === 'boolean') peer.auto = patch.auto
    await savePeers()
    notifyPeers('peer-options', peer)
    return view()
  }

  async function unpair(id) {
    const peer = await peerOf(id)
    if (!peer) return view()
    if (peer.serves && peer.port) {
      try {
        const conn = await connect(peer)
        await rpc(conn, 'unpair', {}, undefined, { timeout: 3000 })
      } catch {}
    }
    peers = (await loadPeers()).filter(one => one.id !== id)
    await savePeers()
    await forgetPeer(id)
    notifyPeers('unpaired', peer)
    return view()
  }

  /** A chat being opened: what the partners have newer of it first, waiting at most 1.5 s. → { updated } */
  async function chatOpened(chatId) {
    if (!/^[\w-]{1,64}$/.test(String(chatId))) return { updated: false }
    const list = (await loadPeers()).filter(peer => opensChats(peer) && !cooling(peer.id))
    if (!list.length) return { updated: false }
    let updated = false
    // Keep the same pre-read barrier for a reachable device. Share duplicate
    // reads, and never build up more probes behind an unresponsive connection.
    const checks = []
    for (const peer of list) {
      const key = `${peer.id}:${chatId}`
      if (state.get(peer.id)?.slowOpen) continue
      let pending = opening.get(key)
      if (!pending) {
        pending = syncWith(peer.id, { only: [`chat:${chatId}`], reason: 'open' })
          .catch(() => null).finally(() => opening.delete(key))
        opening.set(key, pending)
      }
      checks.push(pending.then(done => { if (done?.pulled || done?.merged) updated = true }))
    }
    if (!checks.length) return { updated: false }
    let timer
    const limit = new Promise(resolve => {
      timer = setTimeout(() => {
        for (const peer of list) {
          const current = state.get(peer.id)
          if (current?.connecting) current.slowOpen = true
        }
        resolve()
      }, openWait)
    })
    try {
      await Promise.race([Promise.all(checks), limit])
      return { updated }
    } finally {
      clearTimeout(timer)
    }
  }

  async function history() {
    const list = await applier.batches()
    return list.slice(0, 50).map(batch => ({ id: batch.id, at: batch.at, peer: batch.peer, what: batch.what, of: batch.of, undone: batch.undone ?? null, items: batch.items.map(({ key, kind, label, existed, deleted, note }) => ({ key, kind, label, existed, deleted, note })) }))
  }
  async function undo(batchId) {
    const done = await oneAtATime(() => busyWrite(() => applier.undo(batchId)))
    soon()
    return { batch: done.id, busy: done.notes.filter(note => note.busy).map(note => note.key), changed: done.notes.filter(note => note.changed).map(note => note.key) }
  }
  async function restore(batchId, key) {
    const done = await oneAtATime(() => busyWrite(() => applier.undo(batchId, { keys: [key] })))
    soon()
    return { batch: done.id }
  }

  return {
    async start(port) {
      mainPort = port
      stopped = false
      // The app starts whatever is wrong here; the 多端同步 window and the error log say what.
      try {
        await loadDevice()
        await loadPeers()
        tidy()
        if (device.serve) await startServer().catch(() => {})
      } catch (error) {
        inTrouble(error)
      }
      armTimers()
    },
    async stop() {
      stopped = true
      clearTimeout(quietTimer)
      clearTimeout(startTimer)
      clearInterval(pollTimer)
      clearInterval(scanTimer)
      await stopServer()
      await items.flush().catch(() => {})
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    view, setDevice, openPairing, closePairing, find, pair, updatePeer, unpair,
    syncNow: id => syncWith(id, { reason: 'manual' }),
    syncAll, conflictView, resolve, resolveAll, confirmDeletes, decideSame, chatOpened,
    history, undo, restore, trash: () => applier.trash(), totalPending,
    busy: () => Boolean(queued || incoming || writing || (pairingOpen() && pairing.session?.begun)),
    serverPort: () => server?.address()?.port ?? null,
  }
}
