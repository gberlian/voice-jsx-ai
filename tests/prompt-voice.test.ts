import { expect, test } from 'bun:test'
import { voiceServer } from '../src/server'
import type { AudioStream } from '../src/types'
import { promptVoice } from '../src/voice'

const sound = (n: number): AudioStream => ({ mime: 'x', chunks: (async function* () { yield new Uint8Array([n]) })() })
// Each request answers after its number of ms; undefined: never.
function provider(...answers: (number | undefined)[]) {
  const signals: AbortSignal[] = []
  const stream = (_: string, s?: AbortSignal) => {
    const n = signals.push(s!), ms = answers[n - 1]
    return new Promise<AudioStream>(r => { if (ms !== undefined) setTimeout(() => r(sound(n)), ms) })
  }
  return { signals, voice: { speak: async () => ({ bytes: new Uint8Array(1), mime: 'x' }), stream } }
}
const first = async (s: AudioStream) => { for await (const c of s.chunks) return c[0] }

test('an unanswered voice request is asked again and then cancelled', async () => {
  const p = provider(undefined, 0)
  expect(await first(await promptVoice(p.voice, { after: 40 }).stream!('a'))).toBe(2)
  expect(p.signals.map(s => s.aborted)).toEqual([true, false])
})

test('a slow first request still wins when it answers before the second', async () => {
  const p = provider(90, undefined)
  expect(await first(await promptVoice(p.voice, { after: 60 }).stream!('a'))).toBe(1)
  expect(p.signals.map(s => s.aborted)).toEqual([false, true])
})

test('a request that is answered in time is made once', async () => {
  const p = provider(5)
  await promptVoice(p.voice, { after: 40 }).stream!('a'); await Bun.sleep(80)
  expect(p.signals.length).toBe(1)
})

test('three requests without an answer end in an error', async () => {
  const p = provider()
  await expect(promptVoice(p.voice, { after: 20 }).stream!('a')).rejects.toMatchObject({ status: 504 })
  expect(p.signals.map(s => s.aborted)).toEqual([true, true, true])
})

test('an error is passed on at once, without a second request', async () => {
  let n = 0
  const v = promptVoice({ speak: async () => { n++; throw Object.assign(new Error('no'), { status: 402 }) } }, { after: 20 })
  await expect(v.speak('a')).rejects.toMatchObject({ status: 402 })
  await Bun.sleep(100)
  expect(n).toBe(1)
})

test('a dropped line cancels every open request', async () => {
  const p = provider(), stop = new AbortController()
  const got = promptVoice(p.voice, { after: 30 }).stream!('a', stop.signal)
  setTimeout(() => stop.abort(), 45)
  await expect(got).rejects.toBeDefined()
  await Bun.sleep(60)
  expect(p.signals.map(s => s.aborted)).toEqual([true, true])
})

test('a streamed line whose voice never came is unheard, not said', async () => {
  let heard = false, spoke = false
  const events: string[] = []
  const v = voiceServer({
    voice: { speak: async () => { throw new Error('down') }, stream: async () => { throw new Error('down') } },
    mind: { llm: async () => {
      if (!heard || spoke) return { text: '', toolCalls: [{ name: 'wait', args: { seconds: 60 } }] } as any
      spoke = true
      return { text: '', toolCalls: [{ name: 'say', args: { text: 'Привет!' } }] } as any
    } },
    on: e => events.push(e.type),
  })
  const ws: any = { data: {}, send() {}, close() {} }
  v.websocket.message(ws, JSON.stringify({ t: 'hello', user: 'a' })); await Bun.sleep(50)
  heard = true; v.websocket.message(ws, JSON.stringify({ t: 'final', text: 'Как у тебя дела?' }))
  for (let i = 0; i < 100 && !events.some(e => e === 'unheard' || e === 'said'); i++) await Bun.sleep(20)
  expect(events).toContain('unheard'); expect(events).not.toContain('said')
  v.websocket.message(ws, JSON.stringify({ t: 'bye' })); v.websocket.close(ws)
})
