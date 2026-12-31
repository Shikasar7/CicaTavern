// @ts-check
// 用量's window: what is asked for and with which filters. The dashboard itself is usage.js.
import { renderUsage, renderUsageFilters, usageKind } from '/usage.js'

export function createUsageWindow({ ui, guard, api, $, labelOf }) {
  const USAGE_KIND_KEY = 'cicatavern.usageKind'
  let usageAsked = 0
  /** One filter picked (value null: all of it), or with no key all of them cleared. */
  function pickUsage(key, value = null) {
    if (!key) ui.usageOnly = { kind: null, model: null, card: null, chat: null }
    // Another card: the chat picked is not one of its.
    else ui.usageOnly = { ...ui.usageOnly, [key]: value, ...(key === 'card' && value !== null ? { chat: null } : {}) }
    try {
      if (ui.usageOnly.kind === null) localStorage.removeItem(USAGE_KIND_KEY)
      else localStorage.setItem(USAGE_KIND_KEY, ui.usageOnly.kind)
    } catch {}
    loadUsage()
  }
  const loadUsage = guard(async () => {
    const asked = ++usageAsked
    const query = new URLSearchParams({ days: ui.usageDays })
    for (const [key, value] of Object.entries(ui.usageOnly)) if (value !== null) query.set(key, value)
    const [data, status] = await Promise.all([api(`/api/usage?${query}`), api('/api/status').catch(() => null)])
    if (status?.rateLimit) ui.rateLimit = status.rateLimit
    // Another pick was made meanwhile: its answer is the one to show, whichever comes last.
    if (asked !== usageAsked) return
    renderUsageFilters($('usage-filters'), data.filters, ui.usageOnly, { chatId: ui.chat?.id ?? null, onPick: pickUsage })
    renderUsage($('usage-body'), data, ui.rateLimit, labelOf, { subscription: ui.features?.subscription !== false, narrowed: Object.values(ui.usageOnly).some(value => value !== null) })
  })

  function openUsage() {
    try {
      ui.usageOnly.kind = usageKind(localStorage.getItem(USAGE_KIND_KEY))
    } catch {}
    for (const b of $('usage-range').querySelectorAll('button')) b.setAttribute('aria-pressed', String(Number(b.dataset.days) === ui.usageDays))
    $('usage-dialog').showModal()
    loadUsage()
  }

  return { openUsage, loadUsage }
}
