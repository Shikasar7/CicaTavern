// 立绘 cut-out (web/shared/cutout.js): the plain background goes, the figure and what is inside it stay.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cutOut, endsAtThigh, headShare, isFigure, blackBars } from '../web/shared/cutout.js'

/** A width × height picture filled by paint(x, y) → [r, g, b]. */
function picture(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y)
      data.set([r, g, b, 255], (y * width + x) * 4)
    }
  }
  return { data, width, height }
}
const alphaAt = (image, x, y) => image.data[(y * image.width + x) * 4 + 3]

const WHITE = [252, 251, 253]
const ROBE = [40, 43, 47]

test('a figure on white: the white around it goes, a white collar inside its outline stays', () => {
  // A dark robe from the middle to the bottom edge, wide at the bottom, a white collar in it.
  const image = picture(60, 80, (x, y) => {
    const half = 8 + y / 4
    if (y < 15 || Math.abs(x - 30) > half) return WHITE
    return y > 30 && y < 34 && Math.abs(x - 30) < 3 ? WHITE : ROBE
  })
  const result = cutOut(image)
  assert.equal(result.ok, true)
  assert.equal(alphaAt(image, 2, 2), 0)
  assert.equal(alphaAt(image, 30, 50), 255)
  assert.equal(alphaAt(image, 30, 32), 255, 'the collar is enclosed by the robe')
  assert.deepEqual(result.box, { x: 3, y: 15, width: 55, height: 65 })
})

test('wide sleeves fill the lower edges: the background is still told from the top', () => {
  const image = picture(60, 80, (x, y) => (y < 20 || (y < 40 && Math.abs(x - 30) > 10) ? WHITE : ROBE))
  assert.equal(cutOut(image).ok, true)
  assert.equal(alphaAt(image, 0, 79), 255, 'the robe at the bottom corner stays')
  assert.equal(alphaAt(image, 0, 0), 0)
})

test('white stockings running off the bottom edge stay; the white between the legs goes', () => {
  // A robe, below it two outlined legs to the bottom edge, each a white stocking shaded grey towards its
  // sides and top (wider than an outline is looked for), the background showing between them.
  const GREY = [205, 205, 210]
  const legs = [22, 58]
  const image = picture(80, 100, (x, y) => {
    if (y < 15) return WHITE
    if (y < 55) return Math.abs(x - 40) <= 30 ? ROBE : WHITE
    const centre = legs.find(c => Math.abs(x - c) <= 14)
    if (centre === undefined) return WHITE
    if (Math.abs(x - centre) === 14) return ROBE
    return Math.abs(x - centre) <= 3 && y >= 65 ? WHITE : GREY
  })
  const result = cutOut(image)
  assert.equal(result.ok, true)
  assert.equal(alphaAt(image, 2, 2), 0, 'the background')
  assert.equal(alphaAt(image, 40, 90), 0, 'between the legs, ended by their outlines')
  assert.equal(alphaAt(image, 22, 90), 255, 'the stocking, ended by its own shading')
  assert.equal(alphaAt(image, 58, 99), 255)
})

test('background along the top cut off by a pale figure without an outline still goes', () => {
  // A pale grey headdress column up to the top edge splits the white in two; the smaller part still goes.
  const PALE = [200, 200, 205]
  const image = picture(80, 80, (x, y) => (x >= 52 && x <= 60 && y < 40 ? PALE : y >= 40 && Math.abs(x - 50) <= 18 ? ROBE : WHITE))
  assert.equal(cutOut(image).ok, true)
  assert.equal(alphaAt(image, 70, 5), 0)
  assert.equal(alphaAt(image, 56, 5), 255, 'the headdress')
})

