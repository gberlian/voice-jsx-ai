# Upgrading 0.1.0 to 0.2.0

Set "voice-jsx-ai": "^0.2.4". Nothing else is required.

| Need | 0.2.0 |
|---|---|
| Streamed audio | give the voice a stream method; Fish has one |
| History, recall, checkpoint | voiceServer({ store: sqliteStore(path) }) |
| A reply must not be said after the words changed | throw new Rejected() from Mouth.play |
| Filter a line against corrections before it is voiced | vet: text => text or undefined |
| Drop every prepared line when words change | mind.invalidate() |
| One reply per turn | oneSayPerInput: true |
| Speak only confirmed text | forward early hints as drafts and send final on confirmation. In 0.2.4 an end event can release a fitting answer before confirmation: a question at once, a statement after settle ms of quiet. |

VelenieBot src/loop.ts parts replaced: invalidate() -> mind.invalidate(); the 'Superseded before playback' throws -> Rejected; the corrections filter in decide -> vet; one reply per turn -> oneSayPerInput. Still Velenie's own: methodology rules, path answers, practice mode, the pause hold.

Behaviour change: word-for-word history is 6 turns (was 16); pass shortTurns: 16 to keep the old value.

## Spending limits (0.2.1 or later)

Install jsx-ai@0.24.1 from npm.

```ts
import { failoverFromEnv } from 'jsx-ai'

const policy = failoverFromEnv()
voiceServer({ voice, call: { model: 'claude-haiku-5-5' }, mind: { llm: policy.callLLM } })
```

| Host | Does |
|---|---|
| Every app | sets its own JSX_AI_APP, JSX_AI_LEDGER, keys (JSX_AI_RELAY_KEY_FILE for the relay) and limits on the server; replies and memory shortening both count |
| Passes apiKey or retries in call | removes them: the policy refuses both |
| Has its own llm function | calls policy.callLLM there and passes on the options it receives |
| Shows its own errors | reads refused: true on the error event |
| Switches keys itself (VelenieBot) | removes that switching when the policy is on, so only one place decides |
