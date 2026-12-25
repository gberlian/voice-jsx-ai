import { expect, test } from 'bun:test'
import { Mind, type Model } from '../src/mind'

async function heardOver(phrase: string, shortEcho?: (text: string, own: string) => boolean) {
  const heard: string[] = []
  let release = () => {}
  const m = new Mind({ auto: false, shortEcho, llm: (async () => ({ text: '', toolCalls: [{ name: 'say', args: { text: 'Ты хочешь море или горы?' } }] })) as Model, voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) }, mouth: { play: () => new Promise(r => { release = () => r('done') }), stop() { release() } }, on: e => { if (e.type === 'heard') heard.push(e.text) } })
  await m.think(); await Bun.sleep(20)
  expect(m.speaking?.text).toBe('Ты хочешь море или горы?')
  m.hear({ type: 'final', text: phrase })
  release(); m.close()
  return heard
}

test('a short phrase from her own line is an echo unless the host says it is an answer', async () => {
  expect(await heardOver('море')).toEqual([])
  expect(await heardOver('море', () => false)).toEqual(['море'])
  expect(await heardOver('совсем другое', () => true)).toEqual([])
})

test('the host rule is not asked about longer phrases', async () => {
  let asked = 0
  await heardOver('я думаю что поеду на море', () => { asked++; return true })
  expect(asked).toBe(0)
})
