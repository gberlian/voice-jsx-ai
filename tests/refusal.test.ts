import { expect, test } from 'bun:test'
import { HttpError, JsxAiError, OverloadedError, RateLimitError } from 'jsx-ai'
import { Mind, refusal, type Model, type MindOptions } from '../src/mind'

const noCredit = () => new HttpError('Anthropic', 400, JSON.stringify({ error: { type: 'invalid_request_error', message: 'Your credit balance is too low' } }))
const say = (text: string) => ({ text: '', toolCalls: [{ name: 'say', args: { text } }] })
function rig(llm: Model, more: Partial<MindOptions> = {}) {
  const said: string[] = [], events: any[] = []
  const mind = new Mind({ pace: 0, backoff: [20, 20, 20, 20], oneSayPerInput: true, llm, voice: { speak: async () => ({ bytes: new Uint8Array([1]), mime: 'audio/mpeg' }) }, mouth: { play: async l => { said.push(l.text); return 'done' }, stop() {} }, on: e => events.push(e), ...more })
  return { mind, said, events }
}

test('a refusal is told from a failure that passes', () => {
  expect(refusal(noCredit())).toBe(true)
  expect(refusal(new HttpError('Anthropic', 401, ''))).toBe(true)
  // Any code this package does not know yet, such as a new limit in jsx-ai.
  expect(refusal(new JsxAiError('SOME_NEW_LIMIT' as any, 'limit'))).toBe(true)
  expect(refusal(new RateLimitError('Anthropic', 429, ''))).toBe(false)
  expect(refusal(new OverloadedError('Anthropic', 529, ''))).toBe(false)
  for (const [relayReason, lasting] of [['subscription_quota', true], ['subscription_reserve', true], ['app_busy', false]] as const) expect(refusal(Object.assign(new RateLimitError('Anthropic', 429, ''), { relayReason }))).toBe(lasting)
  expect(refusal(undefined)).toBe(false)
  expect(refusal(new JsxAiError('NETWORK_ERROR', 'x'))).toBe(false)
  expect(refusal(new Error('model down'))).toBe(false)
})

test('a limit error from another copy of jsx-ai is a refusal too', () => {
  const other = (() => { class JsxAiError extends Error { constructor(public code: string) { super(code) } } return class LimitError extends JsxAiError {} })()
  expect(refusal(new other('SOME_NEW_LIMIT'))).toBe(true)
  expect(refusal(new other('NETWORK_ERROR'))).toBe(false)
  expect(refusal(Object.assign(new Error('reset'), { code: 'ECONNRESET' }))).toBe(false)
})

test('replies and memory shortening both carry the host policy unchanged', async () => {
  const policy = { app: 'demo' }, replies: any[] = [], folds: any[] = []
  const r = rig((async (tree: any, o: any) => { (JSON.stringify(tree).includes('Rewrite ') ? folds : replies).push(o.policy); return { text: 'ok', toolCalls: [] } }) as Model, { auto: false, shortTurns: 2, call: { model: 'm', policy } as any })
  await r.mind.start()
  for (let i = 0; i < 4; i++) r.mind.hear({ type: 'final', text: 'длинная фраза номер ' + i })
  await r.mind.think(); await Bun.sleep(30)
  expect(replies.length).toBeGreaterThan(0); expect(folds.length).toBeGreaterThan(0)
  expect([...replies, ...folds].every(p => p === policy)).toBe(true)
  r.mind.close()
})

test('drafts and silence make no call after a refusal; the next finished phrase does', async () => {
  let n = 0, refuse = true
  const r = rig((async () => { n++; if (refuse) throw noCredit(); return say('Ответ.') }) as Model)
  await r.mind.start(); await Bun.sleep(150)
  expect(n).toBe(1)
  expect(r.events.filter(e => e.type === 'error')).toEqual([expect.objectContaining({ refused: true })])
  r.mind.hear({ type: 'draft', text: 'какой город мне лучше выбрать' }); await Bun.sleep(100)
  expect(n).toBe(1)
  refuse = false
  r.mind.hear({ type: 'final', text: 'какой город мне лучше выбрать' }); await Bun.sleep(150)
  expect(r.said).toEqual(['Ответ.'])
  r.mind.close()
})

test('a phrase finished while the refused call was running is still asked once', async () => {
  let n = 0
  const r = rig((async () => { n++; await Bun.sleep(80); if (n === 1) throw noCredit(); return say('Ответ.') }) as Model)
  await r.mind.start(); await Bun.sleep(30)
  r.mind.hear({ type: 'final', text: 'Какой город мне выбрать?' }); await Bun.sleep(300)
  expect(r.said).toEqual(['Ответ.'])
  r.mind.close()
})

test('a refused call repeats no line and no tool of the call before it', async () => {
  let n = 0, ran = 0
  const tool = { name: 'book', description: 'Books', params: {}, run: async () => { ran++; return 'booked' } } as any
  const r = rig((async () => { n++; if (n === 1) return { text: '', toolCalls: [{ name: 'say', args: { text: 'Записываю.' } }, { name: 'book', args: {} }] }; throw noCredit() }) as Model, { tools: [tool] })
  await r.mind.start(); await Bun.sleep(300)
  expect({ n, ran, said: r.said }).toEqual({ n: 2, ran: 1, said: ['Записываю.'] })
  r.mind.close()
})

test('refused memory shortening keeps every sentence and folds them once calls are allowed', async () => {
  let refuse = true, folds = 0
  const r = rig((async (tree: any) => { if (refuse) throw noCredit(); if (JSON.stringify(tree).includes('Rewrite ')) { folds++; return { text: 'Имя: Мирослава', toolCalls: [] } } return { text: '', toolCalls: [] } }) as Model, { auto: false, shortTurns: 2 })
  await r.mind.start()
  r.mind.hear({ type: 'final', text: 'Меня зовут Мирослава' })
  for (let i = 0; i < 12; i++) { r.mind.hear({ type: 'final', text: 'длинная фраза номер ' + i + ' ' + 'слово '.repeat(40) }); await Bun.sleep(1) }
  await r.mind.think().catch(() => {})
  expect(r.mind.scene()).toContain('Мирослава')
  expect(r.mind.earlier).toBe('')
  refuse = false
  await r.mind.think(); await Bun.sleep(50)
  expect(folds).toBeGreaterThan(0)
  expect(r.mind.earlier).toContain('Мирослава')
  r.mind.close()
})
