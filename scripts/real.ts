// End-of-turn signal -> first audio chunk handed to the mouth, with real Fish (proxy) and the real model.
//   bun scripts/real.ts [runs]
import { readFileSync } from 'node:fs'
import { Mind } from '../src/mind'
import { fishVoice } from '../src/fish'
const env = Object.fromEntries(readFileSync(process.env.HOME + '/.config/velenie-voice/env', 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]))
process.env.JSX_AI_ANTHROPIC_AUTH = 'claude-code'; process.env.JSX_AI_CLAUDE_CREDENTIALS = '/tmp/cc/creds.json'
const voice = fishVoice({ baseUrl: 'https://voice.arpeh.xyz', apiKey: env.FISH_PROXY_TOKEN })
const runs = Number(process.argv[2] ?? 6)
const phrases = ['Я думаю переехать в другой город, но не уверен.', 'Расскажи мне что-нибудь про осень.', 'Как ты думаешь, стоит ли мне учить новый язык?']
const out: { ready: boolean; ms: number }[] = []
for (let i = 0; i < runs; i++) {
  const p = phrases[i % phrases.length]
  let t0 = 0, first = 0, prepared = false
  const mind = new Mind({
    voice, call: { model: 'claude-haiku-5-5', runtime: 'api', provider: 'anthropic', apiKey: 'claude-code-login' }, pace: 0,
    mouth: { play: async () => { if (!first) first = performance.now(); return 'done' }, playStream: async (_l: any, s: any) => { for await (const _ of s.chunks()) { if (!first) first = performance.now(); break } return 'done' }, stop() {} },
    on: e => { if (e.type === 'prepared') prepared = true },
  })
  void mind.start()
  const w = p.split(' ')
  for (let k = 3; k <= w.length; k++) { mind.hear({ type: 'draft', text: w.slice(0, k).join(' ') }); await Bun.sleep(350) }
  await Bun.sleep(2500)
  t0 = performance.now(); mind.hear({ type: 'end', text: p }); mind.hear({ type: 'final', text: p })
  for (let k = 0; k < 120 && !first; k++) await Bun.sleep(100)
  out.push({ ready: prepared, ms: first ? Math.round(first - t0) : -1 }); mind.close()
  console.log(i, prepared ? 'prepared' : 'none', first ? Math.round(first - t0) + ' ms' : 'no audio')
}
const s = out.filter(o => o.ms >= 0).map(o => o.ms).sort((a, b) => a - b)
console.log('runs', out.length, 'median', s[Math.floor(s.length / 2)], 'worst', s.at(-1), 'prepared', out.filter(o => o.ready).length)
process.exit(0)
