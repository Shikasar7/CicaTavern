// Metheus and Nightmare Mobile as phone-drawing.mjs meets them, written from their sources of 2026-12-24
// (Metheus 0.13.0 LocalApi.kt, Nightmare Mobile 1.6.485 api/): the calls used, their answers and their refusals.
import { createServer } from 'node:http'

const listen = (handler, port = 0, host = '127.0.0.1') => new Promise((resolve, reject) => {
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(typeof body === 'string' ? body : JSON.stringify(body))
    handler({ method: req.method, url: req.url, headers: req.headers, body: text ? JSON.parse(text) : null }, send, res)
  })
  server.once('error', reject)
  server.listen(port, host, () => resolve({ port: server.address().port, close: () => new Promise(done => (server.close(done), server.closeAllConnections())) }))
})

/**
 * @param app.png - the picture it draws. app.model - on its screen. app.says - refuses with this ({ status, error }).
 *   app.busy - how many requests are answered busy first. app.slow - ms a picture takes. app.drops - cuts the connection.
 *   app.frozen - takes connections and answers nothing.
 */
export async function fakeMetheus({ png, port, ...start } = {}) {
  const app = { model: 'Anima Turbo', says: null, busy: 0, slow: 0, drops: false, frozen: false, seen: [], drawing: 0, most: 0, stopped: 0, ...start }
  let stop = null
  const served = await listen((req, send, res) => {
    if (app.frozen) return
    app.seen.push(req)
    if (req.url === '/health') return send(200, { status: 'ok', model: app.model })
    if (req.url === '/sdapi/v1/interrupt') {
      app.stopped += 1
      stop?.()
      return send(200, {})
    }
    if (req.url !== '/sdapi/v1/txt2img') return send(404, { error: `not found: ${req.method} ${req.url}` })
    if (app.drops) return res.destroy()
    const fail = (status, error) => send(status, { error, detail: error })
    if (app.says) return fail(app.says.status, app.says.error)
    if (app.busy > 0 || app.drawing) {
      app.busy -= 1
      return fail(409, 'busy: another generation is running')
    }
    app.drawing += 1
    app.most = Math.max(app.most, app.drawing)
    const done = error => {
      clearTimeout(timer)
      stop = null
      app.drawing -= 1
      if (error) return fail(500, error)
      if (!app.frozen) send(200, { images: [png.toString('base64')], parameters: {}, info: JSON.stringify({ prompt: req.body.prompt, seed: 7, sd_model_name: app.model }) })
    }
    const timer = setTimeout(done, app.slow)
    stop = () => done('stopped')
  }, port)
  return Object.assign(app, served)
}

/** @param app.models - [{ id, label, family }]; app.selected - the one picked in it; the rest as fakeMetheus. */
export async function fakeNightmare({ png, port, token = 'a1b2c3d4e5f6a1b2c3d4e5f6', ...start } = {}) {
  const app = {
    models: [{ id: 'anima_turbo', label: 'Anima Turbo', family: 'ANIMA' }, { id: 'My Model (v2)', label: 'My Model (v2)', family: 'SDXL' }, { id: 'wan22', label: 'Wan 2.2', family: 'WAN' }],
    selected: 'anima_turbo', token, busy: 0, slow: 0, seen: [], cancelled: 0, ...start,
  }
  const served = await listen((req, send) => {
    app.seen.push(req)
    if (req.url === '/info') return send(200, { app: 'nightmare', version: '1.6.485', api: 1, busy: false })
    if (req.headers.authorization !== `Bearer ${app.token}`) return send(401, { error: 'a token is needed: Settings → Advanced → API on the phone' })
    const drawing = app.models.filter(m => m.family !== 'WAN')
    if (req.url === '/models') return send(200, { models: app.models })
    if (req.url === '/sdapi/v1/sd-models') return send(200, drawing.map(m => ({ title: m.id, model_name: m.id, hash: null, sha256: null, filename: m.id, config: null })))
    if (req.url === '/cancel') {
      app.cancelled += 1
      return send(200, { cancelled: true })
    }
    if (req.url !== '/sdapi/v1/txt2img') return send(404, { error: `no such endpoint: ${req.url}` })
    if (app.busy > 0) {
      app.busy -= 1
      return send(409, { error: 'the app is rendering. Try again when it finishes' })
    }
    const model = req.body.override_settings?.sd_model_checkpoint ?? app.selected
    if (!drawing.some(m => m.id === model)) return send(400, { error: `no installed model "${model}". GET /sdapi/v1/sd-models lists them` })
    setTimeout(() => send(200, { images: [png.toString('base64')], parameters: req.body, info: JSON.stringify({ sd_model_name: model, seed: 7 }) }), app.slow)
  }, port)
  return Object.assign(app, served)
}

/** Another app on the port: Local Dream's backend answers /health with an empty 200 and knows nothing else. */
export const fakeLocalDream = (port, host) => listen((req, send) => send(req.url === '/health' ? 200 : 404, ''), port, host)
