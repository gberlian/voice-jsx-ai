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

> voice-jsx-ai/src/mind.tsx · L10-L41
>
> ```typescript
> export type MindOptions = {
>   voice: Voice
>   mouth: Mouth
>   /** Who the agent is and what it is for. A function is read again before every model call, so its text can change mid-conversation. */
>   instructions?: string | (() => string)
>   /** Your own tools (weather, search, your API). The model calls them like its own; each result is shown to it in the following calls. */
>   tools?: Tool[]
>   /** Longest a tool may run, ms (default 15000). */
>   toolTimeout?: number
>   /** Long-term memory of this person. */
>   memory?: Memory
>   /** jsx-ai call options: model, timeouts. */
>   call?: CallOptions
>   /** The model call; tests pass a scripted one. */
>   llm?: Model
>   on?: (e: MindEvent) => void
>   now?: () => number
>   /** Turns kept word for word; older ones are folded (default 16). */
>   shortTurns?: number
>   /** Size the long-term memory is condensed to, in characters (default 3000). */
>   memoryChars?: number
>   /** Least time between two calls, ms (default 400); a function is read before every call. */
>   pace?: number | (() => number)
>   /** After a heard word, how long to wait for more words before the call, ms (default 0: at once); each new word starts the wait again. */
>   gather?: number | (() => number)
>   /** The waits between calls in silence, one after another, ms (default 800, 1500, 3000, 6000, 12000, 30000); the model's wait replaces one. */
>   backoff?: number[] | (() => number[])
>   /** With nothing heard or said for this long the loop sleeps until the next word, ms (default 600000). */
>   idle?: number
>   /** false: nothing runs by timer; call think() and release() yourself. */
>   auto?: boolean
> }
> ```

## The rules the model gets

> voice-jsx-ai/src/mind.tsx · L46-L57
>
> ```typescript
> const RULES = `You are in a live voice conversation, and you are not asked once per message. You are called again and again: while the person is still speaking, in their pauses and in silence. Every call shows the conversation, what the person is saying right now, how long ago their last word was, the lines you have prepared and whether your voice is playing.
>
> You act only through tools; call several at once when needed.
> - While the person is talking, prepare the line you would say if they stopped here. Its voice is made at once, so it starts without delay later. Replace it (drop, then prepare) only when their words have moved away from it; a line that still fits is kept, not rewritten. Prepared lines never expire by themselves: you keep them fitting or drop them.
> - You decide when to speak. No pause length is fixed: a finished question deserves an answer within half a second, a person thinking aloud deserves a few seconds of room. Either give a prepared line after_silence (it speaks by itself once they have been quiet that long, with no further call), or call say when you see that the moment has come. When their phrase is finished and a prepared line fits, say it in that same call.
> - Do not speak in the middle of their phrase unless it matters; then use say with over=true.
> - If they talk over your voice and want the turn, call stop.
> - When the person asked you to lead something (a meditation, a breathing practice, a story, an exercise), their silence means they are following you, not that you should wait for them. After each of your lines prepare the next one with after_silence set to the pause the practice needs (a few seconds; longer for a breath or a silence you announced), and keep going line after line until they speak to you or ask you to stop. If they say a few words and trail off, give them a few seconds, then go on with what you lead. Do not ask them to continue and do not fall back to waiting.
> - When there is nothing to do, call wait with the seconds after which you want to look again.
> - remember keeps a fact about the person for later conversations. think keeps one sentence of reasoning for your next call.
> A new line gets its number only after the call that prepared it: to speak at once what is not prepared yet, use say with text.
> Lines are heard, not read: plain spoken words, no lists or markup, one to three sentences, in the language the person speaks. Never prepare what you have already said or prepared.`
> ```

Added when the host gives tools:

> voice-jsx-ai/src/mind.tsx · L45
>
> ```typescript
> const TOOL_RULES = `Some of your tools bring information from outside. Their result is not part of the call that asked for it: it appears under “Results of your tools” in a following call. While one runs you may say one short line that you are checking. Answer from the result once it is there, and never guess what it will be. Do not ask again for what is running or has come.`
> ```

