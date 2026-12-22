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

type Session = { mind: Mind; ear?: EarSession; played(id: number, end: 'done' | 'cut'): void; end(): void }

let script: Promise<string> | undefined
/** The voice-agent element as one browser script. */
export const elementScript = () => script ??= Bun.build({ entrypoints: [join(import.meta.dir, 'element.tsx')], target: 'browser', minify: true })
  .then(out => out.outputs[0]!.text())

/** A Bun websocket handler for conversations, and the request handler for the socket and the element script. */
export function voiceServer(o: VoiceServerOptions) {
  let conversations = 0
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
        if (typeof raw !== 'string') { s?.ear?.audio(raw); return }
        let m: any
        try { m = JSON.parse(raw) } catch { return }
        if (m.t === 'hello' && !s) {
          const send = (x: object) => { try { ws.send(JSON.stringify(x)) } catch {} }
          let playing: { id: number; end(r: 'done' | 'cut'): void } | undefined
          const mouth: Mouth = {
            play: (line, audio) => new Promise(end => {
              playing = { id: line.id, end }
              send({ t: 'say', id: line.id, text: line.text, mime: audio.mime, audio: Buffer.from(audio.bytes).toString('base64') })
            }),
            stop() { if (playing) send({ t: 'stop', id: playing.id }) },
          }
          const conversation = { id: ++conversations, user: String(m.user ?? 'guest') }
          const mind = new Mind({
            instructions: o.instructions, call: o.call, tools: o.tools, memory: o.store ? o.store.memory(conversation.user) : o.memory?.(conversation.user), ...(o.store ? { history: o.store.history(conversation.user, conversation.id + '-' + Date.now()), checkpoint: true } : {}), ...o.mind, voice: o.voice, mouth,
            on: e => { send({ t: 'mind', e }); o.mind?.on?.(e); try { o.on?.(e, conversation) } catch {} },
          })
          ws.data.s = {
            mind,
            played(id, end) { if (playing?.id === id) { const p = playing; playing = undefined; p.end(end) } },
            end() { const p = playing; playing = undefined; p?.end('cut') },
          } satisfies Session
          send({ t: 'ready', ears: o.ear ? 'audio' : 'text' })
          void mind.start()
        }
        else if (!s) return
        else if (m.t === 'mic') { if (o.ear && !s.ear) s.ear = o.ear.open({ rate: Number(m.rate) || 16000, on: e => s.mind.hear(e) }) }
        else if (m.t === 'draft' || m.t === 'final') s.mind.hear({ type: m.t, text: String(m.text ?? '') })
        else if (m.t === 'played') s.played(Number(m.id), m.done ? 'done' : 'cut')
      },
      close(ws: any) {
        const s: Session | undefined = ws.data.s
        if (!s) return
        s.ear?.close(); s.mind.close(); s.end()
      },
    },
  }
}
