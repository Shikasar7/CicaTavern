// @ts-check
// 本机生图 as a 画图方式, in the phone app (features.phoneDrawing): another app on the
// same phone draws with its own model, on the phone's NPU, and answers over HTTP at
// the phone's own address. This app holds no engine and no model. media.mjs calls this as one of the
// install's own backends ({ id, status, save, draw }).
//
// Each app is one entry of APPS: how to tell it is there (look), what a picture is asked
// with (ask) and how to stop one (stop). Another app is another entry; nothing outside
// this file knows them by name. What differs between them stays with the app itself:
// steps, CFG, sampler and LoRA are the ones set there, never sent from here, since what
// suits a turbo model (4 to 10 steps, CFG 1) ruins another and the player sees them there.
//
// One picture at a time over all of them: they share one NPU and the phone's memory.
//
// The port and the token are this phone's own, in phone-drawing.json: a token is made by
// the app installed here, so neither sync nor a backup takes it to another device.
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fetchBytes, postJson } from './providers.mjs'
import { httpError } from './store.mjs'
import { ownMsg } from './i18n.mjs'

// English for this file's messages (界面语言), kept with them. scripts/i18n-check.mjs reads it between the markers.
// i18n-dictionary-start
const ENGLISH = {
  '本机生图（手机上的应用）': 'On this phone (another app)',
  '用手机上另一个应用里的模型画，不花钱，也不用联网。步数、CFG 和 LoRA 用那个应用里设好的。一次画一张，不能照着人设图画。SDXL、Anima 这类模型，「提示词写法」选「标签」。':
    'Draws with a model in another app on this phone: free, and no internet needed. Steps, CFG and LoRA are the ones set in that app. One picture at a time, and it can\'t draw from reference pictures. For models such as SDXL and Anima, set Prompt style to Tags.',
  'Metheus · 它界面上选的模型': 'Metheus · the model picked in it',
  'Metheus · 它界面上选的模型（{0}）': 'Metheus · the model picked in it ({0})',
  'Nightmare · 它里面选的模型': 'Nightmare · the model picked in it',
  '{0}（没连上）': '{0} (not connected)',
  '没连上画图的应用': 'No drawing app connected',
  '没连上 {0}': '{0} not connected',
  '{0} 在后台被系统冻住了': '{0} is frozen in the background',
  '{0} 端口上是别的应用': 'Port {0} belongs to another app',
  '没填 Nightmare 的令牌': 'No Nightmare token',
  'Nightmare 的令牌不对': 'Wrong Nightmare token',
  'Nightmare 里还没有画图模型': 'No image model in Nightmare yet',
  '没连上画图的应用：先打开 Metheus 或 Nightmare Mobile，在它的设置里打开 API，再画。': 'No drawing app connected: open Metheus or Nightmare Mobile, turn on the API in its settings, then draw again.',
  '没连上 Metheus：打开它，在它的设置里打开「本地图片 API」，留在后台别划掉，再画。': "Can't reach Metheus: open it, turn on Local picture API in its settings, leave it in the background (don't swipe it away), then draw again.",
  '没连上 Nightmare Mobile：打开它，在它的设置里打开 API，再画。': "Can't reach Nightmare Mobile: open it, turn on the API in its settings, then draw again.",
  '{0} 端口上是别的应用（比如 Local Dream），不是 Metheus：在 Metheus 的 API 设置里换一个端口，再把「Metheus 端口」改成一样的。': "Port {0} belongs to another app (Local Dream, for example), not Metheus: pick another port in Metheus's API settings, then set Metheus port to the same number.",
  '{0} 端口上是别的应用，不是 Nightmare Mobile：先关掉占着这个端口的应用。': 'Port {0} belongs to another app, not Nightmare Mobile: close the app that is using it first.',
  '{0} 没有回应：它在后台被系统冻住了。要是一退到后台就这样，在手机的「设置 → 应用」里找到它，在耗电管理里允许它在后台运行；要是画了几张才这样，多半是手机太热，放凉一会再画。': "{0} isn't answering: the system has frozen it in the background. If that happens as soon as it leaves the screen, find it under Apps in the phone's settings and allow it to run in the background in its battery settings. If it happens after a few pictures, the phone is most likely too hot: let it cool down, then draw again.",
  'Nightmare 的令牌没填或者不对：在它设置里的 API 那一栏点「复制令牌」，粘贴到「配图与声音 → 画图方式」里。': 'The Nightmare token is missing or wrong: tap Copy token under API in its settings, and paste it in Pictures & sound → Image backend.',
  'Nightmare 里还没有画图模型：先在它里面下载一个。': 'Nightmare has no image model yet: download one in it first.',
  'Metheus 里还没有画图模型：先在它里面下载一个。': 'Metheus has no image model yet: download one in it first.',
  'Metheus 现在选的模型不能画图：到它的界面上换一个画图模型。': "The model picked in Metheus doesn't draw pictures: pick an image model in it.",
  'Metheus 没有交出图：可能被它自己的内容过滤拦下了（成年人可以在它的设置里打开「显示成人内容」），也可能画的时候出了错，打开它的界面能看到原因。': 'Metheus handed over no picture: its own content filter may have stopped it (adults can turn on Adult content in its settings), or something went wrong while drawing. Open it to see why.',
  '{0} 没有画出图：{1}': "{0} didn't produce a picture: {1}",
  '{0} 画到一半断开了：多半是内存不够，被系统关掉了。重新打开它，关掉别的大应用，或者换个小一点的模型再试。': '{0} disconnected partway: most likely the system closed it for lack of memory. Open it again, close other large apps, or try a smaller model.',
  '{0} 一直在画别的图，等了几分钟还没轮到：等它画完再试。': '{0} has been drawing something else for minutes: try again once it finishes.',
  '{0} 二十分钟还没画完，停下了。': "{0} hadn't finished after twenty minutes, so it was stopped.",
  '{0} 返回的不是图片': '{0} returned something that is not a picture',
  '端口要是 1024 到 65535 之间的数字': 'The port must be a number from 1024 to 65535',
  '令牌里有不该有的字符：在 Nightmare 里点「复制令牌」再粘贴': 'The token has characters it should not have: tap Copy token in Nightmare and paste again',
  'Nightmare 令牌': 'Nightmare token',
  '用 Nightmare Mobile 才要填': 'Only for Nightmare Mobile',
  '已保存（{0}），留空就不改。只存在这台手机上。': 'Saved ({0}). Leave blank to keep it. Kept on this phone only.',
  'Metheus 端口': 'Metheus port',
  '默认 8081。在 Metheus 里改过端口才要改这里。': 'Normally 8081. Change it only if you changed the port in Metheus.',
  '装一个能在手机上画图的应用，任选一个，在里面下载好画图模型。两个都主要支持骁龙 8 系的手机。': 'Install an app that draws on the phone, either one, and download an image model in it. Both are mainly for phones with a Snapdragon 8 series chip.',
  '用 Metheus：在它的设置里打开「本地图片 API（SillyTavern）」。': 'With Metheus: turn on Local picture API (SillyTavern) in its settings.',
  '用 Nightmare Mobile：在它设置里的 API 那一栏打开「在局域网上监听」，点「复制令牌」，粘贴到上面的「Nightmare 令牌」。': 'With Nightmare Mobile: under API in its settings, turn on Listen on the local network, tap Copy token, and paste it in Nightmare token above.',
  '在手机的「设置 → 应用」里找到那个应用，在耗电管理里允许它在后台运行。不然退到后台几秒就会被系统冻住，画不了图。': "Find that app under Apps in the phone's settings, and allow it to run in the background in its battery settings. Otherwise the system freezes it a few seconds after it leaves the screen, and it can't draw.",
  '回到这里点「重新检查」。画图时让那个应用留在后台，别从最近任务里划掉。': "Come back and tap Check again. While drawing, leave that app in the background; don't swipe it away from recent apps.",
}
// i18n-dictionary-end
const msg = ownMsg(ENGLISH)

