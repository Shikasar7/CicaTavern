// @ts-check
// What code in a frame or a sandbox can find out about the CicaTavern object it was given (plans/75 第 6 节): the version
// of the interface, and whether this app has a member of it here. The same in all of them: the page's frames
// (web/compat.js), a plugin's overlay (web/plugin-overlays.js), the server's sandboxes (server/card-scripts.mjs,
// server/transport.mjs). The rules for changing the interface: docs/plugin-guide.md「接口版本和弃用」.

/**
 * CicaTavern.apiVersion: a whole number, apart from the app's version. One up, once, in each release that adds to the
 * interface or changes what a member does; a release that leaves it alone keeps the number.
 */
export const API_VERSION = 3

/** The app version that first had writing presets, personas, cards and lorebooks, slash commands and CicaTavern.changes (plans/86). Out: it stays. */
export const EXTEND_SINCE = '4.0.0'

/**
 * The app version that first has what plans/91 adds (a plugin's own compaction, picking the memories, background tasks):
 * one place, for the abilities and the members alike. An `@api-meta` line writes "since": "SINCE_4_0_1" (api-lines.js puts the version in).
 */
export const SINCE_4_0_1 = '4.0.1'

/**
 * CicaTavern.has(name): whether `api` has the member, by its path ('scriptWindow.open'). Of what is there, not of what may
 * be called: a plugin that did not declare the ability still gets true. Never throws. Self-contained: serialised with
 * toString() into the frames and the sandboxes.
 */
export function hasMember(api, name) {
  if (typeof name !== 'string') return false
  let at = api
  for (const part of name.split('.')) {
    if (at === null || typeof at !== 'object' || !Object.prototype.hasOwnProperty.call(at, part)) return false
    at = at[part]
  }
  return true
}
