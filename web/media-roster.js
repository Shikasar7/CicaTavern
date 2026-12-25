// The full media settings form owns these fields; chat playback and quick controls do not.
import { t } from '/i18n.js'
import { WARDROBE_MAX } from '/shared/closet.js'
import { cardSelf } from '/shared/vn.js'
import { historyStrip, keptItems } from '/draw-choice.js'
import { matchesTerms, searchBox, searchTerms } from '/books.js'

// 常用服装 for a 衣柜: a name to call it by and the tags it is drawn with, to pick and change.
export const OUTFITS = [
  [t`校服`, 'white sailor shirt, navy pleated skirt, red neckerchief, black knee socks, loafers'],
  [t`西式校服`, 'navy blazer, white dress shirt, striped necktie, grey pleated skirt, black thighhighs'],
  [t`男生制服`, 'black gakuran, stand collar, black trousers'],
  [t`运动服`, 'white gym shirt, navy track jacket, navy track pants, sneakers'],
  [t`睡衣`, 'light blue pajamas, button-up pajama shirt, long pajama pants'],
  [t`睡裙`, 'white nightgown, lace trim, bare feet'],
  [t`浴衣`, 'floral yukata, obi, geta'],
  [t`和服`, 'kimono, wide sleeves, embroidered obi, zori'],
  [t`旗袍`, 'china dress, high collar, side slit, floral embroidery'],
  [t`汉服`, 'hanfu, wide sleeves, flowing long skirt, sash'],
  [t`礼服`, 'evening gown, long dress, bare shoulders, earrings, high heels'],
  [t`婚纱`, 'white wedding dress, bridal veil, white gloves, bouquet'],
  [t`西装`, 'black suit, white dress shirt, black necktie, dress shoes'],
  [t`职业装`, 'white blouse, black pencil skirt, black jacket, pantyhose, high heels'],
  [t`白大褂`, 'white lab coat, shirt, trousers'],
  [t`护士服`, 'white nurse uniform, nurse cap'],
  [t`警服`, 'police uniform, police hat, necktie, belt'],
  [t`军装`, 'military uniform, epaulettes, belt, boots'],
  [t`女仆装`, 'black maid dress, white frilled apron, maid headdress'],
  [t`围裙`, 'casual shirt, apron, rolled up sleeves'],
  [t`便装`, 'hoodie, jeans, sneakers'],
  [t`毛衣`, 'oversized knit sweater, long skirt'],
  [t`大衣`, 'long wool coat, scarf, turtleneck sweater, boots'],
  [t`羽绒服`, 'puffer jacket, scarf, beanie, mittens'],
  [t`雨衣`, 'yellow raincoat, hood up, rubber boots'],
  [t`夏装`, 'white sundress, straw hat, sandals'],
  [t`泳装`, 'one-piece swimsuit'],
  [t`斗篷`, 'hooded cloak, travel clothes, leather boots'],
  [t`铠甲`, 'plate armor, gauntlets, cape'],
  [t`法袍`, 'wizard robe, long sleeves, ornate trim, pendant'],
]

