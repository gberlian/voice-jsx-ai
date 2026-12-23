# Changelog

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
