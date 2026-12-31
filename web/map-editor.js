// @ts-check
// 编辑地图 (修改角色卡 → 状态栏 → 地图, web/card-check.js): the places of a status bar's map in a window of their own.
// Everything is a draft here: 应用 gives the map back to the bar being edited, which is saved with the card; 取消
// changes nothing, an uploaded picture included (it goes to the card's 场景 only at 应用). Where pins stand and what
// is in whose way is worked out in web/shared/status-map.js.
import { t } from '/i18n.js'
import { MAP_PLACES, cleanMap, laidOut, withTried } from '/shared/status.js'
import { NO_PICTURE, arranged, asLines, crowded, freeSpot, mapScene, mapSceneLost, pasted, renamed, tooWide, untangled } from '/shared/status-map.js'
import { comboBox } from '/menu.js'
import { statusBar } from '/status.js'
import { shrink } from '/theme.js'

const PLAIN_RATIO = 16 / 9
const HISTORY = 100
// Key presses on one pin closer together than this are one step to take back.
const JOIN_MS = 800
const FIND_AT = 10
const LISTED = 6
const LOCK = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>'

const within = value => Math.max(0, Math.min(100, Math.round(value * 10) / 10))
const few = names => (names.length > LISTED ? t`${names.slice(0, LISTED).join(t`、`)} 等 ${names.length} 处` : names.join(t`、`))

/**
 * @param options - { map: the bar's map now, api, cardId, scenes: the card's 场景 (null: not read), path: the variable the
 *   map shows, label: what the bar calls it, state: the variables the preview shows, known: the places they name }
 * → { map: as it is to be ({ places, here?, scene? }), scenes: the card's 场景, with one added here }; null when left.
 */
