// @ts-check
// The files a page or a card's frame asks for by address: pictures of every kind, music, sounds, the 更新了什么 and 使用指南 pages, the home-screen app's manifest. Before the check of where a request comes from (http.mjs serve): a frame may load them.
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { signedIn } from '../access.mjs'
import { cardRaw, pictureOnly, sillyTavernCard, writeCardPng } from '../cards.mjs'
import { forSillyTavern } from '../forge/st-export.mjs'
import { msg } from '../i18n.mjs'
import { manualChapter, manualContents, manualError, manualPicture, manualSection, searchManual } from '../manual.mjs'
import { httpError } from '../store.mjs'

/** What the function gives when the address is none of its own. */
export const NOT_HERE = Symbol('not here')

export function createFiles({
  exportedCard, store, sendJson, changes, assetCache, remoteMedia, sendPiece, NO_FRAMES, frameUiOf, avatarThumbs, access,
  accessToken, features, scenes, cardCgs, lookPictures, cardImages, cardFiles, rulebooks, music, WEB_ROOT, readBody, saves, stickers,
  drawHistory, looks, palettes, themes, appearance, userAvatars, forge, media,
}) {
  return async (url, req, res) => {
    // The card as a SillyTavern PNG, in-app edits included (修改角色卡 → 导出 PNG).
    const cardPng = /^\/api\/cards\/([\w-]+)\/png$/.exec(url.pathname)
    if (req.method === 'GET' && cardPng) {
      try {
        const card = await exportedCard(cardPng[1], url)
        const picture = await readFile(store.avatarPath(card.id))
        const raw = await cardRaw(store, card, picture)
        const data = writeCardPng(picture, sillyTavernCard(forSillyTavern(card, raw), raw))
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${card.name}.png`)}` })
        return res.end(data)
      } catch (error) {
        // A card without a picture is not a failure (the error log keeps out what is merely absent).
        if (!error.status) res.logFailures = false
        return sendJson(res, error.status ?? 404, { error: error.status ? error.message : msg`没有头像` })
      }
    }
    // A deleted card's picture, in the bin's list (changes.mjs).
    const binPicture = /^\/api\/trash\/([\w-]+)\/picture$/.exec(url.pathname)
    if (req.method === 'GET' && binPicture) {
      try {
        const data = pictureOnly(await readFile(await changes.pictureFile(binPicture[1])))
        res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'max-age=31536000, immutable' })
        return res.end(data)
      } catch {
        res.logFailures = false
        return sendJson(res, 404, { error: msg`没有头像` })
      }
    }
    // 开场页的图: its address changes with the picture (?v=), so it can stay cached.
    const coverArt = /^\/api\/cards\/([\w-]+)\/cover-art$/.exec(url.pathname)
    if (req.method === 'GET' && coverArt) {
      try {
        const data = await readFile(store.coverArtPath(coverArt[1]))
        res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': url.searchParams.has('v') ? 'max-age=31536000, immutable' : 'no-cache' })
        return res.end(data)
      } catch {
        res.logFailures = false // a card without one: nothing failed
        return sendJson(res, 404, { error: msg`这张卡没有选开场页的图` })
      }
    }
    // A content hash is served only in the media category of an installed asset.
    const nativeAsset = /^\/api\/(images|sprites|scenes|cgs|foes|skills)\/([\w-]+)\/([a-f0-9]{64}\.(?:png|jpg|webp|mp4))$/.exec(url.pathname)
    if (req.method === 'GET' && nativeAsset) {
      const [, group, cardId, name] = nativeAsset
      const found = await assetCache.nativeFile(await remoteMedia.metadata(cardId), group, name)
      if (found) {
        res.setHeader('x-content-type-options', 'nosniff')
        return sendPiece(req, res, found)
      }
    }
    const cachedAsset = /^\/api\/cached-assets\/([\w-]+)\/([a-f0-9]{64}\.\w+)$/.exec(url.pathname)
    if (req.method === 'GET' && cachedAsset) {
      const [, cardId, name] = cachedAsset
      const card = await remoteMedia.metadata(cardId)
      const cacheControl = 'private, no-store'
      res.setHeader('x-content-type-options', 'nosniff')
      res.setHeader('content-security-policy', `default-src 'none'; sandbox; ${NO_FRAMES}`)
      // WebKit probes a video with a byte range. Stream bound CGs directly from disk.
      if (name.endsWith('.mp4')) {
        const found = await assetCache.nativeFile(card, 'cgs', name)
        if (found) return sendPiece(req, res, { ...found, cacheControl })
      }
      const { bytes, type } = await assetCache.read(card, name)
      return sendPiece(req, res, { data: bytes, type, cacheControl })
    }
    // 卡片界面代码 (frameUiOf), loaded by the card's frames: a script whose errors they may read (crossorigin).
    const frameUi = /^\/api\/cards\/([\w-]+)\/frame-ui\.js$/.exec(url.pathname)
    if (req.method === 'GET' && frameUi) {
      const ui = await store.getCard(frameUi[1]).then(frameUiOf, () => null)
      if (!ui) {
        res.logFailures = false
        return sendJson(res, 404, { error: msg`这张卡没有卡片界面代码` })
      }
      // Asked for by its version (frame-info's v): that address is always this code.
      const cache = url.searchParams.get('v') === ui.v ? 'max-age=31536000, immutable' : 'no-cache'
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': cache, 'access-control-allow-origin': '*' })
      return res.end(ui.code)
    }
    const avatar = /^\/api\/cards\/([\w-]+)\/avatar$/.exec(url.pathname)
    if (req.method === 'GET' && avatar) {
      try {
        // The small copy for the lists (avatar-thumb.mjs); the whole file is the card, its lorebook and scripts inside.
        if (url.searchParams.has('thumb')) {
          const version = await avatarThumbs.version(avatar[1])
          if (!version) throw httpError(404, msg`没有头像`)
          const etag = `"thumb-${version}"`
          const cache = { etag, 'cache-control': url.searchParams.get('v') === version ? 'private, max-age=31536000, immutable' : 'private, no-cache' }
          if (req.headers['if-none-match'] === etag) {
            res.writeHead(304, cache)
            return res.end()
          }
          const { png, final } = await avatarThumbs.get(avatar[1], version)
          // The picture itself where a small copy may come later (iOS, plans/65): asked for again next time.
          res.writeHead(200, { 'content-type': 'image/png', ...(final ? cache : { etag: `"full-${version}"`, 'cache-control': 'private, no-cache' }) })
          return res.end(png)
        }
        // The picture, to be shown (开场页, 视觉小说, the card's own pages…): without the card's text, which can be
        // ten times the picture (11.6 MB for a 1.2 MB picture, on every chat opened). ?whole=1: the card file itself.
        const whole = url.searchParams.has('whole')
        const version = await avatarThumbs.version(avatar[1])
        if (!version) throw httpError(404, msg`没有头像`)
        const etag = `"${whole ? 'card' : 'pic'}-${version}"`
        const cache = { etag, 'cache-control': 'max-age=3600' }
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, cache)
          return res.end()
        }
        const data = await readFile(store.avatarPath(avatar[1]))
        res.writeHead(200, { 'content-type': 'image/png', ...cache })
        return res.end(whole ? data : pictureOnly(data))
      } catch {
        res.logFailures = false // a card without a picture: nothing failed
        return sendJson(res, 404, { error: msg`没有头像` })
      }
    }

    // The home-screen app. Asked for by a phone that has logged in, it starts with the access
    // token, so the icon opens straight into the app even where it keeps cookies of its own (iOS).
    if (req.method === 'GET' && url.pathname === '/manifest.webmanifest') {
      const token = access().mode === 'lan' ? accessToken ?? (await store.ensureAccessToken()) : ''
      const loggedIn = Boolean(token) && signedIn(req.headers.cookie, token)
      res.writeHead(200, { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-store' })
      return res.end(JSON.stringify({
        name: features.appName,
        short_name: features.appName,
        start_url: loggedIn ? `/#k=${encodeURIComponent(token)}` : '/',
        scope: '/',
        display: 'standalone',
        background_color: '#eceeea',
        theme_color: '#eceeea',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      }))
    }

    const scenePicture = /^\/api\/scenes\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && scenePicture) {
      const found = await scenes.readPicture(scenePicture[1], scenePicture[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张场景图` })
      // A picture's name changes with the picture: it can stay cached.
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    const cgPicture = /^\/api\/cgs\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && cgPicture) {
      const found = await cardCgs.pictureFile(cgPicture[1], cgPicture[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张 CG` })
      // 动态 CG: a video is asked for in pieces (Safari will have nothing else).
      return sendPiece(req, res, found)
    }
    const lookPicture = /^\/api\/look\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && lookPicture) {
      const found = await lookPictures.readPicture(lookPicture[1], lookPicture[2])
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    // 界面图: by its file's name, as the card's frames and the 游戏菜单 ask for it.
    const cardImage = /^\/api\/images\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && cardImage) {
      const found = await cardImages.readPicture(cardImage[1], cardImage[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张界面图` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    // 附带文件: a model or a sound, for the card's scripts to read; a sound and a video are asked for in pieces.
    const cardFile = /^\/api\/card-files\/([\w-]+)\/([\w.]+)$/.exec(url.pathname)
    if (req.method === 'GET' && cardFile) {
      const found = await cardFiles.find(cardFile[1], cardFile[2])
      if (!found) return sendJson(res, 404, { error: msg`这台设备上没有这个附带文件` })
      res.setHeader('x-content-type-options', 'nosniff')
      return sendPiece(req, res, found)
    }
    const skillPicture = /^\/api\/skills\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && skillPicture) {
      const found = await rulebooks.readSkillPicture(skillPicture[1], skillPicture[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张技能图` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    const foePicture = /^\/api\/foes\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && foePicture) {
      const found = await rulebooks.readFoePicture(foePicture[1], foePicture[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张立绘` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    const musicFile = /^\/api\/music\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && musicFile) {
      const found = await music.readTrack(musicFile[1], musicFile[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这首音乐` })
      // A file's name is its own: it can stay cached. Safari asks for it in pieces.
      const headers = { 'content-type': found.type, 'accept-ranges': 'bytes', 'cache-control': 'max-age=31536000, immutable' }
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
      if (!range) {
        res.writeHead(200, { ...headers, 'content-length': found.data.length })
        return res.end(found.data)
      }
      const start = range[1] ? Number(range[1]) : Math.max(0, found.data.length - Number(range[2]))
      const end = range[1] && range[2] ? Math.min(Number(range[2]), found.data.length - 1) : found.data.length - 1
      res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${found.data.length}`, 'content-length': end - start + 1 })
      return res.end(found.data.subarray(start, end + 1))
    }
    // The pictures a status bar theme draws with (web/style.css, 晴野), shipped in web/themes/<theme>/.
    const themePicture = /^\/themes\/([a-z]+)\/([\w.-]+\.(webp|png))$/.exec(url.pathname)
    if (req.method === 'GET' && themePicture) {
      try {
        const data = await readFile(path.join(WEB_ROOT, 'themes', themePicture[1], themePicture[2]))
        res.writeHead(200, { 'content-type': themePicture[3] === 'webp' ? 'image/webp' : 'image/png', 'cache-control': 'max-age=86400' })
        return res.end(data)
      } catch {
        return sendJson(res, 404, { error: msg`没有这个文件` })
      }
    }
    // 游戏规则的音效 (web/game-sound.js): the recordings and their list, shipped in web/sounds/.
    const soundFile = /^\/sounds\/([a-z0-9-]+\.(json|mp3|m4a|ogg))$/.exec(url.pathname)
    if (req.method === 'GET' && soundFile) {
      const type = { json: 'application/json; charset=utf-8', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg' }[soundFile[2]]
      try {
        const data = await readFile(path.join(WEB_ROOT, 'sounds', soundFile[1]))
        // The list may change with a version; a recording is kept a day.
        res.writeHead(200, { 'content-type': type, 'cache-control': soundFile[2] === 'json' ? 'no-cache' : 'max-age=86400' })
        return res.end(data)
      } catch {
        res.logFailures = false
        return sendJson(res, 404, { error: msg`没有这个文件` })
      }
    }
    // 更新了什么 (web/whatsnew.js): the notes and their pictures, shipped in web/whatsnew/.
    const whatsNew = /^\/whatsnew\/([\w.-]+\.(json|webp|png|jpg))$/.exec(url.pathname)
    if (req.method === 'GET' && whatsNew) {
      const type = { json: 'application/json; charset=utf-8', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' }[whatsNew[2]]
      try {
        const data = await readFile(path.join(WEB_ROOT, 'whatsnew', whatsNew[1]))
        // Notes change with each version; a picture's name carries its version.
        res.writeHead(200, { 'content-type': type, 'cache-control': whatsNew[2] === 'json' ? 'no-cache' : 'max-age=31536000, immutable' })
        return res.end(data)
      } catch {
        return sendJson(res, 404, { error: msg`没有这个文件` })
      }
    }
    // 使用指南 (manual.mjs, web/manual.js).
    if (req.method === 'GET' && url.pathname === '/api/manual') return sendJson(res, 200, await manualContents())
    if (req.method === 'GET' && url.pathname === '/api/manual/search') return sendJson(res, 200, await searchManual(url.searchParams.get('q') ?? ''))
    if (req.method === 'POST' && url.pathname === '/api/manual/error') return sendJson(res, 200, (await manualError(String((await readBody(req, 8192)).message ?? '').slice(0, 2000))) ?? {})
    const manualPart = /^\/api\/manual\/(chapter|section)$/.exec(url.pathname)
    if (req.method === 'GET' && manualPart) {
      const found = await (manualPart[1] === 'chapter' ? manualChapter : manualSection)(url.searchParams.get('id') ?? '')
      return found ? sendJson(res, 200, found) : sendJson(res, 404, { error: msg`使用指南里没有这一节` })
    }
    const guidePicture = /^\/guide\/img\/([\w-]+\.webp)$/.exec(url.pathname)
    if (req.method === 'GET' && guidePicture) {
      const data = await manualPicture(guidePicture[1]).catch(() => null)
      if (!data) return sendJson(res, 404, { error: msg`没有这张图` })
      // Taken again under the same name when the window it shows changes.
      res.writeHead(200, { 'content-type': 'image/webp', 'cache-control': 'no-cache' })
      return res.end(data)
    }
    const savePicture = /^\/api\/saves\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && savePicture) {
      const found = await saves.readPicture(savePicture[1], savePicture[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张图` })
      // Each save's picture has a name of its own.
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    const stickerPicture = /^\/api\/stickers\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && stickerPicture) {
      const found = await stickers.readPicture(stickerPicture[1], stickerPicture[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张表情` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    const spritePicture = /^\/api\/sprites\/([\w-]+)\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && spritePicture) {
      const found = await scenes.readSprite(spritePicture[1], spritePicture[2])
      if (!found) return sendJson(res, 404, { error: msg`没有这张立绘` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }

    // 抽图历史: a card's old picture (draw-history.mjs); each file has a name of its own.
    const keptPicture = /^\/api\/cards\/([\w-]+)\/history\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && keptPicture) {
      const found = await drawHistory.readPicture(keptPicture[1], keptPicture[2])
      if (!found) return sendJson(res, 404, { error: msg`这张旧图已经不在了` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }

    // 外观库's decorations and previews (looks.mjs).
    const lookLibraryPicture = /^\/api\/looks\/([a-f0-9]{12})\/pictures\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && lookLibraryPicture) {
      const found = await looks.picture(lookLibraryPicture[1], lookLibraryPicture[2])
      if (!found) return sendJson(res, 404, { error: msg`图片不存在` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    // 我的配色's pictures (palettes.mjs), each a name of its own.
    const palettePicture = /^\/api\/palettes\/pictures\/(palette-[\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && palettePicture) {
      const found = await palettes.picture(palettePicture[1])
      if (!found) return sendJson(res, 404, { error: msg`没有这张背景图` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    // 我的主题's pictures (themes.mjs), each a name of its own.
    const ownThemePicture = /^\/api\/themes\/pictures\/(theme-[\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && ownThemePicture) {
      const found = await themes.picture(ownThemePicture[1])
      if (!found) return sendJson(res, 404, { error: msg`图片不存在` })
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    const ownAvatar = /^\/api\/avatars\/(avatar-[\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && ownAvatar) {
      const found = await userAvatars.read(ownAvatar[1]).catch(() => null)
      if (!found) return sendJson(res, 404, { error: msg`图片不存在` })
      // The name is the content's: it can stay cached.
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }
    const backdrop = /^\/api\/appearance\/(backdrop-[\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && backdrop) {
      const found = await appearance.readBackdrop(backdrop[1])
      if (!found) return sendJson(res, 404, { error: msg`没有这张背景图` })
      // Each picture has a name of its own that never changes: it can stay cached.
      res.writeHead(200, { 'content-type': found.type, 'cache-control': 'max-age=31536000, immutable' })
      return res.end(found.data)
    }

    // The avatar of a card being created (创作角色卡).
    const forgeKept = /^\/api\/forge\/([\w-]+)\/history\/([\w.-]+)$/.exec(url.pathname)
    if (req.method === 'GET' && forgeKept) {
      try {
        const { buffer, type } = await forge.readKeptAvatar(forgeKept[1], forgeKept[2])
        res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=31536000, immutable' })
        return res.end(buffer)
      } catch (error) {
        return sendJson(res, error.status ?? 404, { error: error.message })
      }
    }
    const forgeAvatar = /^\/api\/forge\/([\w-]+)\/avatar$/.exec(url.pathname)
    if (req.method === 'GET' && forgeAvatar) {
      try {
        const { buffer, type } = await forge.readAvatar(forgeAvatar[1])
        res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' })
        return res.end(buffer)
      } catch (error) {
        return sendJson(res, error.status ?? 404, { error: error.message })
      }
    }

    const rosterRef = /^\/api\/cards\/([\w-]+)\/roster\/([\w-]+)\/ref$/.exec(url.pathname)
    if (req.method === 'GET' && rosterRef) {
      const data = await media.readRosterRef(rosterRef[1], rosterRef[2]).catch(() => null)
      if (!data) return sendJson(res, 404, { error: msg`这个角色还没有人设图` })
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-cache' })
      return res.end(data)
    }
    return NOT_HERE
  }
}
