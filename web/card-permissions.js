// @ts-check
// 卡片界面权限 (角色卡菜单): what this card's own interface may do without a click
// from the player, as answered when it first asked (web/shared/frame-permissions.js),
// changed here. Each change is kept at once. A preset's 脚本权限 (预设) is the same panel
// for the Tavern Helper scripts the preset carries (web/card-scripts.js).
import { t } from '/i18n.js'

/**
 * @param deps - { el, permissions (createFramePermissions), onRelayChange(cardId) (frames already open learn the
 *   addresses their card may reach) }
 *   Only for a card: cardNow(id) (the card as the list has it now: scriptsOff, scriptsLock, workshopHeld),
 *   switchScripts(card, on) (关掉脚本 / 打开脚本, the list read again when it is done), openWorkshop() (where a hold
 *   of the workshop's is lifted). A plugin's 权限 is a window of its own (plugin-permissions.js).
 * @returns {{ open(card: { id: string, name: string, preset?: boolean, global?: boolean }): void }}
 */
export function initCardPermissions({ el, permissions, onRelayChange, cardNow = null, switchScripts = null, openWorkshop = null }) {
  let dialog = null

  const CHOICES = [
    ['', t`用到时再问`],
    ['allow', t`允许`],
    ['deny', t`不允许`],
  ]
  const choice = (value, label, onPick) => {
    const select = el('select', { 'aria-label': label }, CHOICES.map(([key, text]) => el('option', { value: key, text, selected: key === (value ?? '') })))
    select.addEventListener('change', () => onPick(select.value || null))
    return select
  }

  /**
   * @param card - { id, name }, a preset's { id: 'preset:<id>', name, preset: true }, or a global script's { id:
   *   'global:<name>', name, preset: true, global: true } (a script's wording, as a preset's).
   */
  function open(card) {
    dialog = dialog ?? (document.body.appendChild(el('dialog', { class: 'dialog card-permissions', 'aria-label': t`卡片界面权限` })))
    /** 这张卡的脚本: on or off (the whole of its code), ahead of what it may do while on. A card's only. */
    const scriptsRow = () => {
      const now = cardNow?.(card.id)
      if (!now || !switchScripts || card.preset) return null
      const held = now.workshopHeld && !now.scriptsOff
      const text = held
        ? [now.workshopHeld === 'abyss' ? t`脚本先关着：深渊区已关闭` : now.workshopHeld === 'adult' ? t`脚本先关着：成人内容已关闭` : t`脚本先关着：工坊的记录没读到`, now.workshopHeld === 'abyss' ? t`这张卡来自深渊区。在工坊的「源」里开启深渊区后，脚本照常运行` : now.workshopHeld === 'adult' ? t`这张卡是成人内容。在工坊的设置里打开成人内容后，脚本照常运行` : t`刷新页面再试`]
        : now.scriptsOff
          ? [t`这张卡的脚本：关着`, now.scriptsLock ? t`这张卡被工坊标为恶意内容，脚本是应用关掉的` : t`卡里的代码一概不运行：酒馆助手脚本停下，消息里的网页界面只显示、不能点。打开后照常运行。`]
          : [t`这张卡的脚本：开着`, t`关掉后卡里的代码一概不运行：酒馆助手脚本停下，消息里的网页界面只显示、不能点。对话和设置都不变，随时能再打开。`]
      const button = held
        ? el('button', { type: 'button', class: 'btn small', text: t`去工坊看看`, onclick: () => { dialog.close(); openWorkshop?.() } })
        : el('button', { type: 'button', class: `btn small${now.scriptsOff ? ' primary' : ''}`, text: now.scriptsOff ? t`打开脚本` : t`关掉脚本`, onclick: async () => {
            button.disabled = true
            try {
              await switchScripts(now, Boolean(now.scriptsOff))
            } finally {
              render()
            }
          } })
      return el('div', { class: `cp-row cp-scripts${now.scriptsOff || held ? ' off' : ''}` }, [el('div', { class: 'cp-text' }, [el('span', { class: 'cp-title', text: text[0] }), el('span', { class: 'hint', text: text[1] })]), button])
    }
    const render = () => {
      const kept = permissions.of(card.id)
      const row = (title, hint, control) => el('div', { class: 'cp-row' }, [el('div', { class: 'cp-text' }, [el('span', { class: 'cp-title', text: title }), el('span', { class: 'hint', text: hint })]), control])
      // The select already shows it: nothing to draw again (the focus stays where it is).
      const pick = kind => value => permissions.decide(card.id, kind, value)
      const origins = Object.entries(kept.relay)
      const addresses = origins.length
        ? origins.map(([origin, value]) =>
            row(
              origin,
              kept.local[origin] === 'allow' ? t`也允许过它连接这台电脑或局域网里的服务` : kept.local[origin] === 'deny' ? t`不允许它连接这台电脑或局域网里的服务` : '',
              choice(value, origin, decision => {
                permissions.decide(card.id, 'relay', decision, origin)
                onRelayChange?.(card.id)
                render()
              }),
            ),
          )
        : [el('p', { class: 'hint', text: t`还没有问过要连接哪个地址。` })]
      dialog.replaceChildren(
        el('form', { method: 'dialog', class: 'cp-form' }, [
          el('h2', { text: card.global ? t`全局脚本「${card.name}」的权限` : card.preset ? t`预设「${card.name}」的脚本权限` : t`「${card.name}」的卡片界面权限` }),
          el('p', { class: 'hint', text: card.global
            ? t`这个全局脚本第一次要做这些事时会问你一次，之后所有对话都照你的选择来，不再询问。每个全局脚本各问各的：允许了这个，别的全局脚本（包括以后导入的）还会再问；换成新版也重新问。角色卡和预设的权限管不到它，它的权限也管不到角色卡和预设。选「用到时再问」，下次用到时重新问。`
            : card.preset
            ? t`这个预设带的酒馆助手脚本第一次要做这些事时会问你一次，之后用这个预设的对话都照你的选择来，不再询问；角色卡自己的权限管不到它，它的权限也管不到角色卡。选「用到时再问」，下次用到时重新问。`
            : t`卡片界面（回复里卡片自带的网页界面）第一次要做这些事时会问你一次，之后照你的选择来，不再询问。选「用到时再问」，下次用到时重新问。` }),
          scriptsRow(),
          row(t`自己发送输入框里的内容`, card.preset ? t`你没有点它、它自己发出去的时候；每发一次按一轮对话计费。在脚本的窗口里点它的按钮发送算你自己发的，不用问。` : t`你没有点它、它自己发出去的时候；每发一次按一轮对话计费。在卡片界面里点它的按钮发送算你自己发的，不用问。`, choice(kept.send, t`自己发送输入框里的内容`, pick('send'))),
          row(t`自己调用模型`, card.preset ? t`每次按一次对话计费，内容不进对话。在服务器上运行的脚本也照这一项来，它们没法当场问你，没允许时会提示。` : t`比如生成角色信息；每次按一次对话计费，内容不进对话。`, choice(kept.generate, t`自己调用模型`, pick('generate'))),
          row(t`发送前改写请求`, t`用 SillyTavern 的事件改发给模型的内容。它看得到这一次发出的全部内容；改过的请求可能让提示词缓存失效。`, choice(kept.request, t`发送前改写请求`, pick('request'))),
          // Not asked any more (each change can be taken back); a 不允许 given before still holds, and is taken off here.
          card.preset || kept.preset !== 'deny' ? null : row(t`改预设`, t`你以前选过「不允许」，现在照旧不让它改。允许后不再问：它改了什么会有提示，在提示里或「改动和回收站」里都能撤销。`, el('button', { type: 'button', class: 'btn small', text: t`允许`, onclick: () => { permissions.decide(card.id, 'preset', null); render() } })),
          el('h3', { text: t`经 CicaTavern 连接的地址` }),
          el('p', { class: 'hint', text: card.preset ? t`脚本自己的网络请求，浏览器直接连不上时改由 CicaTavern 替它连接，它发出的内容会经过 CicaTavern。从网址加载的脚本，要先在 设置 → 更多 → 隐私与网络 里打开「加载酒馆助手脚本库」。` : t`卡片界面自己的网络请求，浏览器直接连不上时改由 CicaTavern 替它连接，它发出的内容会经过 CicaTavern。` }),
          ...addresses,
          el('div', { class: 'row end' }, [el('button', { class: 'btn primary', value: 'close', text: t`完成` })]),
        ]),
      )
    }
    render()
    if (!dialog.open) dialog.showModal()
  }

  return { open }
}
