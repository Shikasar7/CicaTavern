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