## The tools it acts with

> voice-jsx-ai/src/mind.tsx · L59-L84
>
> ```typescript
> const Tools = () => <>
>   <tool name='prepare' description='Write a line you may say soon. Its voice is made at once.'>
>     <param name='text' type='string' required>The line, as it will be spoken</param>
>     <param name='after_silence' type='number'>Seconds of silence after which the line speaks by itself. Leave out to decide later with say.</param>
>   </tool>
>   <tool name='say' description='Speak now: a prepared line by its number, or a new text.'>
>     <param name='line' type='number'>Number of a prepared line</param>
>     <param name='text' type='string'>A new line, when no prepared one fits</param>
>     <param name='over' type='boolean'>true to speak although the person is talking</param>
>   </tool>
>   <tool name='drop' description='Remove a prepared line that no longer fits.'>
>     <param name='line' type='number' required>Its number</param>
>   </tool>
>   <tool name='stop' description='Stop your own voice at once.'>
>     <param name='why' type='string'>Why</param>
>   </tool>
>   <tool name='remember' description='Keep a fact about the person for future conversations.'>
>     <param name='note' type='string' required>The fact, one sentence</param>
>   </tool>
>   <tool name='think' description='Keep one short sentence of your reasoning; you will see it on the next calls.'>
>     <param name='thought' type='string' required>The thought</param>
>   </tool>
>   <tool name='wait' description='Look again after this many seconds if nothing new is heard.'>
>     <param name='seconds' type='number' required>Seconds</param>
>   </tool>
> </>
> ```

## Hearing

> voice-jsx-ai/src/mind.tsx · L150-L170
>
> ```typescript
>   hear(e: EarEvent) {
>     const t = this.now()
>     if (e.type === 'closed') return this.emit({ type: 'error', text: e.reason })
>     if (e.type === 'speech') { this.heardAt = t; return this.arm() }
>     const text = e.text.trim()
>     if (!text || this.echo(text)) return
>     const same = words(text).join(' ') === words(this.open).join(' ')
>     if (e.type === 'draft') { if (same) return; this.open = text }
>     else {
>       this.open = ''; this.sealed += words(text).length
>       this.turns.push({ who: 'person', text, at: t }); this.fold()
>     }
>     // A final with the words of its draft is not new sound: the silence keeps counting.
>     if (!same) { this.version++; this.heardAt = t }
>     this.rounds = 0
>     this.emit({ type: 'heard', text, final: e.type === 'final' })
>     this.arm(); this.listen()
>   }
>
>   /** A new word: the call waits gather ms for more words, or comes at once. */
>   private listen() { if (this.busy) this.again = true; else this.wake(read(this.o.gather, 0)) }
> ```

## One call

> voice-jsx-ai/src/mind.tsx · L173-L193
>
> ```typescript
>   async think() {
>     const version = this.version, at = this.now()
>     this.lastCall = at
>     this.emit({ type: 'thinking' })
>     const scene = this.scene()
>     // The instructions changed since the last call: the new text is announced and used from this call on.
>     const system = this.system()
>     if (system !== this.shown) { this.shown = system; this.emit({ type: 'system', text: system }) }
>     const res = await this.llm(this.prompt(scene), { maxTokens: 600, timeoutMs: 12_000, ...this.o.call })
>     if (this.closed) return
>     // The person went on while the model was thinking: what it decided to say now is held.
>     const fresh = version === this.version
>     this.pause = undefined
>     const calls = res.toolCalls ?? []
>     this.emit({ type: 'call', ms: this.now() - at, input: res.usage?.inputTokens ?? 0, output: res.usage?.outputTokens ?? 0, scene, calls: calls.map(c => ({ name: c.name, args: c.args ?? {} })), text: res.text?.trim() ?? '' })
>     if (!calls.length && res.text?.trim()) this.note(res.text.trim())
>     for (const c of calls) this.act(c.name, c.args ?? {}, fresh)
>     for (const l of this.lines) if (l.state === 'ready') l.seen = version
>     this.lines = this.lines.filter(l => l.state !== 'spoken' && l.state !== 'dropped')
>     this.arm()
>   }
> ```

