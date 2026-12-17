// A conversation played in the terminal: the words of the person arrive one by one, as live recognition sends them,
// and the timeline shows what the agent thinks, prepares and says. Each spoken line is saved to out/.
//   FISH_API_KEY=... ANTHROPIC_API_KEY=... bun examples/loop.ts [phrase ...]
import { mkdirSync } from 'node:fs'
import { Mind } from '../src/index'
import { fishVoice } from '../src/fish'

const given = process.argv.slice(2)
const phrases = given.length ? given : [
  'Привет. Слушай, я вот думаю, переезжать мне в Казань или остаться в Москве.',
  'В Москве у меня работа и друзья, а в Казани тише и дешевле. Как бы ты выбирала?',
]
const t0 = Date.now()
const log = (what: string, text: string) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5) + ' s  ' + what.padEnd(11) + text)
mkdirSync('out', { recursive: true })

const mind = new Mind({
  voice: fishVoice(),
  call: { model: process.env.JSX_AI_MODEL ?? 'claude-haiku-5-5' },
  instructions: process.env.VOICE_INSTRUCTIONS,
  mouth: {
    async play(line, audio) {
      await Bun.write('out/line-' + line.id + '.mp3', audio.bytes)
      await Bun.sleep(line.text.split(' ').length * 330)
      return 'done'
    },
    stop() {},
  },
  on: e => {
    if (e.type === 'call') log('call', e.ms + ' ms · ' + e.input + ' in · ' + e.output + ' out')
    else if (e.type === 'remembered') log(e.type, e.note)
    else if (e.type === 'prepared') log(e.type, e.text + (e.after === undefined ? '' : '  [by itself after ' + e.after + ' s]'))
    else if (e.type === 'tool') log(e.type, e.name + ' → ' + e.result)
    else if (e.type !== 'thinking' && e.type !== 'heard') log(e.type, e.text)
  },
})
await mind.start()
await Bun.sleep(5000)
for (const phrase of phrases) {
  const w = phrase.split(' ')
  for (let i = 1; i <= w.length; i++) { mind.hear({ type: 'draft', text: w.slice(0, i).join(' ') }); await Bun.sleep(300) }
  log('PERSON', phrase)
  await Bun.sleep(500)
  mind.hear({ type: 'final', text: phrase })
  await Bun.sleep(14000)
}
mind.close()
