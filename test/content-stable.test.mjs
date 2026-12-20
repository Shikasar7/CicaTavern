import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { stageContent } from '../scripts/patch-build.mjs'
import { runtimeContent } from '../server/update/content/runtime.mjs'
import { openContent } from '../server/update/content/client.mjs'

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cica-stable-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 4 }))
  return dir
}

const stable = { file: 'stable', version: '3.2.2', revision: 'r1' }
for (const [platform, arch, nativeBuild] of [
  ['win32', 'x64'], ['darwin', 'x64'], ['darwin', 'arm64'],
  ['android', 'arm64', '30202'], ['ios', 'arm64', '2612202359'],
]) test('stable package to offline first boot: ' + platform + ' ' + arch, async t => {
  const projectRoot = await folder(t)
  const args = { ...stable, platform, arch, nativeBuild }
  const edition = nativeBuild ? platform : 'release'
  const id = [args.version, platform, arch, 'stable', nativeBuild ?? 'r1'].join('-')
  await writeFile(path.join(projectRoot, 'package.json'), JSON.stringify({version: args.version}))
  await writeFile(path.join(projectRoot, 'edition.json'), JSON.stringify({edition}))
  const staged = await stageContent(projectRoot, args)
  assert.deepEqual(staged, await readFile(path.join(projectRoot, 'content-updates.json')))
  const config = await runtimeContent({ projectRoot, arch, nativeBuild, edition, host: platform,
    runtimeRoot: path.join(projectRoot, 'offline'), home: projectRoot, env: {} })
  assert.equal(config.baseId, id)
  assert.equal(createHash('sha256').update(Buffer.from(config.publicKey, 'base64')).digest('hex'),
    'f4fd2e9c24ee5e4624cb3775edcda99c5059e7dbf4374c7d1d1cf389899161db')
  assert.deepEqual(config.sources, ['https://patches.cicatavern.com/' + id,
    'https://raw.githubusercontent.com/Shikasar7/CicaTavern/patch-feed/' + id])
  const client = await openContent(config)
  try {
    const status = client.status()
    assert.equal(status.auto, true)
    assert.equal(status.wifiOnly, Boolean(nativeBuild))
    assert.equal(status.revision, 0)
    assert.equal(status.pending, 0)
    assert.equal(client.snapshot().key, id + ':builtin')
  } finally { await client.close() }
})

test('stable packaging rejects wrong targets and keeps older and opt-out builds off', async t => {
  const dir = await folder(t)
  const args = { ...stable, platform: 'win32', arch: 'x64' }
  assert.equal(await stageContent(dir, { ...args, version: '3.2.1' }), null)
  assert.equal(await stageContent(dir, { ...args, file: '' }), null)
  for (const change of [
    { beta: true }, { platform: 'ios', arch: 'arm64' }, { platform: 'android', arch: 'arm64', nativeBuild: '30201' },
    { arch: 'arm64' }, { revision: '../' }, { version: '3.2.2-beta' },
  ]) await assert.rejects(stageContent(dir, { ...args, ...change }))
  const win = JSON.parse(await stageContent(dir, { ...args, revision: 'r123456.2' }))
  assert.equal(win.baseId, '3.2.2-win32-x64-stable-r123456.2')
})
