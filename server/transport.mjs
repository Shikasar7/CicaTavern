// 插件请求钩子 (plans/53 第 2、3 节): a plugin's scripts that call CicaTavern.transport.register({ priority?,
// beforeRequest?, afterResponse?, onInterrupted? }) run here, in a QuickJS sandbox of the plugin's own on the server,
// for a story turn's requests to a provider (engine.mjs). Only a plugin's (a card's or a preset's same code is not one:
// helper-scripts.mjs kindOf), only one that is on, declares `transport` and that the player allowed on this device
// (transport-grants.mjs): checked again at each turn, so one switched off, refused or uninstalled is not called the next.
// 插件挑记忆 (plans/91): CicaTavern.memory.provideRecall(fn, { priority? }) is one more hook here, for every model, before the
// turn's message is put together (transport-turn.mjs pickRecall). It needs `recall` and no word of the player's.
//
// What a hook gets is a copy: the turn's system prompt and messages, a few of its options, and the plugin's own settings
// to read (getStorage: its localStorage as kept, frame-storage.mjs; getChatStorage: its batches for this chat). Never a
// key, an address, a header, a proxy, a file or the network. Each call has HOOK_MS, all of a turn's together TURN_MS,
// cut off by QuickJS's interrupt; one that throws, runs over or answers in a shape not taken is passed over (the next
// one goes on from what came before it) and said in the error log.
import { createHash } from 'node:crypto'
import { shouldInterruptAfterDeadline } from 'quickjs-emscripten'
import { sandboxEngine } from './template.mjs'
import { pluginsNow } from './plugins.mjs'
import { registersRecall, registersTransport } from './helper-scripts.mjs'
import { grantOf, transportGrants } from './transport-grants.mjs'
import { pluginRunnable } from '../web/shared/plugin-state.js'
import { API_VERSION, hasMember } from '../web/shared/plugin-api.js'
import { createRunTimes, laps } from './transport-times.mjs'
import { msg } from './i18n.mjs'

export const HOOK_MS = 1500
export const TURN_MS = 3000
export const HOOKS = Object.freeze(['beforeRequest', 'afterResponse', 'onInterrupted'])
// The hook with a register of its own, and a permission of its own.
const RECALL = 'provideRecall'
const MEMORY_LIMIT = 64 * 1024 * 1024
// The most a rescue's rescueContext may be, as JSON in UTF-8 bytes.
export const RESCUE_CONTEXT_BYTES = 16 * 1024
const DEFAULT_PRIORITY = 100
// The most sandboxes kept between turns (a plugin's in one chat each); those of turns still going are over it.
export const KEPT_BOXES = 16

// What each sandbox has before the plugin's own code: register, and the call the server makes. Exported for the test
// that runs it (plugin-api-contract).
export const PRELUDE = `
globalThis.__hooks = [];
const __noop = () => {};
globalThis.console = { log: __noop, info: __noop, warn: __noop, error: __noop, debug: __noop };
const __hasMember = (${hasMember});
const __priority = value => typeof value === 'number' && isFinite(value) ? value : ${DEFAULT_PRIORITY};
globalThis.CicaTavern = Object.freeze({ has: name => __hasMember(CicaTavern, name), apiVersion: ${API_VERSION}, transport: Object.freeze({ register(hooks) {
  if (!hooks || typeof hooks !== 'object') throw new TypeError('CicaTavern.transport.register 要传一个对象');
  const one = { priority: __priority(hooks.priority) };
  for (const name of ${JSON.stringify(HOOKS)}) if (typeof hooks[name] === 'function') one[name] = hooks[name];
  __hooks.push(one);
} }), memory: Object.freeze({ provideRecall(fn, options) {
  if (typeof fn !== 'function') throw new TypeError('CicaTavern.memory.provideRecall 要传一个函数');
  __hooks.push({ priority: __priority(options && options.priority), ${RECALL}: fn });
} }) });
globalThis.__listed = () => JSON.stringify(__hooks.map(one => ({ priority: one.priority, has: ${JSON.stringify([...HOOKS, RECALL])}.filter(name => one[name]) })));
globalThis.__storage = {};
const __own = (map, key) => Object.prototype.hasOwnProperty.call(map, String(key)) ? map[String(key)] : null;
const __ofTurn = (what, arg) => JSON.parse(__readTurn(what, arg));
globalThis.__call = (index, name) => {
  const ctx = JSON.parse(globalThis.__input);
  ctx.getStorage = key => __own(__storage, key);
  ctx.getChatStorage = key => __readBatch(String(key));
  if (name === '${RECALL}') {
    ctx.getEntries = () => __ofTurn('entries');
    ctx.getMessages = (limit = 20) => __ofTurn('messages', Number(limit));
    ctx.getLineage = () => __ofTurn('lineage');
  }
  globalThis.__answer = undefined;
  Promise.resolve().then(() => __hooks[index][name](ctx)).then(
    value => { globalThis.__answer = JSON.stringify({ value: value === undefined ? null : value }); },
    error => { globalThis.__answer = JSON.stringify({ error: String(error && error.message || error).slice(0, 300) }); });
};
`

