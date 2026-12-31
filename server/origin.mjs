// @ts-check
// Who is behind the work under way. A ChatGPT 会员's quota is one person's (server/chatgpt/): what uses it asks here whether
// the player has just asked for this, the app does it by itself, or a card, script or plugin does, and whether it came from
// another device. Every request sets `remote` (http.mjs handle); the few places that start a model by themselves, or for a
// script, set `kind`. Other providers never ask.
//
// It follows the work through awaits, promises and timers. A queue that one request fills and another's loop empties has to
// keep each job's origin itself (novel-vn.mjs enqueue).
import { AsyncLocalStorage } from 'node:async_hooks'

const context = new AsyncLocalStorage()
const PLAYER = Object.freeze({ kind: 'user', remote: false })

/** { kind: 'user' | 'background' | 'scripts', remote } of the work under way. */
export const currentOrigin = () => context.getStore() ?? PLAYER

/** Runs fn, and everything it starts, with `patch` over the origin around it. */
export const runWithOrigin = (patch, fn) => context.run({ ...currentOrigin(), ...patch }, fn)
