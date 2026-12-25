// 最近运行 (plans/74 第 6 节): how long a plugin's request hooks (transport.mjs) took the last time they ran, by stage, and
// what came of each call. Only the last turn of each plugin, only in memory (gone with the server), never sent anywhere.
// Times, counts, limits and fixed words: none of a chat, a plugin's settings, a script's own error text or a path, so
// what the page copies from it can be handed to an author as it is.

// Calls kept of one turn (a continued or rescued one has several), and plugins kept.
const MAX_CALLS = 24
const MAX_PLUGINS = 100
const tenth = ms => Math.round(ms * 10) / 10

/** A stopwatch: each call → the milliseconds since the one before (or since it was made). */
export function laps() {
  let from = performance.now()
  return () => {
    const now = performance.now()
    const ms = now - from
    from = now
    return ms
  }
}

export function createRunTimes({ hookMs, turnMs }) {
  const last = new Map()

  return {
    /**
     * A turn begins with this plugin in it.
     * @param options - { round: which turn of the story, or null; budget: the turn's ({ spent }, all plugins'); plugins:
     *   how many take part; load: what opening its sandbox took ({ ms, scripts, failed, short }), or null: it was there }
     */
    begin(pluginId, { round = null, budget, plugins, load }) {
      const run = {
        at: new Date().toISOString(),
        round,
        // QuickJS as WebAssembly, or where there is none (iOS) as asm.js, which is far slower.
        engine: typeof WebAssembly === 'undefined' ? 'asmjs' : 'wasm',
        limits: { hook: hookMs, turn: turnMs },
        plugins,
        load: load && { ...load, ms: tenth(load.ms) },
        read: null,
        calls: [],
        left: 0,
        budget,
      }
      last.delete(pluginId)
      last.set(pluginId, run)
      if (last.size > MAX_PLUGINS) last.delete(last.keys().next().value)
      return {
        /** Its kept data was read: `chat`, its batches of this chat; null when it could not be. */
        read(ms, kept) {
          let chars = 0
          for (const value of kept?.chat?.values() ?? []) chars += String(value).length
          run.read = kept ? { ms: tenth(ms), rows: kept.chat.size, chars } : { ms: tenth(ms), failed: true }
        },
        /** One hook called. → the row, for its stages (in, run, out: ms) and what came of it (`status`). */
        call(hook, limit) {
          const row = { hook, before: budget.spent, limit, in: null, run: null, out: null, status: 'same' }
          if (run.calls.length < MAX_CALLS) run.calls.push(row)
          else run.left += 1
          return row
        },
      }
    },
    /** The plugin's last run, or null: none since the server started. `spent`: the turn's time used, by all its plugins. */
    of(pluginId) {
      const run = last.get(pluginId)
      if (!run) return null
      const { budget, ...kept } = run
      return { ...kept, spent: budget.spent, calls: run.calls.map(row => ({ ...row, in: row.in && tenth(row.in), run: row.run && tenth(row.run), out: row.out && tenth(row.out) })) }
    },
  }
}
