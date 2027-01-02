// 共用检查 (plans/35 第二节): what the program can tell about one work's file, the same for the three that ask —
// the app before a 投稿 (publish.mjs build), the owner's review script (scripts/workshop-review.mjs check) and the
// 创作者工具包's command (creator-kit/tools/cica-workshop.mjs, bundled from this file by scripts/creator-kit.mjs).
//
// checkItemFile({ type, name, data, item?, max? }) → { findings, card, raw, mod, plugin, json, scripts, promptCode }
//   findings: [{ code, level, where, message, fix }]
//     code     stable (CHECK_CODES below; the kit's spec lists the same table, a test keeps them one)
//     level    error: it will not be taken as it is (the app stops, the review sends it back)
//              warn:  likely wrong, a person looks
//              info:  what a person reads at the review (the kit lists these under「审核时人会看的」)
//     message  in words, as the review has always said it
//     fix      one sentence on what to do (for 检查这张卡's findings, its own why)
//
// Only the file and its 投稿单 item: nothing here reads the catalog (查重, the card a mod is for, the last version's
// code), the author's key or the backend. Those stay with the review script. This file and what it imports are pure:
// no store, no author key, no backend client (the kit's bundle test lists its modules).
import { importOwnCard, normalizeCard, parseCardFile, simbookOf, unwrapWorkspace } from '../cards.mjs'
import { cleanTune } from '../../web/shared/sim/tune.js'
import { checkCard } from '../forge/check.mjs'
import { cleanPluginFile, abilityPlan, pluginCapacity, providesOf, releaseOf, requiresOf } from '../plugins.mjs'
import { compareVersions } from '../update/release.mjs'
import { helperScriptsOf } from '../schema.mjs'
import { registersBackground, scriptKind, usesCompaction } from '../helper-scripts.mjs'
import { cleanPaletteFile } from '../palettes.mjs'
import { cleanThemeFile } from '../themes.mjs'
import { cleanLookFile } from '../looks.mjs'
import { importOwnPreset, normalizePreset } from '../presets.mjs'
import { normalizeBook } from '../worldbook.mjs'
import { msg } from '../i18n.mjs'
import { unpackedFileRefs, unpackedFileWords } from '../file-refs.mjs'
import { cleanGenrePack } from '../../web/shared/genre-packs.js'
import { paletteIssues } from '../../web/shared/appearance.js'
import { themeVnIssues } from '../../web/shared/theme-pack.js'
import { listOfRegexFile, regexFromString, scriptsInFile } from '../../web/shared/regex.js'
import { stylesInFile } from '../../web/shared/personas.js'
import { ABYSS_OPEN, maxFileOf, runsCode, scriptSigns, TYPES } from './format.mjs'
import { REASONED, scanCard, scanPromptCode, codeOfCard, loadsRemoteCode } from './scan.mjs'
import { cardFileOfPack, checkCicapack, packCodeRaw, packManifestOf } from './publish.mjs'
import { PACK_FORMAT, filesProblem } from '../card-pack.mjs'
import { zipEntries } from '../../web/shared/zip.js'
import { modAsCard, readModFile } from './mods.mjs'
import { checkExtensionFile, EXTENSION_CODES } from './extension-checks.mjs'

/**
 * Every code a finding may carry, with its level and how to fix it. The kit's spec/checks.md is written from this
 * table; a code once published keeps its meaning (a new meaning gets a new code).
 */
