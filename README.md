# voice-jsx-ai

A voice agent as a [jsx-ai](https://github.com/7flash/jsx-ai) loop. The model is called again and again while the person speaks. It prepares lines ahead with tools, their voice is made before they are needed, and it decides itself when a line is spoken. Speech providers are modules; Fish Audio is included.

## Install

```sh
bun add voice-jsx-ai
```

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
| `say(line or text, over?)` | select a prepared line or write a new one; use over to interrupt |
| `drop(line)` | a prepared line is removed |
| `stop()` | its own voice stops |
| `remember(note)` | a fact goes to long-term memory |
| `think(thought)` | reasoning carried to the next calls |
| `wait(seconds)` | when to look again in silence |

A draft is not a confirmed turn. A new reply written during a draft is held unless explicitly interrupting or acknowledging an interruption. An early end with a question mark can release a fitting answer. After a statement a fitting reply starts once the microphone has been quiet for `settle` ms (default 2600), even before confirmation; the server measures that quiet from the microphone audio. A shorter `settle` answers sooner and interrupts more thinking pauses. In the middle of a statement the voice of a prepared reply is made only after `settle` - 1600 ms of quiet, so a reply the person talks past costs no speech; a reply to a question is voiced at once, recognised by its question mark or, in Russian and English, by its wording. With `settle` of 1600 or less, or without a microphone level, every line is voiced at once. A host that runs `Mind` without `voiceServer` reports the microphone with `mind.sound(active, ago)`, where `ago` is the ms since the last loud sound; without it a statement waits for confirmation. Custom ears should send a final event after the early end. `voiceServer` opens a new recognition session when one closes or stays silent for 5 s of voice, and the new one hears the unfinished phrase again; an ear that sends `closed` with `refused: true` is not opened again. A host that runs `Mind` itself wraps its ear in `steadyEar(ear)`. The silence timer remains available to ears without early signals.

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
  call: { model: 'claude-haiku-5-5' } // jsx-ai call options, passed unchanged to every model call
})

Bun.serve({
  websocket: voice.websocket,
  async fetch(req, server) {
    const r = await voice.handle(req, server)   // .../voice and .../voice-agent.js
    return r === 'upgraded' ? undefined : r ?? new Response('Not found', { status: 404 })
  },
})
```

For turn-by-turn assistants, set `mind: { oneSayPerInput: true }` in `voiceServer` (or `oneSayPerInput: true` in `new Mind`). The model gets one `say` at startup and one per accepted input. Tool results, playback completion, and `wait` do not grant another `say`. The existing input threshold and `after_silence` playback are unchanged. Off by default.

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

## Tools

Give the agent tools of your own. The model calls them like its own; a result arrives in its following calls, and it answers from it.

```ts
import { essentials, weather } from 'voice-jsx-ai/tools'

voiceServer({
  voice: fishVoice(),
  tools: [
    ...essentials(),                  // now, weather, wikipedia, web_search, read_page; no keys
    {
      name: 'orders',
      description: 'Orders of this customer',
      params: { status: { type: 'string', description: 'open or closed' } },
      run: async ({ status }, signal) => JSON.stringify(await loadOrders(status, signal)),
    },
  ],
})
```

## Providers

```ts
interface Voice {
  speak(text: string, signal?: AbortSignal): Promise<{ bytes: Uint8Array; mime: string }>
  stream?(text: string, signal?: AbortSignal): Promise<{ mime: string; chunks: AsyncIterable<Uint8Array> }>  // optional: playback starts on the first chunk
}
interface Ear { open(o: { rate: number; on(e: EarEvent): void }): { audio(pcm: Uint8Array): void; close(): void } }
interface Memory { read(): Promise<string>; write(text: string): Promise<void> }
```

| Fish Audio | Function | Model |
|---|---|---|
| Text to speech | `fishVoice({ model, voice, speed, language })` | `s2.1-pro-free` by default (no credit needed); `drama-3` for the expressive paid voice |
| Live recognition | `fishEar({ model, language })` | `transcribe-stream-2` |
| One recording | `fishTranscribe(blob, { model, language })` | `transcribe-2-pro` |

A voice that has not started to arrive after `voiceAnswer` ms (default 2500; four times that for a voice without `stream`) is asked for again, up to three requests in all. The first answer is played and the others are cancelled. If none comes, the agent is told that the person heard nothing.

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

The Fish modules take the address of a proxy to a Fish Audio subscription and a key that proxy issued:

```ts
fishVoice({ baseUrl: 'https://voice.example.com', apiKey: key })   // or FISH_API_URL and FISH_API_KEY
```

## Run

```bash
bun install
bun test
bun examples/speak.ts Hello > hello.mp3   # Fish Audio in one call
bun examples/loop.ts                      # a conversation as a timeline in the terminal
bun examples/server.ts                    # the page with the element
```

The model comes from jsx-ai configuration (`JSX_AI_MODEL`, and `ANTHROPIC_API_KEY` or `JSX_AI_ANTHROPIC_AUTH=claude-code`).

## History, recall, checkpoint

```ts
const store = sqliteStore('people.db')
voiceServer({ voice, store })   // stores turns, gives the agent recall and checkpoint
store.restore('anna')           // undo a bad rewrite
store.forget('anna')            // delete everything about a person
```