export function initRoster({ api, el, guard, toast, formCardId, getChat, viewPicture, pickDraw, refChanged, mendReference, padForReference, openRoom }) {
  const $ = id => document.getElementById(id)
  // ─── Cast (角色名册) ────────────────────────────────────────────────
  // Who can appear in this card's pictures: fixed looks, an optional reference
  // picture each, one entry may be the player. Saved with the card settings;
  // reference pictures upload at once.

  const KIND_TEXT = [['girl', t`女`], ['boy', t`男`], ['other', t`其他`]]
  // As many as the server keeps (server/roster.mjs ROSTER_MAX).
  const ROSTER_MAX = 96
  /** 念念, 小师妹 → the names one by one, as the server splits them. */
  const splitNames = value => String(value ?? '').split(/[,，、/|]+/).map(name => name.trim()).filter(Boolean)
  const newEntryId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(16).padStart(2, '0')).join('')
  const refUrl = (cardId, id) => `/api/cards/${cardId}/roster/${id}/ref?v=${Date.now()}`

  // Each 人设图 looked at once on this page for a black band of old.
  const refsLooked = new Set()

  /** A 人设图 padded in black by an earlier version, put right. The old one stays in 抽图历史. → whether it changed. */
  async function mendRef(cardId, entryId) {
    const key = `${cardId}:${entryId}`
    if (refsLooked.has(key)) return false
    refsLooked.add(key)
    const blob = await fetch(`/api/cards/${cardId}/roster/${entryId}/ref`).then(res => (res.ok ? res.blob() : null), () => null)
    const image = blob ? await mendReference(blob) : null
    if (!image) return false
    await api(`/api/cards/${cardId}/roster/${entryId}/ref`, { method: 'PUT', body: { image } })
    return true
  }

  // 画风 LoRA (画风与 LoRA): up to this many on every picture of people (server/media.mjs MAX_STYLE_LORAS).
  const MAX_STYLE_LORAS = 4

  /**
   * The card's 画风 LoRA as rows to fill: a file, its trigger word and strength each; one more can be added up to four.
   * A lone cast member with a LoRA of their own has it on top of these.
   */
  function loraList(card, loraInfo) {
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    const rows = el('div', { class: 'lora-rows' })
    const more = el('button', { type: 'button', class: 'btn small', text: t`＋ 再加一个 LoRA` })
    const changed = () => {
      more.hidden = rows.children.length >= MAX_STYLE_LORAS
      rows.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const row = (item = { lora: '', trigger: '', strength: 0.8 }) => {
      const pick = el('select', { 'data-lora': 'lora', 'aria-label': t`LoRA 文件` }, [
        option('', t`不用`, item.lora),
        ...loraInfo.loras.map(name => option(name, name, item.lora)),
        item.lora && !loraInfo.loras.includes(item.lora) ? option(item.lora, t`${item.lora}（ComfyUI 里现在没有）`, item.lora) : null,
      ].filter(Boolean))
      const line = el('div', { class: 'lora-row' }, [
        pick,
        el('input', { 'data-lora': 'trigger', value: item.trigger ?? '', placeholder: t`触发词，例如 linxue`, 'aria-label': t`触发词`, spellcheck: 'false' }),
        el('input', { 'data-lora': 'strength', type: 'number', min: '0', max: '2', step: '0.05', value: String(item.strength ?? 0.8), 'aria-label': t`强度`, title: t`强度` }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`去掉`, onclick: () => { line.remove(); if (!rows.children.length) rows.append(row()); changed() } }),
      ])
      return line
    }
    const start = card.loras?.length ? card.loras : card.lora ? [{ lora: card.lora, trigger: card.loraTrigger, strength: card.loraStrength }] : []
    rows.append(...(start.length ? start : [{ lora: '', trigger: '', strength: 0.8 }]).map(row))
    more.onclick = () => { rows.append(row()); changed() }
    more.hidden = rows.children.length >= MAX_STYLE_LORAS
    return el('div', { class: 'field lora-list' }, [
      el('span', { text: t`画风 LoRA（ComfyUI 和 SD WebUI 用；人设图、立绘也用，最多 ${MAX_STYLE_LORAS} 个叠在一起）` }),
      rows,
      more,
      el('span', { class: 'hint', text: loraInfo.ok
        ? t`画这张卡时一个接一个接在工作流的模型后面（SD WebUI 写进提示词），触发词放在提示词最前面。叠得越多，每个的强度要越低（比如画风 0.6、细节 0.4），不然画面会糊。名册里自带 LoRA 的角色单独出镜时，她自己的再叠在上面；画面里有两个人以上时只用这里的。`
        : t`ComfyUI 没开，列不出 LoRA 文件；开着 ComfyUI 再打开这里。` }),
    ])
  }

  /** The 画风 LoRA rows as the form shows them now, the empty ones left out. */
  function readLoras(form) {
    return [...form.querySelectorAll('.lora-row')]
      .map(line => ({ lora: line.querySelector('[data-lora="lora"]').value, trigger: line.querySelector('[data-lora="trigger"]').value.trim(), strength: Number(line.querySelector('[data-lora="strength"]').value || 0.8) }))
      .filter(item => item.lora)
  }

  /** The roster as the form shows it now; each one's voice and 音量 from 朗读 → 音色 (one added since has none yet). */
  function collectRoster(form) {
    return [...form.querySelectorAll('.roster-entry')].map(box => ({
      ...readEntry(box),
      voice: form.elements[`castVoice:${box.dataset.id}`]?.value ?? box.dataset.voice ?? '',
      volume: Number(form.elements[`castVolume:${box.dataset.id}`]?.value ?? box.dataset.volume ?? 100),
      tone: form.elements[`castTone:${box.dataset.id}`]?.value ?? box.dataset.tone ?? '',
    }))
  }

  /** One roster entry as its box shows it now. */
  function readEntry(box) {
    const get = name => box.querySelector(`[data-field="${name}"]`)
    return {
      id: box.dataset.id,
      name: get('name').value,
      aliases: get('aliases').value,
      kind: get('kind').value,
      player: get('player').checked,
      looks: get('looks').value,
      outfit: get('outfit').value,
      wearPath: get('wearPath').value.trim(),
      wardrobe: [...box.querySelectorAll('.outfit-row')].map(row => ({ id: row.dataset.id, name: row.querySelector('[data-outfit="name"]').value, tags: row.querySelector('[data-outfit="tags"]').value, when: row.querySelector('[data-outfit="when"]').value })).filter(item => item.name.trim()),
      // Every outfit this box has had: one saved without it here was taken out here, any other was put in elsewhere since
      // (the 换装间 on a phone) and stays (server/roster.mjs keptBeside).
      knownOutfits: (box.dataset.outfits ?? '').split(' ').filter(Boolean),
      lora: get('lora').value,
      loraTrigger: get('loraTrigger').value,
      loraStrength: Number(get('loraStrength').value || 0.8),
      ref: box.dataset.ref === '1',
      // A 形态 from 创作角色卡: drawn whole (no field for it here; it stays as it was).
      ...(box.dataset.whole === '1' ? { whole: true } : {}),
    }
  }

  /**
   * 角色名册 in the settings: the ways to fill it first, then everyone as a line
   * (face, name, the names they go by, what is set) that opens to their sheet,
   * a search once the list is long. What the helper drafts or fills in from the
   * chat is marked new or changed until saved; a change can be taken back.
   */
  function rosterEditor(card, loraInfo, userName, charName = '') {
    const cardId = formCardId()
    const list = el('div', { class: 'roster-list' })
    const changed = () => list.dispatchEvent(new Event('input', { bubbles: true }))
    const summary = el('summary')
    const status = el('span', { class: 'hint roster-status', text: t`长卡会分批起草，最多调用辅助模型 6 次。` })
    const box = el('details', { class: 'roster', open: card.roster.length > 0 }, [summary])
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    // How an entry takes a change the helper found in the chat (fromChat).
    const fixers = new WeakMap()
    // Adds an outfit to an entry's 衣柜 (从卡里找衣服).
    const outfitAdders = new WeakMap()
    const boxes = () => [...list.querySelectorAll('.roster-entry')]
    // Every name someone on the page goes by, lower-cased.
    const takenNames = () => new Set(collectRoster($('media-form')).flatMap(e => [e.name, ...splitNames(e.aliases)]).map(name => name.trim().toLowerCase()).filter(Boolean))
    // 抽图历史: everyone's old 人设图 (server/draw-history.mjs), read again after each change; each box draws its own row.
    const kept = { slots: {} }
    const oldRows = new Map() // entry id → redraws its row
    const loadKept = () => cardId && api(`/api/cards/${cardId}/history`).then(view => {
      kept.slots = view.slots ?? {}
      for (const sync of oldRows.values()) sync()
    }, () => {})
    loadKept()

    function entryBox(entry, { open = false, flag = '' } = {}) {
      const thumb = el('div', { class: 'roster-thumb', title: t`点击放大` }, entry.ref ? [el('img', { src: refUrl(cardId, entry.id), alt: '' })] : [el('span', { text: t`没有人设图` })])
      thumb.onclick = () => {
        const img = thumb.querySelector('img')
        if (!img) return
        const current = readEntry(node)
        viewPicture(img.src, t`${current.name}：${current.looks}${current.outfit ? t`；${current.outfit}` : ''}`, t`人设图`)
      }
      const node = el('details', { class: 'roster-entry', 'data-id': entry.id, 'data-ref': entry.ref ? '1' : '', 'data-voice': entry.voice ?? '', 'data-volume': entry.volume ?? 100, 'data-tone': entry.tone ?? '', 'data-flag': flag, 'data-whole': entry.whole ? '1' : '' })
      node.open = open
      // The line it shows closed: a face, the name and the names it goes by, what is set.
      const face = el('span', { class: 'roster-face', 'aria-hidden': 'true' })
      const lineName = el('span', { class: 'roster-line-name' })
      const lineSub = el('span', { class: 'roster-line-sub' })
      const lineTags = el('span', { class: 'roster-line-tags' })
      const tag = (text, kind = '') => el('span', { class: `roster-tag${kind ? ` ${kind}` : ''}`, text })
      const syncLine = () => {
        const now = readEntry(node)
        const shown = now.name.trim() || (now.player ? t`主角` : t`未命名`)
        lineName.textContent = shown
        const others = splitNames(now.aliases)
        lineSub.textContent = others.length ? t`也叫 ${others.join(t`、`)}` : now.looks.trim() ? now.looks.trim() : t`还没写长相`
        lineSub.classList.toggle('blank', !others.length && !now.looks.trim())
        const img = thumb.querySelector('img')
        face.replaceChildren(img ? el('img', { src: img.src, alt: '' }) : el('span', { text: Array.from(shown)[0] ?? '?' }))
        lineTags.replaceChildren(...[
          node.dataset.flag === 'new' ? tag(t`新`, 'new') : null,
          node.dataset.flag === 'changed' ? tag(t`名字有更新`, 'new') : null,
          now.player ? tag(t`主角`, 'player') : null,
          tag(KIND_TEXT.find(([value]) => value === now.kind)?.[1] ?? ''),
          now.wardrobe.length ? tag(t`${now.wardrobe.length + 1} 套衣服`) : null,
          now.lora ? tag('LoRA') : null,
        ].filter(Boolean))
      }
      const line = el('summary', { class: 'roster-line' }, [face, el('span', { class: 'roster-line-who' }, [lineName, lineSub]), lineTags])
      const setRef = has => {
        node.dataset.ref = has ? '1' : ''
        thumb.replaceChildren(has ? el('img', { src: refUrl(cardId, entry.id), alt: '' }) : el('span', { text: t`没有人设图` }))
        removeRef.hidden = !has
        syncLine()
      }
      const upload = guard(async blob => {
        thumb.replaceChildren(el('span', { text: t`处理中…` }))
        try {
          await api(`/api/cards/${cardId}/roster/${entry.id}/ref`, { method: 'PUT', body: { image: await padForReference(blob) } })
        } catch (error) {
          setRef(node.dataset.ref === '1')
          throw error
        }
        setRef(true)
        toast(t`人设图已上传，保存后生效`)
        // The one it replaced joins the old ones.
        loadKept()
        refChanged(cardId)
      })
      if (entry.ref) {
        mendRef(cardId, entry.id).then(changed => {
          if (!changed) return
          setRef(true)
          loadKept()
          refChanged(cardId)
        }).catch(() => {})
      }
      const oldBox = el('div', { class: 'roster-old' })
      const syncOld = () => oldBox.replaceChildren(...[historyStrip(el, keptItems(cardId, kept.slots[`roster:${entry.id}`]), {
        title: t`旧人设图`,
        onPick: guard(async item => {
          const view = await api(`/api/cards/${cardId}/history/${item.file}/use`, { method: 'POST' })
          kept.slots = view.history?.slots ?? kept.slots
          setRef(true)
          syncOld()
          refChanged(cardId)
        }),
        onRemove: guard(async item => {
          kept.slots = (await api(`/api/cards/${cardId}/history/${item.file}`, { method: 'DELETE' })).slots ?? {}
          syncOld()
        }),
      })].filter(Boolean))
      oldRows.set(entry.id, syncOld)
      syncOld()
      const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true })
      file.onchange = () => {
        const chosen = file.files[0]
        file.value = ''
        if (chosen) upload(chosen)
      }
      const fromAvatar = guard(async () => {
        const res = await fetch(`/api/cards/${cardId}/avatar`)
        if (!res.ok) throw new Error(t`这张卡没有头像`)
        await upload(await res.blob())
      })
      const portrait = el('button', { type: 'button', class: 'btn small ghost', text: t`画一张`, title: t`按长相和平时衣着画一张半身像当人设图，可以先选画图方式和模型（NovelAI 在 Opus 免费范围内）` })
      portrait.onclick = () => drawPortrait()
      const drawPortrait = guard(async () => {
        const current = readEntry(node)
        const picked = await pickDraw({ title: t`画「${current.name || t`这个角色`}」的人设图`, note: t`按长相和平时衣着画一张半身像。` })
        if (!picked) return
        portrait.disabled = true
        thumb.replaceChildren(el('span', { text: t`正在画…` }))
        try {
          const { image, note } = await api(`/api/cards/${cardId}/roster/portrait`, { method: 'POST', body: { entry: current, ...picked.body } })
          await upload(await (await fetch(image)).blob())
          if (note) toast(note, 6000)
        } catch (error) {
          setRef(node.dataset.ref === '1')
          throw error
        } finally {
          portrait.disabled = false
        }
      })
      const removeRef = el('button', { type: 'button', class: 'btn small ghost', text: t`删人设图`, hidden: !entry.ref })
      removeRef.onclick = guard(async () => {
        await api(`/api/cards/${cardId}/roster/${entry.id}/ref`, { method: 'DELETE' })
        setRef(false)
        refChanged(cardId)
      })
      const player = el('input', { type: 'checkbox', 'data-field': 'player', checked: entry.player })
      player.onchange = () => {
        // Only one player entry.
        if (player.checked) {
          for (const other of list.querySelectorAll('[data-field="player"]')) {
            if (other === player || !other.checked) continue
            other.checked = false
            other.dispatchEvent(new Event('input', { bubbles: true }))
          }
        }
        syncSummary()
        syncPlayerHint()
      }
      const name = el('input', { 'data-field': 'name', value: entry.name, placeholder: entry.player ? t`主角` : t`名字`, maxlength: '40' })
      // 主角 (or the player's own name, which makes one of the same; web/shared/vn.js speakerNames): off the visual
      // novel's stage unless chosen as one of its 常驻角色. Said here, where it is set.
      const playerHint = el('p', { class: 'hint roster-player-hint' })
      const sameName = () => {
        const typed = name.value.trim()
        const short = full => full.split(/[-－·|｜_ ]/)[0].trim() || full
        // As speakerNames: a player name of one character (the default 你) is no name to find them by.
        const own = short(String(userName ?? '').trim())
        return Boolean(typed && own.length >= 2 && short(typed) === own)
      }
      const syncPlayerHint = () => {
        const said = player.checked
          ? t`主角是你自己：视觉小说里平时不上台。想看到自己的立绘，在视觉小说「配图 ▾」的「常驻角色」里选上。`
          : sameName()
            ? t`这个名字和你的角色名「${userName}」一样，会被当成主角（你自己）：视觉小说里平时不上台，可以在「配图 ▾」的「常驻角色」里选上。`
            : ''
        playerHint.textContent = said
        playerHint.hidden = !said
      }
      name.addEventListener('input', syncPlayerHint)
      syncPlayerHint()
      const aliases = el('input', { 'data-field': 'aliases', value: entry.aliases, placeholder: t`别称，用逗号分开（例如 念念, 小师妹）` })
      // What 从对话里补充 changed here, with a way back.
      const note = el('div', { class: 'roster-note', hidden: true })
      const mark = (said, before) => {
        node.dataset.flag = 'changed'
        note.replaceChildren(
          el('span', { text: said }),
          el('button', {
            type: 'button', class: 'btn small ghost', text: t`撤销`,
            onclick: () => {
              name.value = before.name
              aliases.value = before.aliases
              node.dataset.flag = before.flag
              note.hidden = true
              changed()
              syncLine()
              syncSummary()
            },
          }),
        )
        note.hidden = false
      }
      /** A change the helper found: { rename, aliases } (parseRosterChat); false when it adds nothing. */
      fixers.set(node, fix => {
        const before = { name: name.value, aliases: aliases.value, flag: node.dataset.flag }
        const rename = String(fix.rename ?? '').trim()
        const have = new Set([rename || name.value, ...splitNames(aliases.value)].map(n => n.trim().toLowerCase()))
        const adding = (fix.aliases ?? []).map(n => String(n).trim()).filter(n => n && !have.has(n.toLowerCase()) && have.add(n.toLowerCase()))
        if (!rename && !adding.length) return false
        if (rename) name.value = rename
        if (adding.length) aliases.value = [...splitNames(aliases.value), ...adding].join(', ')
        const kept = adding.filter(n => n !== before.name)
        mark([
          rename ? t`名字从「${before.name}」改成「${rename}」，原来的名字留作别称` : '',
          kept.length ? t`别称加了 ${kept.join(t`、`)}` : '',
        ].filter(Boolean).join(t`；`) + t`。`, before)
        changed()
        syncLine()
        return true
      })
      // 衣柜: what they can wear besides the usual outfit (server/wear.mjs).
      const outfitList = el('div', { class: 'outfit-list' })
      const addOutfit = (item = {}, { fresh = false } = {}) => {
        const names = [...outfitList.querySelectorAll('[data-outfit="name"]')].map(input => input.value.trim())
        if (names.length >= WARDROBE_MAX) return toast(t`除平时外最多 ${WARDROBE_MAX} 套`)
        if (item.name && (names.includes(item.name) || item.name === t`平时`)) return false
        const id = item.id ?? newEntryId()
        node.dataset.outfits = `${node.dataset.outfits ?? ''} ${id}`.trim()
        const row = el('div', { class: `outfit-row${fresh ? ' fresh' : ''}`, 'data-id': id }, [
          el('input', { 'data-outfit': 'name', value: item.name ?? '', maxlength: '20', placeholder: t`叫什么（校服）`, 'aria-label': t`这套的名字` }),
          el('input', { 'data-outfit': 'when', value: item.when ?? '', maxlength: '40', placeholder: t`什么时候穿（可空）`, 'aria-label': t`什么时候穿` }),
          el('button', { type: 'button', class: 'btn small ghost danger', text: '×', title: t`去掉这套`, 'aria-label': t`去掉这套`, onclick: () => { row.remove(); changed(); syncLine() } }),
          el('input', { 'data-outfit': 'tags', class: 'outfit-tags', value: item.tags ?? '', maxlength: '400', spellcheck: 'false', placeholder: 'white sailor shirt, navy pleated skirt, red neckerchief', 'aria-label': t`衣服的英文 tag` }),
        ])
        outfitList.append(row)
        // Initial clothes are attached before their entry is added to the list.
        if (list.contains(node)) changed()
        syncLine()
        return row
      }
      const common = el('select', { 'aria-label': t`从常用服装里挑` }, [el('option', { value: '', text: t`从常用服装里挑…` }), ...OUTFITS.map(([label], i) => el('option', { value: String(i), text: label }))])
      common.addEventListener('change', () => {
        const pick = OUTFITS[Number(common.value)]
        if (common.value && pick && addOutfit({ name: pick[0], tags: pick[1] }) === false) toast(t`已经有「${pick[0]}」了`)
        common.value = ''
      })
      const wardrobe = el('div', { class: 'outfits' }, [
        el('div', { class: 'outfits-head' }, [
          el('span', { text: t`衣柜（平时之外的衣服）` }),
          common,
          el('button', { type: 'button', class: 'btn small ghost', text: t`＋ 新增一套`, onclick: () => addOutfit()?.querySelector?.('input').focus() }),
        ]),
        outfitList,
        el('button', { type: 'button', class: 'btn small ghost outfits-room', text: t`在换装间里看着图改，还能加表情和动作`, onclick: () => openRoom(entry.id) }),
        el('label', { class: 'outfit-path' }, [t`衣服跟着变量走（可空）`, el('input', { 'data-field': 'wearPath', value: entry.wearPath ?? '', maxlength: '120', spellcheck: 'false', placeholder: t`卡里记衣着的变量，例如 沈岚.衣着`, title: t`卡自己有记衣着的变量（状态栏里的「服装」）时填它的路径：变量一改，衣服就跟着换。写的是衣柜里的名字就用那一套，写别的就当一套临时的。自己换的保持到变量再改。` })]),
        el('p', { class: 'hint', text: t`有了别的衣服，画图时这一套的 tag 由程序原样拼进去，每张都一样；剧情里换了衣服，图跟着换，也可以在对话里自己换。一套都没有就照旧由模型写。` }),
      ])
      outfitAdders.set(node, addOutfit)
      const loras = loraInfo.loras ?? []
      node.append(
        line,
        el('div', { class: 'roster-body' }, [
          note,
          el('div', { class: 'roster-head' }, [
            thumb,
            el('div', { class: 'roster-main' }, [
              el('div', { class: 'roster-row' }, [
                name,
                el('select', { 'data-field': 'kind' }, KIND_TEXT.map(([value, text]) => option(value, text, entry.kind))),
                el('label', { class: 'check-row', title: t`玩家扮演的角色；剧情里叫「${userName || t`玩家`}」时也认得` }, [player, el('span', { text: t`主角` })]),
                el('button', { type: 'button', class: 'btn small ghost danger', text: t`移除`, onclick: () => { node.remove(); changed(); syncSummary() } }),
              ]),
              playerHint,
              aliases,
              el('div', { class: 'roster-row' }, [
                el('button', { type: 'button', class: 'btn small', text: t`上传人设图`, onclick: () => file.click() }),
                el('button', { type: 'button', class: 'btn small ghost', text: t`用卡头像`, onclick: fromAvatar }),
                portrait,
                removeRef,
                file,
              ]),
              oldBox,
            ]),
          ]),
          el('label', {}, [t`长相（固定不变的：发型发色、眼睛、身形、记号）`, el('textarea', { 'data-field': 'looks', rows: 2, spellcheck: 'false', placeholder: 'black hair, hair bun, white ribbon, dark eyes, dimples, petite', text: entry.looks })]),
          el('label', {}, [t`平时的衣着（辅助模型据此写当下穿什么）`, el('input', { 'data-field': 'outfit', value: entry.outfit, spellcheck: 'false', placeholder: 'white and pale blue wudang robe, wide sleeves' })]),
          wardrobe,
          el('div', { class: 'grid three' }, [
            el('label', {}, [
              t`LoRA（ComfyUI，单人画面用）`,
              el('select', { 'data-field': 'lora' }, [
                option('', t`不用`, entry.lora),
                ...loras.map(n => option(n, n, entry.lora)),
                entry.lora && !loras.includes(entry.lora) ? option(entry.lora, t`${entry.lora}（现在没有）`, entry.lora) : null,
              ].filter(Boolean)),
            ]),
            el('label', {}, [t`触发词`, el('input', { 'data-field': 'loraTrigger', value: entry.loraTrigger, spellcheck: 'false' })]),
            el('label', {}, [t`强度`, el('input', { 'data-field': 'loraStrength', type: 'number', min: '0', max: '2', step: '0.05', value: String(entry.loraStrength ?? 0.8) })]),
          ]),
        ]),
      )
      // The line follows the sheet as it is typed in.
      node.addEventListener('input', syncLine)
      node.addEventListener('change', syncLine)
      for (const item of entry.wardrobe ?? []) addOutfit(item)
      syncLine()
      return node
    }

    // Past a handful of people: a search, and opening or closing them all.
    const finder = searchBox(el, { placeholder: t`找角色：名字、别称或长相`, label: t`搜索角色名册`, onInput: () => filter() })
    const toggleAll = el('button', { type: 'button', class: 'btn small ghost', onclick: () => {
      const open = !boxes().some(node => node.open)
      for (const node of boxes()) if (!node.hidden) node.open = open
      syncSummary()
    } })
    const tools = el('div', { class: 'roster-tools' }, [finder.box, toggleAll])
    const empty = el('p', { class: 'hint roster-empty' })
    list.addEventListener('toggle', () => syncSummary(), true)
    // A name typed or changed: the 这张卡本身是谁 list follows.
    list.addEventListener('change', () => syncSelf())

    function filter() {
      const terms = searchTerms(finder.input.value)
      let shown = 0
      for (const node of boxes()) {
        const e = readEntry(node)
        node.hidden = terms.length > 0 && !matchesTerms(`${e.name}\n${e.aliases}\n${e.looks}\n${e.outfit}`, terms)
        if (!node.hidden) shown++
      }
      empty.hidden = !terms.length || shown > 0
      empty.textContent = t`没有找到「${finder.input.value.trim()}」`
    }

    // 这张卡本身是谁 (web/shared/vn.js cardSelf): a world or story card's name is a title, not one of its people.
    const selfSelect = el('select', { name: 'cardSelf', 'data-saved': card.cardSelf ?? '' })
    function syncSelf() {
      // From the boxes themselves: on first drawing they are not in the form yet.
      const people = boxes().map(node => ({ ...readEntry(node), id: node.dataset.id })).filter(entry => !entry.player && entry.name.trim())
      const chosen = selfSelect.options.length ? selfSelect.value : selfSelect.dataset.saved
      const auto = cardSelf({ char: charName, roster: people })
      const named = auto === 'name' ? t`卡名「${charName}」就是角色` : auto === 'none' ? t`卡名只是标题` : people.find(entry => entry.id === auto)?.name ?? ''
      selfSelect.replaceChildren(
        option('', t`自动（现在是：${named}）`, chosen),
        option('name', t`卡名「${charName}」就是角色`, chosen),
        option('none', t`没有，卡名只是标题`, chosen),
        ...people.map(entry => option(entry.id, entry.name.trim(), chosen)),
      )
      // Someone chosen and then taken off the list: back to 自动.
      if (selfSelect.value !== chosen) selfSelect.value = ''
    }
    const selfRow = el('div', { class: 'roster-self' }, [
      el('label', {}, [el('span', { text: t`这张卡本身是谁` }), selfSelect]),
      el('p', { class: 'hint', text: t`认不出是谁说的台词归给他，视觉小说的常驻角色、群聊显示里也有他。卡名是书名或世界名（世界卡、多人卡）时选「没有，卡名只是标题」，卡名就不会被当成一个人。` }),
    ])

    function syncSummary() {
      syncSelf()
      const entries = boxes()
      const hasPlayer = [...list.querySelectorAll('[data-field="player"]')].some(input => input.checked)
      summary.textContent = t`角色名册（${entries.length} 人${entries.length && !hasPlayer ? t`，还没有主角` : ''}）`
      finder.box.hidden = entries.length < 6
      toggleAll.hidden = entries.length < 2
      toggleAll.textContent = entries.some(node => node.open) ? t`全部收起` : t`全部展开`
      if (finder.box.hidden && finder.input.value) {
        finder.input.value = ''
        filter()
      }
    }

    const blank = extra => ({ id: newEntryId(), name: '', aliases: '', kind: 'girl', player: false, looks: '', outfit: '', lora: '', loraTrigger: '', loraStrength: 0.8, ref: false, ...extra })
    /** One more on the list; false when it is full (ROSTER_MAX on the server). */
    const add = (entry, options) => {
      if (boxes().length >= ROSTER_MAX) return false
      const node = entryBox(entry, options)
      list.append(node)
      changed()
      syncSummary()
      return node
    }
    /** A blank sheet to fill in, open and in view. */
    const addBlank = extra => {
      const node = add(blank(extra), { open: true })
      if (!node) return toast(t`名册最多 ${ROSTER_MAX} 人`)
      if (finder.input.value) {
        finder.input.value = ''
        filter()
      }
      node.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      node.querySelector('[data-field="name"]').select()
    }
    /** Drafted entries that nobody on the page goes by yet, marked new; how many there were room for. */
    const addDrafted = entries => {
      const taken = takenNames()
      const fresh = entries.filter(e => ![e.name, ...splitNames(e.aliases)].some(name => taken.has(name.trim().toLowerCase())))
      let added = 0
      for (const entry of fresh) if (add(entry, { flag: 'new' })) added++
      return { added, full: added < fresh.length }
    }
    const draft = guard(async () => {
      draftButton.disabled = true
      status.textContent = t`正在分批读卡和世界书，最多调用辅助模型 6 次…`
      try {
        const { roster, model, partial } = await api(`/api/cards/${cardId}/roster/draft`, { method: 'POST', body: {} })
        const hasPlayer = collectRoster($('media-form')).some(e => e.player)
        const { added, full } = addDrafted(roster.map(e => ({ ...e, player: e.player && !hasPlayer, ref: false })))
        box.open = true
        status.textContent = t`${model} 列出 ${roster.length} 人，新增 ${added} 人（标着「新」）。请核对后保存。` + (partial ? t`部分资料未读完或结果不完整，请核对名册。` : '') + (full ? t`名册最多 ${ROSTER_MAX} 人，其余的没加。` : '')
      } catch (error) {
        status.textContent = ''
        throw error
      } finally {
        draftButton.disabled = false
      }
    })
    const draftButton = el('button', { type: 'button', class: 'btn small', text: t`让辅助模型起草`, title: t`读这张卡的描述和世界书，列出主要角色和主角的长相、衣着` + t`长卡会分批起草，最多调用辅助模型 6 次。`, onclick: draft })
    // 从对话里补充: whoever joined the story in the open chat's recent turns and is
    // not in the list yet, and the names the story calls those it has by now.
    const chat = getChat()
    const ownChat = chat?.cardId === cardId ? chat : null
    const fromChat = guard(async () => {
      chatButton.disabled = true
      status.textContent = t`辅助模型在读最近几轮对话，可能要一两分钟…`
      try {
        const cast = collectRoster($('media-form')).map(({ id, name, aliases, player }) => ({ id, name, aliases, player }))
        const { roster, fixes = [], model } = await api(`/api/cards/${cardId}/roster/draft-chat`, { method: 'POST', body: { chatId: ownChat.id, cast } })
        let fixed = 0
        for (const fix of fixes) {
          const node = boxes().find(item => item.dataset.id === fix.id)
          if (node && fixers.get(node)?.(fix)) fixed++
        }
        const { added, full } = addDrafted(roster.map(e => ({ ...e, player: false, ref: false })))
        box.open = true
        if (finder.input.value) {
          finder.input.value = ''
          filter()
        }
        list.querySelector('.roster-entry[data-flag]:not([data-flag=""])')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        const found = [added ? t`${added} 个新角色` : '', fixed ? t`${fixed} 个角色的新名字（别称或改名）` : ''].filter(Boolean).join(t`，`)
        status.textContent = (found ? t`${model} 从对话里找到 ${found}，都标出来了，看过、改好再保存。` : t`${model} 没在最近几轮里找到名册之外的角色，也没有要补的名字。`) + (full ? t`名册最多 ${ROSTER_MAX} 人，其余的没加。` : '')
      } catch (error) {
        status.textContent = ''
        throw error
      } finally {
        chatButton.disabled = !ownChat
      }
    })
    const chatButton = el('button', {
      type: 'button', class: 'btn small', text: t`从对话里补充`, disabled: !ownChat, onclick: fromChat,
      title: ownChat ? t`读正在打开的对话最近几轮：列出后来出场、名册里还没有的角色，给已有的角色补上剧情里的外号、改正写错的名字` : t`先打开这张卡的一个对话`,
    })
    const findClothes = guard(async () => {
      clothesButton.disabled = true
      status.textContent = t`辅助模型在读卡和世界书，可能要一两分钟…`
      try {
        const cast = collectRoster($('media-form'))
        const { found, model } = await api(`/api/cards/${cardId}/wardrobe/draft`, { method: 'POST', body: { cast } })
        let added = 0
        for (const item of found) {
          const node = boxes().find(one => one.dataset.id === item.id)
          if (!node) continue
          for (const outfit of item.wardrobe) if (outfitAdders.get(node)?.(outfit, { fresh: true })) added++
          node.open = true
        }
        box.open = true
        status.textContent = added ? t`${model} 找到 ${added} 套衣服，加进各人的衣柜了（标了颜色），看过、改好再保存。` : t`${model} 没在卡里找到别的衣服。`
        list.querySelector('.outfit-row.fresh')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      } catch (error) {
        status.textContent = ''
        throw error
      } finally {
        clothesButton.disabled = false
      }
    })
    const clothesButton = el('button', { type: 'button', class: 'btn small', text: t`从卡里找衣服`, title: t`读这张卡的描述和世界书，列出每个人除平时之外穿的衣服`, onclick: findClothes })
    box.append(
      el('div', { class: 'roster-actions' }, [
        el('button', { type: 'button', class: 'btn small', text: t`添加角色`, onclick: () => addBlank() }),
        el('button', { type: 'button', class: 'btn small', text: t`添加主角`, onclick: () => addBlank({ player: !collectRoster($('media-form')).some(e => e.player), name: t`主角`, kind: 'boy' }) }),
        draftButton,
        chatButton,
        clothesButton,
      ]),
      status,
      selfRow,
      el('p', { class: 'hint', text: t`名册里的人，长相按这里写的固定 tag 画，辅助模型只写谁在画面里、穿什么、在做什么。多人同框时每人单独成段，不会串。外貌和衣着用英文 tag。点一个人展开编辑。` }),
      tools,
      list,
      empty,
    )
    for (const entry of card.roster) list.append(entryBox(entry, { open: card.roster.length === 1 }))
    syncSummary()
    filter()
    return box
  }

  return { rosterEditor, collectRoster, loraList, readLoras }
}
