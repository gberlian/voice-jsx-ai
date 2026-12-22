import { Database } from 'bun:sqlite'
import type { HistoryView, Memory, Recall } from './types'

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е')
const tokens = (s: string) => norm(s).match(/[\p{L}\p{N}]+/gu) ?? []
// Russian word forms share a beginning: a word is searched by its stem as a prefix.
const stem = (w: string) => (w.length >= 7 ? w.slice(0, w.length - 3) : w.length >= 5 ? w.slice(0, w.length - 2) : w.length === 4 ? w.slice(0, 3) : w)
const day = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ')

/** Messages with full-text search, working memory with its earlier versions, in one SQLite file. Every call is bound to one person. */
export function sqliteStore(path = ':memory:') {
  const db = new Database(path)
  db.run('PRAGMA journal_mode=WAL')
  db.run('CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, user TEXT NOT NULL, conversation TEXT NOT NULL, who TEXT NOT NULL, text TEXT NOT NULL, cut INTEGER NOT NULL, at INTEGER NOT NULL)')
  db.run('CREATE INDEX IF NOT EXISTS messages_user ON messages(user, at)')
  db.run('CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(norm)')
  db.run('CREATE TABLE IF NOT EXISTS memory(user TEXT PRIMARY KEY, text TEXT NOT NULL)')
  db.run('CREATE TABLE IF NOT EXISTS versions(id INTEGER PRIMARY KEY, user TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL)')
  const line = (r: any) => '[' + day(r.at) + '] ' + (r.who === 'agent' ? 'you' : 'person') + ': ' + r.text + (r.cut ? ' … (cut off: the person did not hear all of it)' : '')

  const history = (user: string, conversation = 'main'): HistoryView => ({
    async add(m) {
      const r = db.query('INSERT INTO messages(user,conversation,who,text,cut,at) VALUES(?,?,?,?,?,?)').run(user, conversation, m.who, m.text, m.cut ? 1 : 0, m.at)
      db.query('INSERT INTO messages_fts(rowid,norm) VALUES(?,?)').run(Number(r.lastInsertRowid), norm(m.text))
    },
    async search(q: Recall) {
      const where = ['m.user = ?'], args: any[] = [user]
      const words = tokens(q.query ?? '')
      let from = 'messages m'
      if (words.length) { from = 'messages_fts f JOIN messages m ON m.id = f.rowid'; where.push('messages_fts MATCH ?'); args.push(words.map(w => '"' + stem(w) + '"*').join(' ')) }
      if (q.from != null) { where.push('m.at >= ?'); args.push(q.from) }
      if (q.to != null) { where.push('m.at <= ?'); args.push(q.to) }
      if (q.who) { where.push('m.who = ?'); args.push(q.who) }
      const hits = db.query('SELECT m.* FROM ' + from + ' WHERE ' + where.join(' AND ') + ' ORDER BY m.at DESC LIMIT ?').all(...args, Math.min(q.limit ?? 5, 10)) as any[]
      return hits.map(h => {
        const near = db.query('SELECT * FROM messages WHERE user = ? AND conversation = ? AND id BETWEEN ? AND ? ORDER BY id').all(user, h.conversation, h.id - 1, h.id + 1) as any[]
        return near.map(r => (r.id === h.id ? '> ' : '  ') + line(r)).join('\n')
      })
    },
  })

  const memory = (user: string): Memory => ({
    async read() { return (db.query('SELECT text FROM memory WHERE user = ?').get(user) as any)?.text ?? '' },
    async write(text) {
      const old = (db.query('SELECT text FROM memory WHERE user = ?').get(user) as any)?.text
      if (old && old !== text) db.query('INSERT INTO versions(user,at,text) VALUES(?,?,?)').run(user, Date.now(), old)
      db.query('INSERT INTO memory(user,text) VALUES(?,?) ON CONFLICT(user) DO UPDATE SET text = excluded.text').run(user, text)
    },
  })

  return {
    history, memory,
    /** Earlier texts of the working memory, newest first. */
    versions: (user: string) => db.query('SELECT id, at, text FROM versions WHERE user = ? ORDER BY id DESC').all(user) as { id: number; at: number; text: string }[],
    /** Puts an earlier version back (the newest by default); the text it replaces is kept as a version too. */
    async restore(user: string, id?: number) {
      const v = db.query(id == null ? 'SELECT * FROM versions WHERE user = ? ORDER BY id DESC LIMIT 1' : 'SELECT * FROM versions WHERE user = ? AND id = ?').get(...(id == null ? [user] : [user, id])) as any
      if (!v) return false
      await memory(user).write(v.text)
      return true
    },
    /** Deletes everything kept about a person: messages, memory and its earlier versions. */
    forget(user: string) {
      db.query('DELETE FROM messages_fts WHERE rowid IN (SELECT id FROM messages WHERE user = ?)').run(user)
      for (const t of ['messages', 'memory', 'versions']) db.query('DELETE FROM ' + t + ' WHERE user = ?').run(user)
    },
    close: () => db.close(),
  }
}

/** The tool with which the agent searches what was said before. The person is fixed by the view, never by the model. */
export const recallTool = (h: HistoryView) => ({
  name: 'recall',
  description: 'Search the exact words of earlier conversations with this person (also older than your memory notes). Returns short dated excerpts.',
  params: {
    query: { type: 'string' as const, description: 'Words to look for, in any form' },
    from: { type: 'string' as const, description: 'Start of the period, YYYY-MM-DD' },
    to: { type: 'string' as const, description: 'End of the period, YYYY-MM-DD' },
    who: { type: 'string' as const, description: 'person or you' },
  },
  async run(a: Record<string, any>) {
    const t = (s: any, end = false) => { const d = Date.parse(String(s ?? '')); return Number.isFinite(d) ? d + (end ? 86_400_000 - 1 : 0) : undefined }
    const w = a.who === 'you' ? 'agent' : a.who === 'person' || a.who === 'agent' ? a.who : undefined
    const r = await h.search({ query: a.query ? String(a.query) : undefined, from: t(a.from), to: t(a.to, true), who: w })
    return r.length ? r.join('\n---\n') : 'nothing found'
  },
})
