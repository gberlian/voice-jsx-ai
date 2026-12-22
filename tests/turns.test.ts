import { expect, test } from 'bun:test'
import { Mind, voiceInput, type Model } from '../src/mind'

function rig(more: any = {}, play: 'done' | 'cut' | 'failed' = 'done') {
  let stops = 0, calls = 0
  const llm: Model = async () => { calls++; return { text: '', toolCalls: [] } }
  const mind = new Mind({
    auto: false, llm,
    voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) },
    mouth: { play: async () => play, stop() { stops++ } },
    ...more,
  })
  return { mind, stops: () => stops, calls: () => calls }
}

test('interjections are ignored, short answers interrupt at once', () => {
  for (const w of ['Ах', 'Угу', 'мм', 'ммм', 'хм']) expect(voiceInput(w, true)).toBe('ignore')
  for (const w of ['да', 'нет', 'стоп', 'подожди']) expect(voiceInput(w, true)).toBe('interrupt')
  expect(voiceInput('да', false)).toBe('interrupt')
  expect(voiceInput('ну так', false)).toBe('accept')
})

test('an interjection neither stops her nor starts a model call', async () => {
  const r = rig()
  r.mind.hear({ type: 'final', text: 'Угу' })
  await Bun.sleep(10)
  expect(r.calls()).toBe(0)
  expect(r.stops()).toBe(0)
})

test('the main speaker hook can reject a phrase; default accepts', async () => {
  const off = rig({ mainSpeaker: () => false })
  off.mind.hear({ type: 'final', text: 'Расскажи про погоду сегодня' })
  expect(off.mind.turns.length).toBe(0)
  const on = rig()
  on.mind.hear({ type: 'final', text: 'Расскажи про погоду сегодня' })
  expect(on.mind.turns.length).toBe(1)
})

test('a line that never sounded is not stored as said and the model is told', async () => {
  const events: any[] = []
  const r = rig({ on: (e: any) => events.push(e) }, 'failed')
  const m: any = r.mind
  m.prepare('Здравствуйте.')
  m.say(m.lines[0])
  await Bun.sleep(20)
  expect(events.some(e => e.type === 'unheard')).toBe(true)
  expect(r.mind.turns.some(t => t.who === 'agent')).toBe(false)
  expect(r.mind.scene()).toContain('NOT HEARD')
})

test('a line that hangs is released by the watchdog', async () => {
  const r = rig({ lineTimeout: 30, mouth: { play: () => new Promise(() => {}), stop() {} } })
  const m: any = r.mind
  m.prepare('Висит.')
  m.say(m.lines[0])
  await Bun.sleep(80)
  expect(m.speaking).toBeUndefined()
})
