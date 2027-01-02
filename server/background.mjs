// 插件的后台任务 (plans/91): a plugin's scripts that call CicaTavern.background.register({ id, title?, everyTurns?,
// idleMinutes?, run }) run here, on the server, so with no page open and the phone in another app. Only a plugin's (a
// card's or a preset's same code is not one: helper-scripts.mjs kindOf), only one that is on and has `background`. Nothing
// is asked of the player for it; what a task does is held to the plugin's abilities as its pages are, each time it does it.
//
// When: everyTurns, once a reply is saved whole and 边玩边整理 is done (http.mjs streamTurn); idleMinutes, that long after
// the last turn of any chat; or the player's 现在跑一次. Never in a turn: a task may wait for the network or a model for
// minutes, and no reply waits for it.
//
// Each run is a sandbox of its own, opened for it and closed after: what a task keeps goes into the plugin's storage. A
// plugin runs one task at a time, others wait; different plugins run side by side. QuickJS computes on the server's own
// thread, so a stretch of computing between two waits is cut off at STRETCH_MS.
//
// How far each task got is in background-tasks.json, this device's own (not in 多端同步 or a backup): for each plugin, chat
// and task its last POINTS points { turn, user, done }. `user` is the id of that turn's player message, so a point counts
// only on the branch it was made on (pointsOn): a story taken back and played on another way is read again from where the
// two part, and a reply generated again is not.
import { AsyncResource } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import { sandboxEngine } from './template.mjs'
import { browserBasics } from './sandbox-web.mjs'
import { backgroundFetch } from './background-fetch.mjs'
import { activePath } from './chats.mjs'
import { pluginPermissionOf } from './global-scripts.mjs'
import { scriptKind } from './helper-scripts.mjs'
import { msg } from './i18n.mjs'
import { refusal } from './plugin-api.mjs'
import { pluginsNow } from './plugins.mjs'
import { storyTurns } from './recap.mjs'
import { writeJson } from './store.mjs'
import { API_VERSION, hasMember } from '../web/shared/plugin-api.js'
import { pluginRunnable } from '../web/shared/plugin-state.js'

export const STRETCH_MS = 3000
export const RUN_MS = 10 * 60_000
const MINUTE_MS = 60_000
// How often a write waiting for a reply under way looks again.
const FREE_MS = 500
const MEMORY_LIMIT = 64 * 1024 * 1024
const TASKS_MOST = 20
const POINTS = 20
// A task's model calls, as a page's (web/frame-api.js), for each plugin: nobody sees a loop written wrong spend here.
const MODEL_AT_ONCE = 2
const MODEL_A_MINUTE = 10
const BODY_MAX = 2 * 1024 * 1024
const POST_CHARS = 100_000
const HOSTS_SHOWN = 20
const LAST_KEPT = 200

/** What each thing a task asks of the server needs of its plugin (the workshop's scan finds the same: plugin-needs-scan); one not here needs `background` alone. */
export const BACKGROUND_NEEDS = Object.freeze({
  'chat.info': 'system', 'chat.messages': 'history', 'chat.addVersion': 'messages',
  usage: 'system', archive: 'system', memory: 'system', recalled: 'system',
  'memory.add': 'memoryWrite', 'memory.update': 'memoryWrite', 'memory.remove': 'memoryWrite',
  'model.list': 'model', 'model.generate': 'model', fetch: 'net',
})

