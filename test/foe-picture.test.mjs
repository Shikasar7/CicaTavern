// A foe's picture in a fight (web/game-battle.js cutPicture): its plain background gone, the figure whole.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

/** The page's cutPicture in Node: '/x.js' imports read from web/, canvases that only note what is drawn on them. */
async function pageCut(pictures) {
  const web = new URL('../web/', import.meta.url).href
  register(`data:text/javascript,${encodeURIComponent(`export async function resolve(specifier, context, next) {
    return next(specifier.startsWith('/') && !specifier.startsWith('//') ? ${JSON.stringify(web)} + specifier.slice(1) : specifier, context)
  }`)}`)
  const drawn = []
  globalThis.document = {
    documentElement: { dataset: { uiLang: 'zh' }, classList: { toggle() {} }, style: { setProperty() {}, removeProperty() {} } },
    createElement: () => {
      const canvas = { width: 0, height: 0, pixels: null, toBlob: done => done(new Blob(['png'])) }
      canvas.getContext = () => ({
        drawImage: (source, ...at) => {
          canvas.pixels = source.pixels
          // The figure taken out of the picture: (x, y, width, height) first.
          if (at.length === 8) drawn.push(at.slice(0, 4))
        },
        getImageData: (x, y, width, height) => ({ data: canvas.pixels, width, height }),
        putImageData: () => {},
      })
      return canvas
    },
  }
  globalThis.addEventListener = () => {}
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {} })
  globalThis.MutationObserver = class { observe() {} }
  globalThis.fetch = async url => ({ ok: true, blob: async () => pictures[url] })
  globalThis.createImageBitmap = async picture => ({ ...picture, close() {} })
  const { cutPicture } = await import('../web/game-battle.js')
  return async url => {
    assert.ok(await cutPicture(url), 'cut out')
    return drawn.at(-1)
  }
}

/** A head `head` wide on a body 50 wide, from 10 down to the bottom of a 100 × 200 picture on white. */
function figure(head) {
  const pixels = new Uint8ClampedArray(100 * 200 * 4).fill(255)
  for (let y = 10; y < 200; y++) {
    const half = y < 10 + head ? head / 2 : 25
    for (let x = 0; x < 100; x++) if (Math.abs(x - 50) < half) pixels.set([60, 70, 120, 255], (y * 100 + x) * 4)
  }
  return { pixels, width: 100, height: 200 }
}

test('a foe drawn head to feet stands whole in a fight, its legs not cut off; one from the thighs up as it is', async () => {
  const cut = await pageCut({ '/whole': figure(22), '/half': figure(40) })
  for (const url of ['/whole', '/half']) {
    const [, y, , height] = await cut(url)
    assert.deepEqual([y, height], [10, 190], url)
  }
})
