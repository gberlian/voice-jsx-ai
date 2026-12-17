// Fish Audio text to speech in one call:
//   FISH_API_KEY=... bun examples/speak.ts Привет > hello.mp3
import { fishVoice } from '../src/fish'

const audio = await fishVoice().speak(process.argv.slice(2).join(' ') || 'Привет. Я здесь.')
await Bun.write(Bun.stdout, audio.bytes)
