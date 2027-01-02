// @ts-check
// 官方附加包 (addon-format.mjs): model backends that are not in the app itself, installed from a file its makers signed.
// Only the editions on a computer have them (edition.mjs `addons`): an add-on starts programs of the player's own.
//
// In the data folder, so that an update of the app (another folder on Windows, a sealed bundle on a Mac) leaves them be:
//   addons.json                      { list: [{ id, print, on, installedAt, updatedAt }] }
//   addons/<id>/<print>.cicaaddon    the file as it came; its signature is looked at again at every start
//   addons/<id>/<print>/…            its code, written out of that file each time it is run
//   addon-data/<id>/                 what it keeps
// In no backup and no sync: another computer has its own programs, and gets the add-on from where this one did.
//
// The add-on's `main` exports createBackend(app) → { api, complete, providers, forgetChat?, status?, refresh?, forgetAll?, sessionsLeft?, close? }:
//   app        { folder, language(), createTag, httpError, estimateTokens, promptRules, chatExists, learnContext, changed() }
//   api, complete, providers   as http.mjs has them of its own backends (providers.mjs addApi, the store's localProviders)
//   status()   → { ok, working, text }: what the player should know of it, in the window's list
//   refresh()  looks again at what it needs of this computer
//   forgetAll() before it is taken out: how many sessions it could not delete elsewhere (nothing returned means none)
//   sessionsLeft?() the count so far if time ran out
// An incompatible change there raises ADDON_API.
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomBytes } from 'node:crypto'
import { ADDON_ID, MAX_ADDON, readAddon, refused } from './addon-format.mjs'
import { LATEST_KEY } from './update/release.mjs'
import { addApi } from './providers.mjs'
import { httpError, lockFile, readJsonFile, renameOver, writeJson } from './store.mjs'
import { currentLanguage, msg } from './i18n.mjs'

const PRINT = /^[0-9a-f]{16}$/
// How long an add-on may take over leaving what it made elsewhere clean, before it is taken out all the same.
const FORGET_MS = 30_000

/** @typedef {import('./addon-format.mjs').Addon} Addon */
/** @typedef {{ id: string, print: string, on: boolean, installedAt: string, updatedAt: string }} AddonRecord */
/** @typedef {{ api: string, complete: (...args: any[]) => Promise<any>, providers: () => any[], forgetChat?: (id: string) => any, status?: () => any, refresh?: () => any, forgetAll?: () => any, sessionsLeft?: () => number, close?: () => any }} AddonBackend */

const textOf = (/** @type {any} */ error) => String(error?.message ?? error).slice(0, 400)
const sleep = (/** @type {number} */ ms) => new Promise(resolve => { setTimeout(resolve, ms).unref?.() })

/**
 * @param {object} options
 * @param {string} options.root - the data folder.
 * @param {() => object} options.give - what every add-on is given beside its folder (`app` above).
 * @param {string} [options.publicKey] - tests sign with a key of their own.
 * @param {string} [options.platform]
 * @param {() => boolean} [options.busy] - whether a reply is being written.
 * @param {(provider: string) => Promise<boolean>} [options.taken] - whether a provider of the player's own has that id.
 * @param {() => void} [options.changed] - told after what models there are may have changed.
 * @param {(name: string, error: any) => void} [options.problem] - for the error log.
 * @param {() => number} [options.now]
 */
