// A proxy to your Fish Audio subscription.
//   FISH_API_KEY=... FISH_PROXY_TOKEN=... bun examples/proxy.ts
import { fishProxy } from '../src/proxy'

const proxy = fishProxy({ log: line => console.log(new Date().toISOString() + ' ' + line) })
const server = Bun.serve({
  port: Number(process.env.PORT) || 4001,
  idleTimeout: 120,
  websocket: proxy.websocket,
  async fetch(req, srv) {
    const r = await proxy.handle(req, srv)
    return r === 'upgraded' ? (undefined as any) : r
  },
})
console.log('Fish Audio proxy on http://127.0.0.1:' + server.port)
