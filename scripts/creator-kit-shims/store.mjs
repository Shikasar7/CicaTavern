// The creator kit's stand-in for server/store.mjs (scripts/creator-kit.mjs build): the checks use only httpError and
// newId from it; nothing of the app's data folder, settings or saving goes into the tool. What else the bundled modules
// import from the store is here so the bundle links, and throws if it is ever called.
import { randomUUID } from 'node:crypto'

export function newId() {
  return randomUUID().replace(/-/g, '').slice(0, 16)
}

export function httpError(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

const notInTheKit = name => () => {
  throw new Error(`${name}: not in the creator kit`)
}
export const readJsonFile = notInTheKit('readJsonFile')
export const writeJson = notInTheKit('writeJson')
