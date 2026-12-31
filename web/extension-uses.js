// @ts-check
// What an extension says it uses (web/shared/extension-access.js), as the pages list it: the workshop's page of one and
// the window that installs one. It is what its author wrote and, from the workshop, what the review checked against the
// code; nothing here holds it to that, and nothing here may say so.
import { t } from '/i18n.js'
import { ACCESS, accessWords } from '/shared/extension-access.js'

/** Each use a line, the ones that matter most first, with the author's reason; then the addresses. `access` null: nothing was written. */
export function usesList(el, { access, hosts = [] }) {
  const words = accessWords({ t })
  const used = ACCESS.filter(code => access?.[code] !== undefined)
  return el('ul', { class: 'extension-uses' }, [
    ...used.map(code => el('li', { class: ['keys', 'net', 'data'].includes(code) ? 'strong' : '' }, [
      el('span', { text: code === 'net' && hosts.length ? t`联网，连接：${hosts.join(t`、`)}` : words[code] }),
      access[code] ? el('span', { class: 'muted', text: t`：${access[code]}` }) : null,
    ].filter(Boolean))),
    used.includes('net') ? null : el('li', {}, [el('span', { text: hosts.length ? t`连接：${hosts.join(t`、`)}` : t`不联网` })]),
  ].filter(Boolean))
}

/** What a newer version uses that this one did not ({ access, hosts }: moreAccess), a line each. */
export const moreUses = ({ access = [], hosts = [] }) => [
  ...access.filter(code => code !== 'net' || !hosts.length).map(code => accessWords({ t })[code]),
  ...(hosts.length ? [t`连接 ${hosts.join(t`、`)}`] : []),
]
