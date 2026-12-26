# Voice measurements · 26 December 2026

## Real Chrome and Fish, scripted answers

Two rounds of ten Russian utterances per build. Each round ran the pause candidate, npm 0.2.2 and npm 0.1.0 on the same Mac. The candidate added the question/statement distinction; the later timer, held-answer, correction and browser fixes were **not** in these timings. A fresh final-build run with a fast live model is still needed.

| Milliseconds: median / worst (samples) | 0.1.0 | 0.2.2 | Pause candidate |
|---|---:|---:|---:|
| Last loud mic frame → first Fish end signal | 783 / 1052 (20) | 801 / 6042 (20) | 906 / 5765 (20) |
| First signal → first sound | 2691 / 3556 (20) | 226 / 2383 (18) | 1680 / 5174 (20) |
| Last loud frame → first sound | 3524 / 4560 (20) | 1128 / 5901 (20) | 3096 / 7387 (20) |
| Signal → sound, preloaded and released within 20 ms | — | 188 / 276 (9) | 161 / 361 (4) |
| Starts in a thinking pause | 0/6 | 3/6 | 0/6 |

- Milena speech, 16 kHz mic, real Fish recognition and synthesis, 800 ms scripted model, three-second silence setting. Headless Chrome measured the first non-silent decoded samples before a muted output, not sound at a physical speaker. Frame size 40 ms; analyser sampled every 5 ms. Not an iPhone test.
- The reference is the first eager or confirmed signal after speech, including for 0.1.0 which treated eager signals as drafts. Two 0.2.2 replies began before that signal; they count in total latency only. Each playback is paired with the server release by line number. One candidate reply started 7.387 seconds after speech, overlapping the next recording, not a second reply to it. Early starts count release decisions, not a previous reply still playing.
- Only 3/9 and 2/4 immediately released, preloaded lines beat 100 ms. Release to page command took a median 2 ms on 0.2.2 and 3 ms on the candidate across paired samples; from command to sound took 183 and 225 ms. Browser scheduling, buffering and silence in the audio are included. Waiting for confirmation also adds time: Fish confirmation followed speech by a median 3188 ms on the candidate. The machine was heavily loaded; separate network runs are not a controlled speed comparison. The older two server-only outliers lack traces; these runs cannot establish their exact causes.

## Real model, simulated speech and time

Two scripted languages, four synthetic inputs each. Same jsx-ai 0.24.1 and ChatGPT login, gpt-6-luna, manual model opportunities during a draft and after an unanswered final. No real voices, automatic silence loop or per-token API bill. A host label, not acoustic identification, marks the second speaker. The candidate included the timer and draft holds. The stale-number fix came **after** this test.

| Seven matching inputs, 105 simulated seconds | 0.1.0 | Candidate |
|---|---:|---:|
| Attempts / completed | 10 / 10 | 8 / 7 |
| Completed call median / worst | 26.64 / 60.80 s | 29.28 / 62.04 s |
| Interrupted a pause | 3/3 | 0/3 |
| Answered noise / other speaker | 0/1 · 1/1 | 0/1 · 0/1 |
| Requests without a relevant answer | 0/5 | 2/5 |
| Wrong topic after correction | 0/2 | 1/2 |
| Failed name/date or place/month recall | 0/2 | 0/2 |
| Model attempts per simulated hour | 343 | 274 |
| Reported input / output tokens per simulated hour | 12,529,200 / 561,086 | ≥9,281,691 / ≥380,229 |

- Four setup calls and 22 conversation attempts (12 baseline, 10 candidate), **26 total**. The first setup call supplied an empty prompt by mistake. The candidate timed out twice at 90 seconds. The first Russian turn was excluded on both sides: the candidate stopped before saving its data. Its text seeded the continuation without reissuing the call. The second timeout occurred during the Russian draft, with a reply on the final. Tokens include runtime overhead and cached input; timed-out usage is unknown. The package normally allows 12 seconds per call.
- The baseline played 11/13 synthesized lines across eight inputs. The candidate played 5/9 across the seven saved inputs (56%, below VelenieBot’s simulated 71% and the 80% target). Different denominators; not a production rate. No defensible dollar cost or proof of the $2/hour goal.
- The candidate greeted Tom instead of answering his moving question and gave packing advice after he switched to Portuguese. A regression test now proves a superseded held answer is discarded and cannot be selected by number. It does not prove a model will never write another irrelevant answer. Book recommendations were not checked for factual accuracy.

## Browser faults

In Chrome with local synthesized speech, scripted recognition and injected failures: interruption faded and cut the line; denying the microphone left playback running; tapping after blocked autoplay played once; a broken stream was cut; disconnecting after all chunks arrived preserved one completed line and resumed the session. This does not test missing chunks during reconnection, hardware permissions, iPhone volume or Safari decoding.

## Reproduce

On a Mac with Bun, Chrome, the installed browser skill, Milena and ffmpeg:

```sh
bun scripts/browser-faults.ts
# Uses the configured Fish proxy. Add --root /path/to/installed/voice-jsx-ai for another version.
bun scripts/browser.ts --turns 10 --json /tmp/voice-times.json
# Defaults to a stub. --live requires the approved ChatGPT login and Codex runtime alongside jsx-ai.
bun scripts/talk.ts
```
