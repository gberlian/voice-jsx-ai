<!-- Built by Apetown from a source with live quotes; edit the source, not this file. -->

# How voice-jsx-ai works

| # | What happens | Where |
|---|---|---|
| 1 | The page sends the microphone as 16-bit PCM over one socket | `src/element.tsx` |
| 2 | Fish Audio turns it into a growing draft of the phrase, then a final | `src/fish.ts` |
| 3 | Every new word wakes the loop: one jsx-ai call sees the whole moment | `src/mind.tsx` |
| 4 | The model answers with tools: prepare a line, say it, drop it, stop, remember, think, wait, or a tool of the host | `src/mind.tsx` |
| 5 | A prepared line gets its voice at once and is played when the model says so or after the silence it set | `src/mind.tsx`, `src/fish.ts` |
| 6 | The page plays the line, reports its end, and shows the cloud of lines and every model call | `src/element.tsx` |

## What the host configures

> **not found:** `@voice-jsx-ai/src/mind.tsx#MindOptions` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## The rules the model gets

> **not found:** `@voice-jsx-ai/src/mind.tsx#RULES` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

Added when the host gives tools:

> **not found:** `@voice-jsx-ai/src/mind.tsx#TOOL_RULES` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## The tools it acts with

> **not found:** `@voice-jsx-ai/src/mind.tsx#Tools` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Hearing

> **not found:** `@voice-jsx-ai/src/mind.tsx#hear` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## One call

> **not found:** `@voice-jsx-ai/src/mind.tsx#think` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## The moment as the model sees it

> **not found:** `@voice-jsx-ai/src/mind.tsx#scene` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Carrying out its tool calls

> **not found:** `@voice-jsx-ai/src/mind.tsx#act` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Preparing and speaking a line

> **not found:** `@voice-jsx-ai/src/mind.tsx#prepare` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## A line that speaks by itself

> **not found:** `@voice-jsx-ai/src/mind.tsx#release` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

> **not found:** `@voice-jsx-ai/src/mind.tsx#due` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Tools of the host

> voice-jsx-ai/src/types.ts · L45-L51
>
> ```typescript
> export type Turn = { who: 'person' | 'agent'; text: string; at: number }
>
> export type MindEvent =
>   | { type: 'heard'; text: string; final: boolean }
>   | { type: 'thinking' }
>   | { type: 'call'; ms: number; input: number; output: number; scene: string; calls: { name: string; args: any }[]; text: string }
>   | { type: 'system'; text: string }
> ```

> **not found:** `@voice-jsx-ai/src/mind.tsx#use` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

The included weather tool:

> voice-jsx-ai/src/tools.ts · L10-L28
>
> ```typescript
> /** Weather now and for three days in a named place, from Open-Meteo (no key). */
> export const weather = (): Tool => ({
>   name: 'weather',
>   description: 'Weather now and for the next three days in a city or place.',
>   params: { place: { type: 'string', description: 'City or place name, in any language', required: true } },
>   async run(a, signal) {
>     const place = String(a.place ?? '').trim()
>     if (!place) return 'No place was named.'
>     const found = (await json('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(place), signal)).results?.[0]
>     if (!found) return 'No place called “' + place + '” was found.'
>     const w = await json('https://api.open-meteo.com/v1/forecast?latitude=' + found.latitude + '&longitude=' + found.longitude
>       + '&current=temperature_2m,apparent_temperature,wind_speed_10m,weather_code&daily=temperature_2m_min,temperature_2m_max,precipitation_probability_max,weather_code&timezone=auto&forecast_days=3', signal)
>     const c = w.current, d = w.daily
>     const days = (d?.time ?? []).map((day: string, i: number) => day + ': ' + Math.round(d.temperature_2m_min[i]) + ' to ' + Math.round(d.temperature_2m_max[i]) + ' °C, '
>       + (SKY[d.weather_code[i]] ?? 'code ' + d.weather_code[i]) + ', precipitation chance ' + (d.precipitation_probability_max[i] ?? 0) + '%')
>     return [found.name + (found.country ? ', ' + found.country : '') + ' now: ' + Math.round(c.temperature_2m) + ' °C (feels like ' + Math.round(c.apparent_temperature) + '), '
>       + (SKY[c.weather_code] ?? 'code ' + c.weather_code) + ', wind ' + Math.round(c.wind_speed_10m) + ' km/h.', ...days].join('\n')
>   },
> })
> ```

## Memory

| Memory | Kept as | Code |
|---|---|---|
| Long-term | one Markdown file per person, written by `remember`, condensed over 3000 characters | below, `src/memory.ts` |
| Short-term | the newest turns word for word, older ones folded into a summary | below |

