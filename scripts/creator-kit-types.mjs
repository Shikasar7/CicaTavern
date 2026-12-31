// @ts-check
// creator-kit/api/cicatavern.d.ts (plans/93): the CicaTavern object as TypeScript declarations, for the editor of someone
// writing a plugin or a card. The types are written by hand in types/plugin-api.d.ts, a `// @api <name>` line over each
// member; what each does, since when and what it needs is put there from the @api lines of web/compat.js, so there is
// one text of that (test/plugin-types.test.mjs holds the two to each other).
/** @typedef {{ name: string, signature: string, who: string, about: string, meta: { since?: string, needs?: string[], click?: string, errors?: string, deprecated?: { since: string, use: string } } }} ApiLine */

const WHO = /** @type {Record<string, string>} */ ({ 卡: '只有卡能用', 插件: '只有插件能用', 都可以: '卡和插件都能用' })

/** What an @api line says, as a doc comment's lines. @param {ApiLine} one @returns {string[]} */
function docLines({ name, who, about, meta }) {
  const needs = (meta.needs ?? []).map(code => `\`${code}\``).join(name === 'memory.turns' ? ' 和 ' : ' 或 ')
  return [
    about,
    '',
    [WHO[who] ?? who, needs && `插件要声明 ${needs}`, meta.click && (meta.click === '要' ? '只在玩家刚点过这个框架之后有效' : `要不要玩家刚点过：${meta.click}`)].filter(Boolean).join('；'),
    ...(meta.errors ? ['', `失败时：${meta.errors}`] : []),
    ...(meta.since ? [`@since ${meta.since}`] : []),
    ...(meta.deprecated ? [`@deprecated ${meta.deprecated.since} 起弃用，改用 ${meta.deprecated.use}`] : []),
  ].map(line => line.replace(/\*\//g, '*\u200b/'))
}

/**
 * The generated file.
 * @param {string} source - types/plugin-api.d.ts
 * @param {ApiLine[]} api
 * @param {string} version - the app's
 */
export function apiTypes(source, api, version) {
  const lines = new Map(api.map(one => [one.name, one]))
  // From the first declaration on: what is above it is for whoever edits the source.
  const text = source.replace(/\r\n/g, '\n')
  const body = text.slice(text.search(/^declare /m)).trimEnd()
  const seen = new Set()
  const out = body.replace(/^([ \t]*)\/\/ @api (\S+)$/gm, (_, indent, name) => {
    const one = lines.get(name)
    if (!one) throw new Error(`types/plugin-api.d.ts: ${name} has no @api line in web/compat.js`)
    if (seen.has(name)) throw new Error(`types/plugin-api.d.ts: ${name} is there twice`)
    seen.add(name)
    return `${indent}/**\n${docLines(one).map(line => `${indent} *${line ? ` ${line}` : ''}`).join('\n')}\n${indent} */`
  })
  const missing = api.filter(one => !seen.has(one.name)).map(one => one.name)
  if (missing.length) throw new Error(`types/plugin-api.d.ts has no type for: ${missing.join(', ')}`)
  return [
    `// 由 scripts/creator-kit.mjs build 按 CicaTavern ${version} 的代码生成，不要手改。`,
    '// CicaTavern 对象的类型声明：在编辑器里写插件和卡时有补全和提示，参数写错会标出来。可选，不用它一样能写。',
    '// 用法见 tutorial/05-插件.md「编辑器里的补全和提示」。旧版应用里没有的接口，看说明里的 @since。',
    '',
    out,
    '',
  ].join('\n')
}
