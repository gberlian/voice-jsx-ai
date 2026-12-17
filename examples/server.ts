// A page with the voice-agent element and the server behind it.
//   FISH_API_KEY=... ANTHROPIC_API_KEY=... bun examples/server.ts
// VOICE_EAR=browser: the page recognizes speech itself (Chrome) instead of Fish Audio live recognition.
// VOICE_LANGUAGE=ru-RU: the language of the conversation, for recognition.
import { fileMemory } from '../src/index'
import { fishEar, fishVoice } from '../src/fish'
import { voiceServer } from '../src/server'
import { weather } from '../src/tools'

const voice = voiceServer({
  voice: fishVoice(),
  ear: process.env.VOICE_EAR === 'browser' ? undefined : fishEar({ language: process.env.VOICE_LANGUAGE?.split('-')[0] }),
  memory: fileMemory(process.env.VOICE_MEMORY ?? '.voice-memory'),
  instructions: process.env.VOICE_INSTRUCTIONS,
  tools: [weather()],
  call: { model: process.env.JSX_AI_MODEL ?? 'claude-haiku-5-5' },
})

const page = `<!doctype html>
<html lang='en'>
<meta charset='utf-8'>
<meta name='viewport' content='width=device-width,initial-scale=1'>
<title>voice-jsx-ai</title>
<style>html{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0e11;color:#e8e8ea}</style>
<voice-agent debug${process.env.VOICE_LANGUAGE ? ` lang='${process.env.VOICE_LANGUAGE}'` : ''}></voice-agent>
<script type='module' src='voice-agent.js'></script>
</html>`

const server = Bun.serve({
  port: Number(process.env.PORT) || 4000,
  websocket: voice.websocket,
  async fetch(req, srv) {
    const r = await voice.handle(req, srv)
    if (r === 'upgraded') return undefined as any
    return r ?? new Response(page, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  },
})
console.log('voice-jsx-ai demo on http://127.0.0.1:' + server.port)
