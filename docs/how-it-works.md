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

> **not found:** `@voice-jsx-ai/src/mind.tsx#MindOptions` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## The rules the model gets

> **not found:** `@voice-jsx-ai/src/mind.tsx#RULES` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

Added when the host gives tools:

> **not found:** `@voice-jsx-ai/src/mind.tsx#TOOL_RULES` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## The tools it acts with

> **not found:** `@voice-jsx-ai/src/mind.tsx#Tools` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Hearing

> **not found:** `@voice-jsx-ai/src/mind.tsx#hear` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## One call

> **not found:** `@voice-jsx-ai/src/mind.tsx#think` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## The moment as the model sees it

> **not found:** `@voice-jsx-ai/src/mind.tsx#scene` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Carrying out its tool calls

> **not found:** `@voice-jsx-ai/src/mind.tsx#act` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Preparing and speaking a line

> **not found:** `@voice-jsx-ai/src/mind.tsx#prepare` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## A line that speaks by itself

> **not found:** `@voice-jsx-ai/src/mind.tsx#release` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

> **not found:** `@voice-jsx-ai/src/mind.tsx#due` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Tools of the host

> **not found:** `@voice-jsx-ai/src/types.ts#Tool` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

> **not found:** `@voice-jsx-ai/src/mind.tsx#use` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

The included weather tool:

> **not found:** `@voice-jsx-ai/src/tools.ts#weather` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Memory

| Memory | Kept as | Code |
|---|---|---|
| Long-term | one Markdown file per person, written by `remember`, condensed over 3000 characters | below, `src/memory.ts` |
| Short-term | the newest turns word for word, older ones folded into a summary | below |

> **not found:** `@voice-jsx-ai/src/mind.tsx#condense` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## When the next call comes

> **not found:** `@voice-jsx-ai/src/mind.tsx#round` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

No call is made after a lasting refusal until the person finishes another phrase:

> **not found:** `@voice-jsx-ai/src/mind.tsx#refusal` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Server and socket

| Page sends | Server sends |
|---|---|
| `hello`, `mic`, audio frames, `draft`, `final`, `played` | `ready`, `say` (text and audio), `stop`, `mind` (every event of the loop) |

> **not found:** `@voice-jsx-ai/src/server.ts#voiceServer` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

## Fish Audio

> **not found:** `@voice-jsx-ai/src/fish.ts#fishVoice` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

> **not found:** `@voice-jsx-ai/src/fish.ts#fishEar` (headings, phrases and block ids work in Markdown files only; use #L10-L20)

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
