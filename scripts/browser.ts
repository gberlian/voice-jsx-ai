// Turn timing in real Chrome: recorded Russian speech as the microphone, real Fish through the proxy, a scripted model.
//   bun scripts/browser.ts [--turns 10] [--model-ms 800] [--after 3] [--root <folder of another version>] [--shot file.png] [--json file.json] [--log]
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fishEar } from '../src/fish'

const arg = (n: string, d = '') => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1] ?? '' }
const root = resolve(arg('root', join(import.meta.dir, '..')))
const turns = Number(arg('turns', '10')), modelMs = Number(arg('model-ms', '800')), after = Number(arg('after', '3'))
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const { voiceServer } = await import(join(root, 'src/server.ts'))
const { fishVoice } = await import(join(root, 'src/fish.ts'))

// The speech: phrases read by the system voice, 7 s apart; [[slnc]] is a thinking pause inside a phrase.
const SPEECH = [
  'Я думаю переехать в другой город, но не уверен.',
  'Расскажи мне что-нибудь хорошее про осень.',
  'Как ты думаешь, стоит ли мне учить новый язык?',
  'Сегодня был очень длинный день на работе. [[slnc 1000]] Я хочу просто помолчать и отдохнуть.',
  'Мне кажется, я слишком много волнуюсь.',
  'Что бы ты посоветовала почитать вечером?',
  'Я хотел позвонить брату, [[slnc 1200]] но так и не решился.',
  'Завтра у меня важная встреча с новым начальником.',
  'Почему по утрам так трудно вставать?',
  'Знаешь, я давно мечтаю о море, [[slnc 900]] но всё время откладываю поездку.',
]
// Finished-sounding statements that go on after a pause: the hardest case for turn detection.
const PAUSES = [
  'Сегодня я наконец закончил большой проект. [[slnc 700]] Но радости почему-то нет.',
  'Мы с женой решили поехать в горы. [[slnc 900]] Правда, она боится высоты.',
  'Вчера я встретил старого друга. [[slnc 1000]] Мы не виделись десять лет.',
  'Я купил новую гитару. [[slnc 1100]] Теперь учусь играть по вечерам.',
  'Моя дочь пошла в первый класс. [[slnc 1200]] Я волнуюсь больше неё.',
  'Наш сосед опять шумел всю ночь. [[slnc 1300]] Я почти не спал.',
  'Я записался на курсы рисования. [[slnc 1400]] Первое занятие в субботу.',
  'Мама приедет к нам на неделю. [[slnc 1600]] Надо подготовить комнату.',
  'Я перестал пить кофе по утрам. [[slnc 1800]] Голова болит уже три дня.',
  'Мне предложили другую работу. [[slnc 2000]] Я пока ничего не ответил.',
]
// Written after the 1.8 s rule was chosen from the sets above, to test it on speech it was not fitted to.
const FRESH = [
  'Я вчера посмотрел один старый фильм. [[slnc 800]] Он оказался очень грустным.',
  'Мне нужно решить, что делать с машиной, [[slnc 950]] потому что она снова сломалась.',
  'Мы переехали в новую квартиру. [[slnc 1050]] Соседи здесь очень тихие.',
  'Я пытаюсь вспомнить, как называлась [[slnc 1150]] та маленькая гостиница у озера.',
  'Сын вчера сдал последний экзамен. [[slnc 1250]] Теперь мы ждём результатов.',
  'Осенью я собираюсь поехать [[slnc 1350]] к родителям на пару недель.',
  'Я начал бегать по вечерам. [[slnc 1500]] Пока получается через день.',
  'Мой начальник сегодня сказал, что [[slnc 1700]] нам придётся всё переделать.',
  'Кошка опять разбудила меня ночью. [[slnc 1900]] Наверное, ей скучно.',
  'Я давно не был в театре. [[slnc 2200]] Билеты сейчас дорогие.',
]
const PHRASES = arg('set') === 'pauses' ? PAUSES : arg('set') === 'fresh' ? FRESH : SPEECH
const settle = Number((await import(join(root, 'src/mind.tsx'))).SETTLE ?? 0)
const REPLIES = ['Понимаю тебя, расскажи подробнее.', 'Хороший вопрос, давай подумаем вместе.', 'Слышу, это правда непросто.', 'Мне интересно, что было дальше.', 'Давай начнём с самого простого.', 'А чего тебе хочется больше всего?', 'Попробуй прислушаться к себе.']
const RATE = 16000, LEAD = 3, GAP = 7
const dir = join(process.env.HOME!, '.cache/voice-jsx-ai-bench/speech')
mkdirSync(dir, { recursive: true })
const clips = PHRASES.slice(0, turns).map(p => {
  const f = join(dir, Bun.hash(p).toString(36))
  if (!existsSync(f + '.pcm')) {
    const trim = 'silenceremove=start_periods=1:start_threshold=-45dB'
    for (const c of [['say', '-v', 'Milena', '-o', f + '.aiff', p], ['ffmpeg', '-y', '-loglevel', 'error', '-i', f + '.aiff', '-af', trim + ',areverse,' + trim + ',areverse', '-ar', String(RATE), '-ac', '1', '-f', 's16le', f + '.pcm']]) {
      const r = Bun.spawnSync(c); if (r.exitCode) throw new Error(c[0] + ': ' + r.stderr)
    }
  }
  return readFileSync(f + '.pcm')
})
const pcm = Buffer.concat([Buffer.alloc(LEAD * RATE * 2), ...clips.flatMap(c => [c, Buffer.alloc(GAP * RATE * 2)])])
const head = Buffer.alloc(44)
head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40)
writeFileSync(join(dir, 'speech.wav'), Buffer.concat([head, pcm]))
let seconds = 2
for (let i = 0; i < turns; i++) seconds += (i % PHRASES.length ? 0 : LEAD) + clips[i % PHRASES.length]!.length / 2 / RATE + GAP