/** The sandbox's own side, before the plugin's code: serialised (toString), so it uses nothing from outside itself. */
function sandboxSide({ apiVersion, hasMember, most }) {
  const g = globalThis
  const later = g.__hostAsync
  const tasks = []
  const refused = (message, code) => Object.assign(new Error(message), { code })
  const ask = async (op, data) => {
    const { value, error, code } = JSON.parse(await later(op, JSON.stringify(data === undefined ? null : data)))
    if (error !== undefined) throw refused(error, code)
    return value
  }

  // Timers by the real clock (browserBasics' run at once).
  const timers = new Map()
  let lastTimer = 0
  g.setTimeout = (fn, ms, ...args) => {
    const id = ++lastTimer
    timers.set(id, fn)
    ask('wait', { ms: Number(ms) || 0 }).then(() => {
      if (!timers.delete(id)) return
      if (typeof fn === 'function') fn(...args)
    }, () => {})
    return id
  }
  g.clearTimeout = id => {
    timers.delete(id)
  }

  const nameOf = pair => String(pair[0]).toLowerCase()
  // As a page's fetch, but text only: refused or not connected throws, with error.code; an answer of any status does not.
  g.fetch = async (input, init) => {
    const { method, headers, body } = init || {}
    if (body !== undefined && body !== null && typeof body !== 'string') throw refused('后台任务的 fetch，body 只能是字符串', 'invalid')
    const pairs = Array.isArray(headers) ? headers.map(pair => [String(pair[0]), String(pair[1])]) : Object.entries(headers || {}).map(([name, value]) => [name, String(value)])
    if (typeof body === 'string' && !pairs.some(pair => nameOf(pair) === 'content-type')) pairs.push(['content-type', 'text/plain;charset=UTF-8'])
    const answer = await ask('fetch', { url: String(input), method, headers: pairs, body: typeof body === 'string' ? body : null })
    const valuesOf = name => answer.headers.filter(pair => nameOf(pair) === String(name).toLowerCase()).map(pair => pair[1])
    return {
      ok: answer.status >= 200 && answer.status < 300,
      status: answer.status,
      statusText: answer.statusText,
      url: answer.url,
      redirected: answer.redirected,
      headers: {
        get: name => (valuesOf(name).length ? valuesOf(name).join(', ') : null),
        has: name => valuesOf(name).length > 0,
        entries: () => answer.headers.map(pair => [nameOf(pair), pair[1]])[Symbol.iterator](),
      },
      text: async () => answer.body,
      json: async () => JSON.parse(answer.body),
    }
  }

  const whole = (value, max) => Number.isInteger(value) && value >= 1 && value <= max
  const register = options => {
    const { id, title, everyTurns, idleMinutes, run } = options && typeof options === 'object' ? options : {}
    if (typeof id !== 'string' || !/^[A-Za-z][\w-]{0,39}$/.test(id)) throw new TypeError('CicaTavern.background.register 的 id 要用英文字母开头，只含字母、数字、下划线和横线，最多 40 个字符')
    if (tasks.some(task => task.id === id)) throw new TypeError(`后台任务「${id}」登记了两次`)
    if (title !== undefined && (typeof title !== 'string' || title.length > 40)) throw new TypeError(`后台任务「${id}」的 title 要是 40 字以内的一段字`)
    if (everyTurns !== undefined && !whole(everyTurns, 1000)) throw new TypeError(`后台任务「${id}」的 everyTurns 要是 1 到 1000 的整数`)
    if (idleMinutes !== undefined && !whole(idleMinutes, 120)) throw new TypeError(`后台任务「${id}」的 idleMinutes 要是 1 到 120 的整数`)
    if (everyTurns === undefined && idleMinutes === undefined) throw new TypeError(`后台任务「${id}」要写 everyTurns 或 idleMinutes`)
    if (typeof run !== 'function') throw new TypeError(`后台任务「${id}」要写 run`)
    if (tasks.length >= most) throw new TypeError(`一个插件最多登记 ${most} 个后台任务`)
    tasks.push({ id, title: title || id, everyTurns: everyTurns || 0, idleMinutes: idleMinutes || 0, run })
  }

  // The members and their answers are a page's (web/compat.js), the text as it is written (onText) left out.
  const api = {
    has: name => hasMember(api, name),
    apiVersion,
    background: { register },
    plugin: {
      storage: {
        usage: () => ask('storage', { op: 'usage' }),
        read: ({ prefix, after, revision, scope } = {}) => ask('storage', { op: 'read', prefix, after, revision, scope }),
        write: (entries, revision, { scope } = {}) => ask('storage', { op: 'write', entries, revision, scope }),
        remove: (keys, revision, { scope } = {}) => ask('storage', { op: 'delete', keys, revision, scope }),
      },
      post: data => ask('post', { data: data === undefined ? null : data }),
    },
    chat: {
      info: () => ask('chat.info'),
      messages: ({ from, limit } = {}) => ask('chat.messages', { from, limit }),
      addVersion: (text, { nodeId } = {}) => ask('chat.addVersion', { text: String(text === undefined || text === null ? '' : text), nodeId }),
    },
    context: { usage: () => ask('usage'), archive: () => ask('archive') },
    memory: {
      list: options => ask('memory', { kind: options && typeof options.kind === 'string' ? options.kind : null, since: options && Number.isInteger(options.since) ? options.since : null }),
      recalled: () => ask('recalled'),
      add: entry => ask('memory.add', { entry }),
      update: (id, entry) => ask('memory.update', { id: String(id), entry }),
      remove: id => ask('memory.remove', { id: String(id) }),
    },
    model: {
      list: () => ask('model.list'),
      generate: async ({ prompt, system, context, model, maxTokens, queue } = {}) => {
        if (queue !== undefined && queue !== false) throw refused('queue: unsupported in background', 'unavailable')
        return ask('model.generate', { prompt, system, context, model, maxTokens })
      },
    },
  }
  for (const group of [api.background, api.plugin.storage, api.plugin, api.chat, api.context, api.memory, api.model, api]) Object.freeze(group)
  Object.defineProperty(g, 'CicaTavern', { value: api, enumerable: true })

  g.__listed = () => JSON.stringify(tasks.map(({ run, ...task }) => task))
  g.__run = (id, input) => {
    const { settings, ...ctx } = JSON.parse(input)
    ctx.getStorage = key => (Object.prototype.hasOwnProperty.call(settings, String(key)) ? settings[String(key)] : null)
    Promise.resolve().then(() => tasks.find(task => task.id === id).run(ctx)).then(
      () => { g.__answer = '{}' },
      error => { g.__answer = JSON.stringify({ error: String((error && error.message) || error).slice(0, 300), code: error && typeof error.code === 'string' ? error.code : undefined }) })
  }
}

