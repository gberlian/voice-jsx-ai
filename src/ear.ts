import { voiceLevel } from './level'
import type { Ear, EarSession } from './types'

/** Voice sent without any answer from recognition before a new session is opened, ms. Doubles while new sessions stay silent too. */
export const UNHEARD = 5000
/** Audio of the unfinished phrase that a new session hears again, ms. */
export const REPLAY = 8000

/** Recognition that survives a lost session: it opens a new one when audio arrives, and the new one hears the unfinished phrase from its start. A refusal is final. */
export function steadyEar(ear: Ear): Ear {
  return {
    open({ rate, on }) {
      let session: EarSession | undefined, current = 0, over = false
      let fails = 0, silent = 0, retryAt = 0
      let active = false, spoken = false, unheard = 0, kept = 0
      let recent: Uint8Array[] = []
      const level = voiceLevel(v => { active = v })
      const length = (pcm: Uint8Array) => (pcm.byteLength >> 1) / rate * 1000
      const connect = () => {
        const mine = ++current
        const s = ear.open({ rate, on: e => {
          if (over || mine !== current) return
          if (e.type === 'closed') {
            current++; session = undefined
            // The first new session opens at once, the next ones after 0.5, 1, 2 ... 30 s.
            retryAt = Date.now() + (fails ? Math.min(30_000, 500 * 2 ** (fails - 1)) : 0); fails++
            if (e.refused) { over = true; level.close() }
            if (e.refused || fails === 3) on(e)
            return
          }
          fails = silent = unheard = 0
          if (e.type === 'final') { recent = []; kept = 0; spoken = false }
          on(e)
        } })
        if (over || mine !== current) return
        session = s; unheard = 0
        for (const pcm of recent) s.audio(pcm)
      }
      connect()
      return {
        audio(pcm) {
          if (over) return
          const ms = length(pcm)
          level.audio(pcm, rate)
          if (active) { spoken = true; unheard += ms }
          recent.push(pcm); kept += ms
          while (recent.length > 1 && kept > (spoken ? REPLAY : 1000)) kept -= length(recent.shift()!)
          if (!session) { if (Date.now() >= retryAt) connect() }
          else if (unheard >= Math.min(60_000, UNHEARD * 2 ** silent)) {
            const old = session
            silent++; session = undefined; current++; old.close(); connect()
          }
          else session.audio(pcm)
        },
        close() { if (!over) level.close(); over = true; session?.close(); session = undefined },
      }
    },
  }
}
