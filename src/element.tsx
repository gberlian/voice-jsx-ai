/** @jsxImportSource tradjs/client */
import { render } from 'tradjs/client'

const WORKLET = `class Pcm16 extends AudioWorkletProcessor{constructor(){super();this.size=Math.round(sampleRate/25);this.buf=new Int16Array(this.size);this.n=0}process(i){const ch=(i[0]||[])[0]||[];for(let k=0;k<ch.length;k++){const s=Math.max(-1,Math.min(1,ch[k]));this.buf[this.n++]=s<0?s*0x8000:s*0x7fff;if(this.n===this.size){this.port.postMessage(this.buf.buffer,[this.buf.buffer]);this.buf=new Int16Array(this.size);this.n=0}}return true}}registerProcessor('pcm16',Pcm16)`
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='
const CSS = `
:host{display:inline-block;font:15px/1.45 system-ui,sans-serif}
.box{display:flex;flex-direction:column;align-items:center;gap:12px;width:min(380px,100%)}
button{width:84px;height:84px;border-radius:50%;border:0;cursor:pointer;position:relative;background:color-mix(in srgb,currentColor 12%,transparent);transition:background .2s}
button::after{content:'';position:absolute;inset:27px;border-radius:50%;background:currentColor;opacity:.45;transition:all .2s}
.thinking button::after{animation:pulse 1s infinite}
.listening button::after{background:#22c55e;opacity:1}
.speaking button::after{background:#3b82f6;opacity:1;inset:18px}
@keyframes pulse{50%{opacity:.15}}
p{margin:0;text-align:center}
.heard{opacity:.6}
.error{color:#ef4444}
ol{list-style:none;margin:0;padding:0;width:100%;display:grid;gap:6px}
li{padding:8px 10px;border-radius:10px;font-size:13px;background:color-mix(in srgb,currentColor 8%,transparent)}
li.thought{background:none;opacity:.6;font-style:italic;padding:0 10px}
li small{float:right;margin-left:8px;opacity:.6}
`

type View = { state: 'off' | 'thinking' | 'listening' | 'speaking'; heard: string; said: string; error: string; thought: string; lines: { id: number; text: string; after?: number }[] }
const OFF: View = { state: 'off', heard: '', said: '', error: '', thought: '', lines: [] }

