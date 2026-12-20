import { deflateSync } from 'node:zlib'
import { crcOf } from '../server/update/zip.mjs'

// A tiny real RGB file to test the native decoder, with no external asset requests.
const u32 = n => Buffer.from(n.toString(16).padStart(8, '0'), 'hex')
export const png = () => {
  function chunk(kind, data) {
    const body = Buffer.concat([Buffer.from(kind), data])
    return Buffer.concat([u32(data.length), body, u32(crcOf(body))])
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
    chunk('IDAT', deflateSync(Buffer.from([0, 8, 80, 240]))), chunk('IEND', Buffer.alloc(0))])
}