## The moment as the model sees it

> voice-jsx-ai/src/mind.tsx · L204-L235
>
> ```typescript
>   scene() {
>     const now = this.now(), L: string[] = []
>     L.push('Long-term memory (earlier conversations):', this.notes || '(nothing yet)', '')
>     if (this.earlier) L.push('Earlier in this conversation:', this.earlier.trim(), '')
>     L.push('Conversation:')
>     if (!this.turns.length) L.push('(nothing has been said yet)')
>     for (const t of this.turns) L.push('[' + clock(t.at - this.began) + '] ' + (t.who === 'agent' ? 'you' : 'person') + ': ' + t.text)
>     L.push('', 'Now ' + clock(now - this.began) + '.')
>     if (this.open) L.push('The person is saying (unfinished): “' + this.open + '”')
>     else if (this.turns.at(-1)?.who === 'person') L.push('The last phrase of the person is finished.')
>     L.push(Number.isFinite(this.heardAt) ? 'Their last word was ' + secs(now - this.heardAt) + ' ago.' : 'The person has not spoken yet.')
>     if (this.speaking) L.push('Your voice is playing: “' + this.speaking.text + '”')
>     else L.push(Number.isFinite(this.saidAt) ? 'Your voice is not playing. Your last line ended ' + secs(now - this.saidAt) + ' ago.' : 'You have not spoken yet.')
>     L.push('', 'Your prepared lines:')
>     const kept = this.lines.filter(l => l.state === 'ready' || l.state === 'queued')
>     if (!kept.length) L.push('(none)')
>     for (const l of kept) L.push('#' + l.id + ' “' + l.text + '” · ' + (l.state === 'queued' ? 'about to be spoken'
>       : 'prepared ' + secs(now - l.at) + ' ago · ' + (this.heard() - l.mark) + ' words heard since · '
>         + (l.after === undefined ? 'waits for your say' : 'speaks by itself after ' + l.after + ' s of silence')))
>     if (this.results.length) L.push('', 'Results of your tools:', ...this.results.map(r => '- ' + r.name + ' ' + r.args + ' · ' + (r.text === undefined ? 'still running' : 'came ' + secs(now - r.at) + ' ago: ' + r.text)))
>     if (this.thoughts.length) L.push('', 'Your recent thoughts:', ...this.thoughts.map(t => '- ' + t))
>     return L.join(NL)
>   }
>
>   prompt(scene = this.scene()) {
>     return <>
>       <system>{this.system()}</system>
>       <Tools />
>       {(this.o.tools ?? []).map(t => <tool name={t.name} description={t.description}>{Object.entries(t.params ?? {}).map(([k, p]) => <param name={k} type={p.type} {...(p.required ? { required: true } : {})}>{p.description}</param>)}</tool>)}
>       <message role='user'>{scene}</message>
>     </>
>   }
> ```

## Carrying out its tool calls

> voice-jsx-ai/src/mind.tsx · L255-L271
>
> ```typescript
>   private act(name: string, a: Record<string, any>, fresh: boolean) {
>     const ready = () => this.lines.find(l => l.id === Number(a.line) && l.state === 'ready')
>     const own = this.o.tools?.find(t => t.name === name)
>     if (own) void this.use(own, a)
>     else if (name === 'think') this.note(String(a.thought ?? ''))
>     else if (name === 'prepare') this.prepare(String(a.text ?? ''), a.after_silence == null ? undefined : Number(a.after_silence))
>     else if (name === 'say') {
>       const l = a.line != null ? ready() : this.prepare(String(a.text ?? ''))
>       if (!l) return
>       if (!fresh && !a.over) { this.again = true; return this.emit({ type: 'held', id: l.id, text: l.text }) }
>       this.say(l)
>     }
>     else if (name === 'drop') { const l = ready(); if (l) { l.state = 'dropped'; l.cancel(); this.emit({ type: 'dropped', id: l.id, text: l.text }) } }
>     else if (name === 'stop') { if (this.speaking) this.o.mouth.stop() }
>     else if (name === 'remember') void this.remember(String(a.note ?? ''))
>     else if (name === 'wait') this.pause = Math.min(60, Math.max(0.3, Number(a.seconds) || 1)) * 1000
>   }
> ```

