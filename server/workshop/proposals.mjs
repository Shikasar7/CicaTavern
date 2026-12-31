// @ts-check
// 共同更新 in the app (plans/19 第五节): a contributor hands in a new version of an item whose 贡献者 names them; its
// author reads what it changes, tries it here (as anything unreviewed from someone else), adopts it by publishing it
// as their own (the publish page, filled in) or declines it. The author's key signs, as always; nothing here publishes.
import { createHash } from 'node:crypto'
import path from 'node:path'
import { httpError } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { checkItemFile } from './checks.mjs'
import { contentDiff } from './diff.mjs'
import { ADULT_PLEDGE, packSizeProblem } from './publish.mjs'
import { MAX_FILE, UPLOAD_MAX_PACK_FILE } from './format.mjs'
import { replaceLocal } from './file-updates.mjs'

export const PROPOSAL_TYPES = Object.freeze(['card', 'preset', 'style', 'worldbook', 'regex', 'palette', 'theme', 'look', 'genre', 'plugin'])
const ITEM_ID = /^[a-z0-9][a-z0-9-]{1,31}\.[a-z0-9-]{1,48}$/
const PROPOSAL_ID = /^p_[a-f0-9]{48}$/
const VERSION = /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/
const sha256 = data => createHash('sha256').update(data).digest('hex')
const str = (value, max) => String(value ?? '').trim().slice(0, max)

/** The main file's ending for a type (as the backend wants it): a card png or 文件包, the rest JSON. */
function endingOf(type, name) {
  if (type === 'card') {
    if (/\.cicapack$/i.test(name)) return '.cicapack'
    if (/\.png$/i.test(name)) return '.png'
    throw httpError(400, msg`卡要用 PNG 或文件包（.cicapack）`)
  }
  if (!/\.json$/i.test(name)) throw httpError(400, msg`这种作品要用 JSON 文件`)
  return '.json'
}

/**
 * @param backend - server/workshop/backend.mjs
 * @param fileOf - (type, localId) → { name, data }: a thing here as publishing reads it (http.mjs publishFileOf).
 * @param listedFile - itemId → { name, data, version, type }: the item as the official source lists it now.
 * @param tryFile - ({ type, data, fileName, label }) → { localId, label }: put in as something new and unreviewed.
 * @param putLocal - (type, data, { replace, name, fileName }) → { localId, label }: put in over a thing here (or new).
 * @param publisher - publish.mjs (its records: which thing here an item was published from; relink).
 * @param existsOf - (type, localId) → whether that thing is still here.
 * @param backupOf - (type, localId, file) → { name, data }: what a thing here was, kept before `file` goes over it.
 */