const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"
const wrapper = join(dir, 'chrome.sh')
writeFileSync(wrapper, '#!/bin/sh\nexec ' + quote(process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome') + ' --use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-audio-capture=' + quote(join(dir, 'speech.wav')) + ' --autoplay-policy=no-user-gesture-required "$@"\n')
chmodSync(wrapper, 0o755); process.env.CHROME_PATH = wrapper
const { launch } = await import(join(process.env.HOME!, '.claude/skills/browser/chrome.ts'))

const env = Object.fromEntries(readFileSync(process.env.HOME + '/.config/velenie-voice/env', 'utf8').split('\n').filter(l => l.includes('=')).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '')]))
if (!env.FISH_PROXY_TOKEN) throw Error('Fish proxy access not configured')
const px = { baseUrl: 'https://voice.arpeh.xyz', apiKey: env.FISH_PROXY_TOKEN }
const log: { t: number; k: string; v: string }[] = []
const note = (k: string, v = '') => log.push({ t: Date.now(), k, v })

// 0.1.0 knew Fish's early end-of-turn signal only as a draft; it gets it the same way here.
const knowsEnd = readFileSync(join(root, 'src/fish.ts'), 'utf8').includes("type: 'end'")
const fe = fishEar({ ...px, language: 'ru' })
// --drop 30: the first recognition session is cut off after 30 s.
const dropAt = Number(arg('drop') ?? 0)
let sessions = 0
const ear = { open: (a: any) => {
  let gone = false
  const first = ++sessions === 1
  note('ear:open', '#' + sessions)
  const s = fe.open({ ...a, on: (e: any) => { if (gone) return; note('ear:' + e.type, e.text ?? e.reason); a.on(e.type === 'end' && !knowsEnd ? { ...e, type: 'draft' } : e) } })
  if (first && dropAt) setTimeout(() => { gone = true; s.close(); note('ear:closed', 'cut by the test'); a.on({ type: 'closed', reason: 'cut by the test' }) }, dropAt * 1000)
  return s
} }

