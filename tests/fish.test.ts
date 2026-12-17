import { expect, test } from 'bun:test'
import { fishVoice } from '../src/fish'

test('fishVoice sends the text, the voice and the model to Fish Audio and returns the audio', async () => {
  let seen: any
  const fake = (async (url: any, init: any) => { seen = { url, headers: init.headers, body: JSON.parse(init.body) }; return new Response(new Uint8Array([7, 7, 7])) }) as unknown as typeof fetch
  const audio = await fishVoice({ apiKey: 'k', voice: 'v1', model: 'drama-3', fetch: fake }).speak('Привет')
  expect(seen.url).toBe('https://api.fish.audio/v1/tts')
  expect(seen.headers.model).toBe('drama-3')
  expect(seen.headers.Authorization).toBe('Bearer k')
  expect(seen.body).toMatchObject({ text: 'Привет', reference_id: 'v1', format: 'mp3' })
  expect(audio.bytes.length).toBe(3)
})

test('a refusal from Fish Audio is an error with its status', async () => {
  const fake = (async () => new Response('Insufficient API credit', { status: 402 })) as unknown as typeof fetch
  await expect(fishVoice({ apiKey: 'k', fetch: fake }).speak('x')).rejects.toMatchObject({ status: 402 })
})
