// 更新了什么 (web/whatsnew.js): which versions' notes to show. Shared with the tests.

/** a < b → negative, a > b → positive; "1.10.0" after "1.9.2"; a missing part counts as 0. */
export function compareVersions(a, b) {
  const parts = value => String(value ?? '').split(/[.-]/).map(part => Number.parseInt(part, 10) || 0)
  const left = parts(a)
  const right = parts(b)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0)
    if (diff) return diff
  }
  return 0
}

/**
 * Two versions of a work published to the workshop, in the order the server takes them (server/update/release.mjs
 * compareVersions): x.y.z, a pre-release before its release (1.0.0-rc.1 before 1.0.0); one not written so before any.
 */
export function compareReleases(a, b) {
  const read = value => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9a-z.-]+))?$/i.exec(String(value ?? '').trim())
    return m ? [Number(m[1]), Number(m[2]), Number(m[3]), m[4] || null] : null
  }
  const x = read(a)
  const y = read(b)
  if (!x || !y) return x ? 1 : y ? -1 : 0
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1
  if (x[3] === y[3]) return 0
  if (!x[3]) return 1
  if (!y[3]) return -1
  return x[3] < y[3] ? -1 : 1
}

/** The release series a version belongs to: 1.8.1 → "1.8". */
export const seriesOf = version => String(version ?? '').split(/[.-]/).slice(0, 2).map(part => Number.parseInt(part, 10) || 0).join('.')

// Filter before deciding which versions are unread or available in the picker.
// A release may add something on just one platform.
export function notesForEdition(versions, edition) {
  return (Array.isArray(versions) ? versions : [])
    .map(entry => ({ ...entry, items: (entry.items ?? []).filter(item => !item.not?.includes(edition)) }))
    .filter(entry => entry.items.length)
}

/** Notes with pages, up to the one running. */
const shippedUpTo = (versions, current) => (Array.isArray(versions) ? versions : [])
  .filter(entry => entry?.version && Array.isArray(entry.items) && entry.items.length && compareVersions(entry.version, current) <= 0)

/**
 * A series' notes as they read, newest first: the latest fix, then the ones
 * before it, then the release (1.8.1, 1.8.0), up to the one running. A small
 * fix marked `"after": true` reads after the rest instead (2.2.0, then 2.2.1).
 */
export function seriesNotes(versions, version) {
  return shippedUpTo(versions, version)
    .filter(entry => seriesOf(entry.version) === seriesOf(version))
    .sort((a, b) => Boolean(a.after) - Boolean(b.after) || (a.after ? compareVersions(a.version, b.version) : compareVersions(b.version, a.version)))
}

/**
 * The notes due after an update: every version after the one last seen, up to
 * the one running. A series any of whose versions is due shows whole, newest
 * first (an update to 1.8.1 shows 1.8.1's pages, then 1.8.0's), newest series first. Seen
 * nothing yet: someone who already played (`returning`) gets the running
 * version's series; a new player nothing.
 * @param versions - notes.json's versions ({ version, items }).
 */
export function notesToShow(versions, { current, seen = '', returning = false } = {}) {
  const list = shippedUpTo(versions, current).sort((a, b) => compareVersions(b.version, a.version))
  const due = !seen
    ? (returning ? list.filter(entry => compareVersions(entry.version, current) === 0) : [])
    : list.filter(entry => compareVersions(entry.version, seen) > 0)
  const series = [...new Set(due.map(entry => seriesOf(entry.version)))]
  const notes = series.map(name => seriesNotes(list, list.find(entry => seriesOf(entry.version) === name).version))
  // A page recapping an earlier series ("recap": "1.8") stands for that series' pages.
  const recapped = new Set(notes.flat().flatMap(entry => entry.items.map(item => item?.recap).filter(Boolean).map(seriesOf)))
  return notes.filter((_, i) => !recapped.has(series[i])).flat()
}

/** The series there are notes for, up to the one running, newest first, each with its newest version: the picker in 更新了什么. */
export function shelfOf(versions, current) {
  const shelf = []
  for (const entry of shippedUpTo(versions, current).sort((a, b) => compareVersions(b.version, a.version))) {
    const series = seriesOf(entry.version)
    if (!shelf.some(item => item.series === series)) shelf.push({ series, version: entry.version })
  }
  return shelf
}
