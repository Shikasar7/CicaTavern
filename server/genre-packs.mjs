// @ts-check
import path from 'node:path'
import { GENRE_FORMAT, GENRE_NAME_MAX, cleanGenrePack } from '../web/shared/genre-packs.js'
import { msg } from './i18n.mjs'
import { httpError, newId, readJsonFile, writeJson } from './store.mjs'

const MAX_PACKS = 200

export function createGenrePacks(store) {
  const file = path.join(store.dirs.root, 'genre-packs.json')
  const read = () => readJsonFile(file, [])
  let queue = Promise.resolve()
  const change = edit => {
    const next = queue.then(async () => {
      const list = await read()
      const result = edit(list)
      await writeJson(file, list)
      return result
    })
    queue = next.catch(() => {})
    return next
  }
  const list = () => queue.then(read)
  const find = (items, id) => {
    const index = items.findIndex(item => item.id === id)
    if (index < 0) throw httpError(404, msg`没有这个题材包`)
    return index
  }
  const get = async id => {
    const items = await list()
    return items[find(items, id)]
  }
  const add = json => {
    const clean = cleanGenrePack(json)
    if (!clean) throw httpError(400, msg`题材包格式不对，或没有可用的设置。`)
    return change(items => {
      if (items.length >= MAX_PACKS) throw httpError(409, msg`最多保存 200 个题材包，请先删掉不用的。`)
      let id = newId().slice(0, 15)
      while (items.some(item => item.id === id)) id = newId().slice(0, 15)
      const saved = { id, name: clean.name, about: clean.about, pack: clean.pack, createdAt: new Date().toISOString() }
      items.push(saved)
      return saved
    })
  }

  return {
    list,
    save: async (/** @type {{ name?: unknown, about?: unknown, pack?: unknown }} */ { name, about, pack } = {}) => add({ format: GENRE_FORMAT, version: 1, name, about, pack }),
    rename: async (id, name) => {
      const next = typeof name === 'string' ? name.trim().slice(0, GENRE_NAME_MAX) : ''
      if (!next) throw httpError(400, msg`名字不能空着`)
      return change(items => {
        const item = items[find(items, id)]
        item.name = next
        return item
      })
    },
    remove: id => change(items => {
      items.splice(find(items, id), 1)
      return { ok: true }
    }),
    get,
    importJson: async (json, name) => {
      if (typeof json === 'string') {
        try { json = JSON.parse(json.replace(/^\uFEFF/, '')) } catch { throw httpError(400, msg`读不懂这个 JSON 文件。`) }
      }
      return add(name === undefined ? json : { ...json, name })
    },
    fileOf: async id => {
      const { name, about, pack } = await get(id)
      return { format: GENRE_FORMAT, version: 1, name, about, pack }
    },
  }
}

export function genreRoutes(packs) {
  return [
    ['GET', /^\/api\/genre-packs$/, () => packs.list()],
    ['POST', /^\/api\/genre-packs$/, (_, body) => packs.save(body ?? {})],
    ['PUT', /^\/api\/genre-packs\/([\w-]+)$/, ([id], body) => packs.rename(id, body?.name)],
    ['DELETE', /^\/api\/genre-packs\/([\w-]+)$/, ([id]) => packs.remove(id)],
    ['GET', /^\/api\/genre-packs\/([\w-]+)\/file$/, ([id]) => packs.fileOf(id)],
    ['POST', /^\/api\/genre-packs\/import$/, (_, body) => packs.importJson(body?.json)],
  ]
}
