// @ts-check
// Only for the allowlisted application's JS and CSS. The caller authenticates
// and reads the current bytes first; do not use this for boot HTML, user assets,
// a dynamic frame, API JSON or an event stream.
import { createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

const gzipBytes = promisify(gzip)

function acceptsGzip(accept, preferred) {
  let gzip, wildcard, identity
  for (const item of String(accept ?? '').toLowerCase().split(',')) {
    const [name, q] = item.trim().split(/\s*;\s*q\s*=\s*/)
    const quality = q === undefined ? 1 : Number(q)
    if (name === 'gzip') gzip = quality
    if (name === '*') wildcard = quality
    if (name === 'identity') identity = quality
  }
  const allowed = gzip ?? wildcard ?? 0
  return allowed > 0 && allowed <= 1 && allowed >= (identity ?? 0) && (preferred || identity === 0)
}

export async function sendStaticCode(req, res, body, type, { cors = false, compress = true } = {}) {
  const zip = acceptsGzip(req.headers['accept-encoding'], compress && body.length >= 2048)
  // Derive the validator from the bytes, not a version string or a file's
  // timestamp. Two builds can share both a version and a URL.
  const tag = '"' + createHash('sha256').update(body).digest('base64url') + (zip ? '-gz"' : '-raw"')
  const headers = {
    'content-type': type,
    'cache-control': 'no-cache',
    etag: 'W/' + tag,
    vary: 'Accept-Encoding',
    ...(cors ? { 'access-control-allow-origin': '*' } : {}),
  }
  const tags = req.headers['if-none-match']
  if (tags && tags.split(',').some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === tag)) {
    res.writeHead(304, headers)
    res.end()
    return
  }
  const data = zip ? await gzipBytes(body, { level: 1 }) : body
  res.writeHead(200, { ...headers, 'content-length': data.length, ...(zip ? { 'content-encoding':'gzip' } : {}) })
  res.end(data)
}
