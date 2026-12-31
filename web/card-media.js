// @ts-check
// The active card owns its voice data. A request can finish after A → B → A,
// so comparing the card id alone is not enough. No listeners are installed here.
export function createCardMedia({ state, api, notify }) {
  let version = 0

  async function update(cardId, options, announce) {
    const token = state.cardId === cardId ? ++version : null
    const path = `/api/cards/${cardId}/media`
    const value = options ? await api(path, options) : await api(path).catch(() => null)
    if (!value || version !== token || state.cardId !== cardId) return
    state.cardMedia = value
    if (announce) notify(cardId, value)
  }

  return {
    async setCard(cardId) {
      if (!cardId || cardId !== state.cardId) {
        state.cardMedia = { voice: '', narratorVoice: '', otherVoice: '', style: '', styleNegative: '', promptRules: '', lora: '', loraTrigger: '', loraStrength: 0.8 }
      }
      state.cardId = cardId
      if (cardId) await update(cardId, null, false)
      else version++
    },
    refChanged: cardId => update(cardId, null, true),
    save: (cardId, body) => update(cardId, { method: 'PUT', body }, true),
  }
}

// VN needs the whole cast once per card. A saved roster is newer than an
// outstanding read, including one already in progress when a dialog was opened.
export function createRosterReader({ api, roster, accept }) {
  const pending = new Map()
  function saved(cardId, media) {
    if (!cardId || !Array.isArray(media?.roster)) return
    pending.delete(cardId)
    accept(cardId, media.roster, media.cardSelf)
  }
  async function load(cardId, fresh = false) {
    if (!cardId) return
    if (pending.has(cardId)) return pending.get(cardId)
    if (!fresh && roster.has(cardId)) return
    if (!roster.has(cardId)) roster.set(cardId, [])
    const loading = api(`/api/cards/${cardId}/media`).catch(() => null)
      .then(media => {
        if (pending.get(cardId) === loading && (media || !fresh)) accept(cardId, media?.roster, media?.cardSelf)
      })
      .finally(() => {
        if (pending.get(cardId) === loading) pending.delete(cardId)
      })
    pending.set(cardId, loading)
    return loading
  }
  return { load, saved }
}
