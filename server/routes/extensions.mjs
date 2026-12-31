// @ts-check
// 扩展 (server/extensions.mjs) over HTTP. The files themselves, /extensions/<id>/<print>/…, are served in http.mjs.
export function extensionRoutes(extensions) {
  const device = url => url.searchParams.get('device') ?? ''
  return [
    ['GET', /^\/api\/extensions$/, (_, __, url) => extensions.view(device(url))],
    ['POST', /^\/api\/extensions\/inspect$/, (_, body) => extensions.inspect(body ?? {})],
    ['POST', /^\/api\/extensions$/, (_, body) => extensions.install(body ?? {})],
    ['POST', /^\/api\/extensions\/start$/, (_, body) => extensions.start(body ?? {})],
    ['PUT', /^\/api\/extensions\/device$/, (_, body) => extensions.setDevice(body ?? {})],
    ['DELETE', /^\/api\/extensions\/([a-z0-9-]+)$/, ([id], _, url) => extensions.remove(id, { device: device(url) })],
    ['POST', /^\/api\/extensions\/([a-z0-9-]+)\/undo$/, ([id], body) => extensions.unremove(id, body ?? {})],
    ['POST', /^\/api\/extensions\/([a-z0-9-]+)\/back$/, ([id], body) => extensions.back(id, body ?? {})],
    ['GET', /^\/api\/extensions\/([a-z0-9-]+)\/storage$/, ([id]) => extensions.storage(id)],
    ['PUT', /^\/api\/extensions\/([a-z0-9-]+)\/storage$/, ([id], body) => extensions.store(id, body ?? {})],
  ]
}
