import type { Audio, AudioStream, Voice } from './types'

const retryable = (e: any) => { const s = Number(e?.status); return !(s >= 400 && s < 500 && s !== 429 && s !== 408) }

/** Pulls the first chunk, so an error before any audio exists can still be retried or handed over; an error after it passes on. */
async function firstChunk(open: Promise<AudioStream>): Promise<AudioStream> {
  const s = await open, it = s.chunks[Symbol.asyncIterator](), f = await it.next()
  if (f.done) throw Object.assign(new Error('The speech provider sent no audio'), { status: 503 })
  return { mime: s.mime, chunks: (async function* () { yield f.value; for (;;) { const n = await it.next(); if (n.done) return; yield n.value } })() }
}

const whole = (a: Audio): AudioStream => ({ mime: a.mime, chunks: (async function* () { yield a.bytes })() })

/** Tries again after a provider error that may pass (network, 429, 5xx); a refusal such as 402 or 401 is final. A stream is retried only before its first chunk, so heard audio is never repeated. */
export function retryVoice(v: Voice, o: { tries?: number; delay?: number } = {}): Voice {
  const tries = o.tries ?? 3, delay = o.delay ?? 300
  const run = async <T>(f: () => Promise<T>, signal?: AbortSignal): Promise<T> => {
    for (let i = 1; ; i++) {
      try { return await f() }
      catch (e: any) {
        if (signal?.aborted || i >= tries || !retryable(e)) throw e
        await Bun.sleep(delay * i)
      }
    }
  }
  return { speak: (t, s) => run(() => v.speak(t, s), s), ...(v.stream ? { stream: (t: string, s?: AbortSignal) => run(() => firstChunk(v.stream!(t, s)), s) } : {}) }
}

/** The first provider that answers speaks; a failing one hands over to the next. A stream hands over only before its first chunk. */
export function fallbackVoice(...voices: Voice[]): Voice {
  const first = async <T>(f: (v: Voice) => Promise<T>, signal?: AbortSignal): Promise<T> => {
    let last: unknown
    for (const v of voices) {
      try { return await f(v) } catch (e) { if (signal?.aborted) throw e; last = e }
    }
    throw last ?? new Error('No speech provider')
  }
  return {
    speak: (t, s) => first(v => v.speak(t, s), s),
    ...(voices.some(v => v.stream) ? { stream: (t: string, s?: AbortSignal) => first(v => v.stream ? firstChunk(v.stream(t, s)) : v.speak(t, s).then(whole), s) } : {}),
  }
}

/** Without the start of an answer for this long a voice is asked for again, ms. Fish starts within 0.9 s. */
export const ANSWER = 2500

/** Asks again when the provider does not start answering. The earlier request stays open: the first answer is used and the others are cancelled. An error is passed on at once unless another request is still open. A voice without stream answers only with the whole line, so it gets four times as long. */
export function promptVoice(v: Voice, o: { after?: number; tries?: number } = {}): Voice {
  const tries = o.tries ?? 3, after = o.after ?? ANSWER
  const race = <T>(f: (signal: AbortSignal) => Promise<T>, wait: number, outer?: AbortSignal) => new Promise<T>((ok, no) => {
    const asked: AbortController[] = []
    let failed = 0, over = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (winner?: AbortController) => { over = true; clearTimeout(timer); for (const c of asked) if (c !== winner) c.abort() }
    if (outer?.aborted) return no(outer.reason)
    // Also after the answer has started: the rest of it is no longer wanted.
    outer?.addEventListener('abort', () => { finish(); no(outer.reason) }, { once: true })
    const ask = () => {
      const mine = new AbortController()
      asked.push(mine)
      f(mine.signal).then(
        x => { if (!over) { finish(mine); ok(x) } },
        e => { if (!over && ++failed === asked.length) { finish(); no(e) } })
      timer = setTimeout(() => {
        if (asked.length < tries) return ask()
        finish(); no(Object.assign(new Error('The speech provider did not answer'), { status: 504 }))
      }, wait)
    }
    ask()
  })
  return {
    speak: (t, s) => race(async x => v.speak(t, x), after * 4, s),
    ...(v.stream ? { stream: (t: string, s?: AbortSignal) => race(async x => firstChunk(v.stream!(t, x)), after, s) } : {}),
  }
}

/** One audio made in pieces: the whole of it as a promise, and the pieces for any number of readers, each from the start. */
export function tee(start: Promise<AudioStream>) {
  const got: Uint8Array[] = []
  let done = false, err: unknown, failed = false
  const waiting: (() => void)[] = []
  const wake = () => { for (const w of waiting.splice(0)) w() }
  const mime = start.then(s => s.mime)
  mime.catch(() => {})
  const audio = (async (): Promise<Audio> => {
    try {
      const s = await start
      for await (const c of s.chunks) { got.push(c); wake() }
      const bytes = new Uint8Array(got.reduce((n, c) => n + c.length, 0))
      let at = 0
      for (const c of got) { bytes.set(c, at); at += c.length }
      return { bytes, mime: s.mime }
    } catch (e) { err = e; failed = true; throw e }
    finally { done = true; wake() }
  })()
  audio.catch(() => {})
  return {
    audio, mime,
    async *chunks() {
      for (let i = 0; ;) {
        if (i < got.length) { yield got[i++]!; continue }
        if (done) { if (failed) throw err; return }
        await new Promise<void>(r => waiting.push(r))
      }
    },
  }
}

/** A provider without a network, for tests and for trying an app. ms: time to the whole audio; first: time to the first chunk; fail: the first calls fail before any audio; cutAfter: a stream fails after that many chunks. */
export function fakeVoice(o: { ms?: number; fail?: number; status?: number; first?: number; chunks?: number; cutAfter?: number } = {}): Voice & { calls: string[] } {
  let failed = 0
  const calls: string[] = []
  const enc = new TextEncoder()
  const boom = () => Object.assign(new Error('fake provider error'), { status: o.status ?? 503 })
  return {
    calls,
    async speak(text): Promise<Audio> {
      calls.push(text)
      if (o.ms) await Bun.sleep(o.ms)
      if (failed < (o.fail ?? 0)) { failed++; throw boom() }
      return { bytes: enc.encode(text), mime: 'audio/fake' }
    },
    async stream(text) {
      calls.push(text)
      const n = o.chunks ?? 4, first = o.first ?? (o.ms ?? 0) / n, rest = n > 1 ? Math.max(0, (o.ms ?? 0) - first) / (n - 1) : 0
      if (failed < (o.fail ?? 0)) { await Bun.sleep(first); failed++; throw boom() }
      return { mime: 'audio/fake', chunks: (async function* () { for (let i = 0; i < n; i++) { await Bun.sleep(i ? rest : first); if (o.cutAfter !== undefined && i >= o.cutAfter) throw boom(); yield enc.encode(text.slice(i, i + 1) || '.') } })() }
    },
  }
}
