// @ts-check
// What each edition of the app can do. Code asks for a capability, never for
// an edition by name.
//   personal: this machine's own install: the Claude subscription through the
//             Agent SDK, the xiaoya voice bridge and DSH import assumed.
//   release:  the build handed to other people: API providers only (a third
//             party may not offer claude.ai login, see docs/release-design.md)
//             and no local helpers assumed.
//   android:  the CicaTavern phone app's embedded Node (android/): providers only,
//             loopback only.
// A packaged build names its edition in edition.json at the package root; `beta: true` there makes it a 内测包, which
// keeps its data, its port and (the phone's) its app id apart from the released one, and looks for no updates.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// Every edition is CicaTavern now. This machine's own install keeps the data
// folder and port it had as Agent 酒馆; the release has its own, so it can sit
// next to it. proxy: the 网络代理 setting needs Node 24 (http.Agent proxyEnv);
// the phone's Node is 18. updates: what 设置 → 更多 → 更新 does (server/update/):
// 'zip' installs the Windows package, 'apk' points to the phone app's download,
// 'mac' (the release on macOS, see featuresOf) only points to the release page,
// null for this machine's own install (a git checkout). privacyNotice: the public
// builds list, once, the connections nobody configured (隐私与网络). codexDrawing: Codex（本机）
// as a 画图方式, which runs the Codex CLI the user installed: a computer only. phoneDrawing: 本机生图 (phone-drawing.mjs),
// another app on the same phone that draws: the phone app only. chatgptLogin: ChatGPT 会员 (server/chatgpt/),
// OpenAI's own sign-in, whose answer comes to 127.0.0.1: a computer only too. files: the folders 直连对话's file tools may
// be given ('any' of this computer, only the app's own 'workspace', or '' for no such tools: the phone app has no way yet to
// get a file in or out of its own folder). extensions: 扩展 (extensions.mjs), code from a local file run in the app's own page;
// an edition that does not say so has none (the iPhone's: its store's rules come first). syncServe: other devices may
// connect for 多端同步 though the app itself is for this device only (server/sync/); not said, as `lan`.
// addons: 官方附加包 (addons.mjs), model backends installed from a signed file, that run programs of the player's own: a
// computer only; this machine's own install has its own in its folder.
const EDITIONS = {
  personal: { subscription: true, lan: true, dshImport: true, xiaoya: true, proxy: true, defaultProxy: 'system', appName: 'CicaTavern', dataDir: '.agent-tavern', port: 8791, updates: null, privacyNotice: false, codexDrawing: true, phoneDrawing: false, chatgptLogin: true, files: 'any', extensions: true },
  release: { subscription: false, lan: true, dshImport: false, xiaoya: false, proxy: true, defaultProxy: 'none', appName: 'CicaTavern', dataDir: '.cicatavern', port: 8790, updates: 'zip', privacyNotice: true, codexDrawing: true, phoneDrawing: false, chatgptLogin: true, files: 'any', extensions: true, addons: true },
  android: { subscription: false, lan: false, syncServe: true, dshImport: false, xiaoya: false, proxy: false, defaultProxy: 'none', appName: 'CicaTavern', dataDir: '.cicatavern', port: 0, updates: 'apk', privacyNotice: true, codexDrawing: false, phoneDrawing: true, chatgptLogin: false, files: '', extensions: true },
}
const BETA = { release: { dataDir: '.cicatavern-beta', port: 8793, updates: null }, android: { updates: null } }
// The name this edition had before there were several.
const ALIASES = { desktop: 'personal' }

/** A known edition name, or 'personal'. */
export function editionName(value) {
  const name = ALIASES[value] ?? value
  return Object.hasOwn(EDITIONS, name) ? name : 'personal'
}

/**
 * { edition, subscription, lan, syncServe, dshImport, xiaoya, proxy, defaultProxy, appName, dataDir, port, updates, privacyNotice, codexDrawing, phoneDrawing, chatgptLogin, files, extensions, addons }
 * The release on macOS (CicaTavern.app) checks for updates but cannot install
 * them itself: the new .app is a download the user puts in 应用程序. A 内测包
 * (beta) has its own data folder and port and no updater.
 * The second argument is { beta, platform }, or the platform alone.
 */
export function featuresOf(edition, options = {}) {
  const { beta = isBeta, platform = process.platform } = typeof options === 'string' ? { platform: options } : options
  const name = editionName(edition)
  const features = { edition: name, ...EDITIONS[name] }
  if (name === 'release' && platform === 'darwin') features.updates = 'mac'
  return beta ? { ...features, ...BETA[name] } : features
}

function packaged(root) {
  try {
    return JSON.parse(readFileSync(path.join(root, 'edition.json'), 'utf8')) ?? {}
  } catch {
    return {}
  }
}
const isBeta = packaged(APP_ROOT).beta === true

/** The edition a packaged build was made for (edition.json), or undefined. */
export function packagedEdition(root = APP_ROOT) {
  const value = packaged(root).edition
  return typeof value === 'string' ? value : undefined
}

/** The app version from package.json. */
export function appVersion(root = APP_ROOT) {
  try {
    return String(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version ?? '0.0.0')
  } catch {
    return '0.0.0'
  }
}
