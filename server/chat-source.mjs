// @ts-check
// Read the same UTF-8 JSON, not a different document format. For large CJK
// strings Node's native transcoder beats Buffer.toString, but transcoding
// the entire file at once would allocate an extra UTF-16 copy of the file.
import * as buffer from 'node:buffer'
import { open, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { StringDecoder } from 'node:string_decoder'

const BLOCK = 512 * 1024
const available = typeof buffer.transcode === 'function' && typeof buffer.isUtf8 === 'function' && typeof buffer.isAscii === 'function'

// Hold a potentially unfinished character (at most three bytes). Once a
// malformed sequence is seen, let Node's regular decoder handle the rest.
function boundary(data, end) {
  let pos = end - 1
  if (data[pos] < 0x80) return end
  while (pos > 0 && end - pos < 4 && (data[pos] & 0xc0) === 0x80) pos--
  const first = data[pos]
  const width = first >= 0xf0 ? 4 : first >= 0xe0 ? 3 : first >= 0xc0 ? 2 : 1
  return end - pos < width ? pos : end
}

async function textFrom(handle, hash) {
  const data = Buffer.allocUnsafe(BLOCK + 3)
  const parts = []
  let held = 0, fallback
  for (;;) {
    const { bytesRead } = await handle.read(data, held, BLOCK)
    if (!bytesRead) break
    const end = held + bytesRead
    if (hash) hash.update(data.subarray(held, end)) // do not hash a split character twice
    const cut = fallback ? end : boundary(data, end)
    const part = data.subarray(0, cut)
    if (fallback || !buffer.isUtf8(part)) {
      fallback ??= new StringDecoder('utf8')
      parts.push(fallback.write(data.subarray(0, end)))
      held = 0
    } else {
      parts.push(buffer.isAscii(part) ? part.toString('utf8') : buffer.transcode(part, 'utf8', 'utf16le').toString('utf16le'))
      held = end - cut
      if (held) data.copyWithin(0, cut, end)
    }
  }
  if (fallback) parts.push(fallback.end())
  else if (held) parts.push(data.toString('utf8', 0, held))
  return parts.join('')
}

// A list and its preview are separate requests. A restore or sync may have
// replaced the file even with the same size and mtime. Verify all bytes first.
export async function readChatText(file, { native, handoff, recent }) {
  if (recent) return recent.read(file, handoff)
  if (handoff?.value || !native || !available) {
    // The embedded Node may lack ICU. Decode one buffer, not a chain of
    // partial strings that JSON.parse has to flatten alongside the tree.
    const data = await readFile(file)
    if (handoff) {
      const digest = createHash('sha256').update(data).digest('hex')
      if (handoff.value && handoff.digest === digest) {
        handoff.hit = true
        return null
      }
      if (!handoff.value) handoff.digest = digest
    }
    return data.toString('utf8')
  }
  const handle = await open(file, 'r')
  try {
    if ((await handle.stat()).size < 2 * BLOCK) return await handle.readFile('utf8')
    const hash = handoff && createHash('sha256')
    const text = await textFrom(handle, hash)
    if (hash) handoff.digest = hash.digest('hex')
    return text
  } finally {
    await handle.close()
  }
}

// A positional read never reuses a stamp or lends out an open file. Check
// the bytes through EOF, including a possible append after the last block.
async function matches(file, original) {
  const handle = await open(file, 'r')
  try {
    if ((await handle.stat()).size !== original.length) return false
    const block = Buffer.allocUnsafe(BLOCK)
    let offset = 0
    for (;;) {
      const { bytesRead } = await handle.read(block, 0, BLOCK, offset)
      if (!bytesRead) return offset === original.length
      if (!block.subarray(0, bytesRead).equals(original.subarray(offset, offset + bytesRead))) return false
      offset += bytesRead
    }
  } finally {
    await handle.close()
  }
}

// Embedded Node already reads a single Buffer. Keep one immutable source
// briefly, never a writable tree. Every request still reads the current file.
export function createRecentChatText() {
  const lifetime = 3000
  const mb = 1024 * 1024
  let slot, timer

  function discard(file) {
    if (!slot || (file && file !== slot.file)) return
    clearTimeout(timer)
    slot = timer = null
  }

  async function read(file, handoff) {
    if (slot && Date.now() - slot.at >= lifetime) discard()
    const prior = slot
    if (prior?.file === file && await matches(file, prior.data)) {
      if (handoff?.value && handoff.ticket === prior.ticket) {
        handoff.hit = true
        return null
      }
      if (handoff && !handoff.value) handoff.ticket = prior.ticket
      return prior.text
    }
    discard(file)
    const data = await readFile(file)
    const text = data.toString('utf8')
    // Only a cold list may start a handoff. Repeated turn reads must not
    // reserve another source after each save. Count the backing allocation.
    if (!handoff || handoff.value) return text
    if (data.length >= mb && data.length <= 40 * mb && data.buffer.byteLength + 2 * text.length <= 80 * mb) {
      discard()
      slot = { file, data, text, ticket: Symbol(), at: Date.now() }
      handoff.ticket = slot.ticket
      timer = setTimeout(discard, lifetime)
      timer.unref()
    }
    return text
  }
  return { read, discard }
}
