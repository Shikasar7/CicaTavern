// @ts-check
// How the app and a chat look: 屏蔽词, 外观, 界面配色, 主题 and the 主题 link, 状态栏外观.
import { promptRules } from '../../web/shared/blockwords.js'
import { msg } from '../i18n.mjs'
import { httpError } from '../store.mjs'

export function appearanceRoutes({ blockWords, engine, appearance, userAvatars, palettes, themes, themeLink, agentBase, looks, accessToken }) {
  return [
    // 屏蔽词 (blockwords.mjs): one list for every chat. A save says whether what is sent
    // changes and, for the open chat (chatId), from where its cache is written again.
    ['GET', /^\/api\/blockwords$/, () => blockWords.list()],
    ['PUT', /^\/api\/blockwords$/, async (_, body) => {
      const { words, before } = await blockWords.save(body?.words)
      const prompt = promptRules(before) !== promptRules(words)
      const chatId = typeof body?.chatId === 'string' ? body.chatId : ''
      const chat = prompt && chatId ? await engine.blockImpact(chatId, before, words).catch(() => null) : null
      return { words, impact: { prompt, ...(chat ? { chat: true, ...chat } : {}) } }
    }],
    // 外观: the picture behind the page (appearance.mjs); style and opacity go through PUT /api/settings { appearance }.
    ['PUT', /^\/api\/appearance\/backdrop$/, (_, body) => appearance.saveBackdrop(body?.image)],
    ['DELETE', /^\/api\/appearance\/backdrop$/, () => appearance.removeBackdrop()],
    // 我的头像 (avatars.mjs): the pictures alone; a persona and a chat name theirs through their own routes.
    ['GET', /^\/api\/avatars$/, () => userAvatars.list()],
    ['POST', /^\/api\/avatars$/, (_, body) => userAvatars.add(body?.image)],
    ['DELETE', /^\/api\/avatars\/([\w.-]+)$/, ([file]) => userAvatars.remove(file)],
    // 我的配色 (palettes.mjs, plans/19 第八节 4.1): saved, worn, read from and written to a file.
    ['GET', /^\/api\/palettes$/, () => palettes.list()],
    ['POST', /^\/api\/palettes$/, (_, body) => palettes.save({ name: body?.name, light: body?.light, dark: body?.dark, withBackdrop: body?.withBackdrop === true })],
    ['POST', /^\/api\/palettes\/import$/, (_, body) => palettes.importJson(body?.json, body?.name)],
    ['PUT', /^\/api\/palettes\/([\w-]+)$/, ([id], body) => palettes.rename(id, body?.name)],
    ['DELETE', /^\/api\/palettes\/([\w-]+)$/, ([id]) => palettes.remove(id)],
    ['POST', /^\/api\/palettes\/([\w-]+)\/use$/, ([id], body) => palettes.use(id, { colorsOnly: body?.colorsOnly === true, appearance })],
    ['GET', /^\/api\/palettes\/([\w-]+)\/file$/, ([id]) => palettes.fileOf(id)],
    // 我的主题 (themes.mjs, plans/42): made, changed, worn (界面), written to a file and read from one.
    ['GET', /^\/api\/themes$/, () => themes.list()],
    ['POST', /^\/api\/themes$/, (_, body) => themes.importJson(body?.json, body?.name)],
    ['PUT', /^\/api\/themes\/([\w-]+)$/, ([id], body) => themes.replace(id, body?.json, body?.name)],
    ['DELETE', /^\/api\/themes\/([\w-]+)$/, ([id]) => themes.remove(id)],
    ['POST', /^\/api\/themes\/([\w-]+)\/use$/, ([id]) => themes.use(id)],
    ['GET', /^\/api\/themes\/([\w-]+)\/file$/, ([id]) => themes.fileOf(id)],
    // 让 agent 来改: the maker's side of it (the agent's is /api/theme-agent, serve below).
    ['POST', /^\/api\/theme-link$/, (_, body) => {
      // A start that asks a token of everyone (the phone apps) lets no other program in, and there is none to let in.
      if (accessToken) throw httpError(400, msg`这个平台上不能连接 agent`)
      return { ...themeLink.open(body?.json), url: agentBase() }
    }],
    ['PUT', /^\/api\/theme-link\/(\w+)$/, ([id], body) => themeLink.edit(id, body ?? {})],
    ['POST', /^\/api\/theme-link\/(\w+)\/shot$/, ([id], body) => themeLink.shot(id, body ?? {})],
    ['DELETE', /^\/api\/theme-link\/(\w+)$/, ([id]) => themeLink.close(id)],
    // 外观库 (looks.mjs, plans/19 第八节 4.2): from a card, onto a card (as its 定制外观's draft), to and from a file.
    ['GET', /^\/api\/looks$/, () => looks.list()],
    ['POST', /^\/api\/looks$/, (_, body) => looks.saveFromCard(String(body?.cardId ?? ''), body?.name)],
    ['POST', /^\/api\/looks\/import$/, (_, body) => looks.importJson(body?.json, body?.name)],
    ['PUT', /^\/api\/looks\/([a-f0-9]{12})$/, ([id], body) => looks.rename(id, body?.name)],
    ['DELETE', /^\/api\/looks\/([a-f0-9]{12})$/, ([id]) => looks.remove(id)],
    ['POST', /^\/api\/looks\/([a-f0-9]{12})\/try$/, ([id], body) => looks.tryOn(id, String(body?.cardId ?? ''))],
    ['PUT', /^\/api\/looks\/([a-f0-9]{12})\/previews$/, ([id], body) => looks.setPreviews(id, body?.images)],
    ['GET', /^\/api\/looks\/([a-f0-9]{12})\/file$/, ([id]) => looks.fileOf(id)],
  ]
}
