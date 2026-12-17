// A proxy to one Fish Audio subscription: the proxy holds the key, callers present an access token.
import type { WebSocketHandler } from 'bun'
import { createHash, timingSafeEqual } from 'node:crypto'

export type ProxyOptions = {
  /** The subscription key. Default FISH_API_KEY. */
  apiKey?: string
  /** Access tokens of the callers. Default FISH_PROXY_TOKEN, comma separated. */
  tokens?: string[]
  /** Default https://api.fish.audio. */
  upstream?: string
  log?: (line: string) => void
}

type Socket = { path: string; model: string | null; up?: WebSocket; waiting: (string | Uint8Array)[] }
type Upgrader = { upgrade(req: Request, options: { data: Socket }): boolean }

/** What callers may reach: speech, recognition and the list of voices. Nothing that changes the account. */
export const PROXIED = ['POST /v1/tts', 'POST /v1/asr', 'GET /v1/asr/realtime', 'GET /v1/tts/live', 'GET /model', 'GET /model/:id']

const proxied = (method: string, path: string) =>
  PROXIED.includes(method + ' ' + path) || (method === 'GET' && path.startsWith('/model/') && path.length > 7 && !path.slice(7).includes('/'))
const digest = (s: string) => createHash('sha256').update(s).digest()
const answer = (status: number, message: string) => Response.json({ status, message }, { status })

export function fishProxy(o: ProxyOptions = {}) {
  const apiKey = o.apiKey ?? process.env.FISH_API_KEY
  const tokens = (o.tokens ?? (process.env.FISH_PROXY_TOKEN ?? '').split(',')).map(t => t.trim()).filter(Boolean).map(digest)
  if (!apiKey) throw new Error('Fish proxy: set FISH_API_KEY')
  if (!tokens.length) throw new Error('Fish proxy: set FISH_PROXY_TOKEN')
  const raw = o.upstream ?? 'https://api.fish.audio'
  const upstream = raw.endsWith('/') ? raw.slice(0, -1) : raw
  const log = o.log ?? (() => {})

  async function handle(req: Request, server: Upgrader): Promise<Response | 'upgraded'> {
    const url = new URL(req.url)
    if (req.method === 'GET' && url.pathname === '/') return Response.json({ proxy: 'Fish Audio', paths: PROXIED })
    if (!proxied(req.method, url.pathname)) return answer(404, 'Not proxied')
    const given = (req.headers.get('authorization') ?? '').replace(/^Bearer +/i, '') || url.searchParams.get('token') || ''
    if (!given || !tokens.some(t => timingSafeEqual(t, digest(given)))) return answer(401, 'Access token required')
    url.searchParams.delete('token')
    const path = url.pathname + url.search
    if (req.headers.get('upgrade')?.toLowerCase() === 'websocket')
      return server.upgrade(req, { data: { path, model: req.headers.get('model'), waiting: [] } }) ? 'upgraded' : answer(400, 'WebSocket upgrade failed')
    const started = Date.now()
    const headers = new Headers({ Authorization: 'Bearer ' + apiKey })
    for (const name of ['content-type', 'model', 'accept']) { const v = req.headers.get(name); if (v) headers.set(name, v) }
    try {
      const res = await fetch(upstream + path, { method: req.method, headers, body: req.method === 'POST' ? await req.arrayBuffer() : undefined })
      log(req.method + ' ' + url.pathname + ' ' + res.status + ' ' + (Date.now() - started) + ' ms')
      return new Response(res.body, { status: res.status, headers: { 'Content-Type': res.headers.get('content-type') ?? 'application/octet-stream' } })
    } catch {
      log(req.method + ' ' + url.pathname + ' no answer')
      return answer(502, 'Fish Audio did not answer')
    }
  }

  const websocket: WebSocketHandler<Socket> = {
    open(ws) {
      const d = ws.data
      let opened = false
      const up = (d.up = new WebSocket(upstream.replace(/^http/, 'ws') + d.path, { headers: { Authorization: 'Bearer ' + apiKey, ...(d.model ? { model: d.model } : {}) } } as any))
      up.binaryType = 'arraybuffer'
      up.onopen = () => { opened = true; for (const m of d.waiting) up.send(m); d.waiting.length = 0 }
      up.onmessage = e => { ws.send(typeof e.data === 'string' ? e.data : new Uint8Array(e.data as ArrayBuffer)) }
      up.onerror = () => {}
      up.onclose = e => {
        log('WS ' + d.path + (opened ? ' closed ' + e.code : ' refused'))
        try { ws.close(opened && e.code === 1000 ? 1000 : 1011, opened ? String(e.reason ?? '').slice(0, 100) : 'Fish Audio refused the session') } catch {}
      }
    },
    message(ws, m) {
      const d = ws.data
      if (d.up?.readyState === WebSocket.OPEN) d.up.send(m)
      else if (d.waiting.length < 500) d.waiting.push(typeof m === 'string' ? m : new Uint8Array(m))
    },
    close(ws) { try { ws.data.up?.close() } catch {} },
  }

  return { handle, websocket }
}
