import { expect, test } from 'bun:test'
import { fakeVoice, fallbackVoice, retryVoice } from '../src/voice'

test('a provider error that may pass is retried, a refusal is not', async () => {
  const flaky = fakeVoice({ fail: 2 })
  expect((await retryVoice(flaky, { delay: 1 }).speak('да')).mime).toBe('audio/fake')
  expect(flaky.calls.length).toBe(3)
  const broke = fakeVoice({ fail: 5, status: 402 })
  await expect(retryVoice(broke, { delay: 1 }).speak('x')).rejects.toMatchObject({ status: 402 })
  expect(broke.calls.length).toBe(1)
})

test('a second provider speaks when the first one fails', async () => {
  const a = fakeVoice({ fail: 9 }), b = fakeVoice()
  const audio = await fallbackVoice(a, b).speak('привет')
  expect(new TextDecoder().decode(audio.bytes)).toBe('привет')
  expect(a.calls.length).toBe(1); expect(b.calls.length).toBe(1)
})