/**
 * <voice-agent src='wss://host/voice' debug lang='ru-RU' user='id'>
 * One button: the conversation starts and stops. debug shows the lines the agent has prepared and its last thought.
 * Every event of the agent is dispatched as a voice event with the event in detail.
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

  connectedCallback() {
    if (this.shadowRoot) return
    const style = document.createElement('style')
    style.textContent = CSS
    this.attachShadow({ mode: 'open' }).append(style, this.box)
    this.paint()
  }
  disconnectedCallback() { this.stop() }

  private set(p: Partial<View>) { this.v = { ...this.v, ...p }; this.paint() }
  private send(m: object) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)) }
  private fail(error: string) { this.v = { ...this.v, error }; this.stop() }

  private paint() {
    const v = this.v
    render(
      <div className={'box ' + v.state}>
        <button aria-label={v.state === 'off' ? 'Start talking' : 'Stop'} onClick={() => (this.v.state === 'off' ? this.start() : this.stop())} />
        {v.error ? <p className='error'>{v.error}</p> : null}
        {v.said ? <p className='said'>{v.said}</p> : null}
        {v.heard ? <p className='heard'>{v.heard}</p> : null}
        {this.hasAttribute('debug') && (v.thought || v.lines.length) ? <ol>
          {v.thought ? <li className='thought'>{v.thought}</li> : null}
          {v.lines.map(l => <li><small>{l.after === undefined ? '' : l.after + ' s'}</small>{l.text}</li>)}
        </ol> : null}
      </div>, this.box)
  }

  start() {
    if (this.ws) return
    this.set({ ...OFF, state: 'thinking' })
    // Playback is unlocked by the click that starts the conversation.
    this.player.src = SILENCE
    this.player.play().catch(() => {})
    const src = this.getAttribute('src') || new URL('voice', import.meta.url).href
    const ws = this.ws = new WebSocket(src.replace(/^http/, 'ws'))
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => this.send({ t: 'hello', user: this.user() })
    ws.onmessage = e => { if (typeof e.data === 'string') this.got(JSON.parse(e.data)) }
    ws.onclose = () => { if (this.ws === ws) this.fail(this.v.error || 'The connection was lost') }
  }

  stop() {
    const ws = this.ws, rec = this.rec
    this.ws = this.rec = undefined
    try { ws?.close() } catch {}
    try { rec?.stop() } catch {}
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = undefined
    void this.ctx?.close().catch(() => {}); this.ctx = undefined
    this.player.pause(); this.playing = 0
    this.set({ ...OFF, error: this.v.error })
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
    if (m.t === 'ready') void (m.ears === 'audio' ? this.microphone() : this.recognize())
    else if (m.t === 'say') this.play(m)
    else if (m.t === 'stop') this.quiet()
    else if (m.t === 'mind') {
      const e = m.e, v = this.v
      this.dispatchEvent(new CustomEvent('voice', { detail: e }))
      if (e.type === 'heard') this.set({ heard: e.text })
      else if (e.type === 'thought') this.set({ thought: e.text })
      else if (e.type === 'prepared') this.set({ lines: [...v.lines.filter(l => l.id !== e.id), { id: e.id, text: e.text, after: e.after }] })
      else if (e.type === 'dropped' || e.type === 'saying') this.set({ lines: v.lines.filter(l => l.id !== e.id) })
      else if (e.type === 'error') this.set({ error: e.text })
    }
  }

  private ended?: (done: boolean) => void
  private play(m: { id: number; text: string; mime: string; audio: string }) {
    const p = this.player
    this.playing = m.id
    this.set({ state: 'speaking', said: m.text, heard: '' })
    const end = this.ended = (done: boolean) => {
      if (this.playing !== m.id) return
      this.playing = 0; p.onended = p.onerror = null
      this.send({ t: 'played', id: m.id, done })
      if (this.ws) this.set({ state: 'listening' })
    }
    p.onended = () => end(true); p.onerror = () => end(false)
    p.src = 'data:' + m.mime + ';base64,' + m.audio
    p.play().catch(() => end(false))
  }
  private quiet() { this.player.pause(); this.ended?.(false) }

  // The server recognizes: the microphone goes to it as 16-bit PCM in 40 ms frames.
  private async microphone() {
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      const AC = window.AudioContext || (window as any).webkitAudioContext
      let ctx: AudioContext
      try { ctx = new AC({ sampleRate: 16000 }) } catch { ctx = new AC() }
      this.ctx = ctx
      await ctx.resume().catch(() => {})
      await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })))
      const node = new AudioWorkletNode(ctx, 'pcm16', { channelCount: 1, channelCountMode: 'explicit' }), mute = ctx.createGain()
      mute.gain.value = 0
      ctx.createMediaStreamSource(this.stream).connect(node); node.connect(mute); mute.connect(ctx.destination)
      this.send({ t: 'mic', rate: ctx.sampleRate })
      node.port.onmessage = e => { if (this.ws?.readyState === 1) this.ws.send(e.data) }
      this.set({ state: 'listening' })
    } catch { this.fail('The microphone is not available') }
  }

  // The server has no recognition: the browser recognizes and sends text.
  private recognize() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!SR) return this.fail('This browser has no speech recognition')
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
    rec.onerror = (e: any) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.fail('The microphone is not available') }
    rec.onend = () => { if (this.rec === rec) try { rec.start() } catch {} }
    try { rec.start(); this.set({ state: 'listening' }) } catch { this.fail('The microphone is not available') }
  }
}

if (!customElements.get('voice-agent')) customElements.define('voice-agent', VoiceAgent)
