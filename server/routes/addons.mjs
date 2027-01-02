// @ts-check
// 官方附加包 (server/addons.mjs) over HTTP. A phone that is connected sees what there is; what this computer runs is
// changed on this computer, as its updates are.
import { msg } from '../i18n.mjs'
import { refused } from '../addon-format.mjs'

/** @param {any} addons @returns {any[]} */
export function addonRoutes(addons) {
  /** @param {(ids: any, body: any) => Promise<any>} work */
  const here = work => async (/** @type {any} */ ids, /** @type {any} */ body, /** @type {any} */ _url, /** @type {{ local: boolean }} */ { local }) => {
    if (!local) throw refused('LOCAL_ONLY', msg`附加包只能在运行 CicaTavern 的电脑上安装和改动`, 403)
    return { ...(await work(ids, body ?? {})), local }
  }
  return [
    ['GET', /^\/api\/addons$/, async (/** @type {any} */ _ids, /** @type {any} */ _body, /** @type {any} */ _url, /** @type {{ local: boolean }} */ { local }) => ({ ...(await addons.view()), local })],
    ['POST', /^\/api\/addons\/inspect$/, here((_, body) => addons.inspect(body))],
    ['POST', /^\/api\/addons$/, here((_, body) => addons.install(body))],
    ['PUT', /^\/api\/addons\/([a-z0-9-]+)$/, here(([id], body) => addons.setOn(id, body.on === true))],
    ['POST', /^\/api\/addons\/([a-z0-9-]+)\/check$/, here(([id]) => addons.check(id))],
    ['DELETE', /^\/api\/addons\/([a-z0-9-]+)$/, here(([id]) => addons.remove(id))],
  ]
}
