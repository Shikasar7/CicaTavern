// The real workshop backend (its Worker from its own repository, with its test database, storage and mail) behind a local
// HTTP server, for the tests that go all the way: nothing here reaches the one online. Null where the repository is not.
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createApp } from '../../server/http.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
export const BACKEND_REPO = [process.env.CICATAVERN_BACKEND_REPO, path.resolve(ROOT, '..', 'cicatavern-workshop-backend'), path.resolve(ROOT, '..', '..', 'cicatavern-workshop-backend')]
  .find(dir => dir && existsSync(path.join(dir, 'src', 'proposals.js'))) ?? null
export const OWNER_TOKEN = 'owner-token-for-local-tests'

export async function scratch(t, name = 'tavern-backend-') {
  const dir = await mkdtemp(path.join(tmpdir(), name))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  return dir
}

/**
 * @param on - ({ method, path }) → 'lose' (done, and its answer lost), 'drop' (the connection cut before anything is
 *   done), { status, body } (answered so, nothing done), or nothing (the backend's own answer). Set any time.
 * → { env, url, seen: ['POST /v1/…'], set on }.
 */
export async function realBackend(t) {
  const load = rel => import(pathToFileURL(path.join(BACKEND_REPO, rel)).href)
  const [{ default: worker }, { createD1 }, { createR2 }, { createFakeMail }] = await Promise.all([load('src/index.js'), load('test/support/d1.js'), load('test/support/r2.js'), load('test/support/mail.js')])
  const env = { DB: createD1(), FILES: createR2(), MAIL: createFakeMail(), OWNER_TOKEN, SECRET: 'local-test-secret', PUBLIC_URL: 'http://127.0.0.1' }
  t.after(() => env.DB.close())
  const made = { env, seen: [], on: null, url: '' }
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const at = { method: req.method, path: new URL(req.url, 'http://x').pathname }
    made.seen.push(`${at.method} ${at.path}`)
    const way = made.on?.(at)
    if (way === 'drop') return req.socket.destroy()
    if (way?.status) {
      res.writeHead(way.status, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(way.body ?? {}))
    }
    const headers = new Headers({ 'cf-connecting-ip': '198.51.100.7' })
    for (const name of ['authorization', 'content-type', 'user-agent']) if (req.headers[name]) headers.set(name, req.headers[name])
    const request = new Request(new URL(req.url, 'http://127.0.0.1'), { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) })
    const response = await worker.fetch(request, env, { waitUntil() {} })
    const body = Buffer.from(await response.arrayBuffer())
    if (way === 'lose') return req.socket.destroy()
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  made.url = `http://127.0.0.1:${server.address().port}/v1`
  return made
}

/** The app on a data folder of its own, reading `sources`, its workshop at `backendUrl`; `version`: what it says it is, for what asks for a newer app. → { app, dataRoot, root, call, ok } */
export async function tavern(t, { sources, backendUrl, version = null }) {
  const dataRoot = await scratch(t, 'tavern-app-')
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { ...(sources ? { sources } : { sources: [] }), ...(version ? { testAppVersion: version } : {}), backend: [backendUrl] } })
  const server = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? await res.json() : null }
  }
  const ok = async (pathname, options) => {
    const answer = await call(pathname, options)
    if (!(answer.status >= 200 && answer.status < 300)) throw new Error(`${pathname} → ${answer.status} ${JSON.stringify(answer.body)}`)
    return answer.body
  }
  await ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await ok('/api/workshop/agree', { method: 'POST', body: {} })
  return { app, dataRoot, root, call, ok }
}

/** Logged in at the local backend by its own mail, under `handle`. */
export async function login(app, env, email, handle) {
  const { ticket } = await app.ok('/api/workshop/login/email', { method: 'POST', body: { email } })
  const code = /验证码 (\d{6})/.exec(env.MAIL.messages.at(-1).text)[1]
  await app.ok('/api/workshop/login/verify', { method: 'POST', body: { ticket, code } })
  await app.ok('/api/workshop/me', { method: 'PUT', body: { handle } })
}
