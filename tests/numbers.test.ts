import { expect, test } from 'bun:test'
import { Mind, voiceInput, type Model } from '../src/mind'

test('an answer that is only a number is heard', () => {
  expect(voiceInput('25', true)).toBe('accept')
  expect(voiceInput('мм', true)).toBe('ignore')
  expect(voiceInput('...', true)).toBe('ignore')
})

test('a line that differs only in a number is spoken; the same line is not repeated', async () => {
  const lines = ['Сейчас 5 часов.', 'Сейчас 6 часов.', 'Сейчас 6 часов.'], said: string[] = [], heard: string[] = []
  const m = new Mind({ auto: false, llm: (async () => ({ text: '', toolCalls: [{ name: 'say', args: { text: lines.shift() } }] })) as Model, voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) }, mouth: { play: async l => { said.push(l.text); return 'done' }, stop() {} }, on: e => { if (e.type === 'heard') heard.push(e.text) } })
  for (const text of ['Который час?', 'А теперь?', '25']) { m.hear({ type: 'final', text }); await m.think(); await Bun.sleep(20) }
  expect(said).toEqual(['Сейчас 5 часов.', 'Сейчас 6 часов.'])
  expect(heard).toEqual(['Который час?', 'А теперь?', '25'])
  m.close()
})
