// @ts-check
// The numbers and switches a 小修复 may set (schema 2 of its content), for what this version of the app already does. Each
// is one of the values given here: anything else, or one for another platform, refuses the whole package. Never an
// address, code, a style, a key, a permission, or what is kept of the player's.
const LIST = {
  // How long the 成人源's address is not asked for again after an ask that failed, within one install or update.
  'workshop.addressRefreshCooldownSec': { usual: 60, values: [30, 60, 120, 300] },
  // Whether a download no address answered for asks once where the source is now. An address not had is asked for either way.
  'workshop.retryChangedAddress': { usual: true, values: [true, false] },
  // The iPhone app: how long before a page that seemed not whole is looked at again (MainViewController.lookAtPage).
  'ios.pageRecheckDelayMs': { usual: 800, values: [400, 800, 1200, 1600], platform: 'ios' },
  // The iPhone app: whether the page's lesser style sheets that did not load are asked for once more (ios-reading.js).
  'ios.retryOptionalResource': { usual: true, values: [true, false], platform: 'ios' },
}
export const TUNES = Object.freeze(Object.keys(LIST))

/** Why these cannot be set, or ''. `platform`: whose build they are for, where it is known. */
export function tuneProblem(given, platform = null) {
  if (!given || Object.getPrototypeOf(given) !== Object.prototype) return '参数表格式不正确'
  for (const [name, value] of Object.entries(given)) {
    const about = Object.hasOwn(LIST, name) ? LIST[name] : null
    if (!about) return '未登记的参数：' + name
    if (!about.values.includes(value)) return '参数 ' + name + ' 只能是 ' + about.values.join('、')
    if (about.platform && platform && about.platform !== platform) return '参数 ' + name + ' 不适用于这个平台'
  }
  return ''
}

/** Every one, as the app has it by itself, with what was given over it. */
export const tuned = (given = {}) => Object.fromEntries(TUNES.map(name => [name, given[name] ?? LIST[name].usual]))
