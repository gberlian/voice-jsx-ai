import { expect, test } from 'bun:test'
import { Mind, Rejected, type Model } from '../src/mind'
import { fakeVoice } from '../src/voice'

const say = (text: string): Model => { let n = 0; return async () => ({ text: '', toolCalls: ++n === 1 ? [{ name: 'say', args: { text } }] : [{ name: 'wait', args: { seconds: 60 } }] }) }

test('a mouth that rejects a line leaves no trace: not said, not unheard', async () => {
  const ev: string[] = []
  const mind = new Mind({ llm: say('Привет, друг.'), voice: fakeVoice({}), mouth: { play: async () => { throw new Rejected() }, stop() {} }, on: e => ev.push(e.type) })
  void mind.start(); await Bun.sleep(20); mind.hear({ type: 'final', text: 'Привет' }); await Bun.sleep(300); mind.close()
  expect(ev).not.toContain('said'); expect(ev).not.toContain('unheard'); expect(ev).toContain('dropped')
})

test('vet drops a line before it is voiced', async () => {
  const voice = fakeVoice({})
  const mind = new Mind({ llm: say('Плохая строка.'), voice, vet: () => undefined, mouth: { play: async () => 'done', stop() {} } })
  void mind.start(); await Bun.sleep(20); mind.hear({ type: 'final', text: 'Привет' }); await Bun.sleep(300); mind.close()
  expect(voice.calls.length).toBe(0)
})

test('invalidate drops every prepared line', async () => {
  const mind = new Mind({ llm: async () => ({ text: '', toolCalls: [{ name: 'prepare', args: { text: 'Готовая строка.' } }] }), voice: fakeVoice({}), auto: false, mouth: { play: async () => 'done', stop() {} } })
  void mind.start(); mind.hear({ type: 'final', text: 'Привет' }); await Bun.sleep(300)
  mind.invalidate()
  expect((mind as any).lines.filter((l: any) => l.state === 'ready').length).toBe(0)
  mind.close()
})
