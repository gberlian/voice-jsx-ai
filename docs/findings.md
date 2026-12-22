# First-principles review

| Need | Now | Evidence |
|---|---|---|
| Fast first word | Lines are voiced while the person speaks; audio plays from its first chunk | `scripts/latency.ts`, table below |
| Turn-taking | The model decides when to speak; no fixed silence | ![[../src/mind.tsx#Mind]] |
| Talked over | Three words fade her out, mid-stream too; a short remark does not | tests/mind.test.ts |
| Memory | Short turns, folded older ones, notes, history, recall, checkpoint | tests/store.test.ts |
| Modular speech | `Voice`: `speak` required, `stream` optional; retry and fallback never repeat heard audio | ![[../src/types.ts#Voice]] |
| Resilience | The page reopens a dropped socket; the same person resumes for 60 s | tests/stream.test.ts |
| Simple API | `voiceServer({ voice, store })` | README |

## Time from end of speech to first audio (200 ms model, 300 ms speech)

| Case | Whole file | Streamed |
|---|---|---|
| Line prepared during speech | 204 ms | 211 ms |
| Line written after speech | 745 ms | 523 ms |

Streaming removes all of the speech time except its first chunk. Real Fish was not measured: no Fish key is configured here.

## Providers

![[../src/voice.ts#retryVoice]]

![[../src/voice.ts#fallbackVoice]]

![[../src/voice.ts#fakeVoice]]

## Open

- Real Fish timing needs a key.
- The page's chunked playback is not tested in a browser here.
