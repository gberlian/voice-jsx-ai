import type { Audio, Voice } from './types'

/** Tries again after a provider error that may pass (network, 429, 5xx); a refusal such as 402 or 401 is final. */
export function retryVoice(v: Voice, o: { tries?: number; delay?: number } = {}): Voice {
  const tries = o.tries ?? 3, delay = o.delay ?? 300
  return {
    async speak(text, signal) {
      for (let i = 1; ; i++) {
        try { return await v.speak(text, signal) }
        catch (e: any) {
          const s = Number(e?.status)
          if (signal?.aborted || i >= tries || (s >= 400 && s < 500 && s !== 429 && s !== 408)) throw e
          await Bun.sleep(delay * i)
        }
      }
    },
  }
}

/** The first provider that answers speaks; a failing one hands over to the next. */
export function fallbackVoice(...voices: Voice[]): Voice {
  return {
    async speak(text, signal) {
      let last: unknown
      for (const v of voices) {
        try { return await v.speak(text, signal) } catch (e) { if (signal?.aborted) throw e; last = e }
      }
      throw last ?? new Error('No speech provider')
    },
  }
}

/** A provider without a network, for tests and for trying an app: fails the first `fail` calls, answers after `ms`. */
export function fakeVoice(o: { ms?: number; fail?: number; status?: number } = {}): Voice & { calls: string[] } {
  let failed = 0
  const calls: string[] = []
  return {
    calls,
    async speak(text): Promise<Audio> {
      calls.push(text)
      if (o.ms) await Bun.sleep(o.ms)
      if (failed < (o.fail ?? 0)) { failed++; throw Object.assign(new Error('fake provider error'), { status: o.status ?? 503 }) }
      return { bytes: new TextEncoder().encode(text), mime: 'audio/fake' }
    },
  }
}
