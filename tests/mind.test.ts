import { expect, test } from 'bun:test'
import { Mind, type MindOptions, type Model } from '../src/mind'
import type { Memory, MindEvent } from '../src/types'

function setup(steps: { name: string; args?: any }[][], more: Partial<MindOptions> = {}) {
  const made: string[] = [], played: string[] = [], events: MindEvent[] = [], clock = { t: 1000 }, during: (() => void)[] = []
  let i = 0
  const llm: Model = async () => { during.shift()?.(); return { text: '', toolCalls: (steps[i++] ?? []).map(c => ({ name: c.name, args: c.args ?? {} })) } }
  const mind = new Mind({
    auto: false, llm, now: () => clock.t, on: e => events.push(e),
    voice: { speak: async text => { made.push(text); return { bytes: new Uint8Array([1]), mime: 'audio/mpeg' } } },
    mouth: { play: async line => { played.push(line.text); return 'done' }, stop() {} },
    ...more,
  })
  return { mind, made, played, events, clock, during }
}
const settle = () => Bun.sleep(5)

test('a line prepared while the person speaks is spoken later by its number, its voice made once', async () => {
  const s = setup([[{ name: 'prepare', args: { text: 'Казань хороший выбор.' } }], [{ name: 'say', args: { line: 1 } }]])
  s.mind.hear({ type: 'draft', text: 'Я думаю переехать' })
  await s.mind.think()
  expect(s.made).toEqual(['Казань хороший выбор.'])
  expect(s.played).toEqual([])
  s.clock.t += 1200
  s.mind.hear({ type: 'draft', text: 'Я думаю переехать в Казань' })
  expect(s.mind.scene()).toContain('#1 “Казань хороший выбор.” · prepared 1.2 s ago · 2 words heard since')
  await s.mind.think(); await settle()
  expect(s.played).toEqual(['Казань хороший выбор.'])
  expect(s.made.length).toBe(1)
  expect(s.mind.turns.at(-1)).toMatchObject({ who: 'agent', text: 'Казань хороший выбор.' })
})

test('a say decided before the person went on is held, and the line stays prepared', async () => {
  const s = setup([[{ name: 'say', args: { text: 'Понимаю.' } }]])
  s.mind.hear({ type: 'draft', text: 'Мне кажется' })
  s.during.push(() => s.mind.hear({ type: 'draft', text: 'Мне кажется, что я устал' }))
  await s.mind.think(); await settle()
  expect(s.played).toEqual([])
  expect(s.events.some(e => e.type === 'held')).toBe(true)
  expect(s.mind.scene()).toContain('#1 “Понимаю.”')
})

test('a line with after_silence speaks by itself, but only once a call has seen all the words', async () => {
  const s = setup([[{ name: 'prepare', args: { text: 'Расскажи подробнее.', after_silence: 1.5 } }], []])
  s.mind.hear({ type: 'draft', text: 'У меня новая работа' })
  await s.mind.think()
  s.clock.t += 1000
  expect(s.mind.release()).toBe(false)
  s.mind.hear({ type: 'draft', text: 'У меня новая работа и она мне нравится' })
  s.clock.t += 3000
  expect(s.mind.release()).toBe(false)
  await s.mind.think()
  expect(s.mind.release()).toBe(true)
  await settle()
  expect(s.played).toEqual(['Расскажи подробнее.'])
})

test('remember writes long-term memory, and the next conversation starts with it', async () => {
  let kept = ''
  const memory: Memory = { read: async () => kept, write: async t => { kept = t } }
  const a = setup([[{ name: 'remember', args: { note: 'Зовут Игорь, живёт в Москве.' } }]], { memory })
  a.mind.hear({ type: 'final', text: 'Меня зовут Игорь, я из Москвы' })
  await a.mind.think(); await settle()
  expect(kept).toContain('Игорь')
  const b = setup([], { memory })
  await b.mind.start()
  expect(b.mind.scene()).toContain('Зовут Игорь, живёт в Москве.')
})

test('turns beyond the short-term limit are folded into the earlier part', () => {
  const s = setup([], { shortTurns: 4 })
  for (let i = 1; i <= 6; i++) s.mind.hear({ type: 'final', text: 'фраза номер ' + i })
  const scene = s.mind.scene()
  expect(scene).toContain('Earlier in this conversation:')
  expect(scene.split('Conversation:')[1]).not.toContain('фраза номер 1')
  expect(scene.split('Conversation:')[1]).toContain('фраза номер 6')
})

test('a tool given to the agent runs when the model calls it, and its result is in the next scene', async () => {
  const asked: any[] = []
  const s = setup([[{ name: 'weather', args: { place: 'Казань' } }]], {
    tools: [{ name: 'weather', description: 'Weather in a place', params: { place: { type: 'string', description: 'City', required: true } }, run: async a => { asked.push(a); return '−5 °C, снег' } }],
  })
  s.mind.hear({ type: 'final', text: 'Какая погода в Казани?' })
  await s.mind.think(); await settle()
  expect(asked).toEqual([{ place: 'Казань' }])
  expect(s.mind.scene()).toContain('weather {"place":"Казань"}')
  expect(s.mind.scene()).toContain('−5 °C, снег')
  expect(s.events.some(e => e.type === 'tool' && e.name === 'weather' && !e.failed)).toBe(true)
})

test('instructions given as a function are read again before every call, and a change is announced', async () => {
  let who = 'Тебя зовут София.'
  const s = setup([[], []], { instructions: () => who })
  s.mind.hear({ type: 'final', text: 'Привет' })
  await s.mind.think()
  who = 'Тебя зовут Ольга.'
  await s.mind.think()
  const systems = s.events.filter(e => e.type === 'system').map(e => (e as any).text.split('\n')[0])
  expect(systems).toEqual(['Тебя зовут София.', 'Тебя зовут Ольга.'])
})

test('a heard word waits for more words for gather ms before the call, and backoff sets the checks in silence', async () => {
  let calls = 0
  const mind = new Mind({
    llm: async () => { calls++; return { text: '', toolCalls: [] } }, gather: () => 100, backoff: () => [5000],
    voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) },
    mouth: { play: async () => 'done', stop() {} },
  })
  for (const t of ['Я', 'Я думаю', 'Я думаю переехать']) { mind.hear({ type: 'draft', text: t }); await Bun.sleep(30) }
  expect(calls).toBe(0)
  await Bun.sleep(150)
  expect(calls).toBe(1)
  await Bun.sleep(300)
  expect(calls).toBe(1)
  mind.close()
})

test('talked over by three words her voice fades out and the person gets the turn, a short remark does not stop her', async () => {
  let stops = 0, finish: (r: 'done' | 'cut') => void = () => {}
  const { mind } = setup([[{ name: 'say', args: { text: 'Давай я расскажу подробнее, как это устроено.' } }]], {
    mouth: { play: () => new Promise(r => { finish = r }), stop() { stops++; finish('cut') } },
  })
  mind.hear({ type: 'final', text: 'Расскажи, как это работает' })
  await mind.think(); await settle()
  expect(mind.speaking?.text).toContain('расскажу')
  mind.hear({ type: 'draft', text: 'угу' })
  expect(stops).toBe(0)
  mind.hear({ type: 'draft', text: 'подожди, я не про это' })
  expect(stops).toBe(1)
  await settle()
  expect(mind.turns.at(-1)?.text ?? '').toContain('cut off')
})
