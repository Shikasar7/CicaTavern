// @ts-check
// Where the creator kit is (plans/55 第四节; plans/46 第 4 节): the public repository and its mirror in mainland China, and
// the raw files on each. A plugin file the app or the kit writes says so at its top ($schema, $comment), the frames'
// CicaTavern.help() and 「复制给 AI 的说明」 too, so an author's agent finds the kit from the file. Only here: written into
// what goes out, never into a plugin's code (the workshop's scan reads its hosts from there).

export const KIT = Object.freeze({
  github: 'https://github.com/CicaTavern-Workshop/creator-kit',
  mirror: 'https://cnb.cool/cicatavern/workshop/creator-kit',
  raw: 'https://raw.githubusercontent.com/CicaTavern-Workshop/creator-kit/main',
  mirrorRaw: 'https://cnb.cool/cicatavern/workshop/creator-kit/-/git/raw/main',
})

/** The schemas' address: their $id, and a plugin file's $schema. */
export const SCHEMA_BASE = `${KIT.raw}/spec/schema`

/**
 * The top of a plugin file as it goes out (导出, a 投稿's file, the kit's pack): made anew each time, passed over when one
 * is read in (it is no part of a plugin).
 */
export const pluginFileHeader = () => ({
  $schema: `${SCHEMA_BASE}/plugin.schema.json`,
  $comment: `这是 CicaTavern 插件，改之前先读 AGENTS.md（${KIT.raw}/AGENTS.md）；国内打不开用 cnb 镜像（${KIT.mirrorRaw}/AGENTS.md）`, // i18n-ignore: the file's own words, for an agent
})

/** A plugin file with its header put first (and any it had before dropped). */
export function withPluginHeader(file) {
  const { $schema: _schema, $comment: _comment, ...rest } = file ?? {}
  return { ...pluginFileHeader(), ...rest }
}

/**
 * 「复制给 AI 的说明」 (设置 → 更多 → 插件, and the 发布 page): a few lines on a plugin for the author's agent: its name,
 * this app's version, what it may do, the app it asks for, where the kit is. Nothing of the player's (no chats, keys or
 * data).
 * @param t - the page's t
 * @param {{ name: string, uses?: string[], requires?: { app?: string } | null }} plugin - { name, uses, requires }
 * @param words - ability code → what the player reads for it
 */
export function pluginNoteForAi({ t }, { name, uses = [], requires = null }, appVersion, words = {}) {
  const may = uses.map(code => (words[code] ? t`${code}（${words[code]}）` : code))
  return [
    t`这是 CicaTavern 的插件「${name}」，请帮我改它。`,
    t`应用版本：CicaTavern ${appVersion || '?'}`,
    t`它用到的能力：${may.length ? may.join(t`、`) : t`没有`}`,
    t`最低应用版本（requires.app）：${requires?.app || t`没写`}`,
    t`改之前先读创作者工具包的 AGENTS.md：${KIT.github}（国内打不开用镜像 ${KIT.mirror}）。接口见工具包的 api/cicatavern.md，插件文件的格式见 spec/plugin.md。`,
  ].join('\n')
}
