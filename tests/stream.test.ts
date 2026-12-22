import { expect, test } from 'bun:test'
import type { Model } from '../src/mind'
import { Mind } from '../src/mind'
import { fishVoice } from '../src/fish'
import { fakeVoice, retryVoice } from '../src/voice'
import { voiceServer } from '../src/server'

const collect = async (it: AsyncIterable<Uint8Array>) => { const o: Uint8Array[] = []; for await (const c of it) o.push(c); return o }

test('streaming: Fish gives the first chunk before the rest has arrived', async () => {
  let release!: () => void
  const gate = new Promise<void>(r => { release = r })
  const body = new ReadableStream<Uint8Array>({ async start(c) { c.enqueue(new Uint8Array([1])); await gate; c.enqueue(new Uint8Array([2])); c.close() } })
  const v = fishVoice({ apiKey: 'k', fetch: (async () => new Response(body)) as any })
  const s = await v.stream!('привет')
  const it = s.chunks[Symbol.asyncIterator]()
  expect((await it.next()).value).toEqual(new Uint8Array([1]))
  release()
  expect((await it.next()).value).toEqual(new Uint8Array([2]))
})

test('streaming: a failure before the first chunk is retried, one after it is never repeated', async () => {
  const early = fakeVoice({ fail: 1 })
  const a = retryVoice(early, { delay: 1 })
  expect((await collect((await a.stream!('abc')).chunks)).length).toBe(4)
  expect(early.calls.length).toBe(2)
  const late = fakeVoice({ cutAfter: 2 })
  const b = retryVoice(late, { delay: 1 })
  const got: Uint8Array[] = []
  await expect((async () => { for await (const c of (await b.stream!('abcdef')).chunks) got.push(c) })()).rejects.toThrow()
  expect(got.length).toBe(2)
  expect(late.calls.length).toBe(1)
})

test('streaming: the mouth starts on the first chunk, long before the whole audio exists', async () => {
  let n = 0, t0 = 0, first = 0
  const llm: Model = async () => ({ text: '', toolCalls: ++n === 1 ? [{ name: 'say', args: { text: 'Привет, друг.' } }] : [{ name: 'wait', args: { seconds: 60 } }] })
  const mind = new Mind({
    llm, voice: fakeVoice({ ms: 600, first: 40 }),
    mouth: { play: async () => 'done', playStream: async (_l, s) => { for await (const _ of s.chunks()) { first ||= performance.now() - t0; break } return 'done' }, stop() {} },
  })
  void mind.start(); await Bun.sleep(30)
  t0 = performance.now(); mind.hear({ type: 'final', text: 'Привет' })
  for (let i = 0; i < 100 && !first; i++) await Bun.sleep(10)
  mind.close()
  expect(first).toBeGreaterThan(0)
  expect(first).toBeLessThan(400)
})

async function serve(voice = fakeVoice({ ms: 90, chunks: 3 })) {
  let n = 0
  const llm: Model = async () => ({ text: '', toolCalls: ++n === 1 ? [{ name: 'wait', args: { seconds: 60 } }] : n === 2 ? [{ name: 'say', args: { text: 'Привет!' } }] : [{ name: 'wait', args: { seconds: 60 } }] })
  const v = voiceServer({ voice, mind: { llm } })
  const server = Bun.serve({ port: 0, websocket: v.websocket, async fetch(req, srv) { const r = await v.handle(req, srv); return r === 'upgraded' ? (undefined as any) : r ?? new Response('', { status: 404 }) } })
  const client = async (hello: object) => {
    const got: any[] = []
    const ws = new WebSocket('ws://127.0.0.1:' + server.port + '/voice')
    ws.onmessage = e => got.push(JSON.parse(String(e.data)))
    await new Promise(r => { ws.onopen = r })
    ws.send(JSON.stringify({ t: 'hello', ...hello }))
    const until = async (ok: (m: any) => boolean) => { for (let i = 0; i < 250; i++) { const m = got.find(ok); if (m) return m; await Bun.sleep(20) } throw new Error('nothing came: ' + JSON.stringify(got).slice(0, 300)) }
    return { ws, got, until }
  }
  return { server, client }
}

test('streaming over the socket: a line arrives as chunks and an end', async () => {
  const { server, client } = await serve()
  try {
    const c = await client({ user: 'a' })
    await c.until(m => m.t === 'ready')
    c.ws.send(JSON.stringify({ t: 'final', text: 'Привет' }))
    const say = await c.until(m => m.t === 'say')
    expect(say.stream).toBe(true)
    await c.until(m => m.t === 'end')
    expect(c.got.filter(m => m.t === 'chunk').length).toBe(3)
    expect(c.got.findIndex(m => m.t === 'chunk')).toBeGreaterThan(c.got.indexOf(say))
    c.ws.close()
  } finally { server.stop(true) }
})

test('reconnect: the same person resumes the conversation within 60 s, another person gets a new one', async () => {
  const { server, client } = await serve(fakeVoice({ ms: 5, chunks: 1 }))
  try {
    const a = await client({ user: 'anna' })
    const ready = await a.until(m => m.t === 'ready')
    a.ws.close(); await Bun.sleep(50)
    const b = await client({ user: 'anna', resume: ready.session })
    const back = await b.until(m => m.t === 'ready')
    expect(back.resumed).toBe(true); expect(back.session).toBe(ready.session)
    b.ws.send(JSON.stringify({ t: 'final', text: 'Привет' }))
    await b.until(m => m.t === 'say')
    b.ws.close(); await Bun.sleep(50)
    const x = await client({ user: 'boris', resume: ready.session })
    const other = await x.until(m => m.t === 'ready')
    expect(other.resumed).toBeUndefined(); expect(other.session).not.toBe(ready.session)
    x.ws.close()
  } finally { server.stop(true) }
})
