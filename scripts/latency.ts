// Time from the end of the person's speech to the first audio handed to the mouth.
import { Mind, type Model } from '../src/mind'
import { fakeVoice } from '../src/voice'
async function run(label: string, llmMs: number, voiceMs: number, prepared: boolean, stream = false) {
  let n = 0, t0 = 0, resolve!: (ms: number) => void
  const done = new Promise<number>(r => { resolve = r })
  const llm: Model = async () => {
    await Bun.sleep(llmMs); n++
    if (prepared) return { text: '', toolCalls: n === 1 ? [{ name: 'prepare', args: { text: 'Понимаю тебя, расскажи больше.' } }] : (t0 ? [{ name: 'say', args: { line: 1 } }] : [{ name: 'wait', args: { seconds: 60 } }]) }
    return { text: '', toolCalls: n === 1 ? [{ name: 'wait', args: { seconds: 60 } }] : [{ name: 'say', args: { text: 'Понимаю тебя, расскажи больше.' } }] }
  }
  const mind = new Mind({ llm, voice: stream ? fakeVoice({ ms: voiceMs, chunks: 4 }) : { speak: fakeVoice({ ms: voiceMs }).speak }, mouth: { play: async () => { resolve(performance.now() - t0); return 'done' }, ...(stream ? { playStream: async (_l: any, s: any) => { for await (const _ of s.chunks()) { resolve(performance.now() - t0); break } return 'done' as const } } : {}), stop() {} } })
  void mind.start()
  await Bun.sleep(50)
  mind.hear({ type: 'draft', text: 'Я думаю переехать в другой город' })
  await Bun.sleep(prepared ? 1500 : 100)
  t0 = performance.now(); mind.hear({ type: 'final', text: 'Я думаю переехать в другой город.' })
  console.log(label.padEnd(34), Math.round(await done), 'ms'); mind.close()
}
await run('line prepared during speech', 200, 300, true)
await run('line written after speech', 200, 300, false)

await run('prepared, streamed', 200, 300, true, true)
await run('written after, streamed', 200, 300, false, true)
process.exit(0)