export function createAddons({ root, give, publicKey = LATEST_KEY, platform = process.platform, busy = () => false, taken = async () => false, changed = () => {}, problem = () => {}, now = Date.now }) {
  const listFile = path.join(root, 'addons.json')
  const codeDir = path.join(root, 'addons')
  const packFile = (/** @type {{ id: string, print: string }} */ { id, print }) => path.join(codeDir, id, `${print}.cicaaddon`)
  const codeOf = (/** @type {{ id: string, print: string }} */ { id, print }) => path.join(codeDir, id, print)
  const dataOf = (/** @type {string} */ id) => path.join(root, 'addon-data', id)
  // One change of what is installed at a time.
  let changes = 0
  const changing = (/** @type {() => Promise<any>} */ work) => {
    changes++
    return lockFile(`${listFile}:change`, work).finally(() => { changes-- })
  }

  /** Those switched on, by id. `backend` null: it did not start, and `error` says why. @type {Map<string, { print: string, backend: AddonBackend | null, error: string }>} */
  const running = new Map()
  /** What each installed one is, as its file says. @type {Map<string, Addon>} */
  const known = new Map()

  /** @returns {Promise<AddonRecord[] | null>} */
  async function savedList() {
    const saved = await readJsonFile(listFile)
    if (!Array.isArray(saved?.list)) return null
    return saved.list
      .filter((/** @type {any} */ one) => ADDON_ID.test(String(one?.id)) && PRINT.test(String(one?.print)))
      .map((/** @type {any} */ one) => ({ id: one.id, print: one.print, on: one.on === true, installedAt: String(one.installedAt ?? ''), updatedAt: String(one.updatedAt ?? '') }))
  }
  const readList = async () => (await savedList()) ?? []
  const writeList = (/** @type {AddonRecord[]} */ list) => writeJson(listFile, { list })
  /** @param {string} id */
  async function find(id) {
    const list = await readList()
    const record = list.find(one => one.id === id)
    if (!record) throw refused('not-found', msg`没有这个附加包，可能已经卸载了`, 404)
    return { list, record }
  }

  /** Its models' names answer for themselves from here on, whether or not it runs: a chat may be set to one. @param {Addon} addon */
  function learn(addon) {
    known.set(addon.id, addon)
    addApi(addon.provider, (...args) => {
      const live = running.get(addon.id)?.backend
      if (!live) throw missing(addon.id) ?? httpError(400, msg`附加包「${wordsOf(addon).name}」已经卸载，换一个模型再试`)
      return live.complete(...args)
    }, { missing: () => missing(addon.id), addonName: () => known.get(addon.id) === addon ? wordsOf(addon).name : undefined })
  }
  /** Why the models of one that is installed are not there. @param {string} id */
  function missing(id) {
    if (!known.has(id)) return undefined
    const one = running.get(id)
    if (!one) return httpError(400, msg`附加包「${nameOf(id)}」停用了：到 设置 → 更多 → 官方附加包 里打开它，或者换一个模型`)
    return httpError(400, msg`附加包「${nameOf(id)}」现在用不了：${one.error || statusOf(one.backend)?.text || msg`还没有取到模型`}`)
  }

  /** What an installed one's file says, its signature looked at anew. @param {AddonRecord} record */
  async function open(record) {
    const addon = readAddon(await readFile(packFile(record)).catch(() => {
      throw refused('gone', msg`附加包的文件不见了，重新安装一次`)
    }), { publicKey, platform })
    if (addon.id !== record.id || addon.print !== record.print) throw refused('not-addon', msg`附加包的文件不对，重新安装一次`)
    learn(addon)
    return addon
  }

  /** Its code beside its file, written anew: whatever was there goes (a link itself, not what it leads to). @param {Addon} addon */
  async function unpack(addon) {
    const folder = codeOf(addon)
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    await mkdir(folder, { recursive: true })
    for (const [name, text] of Object.entries(addon.files)) await writeFile(path.join(folder, name), text, { encoding: 'utf8', flag: 'wx' })
    return pathToFileURL(path.join(folder, addon.main)).href
  }

  /** Started; what goes wrong is kept to be shown, and the app goes on without it. @param {AddonRecord} record */
  async function run(record) {
    /** @type {{ print: string, backend: AddonBackend | null, error: string }} */
    const one = { print: record.print, backend: null, error: '' }
    running.set(record.id, one)
    try {
      const addon = await open(record)
      // The player's own stands before it (store.mjs getProviders), and would be given its chats.
      if (await taken(addon.provider)) throw new Error(msg`你自己添加的一个供应商占用了它的编号「${addon.provider}」，先在「模型供应商」里删掉那个，再点「重新检查」`)
      const { createBackend } = await import(await unpack(addon))
      const folder = dataOf(record.id)
      await mkdir(folder, { recursive: true })
      const backend = await createBackend({ ...give(), folder, changed })
      for (const key of ['complete', 'providers']) if (typeof backend?.[key] !== 'function') throw new Error(`no ${key}()`)
      if (backend.api !== addon.provider) throw new Error(`api ${backend.api}`)
      one.backend = backend
    } catch (error) {
      one.error = textOf(error)
      problem(nameOf(record.id), error)
    }
    return one
  }
  /** Out of use at once: a reply asked for from here on is told so. @param {string} id */
  async function stop(id) {
    const one = running.get(id)
    running.delete(id)
    try {
      await one?.backend?.close?.()
    } catch (error) {
      problem(nameOf(id), error)
    }
  }
  /** Asked right before stop(), with nothing waited for between: a reply begun meanwhile would lose its writer. */
  const free = () => {
    if (busy()) throw refused('busy', msg`正在写回复，等它写完再改附加包`, 409)
  }

  const wordsOf = (/** @type {Addon} */ addon) => addon.words[currentLanguage()] ?? (currentLanguage() === 'en' ? addon.words.en : addon.words.zh)
  const nameOf = (/** @type {string} */ id) => {
    const addon = known.get(id)
    return addon ? wordsOf(addon).name : id
  }

  /** @param {AddonBackend | null | undefined} backend @returns {{ ok: boolean, working: boolean, text: string } | null} */
  function statusOf(backend) {
    try {
      const said = backend?.status?.()
      return said ? { ok: said.ok === true, working: said.working === true, text: String(said.text ?? '') } : null
    } catch (error) {
      return { ok: false, working: false, text: textOf(error) }
    }
  }

  /** @param {AddonRecord} record */
  function shown(record) {
    const addon = known.get(record.id)
    const one = running.get(record.id)
    return {
      id: record.id, name: nameOf(record.id), about: addon ? wordsOf(addon).about : '', notice: addon ? wordsOf(addon).notice : [], release: addon?.release ?? '',
      on: record.on, failed: one?.error ?? '', status: statusOf(one?.backend), canCheck: typeof one?.backend?.refresh === 'function',
      installedAt: record.installedAt, updatedAt: record.updatedAt,
    }
  }
  const view = async () => ({ items: (await readList()).map(shown) })

  /** @param {any} data */
  const bytesOf = data => {
    if (typeof data !== 'string') throw httpError(400, msg`缺少文件`)
    // Four characters for three bytes: one too long is not decoded first.
    if (data.length > MAX_ADDON * 1.4) throw refused('not-addon', msg`这不是官方附加包的文件，或者没有下载完整`)
    return Buffer.from(data, 'base64')
  }

  /** What no record names goes: an older version, an install cut off. @param {AddonRecord[]} list */
  async function sweep(list) {
    for (const id of await readdir(codeDir).catch(() => [])) {
      const record = list.find(one => one.id === id)
      if (!record) {
        await rm(path.join(codeDir, id), { recursive: true, force: true }).catch(() => {})
        continue
      }
      for (const name of await readdir(path.join(codeDir, id)).catch(() => [])) {
        if (name !== record.print && name !== `${record.print}.cicaaddon`) await rm(path.join(codeDir, id, name), { recursive: true, force: true }).catch(() => {})
      }
    }
  }

  return {
    view,
    busy: () => changes > 0,
    /** The backends that run now, for http.mjs beside its own. */
    backends: () => [...running.values()].flatMap(one => (one.backend ? [guarded(one.backend)] : [])),

    /** As the app starts: those switched on are run. */
    start: () => changing(async () => {
      const list = await savedList()
      if (!list) return
      await sweep(list)
      for (const record of list) {
        if (record.on) await run(record)
        else await open(record).catch(error => problem(record.id, error))
      }
    }),

    /** What a file is, before it is installed. @param {{ data?: any }} body */
    async inspect({ data }) {
      const addon = readAddon(bytesOf(data), { publicKey, platform })
      const here = (await readList()).find(one => one.id === addon.id)
      const { name, about, notice } = wordsOf(addon)
      return { id: addon.id, name, about, notice, release: addon.release, here: here ? { release: known.get(addon.id)?.release ?? '', same: here.print === addon.print } : null }
    },

    /** Installed, or another version put in its place, and switched on. One that does not start leaves the older as it was. @param {{ data?: any }} body */
    install: ({ data }) => changing(async () => {
      const bytes = bytesOf(data)
      const addon = readAddon(bytes, { publicKey, platform })
      free()
      const list = await readList()
      const here = list.find(one => one.id === addon.id)
      const time = new Date(now()).toISOString()
      const record = { id: addon.id, print: addon.print, on: true, installedAt: here?.installedAt || time, updatedAt: time }
      const file = packFile(record)
      await mkdir(path.dirname(file), { recursive: true })
      const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`
      await writeFile(temp, bytes)
      await renameOver(temp, file)
      const worked = Boolean(here && (!here.on || running.get(here.id)?.backend))
      const back = async () => {
        await stop(addon.id)
        if (here?.on) await run(here)
        else if (here) await open(here).catch(() => {})
      }
      free()
      await stop(record.id)
      const { error } = await run(record)
      if (error && here && worked && here.print !== record.print) {
        await back()
        await sweep(list)
        changed()
        throw refused('not-started', msg`新的这一版没能启动，还用原来的：${error}`)
      }
      const next = here ? list.map(one => (one.id === record.id ? record : one)) : [...list, record]
      try {
        await writeList(next)
      } catch (failed) {
        await back()
        throw failed
      }
      await sweep(next)
      changed()
      return { item: record.id, updated: Boolean(here), ...(await view()) }
    }),

    /** @param {string} id @param {boolean} on */
    setOn: (id, on) => changing(async () => {
      const { list, record } = await find(id)
      if (record.on === on && Boolean(running.get(id)?.backend) === on) return view()
      free()
      await stop(id)
      try {
        await writeList(list.map(one => (one.id === id ? { ...one, on } : one)))
      } catch (error) {
        if (record.on) await run(record)
        throw error
      }
      if (on) await run({ ...record, on })
      changed()
      return view()
    }),

    /** 「重新检查」: it looks again at what it needs of this computer; one that did not start is started. @param {string} id */
    async check(id) {
      await changing(async () => {
        const { record } = await find(id)
        if (record.on && !running.get(id)?.backend) await run(record)
      })
      try {
        await running.get(id)?.backend?.refresh?.()
      } catch (error) {
        problem(nameOf(id), error)
      }
      changed()
      return view()
    },

    /** Taken out, with all it kept. @param {string} id */
    remove: id => changing(async () => {
      const { list, record } = await find(id)
      free()
      // Off the list first: where that cannot be saved, nothing has been lost yet.
      const one = running.get(id)?.backend ?? null
      running.delete(id)
      try {
        await writeList(list.filter(other => other.id !== id))
      } catch (error) {
        if (record.on) {
          await one?.close?.()
          await run(record)
        }
        throw error
      }
      // Only a running one can clean up what it left elsewhere; one that cannot be started goes as it is.
      const backend = one ?? (await run(record)).backend
      running.delete(id)
      let left = 0
      try {
        left = (await Promise.race([backend?.forgetAll?.(), sleep(FORGET_MS)])) ?? backend?.sessionsLeft?.() ?? 0
        await backend?.close?.()
      } catch (error) {
        problem(nameOf(id), error)
      }
      await rm(path.join(codeDir, id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
      await rm(dataOf(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
      known.delete(id)
      changed()
      return { ...(await view()), left }
    }),

    close() {
      for (const id of [...running.keys()]) stop(id)
    },
  }

  /** A backend whose own mistakes do not take the app's model list, or the deletion of a chat, with them. @param {AddonBackend} backend */
  function guarded(backend) {
    return {
      providers: () => {
        try {
          return backend.providers()
        } catch (error) {
          problem(backend.api, error)
          return []
        }
      },
      forgetChat: async (/** @type {string} */ id) => {
        try {
          await backend.forgetChat?.(id)
        } catch (error) {
          problem(backend.api, error)
        }
      },
    }
  }
}