export const PHONE_ID = 'phone'
const METHEUS_PORT = 8081
const NIGHTMARE_PORT = 8820
// Android's loopback is either: Metheus 0.13.0 says 127.0.0.1 and listens on ::1 alone (getLoopbackAddress; seen on a
// Find X8 Ultra, 2026-12-25), and Local Dream may hold the same port on the other.
const HOSTS = ['127.0.0.1', '[::1]']
// look: an app frozen in the background never answers. OPPO's system does it some three seconds after an app leaves the
// screen, foreground service or not, in the middle of a picture too; allowed to run in the background it is left alone,
// but for when the phone is hot (a few pictures in a row): then all of them are frozen, for a minute or so, and go on
// where they were. watch: how often one that is drawing is looked at. silence: how long it may say nothing.
// busy: how long to wait for an app that is drawing something else. run: a large model loads for a minute or more, then
// draws for several.
const TIMES = { look: 2500, watch: 10 * 1000, silence: 2 * 60 * 1000, poll: 3000, busy: 5 * 60 * 1000, run: 20 * 60 * 1000 }
// An app that finished a picture this lately may run in the background: found frozen, it is the heat, and waited for.
const LATELY = 30 * 60 * 1000

// A model's name goes into the settings, which take no spaces or brackets (isMediaModel); one the player imported may have them.
const PLAIN = /^[\w.-]{1,100}$/
const encodeModel = id => (PLAIN.test(id) ? id : `b64:${Buffer.from(id, 'utf8').toString('base64url')}`)
const decodeModel = text => (text.startsWith('b64:') ? Buffer.from(text.slice(4), 'base64url').toString('utf8') : text)

