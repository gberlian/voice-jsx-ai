import { decode, encode } from '@msgpack/msgpack'
import type { Ear, Voice } from './types'

export class FishError extends Error { constructor(readonly status: number, message: string) { super(message) } }

/** baseUrl: Fish Audio itself, or a proxy to a subscription (apiKey is then the proxy's access token). */
type Common = { apiKey?: string; baseUrl?: string; fetch?: typeof fetch }
const base = (o: Common) => { const u = o.baseUrl ?? process.env.FISH_API_URL ?? 'https://api.fish.audio'; return u.endsWith('/') ? u.slice(0, -1) : u }
const key = (o: Common) => {
  const k = o.apiKey ?? process.env.FISH_API_KEY
  if (!k) throw new FishError(0, 'Fish Audio: set FISH_API_KEY')
  return k
}
const strip = (s: unknown) => String(s ?? '').replace(/<[|][^|]*[|]>/g, '').split(' ').filter(Boolean).join(' ')

/** Text to speech. s2.1-pro-free costs nothing; drama-3 is the expressive paid model. */
export function fishVoice(o: Common & { model?: string; voice?: string; speed?: number; language?: string } = {}): Voice {
  const ask = async (text: string, signal?: AbortSignal) => {
    const voice = o.voice ?? process.env.FISH_VOICE_ID
    const res = await (o.fetch ?? fetch)(base(o) + '/v1/tts', {
      method: 'POST', signal,
      headers: { Authorization: 'Bearer ' + key(o), 'Content-Type': 'application/json', model: o.model ?? process.env.FISH_TTS_MODEL ?? 's2.1-pro-free' },
      body: JSON.stringify({ text, format: 'mp3', ...(voice ? { reference_id: voice } : {}), ...(o.speed ? { prosody: { speed: o.speed, volume: 0 } } : {}), ...(o.language ? { language: o.language } : {}) }),
    })
    if (!res.ok) throw new FishError(res.status, 'Fish Audio speech: ' + res.status + ' ' + (await res.text()).slice(0, 200))
    return res
  }
  return {
    async speak(text, signal) { return { bytes: new Uint8Array(await (await ask(text, signal)).arrayBuffer()), mime: 'audio/mpeg' } },
    /** The answer is read as it arrives, so the first chunk can be played before the rest is made. */
    async stream(text, signal) {
      const res = await ask(text, signal)
      const body = res.body
      if (!body) return { mime: 'audio/mpeg', chunks: (async function* () { yield new Uint8Array(await res.arrayBuffer()) })() }
      return { mime: 'audio/mpeg', chunks: (async function* () { const r = body.getReader(); try { for (;;) { const { done, value } = await r.read(); if (done) return; if (value?.length) yield value } } finally { r.cancel().catch(() => {}) } })() }
    },
  }
}

/** Recognition of one recording. */
export async function fishTranscribe(audio: Blob, o: Common & { model?: string; language?: string } = {}) {
  const form = new FormData()
  form.append('audio', audio, 'speech')
  if (o.language) form.append('language', o.language)
  const res = await (o.fetch ?? fetch)(base(o) + '/v1/asr', {
    method: 'POST', body: form,
    headers: { Authorization: 'Bearer ' + key(o), model: o.model ?? process.env.FISH_ASR_MODEL ?? 'transcribe-2-pro' },
  })
  if (!res.ok) throw new FishError(res.status, 'Fish Audio recognition: ' + res.status + ' ' + (await res.text()).slice(0, 200))
  return strip(((await res.json()) as { text?: string }).text)
}

/** Live recognition: PCM in, drafts of the unfinished phrase and sealed phrases out. */
export function fishEar(o: Common & { model?: string; language?: string } = {}): Ear {
  return {
    open({ rate, on }) {
      const ws = new WebSocket(base(o).replace(/^http/, 'ws') + '/v1/asr/realtime', { headers: { Authorization: 'Bearer ' + key(o), model: o.model ?? process.env.FISH_STREAM_MODEL ?? 'transcribe-stream-2' } } as any)
      ws.binaryType = 'arraybuffer'
      let ready = false, closed = false
      const waiting: Uint8Array[] = []
      const send = (m: object) => { try { ws.send(encode(m)) } catch {} }
      ws.onopen = () => send({
        type: 'config', audio: { format: 'pcm_s16le', sample_rate: rate, channels: 1 },
        ...(o.language ? { language_hints: [o.language] } : {}),
        turn_detection: { mode: 'auto', eager: true },
        results: { drafts: true, diarize: false, primary_speaker: false, tag_audio_events: false },
      })
      ws.onmessage = e => {
        let m: any
        try { m = decode(new Uint8Array(e.data as ArrayBuffer)) } catch { return }
        if (m.type === 'session_started') { ready = true; for (const pcm of waiting) send({ type: 'audio', data: pcm }); waiting.length = 0 }
        else if (m.type === 'speech_start' || m.type === 'turn_resumed') on({ type: 'speech' })
        else if (m.type === 'draft') on({ type: 'draft', text: strip(m.text) })
        else if (m.type === 'eager_end_of_turn') on({ type: 'end', text: strip(m.text) })
        else if (m.type === 'committed') on({ type: 'final', text: strip(m.text) })
      }
      ws.onerror = () => {}
      // 4400: the settings are not accepted. 4002: the key reached its spending limit.
      ws.onclose = e => { if (!closed) on({ type: 'closed', reason: ready ? 'Fish Audio closed the recognition session' : 'Fish Audio refused the recognition session', ...(e.code === 4400 || e.code === 4002 ? { refused: true as const } : {}) }) }
      return {
        audio(pcm) { if (ready) send({ type: 'audio', data: pcm }); else { waiting.push(pcm); if (waiting.length > 250) waiting.shift() } },
        close() { closed = true; if (ready) send({ type: 'audio_done' }); setTimeout(() => { try { ws.close() } catch {} }, 500) },
      }
    },
  }
}
