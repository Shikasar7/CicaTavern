// @ts-check
// 开场页: what a card shows above its opening, and what is picked on it.
import { initCardArt } from '/card-art.js'
import { coverPage } from '/cover.js'
import { crisp } from '/crisp.js'
import { DIRECT_CARD } from '/shared/basic.js'
import { itemPictureOf } from '/shared/card-images.js'
import { pickedOpening } from '/shared/cover.js'
import { sceneNames } from '/shared/sim/look.js'
import { getPath, splitPath, writablePath } from '/shared/vars.js'
import { plainValue } from '/shared/vn.js'

export function createOpeningCover({ api, sexIn, ui, renderChat, renderSide, guard, stillOpen, setChat, simRunning, sim, itemShown, simQueueOf, vnUi, el, setSimQueue }) {
  // A card creator card's cover (web/cover.js), above the opening. Kept as drawn while what it shows stays the same:
  // the page is drawn again at every change, and the cover's letters should come in once.

  // What a card's bar and cover show of the app's pictures (web/card-art.js); a change in them draws the chat again
  // (the latest reply and the cover: the messages before show none of them).
  const cardArt = initCardArt({
    api,
    sexIn: (chat, name) => sexIn(chat, name),
    onLoaded: cardId => {
      if (ui.chat?.cardId !== cardId) return
      renderChat()
      renderSide()
    },
  })
  // Pictures are drawn and changed in windows (角色名册, 修改角色卡, 创作角色卡, 视觉小说的立绘和场景, a picture's own window):
  // one of those closing may have changed them. Any other window closing has not.
  const PICTURE_WINDOWS = /^(?:media|card-edit|forge|library|image|image-view|card-check)(?:-dialog)?$/

  const coverDrawn = { key: '', page: null, picks: new Map(), folds: new Map(), choices: new Map() }

  /** 开局选择 as the chat's variables have them: one for each of the cover's, '' where none is written yet. */
  const coverValues = (chat, choices) => choices.map(choice => {
    const value = plainValue(getPath(chat.state, choice.path))
    return typeof value === 'string' ? value.trim() : ''
  })

  /**
   * 开局选择 written into the chat's variables before the story starts (`wanted`: index → option), kept for it so that
   * another opening picked after, whose <initvar> starts the variables again, has them too.
   */
  const chooseOnCover = guard(async (chat, wanted) => {
    const choices = ui.cardDetails.get(chat.cardId)?.cover?.choices ?? []
    const kept = { ...coverDrawn.choices.get(chat.id), ...wanted }
    coverDrawn.choices.set(chat.id, kept)
    const now = ui.chat?.id === chat.id ? ui.chat : chat
    const state = structuredClone(now.state ?? {})
    let changed = false
    for (const [index, option] of Object.entries(kept)) {
      const choice = choices[index]
      const keys = choice ? splitPath(choice.path) : []
      if (!keys.length || !writablePath(keys) || coverValues({ state }, [choice])[0] === option) continue
      let at = state
      for (const key of keys.slice(0, -1)) at = at[key] = at[key] && typeof at[key] === 'object' && !Array.isArray(at[key]) ? at[key] : {}
      at[keys.at(-1)] = option
      changed = true
    }
    if (!changed) return
    const view = await api(`/api/chats/${chat.id}/state`, { method: 'PUT', body: { state } })
    if (stillOpen(chat.id)) setChat(view)
  })
  const coverWatch = globalThis.IntersectionObserver ? new IntersectionObserver(entries => {
    for (const entry of entries) entry.target.classList.toggle('offstage', !entry.isIntersecting)
  }) : null

  /** 掌柜的样子 for the cover: whom the player may be at the card's venue, with their faces, and the one picked so far. */
  function keeperChoice(chat) {
    const keepers = simRunning() && sim.cardId === chat.cardId ? sim.book?.keepers ?? [] : []
    if (keepers.length < 2) return { keepers: [], picked: '' }
    const picture = itemShown(chat)
    const figure = cardArt.faces(ui.cardDetails.get(chat.cardId), chat)
    const queued = simQueueOf(chat).findLast(op => op.op === 'look')?.id
    return {
      keepers: keepers.map(({ id, name, who }) => ({ id, name, portrait: figure?.(who, [who])?.src ?? '', face: picture(`头像·${who}`) || picture(`face·${who}`) || '', moving: (vnUi.livesOn() && picture(`头像·${who}·动`)) || '' })), // i18n-ignore: names of a card's pictures
      picked: queued ?? chat.path.findLast(node => node.sim)?.sim.look ?? '',
    }
  }

  /** The cover above a chat's opening, or null (the card has none, or the chat no longer starts at its opening). */
  function coverFor(chat) {
    const card = ui.cardDetails.get(chat.cardId)
    const root = chat.path[0]
    if (!card?.cover || chat.cardId === DIRECT_CARD || root?.id !== 'root' || root.compaction) return null
    const openings = card.greetingTexts ?? []
    const canPick = chat.path.length === 1 && !ui.generating
    const gallery = card.cover.layout === 'gallery'
    const picture = itemShown(chat)
    // 画屏式: a venue's own picture stands behind the name, where the card has one.
    const venue = gallery && !card.coverArt && !card.remoteCover ? sceneNames('spring', 'day').map(one => picture(one.name)).find(Boolean) : ''
    const art = venue ? { ...cardArt.coverArt(card, chat), backdrop: venue, soft: false, portrait: '' } : cardArt.coverArt(card, chat)
    const doorPicture = title => [`开场·${title}`, `opening·${title}`].map(picture).find(Boolean) ?? '' // i18n-ignore: names of a card's pictures
    const palette = card.statusBar?.palette ?? null
    const skin = card.statusBar?.skin ?? null
    const self = keeperChoice(chat)
    const choices = card.cover.choices ?? []
    // A 开局选择 of someone drawn both ways: each option's face (头像·江离·男; the first, the card's own, may be 头像·江离),
    // the moving one where the player lets pictures move. Looked up as named, not as the chat's variables would turn them.
    const asNamed = name => itemPictureOf(ui.frameInfo?.chatId === chat.id ? ui.frameInfo.assets?.images : null, chat.cardId, name)
    const lives = vnUi.livesOn()
    const choicePictures = choices.map(choice => (choice.who ? choice.options.map((option, i) => {
      const name = [`头像·${choice.who}·${option}`, ...(i === 0 ? [`头像·${choice.who}`] : [])].find(one => asNamed(one)) // i18n-ignore: names of a card's pictures
      return name ? { src: asNamed(name), moving: (lives && asNamed(`${name}·动`)) || '' } : null // i18n-ignore: names of a card's pictures
    }) : []))
    const key = JSON.stringify([chat.id, self.keepers, choicePictures, card.name, card.creator, card.tags, card.cover, palette, skin?.css ?? '', art, gallery ? (card.cover.openings ?? []).map(one => doorPicture(one.title)) : 0, document.documentElement.dataset.cardMotion ?? '', openings.length, canPick, document.documentElement.lang])
    if (coverDrawn.key !== key) {
      coverDrawn.page?.node && coverWatch?.unobserve(coverDrawn.page.node)
      coverDrawn.key = key
      coverDrawn.page = coverPage(el, {
        name: card.name,
        // What kind of story it is, over the name; a card with no tags says who made it.
        by: (card.tags ?? []).slice(0, 3).join(' · ') || card.creator,
        cover: card.cover,
        palette,
        skin,
        art,
        look: 'spring-day',
        keepers: self.keepers,
        keeper: self.picked,
        small: image => crisp(image, image.src),
        // Kept with the first turn's other orders; the board and its pages show it at once.
        values: coverValues(chat, choices),
        choicePictures,
        onChoose: (index, option) => chooseOnCover(chat, { [index]: option }),
        onKeeper: id => {
          setSimQueue(chat, [...simQueueOf(chat).filter(op => op.op !== 'look'), { op: 'look', id }])
          coverDrawn.page?.markKeeper(id)
        },
        doorPicture,
        openings,
        canPick,
        foldable: true,
        onFold: folded => coverDrawn.folds.set(chat.id, folded),
        onPick: guard(async index => {
          const view = await api(`/api/chats/${chat.id}/opening`, { method: 'POST', body: { index } })
          coverDrawn.picks.set(chat.id, index)
          if (stillOpen(chat.id)) setChat(view)
          // The new opening's variables start again: what was chosen on the cover goes back in.
          if (coverDrawn.choices.has(chat.id) && stillOpen(chat.id)) await chooseOnCover(view, {})
        }),
      })
      coverWatch?.observe(coverDrawn.page.node)
    }
    coverDrawn.page.markKeeper(self.picked)
    coverDrawn.page.markChoices(coverValues(chat, choices))
    coverDrawn.page.mark(coverDrawn.picks.get(chat.id) ?? pickedOpening(openings, root.raw ?? root.text))
    // Once the story has begun the cover is one line at the top, till it is opened by hand (and as it was left after).
    coverDrawn.page.fold(coverDrawn.folds.get(chat.id) ?? chat.path.length > 1)
    return coverDrawn.page.node
  }

  return { cardArt, coverFor, PICTURE_WINDOWS }
}
