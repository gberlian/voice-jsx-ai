import { expect, test } from 'bun:test'
import { Mind } from '../src/mind'
import { recallTool, sqliteStore } from '../src/store'

test('a fact pushed out of the prompt still comes back through recall', async () => {
  const h = sqliteStore().history('anna')
  let last = ''
  const mind = new Mind({ pace: 0, gather: 0, history: h, llm: (async (p: any) => { last = JSON.stringify(p); return { text: '', toolCalls: [{ name: 'wait', args: { seconds: 60 } }] } }) as any,
    voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'a' }) }, mouth: { play: async () => 'done', stop() {} } })
  void mind.start()
  mind.hear({ type: 'final', text: 'Мою сестру зовут Зульфия и она живёт в Казани.' })
  for (let i = 2; i <= 40; i++) { mind.hear({ type: 'final', text: 'Это фраза номер ' + i + ' про работу и погоду.' }); await Bun.sleep(30) }
  await Bun.sleep(300)
  expect(last).not.toContain('Зульфия')
  expect(await recallTool(h).run({ query: 'Зульфия' })).toContain('Зульфия')
  mind.close()
})
