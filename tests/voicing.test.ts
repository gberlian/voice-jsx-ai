import { expect, test } from 'bun:test'
import { Mind } from '../src/mind'

const HALF = 'Я думаю о переезде', ALL = HALF + ' в Лиссабон вместе с семьёй'
// settle 2000: the voice is made after 400 ms of quiet.
function agent(name = 'prepare') {
  const bought: string[] = [], played: string[] = []
  let n = 0
  const m = new Mind({
    auto: false, settle: 2000,
    llm: async () => ({ text: '', toolCalls: [...(n ? [{ name: 'drop', args: { line: n } }] : []), { name, args: { text: 'Ответ ' + 'абвг'[n++], ...(name === 'say' ? { over: true } : { after_silence: 9 }) } }] }) as any,
    voice: { speak: async t => { bought.push(t); return { bytes: new Uint8Array(1), mime: 'x' } } },
    mouth: { play: async l => { played.push(l.text); return 'done' }, stop() {} },
  })
  return { m, bought, played }
}

test('a reply to half a statement is not voiced when the person goes on', async () => {
  const { m, bought, played } = agent()
  m.sound(true); m.hear({ type: 'draft', text: HALF }); await m.think()
  m.sound(false, 0); await Bun.sleep(200)
  m.sound(true); m.hear({ type: 'draft', text: ALL }); await m.think()
  expect(bought).toEqual([])
  m.sound(false, 0); m.hear({ type: 'end', text: ALL + '.' })
  await Bun.sleep(600)
  expect(bought).toEqual(['Ответ б']); expect(played).toEqual([])
  await Bun.sleep(1600)
  expect(bought).toEqual(['Ответ б']); expect(played).toEqual(['Ответ б'])
  m.close()
})

test('a reply that no longer fits is not voiced in the quiet before the next call', async () => {
  const { m, bought } = agent()
  m.sound(true); m.hear({ type: 'draft', text: HALF }); await m.think()
  m.hear({ type: 'draft', text: ALL }); m.sound(false, 0)
  await Bun.sleep(600)
  expect(bought).toEqual([])
  m.close()
})

test('a reply to a question is voiced while the person is still speaking', async () => {
  const { m, bought } = agent()
  m.sound(true); m.hear({ type: 'draft', text: 'Куда мне поехать летом?' }); await m.think()
  expect(bought).toEqual(['Ответ а'])
  m.close()
})

test('a reply to a question is voiced at once although its call heard only the beginning', async () => {
  const bought: string[] = []
  const m: Mind = new Mind({
    auto: false, settle: 2000,
    llm: async () => {
      m.hear({ type: 'draft', text: 'Почему по утрам так трудно вставать?' })
      return { text: '', toolCalls: [{ name: 'prepare', args: { text: 'Ответ', after_silence: 9 } }] } as any
    },
    voice: { speak: async t => { bought.push(t); return { bytes: new Uint8Array(1), mime: 'x' } } },
    mouth: { play: async () => 'done', stop() {} },
  })
  m.sound(true); m.hear({ type: 'draft', text: 'Почему по тому такую' }); await m.think()
  expect(bought).toEqual(['Ответ'])
  m.close()
})

test('a phrase worded as a question is voiced at once, before recognition adds the question mark', async () => {
  for (const text of ['Я думаю о переезде, стоит ли мне ехать', 'Сегодня был длинный день. Почему я так устаю', 'I am tired. Should I go home now']) {
    const { m, bought } = agent()
    m.sound(true); m.hear({ type: 'draft', text }); await m.think()
    expect(bought).toEqual(['Ответ а'])
    m.close()
  }
})

test('without a microphone level a reply is voiced at once', async () => {
  const { m, bought } = agent()
  m.hear({ type: 'draft', text: HALF }); await m.think()
  expect(bought).toEqual(['Ответ а'])
  m.close()
})

test('a line said over the person is voiced and played at once', async () => {
  const { m, bought, played } = agent('say')
  m.sound(true); m.hear({ type: 'draft', text: HALF }); await m.think(); await Bun.sleep(10)
  expect(bought).toEqual(['Ответ а']); expect(played).toEqual(['Ответ а'])
  m.close()
})

test('in lasting noise the voice is made before the held reply starts', async () => {
  const { m, bought, played } = agent()
  m.sound(true); m.hear({ type: 'draft', text: HALF }); await m.think()
  m.hear({ type: 'final', text: HALF + '.' })
  await Bun.sleep(2700)
  expect(bought).toEqual(['Ответ а']); expect(played).toEqual([])
  await Bun.sleep(1500)
  expect(played).toEqual(['Ответ а'])
  m.close()
})
