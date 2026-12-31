// @ts-check
import { randomUUID } from 'node:crypto'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

// The service owns the work, independently of the browser request. Only a
// confirmed revision may run; neither URLs nor file contents come from a task.
export function assetDownloads({ cache, authorize, installed }) {
  const jobs = new Map()
  const queued = []
  let current = null
  const active = job => current === job || job.state === 'waiting'
  const busy = () => Boolean(current || queued.length)
  const sameCard = id => [...jobs.values()].find(job => job.cardId === id)
  const conflict = () => httpError(409, msg`正在下载素材，请稍后再试。`)
  function tasks() {
    return [...jobs.values()].map(({ controller, revision, source, expected, ...row }) => row)
  }
  function clear(ticket) {
    for (const job of jobs.values()) {
      if (!active(job) && (ticket ? job.ticket === ticket : job.state !== 'paused')) jobs.delete(job.ticket)
    }
  }
  function forget(id) {
    const job = sameCard(id)
    if (job && active(job)) throw conflict()
    if (job) jobs.delete(job.ticket)
  }
  async function run(job) {
    const { signal } = job.controller
    try {
      const card = await authorize(job.cardId)
      signal.throwIfAborted()
      if (job.source !== card.assetPack?.manifestUrl) throw httpError(409, msg`素材清单已改变，请重新确认。`)
      await cache.update(card,job.revision,job.video,{
        signal,
        onProgress({phase,received,total,done,count}) {
          job.state = phase
          job.pausable = phase === 'downloading'
          // Keep the original denominator when already completed files are
          // skipped after a pause. Only the interrupted files start again.
          job.expected = Math.max(job.expected || 0, total)
          job.part = { id: job.ticket, itemId: job.itemId, total: job.expected,
            received: job.expected - total + received, done, count }
        },
      })
      job.state = 'done'
      installed(job.cardId)
    } catch (error) {
      job.state = signal.aborted ? 'paused' : 'failed'
      job.error = signal.aborted ? '' : (error.status ? error.message : msg`素材下载失败，请检查网络后重试。`)
    } finally {
      job.controller = null
      job.pausable = false
      job.ended = new Date().toISOString()
      current = null
      const ended = [...jobs.values()].filter(one => !active(one) && one.state !== 'paused')
      for (const old of ended.slice(0,-30)) jobs.delete(old.ticket)
      pump()
    }
  }
  function pump() {
    if (current || !queued.length) return
    current = queued.shift()
    current.state = 'checking'
    current.controller = new AbortController()
    void run(current)
  }
  function enqueue(job) {
    Object.assign(job,{state:'waiting',error:'',ended:null,pausable:true,part:null})
    queued.push(job)
    pump()
    return { ticket:job.ticket }
  }
  function start(card,revision,video) {
    const previous = sameCard(card.id)
    if (previous && active(previous)) throw conflict()
    if (previous) clear(previous.ticket)
    const ticket = 'a-' + randomUUID()
    const job = { ticket, kind:'assets', cardId:card.id, itemId:'assets:'+card.id, name:card.name,
      source:card.assetPack?.manifestUrl, revision, video, at:new Date().toISOString() }
    jobs.set(ticket,job)
    return enqueue(job)
  }
  function control(ticket,action) {
    const job = jobs.get(ticket)
    if (!job) throw httpError(404, msg`这张卡没有素材包。`)
    if (action === 'resume' && ['failed','paused'].includes(job.state) && !active(job)) return enqueue(job)
    if (action !== 'pause' || !job.pausable) throw conflict()
    job.pausable = false
    if (job.state === 'waiting') {
      queued.splice(queued.indexOf(job),1)
      job.state = 'paused'
    } else job.controller.abort()
    return {ticket}
  }
  return { tasks, clear, control, busy, start, forget }
}
