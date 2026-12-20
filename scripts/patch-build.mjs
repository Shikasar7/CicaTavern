// Only public build metadata can enter the package. Never stage the input file itself.
import path from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'

// Stable signing identity. The private key stays outside the build machines and CI.
const stableKey = 'MCowBQYDK2VwAyEAzKpaCvibnLV8uWj5xbrJOm8zFcSlaqklL+xi0YWhgxM='

function stableConfig({ platform, arch, version, nativeBuild, revision }) {
  const [major, minor, patch] = version.split('.').map(Number)
  if (major < 3 || (major === 3 && (minor < 2 || (minor === 2 && patch < 2)))) return null
  const mobile = platform === 'android' || platform === 'ios'
  if ((mobile && arch !== 'arm64') || (platform === 'win32' && arch !== 'x64')) throw new Error('不支持的正式小修复架构')
  if (platform === 'android' && nativeBuild !== String(major * 10000 + minor * 100 + patch)) throw new Error('安卓版本码不匹配')
  const build = mobile ? nativeBuild : revision
  const channel = 'stable'
  const baseId = [version, platform, arch, channel, build].join('-')
  return {
    schema: 1, version, platform, arch, channel, build, baseId, publicKey: stableKey,
    sources: ['https://patches.cicatavern.com/' + baseId,
      'https://raw.githubusercontent.com/Shikasar7/CicaTavern/patch-feed/' + baseId],
  }
}

export async function stageContent(out, { platform, arch, version, nativeBuild, beta, file = process.env.CICA_CONTENT_CONFIG, revision = process.env.CICA_CONTENT_REVISION ?? 'r1' }) {
  if (!file) return null
  if (beta) throw new Error('内测包不能接入正式内容源')
  if (['android', 'ios'].includes(platform) && !nativeBuild) throw new Error('缺少移动端构建号')
  const { validateBuildConfig } = await import('../server/update/content/runtime.mjs')
  const config = file === 'stable'
    ? stableConfig({ platform, arch, version, nativeBuild, revision })
    : JSON.parse(await readFile(file, 'utf8'))
  if (file === 'stable' && config === null) return null
  validateBuildConfig(config, { version, platform, arch, nativeBuild })
  const bytes = Buffer.from(JSON.stringify(config) + '\n')
  await writeFile(path.join(out, 'content-updates.json'), bytes, { flag: 'wx' })
  return bytes
}