export function createProposals({ root, backend, fileOf, listedFile, tryFile, putLocal, publisher, existsOf, backupOf = fileOf, now = () => Date.now() }) {
  async function loggedIn() {
    if (!(await backend.status()).loggedIn) throw httpError(401, msg`先登录`)
  }

  /** May I hand in an update to it: the backend's answer (`why` when not), or that I am not logged in. */
  async function rules(itemId) {
    if (!ITEM_ID.test(itemId)) throw httpError(400, msg`作品编号不对`)
    if (!(await backend.status()).loggedIn) return { loggedIn: false }
    return { loggedIn: true, adultPledge: ADULT_PLEDGE, ...(await backend.proposalRules(itemId)) }
  }

  /**
   * 提交更新: a thing here (`localId`) or a file (`file: { name, data (base64) }`) as the new version of `itemId`.
   * Checked as publishing checks the file itself (code from the web refused, the size), uploaded under my login.
   * @param {{ itemId: unknown, localId?: unknown, file?: { name?: unknown, data?: unknown } | null, version: unknown, note: unknown, pledge?: unknown }} body
   */
  async function submit({ itemId, localId = '', file = null, version, note, pledge = null }) {
    await loggedIn()
    const rule = await rules(String(itemId ?? ''))
    if (!rule.allowed) throw httpError(rule.why === 'limit' ? 409 : 403, whyText(rule.why))
    const type = rule.type
    if (!PROPOSAL_TYPES.includes(type)) throw httpError(400, msg`这种作品暂时不能提交更新`)
    const ver = str(version, 64)
    if (!VERSION.test(ver)) throw httpError(400, msg`新版本号只能用字母、数字和 . + _ -`)
    const changes = str(note, 600)
    if (!changes) throw httpError(400, msg`写一下「改了什么」（600 字以内）`)
    if (rule.rating === '18' && pledge !== ADULT_PLEDGE) throw httpError(400, msg`成人区的作品要先看完并勾选成人投稿说明`)
    let main
    if (localId) main = await fileOf(type, String(localId))
    else if (file && typeof file.data === 'string') main = { name: str(file.name, 160), data: Buffer.from(file.data, 'base64') }
    else throw httpError(400, msg`选一个本机的作品或者一个文件`)
    const ending = endingOf(type, main.name)
    const tooBig = packSizeProblem(main.name, main.data.length)
    if (tooBig) throw httpError(413, tooBig)
    const { findings } = await checkItemFile({ type, name: main.name, data: main.data, item: { id: itemId, type, rating: rule.rating, version: ver }, max: ending === '.cicapack' ? UPLOAD_MAX_PACK_FILE : MAX_FILE })
    if (findings.some(found => found.code === 'remote-code')) throw httpError(400, msg`这个文件里有从网上加载代码的部分，官方的工坊不收`)
    // The file's own errors stop it; what is the 投稿单's (why the code, 深渊区) or 检查这张卡's is the author's, when publishing.
    const wrong = findings.find(found => found.level === 'error' && !['scripts-why-missing', 'abyss-closed', 'card-check-error'].includes(found.code))
    if (wrong) throw httpError(400, wrong.message)
    const name = `${itemId}-${ver}${ending}`
    const upload = await backend.upload(name, main.data, sha256(main.data))
    const answer = await backend.propose({
      itemId, baseVersion: rule.version, version: ver, note: changes,
      files: [{ role: 'main', name, size: main.data.length, sha256: sha256(main.data) }], uploads: { [name]: upload },
      ...(rule.rating === '18' ? { pledge: ADULT_PLEDGE } : {}),
    })
    return answer
  }

  /** Mine (`sent`) and those on my items (`received`), each with whether I have the item's thing here (to adopt over). */
  async function list() {
    if (!(await backend.status()).loggedIn) return { loggedIn: false, received: [], sent: [], closed: [] }
    const answer = await backend.proposals()
    const records = (await publisher.published().catch(() => ({ items: {} }))).items ?? {}
    const received = await Promise.all((answer.received ?? []).map(async one => {
      const record = records[one.itemId]
      const here = record && (await existsOf(record.type, record.localId)) ? { type: record.type, localId: record.localId, name: record.name } : null
      return { ...one, here }
    }))
    return { loggedIn: true, received, sent: answer.sent ?? [], closed: answer.closed ?? [] }
  }

  async function find(id, { received = true, sent = true } = {}) {
    if (!PROPOSAL_ID.test(id)) throw httpError(400, msg`更新提交的编号不对`)
    await loggedIn()
    const answer = await backend.proposals()
    const one = [...(received ? answer.received ?? [] : []), ...(sent ? answer.sent ?? [] : [])].find(p => p.id === id)
    if (!one) throw httpError(404, msg`找不到这份更新提交：刷新「我的发布」再试`)
    return one
  }

  async function mainOf(proposal) {
    const file = (proposal.files ?? []).find(one => one.role === 'main')
    if (!file) throw httpError(404, msg`这份提交没有文件`)
    const { bytes } = await backend.proposalFile(proposal.id, file.name)
    const data = Buffer.from(bytes)
    if (sha256(data) !== file.sha256) throw httpError(502, msg`下载的文件和提交时的对不上，再试一次`)
    return { name: file.name, data }
  }

  /** What it changes against the version up now (to read before trying or adopting it). */
  async function diff(id) {
    const proposal = await find(id)
    const [now, listed] = await Promise.all([mainOf(proposal), listedFile(proposal.itemId)])
    return { proposal, against: listed.version, ...(await contentDiff(listed, now)) }
  }

  const byLine = proposal => msg`来自 @${proposal.by?.handle || '?'} 的提交（未审核）`

  /**
   * 装到本机看看: the file handed in, put in as something new and unreviewed (a plugin switched off), named as such; the
   * author's own thing is not touched.
   */
  async function tryHere(id) {
    const proposal = await find(id, { sent: false })
    const main = await mainOf(proposal)
    const listed = await listedFile(proposal.itemId)
    const label = `${listed.title ?? proposal.itemId} · ${byLine(proposal)}`
    const put = await tryFile({ type: listed.type, data: main.data, fileName: main.name, label, by: proposal.by?.handle ?? '' })
    return { ...put, type: listed.type, label: put.label ?? label, by: proposal.by, version: proposal.version }
  }

  /**
   * 采纳并发布, first half: the thing here the item was published from becomes the version handed in (what it was is
   * kept: workshop/proposal-backups/), or, none here, it is put in and linked to the item. → what the publish page opens
   * with and fills in.
   */
  async function adopt(id) {
    const proposal = await find(id, { sent: false })
    if (proposal.status !== 'waiting') throw httpError(409, msg`这份提交已经处理过了（采纳、婉拒、过时或撤回）：刷新看看`)
    const main = await mainOf(proposal)
    const listed = await listedFile(proposal.itemId).catch(() => null)
    const type = listed?.type
    if (!PROPOSAL_TYPES.includes(type)) throw httpError(400, msg`这种作品暂时不能提交更新`)
    const records = (await publisher.published()).items ?? {}
    const record = records[proposal.itemId]
    let backup = null
    let put
    if (record && record.type === type && (await existsOf(type, record.localId))) {
      put = await replaceLocal({
        type, record, file: main, publisher, backupOf,
        dir: path.join(root, 'workshop', 'proposal-backups', proposal.itemId), stamp: `${new Date(now()).toISOString().replace(/[:.]/g, '-')}-before-${proposal.version}`,
        put: (_, file, replace) => putLocal(type, file.data, { replace, name: listed?.title ?? record.name, fileName: file.name }),
      })
      backup = put.backup
    } else {
      put = await putLocal(type, main.data, { name: listed?.title ?? proposal.itemId, fileName: main.name })
      await publisher.relink({ type, localId: put.localId, itemId: proposal.itemId })
    }
    return {
      type, localId: put.localId, label: put.label, backup,
      adopt: {
        proposal: { id: proposal.id, by: proposal.by?.handle ?? '' },
        version: proposal.version, changes: proposal.note,
        // The one who handed it in, among the 贡献者 (not again if there already).
        credit: { name: (proposal.by?.name || proposal.by?.handle || '').slice(0, 30), role: msg`更新 ${proposal.version}`.slice(0, 30), handle: proposal.by?.handle ?? '' },
      },
    }
  }

  async function decline(id, reason = '') {
    await loggedIn()
    if (!PROPOSAL_ID.test(id)) throw httpError(400, msg`更新提交的编号不对`)
    return backend.declineProposal(id, str(reason, 300))
  }
  async function withdraw(id) {
    await loggedIn()
    if (!PROPOSAL_ID.test(id)) throw httpError(400, msg`更新提交的编号不对`)
    return backend.withdrawProposal(id)
  }
  async function setOpen(itemId, open) {
    await loggedIn()
    if (!ITEM_ID.test(itemId)) throw httpError(400, msg`作品编号不对`)
    return backend.proposalsOpen(itemId, open === true)
  }

  return { rules, submit, list, diff, tryHere, adopt, decline, withdraw, setOpen }
}

/** Why I may not hand in an update, in words (proposal-rules' `why`); the page says the same (web/workshop.js). */
export function whyText(why) {
  return ({
    'not-listed': msg`这个作品还没在官方工坊上架，不能提交更新`,
    own: msg`这是你自己的作品：直接发布新版本就行`,
    closed: msg`作者关掉了这个作品的更新提交`,
    handle: msg`先在「我的发布」里设定作者短名，才能提交更新`,
    banned: msg`这个工坊账号被禁止提交`,
    unknown: msg`作者还没为现在这一版登记贡献者：等作者发布下一版之后才能提交`,
    'not-credited': msg`只有作者在「贡献者」里写了你的工坊短名，你才能提交更新`,
    limit: msg`你已经有 2 份提交在等作者处理：等作者处理，或者撤回一份再交`,
  })[why] ?? msg`现在不能提交更新`
}