export const CHECK_CODES = Object.freeze({
  'file-ref-unpacked': { level: 'error', fix: '用创作者工具包打包：node tools/cica-workshop.mjs pack <文件夹>，它会把每个 @file 换成那个文件的内容；投打包出来的文件。' },
  'abyss-closed': { level: 'error', fix: '深渊区暂未开放：18+ 的作品在 NSFW 全性向、NSFW 男性向、NSFW 女性向三个分区里选一个。' },
  'type-unknown': { level: 'error', fix: '种类只能是 card、mod、plugin、extension、palette、theme、look、genre、preset、regex、worldbook、style 之一。' },
  'file-too-big': { level: 'error', fix: '减小文件：压缩图片、去掉用不到的素材；卡的文件包和 mod 的上限比单个文件大。' },
  'card-unreadable': { level: 'error', fix: '角色卡要是带 chara 或 ccv3 数据的 PNG、角色卡 JSON，或者用 pack 打出来的 .cicapack。' },
  'pack-manifest': { level: 'error', fix: '文件包里要有 cicatavern-pack.json，format 写 cicatavern-card-pack，card 写 card.json 或 card.png：pack 会补一个最小的。' },
  'pack-files-wrong': { level: 'error', fix: '清单（cicatavern-pack.json）的 files 里每一行，左边是名字，右边是 files/ 文件夹里的文件名，只用英文字母、数字、点、- 和 _。文件要真的在那里，大小写也要一样。' },
  'pack-files': { level: 'warn', fix: '带附带文件（清单里的 files）的包暂时不能投到官方工坊：可以把文件包直接发给别人；要投稿就去掉这一项，或者把小的内容写进脚本。' },
  'card-check-error': { level: 'error', fix: '照这一条的说明改卡；在 CicaTavern 里「检查这张卡」能看到同样的结果和修改建议。' },
  'card-check-warn': { level: 'warn', fix: '照这一条的说明看看要不要改：不影响投稿；在 CicaTavern 里「检查这张卡」的「可能有问题」是同样的结果，多数能一键修复。' },
  'remote-code': { level: 'error', fix: '把代码全部写进文件里，不从网上加载脚本（<script src>、import()、fetch 来的代码都不行）。' },
  'scripts-why-missing': { level: 'error', fix: '在投稿时的「脚本」一步，给发消息、调模型、联网各写一句为什么需要。' },
  'scripts-present': { level: 'info', fix: '审核时会读代码，和写的理由对照：只做写明的事。' },
  'mod-unreadable': { level: 'error', fix: 'mod 要是用 pack 打出来的 .cicamod：里面有 mod.json 和 files.json，指纹由 pack 计算。' },
  'mod-for-mismatch': { level: 'error', fix: 'mod.json 的 for 要和投稿时选的卡是同一个编号。' },
  'urls-inside': { level: 'info', fix: '审核时会看这些网址；不需要的就删掉。' },
  'plugin-unreadable': { level: 'error', fix: '插件文件要是 format 为 cicatavern-plugin 的 JSON，至少有一段脚本或一个页面。' },
  'plugin-release': { level: 'warn', fix: 'release 可以不写；要写就照 spec/plugin.md：id 是条目名（不带作者短名），version 写成 1.0.0 这样，changes 最多 600 字。写错的那一项会被忽略，不影响安装。' },
  'plugin-requires': { level: 'warn', fix: '在插件文件顶层写 "requires": { "app": "x.y.z" }：比它旧的应用（认得这个字段的）不装这个插件，工坊也照它挡住旧版应用。不写也能装，只是在旧版应用里用到新能力的地方会失败。' },
  'plugin-provides': { level: 'warn', fix: 'provides 写成 [{ "type": "contacts.list", "about": "给玩家看的一句话" }]，最多 32 项。写错的那一项会被忽略，别的插件就问不到它。' },
  'plugin-compaction-mixed': { level: 'warn', fix: '把 CicaTavern.compaction 单独放一段脚本：和 transport.register、memory.provideRecall 或 background.register 写在同一段里，那一段只在服务器上运行，页面找不到它来写剧情存档。' },
  'plugin-prepare-mixed': { level: 'warn', fix: '把 CicaTavern.sendPipeline.register 单独放在页面常驻脚本里，不能和服务器钩子或后台任务写在同一段里。' },
  'plugin-background-mixed': { level: 'warn', fix: '把 CicaTavern.background.register 单独放一段脚本：和 transport.register 或 memory.provideRecall 写在同一段里，后台任务不会登记。' },
  'plugin-code': { level: 'info', fix: '审核时会读全部脚本和页面，和写的理由对照。' },
  'json-unreadable': { level: 'error', fix: '这种作品的文件要是 UTF-8 的 JSON。' },
  'pack-runs-code': { level: 'error', fix: '预设、正则集、世界书、文风里不能带会运行的脚本或网页；要脚本的话做成卡或插件。' },
  'preset-invalid': { level: 'error', fix: '预设要是 SillyTavern 导出的预设 JSON（有 prompts），或 CicaTavern 导出的预设文件。' },
  'preset-empty': { level: 'warn', fix: '预设里没有一段有内容的提示词：导进去什么也不会改。' },
  'regex-none': { level: 'error', fix: '正则集要有至少一条带 findRegex（查找的表达式）的正则。' },
  'regex-too-many': { level: 'error', fix: '一个正则集最多 200 条：拆成几个，或者合并相近的。' },
  'regex-too-long': { level: 'error', fix: '一条正则的查找表达式太长：拆开或者改短。' },
  'regex-invalid': { level: 'error', fix: '这条查找表达式写错了：写成 /表达式/标志 的样子，并确认能编译。' },
  'regex-slow': { level: 'warn', fix: '嵌套的重复（如 (a+)+、.*.*）在长回复上可能卡住：改成不回溯的写法。' },
  'regex-no-placement': { level: 'warn', fix: '这条正则没选作用在哪里（placement），装上后不会生效。' },
  'worldbook-invalid': { level: 'error', fix: '世界书要是 SillyTavern 导出的世界书 JSON（有 entries）。' },
  'worldbook-empty': { level: 'error', fix: '世界书里没有条目。' },
  'worldbook-never': { level: 'warn', fix: '这些条目没有关键词、也不是常驻，永远不会被用到：加关键词或设成常驻。' },
  'worldbook-template': { level: 'info', fix: '审核时会看模板代码在做什么。' },
  'style-none': { level: 'error', fix: '文风文件要是有 name 和 content（或 text）的 JSON，或者一段纯文字。' },
  'style-empty': { level: 'error', fix: '文风的正文是空的。' },
  'prompt-read': { level: 'info', fix: '提示词里不要让模型写 <script>、onclick 之类的事件、外部地址或整页网页。' },
  'prompt-code': { level: 'info', fix: '提示词里像脚本的文字可能让模型写出带脚本的界面：不需要就删掉。' },
  'look-trimmed': { level: 'warn', fix: '样式里网上的图和字体、固定层、状态栏以外的选择器会被去掉：只写状态栏里的样式，图放进文件。' },
  'look-pictures': { level: 'info', fix: '装饰图按全年龄的标准审核。' },
  'look-invalid': { level: 'error', fix: '外观文件要是 format 为 cicatavern-look 的 JSON：看 spec/look.md。' },
  'genre-invalid': { level: 'error', fix: '题材包要有名字和至少一个有效的 pack 键：看 spec/genre.md。' },
  'genre-summary': { level: 'info', fix: '审核时会读说明和改了哪些叫法。' },
  'palette-contrast': { level: 'warn', fix: '这些颜色在它的底色上不好认：拉开明暗，对比度至少 4.5。' },
  'palette-picture': { level: 'info', fix: '背景图按全年龄的标准审核。' },
  'theme-contrast': { level: 'warn', fix: '这些字在自己的底色上不好认：拉开明暗，对比度至少 4.5。视觉小说里不好认的字，应用会自动换成黑或白。' },
  'theme-pictures': { level: 'info', fix: '主题里的背景图和边框图按全年龄的标准审核。' },
  'theme-invalid': { level: 'error', fix: '主题文件要是 format 为 cicatavern-theme 的 JSON，ui（界面）和 vn（视觉小说）至少有一个，图片写在 pictures 里。' },
  'theme-unused': { level: 'warn', fix: 'pictures 里有图没被用到，应用装上时会去掉：删掉它，或者在 wall、frame 里写上它的名字。' },
  'palette-invalid': { level: 'error', fix: '配色文件要是 format 为 cicatavern-palette 的 JSON，浅色、深色的 12 个颜色都要有。' },
  // 扩展 (extension-checks.mjs).
  ...EXTENSION_CODES,
  // Only the kit's command says these (scripts/creator-kit-cli.mjs): about the tool, not the work.
  'kit-outdated': { level: 'warn', fix: '这个检查工具比文件的格式旧：下载最新的创作者工具包再查。' },
  'schema-skipped': { level: 'info', fix: '要查卡里 MVU 变量规则，在工具旁边运行 npm i quickjs-emscripten 再查；不装的话导入 CicaTavern 后用「检查这张卡」。' },
})

