import { expect, test } from 'bun:test'
import { Mind, type Model } from '../src/mind'

function rig(llm: Model, more: any = {}) {
  let plays = 0, calls = 0, atPlay = -1
  const mind = new Mind({
    pace: 0, llm: (async (...a: any[]) => { calls++; return (llm as any)(...a) }) as Model,
    voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) },
    mouth: { play: async () => { plays++; if (atPlay < 0) atPlay = calls; return 'done' }, stop() {} }, ...more,
  })
  return { mind, plays: () => plays, calls: () => calls, atPlay: () => atPlay }
}
const prep: Model = async () => ({ text: '', toolCalls: [{ name: 'prepare', args: { text: 'Хорошо, расскажу про погоду.', after_silence: 30 } }] })

test('a prepared reply starts at the end of the turn without a model call', async () => {
  const r = rig(prep)
  r.mind.hear({ type: 'draft', text: 'расскажи мне про погоду сегодня' })
  await Bun.sleep(80)
  const before = r.calls()
  r.mind.hear({ type: 'end', text: 'расскажи мне про погоду сегодня пожалуйста' })
  await Bun.sleep(20)
  expect(r.plays()).toBe(1)
  expect(r.atPlay()).toBe(before)
  r.mind.close()
})

test('changed meaning in the last words blocks the prepared reply', async () => {
  const r = rig(prep)
  r.mind.hear({ type: 'draft', text: 'расскажи мне про погоду сегодня' })
  await Bun.sleep(80)
  r.mind.hear({ type: 'end', text: 'расскажи мне про погоду сегодня нет подожди' })
  await Bun.sleep(20)
  expect(r.plays()).toBe(0)
  r.mind.close()
})

test('listening prompts stay small in a long conversation', async () => {
  const sizes: number[] = []
  const llm: Model = async (tree: any) => ({ text: JSON.stringify(tree).includes('Rewrite') ? 'Состояние: человек говорит о планах, имя Анна, число 42.' : '', toolCalls: [] })
  const r = rig(llm, { on: (e: any) => { if (e.type === 'call') sizes.push(e.scene.length) } })
  for (let i = 0; i < 45; i++) { r.mind.hear({ type: 'final', text: 'это предложение номер ' + i + ' про мои долгие планы и дела' }); await Bun.sleep(15) }
  await Bun.sleep(100)
  const early = sizes[10]!, late = sizes.at(-1)!
  expect(late).toBeLessThan(early * 1.6)
  expect(r.mind.scene()).toContain('Анна')
  r.mind.close()
})
