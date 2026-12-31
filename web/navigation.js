// @ts-check
// One ticket per navigation, including the default chat read after selecting a
// card. Only the current ticket may commit. The app owns I/O and the visible view.
export function createNavigation({ onPending, onRetry, mismatch }) {
  let version = 0
  let pending = null

  function setPending(intent) {
    pending = intent
    onPending(intent)
  }

  async function navigate(cardId, chatId, work, { retryable = true, visit = true } = {}) {
    const id = ++version
    const intent = { cardId, chatId, visit, current: () => version === id }
    setPending(intent)
    try {
      await work(intent)
    } catch (error) {
      if (!intent.current()) return
      // Reads can be retried. Never replay an import, creation or partial success.
      if (!retryable || intent.committed) throw error
      onRetry(error, cardId, chatId)
    } finally {
      if (pending === intent) setPending(null)
    }
  }

  function accept(intent, cardId, view, info) {
    if (pending !== intent || !intent.current()) return false
    if (!cardId || cardId !== intent.cardId || (view && (
      view.id !== intent.chatId || view.cardId !== cardId || (info?.chatId && info.chatId !== view.id)
    ))) throw mismatch()
    intent.committed = true
    setPending(null)
    return true
  }

  function cancel() {
    version++
    setPending(null)
  }

  return {
    navigate, accept, cancel,
    get pending() { return pending },
    get version() { return version },
  }
}

// Navigation owns selection. These tickets only order whole views of the selected chat.
// A later read of another kind must not cancel a successful write. If two snapshots
// cannot be ordered, ask for the current one; never submit either mutation twice.
export function createViewOrder() {
  const origins = new WeakMap()
  let sequence = 0
  let revision = 0
  let visible = null
  const reads = new Map()
  // A turn was saved but its projection could not be published. Even a
  // late GET with a newer timestamp can predate that turn. Track only the
  // request number, not a chat, until a post-confirmation view is shown.
  const missing = new Map()
  function invalidate(id) {
    missing.set(id, sequence)
    revision++
  }
  const stale = ticket => ticket.seq <= (missing.get(ticket.id) ?? 0)
  function begin(path, method, current = null) {
    const chat = /^\/api\/chats\/([\w-]+)(?:\/([^/?]+))?/.exec(path)
    if (!chat) return null
    const id = chat[1]
    const key = chat[2] || (path.includes('frameInfo=1') ? 'open' : 'view')
    // These writes create a chat. Its id is neither the route name nor
    // (for a fork) the source chat's id. A read of an id named 'import'
    // is still a read of that specific chat.
    const creates = method === 'POST' && /^\/api\/chats\/(?:import(?:-package|-sillytavern)?|[\w-]+\/fork)(?:\?|$)/.test(path)
    return { id, key, creates, write: method !== 'GET', at: id === current?.id ? current.updatedAt : null, revision, seq: ++sequence }
  }
  function tag(ticket, view) {
    if (ticket && ticket.id === view?.id && Array.isArray(view.path)) origins.set(view, ticket)
    return view
  }
  function decide(view, current, select = false) {
    const ticket = view && origins.get(view)
    const id = view?.id ?? null
    if (id && !select && current?.id !== id) return 'ignore'
    if (visible !== id || select) reads.clear()
    if (!select && ticket) {
      if (stale(ticket)) return ticket.write ? 'refresh' : 'ignore'
      if (!ticket.write && ticket.seq < (reads.get(ticket.key) ?? 0)) return 'ignore'
      if ((ticket.revision !== revision || (ticket.at != null && ticket.at !== current?.updatedAt)) && current !== view) {
        const oldTime = Date.parse(current?.updatedAt)
        const newTime = Date.parse(view.updatedAt)
        // Reads overtaken by a newer revision; writes can have landed in either order.
        if (!(newTime > oldTime)) return ticket.write || !(newTime < oldTime) ? 'refresh' : 'ignore'
      }
      if (!ticket.write) reads.set(ticket.key, ticket.seq)
    }
    if (ticket && !stale(ticket)) missing.delete(id)
    visible = id
    revision++
    return 'apply'
  }
  // A selection can still be current even though its data was superseded.
  function changed(view, current) {
    const ticket = origins.get(view)
    return ticket && (stale(ticket) || (current?.id === ticket.id &&
      (ticket.revision !== revision || ticket.at !== current.updatedAt)))
  }

  // Reconcile only conflicting snapshots. A confirmation arriving *during* a GET
  // requires a new GET, even when the two saves have the same millisecond stamp.
  // Do not discard the continuation: it owns the frame writer, draft or event order.
  const pending = new Map()
  function publish(view, current, read, apply, select = false) {
    const decision = decide(view, current(), select)
    if (decision === 'ignore') return null
    if (decision === 'apply') {
      apply(view)
      return view
    }
    const id = view.id
    const waiting = pending.get(id)
    if (waiting) {
      waiting.dirty = true
      waiting.actions.push(apply)
      return waiting.result
    }
    const job = { actions: [apply] }
    pending.set(id, job)
    job.result = reconcile()
    return job.result

    async function reconcile() {
      try {
        while (current()?.id === id) {
          job.dirty = false
          const version = revision
          const at = current().updatedAt
          const fresh = await read(id)
          if (current()?.id !== id || fresh?.id !== id) return null
          if (job.dirty || version !== revision || at !== current().updatedAt) continue
          if (decide(fresh, current()) !== 'apply') continue
          pending.delete(id)
          for (const action of job.actions) {
            if (current()?.id !== id) return null
            action(fresh)
          }
          return fresh
        }
        return null
      } finally {
        if (pending.get(id) === job) pending.delete(id)
      }
    }
  }
  return { begin, tag, decide, changed, publish, invalidate, touch: () => { revision++ } }
}