## Preparing and speaking a line

> voice-jsx-ai/src/mind.tsx · L288-L327
>
> ```typescript
>   private prepare(text: string, after?: number) {
>     text = text.trim()
>     if (!text) return
>     const key = words(text).join(' ')
>     const same = this.lines.find(l => l.state === 'ready' && words(l.text).join(' ') === key)
>     if (same) { if (after !== undefined && Number.isFinite(after)) same.after = Math.max(0, after); return same }
>     if (key === words(this.lastSaid).join(' ')) return
>     const stop = new AbortController()
>     const line: Line = {
>       id: ++this.ids, text, at: this.now(), mark: this.heard(), seen: -1, state: 'ready',
>       after: after !== undefined && Number.isFinite(after) ? Math.max(0, after) : undefined,
>       audio: this.o.voice.speak(text, stop.signal), cancel: () => stop.abort(),
>     }
>     line.audio.catch(e => { if (line.state === 'ready') { line.state = 'dropped'; this.emit({ type: 'error', text: String(e?.message ?? e) }) } })
>     this.lines.push(line)
>     this.emit({ type: 'prepared', id: line.id, text, after: line.after })
>     return line
>   }
>
>   private say(l: Line) { l.state = 'queued'; this.queue.push(l); void this.pump() }
>
>   private async pump() {
>     if (this.speaking || this.closed) return
>     const line = this.queue.shift()
>     if (!line) return
>     line.state = 'speaking'; this.speaking = line; clearTimeout(this.fuse)
>     this.emit({ type: 'saying', id: line.id, text: line.text })
>     let end: 'done' | 'cut' | 'failed' = 'failed'
>     try { end = await this.o.mouth.play(line, await line.audio) }
>     catch (e) { this.emit({ type: 'error', text: String((e as Error)?.message ?? e) }) }
>     this.speaking = undefined; line.state = 'spoken'; this.saidAt = this.now(); this.rounds = 0
>     if (end !== 'failed') {
>       this.lastSaid = line.text
>       this.turns.push({ who: 'agent', text: line.text + (end === 'cut' ? ' … (cut off)' : ''), at: this.saidAt })
>       this.emit({ type: 'said', id: line.id, text: line.text, cut: end === 'cut' })
>       this.fold()
>     }
>     if (this.queue.length) void this.pump()
>     else { this.arm(); this.wake() }
>   }
> ```

## A line that speaks by itself

> voice-jsx-ai/src/mind.tsx · L196-L201
>
> ```typescript
>   release() {
>     const l = this.due()
>     if (!l || this.now() - this.quietSince() < l.after! * 1000) return false
>     this.say(l)
>     return true
>   }
> ```

> voice-jsx-ai/src/mind.tsx · L329-L340
>
> ```typescript
>   // The line that would speak by itself: only one that a call has seen together with every word heard so far.
>   private due() {
>     if (this.speaking || this.queue.length) return
>     return this.lines.filter(l => l.state === 'ready' && l.after !== undefined && l.seen === this.version).sort((a, b) => a.after! - b.after!)[0]
>   }
>   private arm() {
>     clearTimeout(this.fuse)
>     if (this.closed || this.o.auto === false) return
>     const l = this.due()
>     if (!l) return
>     this.fuse = setTimeout(() => { if (!this.release()) this.arm() }, Math.max(0, this.quietSince() + l.after! * 1000 - this.now()) + 5)
>   }
> ```

## Tools of the host

> voice-jsx-ai/src/types.ts · L45-L51
>
> ```typescript
> /** A tool of your own for the agent: what it is for, what it takes, and the function that runs it and returns text. */
> export type Tool = {
>   name: string
>   description: string
>   params?: Record<string, { type: 'string' | 'number' | 'boolean'; description: string; required?: boolean }>
>   run(args: Record<string, any>, signal: AbortSignal): Promise<string> | string
> }
> ```