test('letterbox bars go with the background; a scenic picture is left alone; a cut-out one is kept', () => {
  const barred = picture(60, 80, (x, y) => (y < 4 || y > 75 ? [0, 0, 0] : Math.abs(x - 30) < 10 && y > 20 ? ROBE : WHITE))
  assert.equal(cutOut(barred).ok, true)
  assert.equal(alphaAt(barred, 30, 1), 0)
  assert.equal(alphaAt(barred, 5, 40), 0)
  const scenic = picture(60, 80, (x, y) => [(x * 37) % 255, (y * 53) % 255, ((x + y) * 11) % 255])
  const busy = cutOut(scenic)
  assert.deepEqual([busy.ok, busy.why], [false, 'busy'], 'says why, for the page to tell the player')
  assert.equal(alphaAt(scenic, 0, 0), 255, 'untouched')
  const clear = picture(10, 10, () => ROBE)
  for (let x = 0; x < 10; x++) clear.data[x * 4 + 3] = 0
  assert.equal(cutOut(clear).ok, true)
})

test("a picture with too little background, or a figure the background's colour, is not used and says why", () => {
  const why = image => {
    const { ok, why } = cutOut(image)
    return [ok, why]
  }
  // The robe fills all but a thin white band at the top and down the upper sides.
  assert.deepEqual(why(picture(60, 80, (x, y) => (y < 2 || (y < 20 && (x < 2 || x > 57)) ? WHITE : ROBE))), [false, 'fill'])
  // A pale figure on white: nearly everything is taken for background.
  assert.deepEqual(why(picture(60, 80, (x, y) => (Math.abs(x - 30) < 2 && y > 70 ? ROBE : WHITE))), [false, 'faint'])
  assert.deepEqual(why(picture(60, 80, (x, y) => (Math.abs(x - 30) < 12 && y > 20 ? ROBE : WHITE))), [true, ''])
})

test('a figure running off the top and one side, its colour as much of the edge as the white: the white goes, not the figure', () => {
  // A shirt over the right half of the top and all the way down the right side, a little more of the edge than the white.
  const SHIRT = [145, 160, 213]
  const image = picture(60, 80, (x, y) => (x >= 28 && y < 70 ? SHIRT : WHITE))
  const result = cutOut(image)
  assert.equal(alphaAt(image, 2, 2), 0, 'the white background')
  assert.equal(alphaAt(image, 50, 10), 255, 'the shirt stays')
  // Cut off by the frame all down one side: not used as a 立绘 on the stage.
  assert.deepEqual([result.ok, result.why], [false, 'edge'])
})

test('a second background colour left down a side after the white has gone: not used, and says so', () => {
  // As a real 立绘 came out: white on the left, a pale blue panel down the right, the figure between.
  const PANEL = [150, 165, 215]
  const image = picture(60, 80, (x, y) => (Math.abs(x - 28) < 10 && y > 15 ? ROBE : x >= 42 ? PANEL : WHITE))
  const { ok, why } = cutOut(image)
  assert.deepEqual([ok, why], [false, 'edge'])
})

test('specks and splashes painted on the white go; the figure and a sword held apart from it stay', () => {
  const SPLASH = [200, 120, 160]
  const image = picture(80, 100, (x, y) => {
    if (y >= 20 && Math.abs(x - 40) <= 12) return ROBE // the figure, down to the bottom edge
    if (y >= 30 && y < 70 && x >= 58 && x < 62) return ROBE // a sword beside it, not touching
    if ((x - 15) ** 2 + (y - 15) ** 2 < 6) return SPLASH // a speck in the white
    if (y >= 85 && x < 8) return SPLASH // a patch at the bottom corner
    return WHITE
  })
  const result = cutOut(image)
  assert.equal(result.ok, true)
  assert.equal(alphaAt(image, 15, 15), 0, 'the speck')
  assert.equal(alphaAt(image, 3, 95), 0, 'the patch at the frame')
  assert.equal(alphaAt(image, 40, 60), 255, 'the figure')
  assert.equal(alphaAt(image, 60, 50), 255, 'the sword')
})