const URL_RE = /https?:\/\/[^\s"'<>\\]+/g
const urlsIn = text => [...new Set(String(text ?? '').match(URL_RE) ?? [])]
const mb = bytes => Math.round(bytes / 1048576)

/** A plugin's file read as the app reads it; throws in words. */
export function readPluginBytes(bytes, report) {
  let json
  try {
    json = JSON.parse(Buffer.from(bytes).toString('utf8').replace(/^﻿/, ''))
  } catch {
    throw new Error(msg`插件文件不是有效的 JSON`)
  }
  if (report) report.capacity = pluginCapacity(json ?? {}, bytes.length)
  const plugin = cleanPluginFile(json)
  if (!plugin) throw new Error(msg`不是有效的插件文件`)
  if (report) {
    report.release = releaseOf(json)
    report.requiresProblems = requiresOf(json).problems
    report.providesProblems = providesOf(json).problems
  }
  return plugin
}

/** The line the review shows about a work's code: what it can do, where it connects, the reasons given for it. */
const codeLine = (scripts, why) => msg`带脚本：${scripts.count} 段，能做 ${scripts.uses.join('、') || msg`（没认出）`}，连接 ${scripts.hosts.join('、') || msg`（不联网）`}——读代码，和写的理由对一对：${JSON.stringify(why ?? {})}`

/**
 * Every check on one work's file. `name` is the file's name (its ending says a PNG from a 文件包); `item` the 投稿单's
 * item when there is one (the reasons for the code, the card a mod is for); `max` the largest file taken (default: what
 * the official sources carry for this kind of file).
 * @param {{ type: string, name?: string, data: Buffer, item?: Record<string, any> | null, max?: number, abyssOpen?: boolean }} work
 */
export async function checkItemFile({ type, name = '', data, item = null, max = maxFileOf(name, true), abyssOpen = ABYSS_OPEN }) {
  const findings = []
  const add = (code, message, where = '', fix = '') => findings.push({ code, level: CHECK_CODES[code].level, where, message, fix: fix || CHECK_CODES[code].fix })
  const out = { findings, card: null, raw: null, mod: null, plugin: null, json: null, scripts: null, promptCode: null }
  if (!TYPES.includes(type)) {
    add('type-unknown', msg`不认识的种类：${String(type).slice(0, 40)}`)
    return out
  }
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data ?? [])
  // 深渊区 not open yet (format.mjs ABYSS_OPEN): nothing goes into it.
  if (item?.zone === 'abyss' && !abyssOpen) add('abyss-closed', msg`深渊区暂未开放`, 'zone')
  const why = item?.scriptsWhy ?? {}
  // What the code going out can do, against the reasons the 投稿单 gives (the app's 脚本 step asks for them).
  const codeChecks = (scripts, where) => {
    if (!scripts) return
    if (scripts.remote) add('remote-code', type === 'plugin' ? msg`有从网上加载代码的部分（官方的源不收）` : msg`有从网上加载代码的脚本（官方的源不收）`, where)
    if (item) for (const code of scripts.uses ?? []) if (REASONED.includes(code) && !why[code]) add('scripts-why-missing', msg`脚本会「${code}」，没写为什么需要`, `scriptsWhy.${code}`)
  }

  if (type === 'card') {
    try {
      if (bytes.length > max) throw new Error(msg`文件太大（${mb(bytes.length)} MB）`)
      if (name.endsWith('.cicapack')) {
        await checkCicapack(bytes, max)
        // The app imports a 文件包 by its manifest (card-pack.mjs read): without one it is not a 文件包 at all.
        if (packManifestOf(bytes)?.format !== PACK_FORMAT) {
          add('pack-manifest', msg`这个 zip 不是 CicaTavern 导出的角色卡`, 'cicatavern-pack.json')
          return out
        }
        const manifest = packManifestOf(bytes)
        if (manifest.parts?.includes?.('files')) {
          add('pack-files', msg`包里有附带文件`, 'files')
          const wrong = filesProblem(manifest.files, new Map(zipEntries(bytes).map(entry => [entry.name, entry])))
          if (wrong) add('pack-files-wrong', wrong, 'files')
        }
        const inner = cardFileOfPack(bytes)
        out.raw = parseCardFile(inner.name, inner.data).raw
      } else out.raw = parseCardFile(name || 'card.png', bytes).raw
      out.card = importOwnCard(out.raw)?.card ?? normalizeCard(out.raw)
    } catch (error) {
      add(bytes.length > max ? 'file-too-big' : 'card-unreadable', msg`卡读不出来：${error.message}`, name)
    }
    const cardRefs = out.raw ? unpackedFileRefs(out.raw) : []
    if (cardRefs.length) add('file-ref-unpacked', unpackedFileWords(cardRefs, '.cicapack'), name)
    if (out.card) {
      out.promptCode = scanPromptCode('card', out.raw)
      // What 检查这张卡 finds, its 可能有问题 too (the app's 投稿 shows both); 可以更好 is left to the app.
      for (const found of checkCard(out.card, { helpers: helperScriptsOf((out.raw?.data ?? out.raw)?.extensions) })) {
        if (found.level === 'error' || found.level === 'warn') add(found.level === 'error' ? 'card-check-error' : 'card-check-warn', msg`检查这张卡：${found.title}`, found.id ?? '', found.why ?? '')
      }
      // 经营数值表 (web/shared/sim/tune.js): names the rules do not know, and numbers brought within the table's span.
      const tune = simbookOf(out.raw)?.tune
      if (tune) {
        const { unknown, clipped } = cleanTune(tune)
        if (unknown.length) add('card-check-warn', msg`经营数值表里有认不出的项：${unknown.join('、')}`, 'sim.tune', msg`名字写错了，或者值的样子不对（该写一串数的写了一个数）：这几项照默认算。能写的项见工具包的 spec/sim-tune.md。`)
        if (clipped.length) add('card-check-warn', msg`经营数值表里有超出范围的值：${clipped.join('、')}`, 'sim.tune', msg`已经按最近的上下限算；要的数在范围外，就得在应用里放宽这一项。`)
      }
      // A 文件包's code is its card's and its 正则集' too, as the app's install reads it.
      const source = name.endsWith('.cicapack') ? packCodeRaw(bytes) : out.raw
      out.scripts = scanCard(source)
      const locations = out.scripts?.remote ? codeOfCard(source).filter(p => loadsRemoteCode(p.code)).map(p => p.where + ':' + p.name.slice(0, 80)) : []
      codeChecks(out.scripts, [name, ...locations.slice(0, 10)].join(' · '))
      if (out.scripts) add('scripts-present', codeLine(out.scripts, why), name)
    }
  } else if (type === 'mod') {
    try {
      if (bytes.length > max) throw new Error(msg`文件太大（${mb(bytes.length)} MB）`)
      out.mod = (await readModFile(bytes, { max })).mod
    } catch (error) {
      add(bytes.length > max ? 'file-too-big' : 'mod-unreadable', msg`mod 读不出来：${error.message}`, name)
    }
    if (out.mod) {
      const forId = item?.for?.id ?? out.mod.for
      if (out.mod.for !== forId) add('mod-for-mismatch', msg`mod 文件写的卡（${out.mod.for}）和投稿单（${forId}）不一样`, 'mod.json for')
      out.scripts = scanCard(modAsCard(out.mod))
      codeChecks(out.scripts, 'mod.json')
      if (out.scripts) add('scripts-present', codeLine(out.scripts, why), 'mod.json')
      const urls = urlsIn(JSON.stringify([out.mod.entries.add, out.mod.openings.add, out.mod.fields]))
      if (urls.length) add('urls-inside', msg`里面有网址：${urls.slice(0, 8).join(' ')}`, 'mod.json')
    }
  } else if (type === 'extension') {
    const checked = await checkExtensionFile({ name, data: bytes, item, max })
    findings.push(...checked.findings)
    Object.assign(out, { extension: checked.extension, extensionScan: checked.scan, extensionFiles: checked.files })
  } else if (type === 'plugin') {
    if (bytes.length > max) add('file-too-big', msg`插件 JSON ${bytes.length} 字节，上限 ${max} 字节，超出 ${bytes.length - max} 字节`, name)
    try {
      out.plugin = readPluginBytes(bytes, out)
    } catch (error) {
      add('plugin-unreadable', msg`插件读不出来：${error.message}`, name)
    }
    const pluginRefs = out.plugin ? unpackedFileRefs(out.plugin) : []
    if (pluginRefs.length) add('file-ref-unpacked', unpackedFileWords(pluginRefs, '.json'), name)
    for (const problem of out.release?.problems ?? []) add('plugin-release', problem, name)
    for (const problem of out.requiresProblems ?? []) add('plugin-requires', problem, 'requires.app')
    for (const problem of out.providesProblems ?? []) add('plugin-provides', problem, 'provides')
    if (out.plugin) {
      const plan = abilityPlan(out.plugin)
      out.scripts = plan.scripts
      codeChecks(out.scripts, name)
      // The oldest app it works in (plans/55 第二节): an ability newer than the file says.
      out.requires = plan.needsApp
      const newer = out.requires.abilities
      if (newer && (!out.requires.file || compareVersions(out.requires.file, newer.version) < 0)) {
        const codes = newer.codes.join('、')
        add('plugin-requires', out.requires.file ? msg`用到了 ${codes}（${newer.version} 起），requires.app 写的 ${out.requires.file} 低了，建议写 ${newer.version}` : msg`用到了 ${codes}（${newer.version} 起），建议写 requires.app`, 'requires.app')
      }
      for (const script of out.plugin.scripts) {
        if (/\bCicaTavern\s*(?:\?\.|\.)\s*sendPipeline\b/.test(script.content) && ['hooks','transport','recall','background'].includes(scriptKind(script.name, script.content))) add('plugin-prepare-mixed', msg`脚本「${script.name}」里的发送前准备不会运行：请单独放进页面脚本`, script.name)
        if (usesCompaction(script.content) && ['transport', 'recall', 'background'].includes(scriptKind(script.name, script.content))) add('plugin-compaction-mixed', msg`脚本「${script.name}」里的 CicaTavern.compaction 不会运行：要把它单独写成一段脚本`, script.name)
        if (registersBackground(script.content) && scriptKind(script.name, script.content) !== 'background') add('plugin-background-mixed', msg`脚本「${script.name}」里的后台任务不会运行：要把它单独写成一段脚本`, script.name)
      }
      if (out.scripts) {
        add('plugin-code', msg`带插件代码：${out.plugin.scripts.length} 段脚本，${Object.keys(out.plugin.pages).length} 个页面，能做 ${out.scripts.uses.join('、') || msg`（没认出）`}，连接 ${out.scripts.hosts.join('、') || msg`（不联网）`}——和写的理由对一对：${JSON.stringify(why)}`, name)
        add('plugin-code', msg`要读完全部脚本和页面的代码，才能标记为已读（--scripts-read）`, name)
      }
    }
  } else {
    if (bytes.length > max) add('file-too-big', msg`文件太大（${mb(bytes.length)} MB）`, name)
    const text = bytes.toString('utf8').replace(/^﻿/, '')
    try {
      out.json = JSON.parse(text)
    } catch {
      // A 文风 may be plain words (the app takes a .txt as one).
      if (type !== 'style') add('json-unreadable', msg`内容包不是 JSON`, name)
    }
    const json = out.json
    const jsonRefs = json === null ? [] : unpackedFileRefs(json)
    if (jsonRefs.length) add('file-ref-unpacked', unpackedFileWords(jsonRefs, '.json'), name)
    if (json !== null && ['preset', 'regex', 'worldbook', 'style'].includes(type) && runsCode(scriptSigns(type, json))) add('pack-runs-code', msg`带脚本的内容包暂时不能发布到工坊`, name)
    out.promptCode = json === null ? null : scanPromptCode(type, json)
    const urls = urlsIn(JSON.stringify(json ?? ''))
    if (urls.length) add('urls-inside', msg`里面有网址：${urls.slice(0, 8).join(' ')}`, name)
    if (type === 'regex' && json !== null) regexChecks(json, add)
    if (type === 'worldbook' && json !== null) bookChecks(json, add)
    if (type === 'preset' && json !== null) presetChecks(json, add)
    if (type === 'style') styleChecks(text, name, add)
    // What a prompt tells the model is not code the app can see: a preset, a 文风 or regex that goes into the prompt
    // can have the model write a page with a script in it, which then runs as the model's own. A person reads it.
    // The rules as the app takes them, wrapped in regex_scripts or not (the same unwrapping as its import).
    const promptRegex = type === 'regex' && json !== null && scriptsInFile(json).some(script => script?.promptOnly || !script?.markdownOnly)
    if (['preset', 'style'].includes(type) || promptRegex) add('prompt-read', msg`读一下提示词：有没有让模型在回复里写 <script>、onclick 这类事件、外部地址或整页网页。扫描只能找出部分写法，装上后模型写出的脚本可能会运行`)
    if (type === 'look' && json) {
      try {
        const clean = cleanLookFile(json)
        if (clean.skin.css.length < String(json.skin?.css ?? '').length * 0.9) add('look-trimmed', msg`样式里有一部分被清理掉了（网上的图和字体、固定层或状态栏以外的东西）：看一下预览图还对不对`, 'skin.css')
        if (Object.keys(clean.pictures).length) add('look-pictures', msg`带 ${Object.keys(clean.pictures).length} 张装饰图：按全年龄的标准看一下`, 'pictures')
      } catch (error) {
        add('look-invalid', msg`外观文件不对：${error.message}`, name)
      }
    }
    if (type === 'genre' && json) {
      const clean = cleanGenrePack(json)
      if (!clean) add('genre-invalid', msg`题材包格式不对，或没有可用的设置`, name)
      else add('genre-summary', msg`题材包「${clean.name}」：改 ${Object.keys(clean.pack).join('、') || msg`（没有）`}。说明：${clean.about || msg`（没写）`}`)
    }
    if (type === 'theme' && json) {
      try {
        const clean = cleanThemeFile(json)
        for (const mode of clean.ui ? ['light', 'dark'] : []) {
          const issues = paletteIssues(clean.ui[mode])
          if (issues.length) add('theme-contrast', msg`${mode === 'light' ? msg`浅色` : msg`深色`}有 ${issues.length} 处字不好认：${issues.map(one => `${one.key} 在 ${one.on} 上 ${one.ratio}`).join('、')}`, `ui.${mode}`)
        }
        for (const { part, ratio } of themeVnIssues(clean.vn)) add('theme-contrast', msg`视觉小说的 ${part}：字和底色的对比度只有 ${ratio}，应用会把字换成黑或白`, `vn.${part}`)
        if (clean.pictures.size) add('theme-pictures', msg`带 ${clean.pictures.size} 张图（背景或边框）：按全年龄的标准看一下`, 'pictures')
        const unused = Object.keys(json.pictures ?? {}).filter(one => !clean.pictures.has(one))
        if (unused.length) add('theme-unused', msg`有 ${unused.length} 张图没有用到：${unused.slice(0, 6).join('、')}`, 'pictures')
      } catch (error) {
        add('theme-invalid', msg`主题文件不对：${error.message}`, name)
      }
    }
    if (type === 'palette' && json) {
      try {
        const clean = cleanPaletteFile(json)
        for (const mode of ['light', 'dark']) {
          const issues = paletteIssues(clean[mode])
          if (issues.length) add('palette-contrast', msg`${mode === 'light' ? msg`浅色` : msg`深色`}有 ${issues.length} 处字不好认：${issues.map(one => `${one.key} 在 ${one.on} 上 ${one.ratio}`).join('、')}`, mode)
        }
        if (clean.picture) add('palette-picture', msg`带一张背景图：按全年龄的标准看一下`, 'picture')
      } catch (error) {
        add('palette-invalid', msg`配色文件不对：${error.message}`, name)
      }
    }
  }
  if (out.promptCode) add('prompt-code', msg`读一下提示词：发现 ${out.promptCode.count} 处像脚本的文字，可能让模型写出带脚本的界面（${out.promptCode.where.join('、')}）`)
  return out
}

