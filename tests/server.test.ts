import { expect, test } from 'bun:test'
import type { Model } from '../src/mind'
import { voiceServer } from '../src/server'

test('over the socket a heard phrase is answered with a spoken line, and the element script is served', async () => {
  let n = 0
  const llm: Model = async () => ({ text: '', toolCalls: ++n === 2 ? [{ name: 'say', args: { text: 'Привет!' } }] : [{ name: 'wait', args: { seconds: n === 1 ? 0.3 : 60 } }] })
  const v = voiceServer({ voice: { speak: async () => ({ bytes: new Uint8Array([1, 2]), mime: 'audio/mpeg' }) }, mind: { llm } })
  const server = Bun.serve({
    port: 0, websocket: v.websocket,
    async fetch(req, srv) { const r = await v.handle(req, srv); return r === 'upgraded' ? (undefined as any) : r ?? new Response('', { status: 404 }) },
  })
  try {
    const got: any[] = []
    const ws = new WebSocket('ws://127.0.0.1:' + server.port + '/voice')
    ws.onmessage = e => got.push(JSON.parse(String(e.data)))
    const until = async (ok: (m: any) => boolean) => {
      for (let i = 0; i < 250; i++) { const m = got.find(ok); if (m) return m; await Bun.sleep(20) }
      throw new Error('nothing came: ' + JSON.stringify(got).slice(0, 400))
    }
    await new Promise(r => { ws.onopen = r })
    ws.send(JSON.stringify({ t: 'hello', user: 'test' }))
    expect((await until(m => m.t === 'ready')).ears).toBe('text')
    ws.send(JSON.stringify({ t: 'final', text: 'Привет' }))
    const say = await until(m => m.t === 'say')
    expect(say.text).toBe('Привет!')
    expect(say.audio).toBe(Buffer.from([1, 2]).toString('base64'))
    ws.send(JSON.stringify({ t: 'played', id: say.id, done: true }))
    await until(m => m.t === 'mind' && m.e.type === 'said')
    ws.close()
    const js = await (await fetch('http://127.0.0.1:' + server.port + '/voice-agent.js')).text()
    expect(js).toContain('voice-agent')
  } finally { server.stop(true) }
})
