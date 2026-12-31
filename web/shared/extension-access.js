// @ts-check
// What an extension says it uses (plans/90 第 3.1 节): manifest.json's `access`, a line of the author's for each. A table of
// its own, not in shared/abilities.js: that one is what the app holds a card's and a plugin's code to, while nothing
// holds an extension back. A person reading the code at the review checked that it uses these, and that is all the pages
// may say of it: never that it can do nothing else.
//
// Read by the server (extension-format.mjs, workshop/), the workshop's and the extensions' windows, the review script
// and the creator kit.

/** The codes, as the pages list them: the three that matter most first. */
export const ACCESS = Object.freeze(['keys', 'net', 'data', 'look', 'chats', 'edit', 'send', 'model', 'settings'])
/** The most a reason may say, and the most addresses an extension may name. */
export const ACCESS_REASON = 300
export const ACCESS_HOSTS = 50

/** Each code as the player reads it. `t`: the page's, or the server's pageMsg. */
export const accessWords = ({ t }) => ({
  keys: t`用到你的 API 密钥`,
  net: t`联网，连接下面这些地址`,
  data: t`导出或恢复整机数据`,
  look: t`改界面和消息的样子`,
  chats: t`读你的聊天和角色卡`,
  edit: t`改聊天、卡、世界书或预设`,
  send: t`改你发出去的话，或替你发送`,
  model: t`调用模型，会花你的额度`,
  settings: t`改应用的设置`,
})

const HOST = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?::\d{1,5})?$|^\[[0-9a-f:]+\](?::\d{1,5})?$/

/** An address as it is kept: its host (and port) alone, lower case; '' for what is none. */
export function hostOf(value) {
  if (typeof value !== 'string') return ''
  const host = value.trim().toLowerCase().replace(/^(?:https?|wss?):\/\//, '').replace(/[/?#].*$/, '')
  return host.length <= 200 && HOST.test(host) ? host : ''
}

/** `access` as written → { code: reason }, known codes only, in ACCESS's order; null when none was written. */
export function cleanAccess(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return Object.fromEntries(ACCESS.filter(code => typeof value[code] === 'string').map(code => [code, value[code].trim().slice(0, ACCESS_REASON)]))
}

export const cleanHosts = value => [...new Set((Array.isArray(value) ? value : []).map(hostOf).filter(Boolean))].sort().slice(0, ACCESS_HOSTS)

/** Whether `host` is one of `listed`, a `*.` in the list standing for any name before the rest. */
export const hostListed = (host, listed) => listed.some(one => one === host || (one.startsWith('*.') && host.endsWith(one.slice(1))))

/** What `after` uses that `before` did not: { access: [code], hosts: [host] }, null for nothing. Either: { access, hosts }. */
export function moreAccess(before, after) {
  const access = ACCESS.filter(code => after?.access?.[code] !== undefined && before?.access?.[code] === undefined)
  const hosts = (after?.hosts ?? []).filter(host => !hostListed(host, before?.hosts ?? []))
  return access.length || hosts.length ? { access, hosts } : null
}

/** Whether two say the same: the codes, the reasons and the addresses. */
export const sameAccess = (a, b) => JSON.stringify([cleanAccess(a?.access) ?? {}, cleanHosts(a?.hosts)]) === JSON.stringify([cleanAccess(b?.access) ?? {}, cleanHosts(b?.hosts)])
