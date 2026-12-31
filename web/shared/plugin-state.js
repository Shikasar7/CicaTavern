// @ts-check
// Whether a plugin runs (its windows, panels, settings page): the one test, used wherever one is made. On (and said
// so: a record without `on` does not run), not locked as malicious, not held by the workshop (深渊区, 成人内容).
export const pluginRunnable = plugin => Boolean(plugin) && plugin.on === true && !plugin.locked && !plugin.held
