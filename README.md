# voice-jsx-ai

A voice agent as a [jsx-ai](https://github.com/7flash/jsx-ai) loop. The model is called again and again while the person speaks. It prepares lines ahead with tools, their voice is made at once, and it decides itself when a line is spoken. Speech providers are modules; Fish Audio is included.

## The loop

Every call shows the model:

| Part | Content |
|---|---|
| Long-term memory | what it kept about this person in earlier conversations |
| Short-term memory | the turns of this conversation; older ones folded into a summary |
| Now | the unfinished phrase, seconds since the last word, whether its own voice is playing |
| Prepared lines | each with its number, its age and the words heard since |
| Thoughts | its own last sentences of reasoning |

It answers with tools:

| Tool | Effect |
|---|---|
| `prepare(text, after_silence?)` | a line is written and its voice made; with `after_silence` it speaks by itself after that many seconds of silence |
| `say(line or text, over?)` | a prepared line, or a new one, is spoken now |
| `drop(line)` | a prepared line is removed |
| `stop()` | its own voice stops |
| `remember(note)` | a fact goes to long-term memory |
| `think(thought)` | reasoning carried to the next calls |
| `wait(seconds)` | when to look again in silence |

No pause length and no expiry time is fixed in code. Two guards remain: a `say` decided before the person went on is held, and a line speaks by itself only after a call has seen every word heard so far.

## Server

```ts
import { fileMemory } from 'voice-jsx-ai'
import { fishEar, fishVoice } from 'voice-jsx-ai/fish'
import { voiceServer } from 'voice-jsx-ai/server'

const voice = voiceServer({
  voice: fishVoice(),                 // FISH_API_KEY, FISH_VOICE_ID, FISH_TTS_MODEL
  ear: fishEar(),                     // leave out: the page recognizes speech itself
  memory: fileMemory('memory'),       // one Markdown file per person
  instructions: 'You are a patient language tutor.',
  call: { model: 'claude-haiku-5-5' } // jsx-ai call options
})

Bun.serve({
  websocket: voice.websocket,
  async fetch(req, server) {
    const r = await voice.handle(req, server)   // .../voice and .../voice-agent.js
    return r === 'upgraded' ? undefined : r ?? new Response('Not found', { status: 404 })
  },
})
```

## Page

```html
<voice-agent src='wss://your-host/voice'></voice-agent>
<script type='module' src='https://your-host/voice-agent.js'></script>
```

| Attribute | Meaning |
|---|---|
| `src` | the socket; by default `voice` beside the script |
| `debug` | shows the prepared lines and the last thought |
| `lang` | language for recognition by the page |
| `user` | whose long-term memory; by default an id kept in the browser |

The element dispatches every event of the agent as `voice` with the event in `detail` (`heard`, `thought`, `prepared`, `dropped`, `held`, `saying`, `said`, `remembered`, `call`, `error`).

## Providers

```ts
interface Voice { speak(text: string, signal?: AbortSignal): Promise<{ bytes: Uint8Array; mime: string }> }
interface Ear { open(o: { rate: number; on(e: EarEvent): void }): { audio(pcm: Uint8Array): void; close(): void } }
interface Memory { read(): Promise<string>; write(text: string): Promise<void> }
```

| Fish Audio | Function | Model |
|---|---|---|
| Text to speech | `fishVoice({ model, voice, speed, language })` | `s2.1-pro-free` by default (no credit needed); `drama-3` for the expressive paid voice |
| Live recognition | `fishEar({ model, language })` | `transcribe-stream-2` |
| One recording | `fishTranscribe(blob, { model, language })` | `transcribe-2-pro` |

## Without a page

```ts
import { Mind } from 'voice-jsx-ai'
import { fishVoice } from 'voice-jsx-ai/fish'

const mind = new Mind({
  voice: fishVoice(),
  mouth: { play: async (line, audio) => { await playSomewhere(audio.bytes); return 'done' }, stop() {} },
  on: event => console.log(event),
})
await mind.start()
mind.hear({ type: 'draft', text: 'I was thinking' })           // the unfinished phrase, as it grows
mind.hear({ type: 'final', text: 'I was thinking of moving.' }) // sealed
```

## Proxy

One Fish Audio subscription for several machines: the proxy holds the key, each caller holds an access token.

```ts
import { fishProxy } from 'voice-jsx-ai/proxy'

const proxy = fishProxy()   // FISH_API_KEY and FISH_PROXY_TOKEN (comma separated for several callers)
Bun.serve({
  idleTimeout: 120,
  websocket: proxy.websocket,
  async fetch(req, server) {
    const r = await proxy.handle(req, server)
    return r === 'upgraded' ? undefined : r
  },
})
```

A caller uses it as Fish Audio itself, with the token in place of the key:

```ts
fishVoice({ baseUrl: 'https://voice.example.com', apiKey: token })   // or FISH_API_URL and FISH_API_KEY
```

| Passed to Fish Audio | |
|---|---|
| `POST /v1/tts` | text to speech |
| `POST /v1/asr` | recognition of a recording |
| `WS /v1/asr/realtime` | live recognition |
| `WS /v1/tts/live` | live speech |
| `GET /model`, `GET /model/:id` | voices |

Anything else answers 404, a missing or wrong token 401.

## Run

```bash
bun install
bun test
bun examples/speak.ts Hello > hello.mp3   # Fish Audio in one call
bun examples/loop.ts                      # a conversation as a timeline in the terminal
bun examples/server.ts                    # the page with the element
```

The model comes from jsx-ai configuration (`JSX_AI_MODEL`, and `ANTHROPIC_API_KEY` or `JSX_AI_ANTHROPIC_AUTH=claude-code`).