const aborted = () => Object.assign(new Error('aborted'), { name: 'AbortError' })

/** What an app said went wrong: { error } in its answer, else the status line. */
function saidIn(error) {
  try {
    const said = JSON.parse(error.body)?.error
    if (typeof said === 'string' && said) return said
  } catch {
    // Not JSON: the message has what came.
  }
  return String(error.message ?? '').replace(/^\d{3}\s+/, '')
}

const picture = json => {
  const first = json?.images?.[0]
  return typeof first === 'string' && first ? Buffer.from(first.replace(/^data:image\/[\w.+-]+;base64,/, ''), 'base64') : null
}

// look() → { state, models, detail }: 'ready', 'closed' (nobody there), 'frozen' (there, and silent), 'other' (somebody
// else is), 'token' (`detail`: whether one is written), 'empty' (no image model). Of the two addresses, the one that
// comes first in STATES is the app's.
const STATES = ['ready', 'token', 'empty', 'frozen', 'other', 'closed']
const frozen = name => msg`${name} 没有回应：它在后台被系统冻住了。要是一退到后台就这样，在手机的「设置 → 应用」里找到它，在耗电管理里允许它在后台运行；要是画了几张才这样，多半是手机太热，放凉一会再画。`
const APPS = {
  // GPL-3.0, github.com/Pixfanthav/Metheus (once called Kroma): its LocalApi.kt answers as AUTOMATIC1111 does. It draws with the
  // model on its screen, and tells of no other; a negative prompt is not read.
  metheus: {
    name: 'Metheus',
    port: settings => settings.metheusPort,
    async look(ask) {
      // Only it answers { status, model } here: Local Dream, on the same port, answers with nothing.
      const health = await ask('/health')
      if (typeof health?.model !== 'string') return { state: 'other' }
      const model = health.model && health.model !== 'Metheus' ? health.model : ''
      return { state: 'ready', models: [{ id: 'metheus', label: model ? msg`Metheus · 它界面上选的模型（${model}）` : msg`Metheus · 它界面上选的模型` }] }
    },
    body: ({ prompt, width, height }) => ({ prompt, width, height }),
    stop: '/sdapi/v1/interrupt',
    busy: said => /^busy/i.test(said),
    refusal(said) {
      if (/no model on this phone/i.test(said)) return msg`Metheus 里还没有画图模型：先在它里面下载一个。`
      if (/does not draw pictures/i.test(said)) return msg`Metheus 现在选的模型不能画图：到它的界面上换一个画图模型。`
      if (/not open|did not answer/i.test(said)) return msg`没连上 Metheus：打开它，在它的设置里打开「本地图片 API」，留在后台别划掉，再画。`
      if (/^no picture/i.test(said)) return msg`Metheus 没有交出图：可能被它自己的内容过滤拦下了（成年人可以在它的设置里打开「显示成人内容」），也可能画的时候出了错，打开它的界面能看到原因。`
      return ''
    },
    trouble: {
      closed: () => msg`没连上 Metheus：打开它，在它的设置里打开「本地图片 API」，留在后台别划掉，再画。`,
      other: port => msg`${port} 端口上是别的应用（比如 Local Dream），不是 Metheus：在 Metheus 的 API 设置里换一个端口，再把「Metheus 端口」改成一样的。`,
    },
  },
  // CC BY-NC 4.0, github.com/AbrahamPaulJ/nightmare-mobile: its api/A1111.kt, behind a token.
  nightmare: {
    name: 'Nightmare Mobile',
    port: () => NIGHTMARE_PORT,
    headers: settings => (settings.nightmareToken ? { authorization: `Bearer ${settings.nightmareToken}` } : {}),
    async look(ask, settings) {
      // The one call it answers without the token.
      if ((await ask('/info'))?.app !== 'nightmare') return { state: 'other' }
      if (!settings.nightmareToken) return { state: 'token', detail: false }
      let listed
      try {
        // sd-models has the ones that draw pictures; /models their names as the app shows them, videos among them.
        listed = await Promise.all([ask('/sdapi/v1/sd-models'), ask('/models').catch(() => null)])
      } catch (error) {
        if (error.providerStatus === 401) return { state: 'token', detail: true }
        throw error
      }
      const [drawing, all] = listed
      const labels = new Map((Array.isArray(all?.models) ? all.models : []).map(m => [m?.id, m?.label]))
      const models = (Array.isArray(drawing) ? drawing : []).map(m => m?.model_name).filter(id => typeof id === 'string' && id)
      if (!models.length) return { state: 'empty' }
      return {
        state: 'ready',
        models: [{ id: 'nightmare', label: msg`Nightmare · 它里面选的模型` }, ...models.map(id => ({ id: `nightmare/${encodeModel(id)}`, label: `Nightmare · ${labels.get(id) || id}` }))],
      }
    },
    body: ({ prompt, negative, width, height, model }) => ({
      prompt, width, height,
      ...(negative ? { negative_prompt: negative } : {}),
      ...(model ? { override_settings: { sd_model_checkpoint: model } } : {}),
    }),
    stop: '/cancel',
    busy: said => /rendering/i.test(said),
    refusal(said) {
      if (/no image model is installed/i.test(said)) return msg`Nightmare 里还没有画图模型：先在它里面下载一个。`
      if (/token is needed/i.test(said)) return msg`Nightmare 的令牌没填或者不对：在它设置里的 API 那一栏点「复制令牌」，粘贴到「配图与声音 → 画图方式」里。`
      return ''
    },
    trouble: {
      closed: () => msg`没连上 Nightmare Mobile：打开它，在它的设置里打开 API，再画。`,
      other: port => msg`${port} 端口上是别的应用，不是 Nightmare Mobile：先关掉占着这个端口的应用。`,
      token: () => msg`Nightmare 的令牌没填或者不对：在它设置里的 API 那一栏点「复制令牌」，粘贴到「配图与声音 → 画图方式」里。`,
      empty: () => msg`Nightmare 里还没有画图模型：先在它里面下载一个。`,
    },
  },
}

