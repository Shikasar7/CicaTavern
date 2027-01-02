// 潮声灯塔的画面。改画面改这个文件；布景的位置和颜色在 files/scene.json 里。
// 下面这行让它自己开一个窗口，玩家按「上灯塔」才启动。要留在最前面的注释里。
// @cica-on-demand

const app = window.CicaTavern
// 4.1.0 起，脚本能把自己的窗口放在正文旁边。更旧的应用和 SillyTavern 里没有，直接画，由它们决定怎么显示。
const own = app && app.apiVersion >= 3 ? app.scriptWindow : null

// ── 画面里能做的事 ──
// id 会存进剧情，发布以后别改。label 显示在输入框上方，玩家能点掉。tells 告诉模型发生了什么。
// typed：玩家不点画面、直接打字也算数，单独写一行这样的话就当做过。
const ACTS = {
  letter: {
    id: '潮声灯塔/拆信', label: '拆了信', button: '拆信',
    tells: '（刚才在画面里，玩家拆开了桌上那封信，信上只有一句：「风大，今晚别等我。」）',
    typed: /^我?(拆信|拆开(桌上)?(的|那封)?信|把信拆开)$/,
  },
  lamp: {
    id: '潮声灯塔/点灯', label: '点了灯', button: '点灯',
    tells: '（刚才在画面里，玩家点亮了窗边的灯，海面上亮了一下。）',
    typed: /^我?(点灯|点亮(窗边)?(的|那盏)?灯|把灯点(亮|上))$/,
  },
}
const done = new Set() // 已经做过的，'letter'、'lamp'

// ── 搭界面：一块画布，底下一排按钮（手机和键盘也能用）──
let canvas, pen, buttons, note
let scene = null
let bell = ''
function build() {
  document.head.insertAdjacentHTML('beforeend', `<style>
    .tower { position: fixed; inset: 0; display: flex; flex-direction: column; background: #16110e; color: #f3e6d2; font: 15px/1.6 system-ui, sans-serif; }
    .tower canvas { flex: 1; min-height: 0; width: 100%; touch-action: manipulation; }
    .tower p { margin: 0; padding: 8px 14px 0; min-height: 1.6em; }
    .tower nav { display: flex; gap: 8px; padding: 8px 14px 14px; }
    .tower button { min-height: 40px; padding: 6px 18px; border: 1px solid #7a5236; border-radius: 999px; background: #2b2420; color: inherit; font: inherit; }
    .tower button:disabled { opacity: .45; }
  </style>`)
  document.body.insertAdjacentHTML('beforeend', `<main class="tower"><canvas aria-label="灯塔的值班室。画面里能点的，下面的按钮都有"></canvas><p role="status">正在上楼…</p><nav></nav></main>`)
  canvas = document.querySelector('.tower canvas')
  pen = canvas.getContext('2d')
  note = document.querySelector('.tower p')
  buttons = Object.fromEntries(Object.entries(ACTS).map(([key, act]) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = act.button
    button.onclick = () => perform(key)
    document.querySelector('.tower nav').append(button)
    return [key, button]
  }))
  canvas.addEventListener('click', event => {
    const box = canvas.getBoundingClientRect()
    const [x, y] = [((event.clientX - box.left) / box.width) * 100, ((event.clientY - box.top) / box.height) * 100]
    const on = thing => x >= thing.左 && x <= thing.左 + thing.宽 && y >= thing.上 && y <= thing.上 + thing.高
    if (on(scene.信)) perform('letter')
    else if (on(scene.灯)) perform('lamp')
  })
  new ResizeObserver(fit).observe(canvas)
}
/** 画布跟着窗口的大小走；太密的屏幕只画到两倍，省电。 */
function fit() {
  const dense = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * dense))
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * dense))
  if (scene) draw(performance.now())
}

// ── 附带文件：按名字取，名字写在 cicatavern-pack.json 的 files 里 ──
async function load() {
  const url = app && app.assetUrl ? app.assetUrl({ file: '布景' }) : ''
  if (!url) throw new Error('这张卡少了布景。请用 CicaTavern 4.1.0 或更新的版本，重新导入原来的文件包')
  scene = await (await fetch(url)).json()
  bell = app.assetUrl({ file: '钟声' })
}

// ── 做一件事：画面马上变，再告诉模型 ──
function perform(key) {
  if (done.has(key) || !scene) return
  const act = ACTS[key]
  done.add(key)
  show()
  if (key === 'lamp' && bell) new Audio(bell).play().catch(() => {})
  // 跟着玩家的下一句话走，不会自己发送。withMessage：算玩家那条消息的一部分，编辑重发也会带上。
  injectPrompts([{ id: act.id, label: act.label, position: 'in_chat', depth: 0, role: 'user', content: act.tells }], { once: true, withMessage: true })
}
/** 照剧情把画面摆好：重新打开、换分支、删消息、玩家点掉一个动作以后都要。 */
async function restore() {
  if (!app || !app.chat || !app.chat.injections) return
  const [{ waiting, sent }, { messages }] = await Promise.all([app.chat.injections(), app.chat.messages({ from: -100 })])
  const ids = new Set([...sent, ...waiting].map(one => one.id))
  const said = messages.filter(one => one.role === 'user').flatMap(one => one.text.split('\n')).map(line => line.replace(/[\s，。！,.!]/g, ''))
  done.clear()
  for (const [key, act] of Object.entries(ACTS)) if (ids.has(act.id) || said.some(line => act.typed.test(line))) done.add(key)
  show()
}
function show() {
  note.textContent = done.has('letter') ? '信上只有一句：「风大，今晚别等我。」' : done.has('lamp') ? '灯亮了。海面上也亮了一下。' : '风把窗框吹得直响。桌上有一封没拆的信。'
  for (const [key, button] of Object.entries(buttons)) button.disabled = done.has(key)
}

