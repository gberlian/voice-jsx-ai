import { expect, test } from 'bun:test'
import { voiceLevel } from '../src/level'
import { Mind } from '../src/mind'

async function prepared() {
  const played: string[] = []
  const m = new Mind({
    auto: false, settle: 500,
    llm: async () => ({ text: '', toolCalls: [{ name: 'prepare', args: { text: 'Понимаю тебя.', after_silence: 3 } }] }) as any,
    voice: { speak: async () => ({ bytes: new Uint8Array(1), mime: 'x' }) },
    mouth: { play: async l => { played.push(l.text); return 'done' }, stop() {} },
  })
  m.hear({ type: 'draft', text: 'Сегодня был очень длинный день' })
  await m.think()
  m.hear({ type: 'end', text: 'Сегодня был очень длинный день.' })
  return { m, played }
}

test('a confirmed turn does not start her voice when the person is already speaking again', async () => {
  const { m, played } = await prepared()
  m.sound(true)
  m.hear({ type: 'final', text: 'Сегодня был очень длинный день.' })
  await Bun.sleep(20)
  expect(played).toEqual([])
  m.hear({ type: 'speech' }); m.hear({ type: 'draft', text: 'Я хочу просто помолчать' })
  m.sound(false); await Bun.sleep(20)
  expect(played).toEqual([])
  m.close()
})

test('a dip in loudness before the new words arrive does not release the reply', async () => {
  const { m, played } = await prepared()
  m.sound(true)
  m.hear({ type: 'final', text: 'Сегодня был очень длинный день.' })
  m.hear({ type: 'speech' }); m.sound(false)
  await Bun.sleep(400)
  expect(played).toEqual([])
  m.hear({ type: 'draft', text: 'Я хочу просто помолчать' })
  await Bun.sleep(800)
  expect(played).toEqual([])
  m.close()
})

test('a short noise only delays the reply until it stops', async () => {
  const { m, played } = await prepared()
  m.sound(true)
  m.hear({ type: 'final', text: 'Сегодня был очень длинный день.' })
  await Bun.sleep(20)
  expect(played).toEqual([])
  m.sound(false); await Bun.sleep(50)
  expect(played).toEqual([])
  await Bun.sleep(520)
  expect(played).toEqual(['Понимаю тебя.'])
  m.close()
})

test('lasting noise cannot hold the reply for more than 2 s beyond its wait', async () => {
  const { m, played } = await prepared()
  m.sound(true)
  m.hear({ type: 'final', text: 'Сегодня был очень длинный день.' })
  await Bun.sleep(2600)
  expect(played).toEqual(['Понимаю тебя.'])
  m.close()
})

test('loudness reports a voice within 80 ms, its end after 240 ms, and ignores steady noise', () => {
  const seen: string[] = []
  let t = 0
  const v = voiceLevel(a => seen.push((a ? 'on ' : 'off ') + t))
  const frames = (amp: number, n: number) => { for (let i = 0; i < n; i++) { t += 40; const s = new Int16Array(640); for (let k = 0; k < 640; k++) s[k] = k % 2 ? amp : -amp; v.audio(new Uint8Array(s.buffer), 16000) } }
  frames(20, 25); frames(3000, 10); frames(20, 10)
  expect(seen).toEqual(['on 1080', 'off 1640'])
  seen.length = 0
  frames(600, 400)
  expect(seen.length).toBe(2)
  v.close()
})

function rechecked(last: string) {
  const played: string[] = []
  let n = 0
  const m = new Mind({
    auto: false,
    llm: async () => ({ text: '', toolCalls: [n++ ? { name: 'wait', args: { seconds: 60 } } : { name: 'prepare', args: { text: 'Давай подумаем вместе.', after_silence: 3 } }] }) as any,
    voice: { speak: async () => ({ bytes: new Uint8Array(1), mime: 'x' }) },
    mouth: { play: async l => { played.push(l.text); return 'done' }, stop() {} },
  })
  return { m, played, async run() { m.hear({ type: 'draft', text: 'Почему ты так долго' }); await m.think(); m.hear({ type: 'end', text: last }); await Bun.sleep(10) } }
}

test('an answer the model kept after the question was finished starts without its silence timer', async () => {
  const { m, played, run } = rechecked('Почему по утрам так трудно вставать?')
  await run()
  expect(played).toEqual([])
  await m.think(); await Bun.sleep(10)
  expect(played).toEqual(['Давай подумаем вместе.'])
  m.close()
})

test('after an unconfirmed statement a kept reply still waits', async () => {
  const { m, played, run } = rechecked('По утрам мне очень трудно вставать.')
  await run(); await m.think(); await Bun.sleep(10)
  expect(played).toEqual([])
  m.close()
})

