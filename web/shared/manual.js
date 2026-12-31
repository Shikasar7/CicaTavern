// @ts-check
// What the user guide's text and the app agree on (web/manual.js, web/app.js, test/manual.test.mjs): a path into the
// settings, written in the docs as 设置 → 连接 → 网络代理, and the row of the settings it names.

/** Where a device keeps the page of 使用指南 it was left at (localStorage); nothing there: never opened. */
export const MANUAL_PLACE = 'cicatavern.manualPlace'

/** The settings' categories, as the docs write them (web/app.js layOutSettings; the test holds the two together). */
export const SETTINGS_PANELS = ['模型', '写作', '配图与朗读', '世界书与状态', '连接', '创意工坊', '更多'] // i18n-ignore

const STEP = '[^→，。；、：:「」（）()\\s|<>&*"]+(?:（Beta）)?' // i18n-ignore
/** A path from 设置 to a row or further, in text or in its HTML; `t`: a Chinese name in the page's language, for docs in that language. */
export const settingsPath = (t = text => text) => `(?:${[...new Set(['设置', t('设置')])].join('|')}) → (?:${[...new Set(SETTINGS_PANELS.flatMap(name => [name, t(name)]))].join('|')}) → ${STEP}(?: → ${STEP})*` // i18n-ignore
export const SETTINGS_PATH = settingsPath()

/**
 * The row a path leads to, and what it names past it: { row, rest: [words] }; null when no row has that name.
 * @param path - written in Chinese, or in the page's language.
 * @param rows - [{ panel, title }], titles in the page's language.
 * @param t - a Chinese name in the page's language.
 */
export function settingsPlace(path, rows, t = text => text) {
  const [, panel, name, ...rest] = path.split(' → ')
  const under = rows.filter(row => row.panel === panel || row.panel === t(panel))
  // The docs run on after a name now and then (多端同步的最上面): the longest start that is one.
  for (let end = name.length; end > 1; end--) {
    const start = name.slice(0, end)
    const row = under.find(item => item.title === start || item.title === t(start))
    if (row) return { row, rest }
  }
  return null
}
