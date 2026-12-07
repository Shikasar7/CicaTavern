// The creator kit's stand-in for 'quickjs-emscripten' (scripts/creator-kit.mjs build): QuickJS (about 1 MB of wasm)
// is not in the bundle. Installed beside the tool (npm i quickjs-emscripten), it is used; otherwise getQuickJS throws
// and the card checks that need it are skipped (the tool says so). Loaded when first asked for (no top-level await:
// the bundle's modules wait on each other in cycles).
const name = 'quickjs-emscripten'
let real = null

export const getQuickJS = async () => {
  real ??= await import(name).catch(() => null)
  if (!real) throw new Error('QuickJS is not installed')
  return real.getQuickJS()
}
export const shouldInterruptAfterDeadline = deadline => (real ? real.shouldInterruptAfterDeadline(deadline) : () => true)