> voice-jsx-ai/src/mind.tsx · L273-L286
>
> ```typescript
>   // A tool of the host: its result is not part of this call; the scene of the following calls shows it.
>   private async use(tool: Tool, a: Record<string, any>) {
>     const args = JSON.stringify(a), at = this.now()
>     if (this.results.some(r => r.name === tool.name && r.args === args && at - r.at < 60_000)) return
>     const r: { name: string; args: string; at: number; text?: string } = { name: tool.name, args, at }
>     this.results.push(r); if (this.results.length > 6) this.results.shift()
>     let failed = false
>     try { r.text = String((await tool.run(a, AbortSignal.timeout(this.o.toolTimeout ?? 15_000))) ?? '').trim().slice(0, 1500) || '(empty)' }
>     catch (e) { failed = true; r.text = 'failed: ' + String((e as Error)?.message ?? e) }
>     if (this.closed) return
>     r.at = this.now()
>     this.emit({ type: 'tool', name: tool.name, args: a, result: r.text, ms: r.at - at, failed })
>     this.rounds = 0; this.wake()
>   }
> ```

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

> voice-jsx-ai/src/mind.tsx · L342-L364
>
> ```typescript
>   private async remember(note: string) {
>     note = note.trim()
>     if (!note) return
>     this.notes = (this.notes ? this.notes + NL : '') + '- ' + note
>     this.emit({ type: 'remembered', note })
>     const limit = this.o.memoryChars ?? 3000
>     if (this.notes.length > limit) this.notes = await this.condense(this.notes, limit, 'what is known about the person')
>     await this.o.memory?.write(this.notes).catch(e => this.emit({ type: 'error', text: String(e?.message ?? e) }))
>   }
>
>   // Short-term memory: the newest turns stay word for word, older ones become a summary.
>   private fold() {
>     const short = this.o.shortTurns ?? 16
>     if (this.turns.length <= short) return
>     const old = this.turns.splice(0, this.turns.length - Math.ceil(short / 2))
>     this.earlier += old.map(t => (t.who === 'agent' ? 'you' : 'person') + ': ' + t.text).join(NL) + NL
>     if (this.earlier.length <= 1600 || this.folding) return
>     this.folding = true
>     const text = this.earlier
>     void this.condense(text, 800, 'the earlier part of this conversation')
>       .then(s => { this.earlier = s + NL + this.earlier.slice(text.length) })
>       .finally(() => { this.folding = false })
>   }
> ```

## When the next call comes

> voice-jsx-ai/src/mind.tsx · L376-L397
>
> ```typescript
>   /** Asks for a call: at once after a word, later in silence. */
>   wake(delay = 0) {
>     if (this.closed || this.o.auto === false) return
>     if (this.busy) { if (!delay) this.again = true; return }
>     clearTimeout(this.timer)
>     const at = Math.max(this.now() + delay, this.lastCall + read(this.o.pace, 400))
>     this.timer = setTimeout(() => void this.round(), Math.max(0, at - this.now()))
>   }
>
>   private async round() {
>     if (this.busy || this.closed) return
>     this.busy = true; this.again = false
>     try { await this.think() } catch (e) { this.emit({ type: 'error', text: String((e as Error)?.message ?? e) }) }
>     this.busy = false
>     if (this.closed) return
>     if (this.again) return this.wake(read(this.o.gather, 0))
>     // While her voice plays, the next call comes with the next word or with the end of the line.
>     if (this.speaking) return
>     if (this.now() - this.quietSince() > (this.o.idle ?? 600_000)) return
>     const silence = read(this.o.backoff, BACKOFF)
>     this.wake(this.pause ?? silence[Math.min(this.rounds++, silence.length - 1)] ?? 800)
>   }
> ```

## Server and socket

| Page sends | Server sends |
|---|---|
| `hello`, `mic`, audio frames, `draft`, `final`, `played` | `ready`, `say` (text and audio), `stop`, `mind` (every event of the loop) |

