/** @jsxImportSource tradjs/client */
import { render } from 'tradjs/client'

const WORKLET = `class Pcm16 extends AudioWorkletProcessor{constructor(){super();this.size=Math.round(sampleRate/25);this.buf=new Int16Array(this.size);this.n=0}process(i){const ch=(i[0]||[])[0]||[];for(let k=0;k<ch.length;k++){const s=Math.max(-1,Math.min(1,ch[k]));this.buf[this.n++]=s<0?s*0x8000:s*0x7fff;if(this.n===this.size){this.port.postMessage(this.buf.buffer,[this.buf.buffer]);this.buf=new Int16Array(this.size);this.n=0}}return true}}registerProcessor('pcm16',Pcm16)`
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='
const CSS = `
:host{display:inline-block;font:15px/1.45 system-ui,sans-serif}
.box{display:flex;flex-direction:column;align-items:center;gap:12px;width:min(720px,94vw)}
button.tap{width:auto;height:auto;border-radius:10px;padding:8px 14px;font:inherit}
button.tap::after{display:none}
button{width:84px;height:84px;border-radius:50%;border:0;cursor:pointer;position:relative;background:color-mix(in srgb,currentColor 12%,transparent);transition:background .2s}
button::after{content:'';position:absolute;inset:27px;border-radius:50%;background:currentColor;opacity:.45;transition:all .2s}
.thinking button::after{animation:pulse 1s infinite}
.listening button::after{background:#22c55e;opacity:1}
.speaking button::after{background:#3b82f6;opacity:1;inset:18px}
@keyframes pulse{50%{opacity:.15}}
p{margin:0;text-align:center}
.heard{opacity:.6}
.error{color:#ef4444}
.cloud{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;width:100%}
.cloud span{padding:8px 14px;border-radius:18px;font-size:13px;max-width:100%;background:color-mix(in srgb,currentColor 10%,transparent)}
.cloud small{display:block;font-size:11px;opacity:.6}
.cloud .thought{background:none;border:1px dashed color-mix(in srgb,currentColor 30%,transparent);font-style:italic;opacity:.75}
.cloud .speaking{outline:2px solid #3b82f6}
.cloud .said,.cloud .cut{opacity:.55}
.cloud .dropped{opacity:.35;text-decoration:line-through}
ol{list-style:none;margin:0;padding:0;width:100%;display:grid;gap:4px}
li{border-radius:10px;font-size:12px;background:color-mix(in srgb,currentColor 6%,transparent)}
li div{padding:6px 10px;cursor:pointer}
li small{float:right;opacity:.6}
pre{margin:0;padding:8px 10px;white-space:pre-wrap;word-break:break-word;font:11px/1.45 ui-monospace,monospace;max-height:50vh;overflow:auto;border-top:1px solid color-mix(in srgb,currentColor 12%,transparent)}
`

type Item = { kind: 'line' | 'thought'; id: number; text: string; after?: number; state: string }
type Call = { n: number; at: string; ms: number; input: number; output: number; scene: string; calls: { name: string; args: any }[]; text: string }
type View = { state: 'off' | 'thinking' | 'listening' | 'speaking'; heard: string; said: string; error: string; items: Item[]; calls: Call[]; system: string; open: number }
const OFF: View = { state: 'off', heard: '', said: '', error: '', items: [], calls: [], system: '', open: 0 }
const LABEL: Record<string, string> = { ready: 'prepared', speaking: 'speaking', said: 'said', cut: 'cut off', dropped: 'dropped' }
const NL = String.fromCharCode(10)

/**
 * <voice-agent src='wss://host/voice' debug lang='ru-RU' user='id'>
 * One button: the conversation starts and stops. debug shows the lines the agent has prepared and its last thought.
 * Every event of the agent is dispatched as a voice event with the event in detail.
 * write(text) sends a written phrase (a conversation starts without the microphone when none runs); talk() turns speech on.
 */
