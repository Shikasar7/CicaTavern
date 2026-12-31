// @ts-check
// One snapshot for the chat and its stacked editors. An ordinary open can share a
// pending read; after a write, a read started before it must never win the race.
import { t } from '/i18n.js'

export let catalog = { choices: [], named: [], defaultModel: '', revision: 0 }
let fingerprint
let pending

export function loadCatalog(api, fresh = false) {
  if (pending && !fresh) return pending
  const request = api('/api/models').then(data => {
    if (pending !== request) return pending
    publish(data ?? {})
  }, error => {
    if (pending !== request) return pending
    // On an ordinary open keep the last good list. After a write it is known
    // to be stale: do not leave deleted entries available if the read fails.
    if (fresh) {
      publish({ choices: [], defaultModel: '' })
      throw error
    }
  }).finally(() => {
    if (pending === request) pending = null
  })
  pending = request
  return request
}

/** @param {{ choices?: any[], defaultModel?: string, reasoning?: any }} data */
function publish({ choices = [], defaultModel = '', reasoning }) {
  // A different ID can have the same label. Changes to search and reasoning
  // also affect the chat controls, even with exactly the same names.
  const key = JSON.stringify([defaultModel, choices, reasoning])
  if (fingerprint === key) return
  fingerprint = key
  catalog = { choices, defaultModel, reasoning, revision: catalog.revision + 1, named: choices.filter(m => m.id.includes('/') && !m.storyOnly) }
  for (const node of document.querySelectorAll('[data-model-picker]')) {
    if (node.isConnected) node.dispatchEvent(new Event('catalogchange'))
  }
}

// Attach to the control, not window: removing a row drops its listener too.
export function watchModels(node, update) {
  node.dataset.modelPicker = ''
  node.addEventListener('catalogchange', update)
  return node
}

// Rebuild just a derived control (retry, reading), never the surrounding form.
export function modelPart(draw) {
  const node = draw() ?? Object.assign(document.createElement('span'), { hidden: true })
  return watchModels(node, () => node.replaceWith(modelPart(draw)))
}

const modelLabel = m => `${m.group} · ${m.label}`

// Keep a missing explicit reference visible, but never offer it as a new pick.
// Replacing options on every poll would close the popup under the user's mouse.
export function fillToolModels(select, el, current, actions, label = modelLabel) {
  const { named, defaultModel } = catalog
  const known = named.find(m => m.id === defaultModel)
  select.replaceChildren(
    el('option', { value: '', selected: !current, text: known ? t`默认模型（${label(known)}）` : t`默认模型（还没选）` }),
    ...named.map(m => el('option', { value: m.id, selected: m.id === current, text: label(m) })),
    ...(current && !named.some(m => m.id === current)
      ? [el('option', { value: current, selected: true, disabled: true, text: t`${current}（不可用）` })]
      : []),
    ...actions.filter(Boolean),
  )
}
