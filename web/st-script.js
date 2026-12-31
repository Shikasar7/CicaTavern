// @ts-check
// SillyTavern's script.js, as a card's Tavern Helper script imports it from beside SillyTavern's page
// (`import { isGenerating } from './script.js'`): only what such scripts read of it. It runs in the card's frame that
// imports it and asks that frame (web/compat.js) whether the open chat is writing a reply now.

/** Whether a reply is being written in the open chat now. */
export function isGenerating() {
  const asked = globalThis.__agentTavernGenerating
  return typeof asked === 'function' ? Boolean(asked()) : false
}
