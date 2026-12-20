import assert from 'node:assert/strict'
import test from 'node:test'
import { exportPreset, importOwnPreset, normalizePreset, presetDetail, presetSummary, snapshotPreset } from '../server/presets.mjs'
import { instance } from './sync-helpers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const prompt = { identifier: 'sample', role: 'user', content: 'Use a short answer.' }
const ordinary = { name: '普通预设', show_thoughts: true, prompts: [prompt], extensions: { regex_scripts: [] } }
const special = {
  ...ordinary, name: '带处理步骤的预设',
  extensions: {
    SPreset: {
      FinalRequestProcessing: { enabled: true, script: 'inert fixture marker' },
      ToolBindings: { tool: { enabled: true, valid: true } },
      OutputPreprocessing: { enabled: true, consumeToolCalls: true },
    },
  },
}

test('external processing: only known enabled steps are marked; an export or snapshot keeps labels, not code', () => {
  const warnings = ['request', 'tools', 'response']
  const converted = normalizePreset(special)
  assert.deepEqual(converted.prompts, normalizePreset(ordinary).prompts)
  assert.deepEqual(presetSummary(converted).externalSteps, warnings)
  assert.deepEqual(presetDetail(converted).externalSteps, warnings)
  assert.deepEqual(snapshotPreset(converted, [], 'copy').externalSteps, warnings)
  const saved = exportPreset(converted)
  assert.ok(!JSON.stringify(saved).includes('fixture marker'))
  saved.preset.externalSteps.push('raw markup', 'request')
  assert.deepEqual(importOwnPreset(saved).externalSteps, warnings)
  assert.equal(normalizePreset(ordinary).externalSteps, undefined)
  const extension = structuredClone(special)
  const config = extension.extensions.SPreset
  config.enabled = false
  assert.equal(normalizePreset(extension).externalSteps, undefined)
  delete config.enabled
  config.FinalRequestProcessing.enabled = false
  config.ToolBindings.tool.valid = false
  config.OutputPreprocessing.enabled = false
  assert.equal(normalizePreset(extension).externalSteps, undefined)
  config.ChatSquash = { enabled: true }
  assert.deepEqual(normalizePreset(extension).externalSteps, ['request'])
  config.ChatSquash.enabled = false
  config.OutputPreprocessing = { enabled: true, toolCallFormatter: { enabled: true, script: 'inert example' } }
  assert.deepEqual(normalizePreset(extension).externalSteps, ['response'])
})

test('preset picker and sidebar both show partial support, including batches with a normal preset last', { skip: !browserPath() }, async t => {
  const side = await instance(t)
  await side.app.store.saveSettings({ privacyNotice: 1 })
  const page = await openPage('http://127.0.0.1:' + side.app.bound().port + '/?mute', { width: 390, height: 844 })
  t.after(() => page.close())
  await page.resize(390, 844)
  const choose = (id, data) => page.evaluate(`(() => {
    const input = document.getElementById(${JSON.stringify(id)})
    const transfer = new DataTransfer()
    for (const value of ${JSON.stringify(data)}) {
      transfer.items.add(new File([JSON.stringify(value)], value.name + '.json', { type: 'application/json' }))
    }
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  })()`)
  const detail = "document.querySelector('#preset-main .preset-compatibility')"
  await page.click('#open-presets')
  await page.until("document.querySelector('#preset-dialog').open")
  await choose('preset-import', [special, ordinary])
  await page.until(detail + "?.textContent.includes('绑定工具')", 8000)
  assert.match(await page.evaluate(detail + '.textContent'), /发送前改写请求.*整理模型返回/)
  await page.click('#preset-list li.active')
  await page.until(detail + '?.getBoundingClientRect().width > 30', 5000)
  assert.ok(await page.evaluate(detail + '.scrollWidth <= ' + detail + '.clientWidth'))
  await page.clickWhen("[...document.querySelectorAll('#preset-list li')].find(el => el.textContent.includes('普通预设'))")
  await page.until('!' + detail, 5000)
  await page.evaluate("document.getElementById('preset-dialog').close()")
  await choose('import-input', [{ ...special, name: '左栏导入' }])
  await page.until("document.querySelector('#preset-dialog').open && document.querySelector('#preset-main').textContent.includes('左栏导入') && " + detail, 8000)
  assert.match(await page.evaluate(detail + '.textContent'), /部分兼容/)
})
