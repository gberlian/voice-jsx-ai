# Changelog

## 0.2.8
- Fixes a delay added in 0.2.5: when recognition adds the question mark only at the end of the phrase, the voice of the reply was requested only when it had to start. A phrase worded as a question (Russian and English) now gets its reply voiced at once.
- Breaking: none.

## 0.2.7
- A voice that has not started to arrive after 2.5 s (new option voiceAnswer) is asked for again. The first answer is used and the other request is cancelled. Before, one unanswered request could keep her silent for up to 2 minutes. A voice without stream gets 10 s.
- After three requests without an answer the line counts as not heard and the agent is told so.
- A streamed line whose voice fails before any audio is reported as unheard, not as said and cut off.
- promptVoice(voice) gives the same outside Mind.
- Breaking: none.

## 0.2.6
- When live recognition closes in the middle of a conversation, voiceServer opens a new session at once and sends it the audio of the unfinished phrase again (up to 8 s). Before, she heard nothing more until the page reconnected. Repeated failures wait 0.5 s to 30 s between attempts, and the third in a row is reported.
- A session that takes 5 s of voice without any answer is replaced.
- The closed event of an ear has an optional refused: true, after which no new session is opened. Fish sets it for settings it does not accept and for a spent key limit.
- steadyEar(ear) gives the same to a host that runs Mind without voiceServer.
- Breaking: none.

## 0.2.5
- In the middle of a statement the voice of a prepared reply is made only after settle - 1600 ms of quiet in the microphone (1 s by default), and only if the reply still fits. A reply the person talks past costs no speech. A reply to a question is voiced at once, as before.
- New event voiced: the voice of a line is being made. prepared now means only that the line is written, and Mouth.preload is called when its voice is started.
- Without a microphone level, or with settle of 1600 or less, every line is voiced at once, as before.
- Breaking: none.

## 0.2.4
- After a statement a prepared reply that still fits starts once the microphone has been quiet for settle ms (new option, default 2600), before or after recognition confirms the phrase. Before, it started at the confirmation, even when the person was already speaking again. Where recognition confirms sooner than settle, statements are answered later than in 0.2.3; a shorter settle answers sooner and interrupts more thinking pauses.
- A question is still answered at the first end signal, as soon as the microphone is quiet.
- The page decodes a prepared line ahead of time and skips the silence at its start.
- A turn that ends while the model is still writing no longer needs a second call when the reply fits.
- mind.sound(active, ago): a host that runs Mind without voiceServer reports the microphone level. Without it a statement waits for confirmation, as before.
- Breaking: none.

## 0.2.3
- An early end after a statement holds automatic playback for confirmation. A punctuated question can release a fitting reply immediately. A new say during a draft is held unless explicitly interrupting or acknowledging a barge-in. Superseded held lines are discarded.
- Microphone failure leaves playback connected. A tap can start the original blocked stream; a socket drop after its last chunk no longer marks the line cut.
- No required API change. Custom recognizers should send final after end, including for statements.

## 0.2.2
- A used-up shared subscription, reported by the relay, stops model calls until the next finished phrase, like the other lasting refusals.
- shortEcho(text, own): a host decides whether a short phrase is her own voice coming back or an answer that repeats her words. Off by default.
- An answer that is only a number (25) is heard.
- A line that differs from the last one only in a number is spoken instead of being dropped as a repeat.
- Breaking: none.

## 0.2.1
- After a refusal that asking again will not change (no credit, a limit reached, a rejected key) the agent makes no model call until the person finishes another phrase. Before, it asked again on every step of the silence schedule. Timeouts, overload and rate limits are handled as before.
- While refused, older sentences and long-term notes are kept whole instead of being cut.
- The error event carries refused: true, and refusal(error) is exported. The page shows a plain sentence instead of the billing message.
- jsx-ai 0.24 is accepted, so a host and this package can share one copy.
- Breaking: none.

## 0.2.0
- Message history, recall, checkpoint, forget (opt-in store).
- Speech providers: retryVoice, fallbackVoice, fakeVoice.
- Streaming: optional Voice.stream; Fish streams; the page plays from the first chunk; a stream is retried or handed over only before its first chunk.
- Reconnect: the page reopens a dropped socket; the server keeps the conversation 60 s for the same person.
- A line that never sounded is reported as not heard and is not stored as said; a hanging line is released after 2 min.
- Interjections («ах», «угу», «мм») neither interrupt nor trigger a reply; mainSpeaker hook (off by default).
- A prepared reply starts at the end of the turn without a model call; words that change the meaning block it; Fish's early end-of-turn signal reaches the agent.
- Listening prompts carry a short running state instead of all earlier turns; shortTurns default 16 -> 6 (older turns are summarized sooner).
- Every finished question gets an answer after a failed model call or a discarded draft.
- Prepared audio is sent to the page before the line is spoken (optional Mouth.preload, Mouth.discard).
- Host options: vet(text), Mind.invalidate(), Rejected (throw from Mouth.play: no trace, not said, not unheard).
- Breaking: none for 0.1.0 hosts; all additions are optional.
