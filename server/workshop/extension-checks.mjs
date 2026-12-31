// The checks of an extension's file (plans/90 第 4.1 节), for the three that ask as checks.mjs says: the app before a 投稿,
// the review script and the creator kit's command. What the code does is extension-scan.mjs's to find; here it is held
// against what the author wrote in manifest.json, and said in words. None of it passes a work by itself: a person reads
// the code.
import { EXTENSION_FORMAT, readPackage } from '../extension-format.mjs'
import { msg, pageMsg } from '../i18n.mjs'
import { parseVersion } from '../update/release.mjs'
import { ACCESS, accessWords, hostListed, hostOf } from '../../web/shared/extension-access.js'
import { scanExtension } from './extension-scan.mjs'

/** The first app whose workshop has extensions: none listed says it works in an older one. */
export const EXTENSION_SINCE = '4.0.1'
/** Up to here an extension is read whole at the review (the user, 2026-12-26: to begin with); past it, asked about first. */
export const EXTENSION_LINES = 5000

/** Its codes in the checks' table (checks.mjs CHECK_CODES): a code once published keeps its meaning. */
export const EXTENSION_CODES = {
  'extension-unreadable': { level: 'error', fix: '照 tutorial/12-扩展.md 的「文件」一节改，再用 pack 打包。' },
  'extension-remote-code': { level: 'error', fix: '代码要全部放在包里：把从网上加载的脚本下载下来放进包，不要取回文字再执行。取数据和图片可以。' },
  'extension-access': { level: 'error', fix: '在 manifest.json 里写 access（用到什么、为什么）、hosts（连接哪些地址）和 release：看 tutorial/12-扩展.md 的「投到工坊」一节。' },
  'extension-access-local': { level: 'warn', fix: '只发文件给别人用不写也行；要投工坊就得写：看 tutorial/12-扩展.md 的「投到工坊」一节。' },
  'extension-use-unsaid': { level: 'warn', fix: '真的用到就在 access 里补上这一项和原因；没用到的话，投稿时写一句说明。' },
  'extension-host-unsaid': { level: 'warn', fix: '真的会连就写进 hosts；只是给人看的网址不用管，投稿时写一句说明。' },
  'extension-code-dynamic': { level: 'warn', fix: '能不用就不用：把代码写成包里的文件，用固定的地址 import。一定要用的，投稿时说明为什么。' },
  'extension-guarded': { level: 'warn', fix: '不要动安全模式、扩展管理页、工坊的源和下架提示，也不要替玩家安装、更新或打开别的扩展。' },
  'extension-opaque': { level: 'warn', fix: '投打包前的源码：不混淆，不把代码或数据藏在长字符串里。一定要打包的，在 source 写源码地址，投稿时写明对应的提交。' },
  'extension-library-unknown': { level: 'warn', fix: '是第三方库就保留开头写着名字和版本的注释，或者把版本写进文件名；是自己写的就放没压缩过的源码。' },
  'extension-no-activate': { level: 'warn', fix: '写 export function activate(ctx) { … }；从别的文件转出来的话不用管。' },
  'extension-not-tested': { level: 'warn', fix: '写上 app.tested，比如 "tested": "4.0"。应用出了更高的大版本后，会先停用没在上面测过的扩展。' },
  'extension-no-about': { level: 'warn', fix: '写一两句它做什么、会改哪里。' },
  'extension-long': { level: 'warn', fix: '工坊开头只收自己写的代码不超过 5000 行的扩展，为的是审核时读得完。超过的先来问。' },
  'extension-code': { level: 'info', fix: '审核时会读完自己写的全部代码，和 access 对照。' },
  'extension-address-built': { level: 'info', fix: '审核时会看这个地址从哪来；能写成固定的地址就写成固定的。' },
  'extension-library': { level: 'info', fix: '审核时会拿它和公开发布的文件对指纹：用原样的文件，不要改。' },
  'extension-carrier': { level: 'info', fix: '审核时会读里面的代码；不需要就去掉。' },
  'extension-unseen': { level: 'info', fix: 'access 和 hosts 只写真的用到的。' },
  'extension-note': { level: 'info', fix: '作者写给审核的人的说明。' },
}

