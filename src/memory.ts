import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Memory } from './types'

/** Long-term memory as one Markdown file per person. */
export const fileMemory = (dir: string) => (user: string): Memory => {
  const file = join(dir, (user.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 80) || 'guest') + '.md')
  return {
    read: async () => ((await Bun.file(file).exists()) ? Bun.file(file).text() : ''),
    write: async text => { mkdirSync(dir, { recursive: true }); await Bun.write(file, text) },
  }
}
