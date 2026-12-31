// @ts-check
// One service lifetime = one immutable display snapshot. Only coldStart chooses different resources.
import { randomBytes } from 'node:crypto'
import { claim, contentStorage } from './storage.mjs'
import { contentSource } from './source.mjs'
import { emptyContent, selectTarget } from './format.mjs'

const hour = 3600000
const message = error => {
  if (error.code === 'ENOSPC') return '空间不足，请清理后重试'
  if (error.code === 'ABORT_ERR' || error.name === 'AbortError') return '下载已取消或超时'
  if (error.code === 'ENOENT') return '本地小修复文件缺失'
  if (!error.code && error.message && /^[\u4e00-\u9fff]/.test(error.message)) return error.message
  return '小修复暂时无法使用，请检查网络和本地存储'
}
const validTime = (feed, now) => {
  const ttl = Date.parse(feed.index.expiresAt) - now
  return ttl > 0 && ttl <= 31 * 24 * hour
}

export async function openContent(config) {
  const { now = Date.now, permit = async () => true, busy = () => false } = config
  const disk = contentStorage(config)
  const source = contentSource(config)
  const release = await claim(disk.dir, config.mobile)
  const bootId = randomBytes(16).toString('hex')
  let state, running = null, snapshot = { content: emptyContent() }
  let ready = false, closing = false, controller = null
  /** @type {Promise<unknown>} */
  let queue = Promise.resolve()
  let closed
  const latest = () => state.latest ? disk.proof(state.latest) : null
  const revoked = entry => entry && latest()?.index.revoked.includes(entry.sha256)
  const version = entry => disk.describe(entry)?.revision ?? 0
  const remember = (event, entry) => {
    state.history = [{ at: now(), event, revision: version(entry) }, ...state.history].slice(0, 12)
  }
  function pause(entry) {
    if (entry && !state.paused.includes(entry.sha256)) state.paused.push(entry.sha256)
  }
  function discardRevoked() {
    if (revoked(state.pending)) state.pending = null
    if (revoked(state.previous)) state.previous = null
  }
  function rollback() {
    pause(state.current)
    remember('回退', state.current)
    state.current = state.previous
    state.previous = null
    state.pending = null
    state.rollback = false
  }

  async function coldStart() {
    state = await disk.restore()
    try {
      const preferences = await disk.preferences()
      if (preferences) {
        state.wifiOnly = preferences.wifiOnly
        if (!preferences.auto || !state.error) state.auto = preferences.auto
      }
    } catch {
      state.auto = false
      state.error = '无法读取小修复偏好，已暂停自动接收'
    }
    const feed = latest()
    discardRevoked()
    if (state.trial) {
      pause(state.trial)
      remember('启动失败', state.trial)
      state.error = '上次未完成启动，已回退并暂停该补丁'
      state.trial = null
    }
    if (config.safeMode || state.safe) {
      pause(state.current)
      state.current = state.previous = state.pending = null
      state.auto = state.rollback = state.safe = false
      remember('使用原版', null)
      await disk.setPreferences(state)
    }
    if (state.rollback || revoked(state.current)) rollback()
    const candidate = state.pending
    const selected = feed && selectTarget(feed.index, state.installation)
    if (candidate && selected?.sha256 === candidate.sha256 && !state.paused.includes(candidate.sha256) &&
        validTime(feed, now()) && (candidate.manual || (state.auto && await permit()))) {
      state.trial = candidate
      state.pending = null
      await disk.save(state)
      try {
        snapshot = await disk.load(candidate)
        running = candidate
        return
      } catch (error) {
        state.error = message(error)
        remember('加载失败', candidate)
        pause(candidate)
        state.trial = null
      }
    }
    while (state.current) {
      try {
        snapshot = await disk.load(state.current)
        running = state.current
        break
      } catch (error) {
        state.error = message(error)
        rollback()
      }
    }
    await disk.save(state)
  }

  function status() {
    const feed = latest()
    const selected = feed && selectTarget(feed.index, state.installation)
    return {
      baseId: config.baseId, channel: config.channel, sources: config.sources,
      revision: version(running), pending: version(state.pending), previous: version(state.previous),
      trial: Boolean(state.trial), rollback: Boolean(state.rollback || revoked(running)), safe: Boolean(state.safe),
      note: running?.note ?? '', history: state.history, auto: state.auto, wifiOnly: state.wifiOnly,
      paused: Boolean(selected && state.paused.includes(selected.sha256)), error: state.error,
      available: selected?.revision ?? 0, nextCheck: state.nextCheck, checkedAt: state.checkedAt ?? 0,
      expired: Boolean(state.pending && !validTime(feed, now())),
    }
  }

  async function confirm(id) {
    if (id !== bootId) throw new Error('启动标识已变化，请重新打开页面')
    if (ready) return
    if (state.trial) {
      state.previous = state.current
      state.current = state.trial
      state.trial = null
      remember('已启用', state.current)
      await disk.save(state)
    }
    ready = true
    await disk.collect(state).catch(() => { state.error = '旧补丁清理未完成' })
  }

  async function check(manual, wifi) {
    if (closing || !ready || busy() || state.rollback || state.safe) return
    if (!manual && (!state.auto || now() < state.nextCheck || !(await permit()))) return
    controller = new AbortController()
    const signal = controller.signal
    try {
      const feed = await source.latest(latest(), now, signal)
      const { index, receipt } = feed
      const selected = selectTarget(index, state.installation)
      state.latest = receipt
      state.checkedAt = now()
      state.error = ''
      discardRevoked()
      if (state.pending?.sha256 !== selected?.sha256) state.pending = null
      if (state.pending && selected) state.pending.receipt = receipt
      // Persist the high-water mark even if the package transfer fails or the device goes offline.
      await disk.save(state)
      if (revoked(state.current)) {
        remember('已撤回，下次启动回退', state.current)
      } else if (selected && selected.sha256 !== running?.sha256 && (manual || !state.paused.includes(selected.sha256))) {
        const connection = !manual && config.network ? await config.network() : null
        if (connection) wifi = connection.wifi
        const held = !manual && ((state.wifiOnly && wifi !== true) || connection?.metered || config.metered?.())
        if (held) {
          state.error = '等待 Wi-Fi，或手动下载'
        } else if (selected.revision > version(running)) {
          if (!state.pending) {
            if (busy() || signal.aborted || (!manual && !(await permit()))) return
            const bytes = await source.download(selected, signal)
            if (busy() || signal.aborted || (!manual && !(await permit()))) return
            await disk.stage(selected, bytes)
            const note = selected === index.target ? index.note : ''
            state.pending = { sha256: selected.sha256, receipt, manual, note }
            remember('已下载', state.pending)
          }
          if (manual) {
            state.pending.manual = true
            state.paused = state.paused.filter(id => id !== selected.sha256)
          }
        }
      }
      state.failures = 0
      state.nextCheck = now() + (!manual && state.wifiOnly && wifi !== true ? hour : 6 * hour) + Math.floor(Math.random() * 600000)
    } catch (error) {
      state.error = message(error)
      state.failures++
      state.nextCheck = now() + Math.min(6 * hour, 60000 * 2 ** Math.min(state.failures, 9))
    } finally {
      controller = null
      await disk.save(state)
    }
  }

  async function perform(action, body) {
    if (action === 'ready') await confirm(body.bootId)
    else if (action === 'safe') {
      state.safe = true
      state.auto = false
      await disk.setPreferences(state)
      state.pending = null
      await disk.save(state)
    } else {
      if ((!ready && action !== 'settings') || body.bootId !== bootId) throw new Error('请保留草稿并重新打开页面')
      if (action === 'check' || action === 'auto') await check(action === 'check', body.wifi)
      else {
        if (action === 'settings') {
          if (typeof body.auto === 'boolean') state.auto = body.auto
          if (typeof body.wifiOnly === 'boolean') state.wifiOnly = body.wifiOnly
          await disk.setPreferences(state)
          if (!state.auto && state.pending && !state.pending.manual) {
            pause(state.pending)
            state.pending = null
          }
        } else if (action === 'pause') {
          pause(state.pending)
          state.pending = null
        } else if (action === 'rollback' && state.current) {
          pause(state.pending)
          state.pending = null
          state.rollback = true
        } else throw new Error('当前无法执行这项操作')
        await disk.save(state)
      }
    }
    return status()
  }

  try {
    await coldStart()
    if (config.safeMode) await config.consumeRecovery?.()
  } catch (error) {
    await release()
    throw error
  }
  return {
    status,
    /** The parameters of this run (tune.mjs): what the 小修复 loaded at its start sets, nothing else till the next. */
    tune: () => ({ ...(snapshot.content.tune ?? {}) }),
    snapshot: () => ({
      bootId, key: config.baseId + ':' + (running?.sha256 ?? 'builtin'),
      gap: snapshot.content.layout['memory.story.rowGapPx'],
      text: snapshot.content.text, image: snapshot.png ? 'data:image/png;base64,' + snapshot.png.toString('base64') : null,
    }),
    run(action, body = {}) {
      if (closing) return Promise.reject(new Error('应用正在关闭'))
      if (['pause', 'safe', 'settings', 'rollback'].includes(action)) controller?.abort()
      const task = queue.then(async () => {
        const before = state
        state = structuredClone(before)
        try {
          return await perform(action, body)
        } catch (error) {
          state = await disk.restore().catch(() => before)
          throw new Error(message(error))
        }
      })
      queue = task.catch(() => {})
      return task
    },
    close() {
      closing = true
      controller?.abort()
      closed ??= queue.then(release)
      return closed
    },
  }
}