// The scripted model prepares one reply while the person talks and says it when their phrase is finished. It sees the state at the start of the call.
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
// --rewrite: it replaces the reply after three new words, as a real model often does.
const rewrite = process.argv.includes('--rewrite')
let heard = '', final = false, answered = '', ready = 0, n = 0, calls = 0, wrote = 0
const llm = async (prompt: any) => {
  let p = ''; try { p = JSON.stringify(prompt) } catch {}
  if (p.includes('"Rewrite ')) { await Bun.sleep(modelMs); return { text: 'Собеседник делится мыслями.', toolCalls: [] } }
  calls++
  const s = { open: !!heard && norm(heard) !== norm(answered), final, ready, words: norm(heard).split(' ').length }
  await Bun.sleep(modelMs)
  const call = (name: string, args: object) => ({ text: '', toolCalls: [{ name, args }] })
  if (!s.open) return call('wait', { seconds: 60 })
  const stale = rewrite && s.ready && s.words - wrote >= 3
  if (s.ready && !stale) return s.final ? call('say', { line: s.ready }) : call('wait', { seconds: 60 })
  wrote = s.words
  const text = REPLIES[n++ % REPLIES.length]!
  if (stale) return { text: '', toolCalls: [{ name: 'drop', args: { line: s.ready } }, s.final ? { name: 'say', args: { text } } : { name: 'prepare', args: { text, after_silence: after } }] }
  return s.final ? call('say', { text }) : call('prepare', { text, after_silence: after })
}
// Every request to Fish for a voice is counted, played or not.
const fish = fishVoice(px)
// --stall 4: every fourth request for a voice is never answered.
const stallEvery = Number(arg('stall') ?? 0)
let voiceCalls = 0
const voice = { speak: (t: string, s?: AbortSignal) => { note('voice', t); return fish.speak(t, s) }, ...(fish.stream ? { stream: (t: string, s?: AbortSignal) => { note('voice', t); const stalled = stallEvery > 0 && ++voiceCalls % stallEvery === 0; if (stalled) note('voice:stalled', t); const r = stalled ? new Promise<never>(() => {}) : fish.stream!(t, s); r.then(() => note('voice:answered', t), () => note('voice:failed', t)); return r } } : {}) }
const v = voiceServer({
  voice, ear, mind: { llm }, instructions: 'Ты собеседник.',
  on: (e: any) => {
    if (e.type === 'heard') { heard = e.text; final = e.final }
    else if (e.type === 'prepared') ready = e.id
    else if (e.type === 'saying') { answered = heard; if (ready === e.id) ready = 0 }
    else if (e.type === 'dropped' && ready === e.id) ready = 0
    if (e.type !== 'thinking' && e.type !== 'call' && e.type !== 'system') note('mind:' + e.type, (e.id ? '#' + e.id + ' ' : '') + (e.text ?? '').split('\n').join(' ') + (e.cut ? ' (cut)' : ''))
  },
})

