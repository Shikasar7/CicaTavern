// @ts-check
// Both books travel under the existing rules checkbox, never with a new pack version.
export function packGameplay(rulebooks, simbooks, record) {
  async function portable(cardId) {
    // The book as it travels (no pictures); null for a card that never had one.
    const rules = await rulebooks.portable(cardId).catch(() => null)
    // 模拟经营 is rules too: ticked with them, or by itself on a card that has only that.
    const sim = await simbooks?.portable(cardId).catch(() => null)
    return { rules, sim }
  }

  function fields({ rules, sim }) {
    return { ...(rules ? { rules } : {}), ...(sim ? { sim } : {}) }
  }

  async function apply(cardId, manifest) {
    let changed = false
    if (manifest.rules && typeof manifest.rules === 'object' && !Array.isArray(manifest.rules)) {
      // Over the rules the card has (a new card got them from its file already; one updated in place kept its own).
      // A foe the card has a picture of keeps it.
      await rulebooks.change(cardId, current => {
        const { foes: packed, ...rest } = manifest.rules
        const foes = Object.fromEntries(Object.entries(record(packed)).map(([name, foe]) => [name, { ...record(foe), ...(current.foes[name]?.file ? { file: current.foes[name].file } : {}) }]))
        return { ...rest, foes: { ...current.foes, ...foes } }
      })
      changed = true
    }

    // The 模拟经营 likewise: a new version of a card brings its venue as its author has it now.
    if (simbooks && manifest.sim && typeof manifest.sim === 'object' && !Array.isArray(manifest.sim)) {
      await simbooks.replace(cardId, manifest.sim)
      changed = true
    }

    return changed
  }

  return { portable, fields, apply }
}
