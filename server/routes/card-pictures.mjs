// @ts-check
// A card's own pictures: 场景, 界面图, CG, 立绘 and 换装间, 表情包, the pictures drawn before, and those of 状态栏外观, foes and skills.
import { STYLE_ID } from '../../web/shared/art-styles.js'
import { imageKind } from '../appearance.mjs'
import { activePath } from '../chats.mjs'
import { creationOf, withOptionPicture } from '../forge/creation.mjs'
import { msg } from '../i18n.mjs'
import { decodePicture } from '../look-pictures.mjs'
import { drawChoiceOf } from '../media.mjs'
import { mergePlaces } from '../places.mjs'
import { decodeSticker } from '../stickers.mjs'
import { httpError } from '../store.mjs'

/** 卡的画风 (plans/37): the style a picture is put in or taken from, a body's `style` or a URL's ?style=; '' for the card's own. */
const styleAsked = from => {
  const value = from instanceof URL ? from.searchParams.get('style') : from?.style
  return typeof value === 'string' && STYLE_ID.test(value) ? value : ''
}

export function cardPictureRoutes({ views, scenes, gallery, cardImages, cardFiles, cardCgs, stickers, media, drawHistory, store, lookPictures, oneAtATime, rulebooks }) {
  return [
    // 场景图库 (scenes.mjs): a card's backgrounds for the visual novel mode; drawing is a slow call below.
    ['GET', /^\/api\/cards\/([\w-]+)\/scenes$/, ([id]) => views.scenes(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/scenes$/, ([id], body) => scenes.add(id, body ?? {})],
    ['PUT', /^\/api\/cards\/([\w-]+)\/scenes\/([\w-]+)$/, ([id, sceneId], body) => scenes.update(id, sceneId, body ?? {})],
    ['PUT', /^\/api\/cards\/([\w-]+)\/scenes\/([\w-]+)\/image$/, ([id, sceneId], body) => scenes.setImage(id, sceneId, body?.image)],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/scenes\/([\w-]+)$/, ([id, sceneId]) => scenes.remove(id, sceneId)],
    // 自选背景 (scenes.mjs): a picture from 图库 (`gallery`: its id) or the player's own (`image`: a data URL) as the
    // card's background, in every place (`scope` 'all') or only where none has been drawn ('missing'). With neither
    // picture, only the scope or the position (`position`: which part of it shows) of the one already picked changes. DELETE: back to each place's own background.
    ['PUT', /^\/api\/cards\/([\w-]+)\/backdrop$/, async ([id], body) => {
      let buffer = null
      if (typeof body?.gallery === 'string' && body.gallery) {
        const item = (await gallery.list()).items.find(entry => entry.id === body.gallery)
        if (item && /\.(mp4|webm)$/i.test(item.id)) throw httpError(400, msg`场景图要是 PNG、JPG 或 WebP`)
        buffer = item ? await gallery.read(item.id) : null
        if (!buffer) throw httpError(404, msg`这张图已经不在了`)
      }
      return scenes.setOwn(id, { buffer, image: buffer ? '' : body?.image, scope: body?.scope, position: body?.position, source: buffer ? 'gallery' : 'upload' })
    }],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/backdrop$/, ([id]) => scenes.clearOwn(id)],
    // 界面图 (card-images.mjs): one picture at a time by name, besides the whole set a card pack brings.
    ['GET', /^\/api\/cards\/([\w-]+)\/images$/, async ([id]) => ({ images: await views.images(id) })],
    ['PUT', /^\/api\/cards\/([\w-]+)\/images$/, ([id], body) => cardImages.put(id, body?.name, body?.image)],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/images\/([^/]+)$/, ([id, name]) => cardImages.remove(id, decodeURIComponent(name))],
    ['POST', /^\/api\/cards\/([\w-]+)\/images\/rename$/, ([id], body) => cardImages.rename(id, body?.from, body?.to)],
    // 附带文件 (card-files.mjs): one at a time by name (PUT, its bytes as they are, is in http.mjs).
    ['GET', /^\/api\/cards\/([\w-]+)\/files$/, async ([id]) => ({ files: await cardFiles.list((await store.getCard(id)).id) })],
    ['POST', /^\/api\/cards\/([\w-]+)\/files\/rename$/, async ([id], body) => ({ files: await cardFiles.rename(id, String(body?.from ?? ''), String(body?.to ?? '')) })],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/files\/([^/]+)$/, async ([id, name]) => ({ files: await cardFiles.remove(id, decodeURIComponent(name)) })],
    // 卡的 CG (card-cgs.mjs): groups of pictures the visual novel shows when a reply marks them.
    ['GET', /^\/api\/cards\/([\w-]+)\/cgs$/, ([id]) => views.cgs(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/cgs$/, ([id], body) => cardCgs.add(id, body ?? {})],
    ['PUT', /^\/api\/cards\/([\w-]+)\/cgs\/([\w-]+)$/, ([id, groupId], body) => cardCgs.update(id, groupId, body ?? {})],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/cgs\/([\w-]+)$/, ([id, groupId]) => cardCgs.remove(id, groupId)],
    ['POST', /^\/api\/cards\/([\w-]+)\/cgs\/([\w-]+)\/pictures$/, ([id, groupId], body) => cardCgs.addPicture(id, groupId, body?.image, styleAsked(body))],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/cgs\/([\w-]+)\/pictures\/([\w.-]+)$/, ([id, groupId, file]) => cardCgs.removePicture(id, groupId, file)],
    // 立绘 (scenes.mjs): one picture per cast member; drawing is a slow call below.
    ['GET', /^\/api\/cards\/([\w-]+)\/sprites$/, ([id]) => views.sprites(id)],
    // 表情包 (plans/27, server/stickers.mjs): a pack per cast member, a picture per mood.
    ['GET', /^\/api\/cards\/([\w-]+)\/stickers$/, ([id]) => stickers.view(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)$/, ([id, entryId]) => stickers.create(id, entryId)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)$/, ([id, entryId], body) => stickers.update(id, entryId, body)],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)$/, ([id, entryId]) => stickers.remove(id, entryId)],
    ['POST', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)\/items$/, ([id, entryId], body) => stickers.addItem(id, entryId, body?.mood)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)\/items\/([\w-]+)$/, ([id, entryId, itemId], body) => stickers.updateItem(id, entryId, itemId, body)],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)\/items\/([\w-]+)$/, ([id, entryId, itemId]) => stickers.removeItem(id, entryId, itemId)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)\/items\/([\w-]+)\/image$/, ([id, entryId, itemId], body) => stickers.setPicture(id, entryId, itemId, decodeSticker(body?.image), { source: ['sprite', 'drawn'].includes(body?.source) ? body.source : 'upload', backend: typeof body?.backend === 'string' ? body.backend.slice(0, 40) : '', small: Boolean(body?.small) })],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)\/items\/([\w-]+)\/image$/, ([id, entryId, itemId]) => stickers.clearPicture(id, entryId, itemId)],
    // 一键画: { which: 'missing' | 'all' | [item ids], choice: { backend, model } }; queued, drawn one at a time in the background.
    ['POST', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)\/draw$/, ([id, entryId], body) => stickers.draw(id, entryId, Array.isArray(body?.which) ? body.which.map(String) : body?.which === 'all' ? 'all' : 'missing', body?.choice ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/stickers\/([\w-]+)\/stop$/, ([id, entryId]) => stickers.stop(id, entryId)],
    // { image }: an uploaded 立绘; { fromRef: true }: the 名册's 人设图 becomes the 立绘 (从人设图抠出).
    // 卡的画风 (plans/37): `style` (in the body, or ?style= for a DELETE) puts or takes the picture in another of the
    // card's styles; none is the card's own.
    ['PUT', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)$/, async ([id, entryId], body) => (body?.fromRef
      ? scenes.setSprite(id, entryId, await media.readRosterRef(id, entryId), 'ref', styleAsked(body))
      : scenes.setSprite(id, entryId, body?.image, 'upload', styleAsked(body)))],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)$/, ([id, entryId], _, url) => scenes.removeSprite(id, entryId, styleAsked(url))],
    // 立绘微动 (plans/31): a 立绘's, 表情's or outfit's depth map, shut and half-shut eyes and mask; null clears one.
    ['PUT', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/live$/, ([id, entryId], body) => scenes.setLive(id, entryId, { kind: body?.kind, key: String(body?.key ?? ''), file: body?.file, style: styleAsked(body), depth: body?.depth, blink: body?.blink, half: body?.half, mask: body?.mask, mouth: body?.mouth, mouthBox: body?.mouthBox })],
    // 表情差分: the 立绘 with another face, uploaded or (a slow call below) drawn.
    ['PUT', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/expressions\/(\w+)$/, ([id, entryId, expression], body) => scenes.setExpression(id, entryId, expression, body?.image, styleAsked(body))],
    ['PUT', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/outfits\/([\w-]+)$/, async ([id, entryId, outfitId], body) => scenes.setOutfit(id, entryId, outfitId, body?.image, styleAsked(body))],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/outfits\/([\w-]+)$/, ([id, entryId, outfitId], _, url) => scenes.removeOutfit(id, entryId, outfitId, styleAsked(url))],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/expressions\/(\w+)$/, ([id, entryId, expression], _, url) => scenes.removeExpression(id, entryId, expression, styleAsked(url))],
    // An outfit's own face (plans/85, closet.json); `:face` one of the app's, or a mood's id, as above.
    ['PUT', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/outfits\/([\w-]+)\/expressions\/(\w+)$/, async ([id, entryId, outfitId, face], body) => scenes.setDressed(id, entryId, outfitId, face, body?.image, styleAsked(body))],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/sprites\/([\w-]+)\/outfits\/([\w-]+)\/expressions\/(\w+)$/, ([id, entryId, outfitId, face], _, url) => scenes.removeDressed(id, entryId, outfitId, face, styleAsked(url))],
    // 换装间 (plans/85): the 表情 and 动作 of a cast member's own, and their 衣柜 one outfit at a time.
    ['POST', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/moods$/, ([id, entryId], body) => scenes.addMood(id, entryId, body ?? {})],
    ['PUT', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/moods\/(\w+)$/, ([id, entryId, moodId], body) => scenes.changeMood(id, entryId, moodId, body ?? {})],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/moods\/(\w+)$/, ([id, entryId, moodId]) => scenes.removeMood(id, entryId, moodId)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/order$/, ([id, entryId], body) => scenes.orderCloset(id, entryId, body ?? {})],
    ['POST', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/outfits$/, ([id, entryId], body) => scenes.addOutfit(id, entryId, body ?? {})],
    ['PUT', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/outfits\/([\w-]+)$/, ([id, entryId, outfitId], body) => scenes.changeOutfit(id, entryId, outfitId, body ?? {})],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/outfits\/([\w-]+)$/, ([id, entryId, outfitId]) => scenes.deleteOutfit(id, entryId, outfitId)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/closet\/([\w-]+)\/start$/, ([id, entryId], body) => scenes.setStart(id, entryId, String(body?.outfit ?? ''))],
    // 取景 (立绘): { ids, whole: true | false | null } → { roster }.
    ['PUT', /^\/api\/cards\/([\w-]+)\/framing$/, ([id], body) => scenes.setFraming(id, body?.ids, body?.whole)],
    // The player's own words for an outfit, a 表情 or a 动作 as English tags, by the helper model; not saved.
    ['POST', /^\/api\/cards\/([\w-]+)\/closet\/words$/, ([id], body) => media.lookWords(id, body ?? {}, AbortSignal.timeout(180000))],
    // 抽图历史 (draw-history.mjs): a card's old pictures by place (the pictures are
    // GET …/history/:file). One taken back takes the place of the one there now,
    // which is kept instead; the card's own picture is taken back by the page
    // (PUT /api/cards/:id/avatar with `history`), which makes it a PNG first.
    ['GET', /^\/api\/cards\/([\w-]+)\/history$/, ([id]) => drawHistory.list(id)],
    ['POST', /^\/api\/cards\/([\w-]+)\/history\/([\w.-]+)\/use$/, async ([id, file]) => {
      await store.getCard(id)
      const found = await drawHistory.find(id, file)
      if (!found) throw httpError(404, msg`这张旧图已经不在了`)
      if (found.slot === 'avatar') throw httpError(400, msg`头像在「修改角色卡」里换回来`)
      const { slot, entry, buffer } = await drawHistory.take(id, file)
      try {
        const view = slot.startsWith('roster:')
          ? await media.saveRosterRef(id, slot.slice('roster:'.length), `data:image/${imageKind(buffer).replace('jpg', 'jpeg')};base64,${buffer.toString('base64')}`)
          : slot.startsWith('look:')
            ? { look: await lookPictures.restore(id, slot, buffer, entry) }
            : await scenes.restore(id, slot, buffer, entry)
        return { ...view, history: await drawHistory.list(id) }
      } catch (error) {
        // Not taken back after all: kept again.
        await drawHistory.push(id, slot, { buffer, ...entry })
        throw error
      }
    }],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/history\/([\w.-]+)$/, async ([id, file]) => {
      await store.getCard(id)
      await drawHistory.remove(id, file)
      return drawHistory.list(id)
    }],
    // 定制外观的图 (look-pictures.mjs): what a look may name and the pictures kept for it. { token, image (a data URL),
    // from (the picture a copy was made from), prompt, backend }; drawing a decoration is a slow call below.
    ['GET', /^\/api\/cards\/([\w-]+)\/look-pictures$/, ([id]) => lookPictures.view(id)],
    ['PUT', /^\/api\/cards\/([\w-]+)\/look-pictures$/, ([id], body) => lookPictures.save(id, String(body?.token ?? ''), decodePicture(body?.image), { from: body?.from, prompt: body?.prompt, backend: body?.backend })],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/look-pictures\/([\w-]+)$/, ([id, name]) => lookPictures.remove(id, `--pic-${name}`)],
    // 建角页的图: which options have one ({ label: [option] }), and { label, option, image (a small data URL, or null to
    // take it off) } put on the card's form.
    ['GET', /^\/api\/cards\/([\w-]+)\/creation\/pictures$/, async ([id]) => ({ pictures: Object.fromEntries(Object.entries(creationOf((await store.getCard(id)).regexScripts)?.pics ?? {}).map(([label, list]) => [label, Object.keys(list)])) })],
    ['PUT', /^\/api\/cards\/([\w-]+)\/creation\/picture$/, ([id], body) => oneAtATime(`creation:${id}`, async () => {
      // One option at a time: several pictures come in together (备齐门面图), each a change to the same card.
      const card = await store.getCard(id)
      try {
        card.regexScripts = withOptionPicture(card.regexScripts ?? [], String(body?.label ?? ''), String(body?.option ?? ''), body?.image ?? null)
      } catch (error) {
        throw httpError(error.status ?? 400, error.status === 404 ? msg`这张卡没有建角页` : msg`建角页上没有这个选项，或者图不对（要小于 64 KB 的 PNG、JPG 或 WebP）`)
      }
      await store.saveCard(card)
      return { ok: true }
    })],
    ['PUT', /^\/api\/cards\/([\w-]+)\/foes\/image$/, ([id], body) => {
      const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body?.image ?? ''))
      if (body?.image && !match) throw httpError(400, msg`立绘要是 PNG、JPG 或 WebP`)
      return rulebooks.setFoePicture(id, String(body?.name ?? '').slice(0, 40), match ? Buffer.from(match[1], 'base64') : null)
    }],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/foes$/, ([id], body) => rulebooks.removeFoe(id, String(body?.name ?? '').slice(0, 40))],
    // 技能特写: a skill's picture by hand, or null to take it off; drawing one is a slow call below.
    ['PUT', /^\/api\/cards\/([\w-]+)\/skills\/image$/, ([id], body) => {
      const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body?.image ?? ''))
      if (body?.image && !match) throw httpError(400, msg`技能图要是 PNG、JPG 或 WebP`)
      return rulebooks.setSkillPicture(id, String(body?.name ?? ''), match ? Buffer.from(match[1], 'base64') : null)
    }],
    ['POST', /^\/api\/cards\/([\w-]+)\/wardrobe\/draft$/, ([id], body) => media.draftWardrobe(id, body?.cast, AbortSignal.timeout(180000))],
    ['POST', /^\/api\/cards\/([\w-]+)\/roster\/draft$/, ([id]) => media.draftRoster(id, AbortSignal.timeout(600000))],
    // 从对话里补充: the characters in an open chat's recent turns that the list (`cast`, as the page
    // has it) does not have yet, and the names the story calls those it has by now.
    ['POST', /^\/api\/cards\/([\w-]+)\/roster\/draft-chat$/, async ([id], body) => {
      const chat = await store.getChat(String(body?.chatId ?? ''))
      if (chat.cardId !== id) throw httpError(400, msg`这个对话不是这张卡的`)
      const cast = Array.isArray(body?.cast) ? body.cast : null
      return media.draftRosterFromChat(id, { path: activePath(chat), user: chat.names?.user ?? '' }, cast, AbortSignal.timeout(180000))
    }],
    // 一键画地点: the places of the card's story (its worldbook's, then the helper's from the card, lore and the open
    // chat), those with a picture already left out; nothing saved or drawn.
    ['POST', /^\/api\/cards\/([\w-]+)\/scenes\/draft$/, async ([id], body) => {
      const chatId = String(body?.chatId ?? '')
      const chat = chatId ? await store.getChat(chatId) : null
      if (chat && chat.cardId !== id) throw httpError(400, msg`这个对话不是这张卡的`)
      const drafted = await media.draftPlaces(id, chat ? { path: activePath(chat) } : null, AbortSignal.timeout(180000))
      const { scenes: kept } = await scenes.list(id)
      return { ...mergePlaces([drafted.places], kept), error: drafted.error, model: drafted.model }
    }],
    ['POST', /^\/api\/cards\/([\w-]+)\/roster\/portrait$/, ([id], body) => media.drawPortrait(id, body?.entry, AbortSignal.timeout(600000), drawChoiceOf(body))],
    ['PUT', /^\/api\/cards\/([\w-]+)\/roster\/([\w-]+)\/ref$/, ([id, entryId], body) => media.saveRosterRef(id, entryId, body?.image)],
    ['DELETE', /^\/api\/cards\/([\w-]+)\/roster\/([\w-]+)\/ref$/, ([id, entryId]) => media.removeRosterRef(id, entryId)],
  ]
}