const placesOf = (list, most = 6) => `${list.slice(0, most).map(one => `${one.file}:${one.line}`).join(msg`、`)}${list.length > most ? msg` 等 ${list.length} 处` : ''}`
const DYNAMIC = () => ({
  eval: msg`把文字当代码执行（eval、new Function 等）`, import: msg`import 的地址不固定`, script: msg`往页面里加 <script>`,
  worker: msg`Worker 的地址不固定`, blob: msg`用 Blob 造网页或脚本`, wasm: msg`运行 WASM`,
})

/** What manifest.json has to say before it goes to the workshop, and does not: in words. `json`: as it is written. */
export function listingProblems(manifest, json) {
  const out = []
  const words = accessWords({ t: pageMsg })
  const written = json?.access && typeof json.access === 'object' && !Array.isArray(json.access) ? json.access : null
  if (!written || !Object.keys(written).length) out.push(msg`没写 access（用到什么、为什么）`)
  else {
    const strange = Object.keys(written).filter(code => !ACCESS.includes(code))
    if (strange.length) out.push(msg`access 里有认不出的项：${strange.slice(0, 8).join(msg`、`)}。能写的是 ${ACCESS.join(msg`、`)}`)
    for (const code of ACCESS) if (written[code] !== undefined && !(typeof written[code] === 'string' && written[code].trim())) out.push(msg`access 的 ${code}（${words[code]}）没写原因`)
  }
  const wrong = (Array.isArray(json?.hosts) ? json.hosts : json?.hosts === undefined ? [] : [json.hosts]).filter(one => !hostOf(one))
  if (wrong.length) out.push(msg`hosts 里有写得不对的地址：${wrong.slice(0, 5).map(one => String(one).slice(0, 60)).join(msg`、`)}。要写成 example.com 这样`)
  if (manifest.access?.net !== undefined && !manifest.hosts.length) out.push(msg`access 写了 net，hosts 里没写连接哪些地址`)
  if (manifest.hosts.length && manifest.access && manifest.access.net === undefined) out.push(msg`写了 hosts，access 里没写 net`)
  if (!parseVersion(manifest.release)) out.push(msg`release 要写成 1.0.0 这样`)
  return out
}

/**
 * `item`: the 投稿单's item when there is one; without it (the kit's check of a file nobody hands in yet) what the workshop
 * asks for is only told. → { findings, extension, scan, files, print, bytes }
 */
