# Voice measurements · 26 December 2026

## 0.2.6 and 0.2.7: recognition cut off, voice requests unanswered

Real Chrome and Fish, the same scripted model, ten Russian utterances per run. The test cuts the first recognition session or leaves voice requests without an answer.

| Fault | Turns answered | Last loud frame → first sound, ms |
|---|---:|---|
| Recognition cut at 30 s, between phrases | 10/10 | median 2621, worst 5072 |
| The same cut, repeated | 10/10 | median 2623, worst 2648 |
| Recognition cut at 35 s, in the middle of a phrase | 10/10 | median 2716, worst 13415 |
| Every fourth voice request unanswered (4 of 17), 0.2.7 | 10/10 | the 4 affected turns 4072 to 4792, the other 6 925 to 2667 |

- The new recognition session opened 15 to 49 ms after the cut. The phrase cut in the middle was heard from its start, with one wrong word near its end.
- 5072 ms: Fish sent no early end signal and confirmed the phrase after 5 s. That signal was also missing in 29 of 258 turns without a cut.
- 13415 ms: the reply was released 0.9 s after the speech, and the page got the command to play it 12.3 s later. That command waits for Fish to start answering. The answer time itself was not logged in that run, so a stalled Fish request is the likely cause, not a proven one. 0.2.7 asks again after 2.5 s.
- In 260 recorded phrases Fish was never silent for more than 2.3 s while the person spoke; a session is replaced after 5 s of voice without an answer.
- Fish started to answer within 825 ms in all 24 lines timed alone.

## 0.2.5 against 0.2.4: speech that is paid for and never played

Real Chrome and Fish. The 800 ms scripted model replaces its reply after three new words. Five runs of ten Russian utterances per version.

| Milliseconds: median / worst (samples) | 0.2.4 | 0.2.5 |
|---|---:|---:|
| Voices requested from Fish | 104 | 72 |
| Replies played | 51 | 49 |
| Share of voices played | 49% | 68% |
| Started before the person finished | 0/50 | 0/50 |
| Last loud frame → first sound, statements | 2631 / 3999 (41) | 2634 / 3114 (41) |
| Last loud frame → first sound, questions | 1717 / 3713 (9) | 1669 / 2082 (9) |
| Turn recognised → first sound, reply ready | 31 / 1399 (44) | 34 / 548 (42) |
| Replies played while still being voiced | 5/50 | 9/50 |

- The versions mostly alternated; the last two 0.2.5 runs came one after the other. Load average 10 to 76 at the start of a run.
- The 0.2.5 run of the pauses set predates the last rule for questions. Left out: one run made before that rule on the set with questions, and one in which Fish returned nothing for 82 s and closed the session, so no turn was answered.
- Not measured with a real model. A pause longer than 1 s inside a statement still pays for a voice.
- Fish through the configured proxy, 12 lines of 33 to 98 characters: first audio 415 / 825 ms, whole line 1264 / 1526 ms (median / worst).

## 0.2.4 against 0.2.3: real Chrome and Fish, scripted answers

Three sets of ten Russian utterances per version; 23 of the 30 contain a thinking pause of up to 2.2 s.

| Milliseconds: median / worst (samples) | 0.2.3 | 0.2.4 |
|---|---:|---:|
| Turns where she started before the person finished | 13/28 | 0/30 |
| Turn recognised → first sound, reply ready | 134 / 1108 (28) | 29 / 415 (30) |
| Last loud frame → first sound, statements | 1926 / 3607 (25) | 2626 / 3371 (27) |
| Last loud frame → first sound, questions | 1157 / 1561 (3) | 952 / 1081 (3) |
| Last loud frame → Fish confirmation | 1462 / 3509 (28) | 1445 / 3514 (30) |

- The turn counts as recognised at different moments. 0.2.3: at the Fish confirmation of a statement. 0.2.4: when the microphone has been quiet for 2600 ms, or at the first Fish signal if that comes later. Both: at the first signal after a question. Compare total waiting time in the last-loud-frame rows.
- All 27 statements in 0.2.4 started under 100 ms; the three questions took 138, 373 and 415 ms. In each, three words had come since the model last read the question, so the prepared reply did not count as fitting until the model call already running kept it.
- Same harness and 800 ms scripted model as below. The 0.2.4 rows are the final code, run after the 0.2.3 runs, not alternating with them. Load average 3.3 to 12.5. Two 0.2.3 turns with microphone gaps are excluded.

The quiet wait after a statement, replayed offline over 60 recorded turns, 46 with a pause:

| settle, ms | Started too early | Last loud frame → start, median |
|---:|---:|---:|
| 1800 | 3/46 | 1805 |
| 2200 | 1/46 | 2202 |
| 2600 (default) | 0/46 | 2602 |
| 3000 | 0/46 | 3002 |

Pauses longer than 2.2 s were not tested.

## 0.2.4 with the real model, simulated speech and time

One run of the two conversations described below, gpt-6-luna through the ChatGPT login: 10 calls, no timeouts, median 14.8 s, worst 26.6 s. All 6 requests got a relevant answer; noise and the other speaker got none; no pause was interrupted; name, date, place and month were recalled. 6 of 11 voiced lines were played (55%). One run does not separate the package from the model's variation.

## Earlier builds: real Chrome and Fish, scripted answers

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

## Earlier builds: real model, simulated speech and time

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
# Uses the configured Fish proxy. Sentence sets: --set speech, pauses or fresh. Add --root /path/to/installed/voice-jsx-ai for another version.
bun scripts/browser.ts --turns 10 --json /tmp/voice-times.json
# --rewrite: the model replaces its replies. --drop 30: recognition is cut off after 30 s. --stall 4: every fourth voice request is never answered.
bun scripts/browser.ts --turns 10 --rewrite --drop 30
# Defaults to a stub. --live requires the approved ChatGPT login and Codex runtime alongside jsx-ai.
bun scripts/talk.ts
```