// In the page: when speech leaves the microphone, when a line is asked for, and when the player really makes a sound.
const PROBE = `window.__loud=[];window.__gaps=[];let last=0;window.__says=[];const S=WebSocket;window.WebSocket=class extends S{constructor(...a){super(...a);this.addEventListener('message',e=>{if(typeof e.data!=='string')return;const m=JSON.parse(e.data);if(m.t==='say')__says.push({t:Date.now(),id:m.id,pre:!!m.pre,stream:!!m.stream})})}
send(d){if(typeof d!=='string'){const now=Date.now();if(last&&now-last>300)__gaps.push([last,now]);last=now;const x=new Int16Array(d.buffer??d);let q=0;for(const s of x)q+=s*s;if(Math.sqrt(q/x.length)>250)__loud.push(Date.now())}super.send(d)}};
window.__arm=()=>{const el=document.querySelector('voice-agent'),pl=el.player,c=new AudioContext(),a=c.createAnalyser(),g=c.createGain();a.fftSize=1024;g.gain.value=0;c.createMediaElementSource(pl).connect(a);a.connect(g);g.connect(c.destination);const an=[a],b=new Float32Array(1024);
pl.addEventListener('playing',()=>{const s=__says.at(-1);if(s)s.playing??=Date.now()});setInterval(()=>{const s=__says.at(-1);if(!s)return;let m=0;for(const n of an){n.getFloatTimeDomainData(b);for(const x of b)m=Math.max(m,Math.abs(x))}if(m>0.01){s.sound??=Date.now();s.last=Date.now()}},5);el.shadowRoot.querySelector('button').click();if(el.gain&&el.out){const n=el.out.createAnalyser();n.fftSize=1024;el.gain.connect(n);an.push(n)}return c.state}`
const html = '<!doctype html><meta charset=utf-8><body style="background:#0e0e11;color:#eee"><script>' + PROBE + '</script><voice-agent debug></voice-agent><script type=module src=voice-agent.js></script>'
const server = Bun.serve({ hostname: '127.0.0.1', port: 0, websocket: v.websocket, async fetch(req, srv) {
  const r = await v.handle(req, srv); if (r === 'upgraded') return undefined as any
  return r ?? new Response(html, { headers: { 'Content-Type': 'text/html' } }) } })
const b = await launch({ timeoutMs: 30000 })
let loud: number[] = [], gaps: [number, number][] = [], says: { t: number; id: number; pre: boolean; stream: boolean; playing?: number; sound?: number; last?: number }[] = [], errors: string[] = []
try {
  const page = await b.open('http://127.0.0.1:' + server.port)
  await page.eval('customElements.whenDefined("voice-agent").then(__arm)')
  console.log('version', version, '·', turns, 'turns ·', Math.round(seconds), 's')
  for (let s = 0; s < seconds; s += 20) { await Bun.sleep(Math.min(20, seconds - s) * 1000); console.log(Math.min(Math.round(seconds), s + 20) + ' s,', log.filter(l => l.k === 'mind:said').length, 'lines said') }
  ;({ loud, says, gaps } = JSON.parse(await page.eval('JSON.stringify({loud:__loud,says:__says,gaps:__gaps})')))
  if (arg('shot')) await page.screenshot(arg('shot'))
  errors = page.errors
} finally { await b.close() }

