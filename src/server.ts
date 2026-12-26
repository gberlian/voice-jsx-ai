import { steadyEar } from './ear'
import { voiceLevel } from './level'
import { join } from 'node:path'
import type { CallOptions } from 'jsx-ai'
import { sqliteStore } from './store'
import { Mind, type MindOptions } from './mind'
import type { Ear, EarSession, Memory, MindEvent, Mouth, Tool, Voice } from './types'

export type VoiceServerOptions = {
  voice: Voice
  /** Live recognition of the microphone audio. Without it the page recognizes speech itself and sends text. */
  ear?: Ear
  memory?: (user: string) => Memory
  /** History and working memory in SQLite: stores every turn, gives the agent recall and checkpoint. The person comes from the session. */
  store?: ReturnType<typeof sqliteStore>
  /** Who the agent is; a function is read before every model call. */
  instructions?: string | (() => string)
  /** Every event of every conversation, with the conversation's number and user. */
  on?: (e: MindEvent, conversation: { id: number; user: string }) => void
  /** Your own tools for the agent, e.g. weather() from voice-jsx-ai/tools. */
  tools?: Tool[]
  call?: CallOptions
  mind?: Partial<MindOptions>
}

type Session = { rate: number; level: ReturnType<typeof voiceLevel>; user: string; mind: Mind; ear?: EarSession; ws?: any; timer?: ReturnType<typeof setTimeout>; bye?: boolean; played(id: number, end: 'done' | 'cut' | 'failed'): void; end(): void }

/** How long a conversation is kept after its socket dropped. */
const KEEP = 60_000

let script: Promise<string> | undefined
/** The voice-agent element as one browser script. */
export const elementScript = () => script ??= Bun.build({ entrypoints: [join(import.meta.dir, 'element.tsx')], target: 'browser', minify: true })
  .then(out => out.outputs[0]!.text())

