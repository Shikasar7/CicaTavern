// The place in the story and what was typed and not sent, on a phone: the page there can go at any moment, by itself or
// with the app. Kept by the app on the device; never in the settings, a story's export or the sync. Nothing here sends.
/** Of what was typed and not sent in a chat, that of the line of the story on screen: of the drafts written after a message of it, the one furthest on; else the newest. */
export function draftFor(lines, path) {
  if (!Array.isArray(lines) || !lines.length) return null
  const at = new Map((path ?? []).map((node, index) => [node.id, index]))
  const here = lines.filter(one => at.has(one?.node))
  return here.length ? here.reduce((far, one) => (at.get(one.node) >= at.get(far.node) ? one : far)) : lines.at(-1)
}

const MOST_LINES = 5
/**
 * The iPhone app's bridge (ReadingRecovery in ios/) over the Android app's files: what it is asked for, and the drafts by
 * the line of the story each was typed on (`node`: the last message then), the newest few of a chat.
 * @param shelf - { read(name) → text or '', write(name, text or '') → whether it was, drafts() → how many, forget() }
 */
export function phoneShelf(shelf) {
  const read = name => {
    try { return JSON.parse(shelf.read(name) || 'null') } catch { return null }
  }
  const write = (name, value) => {
    if (!shelf.write(name, value ? JSON.stringify(value) : '')) throw new Error('not kept: ' + name)
    return true
  }
  const ops = {
    boot: () => ({ position: read('position') }),
    record: () => ({ events: [], drafts: shelf.drafts() }),
    seen: () => true,
    forgetDrafts: () => {
      if (!shelf.forget()) throw new Error('drafts not cleared')
      return true
    },
    position: ({ position }) => write('position', position),
    readDraft: ({ chat }) => ({ lines: read('draft-' + chat)?.lines ?? [] }),
    writeDraft({ chat, node = '', text, writers, ifText }) {
      const name = 'draft-' + chat, kept = read(name)?.lines ?? []
      // Sent: gone from whichever line it was kept on, unless it was changed since.
      const left = kept.filter(line => (ifText === undefined ? line.node !== node : line.text !== ifText))
      if (ifText !== undefined ? left.length === kept.length : !text && !kept.length) return true
      if (ifText === undefined && text) left.push({ text, writers, node })
      return write(name, left.length ? { lines: left.slice(-MOST_LINES) } : null)
    },
  }
  return { postMessage: async ({ op, ...data }) => ops[op](data) }
}

export function deviceReading(bridge, { chat, box, input, writers, setWriters, fit, zoom, atBottom, reveal, settle, realign, warn }) {
  if (!bridge) return null
  let warned = false
  async function request(op, data = {}) {
    try {
      return await bridge.postMessage({ op, ...data })
    } catch {
      if (!warned) warn()
      warned = true
      return null
    }
  }
  const initial = request('boot')
  let scrolling, observing, stopObserving, lastPlace
  let paused = false
  function savePlace() {
    clearTimeout(scrolling)
    scrolling = null
    if (paused) return
    const current = chat()
    if (!current) return
    // A zero-height transcript no longer has a measurable scroll position.
    // Keep the last anchor, but still record a switch to another story.
    if (!box.clientHeight && current.id === lastPlace?.chat) return
    const position = { card: current.cardId, chat: current.id }
    if (!atBottom(box)) {
      const top = box.getBoundingClientRect().top
      const node = [...box.children].find(el => el.dataset.id && el.dataset.id !== 'pending-user' && el.getBoundingClientRect().bottom > top)
      if (node) {
        position.node = node.dataset.id
        position.offset = (node.getBoundingClientRect().top - top) / zoom()
      }
    }
    lastPlace = position
    void request('position', { position })
  }
  function restorePlace(place) {
    if (!place?.node || chat()?.id !== place.chat || !chat().path.some(n => n.id === place.node)) return
    reveal(place.node)
    // Font substitution and deferred content can shift the anchor after the
    // initial settle. Reuse the existing, input-cancellable scroll adjustment.
    observing?.disconnect()
    clearTimeout(stopObserving)
    observing = new ResizeObserver(() => {
      if (chat()?.id !== place.chat || !realign()) observing.disconnect()
    })
    for (const n of box.children) {
      observing.observe(n)
      if (n.dataset.id === place.node) break
    }
    stopObserving = setTimeout(() => observing.disconnect(), 10000)
    settle(() => {
      if (chat()?.id !== place.chat) return
      const node = box.querySelector('.msg[data-id="' + CSS.escape(place.node) + '"]')
      if (node) box.scrollTop += (node.getBoundingClientRect().top - box.getBoundingClientRect().top) / zoom() - place.offset
    })
  }
  // Send only actual edits. Clearing the composer while a reply is in flight
  // must not look like the player deleting the draft.
  let typing, pending, reading
  function flush() {
    clearTimeout(typing)
    if (!pending) return
    void request('writeDraft', pending)
    pending = null
  }
  function edited() {
    reading = null
    if (!chat()) return
    pending = { chat: chat().id, node: chat().path?.at(-1)?.id ?? '', text: input.value, writers: writers() }
    clearTimeout(typing)
    typing = setTimeout(flush, 350)
  }
  function switchTo(next) {
    flush()
    reading = null
    clearTimeout(scrolling)
    scrolling = null
    paused = false
    lastPlace = null
    const previous = chat()
    if (previous) {
      input.value = ''
      setWriters([])
      fit()
    }
    if (!next || input.value) return
    const target = next.id
    const draftRead = reading = request('readDraft', { chat: target })
    void draftRead.then(kept => {
      if (draftRead !== reading) return
      const draft = draftFor(kept?.lines, chat()?.path)
      if (chat()?.id !== target || input.value || pending || !draft?.text || typeof draft.text !== 'string') return
      if (!Array.isArray(draft.writers) || !draft.writers.every(w => typeof w === 'string')) return
      input.value = draft.text
      setWriters(draft.writers)
      fit()
    })
  }
  function sent(id, text) {
    if (!id || !text) return
    if (chat()?.id === id) reading = null
    flush()
    void request('writeDraft', { chat: id, text: '', writers: [], ifText: text })
  }
  box.addEventListener('scroll', () => {
    if (paused) return
    clearTimeout(scrolling)
    scrolling = setTimeout(savePlace, 200)
  }, { passive: true })
  input.addEventListener('input', edited)
  input.addEventListener('blur', flush)
  // On lock, WebKit can report a nonzero viewport already scrolled to the
  // bottom. Freeze the last visible anchor; do not remeasure a hidden page.
  function suspend() {
    flush()
    if (paused) return
    if (!document.hidden && (scrolling || !lastPlace)) savePlace()
    clearTimeout(scrolling)
    scrolling = null
    paused = true
  }
  function resume() {
    if (!paused) return
    paused = false
    restorePlace(lastPlace)
  }
  // The app may become active without a corresponding visible event. Both
  // sources share one pause/resume pair, so neither undoes later user input.
  document.addEventListener('visibilitychange', () => document.hidden ? suspend() : resume())
  window.addEventListener('pagehide', suspend)
  window.addEventListener('pageshow', resume)
  window.addEventListener('cicatavern-reading-pause', suspend)
  window.addEventListener('cicatavern-reading-resume', resume)
  return { initial, edited, flush, switchTo, sent, savePlace, restorePlace, seen: version => request('seen', { version }),
    record: () => request('record'), forgetDrafts: () => request('forgetDrafts') }
}
