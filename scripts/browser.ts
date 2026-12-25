// Real Chrome with a recorded voice as the microphone, real Fish (proxy), real model. CHROME_PATH=/tmp/bt/chrome.sh bun scripts/browser.ts [seconds]
import { readFileSync } from 'node:fs'
import { voiceServer } from '../src/server'
import { fishVoice, fishEar } from '../src/fish'
import { launch } from '/Users/gur/.claude/skills/browser/chrome.ts'
const env = Object.fromEntries(readFileSync(process.env.HOME + '/.config/velenie-voice/env', 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
process.env.JSX_AI_ANTHROPIC_AUTH = 'claude-code'; process.env.JSX_AI_CLAUDE_CREDENTIALS = '/tmp/cc/creds.json'
const px = { baseUrl: 'https://voice.arpeh.xyz', apiKey: env.FISH_PROXY_TOKEN }
const fe = fishEar({ ...px, language: 'ru' })
let said = -1
const log: { t: number; k: string; v?: string }[] = []
const ear = { open(a: any) { return fe.open({ ...a, on: (e: any) => { log.push({ t: Date.now(), k: 'ear:' + e.type, v: e.text }); a.on(e) } }) } }
const v = voiceServer({ voice: fishVoice(px), ear: ear as any, mind: { llm: (async () => { await Bun.sleep(300); const f = log.filter(l => l.k === 'ear:final').length; if (f > said) { said = f; return { text: '', toolCalls: [{ name: 'say', args: { text: 'Понимаю. Расскажи подробнее, что тебя тревожит?', after_silence: 60 } }] } } return { text: '', toolCalls: [{ name: 'wait', args: { seconds: 60 } }] } }) as any },
  instructions: 'Ты собеседник. Отвечай коротко, по-русски.', on: e => { log.push({ t: Date.now(), k: 'mind:' + e.type, v: (e.text ?? '').split(String.fromCharCode(10)).join(' | ').slice(0, 900) }) } })
const server = Bun.serve({ port: 4101, websocket: v.websocket, async fetch(req, srv) {
  const r = await v.handle(req, srv); if (r === 'upgraded') return undefined as any
  return r ?? new Response('<!doctype html><meta charset=utf-8><body style="background:#0e0e11;color:#eee"><voice-agent debug></voice-agent><script type=module src=voice-agent.js></script>', { headers: { 'Content-Type': 'text/html' } }) } })
const b = await launch({ timeoutMs: 30000 })
const page = await b.open('http://127.0.0.1:4101')
await page.eval(`window.__p=[];const pl=document.querySelector('voice-agent').player;pl.addEventListener('playing',()=>__p.push(Date.now()));pl.addEventListener('pause',()=>__p.push(-Date.now()));document.querySelector('voice-agent').shadowRoot.querySelector('button').click();1`)
await Bun.sleep(Number(process.argv[2] ?? 60) * 1000)
const plays: number[] = await page.eval('JSON.stringify(__p)').then(JSON.parse)
await page.screenshot('docs/img/browser.png')
console.log('errors', page.errors.slice(0, 3))
const t0 = log[0]?.t ?? 0
for (const l of log) if (l.k !== 'ear:draft') console.log(l.t - t0, l.k, (l.v ?? '').slice(0, 50))
console.log('playing/pause (ms)', plays.map(p => (p < 0 ? '-' : '') + (Math.abs(p) - t0)).join(' '))
await b.close(); process.exit(0)