/** A Bun websocket handler for conversations, and the request handler for the socket and the element script. */
export function voiceServer(o: VoiceServerOptions) {
  let conversations = 0
  const sessions = new Map<string, Session>()
  return {
    /** Answers .../voice (the socket) and .../voice-agent.js; null for any other request. */
    async handle(req: Request, server: { upgrade(req: Request, o?: any): boolean }): Promise<Response | 'upgraded' | null> {
      const path = new URL(req.url).pathname
      if (path.endsWith('/voice-agent.js')) return new Response(await elementScript(), { headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' } })
      if (!path.endsWith('/voice')) return null
      return server.upgrade(req, { data: {} }) ? 'upgraded' : new Response('Expected a WebSocket', { status: 426 })
    },
    websocket: {
      open(_ws: any) {},
      message(ws: any, raw: string | Uint8Array) {
        const s: Session | undefined = ws.data.s
        if (typeof raw !== 'string') { if (s?.ear) { s.level.audio(raw, s.rate); s.ear.audio(raw) } return }
        let m: any
        try { m = JSON.parse(raw) } catch { return }
        if (m.t === 'hello' && !s) {
          const user = String(m.user ?? 'guest')
          const old = typeof m.resume === 'string' ? sessions.get(m.resume) : undefined
          // A conversation is resumed only by the person it belongs to.
          if (old && old.user === user) {
            clearTimeout(old.timer); old.timer = undefined
            const prev = old.ws; old.ws = ws; ws.data.s = old
            if (prev && prev !== ws) { prev.data.s = undefined; try { prev.close() } catch {} }
            ws.send(JSON.stringify({ t: 'ready', ears: o.ear ? 'audio' : 'text', session: m.resume, resumed: true }))
            return
          }
          const id = crypto.randomUUID()
          const send = (x: object) => { try { sess.ws?.send(JSON.stringify(x)) } catch {} }
          const pre = new Set<number>()
          let playing: { id: number; end(r: 'done' | 'cut' | 'failed'): void; cut: boolean } | undefined
          const mouth: Mouth = {
            preload(line) {
              line.audio.then(a => { if (line.state === 'ready' && sess.ws) { pre.add(line.id); send({ t: 'preload', id: line.id, mime: a.mime, audio: Buffer.from(a.bytes).toString('base64') }) } }, () => {})
            },
            discard(id) { if (pre.delete(id)) send({ t: 'discard', id }) },
            play: (line, audio) => new Promise(end => {
              playing = { id: line.id, end, cut: false }
              if (pre.delete(line.id)) send({ t: 'say', id: line.id, text: line.text, mime: audio.mime, pre: true })
              else send({ t: 'say', id: line.id, text: line.text, mime: audio.mime, audio: Buffer.from(audio.bytes).toString('base64') })
            }),
            playStream: (line, stream) => new Promise(end => {
              const p = playing = { id: line.id, end, cut: false }
              if (pre.delete(line.id)) { send({ t: 'say', id: line.id, text: line.text, mime: '', pre: true }); return }
              void (async () => {
                let told = false
                try {
                  const mime = await stream.mime
                  told = true; send({ t: 'say', id: line.id, text: line.text, mime, stream: true })
                  for await (const c of stream.chunks()) { if (p.cut) return; send({ t: 'chunk', id: line.id, data: Buffer.from(c).toString('base64') }) }
                  send({ t: 'end', id: line.id })
                } catch (e: any) {
                  send({ t: 'end', id: line.id, error: String(e?.message ?? e) })
                  // Without any audio nothing was heard.
                  if (playing === p && !p.cut) { playing = undefined; end(told ? 'cut' : 'failed') }
                }
              })()
            }),
            stop() { if (playing) send({ t: 'stop', id: playing.id }) },
          }
          const conversation = { id: ++conversations, user }
          const mind = new Mind({
            instructions: o.instructions, call: o.call, tools: o.tools, memory: o.store ? o.store.memory(user) : o.memory?.(user), ...(o.store ? { history: o.store.history(user, conversation.id + '-' + Date.now()), checkpoint: true } : {}), ...o.mind, voice: o.voice, mouth,
            // Billing details stay with the host; the page gets a plain sentence.
            on: e => { send({ t: 'mind', e: e.type === 'error' && e.refused ? { ...e, text: 'No answer is available right now. Please try again later.' } : e }); o.mind?.on?.(e); try { o.on?.(e, conversation) } catch {} },
          })
          const sess: Session = {
            user, mind, ws, rate: 16000, level: voiceLevel((v, ago) => mind.sound(v, ago)),
            played(i, end) { if (playing?.id === i) { const p = playing; playing = undefined; p.cut = true; p.end(end) } },
            end() { clearTimeout(sess.timer); sessions.delete(id); sess.ear?.close(); mind.close(); sess.level.close(); const p = playing; playing = undefined; if (p) { p.cut = true; p.end('cut') } },
          }
          sessions.set(id, sess)
          ws.data.s = sess
          send({ t: 'ready', ears: o.ear ? 'audio' : 'text', session: id })
          void mind.start()
        }
        else if (!s) return
        else if (m.t === 'bye') s.bye = true
        else if (m.t === 'mic') { if (o.ear && !s.ear) { s.rate = Number(m.rate) || 16000; s.ear = steadyEar(o.ear).open({ rate: s.rate, on: e => s.mind.hear(e) }) } }
        else if (m.t === 'draft' || m.t === 'final') s.mind.hear({ type: m.t, text: String(m.text ?? '') })
        else if (m.t === 'played') s.played(Number(m.id), m.failed ? 'failed' : m.done ? 'done' : 'cut')
      },
      close(ws: any) {
        const s: Session | undefined = ws.data.s
        if (!s || s.ws !== ws) return
        s.ws = undefined; s.ear?.close(); s.ear = undefined; s.level.close()
        if (s.bye) s.end(); else s.timer = setTimeout(() => s.end(), KEEP)
      },
    },
  }
}
