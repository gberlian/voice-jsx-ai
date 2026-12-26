import { promptVoice, tee } from './voice'
// @jsxImportSource jsx-ai
import { callLLM } from 'jsx-ai'
import type { CallOptions } from 'jsx-ai'
import { recallTool } from './store'
import type { HistoryView, EarEvent, Line, Memory, MindEvent, Mouth, Turn, Voice } from './types'

type Reply = { text: string; toolCalls: readonly { name: string; args: any }[]; usage?: { inputTokens: number; outputTokens: number } }
import type { Tool } from './types'
const fillers = /^(?:а+х*|о+х*|э+х*|м+|хм+|угу|ага|uh+|um+|hmm+|mhm+|вдох|выдох|шум|дыхание|breath|noise|music|музыка)$/iu
const shortAnswer = /^(?:да|нет|стоп|подожди|yes|no|stop|wait)$/iu
/** ignore: not speech; interrupt: takes the turn from her voice; accept: heard, does not stop her. */
export const voiceInput = (text: string, final: boolean, bargeWords = 3) => {
  const w = words(text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' '))
  if (!w.length || w.every(x => fillers.test(x))) return 'ignore' as const
  return w.length >= (final ? 2 : bargeWords) || (w.length === 1 && shortAnswer.test(w[0]!)) ? 'interrupt' as const : 'accept' as const
}

const PASSING = new Set(['REQUEST_TIMEOUT', 'NETWORK_ERROR', 'INVALID_RESPONSE', 'ABORTED', 'RUNTIME_ERROR'])
/** A refusal that asking again will not change: no credit, a spending or subscription limit, a rejected key or request. Timeouts, overload and rate limits pass by themselves. */
export function refusal(e: unknown) {
  const { status, relayReason } = (e ?? {}) as { status?: unknown; relayReason?: unknown }
  // The subscription relay answers 429 for these too, but they last for hours.
  if (relayReason === 'subscription_quota' || relayReason === 'subscription_reserve') return true
  if (typeof status === 'number') return status >= 400 && status < 500 && ![408, 409, 425, 429].includes(status)
  // By class name, not instanceof: the host may call the model through its own copy of jsx-ai.
  for (let p = e instanceof Error ? Object.getPrototypeOf(e) : null; p; p = Object.getPrototypeOf(p)) if (p.constructor?.name === 'JsxAiError') return !PASSING.has((e as { code?: string }).code ?? '')
  return false
}

export type Model = (tree: any, options?: CallOptions) => Promise<Reply>

export type MindOptions = {
  voice: Voice
  mouth: Mouth
  /** Who the agent is and what it is for. A function is read again before every model call, so its text can change mid-conversation. */
  instructions?: string | (() => string)
  /** Your own tools (weather, search, your API). The model calls them like its own; each result is shown to it in the following calls. */
  tools?: Tool[]
  /** Longest a tool may run, ms (default 15000). */
  toolTimeout?: number
  /** Long-term memory of this person. */
  memory?: Memory
  /** Every finished turn is stored here and the agent gets a recall tool over it. */
  history?: HistoryView
  /** The agent rewrites its whole memory with checkpoint; it replaces remember and automatic condensing. */
  checkpoint?: boolean
  /** Lets the host say whether a phrase belongs to the main speaker. Default: every phrase does; the package stores no voice prints. */
  mainSpeaker?: (text: string, final: boolean) => boolean
  /** Longest a line may take to play before it counts as not heard, ms (default 120000). */
  lineTimeout?: number
  /** A voice that has not started to arrive after this long is asked for again, ms (default 2500). */
  voiceAnswer?: number
  /** jsx-ai call options (model, timeouts, spending policy), passed unchanged to every model call. */
  call?: CallOptions
  /** The model call; tests pass a scripted one. */
  llm?: Model
  on?: (e: MindEvent) => void
  now?: () => number
  /** Turns kept word for word; older ones are folded (default 16). */
  shortTurns?: number
  /** Size the long-term memory is condensed to, in characters (default 3000). */
  memoryChars?: number
  /** Least time between two calls, ms (default 400); a function is read before every call. */
  pace?: number | (() => number)
  /** Words the person says over her voice that make it fade out and give them the turn (default 3; a finished phrase of 2 does too). */
  bargeWords?: number
  /** After a heard word, how long to wait for more words before the call, ms (default 0: at once); each new word starts the wait again. */
  gather?: number | (() => number)
  /** After a statement, how long the microphone must be quiet before a prepared reply starts, ms (default 2600). Shorter answers sooner and interrupts more thinking pauses. Questions do not wait; without sound() nothing does. */
  settle?: number
  /** New words a draft needs before it calls the model (default 3); a finished phrase calls at once. */
  minWords?: number
  /** Allow only one model say per accepted input (or at startup). Scheduled prepared lines still play. Default false. */
  oneSayPerInput?: boolean
  /** The waits between calls in silence, one after another, ms (default 800, 1500, 3000, 6000, 12000, 30000); the model's wait replaces one. */
  backoff?: number[] | (() => number[])
  /** With nothing heard or said for this long the loop sleeps until the next word, ms (default 600000). */
  idle?: number
  /** false: nothing runs by timer; call think() and release() yourself. */
  auto?: boolean
  /** Decides whether a phrase of up to 4 words is her own voice coming back through the microphone (true: ignored); own is her line. Default: 70% of its words are in her line. */
  shortEcho?: (text: string, own: string) => boolean
  /** Checked before a line is voiced: return the text to use, or undefined to drop it (e.g. against the person's corrections). */
  vet?: (text: string) => string | undefined
}

