// @ts-check
// 立绘微动 made in the app (plans/33): web/shared/live-make.js's sums off the page, so the dialog and the stage stay
// smooth while a picture is read. Plain arrays in and out (no OffscreenCanvas: old Android WebViews lack it); the page
// decodes and encodes the pictures. { id, op, args } → { id, result } or { id, error }.
import { liveOp } from './shared/live-make.js'

onmessage = ({ data: { id, op, args } }) => {
  try {
    const result = liveOp(op, args)
    const moved = [result?.depth?.buffer, result?.sway?.buffer, result?.image?.buffer].filter(Boolean)
    postMessage({ id, result }, /** @type {any} */ (moved)) // a worker's own postMessage: what is moved comes second
  } catch (error) {
    postMessage({ id, error: String(error?.message ?? error) })
  }
}