> **not found:** `@voice-jsx-ai/src/mind.tsx#condense` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## When the next call comes

> **not found:** `@voice-jsx-ai/src/mind.tsx#round` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Server and socket

| Page sends | Server sends |
|---|---|
| `hello`, `mic`, audio frames, `draft`, `final`, `played` | `ready`, `say` (text and audio), `stop`, `mind` (every event of the loop) |

> voice-jsx-ai/src/server.ts · L29-L81
>
> ```typescript
> let script: Promise<string> | undefined
> /** The voice-agent element as one browser script. */
> export const elementScript = () => script ??= Bun.build({ entrypoints: [join(import.meta.dir, 'element.tsx')], target: 'browser', minify: true })
>   .then(out => out.outputs[0]!.text())
>
> /** A Bun websocket handler for conversations, and the request handler for the socket and the element script. */
> export function voiceServer(o: VoiceServerOptions) {
>   let conversations = 0
>   const sessions = new Map<string, Session>()
>   return {
>     /** Answers .../voice (the socket) and .../voice-agent.js; null for any other request. */
>     async handle(req: Request, server: { upgrade(req: Request, o?: any): boolean }): Promise<Response | 'upgraded' | null> {
>       const path = new URL(req.url).pathname
>       if (path.endsWith('/voice-agent.js')) return new Response(await elementScript(), { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' } })
>       if (!path.endsWith('/voice')) return null
>       return server.upgrade(req, { data: {} }) ? 'upgraded' : new Response('Expected a WebSocket', { status: 426 })
>     },
>     websocket: {
>       open(_ws: any) {},
>       message(ws: any, raw: string | Uint8Array) {
>         const s: Session | undefined = ws.data.s
>         if (typeof raw !== 'string') { s?.ear?.audio(raw); return }
>         let m: any
>         try { m = JSON.parse(raw) } catch { return }
>         if (m.t === 'hello' && !s) {
>           const user = String(m.user ?? 'guest')
>           const old = typeof m.resume === 'string' ? sessions.get(m.resume) : undefined
>           // A conversation is resumed only by the person it belongs to.
>           if (old && old.user === user) {
>             clearTimeout(old.timer); old.timer = undefined
>             const prev = old.ws; old.ws = ws; ws.data.s = old
>             if (prev && prev !== ws) { prev.data.s = undefined; try { prev.close() } catch {} }
>             ws.send(JSON.stringify({ t: 'ready', ears: o.ear ? 'audio' : 'text', session: m.resume, resumed: true }))
>             return
>           }
>           const id = crypto.randomUUID()
>           const send = (x: object) => { try { sess.ws?.send(JSON.stringify(x)) } catch {} }
>           let playing: { id: number; end(r: 'done' | 'cut' | 'failed'): void; cut: boolean } | undefined
>           const mouth: Mouth = {
>             play: (line, audio) => new Promise(end => {
>               playing = { id: line.id, end, cut: false }
>               send({ t: 'say', id: line.id, text: line.text, mime: audio.mime, audio: Buffer.from(audio.bytes).toString('base64') })
>             }),
>             playStream: (line, stream) => new Promise(end => {
>               const p = playing = { id: line.id, end, cut: false }
>               void (async () => {
>                 try {
>                   send({ t: 'say', id: line.id, text: line.text, mime: await stream.mime, stream: true })
>                   for await (const c of stream.chunks()) { if (p.cut) return; send({ t: 'chunk', id: line.id, data: Buffer.from(c).toString('base64') }) }
>                   send({ t: 'end', id: line.id })
>                 } catch (e: any) {
>                   send({ t: 'end', id: line.id, error: String(e?.message ?? e) })
>                   if (playing === p && !p.cut) { playing = undefined; end('cut') }
> ```

## Fish Audio

> voice-jsx-ai/src/fish.ts · L17-L30
>
> ```typescript
> export function fishVoice(o: Common & { model?: string; voice?: string; speed?: number; language?: string } = {}): Voice {
>   const ask = async (text: string, signal?: AbortSignal) => {
>     const voice = o.voice ?? process.env.FISH_VOICE_ID
>     const res = await (o.fetch ?? fetch)(base(o) + '/v1/tts', {
>       method: 'POST', signal,
>       headers: { Authorization: 'Bearer ' + key(o), 'Content-Type': 'application/json', model: o.model ?? process.env.FISH_TTS_MODEL ?? 's2.1-pro-free' },
>       body: JSON.stringify({ text, format: 'mp3', ...(voice ? { reference_id: voice } : {}), ...(o.speed ? { prosody: { speed: o.speed, volume: 0 } } : {}), ...(o.language ? { language: o.language } : {}) }),
>     })
>     if (!res.ok) throw new FishError(res.status, 'Fish Audio speech: ' + res.status + ' ' + (await res.text()).slice(0, 200))
>     return res
>   }
>   return {
>     async speak(text, signal) { return { bytes: new Uint8Array(await (await ask(text, signal)).arrayBuffer()), mime: 'audio/mpeg' } },
>     /** The answer is read as it arrives, so the first chunk can be played before the rest is made. */
> ```