/** A 正则集: the scripts the app would take, how many, each one compiling and not likely to hang on a long reply. */
function regexChecks(json, add) {
  const list = listOfRegexFile(json)
  if (list.length > 200) add('regex-too-many', msg`正则太多（${list.length} 条）`)
  const usable = scriptsInFile(json)
  if (!usable.length) add('regex-none', msg`文件里没有可用的正则（要有「查找」的表达式）`)
  list.forEach((script, i) => {
    const find = String(script?.findRegex ?? '')
    const where = `[${i}] ${String(script?.scriptName ?? '').slice(0, 40)}`.trim()
    if (find.length > 2_000_000) add('regex-too-long', msg`有一条正则太长`, where)
    else if (find && !regexFromString(find)) add('regex-invalid', msg`查找的表达式写错了：${find.slice(0, 80)}`, where)
    if (/\((?:[^()]*[+*])\)[+*{]/.test(find) || /(\.\*){2,}/.test(find)) add('regex-slow', msg`可能回溯很慢的写法：${find.slice(0, 80)}`, where)
    if (find && Array.isArray(script?.placement) && !script.placement.length) add('regex-no-placement', msg`正则「${String(script?.scriptName ?? '').slice(0, 40)}」没选作用在哪里`, where)
  })
}

/** A 世界书: one the app can read, with entries, none that can never come up. */
function bookChecks(json, add) {
  const text = JSON.stringify(json)
  if (/<%[\s\S]*?%>|\{\{\s*(setvar|getvar)/.test(text)) add('worldbook-template', msg`世界书条目里有模板代码`)
  let book
  try {
    book = normalizeBook(unwrapWorkspace(json), 'worldbook', { standalone: true })
  } catch (error) {
    add('worldbook-invalid', msg`世界书读不出来：${error.message}`)
    return
  }
  const entries = book?.entries ?? []
  if (!entries.length) return add('worldbook-empty', msg`世界书里没有条目`)
  const never = entries.filter(entry => entry.enabled !== false && !entry.constant && !(entry.keys ?? []).some(key => String(key).trim()))
  if (never.length) add('worldbook-never', msg`有 ${never.length} 个条目没有关键词也不常驻，不会被用到：${never.slice(0, 6).map(entry => entry.comment || entry.title || `#${entry.uid ?? entry.id}`).join('、')}`, 'entries')
}

/** A 预设: SillyTavern's or the app's own, with at least one prompt that says something. */
function presetChecks(json, add) {
  let preset
  try {
    preset = importOwnPreset(json) ?? normalizePreset(json, 'preset')
  } catch (error) {
    return add('preset-invalid', msg`预设读不出来：${error.message}`)
  }
  if (!(preset?.prompts ?? []).some(prompt => String(prompt?.content ?? '').trim())) add('preset-empty', msg`预设里没有一段有内容的提示词`, 'prompts')
}

/** A 文风: one the app finds in the file, with words in it. */
function styleChecks(text, name, add) {
  const found = stylesInFile(text, name)
  if (!found.length) return add('style-none', msg`文件里没有文风`)
  if (!String(found[0].text ?? '').trim()) add('style-empty', msg`文风的正文是空的`)
}

/** A finding as the review script keeps it: what sends a 投稿 back, and what a person looks at. */
export const reviewFlag = finding => ({ level: finding.level === 'error' ? 'return' : 'look', text: finding.message })
