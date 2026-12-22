import { expect, test } from 'bun:test'
import { Mind, type Model } from '../src/mind'

function rig(llm: Model) {
  let plays = 0
  const mind = new Mind({ pace: 0, llm, voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) }, mouth: { play: async () => { plays++; return 'done' }, stop() {} } })
  return { mind, plays: () => plays }
}

test('every finished question gets an answer after a failed model call', async () => {
  let n = 0
  const r = rig((async () => { n++; if (n <= 2) throw new Error('model down'); return { text: '', toolCalls: [{ name: 'say', args: { text: 'Вот ответ.' } }] } }) as Model)
  void r.mind.start()
  r.mind.hear({ type: 'final', text: 'Как мне выбрать город для жизни?' })
  for (let i = 0; i < 80 && !r.plays(); i++) await Bun.sleep(100)
  expect(r.plays()).toBe(1)
  r.mind.close()
})

test('every finished question gets an answer after a discarded draft', async () => {
  let n = 0
  const r = rig((async () => { n++; return n === 1 ? { text: '', toolCalls: [{ name: 'prepare', args: { text: 'Старый ответ.', after_silence: 30 } }] } : { text: '', toolCalls: [{ name: 'say', args: { text: 'Новый ответ.' } }] } }) as Model)
  void r.mind.start()
  r.mind.hear({ type: 'draft', text: 'расскажи про погоду сегодня' })
  await Bun.sleep(300)
  r.mind.hear({ type: 'end', text: 'нет подожди, почему небо синее?' })
  r.mind.hear({ type: 'final', text: 'нет подожди, почему небо синее?' })
  for (let i = 0; i < 80 && !r.plays(); i++) await Bun.sleep(100)
  expect(r.plays()).toBe(1)
  r.mind.close()
})
