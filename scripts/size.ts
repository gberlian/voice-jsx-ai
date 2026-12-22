// Size of the listening prompt (characters) at turns 5, 20, 45 of one conversation, stub model.
import { Mind } from '../src/mind'
const sizes: Record<number, number> = {}; let turn = 0, name = false
const mind = new Mind({ pace: 0, gather: 0, llm: (async () => ({ text: 'Меня зовут Игорь, он хочет переехать.', toolCalls: [{ name: 'wait', args: { seconds: 60 } }] })) as any,
  voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) }, mouth: { play: async () => 'done', stop() {} },
  on: (e: any) => { if (e.type === 'call' && [5, 20, 45].includes(turn)) { sizes[turn] = e.scene.length; if (turn === 45) name = e.scene.includes('Игорь') } } })
void mind.start()
for (turn = 1; turn <= 45; turn++) { mind.hear({ type: 'final', text: turn === 1 ? 'Меня зовут Игорь, я думаю про переезд номер 1.' : 'Это фраза номер ' + turn + ' про работу и друзей и погоду.' }); await Bun.sleep(250) }
console.log(JSON.stringify(sizes), 'name in prompt at 45:', name); process.exit(0)
