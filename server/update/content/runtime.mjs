// @ts-check
import path from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createPublicKey } from 'node:crypto'
import { readFile, stat, unlink } from 'node:fs/promises'
import { stateDir } from '../install.mjs'
import { LATEST_KEY } from '../release.mjs'
import { appVersion } from '../../edition.mjs'
import { identifier } from './format.mjs'
import { networkSignal, windowsNetwork } from './network.mjs'
import { validateSources } from './source.mjs'

const project = fileURLToPath(new URL('../../../', import.meta.url))
const names = ['schema', 'version', 'platform', 'arch', 'channel', 'build', 'baseId', 'publicKey', 'sources']
const mobile = platform => platform === 'android' || platform === 'ios'

// Used at packaging time as well as on-device. The target here is always provided by the caller.
export function validateBuildConfig(config, { version, platform, arch, nativeBuild }) {
  if (!config || Object.getPrototypeOf(config) !== Object.prototype || config.schema !== 1 ||
      Object.keys(config).length !== names.length || !names.every(name => Object.hasOwn(config, name))) throw new Error('小修复配置字段不匹配')
  const { channel, build, baseId, publicKey, sources } = config
  if (config.version !== version || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
      config.platform !== platform || !['win32', 'darwin', 'android', 'ios'].includes(platform) ||
      config.arch !== arch || !['arm64', 'x64'].includes(arch) || channel !== 'stable') throw new Error('小修复目标平台或正式版本不匹配')
  if (typeof build !== 'string' || !/^[A-Za-z0-9._]{1,48}$/.test(build) ||
      (mobile(platform) && (!/^\d+$/.test(build) || build !== nativeBuild)) ||
      !identifier(baseId) || baseId !== [version, platform, arch, channel, build].join('-')) throw new Error('小修复构建身份不匹配')
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' })
    if (key.asymmetricKeyType !== 'ed25519' || publicKey === LATEST_KEY || key.export({ type: 'spki', format: 'der' }).toString('base64') !== publicKey) throw new Error()
  } catch {
    throw new Error('小修复需要独立的 Ed25519 公钥')
  }
  validateSources(sources, channel)
  return config
}

// A build opts in by shipping its own immutable config next to package.json.
// Test fixtures can supply host dimensions to exercise this logic cross-platform.
export async function runtimeContent({
  edition, runtimeRoot, nativeBuild, safeMode = false, mobilePlatform,
  projectRoot = project, host = process.platform, arch = process.arch, home = homedir(), env = process.env,
}) {
  if (!['release', 'android', 'ios'].includes(edition)) return null
  const platform = mobilePlatform ?? host
  if (mobile(platform) ? edition !== platform : edition !== 'release') return null
  try {
    const configPath = path.join(projectRoot, 'content-updates.json')
    const raw = await readFile(configPath, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (raw === null) return null
    const metadata = await readFile(path.join(projectRoot, 'edition.json'), 'utf8').catch(error => {
      if (error.code === 'ENOENT') return '{}'
      throw error
    })
    const packaged = JSON.parse(metadata)
    if (packaged.beta || (packaged.edition && packaged.edition !== edition) ||
        (!mobile(platform) && packaged.edition !== 'release')) return null
    const config = validateBuildConfig(JSON.parse(raw), { version: appVersion(projectRoot), platform, arch, nativeBuild })
    const root = mobile(platform) ? runtimeRoot : platform === 'darwin'
      ? path.join(home, 'Library', 'Application Support', 'CicaTavern', 'content-updates')
      : path.join(await stateDir(projectRoot, env), 'content-updates')
    if (!root || !path.isAbsolute(root)) throw new Error('小修复没有独立存储目录')
    const marker = path.join(root, 'safe-next')
    const recovery = await stat(marker).then(info => info.isFile(), error => {
      if (error.code !== 'ENOENT') throw error
      return false
    })
    return {
      ...config, root, mobile: mobile(platform), safeMode: safeMode || recovery,
      consumeRecovery: recovery ? () => unlink(marker) : undefined,
      network: platform === 'win32' ? windowsNetwork : () => networkSignal(root),
    }
  } catch {
    // Never pass user-controlled paths or PEM/JSON parse errors on to the page.
    return { invalid: true }
  }
}
