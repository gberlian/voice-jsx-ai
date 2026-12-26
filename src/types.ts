export type Audio = { bytes: Uint8Array; mime: string }

/** Text to speech. Fish Audio is one implementation; anything that returns audio for a text fits. */
/** Audio that arrives in pieces; the first piece can be played while the rest is still being made. */
export type AudioStream = { mime: string; chunks: AsyncIterable<Uint8Array> }

/** Text to speech. speak is required; stream is optional and lets the page start playing on the first chunk. */
export interface Voice {
  speak(text: string, signal?: AbortSignal): Promise<Audio>
  stream?(text: string, signal?: AbortSignal): Promise<AudioStream>
}

export type EarEvent = { type: 'speech' } | { type: 'end'; text: string } | { type: 'draft' | 'final'; text: string } | { type: 'closed'; reason: string; /** The provider will not accept a new session either. */ refused?: true }
export interface EarSession { audio(pcm: Uint8Array): void; close(): void }
/** Live speech recognition over 16-bit mono PCM. A draft is the whole unfinished phrase, a final seals it. */
export interface Ear { open(o: { rate: number; on(e: EarEvent): void }): EarSession }

/** Long-term memory: one text per person that outlives the conversation. */
export interface Memory { read(): Promise<string>; write(text: string): Promise<void> }

/** A line the agent has prepared: its voice is being made or is ready. */
export type Line = {
  id: number; text: string; at: number
  /** Words heard from the person when it was prepared. */
  mark: number
  /** The latest state of the person's words a call has seen this line with. */
  seen: number
  /** The person's words as the last call saw them with this line. */
  saw?: string[]
  /** Seconds of silence after which it speaks by itself. */
  after?: number
  state: 'ready' | 'queued' | 'speaking' | 'spoken' | 'dropped'
  audio: Promise<Audio>
  /** The same audio as it arrives, when the voice and the mouth both stream. */
  stream?: { mime: Promise<string>; chunks(): AsyncIterable<Uint8Array> }
  /** Starts making its voice; absent once started. audio and stream wait for it. */
  make?(): void
  cancel(): void
}

/** Where a line is played. Resolves when it was played to the end (done) or stopped (cut). */
export interface Mouth {
  play(line: Line, audio: Audio): Promise<'done' | 'cut' | 'failed'>
  /** Optional: plays the line from its first chunk on. */
  playStream?(line: Line, stream: NonNullable<Line['stream']>): Promise<'done' | 'cut' | 'failed'>
  /** Optional: the voice of a prepared line is being made; send its audio to the player now so playing it later only has to start it. */
  preload?(line: Line): void
  /** Optional: a prepared line was dropped; the player forgets its audio. */
  discard?(id: number): void
  stop(): void
}

export type Turn = { who: 'person' | 'agent'; text: string; at: number }

export type MindEvent =
  | { type: 'heard'; text: string; final: boolean }
  | { type: 'thinking' }
  | { type: 'call'; ms: number; input: number; output: number; scene: string; calls: { name: string; args: any }[]; text: string }
  | { type: 'system'; text: string }
  | { type: 'thought'; text: string }
  | { type: 'prepared' | 'voiced' | 'dropped' | 'held' | 'saying'; id: number; text: string; after?: number }
  | { type: 'said'; id: number; text: string; cut: boolean }
  | { type: 'unheard'; id: number; text: string; reason: string }
  | { type: 'remembered'; note: string }
  | { type: 'tool'; name: string; args: any; result: string; ms: number; failed: boolean }
  /** refused: the model will not answer for now (no credit, a limit reached); it is asked again after the person's next finished phrase. */
  | { type: 'error'; text: string; refused?: true }

/** A tool of your own for the agent: what it is for, what it takes, and the function that runs it and returns text. */
export type Tool = {
  name: string
  description: string
  params?: Record<string, { type: 'string' | 'number' | 'boolean'; description: string; required?: boolean }>
  run(args: Record<string, any>, signal: AbortSignal): Promise<string> | string
}

export type Recall = { query?: string; from?: number; to?: number; who?: 'person' | 'agent'; limit?: number }
/** The messages of one person: every finished turn is added, and the agent searches them. A cut-off line is stored as cut. */
export interface HistoryView {
  add(m: { who: 'person' | 'agent'; text: string; cut?: boolean; at: number }): Promise<void>
  /** Dated excerpts with the messages around each hit, newest first. */
  search(q: Recall): Promise<string[]>
}
