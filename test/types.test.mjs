import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

test('strict boundaries (type checking only; no app build)', () => {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  const project = fileURLToPath(new URL('./types/tsconfig.json', import.meta.url))
  execFileSync(process.execPath, [tsc, '-p', project, '--pretty', 'false'], { stdio: 'inherit' })
})
