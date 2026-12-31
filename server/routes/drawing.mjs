// @ts-check
// Slow calls to a voice or picture service, answered when they are done: speech and its settings, a recording as text, scenes, foes, skills, 立绘 with their outfits and expressions, a reply's picture. Closing the request gives the call up.
import { skillsNamed } from '../../web/shared/game/sheet.js'
import { imageKind } from '../appearance.mjs'
import { redrawImage } from '../draw-history.mjs'
import { msg } from '../i18n.mjs'
import { drawChoiceOf } from '../media.mjs'
import { httpError } from '../store.mjs'
import { NOT_HERE } from './files.mjs'

export function createDrawing({ readBody, media, sendJson, asAsked, scenes, store, rulebooks, prompts, sendChatAnswer, viewMode, chatView, engine }) {
  return async (req, url, cancelOnClose, res) => {
    if (req.method === 'POST' && url.pathname === '/api/tts') {
      const body = await readBody(req)
      const audio = await media.speak({ text: body.text, voice: typeof body.voice === 'string' ? body.voice : '', stable: body.stable === true, fresh: body.fresh === true }, cancelOnClose())
      res.writeHead(200, { 'content-type': audio.mime, 'cache-control': 'no-store' })
      return res.end(audio.buffer)
    }
    // 试听 in 配图与朗读: the form's unsaved voice settings and typed keys, nothing cached.
    if (req.method === 'POST' && url.pathname === '/api/media/voices/preview') {
      const body = await readBody(req)
      const text = name => (typeof body[name] === 'string' ? body[name] : '')
      const audio = await media.previewVoice({ voice: text('voice'), source: text('source'), text: text('text'), media: body.media, keys: body.keys }, cancelOnClose())
      res.writeHead(200, { 'content-type': audio.mime, 'cache-control': 'no-store' })
      return res.end(audio.buffer)
    }
    // 从账户读取音色: the account's voices merged into the form's list, read with the saved or typed key (never sent back).
    if (req.method === 'POST' && url.pathname === '/api/media/voices/account') {
      const body = await readBody(req)
      const source = typeof body.source === 'string' ? body.source : ''
      return sendJson(res, 200, await media.accountVoices({ source, media: body.media, keys: body.keys }, cancelOnClose()))
    }
    // 获取 beside a speech model: the models the service lists for the saved or typed key.
    if (req.method === 'POST' && url.pathname === '/api/media/voices/models') {
      const body = await readBody(req)
      return sendJson(res, 200, await media.speechModels({ source: typeof body.source === 'string' ? body.source : '', keys: body.keys }, cancelOnClose()))
    }
    // 语音输入: a recording (base64 + its type) as text for the input box; with `media`, the settings form's values (试一试).
    if (req.method === 'POST' && url.pathname === '/api/media/transcribe') {
      const body = await readBody(req)
      const names = Array.isArray(body.names) ? body.names.filter(name => typeof name === 'string') : []
      return sendJson(res, 200, await media.transcribe({ audio: body.audio, type: body.type, names, media: body.media }, cancelOnClose()))
    }
    const sceneDraw = /^\/api\/cards\/([\w-]+)\/scenes\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && sceneDraw) {
      const body = await readBody(req)
      const text = name => (typeof body[name] === 'string' ? body[name] : '')
      return sendJson(res, 200, await asAsked(body.auto !== true, () => scenes.draw(sceneDraw[1], { place: text('place'), aliases: Array.isArray(body.aliases) ? body.aliases : [], sceneId: text('sceneId'), prompt: text('prompt'), rewrite: body.rewrite === true, passage: text('passage'), choice: drawChoiceOf(body), shape: text('shape') === 'portrait' ? 'portrait' : 'landscape' }, cancelOnClose())))
    }
    // 备齐门面图 → 建角页的图: one option's picture drawn and handed back; the page makes it small and puts it on the form.
    const optionDraw = /^\/api\/cards\/([\w-]+)\/creation\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && optionDraw) {
      const body = await readBody(req)
      const drawn = await media.drawOptionPicture(optionDraw[1], typeof body.prompt === 'string' ? body.prompt : '', cancelOnClose(), drawChoiceOf(body))
      return sendJson(res, 200, { image: `data:image/${imageKind(drawn.buffer).replace('jpg', 'jpeg')};base64,${drawn.buffer.toString('base64')}`, backend: drawn.backend ?? '' })
    }
    // 画装饰图 (定制外观): one decoration drawn and handed back, not kept: the page cuts the white away from the clear
    // ones and makes it small, then keeps it (PUT …/look-pictures).
    const decorDraw = /^\/api\/cards\/([\w-]+)\/look-pictures\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && decorDraw) {
      const body = await readBody(req)
      await store.getCard(decorDraw[1])
      const drawn = await media.drawDecor({ slot: String(body.slot ?? ''), prompt: typeof body.prompt === 'string' ? body.prompt : '' }, cancelOnClose(), drawChoiceOf(body))
      return sendJson(res, 200, { image: `data:image/${imageKind(drawn.buffer).replace('jpg', 'jpeg')};base64,${drawn.buffer.toString('base64')}`, backend: drawn.backend ?? '', prompt: drawn.prompt })
    }
    // 立绘 and 表情 take a { backend, model } of their own too (做成视觉小说 asks how to draw first).
    const foeDraw = /^\/api\/cards\/([\w-]+)\/foes\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && foeDraw) {
      const body = await readBody(req)
      const name = String(body.name ?? '').slice(0, 40)
      const foe = (await rulebooks.read(foeDraw[1])).foes[name]
      if (!foe) throw httpError(404, msg`图鉴里没有这个敌人`)
      const picture = await media.drawFoe(foeDraw[1], { name, looks: foe.looks }, cancelOnClose(), drawChoiceOf(body))
      return sendJson(res, 200, await rulebooks.setFoePicture(foeDraw[1], name, picture.buffer))
    }
    // 画技能图: a skill being used, by whoever has it (their 人设图 goes along), from its name and what it does.
    const skillDraw = /^\/api\/cards\/([\w-]+)\/skills\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && skillDraw) {
      const body = await readBody(req)
      const name = String(body.name ?? '').trim().slice(0, 40)
      const book = await rulebooks.read(skillDraw[1])
      const skill = skillsNamed(book).find(item => item.name === name)
      if (!skill) throw httpError(404, msg`规则里没有这个技能`)
      const caster = skill.owner ? [skill.owner, ...(book.companions[skill.owner]?.keys ?? [])] : null
      const picture = await media.drawSkill(skillDraw[1], { name, note: String(body.note ?? '').slice(0, 300), caster }, cancelOnClose(), drawChoiceOf(body))
      return sendJson(res, 200, await rulebooks.setSkillPicture(skillDraw[1], name, picture.buffer))
    }
    const spriteDraw = /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && spriteDraw) {
      const body = await readBody(req)
      return sendJson(res, 200, await scenes.drawSprite(spriteDraw[1], spriteDraw[2], cancelOnClose(), drawChoiceOf(body)))
    }
    // 用辅助模型判断表情 (视觉小说): the helper labels a reply's lines.
    if (req.method === 'POST' && url.pathname === '/api/vn/expressions') {
      const body = await readBody(req)
      return sendJson(res, 200, await asAsked(false, () => media.labelExpressions(body.lines, cancelOnClose(), body.moods)))
    }
    const outfitDraw = /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/outfits\/([\w-]+)\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && outfitDraw) {
      const body = await readBody(req)
      return sendJson(res, 200, await scenes.drawOutfit(outfitDraw[1], outfitDraw[2], outfitDraw[3], cancelOnClose(), drawChoiceOf(body)))
    }
    const dressedDraw = /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/outfits\/([\w-]+)\/expressions\/(\w+)\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && dressedDraw) {
      const body = await readBody(req)
      return sendJson(res, 200, await scenes.drawDressed(dressedDraw[1], dressedDraw[2], dressedDraw[3], dressedDraw[4], cancelOnClose(), drawChoiceOf(body)))
    }
    // 立绘微动 (plans/33): a 立绘's head and shoulders with the eyes closed or half closed, for the page to paste back.
    const eyesEdit = /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/live\/eyes$/.exec(url.pathname)
    if (req.method === 'POST' && eyesEdit) {
      const body = await readBody(req)
      return sendJson(res, 200, await media.editEyes(eyesEdit[1], eyesEdit[2], { state: String(body.state ?? ''), crop: body.crop }, cancelOnClose(), drawChoiceOf(body.choice ?? body)))
    }
    const expressionDraw = /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/expressions\/(\w+)\/draw$/.exec(url.pathname)
    if (req.method === 'POST' && expressionDraw) {
      const body = await readBody(req)
      return sendJson(res, 200, await scenes.drawExpression(expressionDraw[1], expressionDraw[2], expressionDraw[3], cancelOnClose(), drawChoiceOf(body)))
    }
    const imageRoute = /^\/api\/chats\/([\w-]+)\/nodes\/([\w-]+)\/(image-prompt|image)$/.exec(url.pathname)
    if (req.method === 'POST' && imageRoute) {
      const [, chatId, nodeId, kind] = imageRoute
      const body = await readBody(req)
      const signal = cancelOnClose()
      const chat = await store.getChat(chatId)
      const node = chat.nodes[nodeId]
      if (!node || node.role !== 'assistant') throw httpError(404, msg`这条叙述不存在`)
      if (kind === 'image-prompt') {
        const reply = typeof body.reply === 'string' && body.reply.trim() ? body.reply : node.display ?? node.text
        const input = node.parent ? chat.nodes[node.parent]?.text ?? '' : ''
        return sendJson(res, 200, await asAsked(body.auto !== true, () => media.writeImagePrompt(chat, node, { reply, input, moment: body.moment === true }, signal)))
      }
      const image = await media.generateImage(chat, nodeId, body.prompt, signal, { ...drawChoiceOf(body), anchor: typeof body.anchor === 'string' ? body.anchor : node.media?.images?.find(image => image.file === body.replace)?.anchor ?? '' })
      // 重画 (`replace`): in that picture's place, which becomes one of its old ones (抽图历史);
      // past what is kept, the oldest go.
      const replace = typeof body.replace === 'string' ? body.replace : ''
      const keep = replace ? (await media.settings()).drawHistory : 0
      let dropped = []
      // Re-read: the chat may have moved on while the picture was drawn (a turn saving meanwhile waits, or goes first).
      const saved = await store.withChat(chatId, async () => {
        const fresh = await store.getChat(chatId)
        const target = fresh.nodes[nodeId]
        if (!target) throw httpError(404, msg`这条叙述已经不在了`)
        const redrawn = replace ? redrawImage(target.media?.images, replace, image, keep) : null
        dropped = redrawn?.dropped ?? []
        target.media = { ...(target.media ?? {}), images: redrawn?.images ?? [...(target.media?.images ?? []), image] }
        await prompts.recordDrawn(fresh, target, image).catch(() => {})
        return store.saveChat(fresh)
      })
      for (const gone of dropped) {
        await media.removeImage(chatId, gone.file).catch(() => {})
        await prompts.forgetPicture(chatId, gone.file).catch(() => {})
      }
      return sendChatAnswer(viewMode(req), res, { image, chat: { ...chatView(saved), running: engine.isRunning(chatId) } })
    }
    return NOT_HERE
  }
}
