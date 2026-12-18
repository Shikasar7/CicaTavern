// 视觉小说格式的文字（web/shared/stage.js dialogueFormatText）：应用每轮发的那份一个字不变，SillyTavern 版用同一份。
import test from 'node:test'
import assert from 'node:assert/strict'
import { dialogueFormatText } from '../web/shared/stage.js'
import { dialogueFormat } from '../server/prompt.mjs'

const APP = [
  '<对白格式>',
  '本轮的对白按视觉小说格式写：每句台词单独起一行，开头标上说话人和表情，写成【名字|表情】「台词」，例如【名字|微笑】「……」。表情从 平静、微笑、开心、害羞、生气、难过、惊讶、思考 中选一个。动作、神态和叙述照常写在台词前后的行里，不放进标记。',
  '需要画面效果时，在那一句前面单独一行写【效果|震屏】，可选 震屏、闪白、跳动、发抖；只在冲击、雷电、受惊、害怕这类时候用，不要每段都加。其余格式要求不变。',
  '</对白格式>',
].join('\n')

test('the app asks with the same words as before, effects and all', () => {
  assert.equal(dialogueFormat(), APP)
  assert.equal(dialogueFormatText(), APP)
})

test('without effects and with the cast named, as the SillyTavern build asks', () => {
  const text = dialogueFormatText({ effects: false, names: ['格雷', '', '妮娜'] })
  assert.match(text, /名字照这份名单写：格雷、妮娜；名单外的人物用故事里的称呼。/)
  assert.doesNotMatch(text, /效果/)
  assert.match(text, /其余格式要求不变。\n<\/对白格式>$/)
  assert.equal(dialogueFormatText({ names: Array.from({ length: 40 }, (_, i) => `人${i}`) }).match(/人\d+/g).length, 24, 'at most 24 names')
})
