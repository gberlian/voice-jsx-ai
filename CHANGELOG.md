# Changelog

## 0.2.0
- Message history, recall, checkpoint, forget (opt-in store).
- Speech providers: retryVoice, fallbackVoice, fakeVoice.
- Streaming: optional Voice.stream; Fish streams; the page plays from the first chunk; a stream is retried or handed over only before its first chunk.
- Reconnect: the page reopens a dropped socket; the server keeps the conversation 60 s for the same person.
