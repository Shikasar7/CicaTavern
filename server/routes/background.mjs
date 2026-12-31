// @ts-check
// 插件的后台任务 (server/background.mjs, plans/91): a plugin's tasks in the open chat, one run now, all of its stopped; and
// which plugins may call a model with nobody there to ask (the page asks before a turn goes out).
import { pluginPermissionOf } from '../global-scripts.mjs'
import { pluginsNow } from '../plugins.mjs'
import { pluginRunnable } from '../../web/shared/plugin-state.js'

/** @param background - createBackground() */
export function backgroundRoutes({ store, background }) {
  return [
    ['GET', /^\/api\/plugins\/background$/, async () => {
      const meta = await store.getGlobalScripts()
      const ask = pluginsNow(meta).filter(plugin => pluginRunnable(plugin) && ['background', 'model'].every(code => plugin.uses.includes(code)) && !pluginPermissionOf(meta, plugin.id).generate)
      return { ask: ask.map(({ id, name }) => ({ id, name })) }
    }],
    ['GET', /^\/api\/plugins\/([\w-]+)\/background$/, ([id], _, url) => background.list(id, url.searchParams.get('chat') ?? '')],
    // { chat, task }: 现在跑一次; { stop: true, chat, task }: that one stopped; { stop: true }: whatever it runs.
    ['POST', /^\/api\/plugins\/([\w-]+)\/background$/, async ([id], body) => {
      const chatId = String(body?.chat ?? '')
      const taskId = String(body?.task ?? '')
      if (body?.stop === true) background.stop(id, taskId, chatId)
      else await background.runNow(id, taskId, chatId)
      return background.list(id, chatId)
    }],
  ]
}
