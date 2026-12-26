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
  r.mind.hear({ type: 'final', text: 'расскажи мне про погоду сегодня пожалуйста' })
  await Bun.sleep(20)
  expect(r.plays()).toBe(1)
  expect(r.atPlay()).toBe(before)
  r.mind.close()
})

test('a question is answered at the early signal without a model call', async () => {
  const r = rig(prep)
  r.mind.hear({ type: 'draft', text: 'расскажешь мне про погоду сегодня' })
  await Bun.sleep(80)
  const before = r.calls()
  r.mind.hear({ type: 'end', text: 'Расскажешь мне про погоду сегодня?' })
  await Bun.sleep(20)
  expect(r.plays()).toBe(1)
  expect(r.atPlay()).toBe(before)
  r.mind.close()
})

test('a thinking pause after a statement does not start the prepared reply', async () => {
  const r = rig(prep)
  const half = 'Сегодня был очень длинный день на работе.', whole = half + ' Я хочу просто отдохнуть.'
  r.mind.hear({ type: 'draft', text: half })
  await Bun.sleep(80)
  r.mind.hear({ type: 'end', text: half })
  await Bun.sleep(80)
  expect(r.plays()).toBe(0)
  r.mind.hear({ type: 'speech' })
  r.mind.hear({ type: 'draft', text: whole })
  await Bun.sleep(80)
  r.mind.hear({ type: 'end', text: whole })
  await Bun.sleep(20)
  expect(r.plays()).toBe(0)
  r.mind.hear({ type: 'final', text: whole })
  await Bun.sleep(20)
  expect(r.plays()).toBe(1)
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

test('a short silence timer cannot override an unconfirmed statement', async () => {
  let time = 1000
  const r = rig(async () => ({ text: '', toolCalls: [{ name: 'prepare', args: { text: 'Okay.', after_silence: 1 } }] }), { now: () => time, auto: false })
  const text = 'I was thinking about a trip.'
  r.mind.hear({ type: 'draft', text }); await r.mind.think()
  r.mind.hear({ type: 'end', text }); time += 1200
  expect(r.mind.release()).toBe(false)
  r.mind.hear({ type: 'final', text }); await Bun.sleep(5)
  expect(r.plays()).toBe(1); r.mind.close()
})

test('a changed request or a second speaker cannot release a stale reply', async () => {
  for (const text of ['Посоветуй мне фильм. Хотя лучше книгу.', 'Pass me the salt?', 'Посоветуй мне фильм. Про путешествие вокруг света?']) {
    const r = rig(prep, { auto: false, mainSpeaker: (s: string) => !s.startsWith('Pass') })
    r.mind.hear({ type: 'draft', text: 'Посоветуй мне фильм.' }); await r.mind.think()
    r.mind.hear({ type: 'end', text }); r.mind.hear({ type: 'final', text }); await Bun.sleep(10)
    expect(r.plays()).toBe(0); r.mind.close()
  }
})

test('a new say during an unfinished draft waits unless explicitly interrupting', async () => {
  for (const over of [false, true]) {
    const r = rig(async () => ({ text: '', toolCalls: [{ name: 'say', args: { text: 'Hi Tom!', over } }] }), { auto: false })
    const text = 'My name is Tom.'
    r.mind.hear({ type: 'draft', text }); await r.mind.think(); await Bun.sleep(10)
    expect(r.plays()).toBe(Number(over))
    r.mind.hear({ type: 'final', text }); await Bun.sleep(10)
    expect(r.plays()).toBe(1); r.mind.close()
  }
})

test('a changed request retires the held reply and its preloaded audio, including its number', async () => {
  let call = 0
  const discarded: number[] = [], played: string[] = []
  const steps = [{ text: 'Pack layers.' }, { line: 1 }, { text: 'Practise Portuguese every day.' }]
  const r = rig(async () => ({ text: '', toolCalls: [{ name: 'say', args: steps[call++] }] }), {
    auto: false, mouth: { play: async (l: { text: string }) => { played.push(l.text); return 'done' },
      stop() {}, discard: (id: number) => discarded.push(id) },
  })
  const text = 'Give me one packing tip.'
  r.mind.hear({ type: 'draft', text }); await r.mind.think()
  r.mind.hear({ type: 'end', text })
  r.mind.hear({ type: 'final', text: text + ' Or rather, how should I learn Portuguese?' })
  expect(discarded).toEqual([1])
  expect(r.mind.scene()).not.toContain('Pack layers.')
  await r.mind.think(); await r.mind.think(); await Bun.sleep(5)
  expect(played).toEqual(['Practise Portuguese every day.'])
  r.mind.close()
})