// Exported for the tests that run it (plugin-api-contract, plugin-needs-scan).
export const PRELUDE = `;(${browserBasics})(); (${sandboxSide})({ apiVersion: ${API_VERSION}, hasMember: (${hasMember}), most: ${TASKS_MOST} })`

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 16)
// A task may be called `constructor`: only what is the object's own.
const ownOf = (map, key) => (isRecord(map) && Object.hasOwn(map, key) ? map[key] : undefined)
const madeIn = (map, key) => {
  if (!isRecord(ownOf(map, key))) map[key] = {}
  return map[key]
}

/** Which refusal it is, for the task's code (error.code). */
const codeOf = error => error?.apiCode ?? error?.storageCode ?? 'failed'

/** `ms` later, or at once with the reason `signal` is aborted for. */
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    timer.unref?.()
    signal?.addEventListener('abort', stop, { once: true })
  })
}

/**
 * Where a chat's story stands: its path as far as the latest reply (a message still waiting for its own is not a turn
 * yet). → { node: that reply's id, turn, users: the ids of the player's messages, in order } or null.
 */
export function placeOf(chat) {
  const all = activePath(chat)
  const at = all.findLastIndex(node => node.role === 'assistant')
  if (at < 0) return null
  const story = all.slice(0, at + 1)
  return { node: story[at].id, turn: storyTurns(story), users: story.filter(node => node.role === 'user').map(node => node.id) }
}
/** A task's points made on this branch, the furthest last (`user` null: the start of the story, which every branch has). */
const pointsOn = (points, users) => points
  .map(point => ({ point, at: point.user === null ? -1 : users.indexOf(point.user) }))
  .filter(({ point, at }) => point.user === null || at >= 0)
  .sort((a, b) => a.at - b.at)
  .map(({ point }) => point)

/**
 * Whether a task is due at `place` by its turns. One not seen on this branch yet counts from the turn before this one,
 * and that is a point of its own from then on (`noted`: the marks are to be saved now, or it would never be further than
 * one turn): a long story is not read through the moment a plugin is put in.
 */
export function dueByTurns(task, mark, place) {
  let from = pointsOn(mark.points, place.users).at(-1)
  const noted = !from
  if (noted) {
    from = { turn: Math.max(0, place.turn - 1), user: place.users.at(-2) ?? null, done: false }
    mark.points = [...mark.points, from].slice(-POINTS)
  }
  // Every reply: one generated again or gone on with is another text, so it counts too.
  return { due: task.everyTurns === 1 || place.turn - from.turn >= task.everyTurns, noted }
}

/**
 * A run begins: its point kept (one for each of the player's messages), not done yet. → the turn it was last done to on
 * this branch. By `turns` at a turn done before, that was another reply to it: it is to be done again, and so not counted.
 */
export function beginAt(mark, place, reason) {
  const user = place.users.at(-1) ?? null
  const before = mark.points.find(point => point.user === user)
  const point = { turn: place.turn, user, done: reason !== 'turns' && before?.done === true }
  mark.points = [...mark.points.filter(one => one !== before), point].slice(-POINTS)
  return pointsOn(mark.points, place.users).findLast(one => one.done)?.turn ?? 0
}

function evaluate(vm, code, options) {
  const result = vm.evalCode(code, options?.file, options?.type ? { type: options.type } : undefined)
  if (result.error) {
    const error = vm.dump(result.error)
    result.error.dispose()
    throw new Error(String(error?.message ?? error).slice(0, 300))
  }
  return result.value
}

/** A text the sandbox left under a global name, or null; none of its code runs. */
function textAt(vm, name) {
  const handle = vm.getProp(vm.global, name)
  const text = vm.typeof(handle) === 'string' ? vm.getString(handle) : null
  handle.dispose()
  return text
}

/**
 * The background tasks of one data folder's plugins.
 * @param host - what the app does for a task (http.mjs), each as for the plugin's own page:
 *   { plugin(id, need) → its record now (throws unless it is on and has `need`), busy(chatId) (a reply or a tidy under
 *   way), writing() (anything at all being written), api(chatId, body, { check }) (the frame-api route), read(chatId,
 *   ask), generate(chatId, ask, signal), storage(id, body), settings(id) → its localStorage as kept, tell(message) (to the
 *   open pages), proxy() → the app's proxy now }
 * @param onProblem - (plugin's name, task's id or null, message): the error log.
 * @param stretchMs, runMs, minuteMs, freeMs, net - tests replace them: the times, and backgroundFetch's lookups.
 */
