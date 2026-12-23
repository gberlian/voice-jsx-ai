# Upgrading 0.1.0 to 0.2.0

Set "voice-jsx-ai": "^0.2.0". Nothing else is required.

| Need | 0.2.0 |
|---|---|
| Streamed audio | give the voice a stream method; Fish has one |
| History, recall, checkpoint | voiceServer({ store: sqliteStore(path) }) |
| A reply must not be said after the words changed | throw new Rejected() from Mouth.play |
| Filter a line against corrections before it is voiced | vet: text => text or undefined |
| Drop every prepared line when words change | mind.invalidate() |
| One reply per turn | oneSayPerInput: true |
| Speak only confirmed text | prepared lines release on the end-of-turn signal; changed meaning blocks them |

VelenieBot src/loop.ts parts replaced: invalidate() -> mind.invalidate(); the 'Superseded before playback' throws -> Rejected; the corrections filter in decide -> vet; one reply per turn -> oneSayPerInput. Still Velenie's own: methodology rules, path answers, practice mode, the pause hold.

Behaviour change: word-for-word history is 6 turns (was 16); pass shortTurns: 16 to keep the old value.
