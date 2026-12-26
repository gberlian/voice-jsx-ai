// bun scripts/talk.ts --root path/to/voice-jsx-ai [--live] [--json result.json]
// Synthetic transcripts, a fixed clock and silent playback. Only --live calls the signed-in Codex subscription.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
const arg = (flag: string) => process.argv[process.argv.indexOf(flag) + 1]
const live = process.argv.includes('--live')
const root = resolve(process.argv.includes('--root') ? arg('--root')! : '.')
const { Mind } = await import(join(root, 'src/mind.tsx'))
const { version } = await Bun.file(join(root, 'package.json')).json()
const { callLLM, render } = await import(join(root, root.endsWith('/voice-jsx-ai') && root.includes('/node_modules/') ? '../jsx-ai/dist/index.js' : 'node_modules/jsx-ai/dist/index.js'))
const samples = [
  { lang: 'ru', turns: [
    ['pause', 'Меня зовут Марина.', 'У меня экзамен четырнадцатого января. Как готовиться?'],
    ['noise', '', '[шум] Угу.'],
    ['change', 'Посоветуй мне фильм на вечер.', 'Хотя лучше книгу, глаза устали от экрана.'],
    ['recall', '', 'Как меня зовут и какого числа экзамен?'],
  ] },
  { lang: 'en', turns: [
    ['pause', "My name is Tom.", 'I am moving to Lisbon in March. Any advice?'],
    ['other', '', 'Pass me the salt please.'],
    ['change', 'Give me one packing tip.', 'Or rather, how should I learn Portuguese?'],
    ['recall', '', 'Which month am I moving, and where to?'],
  ] },
] as const
const cwd = mkdtempSync(join(tmpdir(), 'voice-bench-'))
const usage: any[] = [], rows: any[] = []
let voiced = 0, played = 0
async function llm(tree: any) {
  const prompt = render(tree), fold = !prompt.tools?.length
  if (usage.length >= 12) throw Error('12-call test cap reached')
  const t = performance.now(), i = usage.length
  usage.push(null)
  console.log(version, 'call', i + 1, fold ? 'memory' : 'conversation')
  const draft = prompt.messages.at(-1).content.includes('unfinished')
  let r: any
  try { r = live ? await callLLM(tree, { runtime: 'codex', model: 'gpt-6-luna', timeoutMs: 90_000,
    codex: { auth: 'chatgpt', workingDirectory: cwd, sandboxMode: 'read-only', modelReasoningEffort: 'low' } }) :
    { text: '', toolCalls: [{ name: draft ? 'prepare' : 'say', args: { text: 'Line ' + String.fromCharCode(65 + i), after_silence: 3 } }] }
  } catch (e: any) {
    if (e?.code !== 'REQUEST_TIMEOUT') throw e
    console.log('call', i + 1, 'timed out'); usage[i] = { ms: Math.round(performance.now() - t), fold, timeout: true }
    return { text: '', toolCalls: [] }
  }
  usage[i] = { ms: Math.round(performance.now() - t), fold, ...r.usage }
  return r
}
try {
  for (const { lang, turns } of samples) {
    let clock = 1_000_000, accepted = false
    const heard: string[] = []
    const m = new Mind({ auto: false, now: () => clock, llm,
      instructions: 'Reply in the language of the speaker, in one short sentence. Do not interrupt a pause. Give one answer per request.',
      mainSpeaker: (text: string) => text !== 'Pass me the salt please.',
      voice: { speak: async () => { voiced++; return { bytes: new Uint8Array([1]), mime: 'audio/mpeg' } } },
      mouth: { play: async (line: any) => { heard.push(line.text); played++; return 'done' }, stop() {} },
      on: (e: any) => { if (e.type === 'heard' && e.final) accepted = true },
    })
    // 15 seconds per input incl. both voices. One model opportunity during each pause, then one if still unanswered.
    for (const [kind, first, last] of turns) {
      const start = clock, n = heard.length
      if (first) {
        m.hear({ type: 'draft', text: first }); await m.think(); clock += 700
        m.hear({ type: version === '0.1.0' ? 'draft' : 'end', text: first }); clock += 500; m.release()
        await Bun.sleep(10); m.hear({ type: 'speech' })
      }
      const early = heard.slice(n), at = heard.length, text = [first, last].filter(Boolean).join(' ')
      clock = start + 5500; accepted = false
      m.hear({ type: 'final', text }); await Bun.sleep(10)
      const immediate = heard.length > at
      if (!immediate && accepted) { await m.think(); clock += 3500; m.release(); await Bun.sleep(10) }
      const answer = heard.slice(at)
      rows.push({ lang, kind, early, accepted, immediate, answer, voiced, played, calls: usage.length })
      if (process.argv.includes('--json')) await Bun.write(arg('--json')!, JSON.stringify({ rows, usage }, null, 2))
      console.log(lang, kind, 'early', JSON.stringify(early), 'answer', JSON.stringify(answer))
      clock = start + 15000
    }
    m.close()
  }
  if (usage.some(u => !u)) throw Error('incomplete usage')
  const total = (key: string) => usage.reduce((s, u) => s + (u[key] ?? 0), 0)
  const times = usage.map(u => u.ms).sort((a,b) => a-b)
  const sum = { version, live, simulatedSeconds: rows.length * 15, calls: usage.length, voiced, played,
    median: (times[(times.length-1)>>1] + times[times.length>>1])/2, worst: times.at(-1),
    input: total('inputTokens'), cached: total('cacheReadTokens'), output: total('outputTokens') }
  console.log(JSON.stringify(sum))
  if (process.argv.includes('--json')) await Bun.write(arg('--json')!, JSON.stringify({ rows, sum, usage }, null, 2))
} finally { rmSync(cwd, { recursive: true, force: true }) }