function talking(text: string) {
  const played: string[] = [], stops: number[] = [], log: string[] = []
  let finish = () => {}
  const m = new Mind({
    auto: false, settle: 500,
    llm: async () => ({ text: '', toolCalls: [{ name: 'prepare', args: { text: 'Понимаю тебя.', after_silence: 3 } }] }) as any,
    history: { add: async x => { log.push(x.who + ': ' + x.text) }, search: async () => [] },
    voice: { speak: async () => ({ bytes: new Uint8Array(1), mime: 'x' }) },
    mouth: { play: l => { played.push(l.text); return new Promise(r => { finish = () => r('done') }) }, stop() { stops.push(1) } },
  })
  return { m, played, stops, log, finish: () => finish(), async run() { m.sound(true); m.hear({ type: 'draft', text }); await m.think(); m.sound(false); m.hear({ type: 'end', text }) } }
}

test('a statement is answered after real quiet, before a late confirmation, and the confirmation changes nothing', async () => {
  const { m, played, stops, log, finish, run } = talking('Сегодня был очень длинный день.')
  await run(); await Bun.sleep(50)
  expect(played).toEqual([])
  await Bun.sleep(520)
  expect(played.length).toBe(1)
  m.hear({ type: 'final', text: 'Сегодня был очень длинный вечер.' })
  finish(); await Bun.sleep(20)
  expect(stops.length).toBe(0)
  expect(log).toEqual(['person: Сегодня был очень длинный вечер.', 'agent: Понимаю тебя.'])
  const scene = m.scene()
  expect(scene.split('длинный вечер').length).toBe(2)
  expect(scene).not.toContain('unfinished')
  m.close()
})

test('a phrase that goes on after an early answer is open again as a whole', async () => {
  const { m, played, stops, run } = talking('Я давно мечтаю о море.')
  await run(); await Bun.sleep(570)
  expect(played.length).toBe(1)
  m.hear({ type: 'speech' }); m.hear({ type: 'draft', text: 'Я давно мечтаю о море, но всё время откладываю поездку' })
  expect(stops.length).toBeGreaterThan(0)
  const scene = m.scene()
  expect(scene.split('мечтаю').length).toBe(2)
  expect(scene).toContain('unfinished')
  m.close()
})

test('a question does not wait for the quiet a statement needs', async () => {
  const { m, played, run } = talking('Как ты думаешь, стоит ли ехать?')
  await run(); await Bun.sleep(20)
  expect(played.length).toBe(1)
  m.close()
})

test('the model sees that a prepared line was written before the last words', async () => {
  const { m, run } = talking('Меня зовут Марина.')
  await run()
  m.hear({ type: 'final', text: 'Меня зовут Марина. У меня скоро экзамен, как готовиться?' })
  expect(m.scene()).toContain('written when they had only said “меня зовут марина”')
  m.close()
})

async function endsDuringCall(last: string) {
  const played: string[] = []
  const m = new Mind({
    auto: false, settle: 500,
    llm: async () => { await Bun.sleep(60); return { text: '', toolCalls: [{ name: 'prepare', args: { text: 'Понимаю тебя.', after_silence: 3 } }] } as any },
    voice: { speak: async () => ({ bytes: new Uint8Array(1), mime: 'x' }) },
    mouth: { play: async l => { played.push(l.text); return 'done' }, stop() {} },
  })
  m.sound(true); m.hear({ type: 'draft', text: 'Сегодня был очень длинный' }); m.sound(false)
  const call = m.think()
  await Bun.sleep(20)
  m.hear({ type: 'end', text: last })
  await call
  expect(played).toEqual([])
  await Bun.sleep(520)
  m.close()
  return played
}

test('a turn that ends while the model is still writing needs no second call when the reply fits', async () => {
  expect(await endsDuringCall('Сегодня был очень длинный день.')).toEqual(['Понимаю тебя.'])
})

test('a reply written during the turn is not released when the last word changes the meaning', async () => {
  expect(await endsDuringCall('Сегодня был очень длинный, нет.')).toEqual([])
})

test('microphone audio that arrives slower than real time does not lengthen the wait', async () => {
  const ends: number[] = []
  const lv = voiceLevel((v, ago) => { if (!v) ends.push(ago) })
  const chunk = (loud: boolean) => { const x = new Int16Array(640); if (loud) for (let i = 0; i < 640; i++) x[i] = i % 2 ? 6000 : -6000; return new Uint8Array(x.buffer) }
  for (let i = 0; i < 5; i++) lv.audio(chunk(true), 16000)
  const last = Date.now()
  let real = 0
  for (let i = 0; i < 8 && !ends.length; i++) { await Bun.sleep(65); lv.audio(chunk(false), 16000); real = Date.now() - last }
  lv.close()
  expect(ends.length).toBe(1)
  expect(ends[0]!).toBeGreaterThan(330)
  expect(Math.abs(ends[0]! - real)).toBeLessThan(15)

  const { m, played } = await prepared()
  // The voice starts, ends at once, and its end is noticed 450 ms later: 50 of the 500 ms are left.
  m.sound(true); await Bun.sleep(450); m.sound(false, 450)
  m.hear({ type: 'final', text: 'Сегодня был очень длинный день.' })
  await Bun.sleep(120)
  expect(played).toEqual(['Понимаю тебя.'])
  m.close()
})