> voice-jsx-ai/src/fish.ts · L46-L76
>
> ```typescript
>     method: 'POST', body: form,
>     headers: { Authorization: 'Bearer ' + key(o), model: o.model ?? process.env.FISH_ASR_MODEL ?? 'transcribe-2-pro' },
>   })
>   if (!res.ok) throw new FishError(res.status, 'Fish Audio recognition: ' + res.status + ' ' + (await res.text()).slice(0, 200))
>   return strip(((await res.json()) as { text?: string }).text)
> }
>
> /** Live recognition: PCM in, drafts of the unfinished phrase and sealed phrases out. */
> export function fishEar(o: Common & { model?: string; language?: string } = {}): Ear {
>   return {
>     open({ rate, on }) {
>       const ws = new WebSocket(base(o).replace(/^http/, 'ws') + '/v1/asr/realtime', { headers: { Authorization: 'Bearer ' + key(o), model: o.model ?? process.env.FISH_STREAM_MODEL ?? 'transcribe-stream-2' } } as any)
>       ws.binaryType = 'arraybuffer'
>       let ready = false, closed = false
>       const waiting: Uint8Array[] = []
>       const send = (m: object) => { try { ws.send(encode(m)) } catch {} }
>       ws.onopen = () => send({
>         type: 'config', audio: { format: 'pcm_s16le', sample_rate: rate, channels: 1 },
>         ...(o.language ? { language_hints: [o.language] } : {}),
>         turn_detection: { mode: 'auto', eager: true },
>         results: { drafts: true, diarize: false, primary_speaker: false, tag_audio_events: false },
>       })
>       ws.onmessage = e => {
>         let m: any
>         try { m = decode(new Uint8Array(e.data as ArrayBuffer)) } catch { return }
>         if (m.type === 'session_started') { ready = true; for (const pcm of waiting) send({ type: 'audio', data: pcm }); waiting.length = 0 }
>         else if (m.type === 'speech_start' || m.type === 'turn_resumed') on({ type: 'speech' })
>         else if (m.type === 'draft' || m.type === 'eager_end_of_turn') on({ type: 'draft', text: strip(m.text) })
>         else if (m.type === 'committed') on({ type: 'final', text: strip(m.text) })
>       }
>       ws.onerror = () => {}
> ```

## The demo

> voice-jsx-ai/examples/server.ts
>
> ```typescript
> // A page with the voice-agent element and the server behind it.
> //   FISH_API_KEY=... ANTHROPIC_API_KEY=... bun examples/server.ts
> // VOICE_EAR=browser: the page recognizes speech itself (Chrome) instead of Fish Audio live recognition.
> // VOICE_LANGUAGE=ru-RU: the language of the conversation, for recognition.
> import { fileMemory } from '../src/index'
> import { fishEar, fishVoice } from '../src/fish'
> import { voiceServer } from '../src/server'
> import { weather } from '../src/tools'
>
> const voice = voiceServer({
>   voice: fishVoice(),
>   ear: process.env.VOICE_EAR === 'browser' ? undefined : fishEar({ language: process.env.VOICE_LANGUAGE?.split('-')[0] }),
>   memory: fileMemory(process.env.VOICE_MEMORY ?? '.voice-memory'),
>   instructions: process.env.VOICE_INSTRUCTIONS,
>   tools: [weather()],
>   call: { model: process.env.JSX_AI_MODEL ?? 'claude-haiku-5-5' },
> })
>
> const page = `<!doctype html>
> <html lang='en'>
> <meta charset='utf-8'>
> <meta name='viewport' content='width=device-width,initial-scale=1'>
> <title>voice-jsx-ai</title>
> <style>html{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0e11;color:#e8e8ea}</style>
> <voice-agent debug${process.env.VOICE_LANGUAGE ? ` lang='${process.env.VOICE_LANGUAGE}'` : ''}></voice-agent>
> <script type='module' src='voice-agent.js'></script>
> </html>`
>
> const server = Bun.serve({
>   port: Number(process.env.PORT) || 4000,
>   websocket: voice.websocket,
>   async fetch(req, srv) {
>     const r = await voice.handle(req, srv)
>     if (r === 'upgraded') return undefined as any
>     return r ?? new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
>   },
> })
> console.log('voice-jsx-ai demo on http://127.0.0.1:' + server.port)
> ```