// Each phrase is found by its place in the recording, counted from the first sound. A turn during which the page got no microphone audio for 300 ms is not a measurement.
const spans: { from: number; to: number }[] = []
let due = loud[0] ?? 0
for (let i = 0; i < turns; i++) {
  const k = i % PHRASES.length, len = (clips[k]!.length / 2 / RATE + GAP) * 1000
  const mine = loud.filter(x => x >= due - 1500 && x < due + len - 1500)
  spans.push({ from: mine[0] ?? due, to: mine.at(-1) ?? due })
  due += len + (k === PHRASES.length - 1 ? LEAD * 1000 : 0)
}
// The signal is the first one after the person really stopped; a line asked for before that moment started too early.
const rows = spans.slice(0, turns).map((s, i) => {
  const next = spans[i + 1]?.from ?? Infinity
  const signal = log.find(l => (l.k === 'ear:end' || l.k === 'ear:final') && l.t >= s.to && l.t < next)
  const sealed = log.find(l => l.k === 'ear:final' && l.t >= s.to && l.t < next)
  // A slow line can reach the player during the next utterance. Match its ID, not its playback window.
  const mine = log.filter(e => e.k === 'mind:saying' && e.t >= s.from && e.t < next).flatMap(e => {
    const line = says.find(x => e.v.startsWith('#' + x.id + ' '))
    return line?.sound ? [{ ...line, released: e.t }] : []
  })
  const after = mine.find(x => x.released >= s.to)
  const reply = signal && after && after.released >= signal.t ? after : undefined
  // The turn is recognised at the first signal after a question and at the confirmation after a statement; a version with the quiet rule: at either signal once the microphone was quiet for that long.
  const rec = signal && /[?？؟][\s"'»”)]*$/u.test(signal.v) ? signal : settle && signal ? { t: Math.max(signal.t, s.to + settle) } : sealed
  const ready = !!rec && !!after && after.released >= rec.t - 60 && log.some(l => l.k === 'mind:prepared' && l.t <= rec.t && l.v.startsWith('#' + after.id + ' '))
  const atOnce = ready && after!.released - rec!.t <= 50
  return { ready, atOnce, recToSound: ready ? after!.sound! - rec!.t : null, turn: i + 1, pause: PHRASES[i % PHRASES.length]!.includes('slnc'), detect: signal ? signal.t - s.to : null, seal: sealed ? sealed.t - s.to : null,
    signalToSound: signal && reply ? reply.sound! - signal.t : null, signalToSay: signal && reply ? reply.t - signal.t : null, speechToSound: after ? after.sound! - s.to : null,
    from: reply ? (reply.pre ? 'page buffer' : reply.stream ? 'stream' : 'whole file') : 'none', early: mine.filter(x => x.released < s.to).length, talkedOver: mine.filter(x => x.sound! < s.to).length, replies: mine.length, stalled: s.from === s.to || gaps.some(g => g[1] > s.from - 1000 && g[0] < s.to + 3000) }
})
if (process.argv.includes('--log')) { const t0 = log[0]?.t ?? 0; for (const l of log) if (l.k !== 'ear:draft' && l.k !== 'mind:heard') console.log(l.t - t0, l.k, l.v.slice(0, 90)); console.log(JSON.stringify(says.map(s => ({ ...s, t: s.t - t0, playing: s.playing && s.playing - t0, sound: s.sound && s.sound - t0, last: s.last && s.last - t0 })))); console.log('speech', JSON.stringify(spans.map(s => [s.from - t0, s.to - t0]))) }
console.table(rows)
const good = rows.filter(r => !r.stalled)
console.log('valid turns', good.length, 'of', rows.length)
const stat = (name: string, x: (number | null)[]) => { const s = x.filter((y): y is number => y !== null).sort((a, b) => a - b); console.log(name.padEnd(38), 'median', s.length ? Math.round((s[(s.length - 1) >> 1]! + s[s.length >> 1]!) / 2) : '-', 'worst', s.at(-1) ?? '-', 'runs', s.length) }
stat('end of speech -> end-of-turn signal', good.map(r => r.detect))
stat('end-of-turn signal -> sound', good.map(r => r.signalToSound))
for (const k of ['page buffer', 'stream', 'whole file']) stat('  from ' + k, good.map(r => r.from === k ? r.signalToSound : null))
stat('end of speech -> sound', good.map(r => r.speechToSound))
stat('turn recognised -> sound, reply ready', good.map(r => r.recToSound))
stat('  of these, released at once', good.map(r => r.atOnce ? r.recToSound : null))
stat('end of speech -> confirmation', good.map(r => r.seal))
console.log('no reply', good.filter(r => !r.replies).length, '· started before the person finished', good.reduce((s, r) => s + r.early, 0), '· sounded over their speech', good.reduce((s, r) => s + r.talkedOver, 0), '· model calls', calls, '· lines prepared', log.filter(l => l.k === 'mind:prepared').length, '· voices requested', log.filter(l => l.k === 'voice').length, '· said', log.filter(l => l.k === 'mind:said').length, '· errors', log.filter(l => l.k === 'mind:error').map(l => l.v.slice(0, 120)), errors.slice(0, 3))
if (arg('json')) writeFileSync(arg('json'), JSON.stringify({ version, modelMs, after, rows, spans, says, gaps, log }, null, 1))
process.exit(0)
