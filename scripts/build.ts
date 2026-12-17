import { elementScript } from '../src/server'
await Bun.write('dist/voice-agent.js', await elementScript())
