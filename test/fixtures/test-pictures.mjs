// Pictures for the tests that look at them (web/zoom-view.js): PNGs drawn here, of any size, that show where their edges
// are (a red border), their middle (a white cross) and their quarters (a dot of its own colour in each), so a screenshot
// tells whether all of it is in view, or which part.
import { deflateSync } from 'node:zlib'

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc = bytes => {
  let c = 0xffffffff
  for (const byte of bytes) c = TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type, data) => {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, tail])
}

/** A width × height PNG: a sky-to-dusk gradient, a grid every 100 px, a red border, a white cross in the middle, dots in the quarters. */
export function testPicture(width, height, tint = 0) {
  const rows = Buffer.alloc((width * 3 + 1) * height)
  const dots = [[0.25, 0.25, [255, 210, 40]], [0.75, 0.25, [60, 220, 120]], [0.25, 0.75, [80, 160, 255]], [0.75, 0.75, [230, 90, 230]]]
  const r = Math.max(12, Math.min(width, height) * 0.06)
  for (let y = 0; y < height; y++) {
    const at = y * (width * 3 + 1)
    rows[at] = 0
    for (let x = 0; x < width; x++) {
      let c = [Math.round(40 + (x / width) * 120 + tint) % 256, Math.round(60 + (y / height) * 80), Math.round(150 - (x / width) * 60)]
      if (x % 100 < 2 || y % 100 < 2) c = c.map(v => Math.min(255, v + 50))
      for (const [fx, fy, colour] of dots) if (Math.hypot(x - fx * width, y - fy * height) < r) c = colour
      if (Math.abs(x - width / 2) < 3 && Math.abs(y - height / 2) < r * 1.5) c = [255, 255, 255]
      if (Math.abs(y - height / 2) < 3 && Math.abs(x - width / 2) < r * 1.5) c = [255, 255, 255]
      if (x < 10 || y < 10 || x >= width - 10 || y >= height - 10) c = [235, 30, 30]
      rows[at + 1 + x * 3] = c[0]
      rows[at + 2 + x * 3] = c[1]
      rows[at + 3 + x * 3] = c[2]
    }
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 2
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

export const dataUrl = png => `data:image/png;base64,${png.toString('base64')}`
