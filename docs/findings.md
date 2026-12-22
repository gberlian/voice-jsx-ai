# First-principles review

| Need | Now | Gap | Evidence |
|---|---|---|---|
| Fast first word | Lines are voiced while the person still speaks | If nothing was prepared, the voice is made only after the model call | End of speech to first audio, 200 ms model, 300 ms voice: **641 ms** prepared, **752 ms** written after (`scripts/latency.ts`) |
| Turn-taking | The model decides when to speak; no fixed silence | Depends on one model call per decision | ![[../src/mind.tsx#Mind]] |
| Talked over | Three words fade her out; a short remark does not | None found | tests/mind.test.ts |
| Memory | Short turns, folded older ones, notes, history, recall, checkpoint | None found | tests/store.test.ts |
| Modular speech | `Voice` is one method | Fish was the only provider; no retry or fallback; the page waits for the whole audio file (no streaming) | ![[../src/types.ts#Voice]] |
| Resilience | A provider error drops the line | A passing network error lost the line; a dropped socket ends the conversation and the page does not reconnect | `ws.onclose` in element.tsx |
| Simple API | `voiceServer({ voice, store })` | Good | README |

## Fixed here

![[../src/voice.ts#retryVoice]]

![[../src/voice.ts#fallbackVoice]]

![[../src/voice.ts#fakeVoice]]

## Open (on the board as decisions)

- Streaming audio: changes the `Voice` interface.
- Reconnecting a dropped socket with the conversation kept: changes the page protocol.