export class VoiceAgent extends HTMLElement {
  private box = document.createElement('div')
  private v: View = OFF
  private ws?: WebSocket
  private ctx?: AudioContext
  private stream?: MediaStream
  private rec?: any
  private player = new Audio()
  private playing = 0
  private count = 0
  private mic?: Promise<MediaStream>
  private out?: AudioContext
  private gain?: GainNode
  private duck?: ReturnType<typeof setTimeout>
  private fader?: ReturnType<typeof setInterval>
  private typed: string[] = []
  private textOnly = false
  private ears?: string
  private session?: string
  private tries = 0
  private lost = 0
  private retrying?: ReturnType<typeof setTimeout>
  private pending: object[] = []
  private feed?: { append(b: Uint8Array): unknown; end(error?: string): void }

  connectedCallback() {
    if (this.shadowRoot) return
    const style = document.createElement('style')
    style.textContent = CSS
    this.attachShadow({ mode: 'open' }).append(style, this.box)
    this.paint()
  }
  disconnectedCallback() { this.stop() }

  private set(p: Partial<View>) { this.v = { ...this.v, ...p }; this.paint() }
  private send(m: any) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); else if (m.t === 'played' && this.session) this.pending.push(m) }
  private micFailure(error: string) {
    const rec = this.rec; this.rec = undefined
    try { rec?.stop() } catch {}
    this.release()
    if (!this.ws) return
    this.textOnly = true
    this.set({ error, state: this.playing ? 'speaking' : 'listening' })
  }
  private fail(error: string) { this.v = { ...this.v, error }; this.stop() }

  private paint() {
    const v = this.v
    render(
      <div className={'box ' + v.state}>
        <button aria-label={v.state === 'off' ? 'Start talking' : 'Stop'} onClick={() => (this.v.state === 'off' || this.textOnly ? this.talk() : this.stop())} />
        {v.error ? <p className='error'>{v.error}</p> : null}
        {this.blocked ? <button className='tap' onClick={() => { this.retrySound() }}>Sound is blocked: tap to turn it on</button> : null}
        {v.said ? <p className='said'>{v.said}</p> : null}
        {v.heard ? <p className='heard'>{v.heard}</p> : null}
        {this.hasAttribute('debug') && v.items.length ? <div className='cloud'>
          {v.items.map(i => <span className={i.kind + ' ' + i.state}>{i.text}{i.kind === 'line' ? <small>{LABEL[i.state] + (i.state === 'ready' && i.after !== undefined ? ' · ' + i.after + ' s' : '')}</small> : null}</span>)}
        </div> : null}
        {this.hasAttribute('debug') && v.calls.length ? <ol>
          {v.system ? <li><div onClick={() => this.set({ open: this.v.open === -1 ? 0 : -1 })}><b>rules</b></div>{v.open === -1 ? <pre>{v.system}</pre> : null}</li> : null}
          {v.calls.map(c => <li><div onClick={() => this.set({ open: this.v.open === c.n ? 0 : c.n })}><small>{c.input + ' → ' + c.output}</small><b>{c.at}</b>{' · ' + (c.ms / 1000).toFixed(1) + ' s · ' + (c.calls.map(x => x.name).join(', ') || 'no action')}</div>{v.open === c.n ? <pre>{c.scene + NL + NL + '→ ' + c.calls.map(x => x.name + ' ' + JSON.stringify(x.args)).join(NL + '→ ') + (c.text ? NL + c.text : '')}</pre> : null}</li>)}
        </ol> : null}
      </div>, this.box)
  }

  start() {
    if (this.ws) return
    this.set({ ...OFF, state: 'thinking' })
    // Playback is unlocked by the click that starts the conversation.
    this.player.src = SILENCE
    this.player.play().catch(() => {})
    this.output()
    if (!this.textOnly) this.askMic()
    this.session = undefined; this.tries = this.lost = 0
    this.open()
  }

  // A dropped socket is opened again by itself for 60 s; the server keeps the conversation for the same person.
  private lose() {
    if (!this.session) return this.fail(this.v.error || 'The connection was lost')
    this.lost ||= Date.now()
    if (Date.now() - this.lost > 60_000) return this.fail('The connection was lost')
    const ws = this.ws
    this.feed?.end('The connection was lost'); this.feed = undefined
    clearTimeout(this.retrying)
    this.retrying = setTimeout(() => { if (this.ws === ws) this.open() }, Math.min(5000, 400 * 2 ** this.tries++))
  }

  private open() {
    const src = this.getAttribute('src') || new URL('voice', import.meta.url).href
    const ws = this.ws = new WebSocket(src.replace(/^http/, 'ws'))
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => this.send({ t: 'hello', user: this.user(), resume: this.session })
    ws.onmessage = e => { if (typeof e.data === 'string') this.got(JSON.parse(e.data)) }
    ws.onclose = () => { if (this.ws === ws) this.lose() }
  }

  /** A written phrase goes into the conversation as heard words; with none running, one starts without the microphone. */
  write(text: string) {
    const t = text.trim()
    if (!t) return
    if (this.ears && this.ws?.readyState === 1) return this.send({ t: 'final', text: t })
    this.typed.push(t)
    if (!this.ws) { this.textOnly = true; this.start() }
  }

  /** Speech from now on: starts the conversation, or turns the microphone on in a written one. */
  talk() {
    if (!this.ws) return this.start()
    if (!this.textOnly) return
    this.textOnly = false; this.set({ error: '' }); this.askMic()
    if (this.ears) void (this.ears === 'audio' ? this.microphone() : (this.release(), this.recognize()))
  }

  stop() {
    const ws = this.ws, rec = this.rec
    this.ws = this.rec = undefined
    this.textOnly = false; this.ears = undefined; this.typed = []
    clearTimeout(this.retrying); this.session = undefined; this.lost = this.tries = 0; this.pending = []; this.feed = undefined
    try { ws?.send(JSON.stringify({ t: 'bye' })) } catch {}
    try { ws?.close() } catch {}
    try { rec?.stop() } catch {}
    this.release()
    void this.ctx?.close().catch(() => {}); this.ctx = undefined
    this.blocked = false; this.ended = undefined; this.hush()
    if (this.player.src.startsWith('blob:')) URL.revokeObjectURL(this.player.src)
    this.cache.clear(); this.player.pause(); this.playing = 0
    this.set({ ...OFF, error: this.v.error, items: this.v.items, calls: this.v.calls, system: this.v.system, open: this.v.open })
  }

  private user() {
    const given = this.getAttribute('user')
    if (given) return given
    try {
      let id = localStorage.getItem('voice-agent-user')
      if (!id) { id = crypto.randomUUID(); localStorage.setItem('voice-agent-user', id) }
      return id
    } catch { return 'guest' }
  }

  private got(m: any) {
    if (m.t === 'ready') {
      this.ears = m.ears; this.session = m.session; this.tries = this.lost = 0
      for (const p of this.pending.splice(0)) this.send(p)
      if (m.resumed) { if (m.ears === 'audio' && !this.textOnly && this.ctx) this.send({ t: 'mic', rate: this.ctx.sampleRate }); return }
      if (this.stream) this.release()
      for (const text of this.typed.splice(0)) this.send({ t: 'final', text })
      if (this.textOnly) this.set({ state: 'listening' })
      else void (m.ears === 'audio' ? this.microphone() : (this.release(), this.recognize()))
    }
    else if (m.t === 'preload') { this.cache.set(m.id, m); void this.decode(m); for (const k of [...this.cache.keys()].slice(0, -8)) this.cache.delete(k) }
    else if (m.t === 'discard') this.cache.delete(m.id)
    else if (m.t === 'say') this.play(m)
    else if (m.t === 'stop') this.quiet()
    else if (m.t === 'chunk' && m.id === this.playing) this.feed?.append(Uint8Array.from(atob(m.data), c => c.charCodeAt(0)))
    else if (m.t === 'end' && m.id === this.playing) {
      const feed = this.feed; this.feed = undefined
      feed?.end(m.error)
    }
    else if (m.t === 'mind') {
      const e = m.e, v = this.v
      this.dispatchEvent(new CustomEvent('voice', { detail: e }))
      if (e.type === 'heard') { this.set({ heard: e.text }); if (this.playing && !e.final) this.lower() }
      else if (e.type === 'thought') this.set({ items: [...v.items, { kind: 'thought' as const, id: 0, text: e.text, state: '' }].slice(-60) })
      else if (e.type === 'prepared') this.set({ items: [...v.items.filter(i => i.kind !== 'line' || i.id !== e.id), { kind: 'line' as const, id: e.id, text: e.text, after: e.after, state: 'ready' }].slice(-60) })
      else if (e.type === 'saying' || e.type === 'said' || e.type === 'dropped') {
        const state = e.type === 'saying' ? 'speaking' : e.type === 'dropped' ? 'dropped' : e.cut ? 'cut' : 'said'
        this.set({ items: v.items.map(i => (i.kind === 'line' && i.id === e.id ? { ...i, state } : i)) })
      }
      else if (e.type === 'tool') this.set({ items: [...v.items, { kind: 'thought' as const, id: 0, text: e.name + ' ' + JSON.stringify(e.args) + ' → ' + e.result, state: '' }].slice(-60) })
      else if (e.type === 'system') this.set({ system: e.text })
      else if (e.type === 'call') this.set({ calls: [{ ...e, n: ++this.count, at: new Date().toLocaleTimeString() }, ...v.calls].slice(0, 80) })
      else if (e.type === 'error') this.set({ error: e.text })
    }
  }

  private ended?: (done: boolean, failed?: boolean) => void
  private blocked = false
  private cache = new Map<number, { mime: string; audio: string; sound?: AudioBuffer }>()
  private source?: AudioBufferSourceNode
  // A prepared line is decoded while the person still talks, so speaking it only has to start it.
  private async decode(m: { audio: string; sound?: AudioBuffer }) {
    try { m.sound = await this.out?.decodeAudioData(Uint8Array.from(atob(m.audio), c => c.charCodeAt(0)).buffer) } catch {}
  }
  private hush() {
    const s = this.source; this.source = undefined
    if (s) { s.onended = null; try { s.stop() } catch {} s.disconnect() }
  }
  private retrySound() {
    const end = this.ended
    if (!this.playing || !end) return
    if (this.blocked) { this.blocked = false; this.paint() }
    void this.out?.resume().catch(() => {})
    this.player.play().catch(e => {
      if (this.ended !== end) return
      if (e?.name !== 'NotAllowedError') return end(false, true)
      // Keep the source, stream and acknowledgement alive until the tap or the line timeout.
      this.blocked = true; this.paint()
    })
  }
  private play(m: { id: number; text: string; mime: string; audio?: string; stream?: boolean; pre?: boolean }) {
    const p = this.player
    let sound: AudioBuffer | undefined
    this.hush()
    if (m.pre) { const c = this.cache.get(m.id); sound = c?.sound; this.cache.delete(m.id); if (c) { m = { ...m, mime: c.mime, audio: c.audio, stream: false } } }
    this.feed = undefined; this.blocked = false; this.playing = m.id
    clearTimeout(this.duck); this.level(1, 0); void this.out?.resume().catch(() => {})
    const end = this.ended = (done: boolean, failed = false) => {
      if (this.playing !== m.id) return
      this.playing = 0; this.ended = undefined; this.feed = undefined; this.blocked = false
      p.onended = p.onerror = null; this.hush()
      if (p.src.startsWith('blob:')) URL.revokeObjectURL(p.src)
      if (failed) this.set({ error: 'Sound could not be played' })
      this.send({ t: 'played', id: m.id, done, failed })
      if (this.ws) this.set({ state: 'listening' })
    }
    const show = () => this.set({ state: 'speaking', said: m.text, heard: '' })
    // A suspended context means the browser blocks sound: the audio element below then asks for the tap.
    if (sound && this.gain && this.out?.state === 'running') {
      const s = this.source = this.out.createBufferSource()
      s.buffer = sound; s.connect(this.gain); s.onended = () => end(true); s.start(0, onset(sound))
      return show()
    }
    show()
    p.onended = () => end(true); p.onerror = () => end(false, true)
    if (m.stream) { if (this.streamIn(m, p, end)) this.retrySound(); return }
    p.src = 'data:' + m.mime + ';base64,' + m.audio
    this.retrySound()
  }
  // The voice arrives in chunks: with MediaSource it plays from the first one, otherwise it plays when the last one is in.
  private streamIn(m: { mime: string }, p: HTMLAudioElement, end: (done: boolean, failed?: boolean) => void) {
    const MS = (window as any).MediaSource
    let failed = false
    if (MS?.isTypeSupported?.(m.mime)) {
      const ms = new MS(), q: Uint8Array[] = []
      let sb: any, over = false
      const next = () => {
        if (!sb || sb.updating) return
        const b = q.shift()
        if (b) { try { sb.appendBuffer(b) } catch { over = true; failed = true } }
        else if (over && ms.readyState === 'open') try { ms.endOfStream() } catch {}
      }
      ms.addEventListener('sourceopen', () => { sb = ms.addSourceBuffer(m.mime); sb.addEventListener('updateend', next); next() })
      p.src = URL.createObjectURL(ms)
      this.feed = { append: b => { q.push(b); next() }, end: err => { over = true; if (err) failed = true; next() } }
      p.onended = () => end(!failed)
      return true
    }
    const all: Uint8Array[] = []
    this.feed = {
      append: b => all.push(b),
      end: err => {
        if (!all.length) return end(false, true)
        p.onended = () => end(!err)
        p.src = URL.createObjectURL(new Blob(all as BlobPart[], { type: m.mime }))
        this.retrySound()
      },
    }
    return false
  }
  // Stopped while speaking: the voice fades out over 0.7 s instead of breaking off.
  private quiet() {
    const id = this.playing
    if (!id) return
    if (this.blocked) return this.ended?.(false, true)
    clearTimeout(this.duck); this.level(0, 700)
    setTimeout(() => { if (this.playing === id) { this.player.pause(); this.ended?.(false) } }, 700)
  }
  // A line the person talks over goes quieter at once and comes back if they stop within a moment.
  private lower() {
    const id = this.playing
    this.level(0.3, 250); clearTimeout(this.duck)
    this.duck = setTimeout(() => { if (this.playing === id) this.level(1, 400) }, 1200)
  }
  // Decoded lines play through a gain node made inside the starting tap. iOS ignores the volume of an audio element, so there the element goes through it too.
  private routed = false
  private output() {
    const p = this.player
    p.volume = 0.5; const settable = p.volume === 0.5; p.volume = 1
    if (this.out) { void this.out?.resume().catch(() => {}); return }
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext
      const out = new AC(), g = out.createGain()
      if (!settable) { out.createMediaElementSource(p).connect(g); this.routed = true }
      g.connect(out.destination)
      this.out = out; this.gain = g; void out.resume().catch(() => {})
    } catch {}
  }
  private level(v: number, ms: number) {
    const g = this.gain, out = this.out
    if (g && out) { const t = out.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(v, t + ms / 1000 + 0.001); if (this.routed) return }
    clearInterval(this.fader)
    const p = this.player, from = p.volume, t0 = Date.now()
    if (!ms) { p.volume = v; return }
    this.fader = setInterval(() => { const k = Math.min(1, (Date.now() - t0) / ms); p.volume = from + (v - from) * k; if (k === 1) clearInterval(this.fader) }, 30)
  }

  // Mobile browsers give the microphone and sound only inside the tap that starts the conversation, so both are asked for here, before the server answers.
  private askMic() {
    const md = navigator.mediaDevices
    if (!md?.getUserMedia) { this.mic = Promise.reject(Object.assign(new Error(''), { name: 'NoApi' })); this.mic.catch(() => {}); return }
    const AC = window.AudioContext || (window as any).webkitAudioContext
    try { this.ctx = new AC({ sampleRate: 16000 }) } catch { this.ctx = new AC() }
    void this.ctx!.resume().catch(() => {})
    this.mic = md.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    this.mic.catch(() => {})
  }

  private release() {
    const mic = this.mic
    this.mic = undefined
    mic?.then(s => s.getTracks().forEach(t => t.stop()), () => {})
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = undefined
    void this.ctx?.close().catch(() => {}); this.ctx = undefined
  }

  // The server recognizes: the microphone goes to it as 16-bit PCM in 40 ms frames.
  private async microphone() {
    try {
      if (!this.mic) this.askMic()
      const stream = this.stream = await this.mic!
      const AC = window.AudioContext || (window as any).webkitAudioContext
      let ctx = this.ctx!, source: MediaStreamAudioSourceNode
      // Some browsers cannot join a 16 kHz context to a microphone of another rate: then the context takes the microphone's rate.
      try { source = ctx.createMediaStreamSource(stream) } catch { void ctx.close().catch(() => {}); ctx = this.ctx = new AC(); source = ctx.createMediaStreamSource(stream) }
      await Promise.race([ctx.resume().catch(() => {}), new Promise(r => setTimeout(r, 1500))])
      const mute = ctx.createGain()
      mute.gain.value = 0
      let node: AudioNode
      try {
        const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
        try { await ctx.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
        const w = new AudioWorkletNode(ctx, 'pcm16', { channelCount: 1, channelCountMode: 'explicit' })
        w.port.onmessage = e => { if (this.ws?.readyState === 1) this.ws.send(e.data) }
        node = w
      } catch {
        // Without audio worklets (older Safari) a script processor converts the samples.
        const sp = ctx.createScriptProcessor(2048, 1, 1)
        sp.onaudioprocess = e => {
          const ch = e.inputBuffer.getChannelData(0), out = new Int16Array(ch.length)
          for (let k = 0; k < ch.length; k++) { const v = Math.max(-1, Math.min(1, ch[k])); out[k] = v < 0 ? v * 0x8000 : v * 0x7fff }
          if (this.ws?.readyState === 1) this.ws.send(out.buffer)
        }
        node = sp
      }
      source.connect(node); node.connect(mute); mute.connect(ctx.destination)
      this.send({ t: 'mic', rate: ctx.sampleRate })
      this.set({ state: 'listening' })
    } catch (e: any) { this.micFailure(micError(e)) }
  }

  // The server has no recognition: the browser recognizes and sends text.
  private recognize() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) return this.micFailure('This browser has no speech recognition')
    const rec = this.rec = new SR()
    rec.continuous = true; rec.interimResults = true; rec.lang = this.getAttribute('lang') || navigator.language
    rec.onresult = (e: any) => {
      let draft = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal) this.send({ t: 'final', text: r[0].transcript }); else draft += r[0].transcript
      }
      if (draft) this.send({ t: 'draft', text: draft })
    }
    rec.onerror = (e: any) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.micFailure('The microphone is not available') }
    rec.onend = () => { if (this.rec === rec) try { rec.start() } catch {} }
    try { rec.start(); this.set({ state: 'listening' }) } catch { this.micFailure('The microphone is not available') }
  }
}

/** Where the voice begins, in seconds: synthesized lines start with some silence. */
function onset(b: AudioBuffer) {
  const x = b.getChannelData(0)
  let i = 0
  while (i < x.length && Math.abs(x[i]!) <= 0.004) i++
  return i === x.length ? 0 : Math.max(0, i / b.sampleRate - 0.01)
}

/** Says why the microphone did not start, so the person knows what to do. */
export function micError(e: any) {
  const n = e?.name
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'The microphone is blocked for this page: allow it in the browser settings for this site (or open the page in Safari or Chrome) and press the button again'
  if (n === 'NoApi') return 'This browser does not give the microphone to pages: open the page in Safari or Chrome'
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'No microphone was found'
  if (n === 'NotReadableError' || n === 'AbortError') return 'The microphone is busy with another app'
  return 'The microphone did not start' + (e?.message ? ': ' + e.message : '')
}

if (!customElements.get('voice-agent')) customElements.define('voice-agent', VoiceAgent)
