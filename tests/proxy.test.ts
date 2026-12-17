import { afterAll, expect, test } from 'bun:test'
import { fishVoice } from '../src/fish'
import { fishProxy } from '../src/proxy'

const seen: { path: string; auth: string | null; model: string | null; body: string }[] = []
const fish = Bun.serve({
  port: 0,
  websocket: {
    open(ws: any) { ws.send('started ' + ws.data.auth) },
    message(ws: any, m: any) { ws.send(m) },
  },
  async fetch(req, srv): Promise<any> {
    const url = new URL(req.url)
    const auth = req.headers.get('authorization')
    if (req.headers.get('upgrade') === 'websocket') return (srv as any).upgrade(req, { data: { auth } }) ? undefined : new Response('', { status: 400 })
    const body = await req.text()
    seen.push({ path: url.pathname + url.search, auth, model: req.headers.get('model'), body })
    return new Response('audio:' + body, { headers: { 'Content-Type': 'audio/mpeg' } })
  },
})
const proxy = fishProxy({ apiKey: 'subscription-key', tokens: ['caller-token'], upstream: 'http://127.0.0.1:' + fish.port })
const server = Bun.serve({
  port: 0,
  websocket: proxy.websocket,
  async fetch(req, srv): Promise<any> {
    const r = await proxy.handle(req, srv as any)
    return r === 'upgraded' ? undefined : r
  },
})
const at = 'http://127.0.0.1:' + server.port
afterAll(() => { server.stop(true); fish.stop(true) })

test('a request without the access token is refused and never reaches Fish', async () => {
  expect((await fetch(at + '/v1/tts', { method: 'POST', body: '{}' })).status).toBe(401)
  expect((await fetch(at + '/v1/tts', { method: 'POST', body: '{}', headers: { Authorization: 'Bearer wrong' } })).status).toBe(401)
  expect(seen.length).toBe(0)
})

test('a request with the access token reaches Fish under the subscription key', async () => {
  const audio = await fishVoice({ baseUrl: at, apiKey: 'caller-token', model: 's2.1-pro-free' }).speak('Привет')
  expect(new TextDecoder().decode(audio.bytes)).toContain('Привет')
  expect(audio.mime).toBe('audio/mpeg')
  expect(seen.at(-1)).toMatchObject({ path: '/v1/tts', auth: 'Bearer subscription-key', model: 's2.1-pro-free' })
})

test('a path outside speech and recognition is not passed on', async () => {
  const before = seen.length
  expect((await fetch(at + '/wallet/self/api-credit', { headers: { Authorization: 'Bearer caller-token' } })).status).toBe(404)
  expect((await fetch(at + '/model/abc', { method: 'DELETE', headers: { Authorization: 'Bearer caller-token' } })).status).toBe(404)
  expect(seen.length).toBe(before)
})

test('live recognition is piped both ways under the subscription key', async () => {
  const ws = new WebSocket(at.replace('http', 'ws') + '/v1/asr/realtime', { headers: { Authorization: 'Bearer caller-token' } } as any)
  const got: string[] = []
  await new Promise<void>((resolve, reject) => {
    ws.onmessage = e => { got.push(String(e.data)); if (got.length === 2) resolve() }
    ws.onerror = () => reject(new Error('socket failed'))
    ws.onopen = () => ws.send('pcm')
  })
  ws.close()
  expect(got).toEqual(['started Bearer subscription-key', 'pcm'])
})
