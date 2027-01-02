// @ts-check
// One rolling window per owner in this page. The caller runs the network operation;
// the queue never retries it. Keep only timestamps once a call has settled.
export const AT_ONCE = 2
export const A_MINUTE = 10
const WINDOW = 60_000

export function modelQueue({ now = () => performance.now(), later = setTimeout, clear = clearTimeout } = {}) {
  const owners = new Map()
  const calls = new Map()

  function prune(state) {
    const time = now()
    while (state.times.length && time - state.times[0] >= WINDOW) state.times.shift()
    return state.times.length ? Math.ceil(WINDOW - (time - state.times[0])) : 0
  }

  function quota(owner) {
    const state = owners.get(owner) ?? { times: [], running: 0, waiting: [] }
    const resetInMs = prune(state)
    const remaining = A_MINUTE - state.times.length
    return {
      limit: A_MINUTE, windowMs: WINDOW, remaining, concurrency: AT_ONCE,
      inFlight: state.running, queued: state.waiting.length, resetInMs,
      nextInMs: state.running >= AT_ONCE ? null : !remaining ? resetInMs : state.waiting.length ? null : 0,
    }
  }

  function disarm(state) {
    if (state.timer != null) clear(state.timer)
    state.timer = null
  }

  // A cancellation drops a waiter synchronously; a running call holds its slot
  // through abort until the stream actually settles. One wake-up per owner.
  function drain(state) {
    disarm(state)
    while (state.waiting.length && state.running < AT_ONCE) {
      const delay = prune(state)
      if (state.times.length >= A_MINUTE) {
        state.timer = later(() => drain(state), delay)
        break
      }
      if (state.waiting[0].capturing) break
      const job = state.waiting.shift()
      job.controller.signal.removeEventListener('abort', job.cancel)
      try {
        if (job.waited) job.check()
      } catch (error) {
        calls.delete(job.key)
        job.reject(error)
        continue
      }
      state.running++
      state.times.push(now())
      job.started = true
      run(state, job)
    }
  }

  async function run(state, job) {
    try {
      job.resolve(await job.start())
    } catch (error) {
      job.reject(error)
    } finally {
      calls.delete(job.key)
      state.running--
      drain(state)
    }
  }

  function submit(job, error) {
    const { key, owner, controller, queue } = job
    if (calls.has(key)) throw error('invalid')
    const state = owners.get(owner) ?? { times: [], running: 0, waiting: [] }
    owners.set(owner, state)
    prune(state)
    const blocked = state.running >= AT_ONCE ? 'busy' : state.times.length >= A_MINUTE ? 'too-many' : null
    if (!queue && (blocked || state.waiting.length)) throw error(blocked ?? 'busy')
    if (controller.signal.aborted) throw error('stopped')
    job.waited = Boolean(blocked || state.waiting.length)
    return new Promise((resolve, reject) => {
      function drop(problem) {
        if (calls.get(key) !== job) return
        controller.signal.removeEventListener('abort', cancel)
        state.waiting.splice(state.waiting.indexOf(job), 1)
        calls.delete(key)
        if (!state.waiting.length) disarm(state)
        // Let stop-all finish its pass before considering anyone behind this job.
        else queueMicrotask(() => drain(state))
        reject(problem)
      }
      const cancel = () => drop(error('stopped'))
      Object.assign(job, { resolve, reject, cancel })
      calls.set(key, job)
      state.waiting.push(job)
      controller.signal.addEventListener('abort', cancel, { once: true })
      if (job.waited && job.capture) {
        // Read the local selection now, not when the last slot finally opens.
        // Pending lookups retain FIFO order but occupy neither a slot nor a token.
        job.capturing = true
        job.capture().then(() => {
          if (calls.get(key) !== job) return
          job.capturing = false
          drain(state)
        }, drop)
      } else drain(state)
    })
  }

  function recheck() {
    for (const job of calls.values()) {
      if (!job.queue || job.controller.signal.aborted) continue
      try { job.check() } catch (error) {
        job.problem = error
        job.controller.abort()
      }
    }
  }

  return { submit, quota, calls, recheck }
}