/** The app a saved model belongs to and the model's own name in it ('' = the one picked there), or null. */
function parseModel(text) {
  const [app, ...rest] = String(text ?? '').split('/')
  return Object.hasOwn(APPS, app) ? { app, model: decodeModel(rest.join('/')) } : null
}

/** What keeps an app from drawing, in a few words (the 画图方式 row and the picker). */
function needOf(id, { state, detail }, port) {
  if (state === 'other') return msg`${port} 端口上是别的应用`
  if (state === 'frozen') return msg`${APPS[id].name} 在后台被系统冻住了`
  if (state === 'token') return detail ? msg`Nightmare 的令牌不对` : msg`没填 Nightmare 的令牌`
  if (state === 'empty') return msg`Nightmare 里还没有画图模型`
  return msg`没连上 ${APPS[id].name}`
}

/**
 * The phone's drawing apps as an image backend for media.mjs.
 * @param {object} options
 * @param {{ dirs: { root: string } }} options.store
 * @param {Partial<typeof TIMES>} [options.times]
 * @param {number} [options.nightmarePort] - the port Nightmare listens on, which it lets nobody change (tests do).
 * @param {string[]} [options.hosts] - where an app may listen (tests: a PC may have no ::1 to connect to).
 */
export function createPhoneDrawing({ store, times = {}, nightmarePort = NIGHTMARE_PORT, hosts = HOSTS } = /** @type {any} */ ({})) {
  const file = path.join(store.dirs.root, 'phone-drawing.json')
  const wait = { ...TIMES, ...times }
  const portOf = (id, settings) => (id === 'nightmare' ? nightmarePort : APPS[id].port(settings))

  async function settings() {
    let saved = {}
    try {
      saved = JSON.parse(await readFile(file, 'utf8')) ?? {}
    } catch {
      // Nothing written yet.
    }
    return {
      metheusPort: Number.isInteger(saved.metheusPort) ? saved.metheusPort : METHEUS_PORT,
      nightmareToken: typeof saved.nightmareToken === 'string' ? saved.nightmareToken : '',
    }
  }

  async function lookAt(base, id, now) {
    const app = APPS[id]
    const signal = AbortSignal.timeout(wait.look)
    const ask = async route => {
      const { buffer } = await fetchBytes(`${base}${route}`, { headers: app.headers?.(now) ?? {}, signal })
      try {
        return JSON.parse(buffer.toString('utf8'))
      } catch {
        return null
      }
    }
    try {
      return { base, models: [], ...(await app.look(ask, now)) }
    } catch (error) {
      // Answered, but not as this app does; or not at all. On loopback a port with nobody on it refuses at once, so
      // silence is somebody who is frozen: the system may hold back even the connection (OPPO's does).
      return { base, state: error.providerStatus ? 'other' : error.code === 'ETIMEDOUT' ? 'frozen' : 'closed', models: [] }
    }
  }

  async function look(id, now) {
    const seen = await Promise.all(hosts.map(host => lookAt(`http://${host}:${portOf(id, now)}`, id, now)))
    return seen.sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state))[0]
  }

  let tail = Promise.resolve()
  const alone = fn => {
    const run = tail.then(fn, fn)
    tail = run.catch(() => {})
    return run
  }

  /** @type {(ms: number, signal?: AbortSignal | null) => Promise<void>} */
  const pause = (ms, signal) => new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
    }
    const stop = () => {
      done()
      reject(aborted())
    }
    const timer = setTimeout(() => {
      done()
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })

  /** The picture asked for, given up on when the app falls silent: frozen on the way, it would be waited for to the end. */
  async function watched(base, id, now, ask, signal) {
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    let answered = Date.now()
    let silent = false
    let looking = false
    const timer = setInterval(async () => {
      if (looking) return
      looking = true
      if ((await lookAt(base, id, now)).state !== 'frozen') answered = Date.now()
      looking = false
      silent = Date.now() - answered >= wait.silence
      if (silent) controller.abort()
    }, wait.watch)
    try {
      return await ask(controller.signal)
    } catch (error) {
      if (silent && !signal?.aborted) error.silent = true
      throw error
    } finally {
      clearInterval(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }

  /** One picture asked of an app; it is told to stop when nobody waits for it any more. */
  async function request({ id, base }, now, body, signal) {
    const app = APPS[id]
    const headers = app.headers?.(now) ?? {}
    const stop = () => postJson(`${base}${app.stop}`, {}, { headers, signal: AbortSignal.timeout(5000) }).catch(() => {})
    const until = Date.now() + wait.busy
    for (;;) {
      if (signal?.aborted) throw aborted()
      try {
        return await watched(base, id, now, live => postJson(`${base}/sdapi/v1/txt2img`, body, { headers, signal: live, timeout: wait.run }), signal)
      } catch (error) {
        if (signal?.aborted) {
          await stop()
          throw error
        }
        if (error.silent) {
          // Read once it wakes: not waited for.
          stop()
          throw httpError(504, frozen(app.name))
        }
        if (error.gaveUp) {
          await stop()
          throw httpError(504, msg`${app.name} 二十分钟还没画完，停下了。`)
        }
        if (!error.providerStatus) throw httpError(502, error.code === 'ECONNREFUSED' ? app.trouble.closed() : msg`${app.name} 画到一半断开了：多半是内存不够，被系统关掉了。重新打开它，关掉别的大应用，或者换个小一点的模型再试。`)
        const said = saidIn(error)
        // Drawing for its own screen, or still ending the picture just stopped.
        if (!app.busy(said)) throw httpError(502, app.refusal(said) || msg`${app.name} 没有画出图：${said.slice(0, 200)}`)
        if (Date.now() >= until) throw httpError(503, msg`${app.name} 一直在画别的图，等了几分钟还没轮到：等它画完再试。`)
      }
      await pause(wait.poll, signal)
    }
  }

  /** The app to draw with: the one the model names, else the first that can. */
  async function chosen(model, now) {
    const picked = parseModel(model)
    const ids = picked ? [picked.app] : Object.keys(APPS)
    const seen = await Promise.all(ids.map(id => look(id, now)))
    const at = seen.findIndex(app => app.state === 'ready')
    if (at >= 0) return { id: ids[at], base: seen[at].base, model: picked?.model ?? '', models: seen[at].models }
    // Of several, the one that is there but not set up says more than the ones that are not.
    const known = picked ? 0 : seen.findIndex(app => ['token', 'empty', 'frozen'].includes(app.state))
    if (known < 0) throw httpError(502, msg`没连上画图的应用：先打开 Metheus 或 Nightmare Mobile，在它的设置里打开 API，再画。`)
    if (seen[known].state === 'frozen') throw Object.assign(httpError(502, frozen(APPS[ids[known]].name)), { frozen: ids[known] })
    throw httpError(502, APPS[ids[known]].trouble[seen[known].state](portOf(ids[known], now)))
  }

  // When each app last finished a picture.
  const drew = new Map()

  /** `chosen`, waiting for an app that the heat has frozen to come back. */
  async function awake(model, now, signal) {
    const until = Date.now() + wait.silence
    for (;;) {
      try {
        return await chosen(model, now)
      } catch (error) {
        if (!error.frozen || !(Date.now() - drew.get(error.frozen) < LATELY) || Date.now() >= until) throw error
      }
      await pause(wait.poll, signal)
    }
  }

  /** @param {{ prompt: string, negative?: string, size: string, model?: string, signal?: AbortSignal | null }} options */
  async function draw({ prompt, negative = '', size, model = '', signal } = /** @type {any} */ ({})) {
    return alone(async () => {
      if (signal?.aborted) throw aborted()
      const now = await settings()
      const app = await awake(model, now, signal)
      const [width, height] = size.split('x').map(Number)
      const { buffer } = await request(app, now, APPS[app.id].body({ prompt, negative, width, height, model: app.model }), signal)
      let json = null
      try {
        json = JSON.parse(buffer.toString('utf8'))
      } catch {
        // Said below.
      }
      const image = picture(json)
      if (!image) throw httpError(502, msg`${APPS[app.id].name} 返回的不是图片`)
      drew.set(app.id, Date.now())
      let used = ''
      try {
        used = JSON.parse(json.info)?.sd_model_name
      } catch {
        // No name to show: the app's own is enough.
      }
      const named = app.models.find(m => m.id === `${app.id}/${encodeModel(String(used))}`)?.label
      return { buffer: image, label: named ?? [APPS[app.id].name, used].filter((part, i, all) => part && all.indexOf(part) === i).join(' · '), note: '' }
    })
  }

  return {
    id: PHONE_ID,
    // It draws from words alone, and takes them as written: the card's 画风 and what must not be there are put in for it.
    pictures: false,
    literal: true,
    draw,
    /** The settings of its own: each checked and kept by itself. '' leaves the token as it is, and is the usual port. */
    async save(name, value) {
      const now = await settings()
      const text = String(value ?? '').trim()
      if (name === 'metheusPort') {
        const port = text === '' ? METHEUS_PORT : /^\d{4,5}$/.test(text) ? Number(text) : 0
        if (port < 1024 || port > 65535) throw httpError(400, msg`端口要是 1024 到 65535 之间的数字`)
        now.metheusPort = port
      } else if (name === 'nightmareToken') {
        const token = text.replace(/^bearer\s+/i, '')
        if (!token) return
        if (!/^[\x21-\x7e]{8,200}$/.test(token)) throw httpError(400, msg`令牌里有不该有的字符：在 Nightmare 里点「复制令牌」再粘贴`)
        now.nightmareToken = token
      } else return
      await writeFile(file, JSON.stringify(now), 'utf8')
    },
    /** @param model - the one saved in the settings: it stays in the list, and says what is missing, while its app is closed. */
    async status({ model = '' } = {}) {
      const now = await settings()
      const ids = Object.keys(APPS)
      const seen = Object.fromEntries(await Promise.all(ids.map(async id => [id, await look(id, now)])))
      const models = ids.flatMap(id => seen[id].models)
      const picked = parseModel(model)
      if (picked && !models.some(m => m.id === model)) models.push({ id: model, label: msg`${[APPS[picked.app].name, picked.model].filter(Boolean).join(' · ')}（没连上）` })
      const asked = picked ? [picked.app] : ids
      const ready = asked.some(id => seen[id].state === 'ready')
      // With none picked, the app that is there but not set up is the one being set up.
      const missing = picked?.app ?? ids.find(id => ['token', 'empty', 'frozen'].includes(seen[id].state))
      return {
        id: PHONE_ID,
        name: msg`本机生图（手机上的应用）`,
        ready,
        need: ready ? '' : missing ? needOf(missing, seen[missing], portOf(missing, now)) : msg`没连上画图的应用`,
        hint: msg`用手机上另一个应用里的模型画，不花钱，也不用联网。步数、CFG 和 LoRA 用那个应用里设好的。一次画一张，不能照着人设图画。SDXL、Anima 这类模型，「提示词写法」选「标签」。`,
        models,
        model: picked ? model : models[0]?.id ?? '',
        fields: [
          { name: 'nightmareToken', label: msg`Nightmare 令牌`, secret: true, value: '', hint: now.nightmareToken ? msg`已保存（${`…${now.nightmareToken.slice(-4)}`}），留空就不改。只存在这台手机上。` : msg`用 Nightmare Mobile 才要填` },
          { name: 'metheusPort', label: msg`Metheus 端口`, number: true, value: String(now.metheusPort), hint: msg`默认 8081。在 Metheus 里改过端口才要改这里。` },
        ],
        guide: {
          steps: [
            {
              text: msg`装一个能在手机上画图的应用，任选一个，在里面下载好画图模型。两个都主要支持骁龙 8 系的手机。`,
              links: [
                { url: 'https://github.com/Pixfanthav/Metheus/releases', label: 'Metheus ↗' },
                { url: 'https://github.com/AbrahamPaulJ/nightmare-mobile/releases', label: 'Nightmare Mobile ↗' },
              ],
            },
            { text: msg`用 Metheus：在它的设置里打开「本地图片 API（SillyTavern）」。` },
            { text: msg`用 Nightmare Mobile：在它设置里的 API 那一栏打开「在局域网上监听」，点「复制令牌」，粘贴到上面的「Nightmare 令牌」。` },
            { text: msg`在手机的「设置 → 应用」里找到那个应用，在耗电管理里允许它在后台运行。不然退到后台几秒就会被系统冻住，画不了图。` },
            { text: msg`回到这里点「重新检查」。画图时让那个应用留在后台，别从最近任务里划掉。` },
          ],
        },
      }
    },
  }
}