export function editMap(el, { map, api, cardId, scenes: found, path, label = '', state: variables = {}, known = [] }) {
  return new Promise(resolve => {
    const start = cleanMap(map) ?? { places: [] }
    // As the bar shows it now, each place with a spot of its own from here on: moving one leaves the others.
    let draft = { places: laidOut(start.places), scene: start.scene ?? '' }
    const opened = JSON.stringify(draft)
    // Names chats may already use: a place renamed keeps answering to them.
    const used = new Set(start.places.flatMap(place => [place.name, ...(place.aliases ?? [])]))
    const past = []
    const future = []
    let joined = { key: '', at: 0 }
    let scenes = found
    const uploads = new Map() // id → data URL, till 应用
    let picked = ''
    let finding = ''
    let pane = '' // 'picture' | 'lines'
    let seen = '' // the player's view: '' | 'start' | 'all'
    let ratio = PLAIN_RATIO
    let drag = null
    let busy = false

    const placeOf = name => draft.places.find(place => place.name === name)
    const dirty = () => JSON.stringify(draft) !== opened

    /** The draft as `next`; one step to take back. `join`: the same step as the one just before it with that key. */
    function commit(next, { join = '' } = {}) {
      if (JSON.stringify(next) === JSON.stringify(draft)) return
      const now = Date.now()
      if (!join || join !== joined.key || now - joined.at > JOIN_MS) {
        past.push(draft)
        if (past.length > HISTORY) past.shift()
      }
      joined = { key: join, at: now }
      future.length = 0
      draft = next
    }
    function step(from, to) {
      if (!from.length || drag) return
      to.push(draft)
      draft = from.pop()
      joined = { key: '', at: 0 }
      if (picked && !placeOf(picked)) picked = ''
      say('')
      render()
    }
    const undo = () => step(past, future)
    const redo = () => step(future, past)
    /** One place as `change` makes it; a key given undefined is taken off. */
    function put(name, change, options) {
      const places = draft.places.map(place => (place.name === name ? Object.fromEntries(Object.entries({ ...place, ...change }).filter(([, value]) => value !== undefined)) : place))
      commit({ ...draft, places }, options)
    }

    // ─── The window ─────────────────────────────────────────────────────
    const said = el('p', { class: 'me-said', role: 'status', 'aria-live': 'polite' })
    function say(text, bad = false) {
      said.textContent = text
      said.classList.toggle('bad', bad)
    }
    const undoButton = el('button', { type: 'button', class: 'btn small me-undo', text: t`撤销`, title: 'Ctrl+Z', onclick: undo })
    const redoButton = el('button', { type: 'button', class: 'btn small me-redo', text: t`重做`, title: 'Ctrl+Y', onclick: redo })
    const done = el('button', { type: 'button', class: 'btn small primary me-apply', text: t`应用`, title: t`放进正在改的状态栏；回到上一页点「保存」才写进角色卡`, onclick: () => apply() })
    const stage = el('div', { class: 'status-map-stage me-stage' })
    const tools = el('div', { class: 'me-tools' })
    const under = el('div', { class: 'me-under' })
    const list = el('div', { class: 'me-list' })
    const props = el('div', { class: 'me-props' })
    const drawer = el('div', { class: 'me-pane' })
    const player = el('div', { class: 'me-player' })
    const dialog = el('dialog', { class: 'dialog map-editor', tabindex: '-1', 'aria-label': t`编辑地图` }, [
      el('header', { class: 'me-head' }, [
        el('h2', { text: t`编辑地图` }),
        el('span', { class: 'grow' }),
        undoButton,
        redoButton,
        el('button', { type: 'button', class: 'btn small ghost me-leave', text: t`取消`, onclick: () => leave() }),
        done,
      ]),
      el('div', { class: 'me-body' }, [list, el('div', { class: 'me-work' }, [tools, drawer, said, stage, player, under]), props]),
    ])

    function finish(result) {
      if (dialog.open) dialog.close()
      dialog.remove()
      resolve(result)
    }
    async function leave() {
      if (busy) return
      if (dirty()) {
        const { askYes } = await import('/plot-map.js')
        if (!(await askYes(el, t`地图改过，还没应用。放弃这些改动？`, { yes: t`放弃`, no: t`继续编辑` }))) return
      }
      finish(null)
    }
    async function apply() {
      if (busy) return
      let { scene } = draft
      if (uploads.has(scene)) {
        busy = true
        done.disabled = true
        say(t`正在保存底图…`)
        try {
          // Not called 地图: one called so shows on the map by its name alone, the bar saved or not.
          const result = await api(`/api/cards/${cardId}/scenes`, { method: 'POST', body: { name: freeName(t`地图底图`), image: uploads.get(scene) } })
          scene = result.scene.id
          scenes = result.scenes
        } catch (error) {
          busy = false
          done.disabled = false
          say(t`底图没有存上：${error.message}。地点和位置都还在，可以再点「应用」。`, true)
          return
        }
      }
      finish({ map: cleanMap({ ...start, places: draft.places, scene }) ?? { places: [] }, scenes })
    }
    function freeName(base) {
      const taken = new Set((scenes ?? []).map(scene => scene.name))
      let name = base
      for (let n = 2; taken.has(name); n++) name = `${base} ${n}`
      return name
    }

    // ─── The picture ────────────────────────────────────────────────────
    const srcOf = scene => `/api/scenes/${cardId}/${scene.file}`
    function picture() {
      if (uploads.has(draft.scene)) return uploads.get(draft.scene)
      const scene = mapScene(scenes, { scene: draft.scene })
      return scene ? srcOf(scene) : ''
    }
    let shown = { src: '', node: null, failed: false }
    /** The picture on the stage, loaded once for each address: its shape says where names run into each other. */
    function pictureNode() {
      const src = picture()
      if (shown.src !== src) {
        /** @type {{ src: string, node: HTMLImageElement | null, failed: boolean }} */
        const mine = (shown = { src, node: null, failed: false })
        ratio = PLAIN_RATIO
        const known = then => {
          if (shown !== mine || !dialog.open) return
          then()
          // Not under a pin being dragged: it is drawn again as that ends.
          if (!drag) render()
        }
        if (src) {
          mine.node = el('img', {
            class: 'status-map-img', src, alt: '', draggable: 'false',
            onload: () => known(() => (ratio = mine.node.naturalWidth / mine.node.naturalHeight || PLAIN_RATIO)),
            onerror: () => known(() => (mine.failed = true)),
          })
        }
      }
      return shown.failed ? null : shown.node
    }

    async function readScenes() {
      try {
        scenes = (await api(`/api/cards/${cardId}/scenes`))?.scenes ?? []
        if (shown.failed) shown = { src: '', node: null, failed: false }
        say('')
      } catch (error) {
        say(t`读不到这张卡的场景图：${error.message}`, true)
      }
      if (dialog.open && !drag) render()
    }

    function choosePicture(scene) {
      commit({ ...draft, scene })
      render()
      say(t`换了底图，地点的位置没动。`)
    }
    async function upload(file) {
      if (!file) return
      try {
        const image = await shrink(file)
        const id = `new-${uploads.size + 1}`
        uploads.set(id, image)
        if (dialog.open) choosePicture(id)
      } catch (error) {
        say(error.message, true)
      }
    }

    function picturePane() {
      const named = mapScene(scenes, null)
      const choice = (id, title, { src = '', hint = '' } = {}) => el('button', { type: 'button', class: 'me-picture', 'data-scene': id || 'auto', 'aria-pressed': String(draft.scene === id), title: hint || title, onclick: () => choosePicture(id) }, [
        src ? el('img', { src, alt: '', loading: 'lazy', draggable: 'false' }) : el('i', { class: 'me-no-picture', 'aria-hidden': 'true' }),
        el('span', { text: title }),
      ])
      const drawn = (scenes ?? []).filter(scene => scene.file)
      const bare = (scenes ?? []).filter(scene => !scene.file)
      const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: () => upload(file.files[0]) })
      return [
        el('div', { class: 'me-pictures' }, [
          choice('', named ? t`自动：${named.name}` : t`自动`, { src: named ? srcOf(named) : '', hint: t`用名字叫「地图」的场景图，没有就不带图` }),
          choice(NO_PICTURE, t`不用图`),
          ...[...uploads].map(([id, src]) => choice(id, t`刚选的图`, { src })),
          ...drawn.map(scene => choice(scene.id, scene.name, { src: srcOf(scene) })),
        ]),
        el('div', { class: 'me-row' }, [
          el('button', { type: 'button', class: 'btn small', text: t`上传图片…`, onclick: () => file.click() }),
          file,
          el('button', { type: 'button', class: 'btn small ghost', text: t`重新读取`, title: t`在别处画了或传了场景图以后，点这里就能看到；地点和位置不动`, onclick: () => readScenes() }),
          bare.length ? el('small', { class: 'hint', text: t`还没有图、选不了的场景：${few(bare.map(scene => scene.name))}。` }) : null,
        ]),
      ]
    }

    // ─── Pasted lines ───────────────────────────────────────────────────
    let lines = ''
    let only = false
    function linesPane() {
      const about = el('p', { class: 'hint me-about', 'aria-live': 'polite' })
      const go = el('button', { type: 'button', class: 'btn small primary me-go', text: t`放进地图` })
      const read = () => pasted(draft.places, lines, { ratio, only })
      const tell = () => {
        const result = read()
        const parts = [
          result.added.length ? t`新增 ${result.added.length} 处` : '',
          result.changed.length ? t`改片区 ${result.changed.length} 处` : '',
          result.kept.length ? t`不变 ${result.kept.length} 处` : '',
          result.gone.length && lines.trim() ? t`删掉 ${result.gone.length} 处：${few(result.gone)}` : '',
          result.repeated.length ? t`重复写了：${few(result.repeated)}` : '',
          result.long.length ? t`太长放不进（地名最多 40 字，片区最多 16 字）：${few(result.long)}` : '',
          result.over.length ? t`超过 ${MAP_PLACES} 处放不下：${few(result.over)}` : '',
        ].filter(Boolean)
        about.textContent = parts.length ? parts.join(' · ') : t`一行一个地点，可以在前面写它属于哪一片。已经在图上的地点位置不变。`
        // An empty box is no list to delete by.
        go.disabled = !lines.trim() || !(result.added.length || result.changed.length || result.gone.length)
      }
      const area = el('textarea', { rows: 7, spellcheck: 'false', 'aria-label': t`地图上的地点`, placeholder: t`一行一个地点，可以在前面写它属于哪一片，比如：\n上城区：白塔神殿\n下城区：旧桥酒馆`, oninput: () => {
        lines = area.value
        tell()
      } })
      area.value = lines
      const whole = el('input', { type: 'checkbox', onchange: () => {
        only = whole.checked
        tell()
      } })
      whole.checked = only
      go.addEventListener('click', () => {
        const result = read()
        commit({ ...draft, places: result.places })
        // What did not go in stays in the box, to be put right.
        const rest = [...result.long, ...result.over]
        lines = rest.join('\n')
        only = false
        if (!rest.length) pane = ''
        if (picked && !placeOf(picked)) picked = ''
        render()
        say(rest.length ? t`还有 ${rest.length} 行没放进去，留在框里。` : t`地图上现在有 ${draft.places.length} 处。`, rest.length > 0)
      })
      tell()
      return [
        area,
        about,
        el('div', { class: 'me-row' }, [
          go,
          el('label', { class: 'front-check', title: t`框里没写到的地点从地图上删掉（可以撤销）` }, [whole, el('span', { text: t`没写到的地点删掉` })]),
          el('span', { class: 'grow' }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`填入现在的地点`, onclick: () => {
            lines = asLines(draft.places)
            area.value = lines
            tell()
          } }),
        ]),
      ]
    }

    function showPane(name) {
      pane = pane === name ? '' : name
      seen = ''
      render()
      if (pane === 'lines') drawer.querySelector('textarea')?.focus()
    }

    // ─── Places ─────────────────────────────────────────────────────────
    function addPlaces(names) {
      const room = MAP_PLACES - draft.places.length
      const before = draft.places.length
      let { places } = draft
      for (const name of names.slice(0, room)) places = [...places, { name, ...freeSpot(places, { name }, { ratio }) }]
      commit({ ...draft, places: before ? places : arranged(places, ratio) })
      render()
      const left = names.length - room
      say(left > 0 ? t`一张地图最多 ${MAP_PLACES} 处，还有 ${left} 处没加。` : t`加了 ${names.length} 处。`, left > 0)
    }
    function addOne() {
      if (draft.places.length >= MAP_PLACES) return say(t`一张地图最多 ${MAP_PLACES} 处。`, true)
      const base = t`新地点`
      let name = base
      for (let n = 2; placeOf(name); n++) name = `${base} ${n}`
      const zone = placeOf(picked)?.zone
      const place = { name, ...(zone ? { zone } : {}) }
      commit({ ...draft, places: [...draft.places, { ...place, ...freeSpot(draft.places, place, { ratio }) }] })
      picked = name
      seen = ''
      say('')
      render()
      const box = props.querySelector('input')
      box?.focus()
      box?.select()
    }
    function remove(name) {
      commit({ ...draft, places: draft.places.filter(place => place.name !== name) })
      picked = ''
      render()
      say(t`删掉了「${name}」，可以撤销。`)
    }
    function pick(name, { focus = false } = {}) {
      picked = name
      render()
      if (focus) pins.get(name)?.focus()
    }

    const touchingNames = () => new Set(crowded(draft.places, ratio).flat().map(i => draft.places[i].name))

    function drawList() {
      const touching = touchingNames()
      if (draft.places.length < FIND_AT) finding = ''
      const want = finding.trim().toLowerCase()
      const rows = draft.places.filter(place => !want || [place.name, place.short, place.zone, ...(place.aliases ?? [])].some(text => text?.toLowerCase().includes(want)))
      const zones = [...new Set(rows.map(place => place.zone ?? ''))]
      const missing = known.filter(name => name.length <= 40 && !draft.places.some(place => place.name === name || place.aliases?.includes(name)))
      const items = el('div', { class: 'me-items' }, zones.flatMap(zone => [
        zone || zones.length > 1 ? el('h3', { text: zone || t`没写片区` }) : null,
        ...rows.filter(place => (place.zone ?? '') === zone).map(place => el('button', { type: 'button', class: 'me-item', 'aria-pressed': String(place.name === picked), onclick: () => pick(place.name) }, [
          el('span', { class: 'me-item-name', text: place.name }),
          touching.has(place.name) ? el('span', { class: 'status-chip warn', text: t`重叠` }) : null,
          place.locked ? el('i', { class: 'me-lock', title: t`位置已锁定`, html: LOCK }) : null,
        ])),
      ]))
      const scroll = list.querySelector('.me-items')?.scrollTop ?? 0
      const typing = document.activeElement?.classList.contains('me-find') ? /** @type {HTMLInputElement} */ (document.activeElement).selectionStart : null
      const find = draft.places.length >= FIND_AT ? el('input', { type: 'search', class: 'me-find', value: finding, placeholder: t`找地点`, 'aria-label': t`找地点`, oninput: () => {
        finding = find.value
        drawList()
      } }) : null
      list.replaceChildren(...[
        el('div', { class: 'me-row' }, [
          el('b', { class: 'me-count', text: t`地点 ${draft.places.length} / ${MAP_PLACES}` }),
          el('span', { class: 'grow' }),
          el('button', { type: 'button', class: 'btn small me-add', text: t`＋ 地点`, onclick: addOne }),
          el('button', { type: 'button', class: 'btn small me-paste', 'aria-pressed': String(pane === 'lines'), text: t`粘贴一批…`, onclick: () => showPane('lines') }),
        ]),
        find,
        missing.length ? el('button', { type: 'button', class: 'btn small ghost me-known', text: t`加上变量里已有的 ${missing.length} 处`, title: few(missing), onclick: () => addPlaces(missing) }) : null,
        rows.length ? items : el('p', { class: 'hint', text: want ? t`没有叫这个的地点。` : t`还没有地点。点「＋ 地点」加一个，或者「粘贴一批…」。` }),
      ].filter(Boolean))
      items.scrollTop = scroll
      if (typing !== null && find) {
        find.focus()
        find.setSelectionRange(typing, typing)
      }
    }

    function drawProps() {
      const place = placeOf(picked)
      if (!place) {
        props.replaceChildren(el('p', { class: 'hint', text: draft.places.length ? t`点图钉或列表里的地点，在这里改它的名字、片区和位置。拖动图钉摆位置；选中后用方向键一次移 1%，按住 Shift 移 0.1%。` : t`先加几个地点。没有底图也能做出地图。` }))
        return
      }
      const field = (words, input) => el('label', {}, [el('span', { text: words }), input])
      const name = el('input', { class: 'me-name', value: place.name, maxlength: 40, onchange: () => {
        const index = draft.places.indexOf(place)
        const next = renamed(draft.places, index, name.value, { known: used.has(place.name) })
        if (!next) {
          const wanted = name.value.trim()
          name.value = place.name
          say(wanted ? t`已经有一个叫「${wanted}」的地点了。` : t`地点要有名字。`, true)
          return
        }
        commit({ ...draft, places: next })
        picked = next[index].name
        say('')
        later()
      } })
      const text = (key, max) => {
        const input = el('input', { class: `me-${key}`, value: place[key] ?? '', maxlength: max, onchange: () => {
          put(place.name, { [key]: input.value.trim() || undefined })
          later()
        } })
        return input
      }
      const number = key => {
        const input = el('input', { type: 'number', min: 0, max: 100, step: 0.1, value: place[key], disabled: Boolean(place.locked), 'data-axis': key, onchange: () => {
          if (input.value !== '' && Number.isFinite(Number(input.value))) put(place.name, { [key]: within(Number(input.value)) })
          later()
        } })
        return input
      }
      const lock = el('input', { type: 'checkbox', class: 'me-locked', onchange: () => {
        put(place.name, { locked: lock.checked || undefined })
        later()
      } })
      lock.checked = place.locked === true
      const zones = [...new Set(draft.places.map(one => one.zone).filter(Boolean))]
      props.replaceChildren(...[
        field(t`名称`, name),
        field(t`简称（图钉上显示，可以不写）`, text('short', 12)),
        field(t`片区`, comboBox(el, { input: text('zone', 16), options: () => zones }).box),
        el('div', { class: 'me-xy' }, [field(t`横向 %`, number('x')), field(t`纵向 %`, number('y'))]),
        el('label', { class: 'front-check', title: t`锁定后拖不动，「拆开重叠」和「全部重排」也不动它` }, [lock, el('span', { text: t`锁定位置` })]),
        place.aliases?.length ? el('div', { class: 'me-aliases' }, [
          el('small', { class: 'hint', text: t`以前的名字，变量里还这么写时照样认得：` }),
          ...place.aliases.map(alias => el('button', { type: 'button', class: 'status-chip pick', title: t`不再认这个名字`, text: `${alias} ×`, onclick: () => {
            const left = place.aliases.filter(one => one !== alias)
            put(place.name, { aliases: left.length ? left : undefined })
            render()
          } })),
        ]) : null,
        el('button', { type: 'button', class: 'btn small ghost danger me-remove', text: t`删掉这个地点`, onclick: () => remove(place.name) }),
      ].filter(Boolean))
    }

    // ─── Pins ───────────────────────────────────────────────────────────
    const pins = new Map()
    function stand(pin, spot) {
      pin.style.left = `${spot.x}%`
      pin.style.top = `${spot.y}%`
      for (const input of props.querySelectorAll('[data-axis]')) input.value = spot[input.dataset.axis]
    }
    function endDrag(keep) {
      if (!drag) return
      const { place, spot, moved } = drag
      drag = null
      if (keep && moved) put(place.name, spot)
      render()
      pins.get(place.name)?.focus({ preventScroll: true })
    }
    /** The pin a press is for: the one whose dot or name it is on, else the nearest (their room for a finger overlaps). */
    function pressed(event) {
      const on = event.target.closest?.('.cc-map-pin')
      if (!on || event.target !== on) return on ?? null
      const away = pin => {
        const box = pin.firstChild.getBoundingClientRect()
        return Math.hypot(event.clientX - box.x - box.width / 2, event.clientY - box.y - box.height / 2)
      }
      return [...pins.values()].reduce((best, pin) => (away(pin) < away(best) ? pin : best), on)
    }
    stage.addEventListener('pointerdown', event => {
      // A second finger: what was being dragged goes back.
      if (drag) {
        endDrag(false)
        return
      }
      const pin = pressed(event)
      if (event.button || !pin) return
      event.preventDefault()
      const index = [...pins.values()].indexOf(pin)
      // What is being typed beside the map is taken in first (its change comes as it loses focus, and draws the pins anew).
      ;/** @type {HTMLElement | null} */ (document.activeElement)?.blur?.()
      const place = draft.places[index]
      picked = place.name
      render()
      pins.get(picked).focus({ preventScroll: true })
      if (place.locked) return
      drag = { place, pin: pins.get(picked), pointer: event.pointerId, spot: { x: place.x, y: place.y }, moved: false, from: { x: event.clientX, y: event.clientY }, box: stage.getBoundingClientRect() }
      stage.setPointerCapture(event.pointerId)
    })
    stage.addEventListener('pointermove', event => {
      if (drag?.pointer !== event.pointerId) return
      const [dx, dy] = [event.clientX - drag.from.x, event.clientY - drag.from.y]
      // A tap that trembles is no move.
      if (!drag.moved && Math.hypot(dx, dy) < 4) return
      drag.moved = true
      drag.pin.classList.add('moving')
      drag.spot = { x: within(drag.place.x + (dx / drag.box.width) * 100), y: within(drag.place.y + (dy / drag.box.height) * 100) }
      stand(drag.pin, drag.spot)
    })
    stage.addEventListener('pointerup', event => {
      if (drag?.pointer === event.pointerId) endDrag(true)
    })
    stage.addEventListener('pointercancel', () => endDrag(false))
    function pinOf(place, touching) {
      const pin = el('button', { type: 'button', class: `status-pin cc-map-pin${place.locked ? ' locked' : ''}${touching ? ' touching' : ''}`, 'aria-pressed': String(place.name === picked), title: place.locked ? t`「${place.name}」的位置已锁定` : t`拖到它在图上的位置`, style: `left:${place.x}%;top:${place.y}%` }, [
        el('i', { class: 'status-pin-dot', 'aria-hidden': 'true' }),
        el('span', { class: 'status-pin-name', text: place.short || place.name }),
      ])
      // Enter on it, or a screen reader's press.
      pin.addEventListener('click', event => {
        if (event.detail === 0) pick(place.name, { focus: true })
      })
      pin.addEventListener('keydown', event => {
        if (drag || event.ctrlKey || event.altKey || event.metaKey) return
        if (event.key === 'Delete') {
          event.preventDefault()
          remove(place.name)
          return
        }
        const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
        if (!way) return
        event.preventDefault()
        if (place.locked) {
          say(t`「${place.name}」的位置已锁定`, true)
          return
        }
        const by = event.shiftKey ? 0.1 : 1
        put(place.name, { x: within(place.x + way[0] * by), y: within(place.y + way[1] * by) }, { join: `key:${place.name}` })
        pick(place.name, { focus: true })
      })
      return pin
    }

    function drawStage() {
      const image = pictureNode()
      const pairs = crowded(draft.places, ratio)
      const touching = new Set(pairs.flat())
      pins.clear()
      draft.places.forEach((place, i) => pins.set(place.name, pinOf(place, touching.has(i))))
      stage.className = `status-map-stage me-stage${image ? '' : ' plain'}`
      stage.style.setProperty('--ratio', String(ratio))
      stage.replaceChildren(...[image, ...pins.values()].filter(Boolean))
      return pairs
    }

    function drawUnder(pairs) {
      const lost = scenes !== null && !uploads.has(draft.scene) && mapSceneLost(scenes, draft)
      const trouble = shown.failed ? t`底图读取失败，先不带图编辑。` : scenes === null ? t`还没读到这张卡的场景图。` : lost ? t`原来选的底图不在了，重新选一张。` : ''
      under.replaceChildren(...[
        pairs.length ? el('button', { type: 'button', class: 'status-chip warn pick me-next', text: t`${pairs.length} 处重叠`, title: t`选中下一个重叠的地点`, onclick: () => {
          const names = [...touchingNames()]
          pick(names[(names.indexOf(picked) + 1) % names.length], { focus: true })
        } }) : null,
        trouble ? el('span', { class: 'me-bad', text: trouble }) : null,
        !trouble && tooWide(ratio) ? el('small', { class: 'hint', text: t`底图太宽，自动排列时地名可能重叠。可以手动移动图钉，或换一张高些的图。` }) : null,
        shown.failed || scenes === null ? el('button', { type: 'button', class: 'btn small ghost', text: t`重新读取`, onclick: () => readScenes() }) : null,
        shown.src && !shown.failed ? null : el('small', { class: 'hint', text: t`没有底图时是示意布局，位置不代表真实方位。` }),
      ].filter(Boolean))
    }

    function tidy(places, words) {
      commit({ ...draft, places })
      render()
      say(words)
    }
    function drawTools(pairs) {
      const view = (id, words, title) => el('button', { type: 'button', class: 'btn small', 'data-view': id || 'edit', 'aria-pressed': String(seen === id), title, text: words, onclick: () => {
        seen = id
        pane = ''
        say('')
        render()
      } })
      tools.replaceChildren(
        el('button', { type: 'button', class: 'btn small me-picture-open', 'aria-pressed': String(pane === 'picture'), text: t`底图…`, onclick: () => showPane('picture') }),
        el('button', { type: 'button', class: 'btn small me-untangle', disabled: !pairs.length || Boolean(seen), text: t`拆开重叠`, title: t`只挪压在一起的图钉，挪到旁边的空位；锁定的不动`, onclick: () => {
          const result = untangled(draft.places, ratio)
          tidy(result.places, result.left ? t`挪了 ${result.moved} 处，还有 ${result.left} 处挤着：给它们写个简称，或者解开锁定。` : t`挪了 ${result.moved} 处，现在没有重叠。`)
        } }),
        el('button', { type: 'button', class: 'btn small me-arrange', disabled: !draft.places.some(place => !place.locked) || Boolean(seen), text: t`全部重排`, title: t`按片区重新排一遍没锁定的地点（可以撤销）`, onclick: () => tidy(arranged(draft.places, ratio), t`重排好了，不满意可以撤销。`) }),
        el('span', { class: 'grow' }),
        el('div', { class: 'me-views', role: 'group', 'aria-label': t`看哪一种` }, [
          view('', t`编辑`, t`摆图钉、改地点`),
          view('start', t`玩家开局`, t`玩家刚开始时看到的地图；没去过的地点是问号`),
          view('all', t`全都去过`, t`所有地点都知道以后的地图`),
        ]),
      )
    }

    /** The map as a bar shows it: as the story starts, or with every place known. Only a look: no variable is changed. */
    function drawPlayer() {
      stage.hidden = Boolean(seen)
      under.hidden = Boolean(seen)
      player.hidden = !seen
      if (!seen) {
        player.replaceChildren()
        return
      }
      const spec = { title: '', fields: [{ path, label, show: 'map' }], map: cleanMap({ ...start, places: draft.places }) ?? { places: [] } }
      const state = seen === 'all' ? withTried(variables, { [path]: Object.fromEntries(draft.places.map(place => [place.name, {}])) }) : variables
      const bar = statusBar(el, spec, state, { collapsible: false, remembers: false, art: shown.src && !shown.failed ? { map: shown.src } : null })
      player.replaceChildren(bar ?? el('p', { class: 'hint', text: t`开局时「${label || path}」里还没有内容，状态栏上不显示地图。` }))
    }

    // A field's change comes as it is left, often by pressing a button: drawn only after that press is done, or the
    // button would be another by then and the click lost.
    let pressing = false
    let owed = false
    const settled = () => {
      pressing = false
      if (!owed) return
      owed = false
      if (dialog.open && !drag) render()
    }
    function later() {
      if (pressing) owed = true
      else render()
    }
    // Pressed again before the last press was seen to (a busy machine): what it left waits for the end of this one.
    let settling = 0
    dialog.addEventListener('mousedown', () => {
      clearTimeout(settling)
      pressing = true
    }, true)
    dialog.addEventListener('mouseup', () => {
      clearTimeout(settling)
      settling = setTimeout(settled)
    }, true)

    /** All of it drawn again, the keyboard left on what it was on (the pins, the list and the buttons are made anew). */
    function render() {
      owed = false
      const was = dialog.contains(document.activeElement) ? document.activeElement : null
      const onPin = stage.contains(was)
      const mark = was && was !== dialog ? { className: was.className, text: was.textContent } : null
      draw()
      if (!was || was.isConnected) return
      const same = [...dialog.querySelectorAll('button:not(:disabled), input, textarea')].find(one => one.className === mark.className && one.textContent === mark.text)
      ;((onPin && pins.get(picked)) || same || dialog).focus({ preventScroll: true })
    }
    function draw() {
      const pairs = drawStage()
      drawTools(pairs)
      drawUnder(pairs)
      drawList()
      drawProps()
      drawer.replaceChildren(...(pane === 'picture' ? picturePane() : pane === 'lines' ? linesPane() : []))
      drawer.hidden = !pane
      drawPlayer()
      undoButton.disabled = !past.length
      redoButton.disabled = !future.length
    }

    // ─── Keys ───────────────────────────────────────────────────────────
    dialog.addEventListener('cancel', event => {
      // A file picker closed inside sends one too: not this window's.
      if (event.target !== dialog) return
      event.preventDefault()
      if (drag) endDrag(false)
      else leave()
    })
    dialog.addEventListener('keydown', event => {
      if (event.key === 'Escape' && drag) {
        event.preventDefault()
        event.stopPropagation()
        endDrag(false)
        return
      }
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      // In a field being typed in, taking back is the field's own.
      if (event.target.matches?.('textarea, input:not([type="checkbox"])')) return
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return
      event.preventDefault()
      if (key === 'y' || event.shiftKey) redo()
      else undo()
    })

    document.body.append(dialog)
    dialog.showModal()
    render()
    if (scenes === null) readScenes()
  })
}