> voice-jsx-ai/src/server.ts · L29-L81
>
> ```typescript
> export function voiceServer(o: VoiceServerOptions) {
>   let conversations = 0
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
>           const send = (x: object) => { try { ws.send(JSON.stringify(x)) } catch {} }
>           let playing: { id: number; end(r: 'done' | 'cut'): void } | undefined
>           const mouth: Mouth = {
>             play: (line, audio) => new Promise(end => {
>               playing = { id: line.id, end }
>               send({ t: 'say', id: line.id, text: line.text, mime: audio.mime, audio: Buffer.from(audio.bytes).toString('base64') })
>             }),
>             stop() { if (playing) send({ t: 'stop', id: playing.id }) },
>           }
>           const conversation = { id: ++conversations, user: String(m.user ?? 'guest') }
>           const mind = new Mind({
>             instructions: o.instructions, call: o.call, tools: o.tools, memory: o.memory?.(String(m.user ?? 'guest')), ...o.mind, voice: o.voice, mouth,
>             on: e => { send({ t: 'mind', e }); o.mind?.on?.(e); try { o.on?.(e, conversation) } catch {} },
>           })
>           ws.data.s = {
>             mind,
>             played(id, end) { if (playing?.id === id) { const p = playing; playing = undefined; p.end(end) } },
>             end() { const p = playing; playing = undefined; p?.end('cut') },
>           } satisfies Session
>           send({ t: 'ready', ears: o.ear ? 'audio' : 'text' })
>           void mind.start()
>         }
>         else if (!s) return
>         else if (m.t === 'mic') { if (o.ear && !s.ear) s.ear = o.ear.open({ rate: Number(m.rate) || 16000, on: e => s.mind.hear(e) }) }
>         else if (m.t === 'draft' || m.t === 'final') s.mind.hear({ type: m.t, text: String(m.text ?? '') })
>         else if (m.t === 'played') s.played(Number(m.id), m.done ? 'done' : 'cut')
>       },
>       close(ws: any) {
>         const s: Session | undefined = ws.data.s
>         if (!s) return
>         s.ear?.close(); s.mind.close(); s.end()
>       },
>     },
>   }
> }
> ```

## Fish Audio

> voice-jsx-ai/src/fish.ts · L17-L30
>
> ```typescript
> export function fishVoice(o: Common & { model?: string; voice?: string; speed?: number; language?: string } = {}): Voice {
>   return {
>     async speak(text, signal) {
>       const voice = o.voice ?? process.env.FISH_VOICE_ID
>       const res = await (o.fetch ?? fetch)(base(o) + '/v1/tts', {
>         method: 'POST', signal,
>         headers: { Authorization: 'Bearer ' + key(o), 'Content-Type': 'application/json', model: o.model ?? process.env.FISH_TTS_MODEL ?? 's2.1-pro-free' },
>         body: JSON.stringify({ text, format: 'mp3', ...(voice ? { reference_id: voice } : {}), ...(o.speed ? { prosody: { speed: o.speed, volume: 0 } } : {}), ...(o.language ? { language: o.language } : {}) }),
>       })
>       if (!res.ok) throw new FishError(res.status, 'Fish Audio speech: ' + res.status + ' ' + (await res.text()).slice(0, 200))
>       return { bytes: new Uint8Array(await res.arrayBuffer()), mime: 'audio/mpeg' }
>     },
>   }
> }
> ```

> voice-jsx-ai/src/fish.ts · L46-L76
>
> ```typescript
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
>       ws.onclose = () => { if (!closed) on({ type: 'closed', reason: ready ? 'Fish Audio closed the recognition session' : 'Fish Audio refused the recognition session' }) }
>       return {
>         audio(pcm) { if (ready) send({ type: 'audio', data: pcm }); else { waiting.push(pcm); if (waiting.length > 250) waiting.shift() } },
>         close() { closed = true; if (ready) send({ type: 'audio_done' }); setTimeout(() => { try { ws.close() } catch {} }, 500) },
>       }
>     },
>   }
> }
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
