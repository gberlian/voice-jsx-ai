import { expect, test } from 'bun:test'
import { steadyEar } from '../src/ear'
import { fishEar } from '../src/fish'
import type { EarEvent } from '../src/types'

const frame = (amp: number) => new Uint8Array(Int16Array.from({ length: 640 }, (_, i) => i % 2 ? amp : -amp).buffer)
const LOUD = frame(5000), QUIET = frame(20)
function rig(onOpen?: (on: (e: EarEvent) => void) => void) {
  const opened: { on(e: EarEvent): void; got: Uint8Array[]; closed: boolean }[] = [], events: EarEvent[] = []
  const s = steadyEar({ open: ({ on }) => {
    const x = { on, got: [] as Uint8Array[], closed: false }
    opened.push(x); onOpen?.(on)
    return { audio: p => { x.got.push(p) }, close: () => { x.closed = true } }
  } }).open({ rate: 16000, on: e => events.push(e) })
  const send = (p: Uint8Array, n: number) => { for (let i = 0; i < n; i++) s.audio(p) }
  return { s, opened, events, send }
}

test('after a drop the new session hears the unfinished phrase from its start', () => {
  const { s, opened, events, send } = rig()
  send(LOUD, 10); opened[0]!.on({ type: 'final', text: 'Первая фраза.' })
  send(LOUD, 20); opened[0]!.on({ type: 'draft', text: 'Вторая' })
  opened[0]!.on({ type: 'closed', reason: 'dropped' })
  expect(opened.length).toBe(1)
  send(LOUD, 5)
  expect(opened.length).toBe(2)
  expect(opened[1]!.got.length).toBe(25)
  opened[0]!.on({ type: 'final', text: 'late' }); opened[1]!.on({ type: 'final', text: 'Вторая фраза.' })
  expect(events.map(e => 'text' in e ? e.text : e.type)).toEqual(['Первая фраза.', 'Вторая', 'Вторая фраза.'])
  s.close(); expect(opened[1]!.closed).toBe(true)
})

test('a session that takes 5 s of voice without an answer is replaced, a quiet one is not', () => {
  const { s, opened, send } = rig()
  send(QUIET, 1500); expect(opened.length).toBe(1)
  send(LOUD, 100); expect(opened.length).toBe(1)
  send(LOUD, 30); expect(opened.length).toBe(2)
  expect(opened[0]!.closed).toBe(true)
  s.close()
})

test('voice that keeps being answered never opens a new session', () => {
  const { s, opened, send } = rig()
  for (let i = 0; i < 10; i++) { send(LOUD, 25); opened[0]!.on({ type: 'draft', text: 'слово '.repeat(i + 1) }) }
  expect(opened.length).toBe(1)
  s.close()
})

test('a refusal is reported once and not tried again', () => {
  const { s, opened, events, send } = rig()
  opened[0]!.on({ type: 'closed', reason: 'limit', refused: true })
  send(LOUD, 200)
  expect(opened.length).toBe(1)
  expect(events.length).toBe(1)
  s.close()
})

test('repeated failures wait longer each time and are reported once', async () => {
  const { s, opened, events } = rig(on => on({ type: 'closed', reason: 'down' }))
  const end = Date.now() + 1200
  while (Date.now() < end) { s.audio(QUIET); await Bun.sleep(10) }
  expect(opened.length).toBe(3)
  expect(events.length).toBe(1)
  s.close()
})

test('Fish: invalid settings and a spent limit are refusals, a restart is not', async () => {
  for (const [code, refused] of [[4400, true], [4002, true], [1012, undefined]] as const) {
    const srv = Bun.serve({ port: 0, fetch: (r, x) => x.upgrade(r) ? undefined : new Response('', { status: 400 }), websocket: { open(ws) { ws.close(code, 'x') }, message() {} } })
    try {
      const e = await new Promise<EarEvent>(r => fishEar({ baseUrl: 'http://127.0.0.1:' + srv.port, apiKey: 'x' }).open({ rate: 16000, on: r }))
      expect(e.type === 'closed' && e.refused).toBe(refused as any)
    } finally { srv.stop(true) }
  }
})
