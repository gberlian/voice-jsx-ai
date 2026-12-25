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

![[../src/mind.tsx#MindOptions]]

## The rules the model gets

![[../src/mind.tsx#RULES]]

Added when the host gives tools:

![[../src/mind.tsx#TOOL_RULES]]

## The tools it acts with

![[../src/mind.tsx#Tools]]

## Hearing

![[../src/mind.tsx#hear]]

## One call

![[../src/mind.tsx#think]]

## The moment as the model sees it

![[../src/mind.tsx#scene]]

## Carrying out its tool calls

![[../src/mind.tsx#act]]

## Preparing and speaking a line

![[../src/mind.tsx#prepare]]

## A line that speaks by itself

![[../src/mind.tsx#release]]

![[../src/mind.tsx#due]]

## Tools of the host

![[../src/types.ts#Tool]]

![[../src/mind.tsx#use]]

The included weather tool:

![[../src/tools.ts#weather]]

## Memory

| Memory | Kept as | Code |
|---|---|---|
| Long-term | one Markdown file per person, written by `remember`, condensed over 3000 characters | below, `src/memory.ts` |
| Short-term | the newest turns word for word, older ones folded into a summary | below |

![[../src/mind.tsx#condense]]

## When the next call comes

![[../src/mind.tsx#round]]

No call is made after a lasting refusal until the person finishes another phrase:

![[../src/mind.tsx#refusal]]

## Server and socket

| Page sends | Server sends |
|---|---|
| `hello`, `mic`, audio frames, `draft`, `final`, `played` | `ready`, `say` (text and audio), `stop`, `mind` (every event of the loop) |

![[../src/server.ts#voiceServer]]

## Fish Audio

![[../src/fish.ts#fishVoice]]

![[../src/fish.ts#fishEar]]

## The demo

![[../examples/server.ts]]