/** A mouth throws this from play() when the line must not sound after all: it is dropped without a trace, not counted as said or as unheard. */
export class Rejected extends Error { constructor(m = 'Superseded before playback') { super(m); this.name = 'Rejected' } }

const NL = `
`
const TOOL_RULES = `Some of your tools bring information from outside. Their result is not part of the call that asked for it: it appears under “Results of your tools” in a following call. While one runs you may say one short line that you are checking. Answer from the result once it is there, and never guess what it will be. Do not ask again for what is running or has come.`
const RULES = `You are in a live voice conversation, and you are not asked once per message. You are called again and again: while the person is still speaking, in their pauses and in silence. Every call shows the conversation, what the person is saying right now, how long ago their last word was, the lines you have prepared and whether your voice is playing.

You act only through tools; call several at once when needed.
- While the person is talking, prepare the line you would say if they stopped here. Its voice is made ahead, so it starts without delay later. Replace it (drop, then prepare) only when their words have moved away from it; a line that still fits is kept, not rewritten. Prepared lines never expire by themselves: you keep them fitting or drop them.
- You decide when to speak. No pause length is fixed: a finished question deserves an answer within half a second, a person thinking aloud deserves a few seconds of room. Either give a prepared line after_silence (it speaks by itself once they have been quiet that long, with no further call), or call say when you see that the moment has come. When their phrase is finished and a prepared line fits, say it in that same call. A line written before their last words fits only if it answers what they want now: when they went on, asked something or changed their mind, drop it and say a new one.
- Do not speak in the middle of their phrase unless it matters; then use say with over=true.
- If they talk over your voice and want the turn, call stop.
- When the person asked you to lead something (a meditation, a breathing practice, a story, an exercise), their silence means they are following you, not that you should wait for them. After each of your lines prepare the next one with after_silence set to the pause the practice needs (a few seconds; longer for a breath or a silence you announced), and keep going line after line until they speak to you or ask you to stop. If they say a few words and trail off, give them a few seconds, then go on with what you lead. Do not ask them to continue and do not fall back to waiting.
- When there is nothing to do, call wait with the seconds after which you want to look again.
- remember keeps a fact about the person for later conversations. think keeps one sentence of reasoning for your next call.
A new line gets its number only after the call that prepared it: to speak at once what is not prepared yet, use say with text.
Lines are heard, not read: plain spoken words, no lists or markup, one to three sentences, in the language the person speaks. Never prepare what you have already said or prepared.`

const Tools = ({ cp }: { cp?: boolean }) => <>
  <tool name='prepare' description='Write a line you may say soon. Its voice is made ahead.'>
    <param name='text' type='string' required>The line, as it will be spoken</param>
    <param name='after_silence' type='number'>Seconds of silence after which the line speaks by itself. Leave out to decide later with say.</param>
  </tool>
  <tool name='say' description='Speak now: a prepared line by its number, or a new text.'>
    <param name='line' type='number'>Number of a prepared line</param>
    <param name='text' type='string'>A new line, when no prepared one fits</param>
    <param name='over' type='boolean'>true to speak although the person is talking</param>
  </tool>
  <tool name='drop' description='Remove a prepared line that no longer fits.'>
    <param name='line' type='number' required>Its number</param>
  </tool>
  <tool name='stop' description='Stop your own voice at once.'>
    <param name='why' type='string'>Why</param>
  </tool>
  {cp ? <tool name='checkpoint' description='Rewrite your whole memory about the person: facts, wishes, agreements, how to talk with them, where the conversation stopped. Correct or drop what is outdated. Keep it short.'>
    <param name='text' type='string' required>The whole new memory</param>
  </tool> : <tool name='remember' description='Keep a fact about the person for future conversations.'>
    <param name='note' type='string' required>The fact, one sentence</param>
  </tool>}
  <tool name='think' description='Keep one short sentence of your reasoning; you will see it on the next calls.'>
    <param name='thought' type='string' required>The thought</param>
  </tool>
  <tool name='wait' description='Look again after this many seconds if nothing new is heard.'>
    <param name='seconds' type='number' required>Seconds</param>
  </tool>
</>

