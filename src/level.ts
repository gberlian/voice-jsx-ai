/** Tells from loudness alone whether a voice is sounding in the microphone. It knows a few hundred ms before recognition reports speech. Steady noise becomes the floor and stops counting. */
export function voiceLevel(on: (active: boolean, ago: number) => void) {
  let floor = 80, active = false, loud = 0, quiet = 0, last = 0
  let stale: ReturnType<typeof setTimeout> | undefined
  // ago: ms since the last loud sound. Audio can arrive slower than real time or in bursts, so the longer of the clock and the audio counts.
  const set = (v: boolean, ago = 0) => { if (v !== active) { active = v; on(v, ago) } }
  return {
    audio(pcm: Uint8Array, rate: number) {
      const n = pcm.byteLength >> 1
      if (!n) return
      const d = new DataView(pcm.buffer, pcm.byteOffset, n * 2)
      let q = 0
      for (let i = 0; i < n; i++) { const s = d.getInt16(i * 2, true); q += s * s }
      const level = Math.sqrt(q / n), ms = n / rate * 1000
      if (level > Math.max(250, floor * 3)) { loud += ms; quiet = 0; last = Date.now() } else { quiet += ms; if (quiet >= 80) loud = 0 }
      floor = level < floor ? floor * 0.8 + level * 0.2 : floor * (1 + ms / 4000)
      floor = Math.max(20, floor)
      if (loud >= 80) set(true); else if (quiet >= 240) set(false, Math.max(quiet, Date.now() - last))
      // Audio that stops arriving is not a voice.
      clearTimeout(stale); if (active) stale = setTimeout(() => { loud = 0; set(false) }, 500)
    },
    close() { clearTimeout(stale); loud = 0; set(false) },
  }
}
