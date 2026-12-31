// @ts-check
// The server sends one JSON "data: " line per event. The last (done) line
// can span hundreds of network chunks. Scan each new character once, rather
// than flattening and searching the entire growing prefix on each read.
export function turnFrames() {
  let pieces = []
  let data = null
  return function* feed(chunk) {
    let start = 0
    for (;;) {
      const end = chunk.indexOf('\n', start)
      if (end === -1) {
        if (start < chunk.length) pieces.push(chunk.slice(start))
        return
      }
      let line = chunk.slice(start, end)
      start = end + 1
      if (pieces.length) {
        pieces.push(line)
        line = pieces.join('')
        pieces = []
      }
      if (line.endsWith('\r')) line = line.slice(0, -1)
      if (!line) {
        const complete = data
        data = null
        if (complete !== null) yield JSON.parse(complete)
      } else if (data === null && line.startsWith('data: ')) {
        data = line.slice(6)
      }
    }
  }
}