export async function checkExtensionFile({ name = '', data, item = null, max = Infinity }) {
  const findings = []
  const add = (code, message, where = '') => findings.push({ code, level: EXTENSION_CODES[code].level, where, message, fix: EXTENSION_CODES[code].fix })
  const out = { findings, extension: null, scan: null, files: [], print: '', bytes: 0 }
  let pack
  try {
    if (data.length > max) throw new Error(msg`文件太大（${Math.round(data.length / 1048576)} MB）`)
    pack = await readPackage(data)
  } catch (error) {
    add('extension-unreadable', msg`扩展读不出来：${error.message}`, name)
    return out
  }
  const { manifest, files } = pack
  Object.assign(out, { extension: manifest, files, print: pack.print, bytes: pack.bytes })
  const json = JSON.parse(files.find(file => file.name === 'manifest.json').data.toString('utf8').replace(/^\uFEFF/, ''))
  const words = accessWords({ t: pageMsg })

  for (const problem of listingProblems(manifest, json)) add(item ? 'extension-access' : 'extension-access-local', problem, 'manifest.json')
  if (item && item.version !== manifest.release) add('extension-access', msg`manifest.json 的 release 是 ${manifest.release}，投稿写的版本是 ${item.version}：两个要一样`, 'manifest.json')
  const main = files.find(file => file.name === manifest.main).data.toString('utf8')
  if (!/\bexport\b[^;]*\bactivate\b/.test(main)) add('extension-no-activate', msg`${manifest.main} 里没看到导出的 activate`, manifest.main)
  if (!manifest.app.tested) add('extension-not-tested', msg`没写 app.tested（在哪一版应用上测过）`, 'manifest.json')
  if (!manifest.about) add('extension-no-about', msg`没写 about（安装窗口里的说明）`, 'manifest.json')

  const scan = out.scan = scanExtension({ manifest, files })
  if (scan.remote.length) add('extension-remote-code', msg`从网上加载代码：${placesOf(scan.remote)}`, scan.remote[0].file)
  // What is used and not said. Nothing said at all: only that (above), not each of them too.
  if (manifest.access) for (const code of ACCESS) {
    if (code === 'net' || manifest.access[code] !== undefined || !scan.uses[code].length) continue
    add('extension-use-unsaid', msg`用到了「${words[code]}」，access 里没写 ${code}：${placesOf(scan.uses[code])}`, code)
  }
  const used = scan.hosts.filter(one => !one.link)
  const unsaid = [...new Set(used.map(one => one.host))].filter(host => !hostListed(host, manifest.hosts))
  for (const host of unsaid) add('extension-host-unsaid', msg`代码里有 ${host}，hosts 里没写：${placesOf(used.filter(one => one.host === host))}`, host)
  if (manifest.access && manifest.access.net === undefined && (scan.uses.net.length || scan.built.length)) add('extension-use-unsaid', msg`用到了「${words.net}」，access 里没写 ${'net'}：${placesOf([...scan.uses.net, ...scan.built])}`, 'net')
  for (const [what, text] of Object.entries(DYNAMIC())) {
    const places = scan.dynamic.filter(one => one.what === what)
    if (places.length) add('extension-code-dynamic', msg`${text}：${placesOf(places)}`, `${places[0].file}:${places[0].line}`)
  }
  if (scan.guarded.length) add('extension-guarded', msg`碰到了安全模式、扩展管理或工坊：${placesOf(scan.guarded)}`, `${scan.guarded[0].file}:${scan.guarded[0].line}`)
  for (const [what, text] of Object.entries({ 'long-line': msg`有超长的行`, string: msg`有大段看不懂的字符串`, names: msg`看着像混淆过的代码` })) {
    const places = scan.opaque.filter(one => one.what === what)
    if (places.length) add('extension-opaque', msg`${text}：${placesOf(places)}`, `${places[0].file}:${places[0].line}`)
  }
  for (const one of scan.libraries) {
    if (one.version) add('extension-library', msg`第三方库 ${one.name} ${one.version}（${one.file}），SHA-256 ${one.sha256}`, one.file)
    else add('extension-library-unknown', msg`${one.file} 压缩过，或者是第三方库，没认出版本，SHA-256 ${one.sha256}`, one.file)
  }
  for (const one of scan.carriers) add('extension-carrier', one.what === 'wasm' ? msg`带 WASM：${one.file}` : msg`${one.file} 里有代码`, one.file)
  if (scan.built.length) add('extension-address-built', msg`联网的地址是拼出来的：${placesOf(scan.built)}`, `${scan.built[0].file}:${scan.built[0].line}`)
  const unseen = [
    ...Object.keys(manifest.access ?? {}).filter(code => code !== 'net' && !scan.uses[code].length),
    ...manifest.hosts.filter(host => !scan.hosts.some(one => hostListed(one.host, [host]))),
  ]
  if (unseen.length) add('extension-unseen', msg`写了但代码里没找到：${unseen.join(msg`、`)}`, 'manifest.json')
  if (scan.lines > EXTENSION_LINES) add('extension-long', msg`自己写的代码有 ${scan.lines} 行`, name)
  if (item?.accessNote) add('extension-note', msg`作者的说明：${item.accessNote}`, 'accessNote')
  if (item) add('extension-code', msg`自己写的代码 ${scan.files} 个文件、${scan.lines} 行：全部读完，才能标记为已读（--scripts-read）`, name)
  return out
}

/** A package's files with manifest.json changed: { access, hosts, release } as given put in, the rest as its author wrote it. → [{ name, data }] */
export function withListing(files, { access, hosts, release } = {}) {
  return files.map(file => {
    if (file.name !== 'manifest.json') return file
    const json = JSON.parse(file.data.toString('utf8').replace(/^\uFEFF/, ''))
    const next = { ...json, format: EXTENSION_FORMAT, ...(release ? { release } : {}), ...(access ? { access } : {}), ...(hosts ? { hosts } : {}) }
    if (hosts && !hosts.length) delete next.hosts
    return { ...file, data: Buffer.from(`${JSON.stringify(next, null, 2)}\n`) }
  })
}
