// @ts-check
// Connections the workshop keeps open between its requests (an Android phone's report, 2026-12-07: 我的 and 关注 slow).
// Node 18 (the phone app's nodejs-mobile) does not keep connections by default (Node 19 does): each call to the backend
// paid a new TCP and TLS handshake. Two small pools, apart: the backend's (logging in, 我的发布, comments, avatars …)
// and the sources' small reads (listings, pictures, small files). A big download has its own way (openGet) and never
// holds these. Through a proxy, the proxy's agent as before (providers.mjs agentFor, kept alive too).
import http from 'node:http'
import https from 'node:https'
import { agentFor } from '../providers.mjs'

/** How long a connection waits unused before it is closed (a server may close one sooner: see staleReuse). */
export const IDLE_MS = 15_000
// `upload`: an upload's pieces (backend.mjs LANES), apart, so what else the workshop asks meanwhile waits for none of them.
const SIZES = { backend: 4, source: 6, upload: 4 }
const pools = new Map()

/** The agent for a request to `url`: the proxy's when there is one, else this pool's kept connections. */
export function keptAgent(url, proxy, pool = 'backend') {
  const viaProxy = agentFor(url, proxy)
  if (viaProxy) return viaProxy
  const key = `${pool}|${url.protocol}`
  if (!pools.has(key)) {
    const Agent = url.protocol === 'https:' ? https.Agent : http.Agent
    const size = SIZES[pool] ?? 4
    pools.set(key, new Agent({ keepAlive: true, maxSockets: size, maxFreeSockets: size, timeout: IDLE_MS }))
  }
  return pools.get(key)
}

/**
 * A request that failed on a connection kept from before, before any answer came: the server had closed it as it was
 * taken. Worth one more try with a new one, for a request that does the same when sent twice (not a POST).
 */
export function staleReuse(req, error, method = 'GET') {
  // GET and HEAD only: a PUT or DELETE (删账号、删评论、喜欢、关注) may have gone through before the connection dropped,
  // and asked again it answers 404 or 401, read as a failure (the release review on 5e29318).
  return Boolean(req?.reusedSocket) && ['ECONNRESET', 'EPIPE', 'ECONNABORTED'].includes(error?.code) && ['GET', 'HEAD'].includes(String(method).toUpperCase())
}