const hash = text => createHash('sha256').update(text).digest('hex').slice(0, 16)

function evaluate(vm, code, options) {
  const result = vm.evalCode(code, options?.file, options?.type ? { type: options.type } : undefined)
  if (result.error) {
    const error = vm.dump(result.error)
    result.error.dispose()
    throw new Error(String(error?.message ?? error).slice(0, 300))
  }
  return result.value
}

function runJobs(vm, runtime) {
  const jobs = runtime.executePendingJobs()
  if (jobs.error) {
    const error = vm.dump(jobs.error)
    jobs.error.dispose()
    throw new Error(String(error?.message ?? error).slice(0, 300))
  }
}

/**
 * The plugins' hooks for one data folder.
 * @param options.frameStorage - createFrameStorage's (the plugins' settings to read); none: they read nothing.
 * @param options.onProblem - (pluginName, message): the error log.
 */
export function createTransport(store, { frameStorage = null, onProblem = () => {} } = {}) {
  // `${plugin id}|${chat id}` → { plugin, sign, runtime, vms, entries: [{ vm, index, priority, has }], refs, retired },
  // the least lately used first (opened again when its code changes). A turn holds the sandboxes it runs on (`refs`,
  // forTurn → release) from before its request till its reply is through afterResponse, however long the model takes:
  // one taken out of use meanwhile (another chat's turn, the plugin switched off or changed) is only `retired`, and
  // disposed by the last turn that holds it. Disposed under a turn, its next call would find its context gone.
  const boxes = new Map()
  // Every sandbox not disposed yet, kept or retired.
  const living = new Set()
  // How long each plugin's last turn took (最近运行).
  const times = createRunTimes({ hookMs: HOOK_MS, turnMs: TURN_MS })

  function dispose(box) {
    living.delete(box)
    for (const vm of box.vms) {
      try {
        vm.dispose()
      } catch {
        // gone with the runtime
      }
    }
    try {
      box.runtime.dispose()
    } catch {
      // already
    }
  }

  /** Out of use: disposed now, or when the last turn holding it lets it go (release). */
  function retire(key) {
    const box = boxes.get(key)
    if (!box) return
    boxes.delete(key)
    box.retired = true
    if (!box.refs) dispose(box)
  }

  /** No more than KEPT_BOXES kept: the least lately used of those no turn holds go first. */
  function trim() {
    for (const [key, box] of boxes) {
      if (boxes.size <= KEPT_BOXES) return
      if (!box.refs) retire(key)
    }
  }

  /**
   * A plugin's sandbox from its scripts that register hooks; a script that fails to load is left out, and said. Loading
   * is the turn's time too (`budget.spent`, of TURN_MS; each script HOOK_MS at most): one not loaded for want of it
   * leaves the sandbox `short`, to be opened again next turn.
   */
  function open(plugin, scripts, sign, budget) {
    const lap = laps()
    const runtime = sandboxEngine().newRuntime()
    runtime.setMemoryLimit(MEMORY_LIMIT)
    runtime.setMaxStackSize(1024 * 1024)
    runtime.setModuleLoader(name => {
      throw new Error(msg`请求钩子的脚本不能引用别的模块（${name}）`)
    })
    const box = { plugin: plugin.id, sign, runtime, vms: [], entries: [], short: false, load: { ms: 0, scripts: scripts.length, failed: 0 }, refs: 0, retired: false }
    living.add(box)
    for (const script of scripts) {
      const left = TURN_MS - budget.spent
      if (left <= 0) {
        box.short = true
        onProblem(plugin.name, msg`这一轮插件钩子的时间用完了，脚本「${script.name}」没有加载`)
        continue
      }
      const vm = runtime.newContext()
      box.vms.push(vm)
      const started = Date.now()
      const deadline = started + Math.min(HOOK_MS, left)
      try {
        runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline))
        // A hook that reads only the switch of a disabled plugin shouldn't copy or parse megabytes
        // in QuickJS. Keep one read-only accessor in this VM. It has a snapshot only during a call.
        const access = { rows: null, turn: null }
        const fn = vm.newFunction('__readBatch', key => {
          if (!access.rows || !key || vm.typeof(key) !== 'string') return vm.null
          const value = access.rows.get(vm.getString(key))
          return value === undefined ? vm.null : vm.newString(value)
        })
        vm.setProp(vm.global, '__readBatch', fn)
        fn.dispose()
        // What a hook may ask of the turn itself (`reads` of chain), as JSON; the same way.
        const ofTurn = vm.newFunction('__readTurn', (what, arg) => {
          const read = access.turn && vm.typeof(what) === 'string' && Object.hasOwn(access.turn, vm.getString(what)) ? access.turn[vm.getString(what)] : null
          return read ? vm.newString(JSON.stringify(read(arg && vm.dump(arg)) ?? null)) : vm.newString('null')
        })
        vm.setProp(vm.global, '__readTurn', ofTurn)
        ofTurn.dispose()
        evaluate(vm, PRELUDE).dispose()
        const loaded = evaluate(vm, script.content, { file: `${script.name}.mjs`, type: 'module' })
        runJobs(vm, runtime)
        const state = vm.getPromiseState(loaded)
        loaded.dispose()
        if (state.type === 'rejected') {
          const error = vm.dump(state.error)
          state.error.dispose()
          throw new Error(String(error?.message ?? error).slice(0, 300))
        }
        if (state.type === 'fulfilled' && !state.notAPromise) state.value.dispose()
        const listedHandle = evaluate(vm, '__listed()')
        const listed = JSON.parse(vm.dump(listedHandle))
        listedHandle.dispose()
        listed.forEach((one, index) => box.entries.push({ vm, access, index, priority: one.priority, has: new Set(one.has), script: script.name }))
      } catch (error) {
        if (Date.now() >= deadline) box.short = true
        else box.load.failed += 1
        onProblem(plugin.name, msg`脚本「${script.name}」没有加载上：${error.message}`)
      } finally {
        budget.spent += Date.now() - started
      }
    }
    box.load.ms = lap()
    box.load.short = box.short
    return box
  }

  /**
   * The plugins whose hooks run in a turn of `chatId` now, each with its sandbox, held for the turn (refs; forTurn lets
   * them go): [{ plugin, may: { request, recall }, box, fresh: opened now }]; only the scripts of what it may do are loaded. `budget`: the turn's time (open). A sandbox is one chat's: what a script keeps in its
   * own variables is not carried into another chat, and is there again when the chat's next turn comes (unless trimmed).
   */
  async function active(chatId, budget) {
    const meta = await store.getGlobalScripts()
    const plugins = pluginsNow(meta).filter(plugin => pluginRunnable(plugin) && (plugin.uses.includes('transport') || plugin.uses.includes('recall')))
    if (!plugins.length) {
      for (const key of [...boxes.keys()]) retire(key)
      return []
    }
    const grants = await transportGrants(store)
    const texts = await store.getGlobalScriptTexts()
    const out = []
    const here = new Set()
    for (const plugin of plugins) {
      const may = { request: plugin.uses.includes('transport') && grantOf(grants, plugin) === 'allow', recall: plugin.uses.includes('recall') }
      if (!may.request && !may.recall) continue
      const scripts = texts.filter(script => script.plugin === plugin.id && typeof script.content === 'string' && ((may.request && registersTransport(script.content)) || (may.recall && registersRecall(script.content))))
      if (!scripts.length) continue
      here.add(plugin.id)
      const sign = scripts.map(script => `${script.name}:${hash(script.content)}`).join('|')
      // Its code changed: its sandboxes of the old code, in every chat, are of no more use.
      for (const [key, box] of [...boxes]) if (box.plugin === plugin.id && box.sign !== sign) retire(key)
      const key = `${plugin.id}|${chatId}`
      let box = boxes.get(key)
      if (box?.short) retire(key)
      const fresh = !boxes.has(key)
      if (fresh) box = open(plugin, scripts, sign, budget)
      // The most lately used last (trim).
      boxes.delete(key)
      boxes.set(key, box)
      box.refs += 1
      out.push({ plugin, may, box, fresh })
    }
    for (const [key, box] of [...boxes]) if (!here.has(box.plugin)) retire(key)
    trim()
    return out
  }

  /** A turn's sandboxes let go of (each once): those retired meanwhile, disposed by the last turn holding them. */
  function letGo(list) {
    for (const { box } of list) {
      box.refs -= 1
      if (box.refs > 0) continue
      if (box.retired) {
        if (living.has(box)) dispose(box)
      } else trim()
    }
  }

  /** The plugin's settings as kept now: { local: its localStorage, chat: its batches for this chat }. */
  async function storageOf(plugin, chatId) {
    if (!frameStorage) return { local: {}, chat: new Map() }
    const owner = `plugin:${plugin.id}`
    if (frameStorage.hookSnapshot) return frameStorage.hookSnapshot(plugin.id, chatId)
    const local = await frameStorage.one(owner).then(kept => kept.data ?? {}, () => ({}))
    const rows = await frameStorage.plugin(plugin.id, chatId, { op: 'export' }, { admin: true }).then(kept => kept.rows ?? [], () => [])
    return { local, chat: new Map(rows.filter(([id]) => id === chatId).map(([, key, value]) => [key, value])) }
  }

  /**
   * One turn's hooks (engine.mjs runTurn), or null when no plugin's run. Its calls go by priority (the smaller first;
   * equal ones as installed), and all of them share TURN_MS. `round`: which turn of the story it is, for 最近运行.
   */
  async function forTurn({ chatId, round = null }) {
    // All of the turn's time: loading a sandbox (open), then every call.
    const budget = { spent: 0 }
    const list = await active(chatId, budget)
    if (!list.length) return null
    let released = false
    const release = () => {
      if (released) return
      released = true
      letGo(list)
    }
    const storage = new Map()
    const runs = new Map()
    for (const { plugin, box, fresh } of list) {
      const run = times.begin(plugin.id, { round, budget, plugins: list.length, load: fresh ? box.load : null })
      runs.set(plugin.id, run)
      const lap = laps()
      storage.set(plugin.id, await storageOf(plugin, chatId).catch(() => null))
      run.read(lap(), storage.get(plugin.id))
    }
    const order = list.flatMap(({ plugin, may, box }, at) => box.entries.map((entry, n) => ({ plugin, may, box, entry, at, n })))
      .sort((a, b) => a.entry.priority - b.entry.priority || a.at - b.at || a.n - b.n)
    const notes = []
    const note = (plugin, text) => {
      notes.push({ plugin: plugin.name, text })
      onProblem(plugin.name, text)
    }

    /** One hook called: { value, row } (`row`: its line in 最近运行) or null (passed over: thrown, cut off, out of time). */
    function call({ plugin, box, entry }, name, input, failed = () => {}, reads = null) {
      const left = TURN_MS - budget.spent
      const row = runs.get(plugin.id).call(name, Math.max(0, Math.min(HOOK_MS, left)))
      if (left <= 0) {
        row.status = 'spent'
        failed('timeout')
        note(plugin, msg`这一轮插件钩子合计超过 ${TURN_MS} 毫秒，「${name}」没有调用`)
        return null
      }
      if (!storage.get(plugin.id)) {
        row.status = 'unread'
        failed('failed')
        note(plugin, msg`读取插件数据失败，本轮未调用它的请求钩子`)
        return null
      }
      const { vm, index } = entry
      const { runtime } = box
      if (released || !living.has(box)) {
        row.status = 'over'
        failed('failed')
        note(plugin, msg`「${name}」没有调用：这一轮已经结束了`)
        return null
      }
      const started = Date.now()
      const deadline = started + Math.min(HOOK_MS, left)
      const lap = laps()
      try {
        const kept = storage.get(plugin.id)
        entry.access.rows = kept.chat
        entry.access.turn = reads
        for (const [key, value] of [['__input', JSON.stringify(input)], ['__storageText', JSON.stringify(kept.local)]]) {
          const handle = vm.newString(value)
          vm.setProp(vm.global, key, handle)
          handle.dispose()
        }
        row.in = lap()
        runtime.setInterruptHandler(shouldInterruptAfterDeadline(deadline))
        evaluate(vm, `globalThis.__storage = JSON.parse(__storageText); __call(${index}, ${JSON.stringify(name)})`).dispose()
        let answer
        for (let round = 0; round < 10_000; round++) {
          runJobs(vm, runtime)
          const handle = evaluate(vm, '__answer')
          answer = vm.dump(handle)
          handle.dispose()
          if (typeof answer === 'string' || !runtime.hasPendingJob()) break
          if (Date.now() > deadline) throw new Error('interrupted')
        }
        if (typeof answer !== 'string') throw new Error(msg`没有返回（在等一件这里不会发生的事）`)
        row.run = lap()
        const parsed = JSON.parse(answer)
        row.out = lap()
        if (parsed.error) throw new Error(parsed.error)
        return { value: parsed.value, row }
      } catch (error) {
        const late = Date.now() >= deadline || /interrupted/i.test(String(error?.message))
        row.run ??= lap()
        row.status = late ? 'timeout' : 'failed'
        failed(row.status)
        note(plugin, late ? msg`「${name}」超过 ${Math.min(HOOK_MS, left)} 毫秒，被打断了，这一次跳过它` : msg`「${name}」出错了，这一次跳过它：${String(error?.message ?? error).slice(0, 300)}`)
        return null
      } finally {
        entry.access.rows = null
        entry.access.turn = null
        budget.spent += Date.now() - started
      }
    }

    const having = name => order.filter(one => one.entry.has.has(name) && (name === RECALL ? one.may.recall : one.may.request))
    return {
      /**
       * The turn is over (its reply kept, failed or stopped): its sandboxes are let go of. engine.mjs calls it however the
       * turn ends; more than once is once.
       */
      release,
      /** The plugins with request hooks, by name. */
      names: [...new Set(order.filter(one => one.may.request && !one.entry.has.has(RECALL)).map(one => one.plugin.name))],
      has: name => having(name).length > 0,
      notes,
      /**
       * beforeRequest along the chain: each gets what the one before made of it. `check(value, current)` → the next
       * current, or null (the answer not taken). → the last current, with `by` (the plugins whose answers were taken).
       * `reads`: { name: arg => value } the hook may ask for while it runs (provideRecall's, transport-turn.mjs).
       */
      chain(name, start, inputOf, check, onFailure = () => {}, reads = null) {
        let current = start
        const by = []
        for (const one of having(name)) {
          const answer = call(one, name, inputOf(current, one.plugin), status => onFailure(one.plugin, status), reads)
          if (!answer) continue
          const lap = laps()
          const next = check(answer.value, current, one.plugin)
          answer.row.out += lap()
          answer.row.status = next === null ? 'refused' : next === current ? 'same' : 'changed'
          if (next === null) {
            onFailure(one.plugin, 'failed')
            note(one.plugin, msg`「${name}」返回的东西格式不对，这一次跳过它`)
            continue
          }
          if (next !== current) by.push(one.plugin.name)
          current = next
        }
        return { value: current, by: [...new Set(by)] }
      },
      /** The first of them to answer something but nothing (onInterrupted): { value, plugin } or null. */
      first(name, input, check) {
        for (const one of having(name)) {
          const answer = call(one, name, input)
          if (!answer) continue
          const value = check(answer.value, one.plugin)
          answer.row.status = value === null ? 'refused' : value ? 'changed' : 'same'
          if (value === null) {
            note(one.plugin, msg`「${name}」返回的东西格式不对，这一次跳过它`)
            continue
          }
          if (value) return { value, plugin: one.plugin.name }
        }
        return null
      },
    }
  }

  return {
    forTurn,
    /** Whether a plugin that is on picks the memories: a turn then opens its sandboxes before its prompt is made. */
    recalls: async () => pluginsNow(await store.getGlobalScripts()).some(plugin => pluginRunnable(plugin) && plugin.uses.includes('recall')),
    note: (plugin, text) => onProblem(plugin, text),
    /** 最近运行: how the plugin's hooks did in the last turn they ran in (transport-times.mjs), or null. */
    lastRun: pluginId => times.of(pluginId),
    /** How many sandboxes: kept for turns to come, and not disposed yet (kept, or retired and held by a turn going on). */
    sandboxes: () => ({ kept: boxes.size, alive: living.size }),
    /** The server going: every sandbox disposed, held or not. */
    close: () => {
      boxes.clear()
      for (const box of [...living]) dispose(box)
    },
  }
}