const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })
// Numbers count as words; Bun does not mark them as word-like.
const words = (s: string) => [...segmenter.segment(s.toLowerCase())].filter(x => x.isWordLike || /\p{N}/u.test(x.segment)).map(x => x.segment)
const secs = (ms: number) => (Math.max(0, ms) / 1000).toFixed(1) + ' s'
const clock = (ms: number) => { const s = Math.floor(Math.max(0, ms) / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0') }
/** Words that change the meaning of an answer when they arrive at the end: negation, correction, a new question. */
const TURNERS = /^(?:не|нет|ни|никогда|лучше|вместо|наоборот|точнее|вернее|стоп|подожди|кто|что|как|почему|где|когда|зачем|сколько|no|not|never|instead|rather|actually|sorry|wait|stop|why|how|what|who|where|when)$/iu
/** The same words apart from a small recognition change that does not turn the meaning. */
const OPENERS = /^(?:\u043A\u0442\u043E|\u0447\u0442\u043E|\u0447\u0435\u043C|\u043A\u0430\u043A|\u043A\u0430\u043A\u043E\u0439|\u043A\u0430\u043A\u0430\u044F|\u043A\u0430\u043A\u043E\u0435|\u043A\u0430\u043A\u0438\u0435|\u043F\u043E\u0447\u0435\u043C\u0443|\u0437\u0430\u0447\u0435\u043C|\u0433\u0434\u0435|\u043A\u0443\u0434\u0430|\u043E\u0442\u043A\u0443\u0434\u0430|\u043A\u043E\u0433\u0434\u0430|\u0441\u043A\u043E\u043B\u044C\u043A\u043E|\u043C\u043E\u0436\u043D\u043E|who|what|which|why|how|where|when|is|are|am|do|does|did|can|could|should|would|will|shall|may)$/u
/** Whether a phrase is a question, also by its wording: some recognizers add the question mark only when the person stops. Used to make a voice early, never to start speaking. */
export function asking(text: string) {
  if (ASKED.test(text)) return true
  const w = words(text.replace(/[\s.\u2026!,-]+$/u, '').split(/[.!?\u2026]+\s+/u).at(-1) ?? '')
  const first = /^(?:\u0430|\u0438|\u043D\u043E|and|but|so|well)$/u.test(w[0] ?? '') ? w[1] : w[0]
  return OPENERS.test(first ?? '') || w.some(x => /^(?:\u043B\u0438|\u0440\u0430\u0437\u0432\u0435|\u043D\u0435\u0443\u0436\u0435\u043B\u0438)$/u.test(x))
}
function near(had: string[], now: string[]) {
  // A new clause is not a recognition tweak, even without a negation ("a film ... a book instead").
  if (Math.abs(now.length - had.length) > 2) return false
  const added = now.filter(w => !had.includes(w))
  return added.length <= 2 && added.length < now.length && !added.some(w => TURNERS.test(w))
}
/** Quiet in the microphone after a statement before a prepared reply starts, ms. */
export const SETTLE = 2600
/** The voice of a reply to a statement is made this long before the reply could start, ms. Fish needs up to 1.5 s for a whole line. */
export const LEAD = 1600
/** A phrase that ends as a question. */
const ASKED = /[?？؟][\s"'»”)]*$/u
const BACKOFF = [800, 1500, 3000, 6000, 12000, 30000]
/** An option given as a value or as a function read each time. */
const read = <T,>(v: T | (() => T) | undefined, d: T): T => (v === undefined ? d : typeof v === 'function' ? (v as () => T)() : v)

/** One conversation: what was heard, the lines prepared, the two memories, and the loop that calls the model over them. */
export class Mind {
  turns: Turn[] = []
  lines: Line[] = []
  thoughts: string[] = []
  /** Short-term memory that no longer fits word for word. */
  earlier = ''
  /** Long-term memory. */
  notes = ''
  /** The phrase the person has not finished. */
  open = ''
  speaking?: Line
  private queue: Line[] = []
  private results: { name: string; args: string; at: number; text?: string }[] = []
  private awaitingFinal = false
  private onEnd?: Line
  private interruptedAt = -1
  private version = 0
  private inputVersion = 0
  private answeredInput = -1
  private sealed = 0
  private ids = 0
  private began: number
  private heardAt = -Infinity
  private saidAt = -Infinity
  private lastSaid = ''
  private lastCall = -Infinity
  private endAt = -Infinity
  private absorbing = false
  private pending: Turn[] = []
  private pause?: number
  private shown = ''
  private rounds = 0
  // Finished phrases so far, and the phrase at which the model was refused (-1: the last call was not refused).
  private phrases = 0
  private refused = -1
  private calledWords = 0
  private busy = false
  private again = false
  private closed = false
  // A voice is sounding in the microphone now; a reply that is due waits for it.
  private sounding = false
  private owed?: ReturnType<typeof setTimeout>
  private heldAt = 0
  // The host reports the microphone level through sound().
  private mic = false
  private loudAt = -Infinity
  // Recognition has signalled the end of the current words.
  private ended = false
  private early?: { who: 'person'; text: string; at: number }
  // The person finished a question and no answer to it has started yet.
  private asked = false
  private folding = false
  private timer?: ReturnType<typeof setTimeout>
  private watch?: ReturnType<typeof setTimeout>
  private fuse?: ReturnType<typeof setTimeout>
  private maker?: ReturnType<typeof setTimeout>
  private now: () => number
  private llm: Model
  private voice: Voice

  constructor(private o: MindOptions) {
    this.now = o.now ?? Date.now
    this.llm = o.llm ?? callLLM
    this.voice = promptVoice(o.voice, { after: o.voiceAnswer })
    this.began = this.now()
    if (o.history) this.o = { ...o, tools: [...(o.tools ?? []), recallTool(o.history)] }
  }

  /** Reads the long-term memory and starts the loop; the first call may greet. */
  async start() {
    this.notes = (await this.o.memory?.read().catch(() => '')) ?? ''
    this.shown = this.system()
    this.emit({ type: 'system', text: this.shown })
    this.wake()
  }

  close() {
    if (this.early) this.log('person', this.early.text, false, this.early.at)
    this.closed = true
    clearTimeout(this.timer); clearTimeout(this.fuse); clearTimeout(this.maker); this.unowe()
    for (const l of this.lines) l.cancel()
    if (this.speaking) this.o.mouth.stop()
  }

  /** Whether a voice is sounding in the microphone right now, by loudness. Recognition reports speech later, so a due reply waits for real quiet. */
  sound(active: boolean, ago = 240) {
    if (this.closed || (this.mic && active === this.sounding)) return
    this.mic = true; this.sounding = active
    // The end of a voice is reported ago ms after it.
    this.loudAt = Math.max(this.loudAt, this.now() - (active ? 0 : ago))
    if (this.owed) this.hold()
    this.arm(); this.makeVoices()
  }

  /** How long a due reply still waits, ms: for quiet in the microphone, and after a statement for settle ms of it. Without a microphone level: not at all. */
  private wait() {
    if (!this.mic) return 0
    if (this.sounding) return Infinity
    return this.asked ? 0 : Math.max(0, this.loudAt + (this.o.settle ?? SETTLE) - this.now())
  }

  /** Keeps a due reply until wait() is over, at most 2 s longer than planned: noise must not leave a question unanswered. */
  private hold() {
    clearTimeout(this.owed)
    this.heldAt ||= this.now()
    const most = this.heldAt + 2000 + (this.asked ? 0 : this.o.settle ?? SETTLE) - this.now()
    this.owed = setTimeout(() => {
      this.unowe(); this.sounding = false; this.loudAt = -Infinity
      if (!this.endTurn()) this.listen(true)
      this.arm()
    }, Math.max(0, Math.min(this.wait(), most)))
    this.makeVoices()
  }
  private unowe() { clearTimeout(this.owed); this.owed = undefined; this.heldAt = 0 }

  // The final text of a phrase that was answered before its confirmation.
  private confirm() {
    const t = this.early
    if (!t) return
    this.early = undefined; this.log('person', t.text, false, t.at); this.fold()
  }

  /** What recognition hears. */
  hear(e: EarEvent) {
    const t = this.now()
    if (e.type === 'closed') return this.emit({ type: 'error', text: e.reason })
    if (e.type === 'speech') { this.heardAt = t; this.asked = this.ended = false; if (this.mic) this.loudAt = Math.max(this.loudAt, t); if (this.owed) this.hold(); if (this.speaking && t - this.endAt < 1500) this.o.mouth.stop(); return this.arm() }
    const text = e.text.trim()
    if (this.early && text) {
      const turn = this.early, had = words(turn.text), now = words(text)
      if (near(had, now)) {
        if (e.type === 'final') { turn.text = text; this.confirm(); this.emit({ type: 'heard', text, final: true }) }
        return
      }
      // The same phrase goes on after all: it is open again.
      if (now.length > had.length && had.filter(w => now.includes(w)).length / had.length >= 0.6) {
        this.turns = this.turns.filter(x => x !== turn); this.sealed -= had.length; this.early = undefined
      } else this.confirm()
    }
    const input = voiceInput(text, e.type === 'final', this.o.bargeWords)
    if (!text || input === 'ignore' || this.echo(text) || (this.o.mainSpeaker && !this.o.mainSpeaker(text, e.type === 'final'))) {
      if (e.type === 'final' && this.open) { this.open = ''; this.arm(); this.listen(true) }
      return
    }
    if (e.type === 'final') this.awaitingFinal = false
    const same = words(text).join(' ') === words(this.open).join(' ')
    if (e.type !== 'final') {
      if (same && e.type === 'draft') return
      this.open = text
      // An eager end can be a thinking pause. Hold even a short silence timer until confirmation.
      if (e.type === 'end') this.awaitingFinal = !ASKED.test(text)
    }
    else {
      this.open = ''; this.sealed += words(text).length; this.phrases++
      this.turns.push({ who: 'person', text, at: t }); this.log('person', text, false, t); this.fold()
    }
    this.ended = e.type !== 'draft'; this.asked = this.ended && ASKED.test(text)
    // A final with the words of its draft is not new sound: the silence keeps counting.
    if (!same) { this.version++; this.heardAt = t; this.unowe() }
    this.rounds = 0
    // Talked over: a phrase of bargeWords words (or a finished one of two) takes the turn, and her voice fades out.
    if (this.speaking && !same && input === 'interrupt') {
      this.interruptedAt = this.version
      this.o.mouth.stop()
    }
    // A held draft must not be selectable by number after a correction, even if another call follows.
    if (this.onEnd && !this.fits(this.onEnd)) this.drop(this.onEnd)
    if (!same || e.type === 'final') this.emit({ type: 'heard', text, final: e.type === 'final' })
    this.arm(); this.makeVoices()
    if (e.type === 'end') {
      if ((!this.awaitingFinal || this.mic) && this.endTurn()) return
      if (!this.fitting()) this.listen(true)
      return
    }
    this.listen(e.type === 'final')
    if (e.type === 'final') {
      this.endTurn()
      if (this.onEnd && !this.owed) this.drop(this.onEnd)
    }
  }

  /** The words of the person now: the unfinished phrase, else their last finished one. */
  private current() { return words(this.phrase()) }
  private phrase() { return this.open || [...this.turns].reverse().find(t => t.who === 'person')?.text || '' }

  /** A prepared answer fits when the words added since the call saw it do not change the meaning: no negation, correction or new question. */
  private fits(l: Line) { return !!l.saw?.length && near(l.saw, this.current()) }

  /** The newest prepared answer that fits and could start now. */
  private fitting() {
    if (this.closed || this.speaking || this.queue.length) return
    return this.lines.filter(x => x.state === 'ready' && (x.after !== undefined || x === this.onEnd) && this.fits(x)).sort((a, b) => b.id - a.id)[0]
  }

  /** The person's turn ended: a prepared answer that still fits starts at once, with no model call. */
  private endTurn() {
    const l = this.fitting()
    if (!l) return false
    if (this.wait() > 0) { this.hold(); return true }
    // Answered before recognition confirmed the phrase: it is finished now, and the confirmation only corrects its text.
    if (this.open) {
      this.early = { who: 'person', text: this.open, at: this.now() }
      this.turns.push(this.early); this.sealed += words(this.open).length; this.phrases++
      this.open = ''; this.awaitingFinal = false
    }
    this.endAt = this.now(); this.say(l); return true
  }

  /** A new word: the call waits gather ms for more words, or comes at once. */
  private listen(final = false) {
    // Noise and single words do not call the model: it waits for a finished phrase or minWords new words.
    if (!final && this.sealed + words(this.open).length - this.calledWords < (this.o.minWords ?? 3)) return
    this.inputVersion = this.version
    if (this.busy) this.again = true; else this.wake(read(this.o.gather, 0))
  }

  /** One call of the model over the present moment. */
  async think() {
    const version = this.version, input = this.inputVersion, at = this.now(), phrase = this.phrases
    this.lastCall = at; this.calledWords = this.sealed + words(this.open).length
    this.emit({ type: 'thinking' })
    const moment = this.scene(), saw = this.current(), over = this.ended
    // The instructions changed since the last call: the new text is announced and used from this call on.
    const system = this.system()
    if (system !== this.shown) { this.shown = system; this.emit({ type: 'system', text: system }) }
    let res: Reply
    try { res = await this.llm(this.prompt(moment), { maxTokens: 600, timeoutMs: 12_000, ...this.o.call }) }
    catch (e) { if (refusal(e)) this.refused = phrase; throw e }
    if (this.closed) return
    // Calls are allowed again: the sentences kept during the refusal are folded now.
    if (this.refused >= 0) { this.refused = -1; void this.absorb() }
    // The person went on while the model was thinking: what it decided to say now is held.
    const fresh = version === this.version
    this.pause = undefined
    const calls = res.toolCalls ?? []
    this.emit({ type: 'call', ms: this.now() - at, input: res.usage?.inputTokens ?? 0, output: res.usage?.outputTokens ?? 0, scene: moment, calls: calls.map(c => ({ name: c.name, args: c.args ?? {} })), text: res.text?.trim() ?? '' })
    if (!calls.length && res.text?.trim()) this.note(res.text.trim())
    for (const c of calls) this.act(c.name, c.args ?? {}, fresh, input)
    for (const l of this.lines) if (l.state === 'ready') { l.seen = version; l.saw = saw }
    // The turn is over. An answer the call kept, or wrote before the turn ended, starts now if it still fits: only the quiet is left to wait for.
    const kept = this.ended && (this.asked || this.mic) ? this.fitting() : undefined
    if (kept && (!over || !fresh || kept.at < at || kept === this.onEnd) && this.endTurn()) this.again = false
    this.lines = this.lines.filter(l => l.state !== 'spoken' && l.state !== 'dropped')
    this.arm(); this.makeVoices()
  }

  private drop(l: Line) {
    if (l === this.onEnd) this.onEnd = undefined
    if (l.state !== 'ready' && l.state !== 'queued') return
    l.state = 'dropped'; l.cancel()
    try { this.o.mouth.discard?.(l.id) } catch {}
    this.emit({ type: 'dropped', id: l.id, text: l.text })
  }

  /** Drops every line that is prepared or queued but not yet speaking, e.g. when the person's words changed. */
  invalidate() {
    for (const l of this.lines) this.drop(l)
    this.queue = this.queue.filter(l => l.state === 'queued')
  }

  /** Speaks the prepared line whose silence has come. */
  release() {
    const l = this.due()
    if (this.wait() > 0 || !l || this.now() - this.quietSince() < l.after! * 1000) return false
    this.say(l)
    return true
  }

  /** The moment as the model sees it. */
  scene() {
    const now = this.now(), L: string[] = []
    // Long-term memory comes whole while the conversation is young; later the running state carries what matters and recall finds the rest.
    const notes = this.earlier ? this.notes.slice(0, 600) + (this.notes.length > 600 ? ' … (more: use recall)' : '') : this.notes
    L.push('Long-term memory (earlier conversations):', notes || '(nothing yet)', '')
    if (this.earlier) L.push('State of this conversation so far:', this.earlier.trim(), '')
    for (const t of this.pending) L.push('[' + clock(t.at - this.began) + '] ' + (t.who === 'agent' ? 'you' : 'person') + ': ' + t.text)
    L.push('Conversation:')
    if (!this.turns.length) L.push('(nothing has been said yet)')
    for (const t of this.turns) L.push('[' + clock(t.at - this.began) + '] ' + (t.who === 'agent' ? 'you' : 'person') + ': ' + t.text)
    L.push('', 'Now ' + clock(now - this.began) + '.')
    if (this.open) L.push('The person is saying (unfinished): “' + this.open + '”')
    else if (this.turns.at(-1)?.who === 'person') L.push('The last phrase of the person is finished.')
    L.push(Number.isFinite(this.heardAt) ? 'Their last word was ' + secs(now - this.heardAt) + ' ago.' : 'The person has not spoken yet.')
    if (this.speaking) L.push('Your voice is playing: “' + this.speaking.text + '”')
    else L.push(Number.isFinite(this.saidAt) ? 'Your voice is not playing. Your last line ended ' + secs(now - this.saidAt) + ' ago.' : 'You have not spoken yet.')
    L.push('', 'Your prepared lines:')
    const kept = this.lines.filter(l => l.state === 'ready' || l.state === 'queued')
    if (!kept.length) L.push('(none)')
    for (const l of kept) L.push('#' + l.id + ' “' + l.text + '” · ' + (l.state === 'queued' ? 'about to be spoken'
      : 'prepared ' + secs(now - l.at) + ' ago · ' + (this.heard() - l.mark) + ' words heard since · '
        + (l.after === undefined ? 'waits for your say' : 'speaks by itself after ' + l.after + ' s of silence')
        + (l.saw?.length && !this.fits(l) ? ' · written when they had only said “' + l.saw.join(' ') + '”' : '')))
    if (this.results.length) L.push('', 'Results of your tools:', ...this.results.map(r => '- ' + r.name + ' ' + r.args + ' · ' + (r.text === undefined ? 'still running' : 'came ' + secs(now - r.at) + ' ago: ' + r.text.slice(0, 400))))
    if (this.thoughts.length) L.push('', 'Your recent thoughts:', ...this.thoughts.map(t => '- ' + t))
    return L.join(NL)
  }

  prompt(scene = this.scene()) {
    return <>
      <system>{this.system()}</system>
      <Tools cp={this.o.checkpoint} />
      {(this.o.tools ?? []).map(t => <tool name={t.name} description={t.description}>{Object.entries(t.params ?? {}).map(([k, p]) => <param name={k} type={p.type} {...(p.required ? { required: true } : {})}>{p.description}</param>)}</tool>)}
      <message role='user'>{scene}</message>
    </>
  }

  private system() { const i = this.o.instructions; return ((typeof i === 'function' ? i() : i) ?? 'You are a warm, attentive companion who helps the person think aloud.') + NL + NL + RULES + (this.o.tools?.length ? NL + TOOL_RULES : '') }
  private heard() { return this.sealed + words(this.open).length }
  private quietSince() { return Math.max(this.heardAt, this.saidAt, this.began) }
  private emit(e: MindEvent) { try { this.o.on?.(e) } catch {} }
  private note(text: string) {
    if (!text.trim()) return
    this.thoughts.push(text.trim()); if (this.thoughts.length > 5) this.thoughts.shift()
    this.emit({ type: 'thought', text: text.trim() })
  }

  // Her own voice coming back through the microphone is not the person.
  private echo(text: string) {
    const own = this.speaking?.text ?? (this.now() - this.saidAt < 2500 ? this.lastSaid : '')
    if (!own) return false
    const mine = new Set(words(own)), w = words(text)
    if (this.o.shortEcho && w.length <= 4) return this.o.shortEcho(text, own)
    return w.length > 0 && w.filter(x => mine.has(x)).length / w.length >= 0.7
  }

  private act(name: string, a: Record<string, any>, fresh: boolean, input: number) {
    const ready = () => this.lines.find(l => l.id === Number(a.line) && l.state === 'ready')
    const own = this.o.tools?.find(t => t.name === name)
    if (own) void this.use(own, a)
    else if (name === 'think') this.note(String(a.thought ?? ''))
    else if (name === 'prepare') this.prepare(String(a.text ?? ''), a.after_silence == null ? undefined : Number(a.after_silence))
    else if (name === 'say') {
      if (this.o.oneSayPerInput && input <= this.answeredInput) return
      const l = a.line != null ? ready() : this.prepare(String(a.text ?? ''))
      if (!l) return
      if (!fresh && !a.over) { this.again = true; return this.emit({ type: 'held', id: l.id, text: l.text }) }
      // The person may only be pausing, or has started again and recognition has not said so yet.
      if (this.wait() > 0 && !a.over && this.current().length) {
        if (this.onEnd && this.onEnd !== l) this.drop(this.onEnd)
        this.onEnd = l; this.hold()
        this.emit({ type: 'held', id: l.id, text: l.text })
        return
      }
      // A new line written while words are still coming is a candidate, not permission to interrupt.
      // Explicitly selecting a prepared line by number remains supported for draft-only ears.
      if (this.open && !a.over && (this.awaitingFinal || (a.line == null && this.interruptedAt !== this.version))) {
        if (this.onEnd && this.onEnd !== l) this.drop(this.onEnd)
        this.onEnd = l
        this.emit({ type: 'held', id: l.id, text: l.text })
        return
      }
      this.say(l, input)
    }
    else if (name === 'drop') { const l = ready(); if (l) this.drop(l) }
    else if (name === 'stop') { if (this.speaking) this.o.mouth.stop() }
    else if (name === 'checkpoint' && this.o.checkpoint) void this.checkpoint(String(a.text ?? ''))
    else if (name === 'remember' && !this.o.checkpoint) void this.remember(String(a.note ?? ''))
    else if (name === 'wait') this.pause = Math.min(60, Math.max(0.3, Number(a.seconds) || 1)) * 1000
  }

  // A tool of the host: its result is not part of this call; the scene of the following calls shows it.
  private async use(tool: Tool, a: Record<string, any>) {
    const args = JSON.stringify(a), at = this.now()
    if (this.results.some(r => r.name === tool.name && r.args === args && at - r.at < 60_000)) return
    const r: { name: string; args: string; at: number; text?: string } = { name: tool.name, args, at }
    this.results.push(r); if (this.results.length > 6) this.results.shift()
    let failed = false
    try { r.text = String((await tool.run(a, AbortSignal.timeout(this.o.toolTimeout ?? 15_000))) ?? '').trim().slice(0, 1500) || '(empty)' }
    catch (e) { failed = true; r.text = 'failed: ' + String((e as Error)?.message ?? e) }
    if (this.closed) return
    r.at = this.now()
    this.emit({ type: 'tool', name: tool.name, args: a, result: r.text, ms: r.at - at, failed })
    this.rounds = 0; this.wake()
  }

  private voiced(text: string, signal: AbortSignal, go: Promise<void>): Pick<Line, 'audio' | 'stream'> {
    const v = this.voice
    if (v.stream && this.o.mouth.playStream) { const t = tee(go.then(() => v.stream!(text, signal))); return { audio: t.audio, stream: t } }
    return { audio: go.then(() => v.speak(text, signal)) }
  }

  /** How long the voices of prepared lines still wait, ms. In the middle of a statement the rest of it often replaces the reply, so they wait for quiet. A question is answered without that quiet: its reply gets a voice at once. */
  private voiceWait() {
    const settle = this.o.settle ?? SETTLE, now = this.now()
    if (!this.mic || settle <= LEAD || asking(this.phrase())) return 0
    // In lasting noise a held reply starts without quiet; its voice is ready by then.
    const most = this.heldAt ? this.heldAt + 2000 + settle - LEAD - now : Infinity
    return Math.min(most, this.sounding ? Infinity : this.loudAt + settle - LEAD - now)
  }

  /** Makes the voices that are due. After a statement only for lines that fit what the person has said by now; after a question for every line, because the next call may keep it and speak at once. */
  private makeVoices() {
    clearTimeout(this.maker)
    if (this.closed) return
    const asked = ASKED.test(this.phrase())
    const due = this.lines.filter(l => l.make && l.state === 'ready' && (asked || l.seen === this.version || this.fits(l)))
    if (!due.length) return
    const wait = this.voiceWait()
    if (wait <= 0) for (const l of due) this.makeVoice(l)
    else if (Number.isFinite(wait)) this.maker = setTimeout(() => this.makeVoices(), Math.ceil(wait))
  }

  private makeVoice(l: Line) {
    if (!l.make) return
    l.make(); l.make = undefined
    try { this.o.mouth.preload?.(l) } catch {}
    this.emit({ type: 'voiced', id: l.id, text: l.text })
  }

  private prepare(text: string, after?: number) {
    text = text.trim()
    if (!text) return
    if (this.o.vet) { const v = this.o.vet(text)?.trim(); if (!v) { this.emit({ type: 'dropped', id: -1, text }); return } text = v }
    const key = words(text).join(' ')
    const same = this.lines.find(l => l.state === 'ready' && words(l.text).join(' ') === key)
    if (same) { if (after !== undefined && Number.isFinite(after)) same.after = Math.max(0, after); return same }
    if (key === words(this.lastSaid).join(' ')) return
    const stop = new AbortController()
    let make!: () => void
    const go = new Promise<void>(r => { make = r })
    const line: Line = {
      id: ++this.ids, text, at: this.now(), mark: this.heard(), seen: -1, state: 'ready',
      after: after !== undefined && Number.isFinite(after) ? Math.max(0, after) : undefined,
      ...this.voiced(text, stop.signal, go), make, cancel: () => stop.abort(),
    }
    line.audio.catch(e => { if (line.state === 'ready') { line.state = 'dropped'; this.emit({ type: 'error', text: String(e?.message ?? e) }) } })
    this.lines.push(line)
    this.emit({ type: 'prepared', id: line.id, text, after: line.after })
    if (!this.mic) this.makeVoice(line)
    return line
  }

  private say(l: Line, input = this.inputVersion) {
    if (this.onEnd && this.onEnd !== l) this.drop(this.onEnd)
    this.onEnd = undefined; this.asked = this.ended = false
    this.answeredInput = Math.max(this.answeredInput, input)
    this.makeVoice(l)
    l.state = 'queued'; this.queue.push(l); void this.pump()
  }

  private async pump() {
    if (this.speaking || this.closed) return
    const line = this.queue.shift()
    if (!line) return
    line.state = 'speaking'; this.speaking = line; clearTimeout(this.fuse)
    this.emit({ type: 'saying', id: line.id, text: line.text })
    let end: 'done' | 'cut' | 'failed' = 'failed', rejected = false
    const guard = new Promise<'failed'>(r => { this.watch = setTimeout(() => { this.o.mouth.stop(); r('failed') }, this.o.lineTimeout ?? 120_000) })
    try { end = await Promise.race([guard, (async () => line.stream && this.o.mouth.playStream ? await this.o.mouth.playStream(line, line.stream) : await this.o.mouth.play(line, await line.audio))()]) }
    catch (e) { if ((e as Error)?.name === 'Rejected') rejected = true; else this.emit({ type: 'error', text: String((e as Error)?.message ?? e) }) }
    clearTimeout(this.watch); this.speaking = undefined; line.state = end === 'failed' ? 'dropped' : 'spoken'; this.saidAt = this.now(); this.rounds = 0
    if (rejected) { line.state = 'dropped'; this.emit({ type: 'dropped', id: line.id, text: line.text }) }
    else if (end === 'failed') {
      this.results.push({ name: 'say', args: '#' + line.id, at: this.now(), text: 'NOT HEARD: the person heard nothing of “' + line.text + '” (sound failed). Say it again if it still matters.' }); if (this.results.length > 6) this.results.shift()
      this.emit({ type: 'unheard', id: line.id, text: line.text, reason: 'sound failed' })
    } else {
      this.lastSaid = line.text
      this.turns.push({ who: 'agent', text: line.text + (end === 'cut' ? ' … (cut off)' : ''), at: this.saidAt })
      this.log('agent', line.text, end === 'cut', this.saidAt)
      this.emit({ type: 'said', id: line.id, text: line.text, cut: end === 'cut' })
      this.fold()
    }
    if (this.queue.length) void this.pump()
    else { this.arm(); this.wake() }
  }

  // The line that would speak by itself: only one that a call has seen together with every word heard so far.
  private due() {
    if (this.awaitingFinal || this.speaking || this.queue.length) return
    return this.lines.filter(l => l.state === 'ready' && l.after !== undefined && l.seen === this.version).sort((a, b) => a.after! - b.after!)[0]
  }
  private arm() {
    clearTimeout(this.fuse)
    if (this.closed || this.sounding || this.o.auto === false) return
    const l = this.due()
    if (!l) return
    this.fuse = setTimeout(() => { if (!this.release()) this.arm() }, Math.max(this.wait(), this.quietSince() + l.after! * 1000 - this.now()) + 5)
  }

  private log(who: 'person' | 'agent', text: string, cut: boolean, at: number) {
    void Promise.resolve().then(() => this.o.history?.add({ who, text, cut, at })).catch(e => this.emit({ type: 'error', text: String(e?.message ?? e) }))
  }

  private async checkpoint(text: string) {
    text = text.trim()
    const limit = this.o.memoryChars ?? 3000
    const r: { name: string; args: string; at: number; text?: string } = { name: 'checkpoint', args: '', at: this.now() }
    this.results.push(r); if (this.results.length > 6) this.results.shift()
    if (!text || text.length > limit) r.text = text ? 'refused: ' + text.length + ' characters, at most ' + limit + '; write it shorter' : 'refused: empty'
    else {
      this.notes = text
      try { await this.o.memory?.write(text); r.text = 'saved'; this.emit({ type: 'remembered', note: text }) }
      catch (e) { r.text = 'failed: ' + String((e as Error)?.message ?? e) }
    }
    r.at = this.now(); this.rounds = 0; this.wake()
  }

  private async remember(note: string) {
    note = note.trim()
    if (!note) return
    this.notes = (this.notes ? this.notes + NL : '') + '- ' + note
    this.emit({ type: 'remembered', note })
    const limit = this.o.memoryChars ?? 3000
    if (this.notes.length > limit) this.notes = await this.condense(this.notes, limit, 'what is known about the person') ?? this.notes
    await this.o.memory?.write(this.notes).catch(e => this.emit({ type: 'error', text: String(e?.message ?? e) }))
  }

  // Short-term memory: the newest turns stay word for word, older ones become a summary.
  private fold() {
    const short = this.o.shortTurns ?? 6
    if (this.turns.length <= short) return
    this.pending.push(...this.turns.splice(0, this.turns.length - Math.ceil(short / 2)))
    void this.absorb()
  }

  // Finished sentences go into a short running state, off the path to the reply; until it is written they stay in the scene.
  private async absorb() {
    if (this.absorbing || !this.pending.length) return
    this.absorbing = true
    let kept = false
    const batch = this.pending.slice()
    const text = (this.earlier ? 'Current state:' + NL + this.earlier + NL + NL : '') + 'New sentences:' + NL + batch.map(x => (x.who === 'agent' ? 'you' : 'person') + ': ' + x.text).join(NL)
    try {
      const state = await this.condense(text, 900, 'the running state of this conversation: what the person says and wants, open questions, facts with names and numbers, promises, what was already answered')
      if (state === undefined) kept = true
      else { this.earlier = state.trim(); this.pending.splice(0, batch.length) }
    } finally { this.absorbing = false; if (!kept && this.pending.length) void this.absorb() }
  }

  // undefined: the model was refused, so the caller keeps the full text.
  private async condense(text: string, chars: number, what: string): Promise<string | undefined> {
    if (this.refused >= 0) return undefined
    try {
      const r = await this.llm(<>
        <system>{'Rewrite ' + what + ' in at most ' + chars + ' characters. Keep every fact, name, number, wish and promise; drop repetition. Answer with the rewritten text only.'}</system>
        <message role='user'>{text}</message>
      </>, { maxTokens: 700, timeoutMs: 20_000, ...this.o.call })
      return r.text?.trim() || text.slice(-chars)
    } catch (e) { return refusal(e) ? undefined : text.slice(-chars) }
  }

  /** Asks for a call: at once after a word, later in silence. */
  wake(delay = 0) {
    // Refused: no calls until the person finishes another phrase.
    if (this.closed || this.o.auto === false || this.refused === this.phrases) return
    if (this.busy) { if (!delay) this.again = true; return }
    clearTimeout(this.timer)
    const at = Math.max(this.now() + delay, this.lastCall + read(this.o.pace, 400))
    this.timer = setTimeout(() => void this.round(), Math.max(0, at - this.now()))
  }

  private async round() {
    if (this.busy || this.closed) return
    this.busy = true; this.again = false
    try { await this.think() } catch (e) { this.emit({ type: 'error', text: String((e as Error)?.message ?? e), ...(refusal(e) ? { refused: true as const } : {}) }) }
    this.busy = false
    if (this.closed) return
    if (this.again) return this.wake(read(this.o.gather, 0))
    // While her voice plays, the next call comes with the next word or with the end of the line.
    if (this.speaking) return
    if (this.now() - this.quietSince() > (this.o.idle ?? 600_000)) return
    const silence = read(this.o.backoff, BACKOFF)
    // The silence schedule runs once; after its last check she waits for the next words.
    if (this.pause == null && this.rounds >= silence.length) return
    this.wake(this.pause ?? silence[this.rounds++] ?? 800)
  }
}
