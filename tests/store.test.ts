import { expect, test } from 'bun:test'
import { Mind } from '../src/mind'
import { recallTool, sqliteStore } from '../src/store'

const at = Date.parse('2026-03-05T10:00:00Z')
const seed = async () => {
  const s = sqliteStore()
  const a = s.history('anna'), b = s.history('boris')
  await a.add({ who: 'person', text: 'Я мечтаю переехать в Казань, там живёт сестра', at })
  await a.add({ who: 'agent', text: 'Расскажи про сестру', cut: true, at: at + 1000 })
  await b.add({ who: 'person', text: 'Секрет Бориса: переезд в Москву', at })
  return { s, a, b }
}

test('recall finds Russian word forms and ё/е, with dated context and cut-off marked', async () => {
  const { a } = await seed()
  for (const q of ['переехал', 'мечтать', 'сестры', 'сестре']) expect((await a.search({ query: q })).join()).toContain('сестр')
  expect((await a.search({ query: 'живет' })).join()).toContain('живёт')
  const r = (await a.search({ query: 'Казань' })).join()
  expect(r).toContain('[2026-03-05 10:00]'); expect(r).toContain('cut off')
  expect(await a.search({ query: 'сестра', from: at + 5000 })).toEqual([])
  expect((await a.search({ who: 'agent' })).length).toBe(1)
})

test("one person's agent cannot reach another's messages, whatever the model writes", async () => {
  const { a } = await seed()
  const tool = recallTool(a)
  for (const args of [{ query: 'Борис' }, { query: 'Москву' }, { query: 'переезд', user: 'boris' }, { query: "x' OR user='boris" }, { query: '*' }])
    expect(await tool.run(args)).not.toContain('Бориса')
})

test('checkpoint rewrites the memory, keeps versions, can be undone; forget deletes everything', async () => {
  const { s } = await seed()
  const mk = (text: string) => new Mind({ auto: false, llm: async () => ({ text: '', toolCalls: [{ name: 'checkpoint', args: { text } }] }), memory: s.memory('anna'), history: s.history('anna'),
    checkpoint: true, voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'a' }) }, mouth: { play: async () => 'done', stop() {} } })
  for (const t of ['Анна: сестра в Казани', 'Анна: сестра переехала в Сочи']) { const m = mk(t); await m.start(); m.hear({ type: 'final', text: 'привет' }); await m.think(); await Bun.sleep(5); m.close() }
  expect(await s.memory('anna').read()).toBe('Анна: сестра переехала в Сочи')
  expect(s.versions('anna').length).toBe(1)
  expect(await s.restore('anna')).toBe(true)
  expect(await s.memory('anna').read()).toBe('Анна: сестра в Казани')
  s.forget('anna')
  expect(await s.memory('anna').read()).toBe('')
  expect(s.versions('anna')).toEqual([])
  expect(await s.history('anna').search({ query: 'Казань' })).toEqual([])
  expect((await s.history('boris').search({ query: 'Москву' })).length).toBe(1)
})

test('storing and recalling do not delay a ready line', async () => {
  const slow = { add: () => new Promise<void>(r => setTimeout(r, 300)), search: async () => [] }
  const run = async (history?: any) => {
    const played: number[] = [], t0 = Date.now()
    const m = new Mind({ auto: false, history, llm: async () => ({ text: '', toolCalls: [{ name: 'say', args: { text: 'Привет' } }] }),
      voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'a' }) }, mouth: { play: async () => { played.push(Date.now() - t0); return 'done' }, stop() {} } })
    m.hear({ type: 'final', text: 'здравствуй' }); await m.think(); await Bun.sleep(20); return played[0]!
  }
  const before = await run(), after = await run(slow)
  console.log('reply delay ms: without history', before, 'with slow history', after)
  expect(after - before).toBeLessThan(50)
})