export function createBackground(store, { host, onProblem = () => {}, stretchMs = STRETCH_MS, runMs = RUN_MS, minuteMs = MINUTE_MS, freeMs = FREE_MS, net = {} }) {
  // ─── A sandbox ───
  // Not closed yet, and how many were ever opened (tests).
  const boxes = new Set()
  let opened = 0
  const tooLong = () => refusal(500, msg`连续计算超过 ${stretchMs / 1000} 秒，被打断了：把活分成几段，中间 await 一下`, 'timeout')

  /** The sandbox's own work, `code` first, until it has none left to do: at most stretchMs. */
  function stretch({ vm, runtime }, code = null) {
    const until = Date.now() + stretchMs
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(until))
    try {
      if (code) evaluate(vm, code).dispose()
      for (;;) {
        // A few at a time: a loop that awaits nothing in particular never runs out of them.
        const jobs = runtime.executePendingJobs(100)
        if (jobs.error) {
          const error = vm.dump(jobs.error)
          jobs.error.dispose()
          throw new Error(String(error?.message ?? error).slice(0, 300))
        }
        if (!jobs.value) return
        if (Date.now() >= until) throw tooLong()
      }
    } catch (error) {
      throw Date.now() >= until ? tooLong() : error
    } finally {
      runtime.removeInterruptHandler()
    }
  }

  /** Runs the sandbox until `done()`, waiting for what it asked the server in between. → whether it came to that; false: it waits for nothing that will come. Throws why `signal` ended it. */
  async function settle(box, done, { code = null, signal = null } = {}) {
    for (;;) {
      if (signal?.aborted) throw signal.reason
      const begun = Date.now()
      stretch(box, code)
      code = null
      if (done()) return true
      if (!box.pending.size) return false
      const spent = Date.now() - begun
      await Promise.race(box.pending)
      // Past the event loop each time: refusals come at once, and a loop trying again on them would let nothing else run.
      await new Promise(resolve => setImmediate(resolve))
      // As long off as it was on: work cut into pieces leaves the server's thread to a reply being written.
      if (spent > 50) await pause(spent, signal)
    }
  }

  /** A script loaded in a sandbox of its own. What it asks of the server is answered by `box.ask` (none while it loads). */
  async function open(script) {
    const runtime = sandboxEngine().newRuntime()
    runtime.setMemoryLimit(MEMORY_LIMIT)
    runtime.setMaxStackSize(1024 * 1024)
    runtime.setModuleLoader(name => {
      throw new Error(msg`后台任务的脚本不能引用别的模块（${name}）`)
    })
    const vm = runtime.newContext()
    const box = { runtime, vm, pending: new Set(), closing: false, ask: () => { throw refusal(409, msg`这里还没有对话：放进后台任务的 run 里`, 'no-chat') } }
    boxes.add(box)
    opened += 1
    try {
      const later = vm.newFunction('__hostAsync', (opHandle, dataHandle) => {
        const op = vm.getString(opHandle)
        const data = JSON.parse(vm.getString(dataHandle))
        const deferred = vm.newPromise()
        const answered = Promise.resolve()
          .then(() => box.ask(op, data))
          .then(value => ({ value: value ?? null }), error => ({ error: String(error?.message ?? error).slice(0, 300), code: codeOf(error) }))
          .then(answer => {
            if (box.closing) return
            const text = vm.newString(JSON.stringify(answer))
            deferred.resolve(text)
            text.dispose()
          })
          // A sandbox out of memory cannot take the answer: its own next stretch says so.
          .catch(() => {})
          .finally(() => {
            deferred.dispose()
            box.pending.delete(answered)
          })
        box.pending.add(answered)
        return deferred.handle
      })
      vm.setProp(vm.global, '__hostAsync', later)
      later.dispose()
      evaluate(vm, PRELUDE).dispose()
      let loaded
      const until = Date.now() + stretchMs
      runtime.setInterruptHandler(shouldInterruptAfterDeadline(until))
      try {
        loaded = evaluate(vm, script.content, { file: `${script.name}.mjs`, type: 'module' })
      } catch (error) {
        throw Date.now() >= until ? tooLong() : error
      }
      // All it asks while it loads is refused at once: one still at it is trying again and again.
      const late = new AbortController()
      const timer = setTimeout(() => late.abort(tooLong()), stretchMs)
      try {
        const state = () => {
          const now = vm.getPromiseState(loaded)
          if (now.type === 'fulfilled' && !now.notAPromise) now.value.dispose()
          if (now.type !== 'rejected') return now.type
          const error = vm.dump(now.error)
          now.error.dispose()
          throw new Error(String(error?.message ?? error).slice(0, 300))
        }
        await settle(box, () => state() === 'fulfilled', { signal: late.signal })
      } finally {
        clearTimeout(timer)
        loaded.dispose()
      }
      return box
    } catch (error) {
      await close(box)
      throw error
    }
  }

  /** Closed once nothing of the server's is on its way into it (`ask` ends at once by then): QuickJS does not go with something of its own still held. */
  async function close(box) {
    box.closing = true
    await Promise.all(box.pending)
    boxes.delete(box)
    for (const one of [box.vm, box.runtime]) {
      try {
        one.dispose()
      } catch {
        // One that ran out of memory may not go cleanly.
      }
    }
  }

  // ─── Which tasks a plugin has ───
  const runs = plugin => pluginRunnable(plugin) && plugin.uses.includes('background')
  // Plugin id → { sign, read: a promise of { tasks: [{ id, title, everyTurns, idleMinutes, script }], problem } }: its
  // scripts are loaded once to say, and again when their code changes.
  const known = new Map()

  async function readTasks(plugin, scripts) {
    const tasks = []
    const problems = []
    for (const script of scripts) {
      try {
        const box = await open(script)
        let listed
        try {
          const handle = evaluate(box.vm, '__listed()')
          listed = JSON.parse(box.vm.getString(handle))
          handle.dispose()
        } finally {
          await close(box)
        }
        const twice = listed.find(task => tasks.some(one => one.id === task.id))
        if (twice) throw new Error(msg`后台任务「${twice.id}」登记了两次`)
        if (tasks.length + listed.length > TASKS_MOST) throw new Error(msg`一个插件最多登记 ${TASKS_MOST} 个后台任务`)
        tasks.push(...listed.map(task => ({ ...task, script })))
      } catch (error) {
        const said = msg`脚本「${script.name}」没有加载上：${error.message}`
        problems.push(said)
        onProblem(plugin.name, null, said)
      }
    }
    return { tasks, problem: problems.join('\n') }
  }

  const signOf = scripts => scripts.map(script => `${script.name}:${hash(script.content)}`).join('|')
  const scriptsOf = async plugin => (await store.getGlobalScriptTexts())
    .filter(script => script.plugin === plugin.id && typeof script.content === 'string' && scriptKind(script.name, script.content) === 'background')

  async function tasksOf(plugin) {
    const scripts = await scriptsOf(plugin)
    const sign = signOf(scripts)
    if (known.get(plugin.id)?.sign !== sign) known.set(plugin.id, { sign, read: readTasks(plugin, scripts) })
    return { sign, ...(await known.get(plugin.id).read) }
  }

  // ─── How far each got ───
  const file = path.join(store.dirs.root, 'background-tasks.json')
  // Plugin id → chat id → task id → { points, idle: the player's message its idle run was after, turn, at, ok, error (of
  // its last run) }. One that cannot be read is begun again: the tasks count from now, nothing of the player's is in it.
  let reading = null
  const readMarks = () => (reading ??= readFile(file, 'utf8').then(JSON.parse).then(value => (isRecord(value) ? value : {}), () => ({})))
  let saving = Promise.resolve()
  function saveMarks(marks) {
    saving = saving.then(() => writeJson(file, marks)).catch(error => onProblem(null, null, msg`后台任务的进度没有存上：${error.message}`))
    return saving
  }
  function markOf(marks, { pluginId, chatId, taskId }) {
    const mark = madeIn(madeIn(madeIn(marks, pluginId), chatId), taskId)
    if (!Array.isArray(mark.points)) mark.points = []
    return mark
  }

  // ─── What a task asks of the server ───
  const calls = new Map() // plugin id → { now, times }: its model calls

  async function generate(job, plugin, ask) {
    if (pluginPermissionOf(await store.getGlobalScripts(), plugin.id).generate !== 'allow') throw refusal(403, msg`玩家没有允许插件「${plugin.name}」调用模型`, 'not-allowed')
    const mine = calls.get(plugin.id) ?? { now: 0, times: [] }
    calls.set(plugin.id, mine)
    if (mine.now >= MODEL_AT_ONCE) throw refusal(429, msg`同时最多调用 ${MODEL_AT_ONCE} 次模型，等一次写完再试`, 'busy')
    mine.times = mine.times.filter(at => Date.now() - at < 60_000)
    if (mine.times.length >= MODEL_A_MINUTE) throw refusal(429, msg`一分钟最多调用 ${MODEL_A_MINUTE} 次模型`, 'too-many')
    mine.times.push(Date.now())
    mine.now += 1
    job.model += 1
    try {
      return await host.generate(job.chatId, { ...ask, plugin: plugin.id }, job.halt.signal)
    } finally {
      mine.now -= 1
    }
  }

  async function reach(job, plugin, ask) {
    if (Buffer.byteLength(ask.body ?? '') > BODY_MAX) throw refusal(413, msg`后台任务一次最多发出 ${BODY_MAX / 1024 / 1024} MB`, 'too-large')
    // What the player refused in 权限… is kept with the plugin's answers, by origin (shared/frame-permissions.js `relay`).
    const denied = Object.entries(pluginPermissionOf(await store.getGlobalScripts(), plugin.id).relay ?? {}).filter(([, answer]) => answer === 'deny').map(([origin]) => origin)
    const note = ok => {
      const { host: name } = new URL(ask.url)
      const row = job.hosts.find(one => one.host === name) ?? { host: name, ok: 0, failed: 0 }
      if (!job.hosts.includes(row) && job.hosts.length < HOSTS_SHOWN) job.hosts.push(row)
      row[ok ? 'ok' : 'failed'] += 1
    }
    try {
      const answer = await backgroundFetch(ask, { hosts: plugin.hosts, denied, proxy: host.proxy(), signal: job.halt.signal, ...net })
      note(true)
      return answer
    } catch (error) {
      // Not one that was never gone to.
      if (!['invalid', 'undeclared', 'not-allowed', 'stopped'].includes(error.code)) note(false)
      throw Object.assign(error, { apiCode: error.code })
    }
  }

  /**
   * A change to the chat, once no reply is being written in it, however long that takes: nobody is here to try again, and
   * the model's answer that goes in is paid for. Refused when the player is on another branch by then: what the task read
   * was not that one. `bodyOf()`: what to ask, made when its turn comes (one after another: the version one adds is the
   * reply the next is about). `made(value)`: heard before the next one is asked.
   */
  function change(job, bodyOf, made = () => {}) {
    const { signal } = job.halt
    const check = chat => {
      if (signal.aborted) throw signal.reason
      if (!activePath(chat).some(node => node.id === job.nodeId)) throw refusal(409, msg`剧情已经不在这个任务开始时的那条回复上了，没有改`, 'changed')
    }
    const next = job.changes.then(async () => {
      for (;;) {
        while (host.busy(job.chatId)) await pause(freeMs, signal)
        try {
          const { value } = await host.api(job.chatId, bodyOf(), { check })
          made(value)
          return value
        } catch (error) {
          // A turn began in between.
          if (error.apiCode !== 'busy') throw error
          await pause(freeMs, signal)
        }
      }
    })
    job.changes = next.catch(() => {})
    return next
  }

  async function answer(job, op, data) {
    if (op === 'wait') return pause(Math.min(Math.max(0, data.ms), runMs), job.halt.signal)
    const { pluginId, chatId } = job
    const plugin = await host.plugin(pluginId, BACKGROUND_NEEDS[op] ?? 'background')
    if (job.halt.signal.aborted) throw job.halt.signal.reason
    const asked = async what => (await host.api(chatId, { what, args: data, plugin: pluginId })).value
    switch (op) {
      case 'storage': return host.storage(pluginId, { ...data, chat: chatId })
      case 'post': {
        if (JSON.stringify(data.data).length > POST_CHARS) throw refusal(413, msg`一次最多发 ${POST_CHARS / 1000} KB 给自己的面板`, 'too-large')
        return host.tell({ type: 'plugin', plugin: pluginId, chatId, data: data.data })
      }
      case 'chat.info': return asked('info')
      case 'chat.messages': return asked('messages')
      case 'model.list': return asked('models')
      // Of the reply the task is about, unless it names another: never of one written since. The version made is that reply
      // from then on.
      case 'chat.addVersion': return change(job,
        () => ({ what: 'addVersion', plugin: pluginId, by: [`plugin:${pluginId}`], args: { text: data.text, nodeId: [undefined, job.began].includes(data.nodeId) ? job.nodeId : data.nodeId } }),
        value => { job.nodeId = value.nodeId })
      case 'memory.add':
      case 'memory.update':
      case 'memory.remove': return change(job, () => ({ what: 'memory', plugin: pluginId, args: { ...data, op: op.slice('memory.'.length) } }))
      case 'usage':
      case 'archive':
      case 'memory':
      case 'recalled': return host.read(chatId, { ...data, what: op })
      case 'model.generate': return generate(job, plugin, data)
      case 'fetch': return reach(job, plugin, data)
      default: throw refusal(400, 'Unknown request', 'invalid')
    }
  }

  // ─── Runs ───
  const keyOf = (pluginId, taskId, chatId) => `${pluginId}|${taskId}|${chatId}`
  // key → the run under way or waiting for its plugin's others: { pluginId, taskId, chatId, reason, halt, … }.
  const jobs = new Map()
  // Plugin id → its runs so far, one after another.
  const lines = new Map()
  // key → what the last run took: { ms, model: calls, hosts: [{ host, ok, failed }] }, in memory only.
  const last = new Map()

  /** A run lined up, unless that task is running or waiting in that chat. Each in the origin it was asked in (origin.mjs). */
  function enqueue(pluginId, taskId, chatId, reason) {
    const key = keyOf(pluginId, taskId, chatId)
    if (jobs.has(key)) return false
    const job = { key, pluginId, taskId, chatId, reason, halt: new AbortController(), sign: null, nodeId: null, began: null, user: null, begun: false, anew: false, changes: Promise.resolve(), model: 0, hosts: [] }
    jobs.set(key, job)
    const line = (lines.get(pluginId) ?? Promise.resolve())
      .then(() => {
        if (job.halt.signal.aborted) return
        job.begun = true
        return runJob(job)
      })
      .catch(error => onProblem(null, null, error.message))
      .finally(() => {
        if (jobs.get(key) === job) jobs.delete(key)
        if (lines.get(pluginId) === line) lines.delete(pluginId)
      })
    lines.set(pluginId, line)
    return true
  }

  async function runJob(job) {
    const { pluginId, taskId, chatId, reason, halt } = job
    const plugin = pluginsNow(await store.getGlobalScripts()).find(one => one.id === pluginId)
    if (!runs(plugin)) return
    const { tasks, sign } = await tasksOf(plugin)
    job.sign = sign
    const task = tasks.find(one => one.id === taskId)
    const chat = task && await store.getChat(chatId).catch(() => null)
    const place = chat && placeOf(chat)
    if (!place || halt.signal.aborted) return
    const marks = await readMarks()
    const mark = markOf(marks, job)
    const lastTurn = beginAt(mark, place, reason)
    const user = place.users.at(-1) ?? null
    if (reason === 'idle') mark.idle = user
    Object.assign(mark, { turn: place.turn, at: new Date().toISOString(), ok: false, error: '' })
    await saveMarks(marks)
    job.nodeId = job.began = place.node
    job.user = user

    const begun = Date.now()
    const timer = setTimeout(() => halt.abort(refusal(500, msg`超过 ${Math.round(runMs / 60_000)} 分钟没有做完，停下了`, 'timeout')), runMs)
    timer.unref?.()
    const halted = new Promise((_, reject) => halt.signal.addEventListener('abort', () => reject(halt.signal.reason), { once: true }))
    halted.catch(() => {})
    let box = null
    let failure = null
    try {
      const settings = await host.settings(pluginId)
      box = await open(task.script)
      box.ask = (op, data) => Promise.race([answer(job, op, data), halted])
      const input = box.vm.newString(JSON.stringify({ task: taskId, reason, chatId, nodeId: place.node, turn: place.turn, lastTurn, settings }))
      box.vm.setProp(box.vm.global, '__input', input)
      input.dispose()
      let said = null
      const ended = await settle(box, () => (said = textAt(box.vm, '__answer')) !== null, { code: `__run(${JSON.stringify(taskId)}, __input)`, signal: halt.signal })
      if (!ended) throw new Error(msg`没有返回（在等一件这里不会发生的事）`)
      const { error, code } = JSON.parse(said)
      if (error !== undefined) throw refusal(500, error, code)
    } catch (error) {
      failure = halt.signal.aborted ? halt.signal.reason : error
    } finally {
      clearTimeout(timer)
      // What the task did not wait for ends with it.
      halt.abort(refusal(409, msg`任务已经结束，没有等的请求停下了`, 'stopped'))
      if (box) await close(box)
    }
    Object.assign(mark, { at: new Date().toISOString(), ok: !failure, error: failure ? String(failure.message ?? failure).slice(0, 300) : '' })
    // Done to a text that is no longer that turn's: the next run takes the turn again.
    if (!failure && !job.anew) for (const point of mark.points) if (point.user === user) point.done = true
    last.delete(job.key)
    last.set(job.key, { ms: Date.now() - begun, model: job.model, hosts: job.hosts })
    if (last.size > LAST_KEPT) last.delete(last.keys().next().value)
    await saveMarks(marks)
    // Stopped, or not allowed by the player: as they had it, no error for the log.
    if (failure && !['stopped', 'not-allowed'].includes(failure.apiCode)) onProblem(plugin.name, taskId, mark.error)
  }

  /** Ends the runs `which(job)` picks, under way or waiting: one waiting is out of the line at once, whatever the one before it takes. */
  function endRuns(which, reason) {
    for (const job of [...jobs.values()].filter(which)) {
      job.halt.abort(refusal(409, reason, 'stopped'))
      if (!job.begun) jobs.delete(job.key)
    }
  }

  // ─── When ───
  // Since when no chat has been written in, as far as is known (ms).
  let quiet = Date.now()
  // key → { pluginId, taskId, chatId, ms, begin }: the idle tasks waiting for it to have been that long. `begin` lines one
  // up in the origin of its own chat's last turn, not in that of whichever turn set the clock.
  const waiting = new Map()
  let clock = null

  function lookIn(ms) {
    clearTimeout(clock)
    clock = waiting.size ? setTimeout(look, Math.max(10, ms)) : null
    clock?.unref?.()
  }
  function look() {
    if (host.writing()) {
      quiet = Date.now()
      return lookIn(minuteMs)
    }
    const still = Date.now() - quiet
    for (const [key, one] of waiting) {
      if (one.ms > still) continue
      waiting.delete(key)
      one.begin()
    }
    lookIn(Math.min(...[...waiting.values()].map(one => one.ms)) - still)
  }

  async function afterTurn(chatId, nodeId) {
    quiet = Date.now()
    try {
      const plugins = pluginsNow(await store.getGlobalScripts()).filter(runs)
      if (!plugins.length) return
      const chat = await store.getChat(chatId)
      const place = placeOf(chat)
      // Gone on or turned elsewhere meanwhile: that turn's own end sees to it.
      if (!place || !activePath(chat).some(node => node.id === nodeId)) return
      const marks = await readMarks()
      let save = false
      const due = []
      for (const plugin of plugins) {
        for (const task of (await tasksOf(plugin)).tasks) {
          const about = { pluginId: plugin.id, taskId: task.id, chatId }
          const mark = markOf(marks, about)
          if (task.everyTurns) {
            const found = dueByTurns(task, mark, place)
            save ||= found.noted
            if (found.due) due.push(about)
          }
          if (task.idleMinutes && place.users.length && mark.idle !== place.users.at(-1)) waiting.set(keyOf(plugin.id, task.id, chatId), { ...about, ms: task.idleMinutes * minuteMs, begin: AsyncResource.bind(() => enqueue(plugin.id, task.id, chatId, 'idle')) })
        }
      }
      if (save) await saveMarks(marks)
      for (const { pluginId, taskId } of due) {
        if (enqueue(pluginId, taskId, chatId, 'turns')) continue
        // Its run under way is about this very turn, the reply generated again or gone on with since.
        const job = jobs.get(keyOf(pluginId, taskId, chatId))
        if (job.user !== null && job.user === place.users.at(-1)) job.anew = true
      }
      lookIn(0)
    } catch (error) {
      onProblem(null, null, error.message)
    }
  }

  /** The chat (or null: every one) or the plugin gone: its runs end, and what is kept of it goes. */
  async function forget({ pluginId = null, chatId = null }) {
    const its = one => (pluginId === null || one.pluginId === pluginId) && (chatId === null || one.chatId === chatId)
    endRuns(its, pluginId === null ? msg`这段对话删掉了，任务停下了` : msg`插件卸载了，任务停下了`)
    for (const [key, one] of waiting) if (its(one)) waiting.delete(key)
    if (pluginId !== null) known.delete(pluginId)
    const marks = await readMarks()
    let gone = false
    for (const [id, chats] of Object.entries(marks)) {
      if (pluginId === null ? !isRecord(chats) || !Object.hasOwn(chats, chatId) : id !== pluginId) continue
      gone = true
      if (pluginId === null) delete chats[chatId]
      else delete marks[id]
    }
    if (gone) await saveMarks(marks)
  }

  return {
    /** A turn begins in some chat: the time without one starts again. */
    turnStarted: () => { quiet = Date.now() },
    /** Reply `nodeId` is in and whole (http.mjs streamTurn). The tasks due begin; never throws, and nothing waits for them. */
    afterTurn,
    /** 现在跑一次, whatever its turns. → whether it began (false: it is running, or waiting to). */
    async runNow(pluginId, taskId, chatId) {
      const plugin = await host.plugin(pluginId, 'background')
      if (!(await tasksOf(plugin)).tasks.some(task => task.id === taskId)) throw refusal(404, msg`没有这个后台任务`, 'not-found')
      await store.getChat(chatId)
      return enqueue(pluginId, taskId, chatId, 'manual')
    },
    /** The player stops what a plugin runs, and what waits to; with a `taskId`, that task in `chatId` alone. */
    stop: (pluginId, taskId = '', chatId = '') => endRuns(job => job.pluginId === pluginId && (!taskId || (job.taskId === taskId && job.chatId === chatId)), msg`已停下`),
    /** Plugins put in, taken out, switched or updated: a run whose plugin may not go on, or whose code is another by now, ends. */
    async changed() {
      if (!jobs.size) return
      const plugins = pluginsNow(await store.getGlobalScripts())
      for (const pluginId of new Set([...jobs.values()].map(job => job.pluginId))) {
        const plugin = plugins.find(one => one.id === pluginId)
        const sign = runs(plugin) ? signOf(await scriptsOf(plugin)) : null
        endRuns(job => job.pluginId === pluginId && (sign === null || (job.sign !== null && job.sign !== sign)), msg`插件停用或更新了，任务停下了`)
      }
    },
    forgetChat: chatId => forget({ chatId }),
    forgetPlugin: pluginId => forget({ pluginId }),
    /** A plugin's tasks as the page lists them, in one chat: { tasks, problem: why a script of its was not loaded, or '' }. */
    async list(pluginId, chatId) {
      const plugin = pluginsNow(await store.getGlobalScripts()).find(one => one.id === pluginId)
      if (!runs(plugin)) return { tasks: [], problem: '' }
      const { tasks, problem } = await tasksOf(plugin)
      const marks = ownOf(ownOf(await readMarks(), pluginId), chatId)
      return {
        tasks: tasks.map(({ script: _script, ...task }) => {
          const { at = null, ok = null, error = '', turn = null } = ownOf(marks, task.id) ?? {}
          const key = keyOf(pluginId, task.id, chatId)
          return { ...task, running: jobs.has(key), at, ok, error, turn, last: last.get(key) ?? null }
        }),
        problem,
      }
    },
    /** Whether a task is running: the server neither quits nor restarts under it. */
    busy: () => jobs.size > 0,
    /** Sandboxes: not closed yet, and opened since the start (tests). */
    sandboxes: () => ({ alive: boxes.size, opened }),
    /** The server going: every run ends. → when they have. */
    async close() {
      clearTimeout(clock)
      waiting.clear()
      endRuns(() => true, msg`应用在关闭，任务停下了`)
      await Promise.all(lines.values())
    },
  }
}