test('how big a figure\'s head is beside it: a whole figure\'s about an eighth, one from the thighs up a fifth', () => {
  // A head (round, `head` wide) on a body `body` wide, standing on the bottom edge of a 100 × 200 picture.
  const figure = (head, body) => picture(100, 200, (x, y) => {
    if (y < 10) return WHITE
    if (y < 10 + head) return Math.abs(x - 50) < head / 2 ? ROBE : WHITE
    return Math.abs(x - 50) < body / 2 ? ROBE : WHITE
  })
  const share = image => headShare(image, cutOut(image).box)
  // Head to feet: a head 22 high and wide on a 190-high figure.
  const whole = share(figure(22, 50))
  assert.ok(whole > 0.1 && whole < 0.125, String(whole))
  assert.equal(endsAtThigh(whole), true)
  // Thighs up: the head 40 wide, though the figure is as tall and narrow.
  const half = share(figure(40, 50))
  assert.ok(half > 0.19 && half < 0.22, String(half))
  assert.equal(endsAtThigh(half), false)
  assert.equal(headShare(figure(22, 50), { x: 0, y: 0, width: 0, height: 0 }), 0)
})

test('who stands from the thighs up: as asked, else by the head, someone\'s whole figures all as their usual one', () => {
  // The heads of one card's whole figures (2026-12-30), one from the thighs up at the end.
  const heads = [0.1146, 0.1389, 0.1451, 0.1471, 0.2]
  assert.deepEqual(heads.map(head => endsAtThigh(head)), [true, true, false, false, false], 'each by itself, as before')
  assert.deepEqual(heads.map(head => endsAtThigh(head, { usual: 0.1146 })), [true, true, true, true, false])
  assert.deepEqual(heads.map(head => endsAtThigh(head, { usual: 0.1471 })), [false, false, false, false, false])
  // The usual one from the thighs up says nothing of a whole figure.
  assert.deepEqual(heads.map(head => endsAtThigh(head, { usual: 0.2 })), [true, true, false, false, false])
  assert.deepEqual(heads.map(head => endsAtThigh(head, { whole: true, usual: 0.1146 })), [false, false, false, false, false])
  assert.deepEqual(heads.map(head => endsAtThigh(head, { whole: false, usual: 0.1471 })), [true, true, true, true, false])
  assert.equal(endsAtThigh(0, { whole: false }), false, 'no head, no figure')
})

test("the background's own white closed in by the figure goes; a blouse in a white of its own stays unless gaps are asked", () => {
  // The robe again, with a window in it of the background's white (an arm on the hip), a patch of a white
  // a little off it (a blouse), and a speck too small to be either.
  const BLOUSE = [247, 247, 249]
  const make = () => picture(60, 80, (x, y) => {
    const half = 8 + y / 4
    if (y < 15 || Math.abs(x - 30) > half) return WHITE
    if (y > 25 && y < 35 && Math.abs(x - 30) < 5) return WHITE
    if (y > 45 && y < 55 && Math.abs(x - 30) < 5) return BLOUSE
    return y === 62 && Math.abs(x - 30) < 2 ? WHITE : ROBE
  })
  const plain = make()
  assert.equal(cutOut(plain).ok, true)
  assert.equal(alphaAt(plain, 30, 30), 0, 'the window: the same white as the background around')
  assert.equal(alphaAt(plain, 30, 50), 255, 'the blouse')
  assert.equal(alphaAt(plain, 30, 62), 255, 'too small to be a gap')
  assert.equal(alphaAt(plain, 30, 70), 255)
  const asked = make()
  assert.equal(cutOut(asked, { gaps: true }).ok, true)
  assert.equal(alphaAt(asked, 30, 30), 0)
  assert.equal(alphaAt(asked, 30, 50), 0, 'gaps: any flat white the fill could not reach')
  assert.equal(alphaAt(asked, 30, 62), 255)
})

