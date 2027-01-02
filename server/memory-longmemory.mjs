// @ts-check
// Optional LongMemory recall provider (longmemory@2.1.6, Apache-2.0). Nothing is loaded until a caller opts in:
// importing this module is cheap, and createLongMemoryProvider does the dynamic `import('longmemory')`.
//
// The adapter uses only what the published package verifies: createMemory, ingest, recall, close, and the options
// store / db_path / tenant_id / user_id. The in-memory default needs no service; the persistent form is
// `{ store: 'sqlite', db_path, tenant_id, user_id }`. A recall answer is handed to the existing provideRecall seam as
// the plugin lists it: [{ title, text }]. Its shape is read defensively, so an unexpected answer yields no picks
// instead of being invented.

const OPTION_KEYS = ['store', 'db_path', 'tenant_id', 'user_id']

/** Only the option keys the published SDK documents. @param {unknown} options @returns {Record<string, any>} */
function knownOptions(options) {
  const source = options && typeof options === 'object' ? /** @type {Record<string, any>} */ (options) : {}
  /** @type {Record<string, any>} */
  const out = {}
  for (const key of OPTION_KEYS) if (source[key] !== undefined) out[key] = source[key]
  return out
}

/** @param {unknown} value @returns {string} */
const textOf = value => (typeof value === 'string' ? value.trim() : '')

/**
 * A recall answer as the `CicaTavern.memory.provideRecall` seam takes a plugin's own items: [{ title, text }].
 * longmemory@2.1.6 answers { items: [{ node: { content: { raw, canonical, summary, claims } } }] }; an answer of
 * another shape gives nothing.
 * @param {any} result
 * @returns {{ title: string, text: string }[]}
 */
export function longMemoryPicks(result) {
  const items = Array.isArray(result?.items) ? result.items : []
  /** @type {{ title: string, text: string }[]} */
  const picks = []
  for (const item of items) {
    const content = item?.node?.content
    const text = [content?.raw, content?.canonical, content?.summary].map(textOf).find(Boolean)
    if (!text) continue
    const claim = Array.isArray(content?.claims) ? content.claims[0] : null
    const title = [claim?.kind, claim?.topic].map(textOf).find(Boolean) ?? 'LongMemory'
    const one = { title: [...title].slice(0, 40).join(''), text }
    if (!picks.some(pick => pick.title === one.title && pick.text === one.text)) picks.push(one)
  }
  return picks
}

/**
 * The opt-in native provider. The package is imported here, lazily, so the app's default paths never load it.
 * @param {object} [options] - createMemory's verified options: store, db_path, tenant_id, user_id.
 * @returns {Promise<{
 *   ingest: (input: { user_id: string, text: string }) => Promise<any>,
 *   recall: (input: { text: string, mode?: 'strict' }) => Promise<any>,
 *   close: () => Promise<void>,
 * }>}
 */
export async function createLongMemoryProvider(options = {}) {
  const { createMemory } = await import('longmemory')
  const memory = await createMemory(knownOptions(options))
  let closed = false
  return {
    async ingest({ user_id, text }) {
      if (!textOf(user_id) || !textOf(text)) throw new TypeError('LongMemory ingest needs user_id and text')
      return memory.ingest({ user_id: String(user_id), text })
    },
    async recall({ text, mode = 'strict' }) {
      if (!textOf(text)) throw new TypeError('LongMemory recall needs text')
      return memory.recall({ text, mode })
    },
    async close() {
      if (closed) return
      closed = true
      await memory.close()
    },
  }
}

/**
 * The provider behind the recall seam: a `provideRecall(ctx)` that reads `ctx.input`, asks LongMemory, and answers
 * with picks of the plugin's own. The caller still ingests the story text it wants remembered.
 * @param {object} [options] - createMemory's verified options.
 * @returns {Promise<{
 *   ingest: (input: { user_id: string, text: string }) => Promise<any>,
 *   recall: (input: { text: string, mode?: 'strict' }) => Promise<any>,
 *   close: () => Promise<void>,
 *   provideRecall: (ctx: { input?: unknown }) => Promise<{ title: string, text: string }[] | null>,
 * }>}
 */
export async function createLongMemoryRecall(options = {}) {
  const provider = await createLongMemoryProvider(options)
  return {
    ...provider,
    async provideRecall(ctx) {
      const text = textOf(ctx?.input)
      if (!text) return null
      return longMemoryPicks(await provider.recall({ text, mode: 'strict' }))
    },
  }
}