// ── 画一帧 ──
function draw(time) {
  const [w, h] = [canvas.width, canvas.height]
  const at = ({ 左, 上, 宽, 高 }) => [(左 * w) / 100, (上 * h) / 100, (宽 * w) / 100, (高 * h) / 100]
  const box = (color, ...rect) => { pen.fillStyle = color; pen.fillRect(...rect) }
  box(scene.墙, 0, 0, w, h)
  // 窗外：天、海，和一束慢慢转的光
  const [x, y, wide, high] = at(scene.窗)
  pen.save()
  pen.beginPath()
  pen.rect(x, y, wide, high)
  pen.clip()
  const sky = pen.createLinearGradient(0, y, 0, y + high)
  scene.天空.forEach((color, i, all) => sky.addColorStop(i / (all.length - 1), color))
  box(sky, x, y, wide, high)
  box(scene.海, x, y + high * 0.72, wide, high * 0.28)
  if (done.has('lamp')) {
    const turn = time / 2600
    pen.globalAlpha = 0.16 + 0.1 * Math.cos(turn)
    pen.fillStyle = scene.灯.光
    pen.beginPath()
    pen.moveTo(x + wide, y + high * 0.72)
    pen.lineTo(x, y + high * (0.35 + 0.3 * Math.sin(turn)))
    pen.lineTo(x, y + high * (0.62 + 0.3 * Math.sin(turn)))
    pen.fill()
  }
  pen.restore()
  pen.strokeStyle = scene.窗.框
  pen.lineWidth = Math.max(4, w * 0.012)
  pen.strokeRect(x, y, wide, high)
  // 桌子
  const top = (scene.桌子.上沿 * h) / 100
  box(scene.桌子.颜色, 0, top, w, h - top)
  box(scene.桌子.边, 0, top, w, Math.max(3, h * 0.012))
  // 灯
  const [lx, ly, lw, lh] = at(scene.灯)
  if (done.has('lamp')) {
    const flicker = 1 + 0.03 * Math.sin(time / 130)
    const glow = pen.createRadialGradient(lx + lw / 2, ly + lh * 0.4, 0, lx + lw / 2, ly + lh * 0.4, w * 0.42 * flicker)
    glow.addColorStop(0, `${scene.灯.光}cc`)
    glow.addColorStop(1, `${scene.灯.光}00`)
    box(glow, 0, 0, w, h)
  }
  box('#3b2c22', lx, ly + lh * 0.82, lw, lh * 0.18)
  box(done.has('lamp') ? scene.灯.光 : '#55606a', lx + lw * 0.18, ly + lh * 0.14, lw * 0.64, lh * 0.68)
  box('#3b2c22', lx, ly, lw, lh * 0.14)
  // 信：没拆是封着的，拆了是摊开的一张纸
  const [ex, ey, ew, eh] = at(scene.信)
  box('#e9dcc3', ex, ey, ew, eh)
  pen.strokeStyle = '#a58f6b'
  pen.lineWidth = Math.max(1, w * 0.003)
  pen.beginPath()
  if (done.has('letter')) for (const line of [0.3, 0.5, 0.7]) pen.rect(ex + ew * 0.14, ey + eh * line, ew * (line === 0.7 ? 0.4 : 0.72), 0)
  else {
    pen.moveTo(ex, ey)
    pen.lineTo(ex + ew / 2, ey + eh * 0.55)
    pen.lineTo(ex + ew, ey)
  }
  pen.stroke()
  if (!done.has('letter')) {
    pen.fillStyle = '#9c2f2a'
    pen.beginPath()
    pen.arc(ex + ew / 2, ey + eh * 0.55, eh * 0.13, 0, Math.PI * 2)
    pen.fill()
  }
}

// ── 看不见就停：收起、切到后台都不画 ──
let drawing = 0
function play(on) {
  cancelAnimationFrame(drawing)
  const frame = time => {
    draw(time)
    drawing = requestAnimationFrame(frame)
  }
  drawing = on ? requestAnimationFrame(frame) : 0
}
const look = () => play(Boolean(scene) && !document.hidden && (!own || own.mode() !== 'away'))

let started = null
async function start() {
  build()
  try {
    await load()
  } catch (error) {
    note.textContent = `画面没打开：${error.message}。收起后可以继续聊天。`
    return
  }
  fit()
  show()
  await restore()
  if (own) own.onChange(look)
  document.addEventListener('visibilitychange', look)
  if (app && app.events) app.events.on(['chat.branch', 'message.added', 'message.edited', 'message.removed', 'generation.end', 'injection.removed'], restore)
  look()
}
eventOn(getButtonEvent('上灯塔'), async () => {
  // 先放点东西再开窗：空窗口不显示。
  started = started || start()
  if (own) await own.open({ size: 'split' })
  await started
  look()
})
// 换对话时窗口会销毁。用 Three.js 的话，在这里 dispose() 掉模型和贴图，再 forceContextLoss()。
addEventListener('pagehide', () => play(false))
