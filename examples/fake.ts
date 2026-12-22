// Demo with no keys: a fake voice that makes a real playable tone, and a scripted model. bun examples/fake.ts
import { voiceServer } from '../src/server'
import type { Voice } from '../src/types'
function wav(ms: number) {
  const rate = 16000, n = Math.round(rate * ms / 1000), b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer)
  const s = (o: number, t: string) => [...t].forEach((c, i) => b[o + i] = c.charCodeAt(0))
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 20) * 6000, true)
  return b
}
const voice: Voice = { speak: async () => ({ bytes: wav(1500), mime: 'audio/wav' }) }
const llm = async () => ({ text: '', toolCalls: [{ name: 'say', args: { text: 'Слышу тебя.' } }] })
const v = voiceServer({ voice, mind: { llm: llm as any } })
const server = Bun.serve({
  port: Number(process.env.PORT) || 4100, websocket: v.websocket,
  async fetch(req, srv) {
    const r = await v.handle(req, srv); if (r === 'upgraded') return undefined as any
    return r ?? new Response(`<!doctype html><meta charset=utf-8><body style="background:#0e0e11;color:#eee"><voice-agent debug></voice-agent><script type=module src=voice-agent.js></script>`, { headers: { 'Content-Type': 'text/html' } })
  },
})
console.log('fake demo on http://127.0.0.1:' + server.port)