test('black bands a picture was padded with: at both ends alike, not a dark corner or a dark picture', () => {
  const picture = (width, height, black) => {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4
        data.set(black(x, y) ? [0, 0, 0, 255] : [200, 200, 205, 255], at)
      }
    }
    return { width, height, data }
  }
  assert.deepEqual(blackBars(picture(20, 40, (_, y) => y < 5 || y >= 34)), { top: 5, bottom: 6, left: 0, right: 0 })
  assert.deepEqual(blackBars(picture(40, 20, x => x < 4 || x >= 36)), { top: 0, bottom: 0, left: 4, right: 4 })
  assert.equal(blackBars(picture(20, 40, () => false)), null)
  assert.equal(blackBars(picture(20, 40, (_, y) => y < 5)), null, 'at one end only: part of the picture')
  assert.equal(blackBars(picture(20, 40, (_, y) => y < 2 || y >= 38)), null, 'too thin to be padding')
  assert.equal(blackBars(picture(20, 40, (x, y) => (y < 5 || y >= 35) && x > 0)), null, 'not from edge to edge')
  assert.equal(blackBars(picture(20, 40, () => true)), null, 'all of it dark')
})

test('a figure painted without line art: the white between bare legs goes; white stockings shaded grey stay', () => {
  const SKIN = [238, 205, 186]
  const GREY = [205, 205, 210]
  const figure = leg => picture(80, 100, (x, y) => {
    if (y < 15) return WHITE
    if (y < 55) return Math.abs(x - 40) <= 30 ? ROBE : WHITE
    const centre = [22, 58].find(c => Math.abs(x - c) <= 12)
    return centre === undefined ? WHITE : leg(Math.abs(x - centre), y)
  })
  const bare = figure(() => SKIN)
  assert.equal(cutOut(bare).ok, true)
  assert.equal(alphaAt(bare, 40, 90), 0, 'between the bare legs: ended by skin, no line')
  assert.equal(alphaAt(bare, 22, 95), 255, 'the leg')
  const stockings = figure((off, y) => (off <= 6 && y >= 62 ? WHITE : GREY))
  assert.equal(cutOut(stockings).ok, true)
  assert.equal(alphaAt(stockings, 58, 95), 255, 'a stocking, ended by its own grey')
  assert.equal(alphaAt(stockings, 22, 99), 255)
})

test("what is left is one figure, or a title's letters and ornaments: a card's picture is a 立绘 only as the first", () => {
  // On nothing already, as a card's picture may be.
  const clear = (width, height, inked) => {
    const image = picture(width, height, () => ROBE)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (!inked(x, y)) image.data[(y * width + x) * 4 + 3] = 0
    return image
  }
  const body = (x, y) => (x - 150) ** 2 + (y - 90) ** 2 < 55 ** 2 || (Math.abs(x - 150) < 22 && y > 130 && y < 180) || (y > 170 && Math.abs(x - 150) < 70 + (y - 170) * 0.1)
  assert.equal(isFigure(clear(300, 500, body)), true, 'running off the bottom edge too')
  assert.equal(isFigure(clear(300, 500, (x, y) => body(x, y) || (x > 285 && y % 60 < 30))), true, 'a little lettering beside them')
  // Slanted strokes all over, and rings joined to one another by thin lines.
  const letters = (x, y) => { const u = (x + y * 0.3) % 70; const v = (y + x * 0.2) % 90; return (u > 10 && u < 50 && v > 15 && v < 28) || (u > 24 && u < 36 && v > 15 && v < 75) }
  assert.equal(isFigure(clear(300, 500, letters)), false)
  assert.equal(isFigure(clear(300, 500, (x, y) => Math.abs(Math.hypot(x % 100 - 50, y % 100 - 50) - 46) < 4)), false, 'joined, but no body in them')
  assert.equal(isFigure(clear(50, 50, () => false)), false)
})
