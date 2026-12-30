import { DatabaseSync } from 'node:sqlite'
import { example, check } from './public/model.js'
import { active, start, control, recover, advance, Rejected } from './engine.js'
import { isDeepStrictEqual } from 'node:util'

export class Store {
  constructor(filename) {
    const db = (this.db = new DatabaseSync(filename))
    db.exec(`PRAGMA locking_mode=EXCLUSIVE;
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS current (id INTEGER PRIMARY KEY, body TEXT);
    CREATE TABLE IF NOT EXISTS requests (key TEXT PRIMARY KEY, run TEXT);
    CREATE TABLE IF NOT EXISTS archive (id TEXT PRIMARY KEY, name TEXT, started INTEGER, state TEXT, body TEXT);`)
    this.write = db.prepare('INSERT OR REPLACE INTO current VALUES(1,?)')
    const data = db.prepare('SELECT body FROM current').get()
    this.doc = data ? JSON.parse(data.body) : { rev: 0, seq: 0, graph: example(), run: null }
    recover(this.doc.run)
    this.write.run(JSON.stringify(this.doc))
  }
  tick(ms) {
    if (this.doc.run?.state !== 'running') return false
    const d = this.doc
    advance(d.graph, d.run, ms)
    d.seq++
    this.write.run(JSON.stringify(d))
    return true
  }
  command(body) {
    const { action, rev, key, id, graph } = body || {}
    const db = this.db,
      d = structuredClone(this.doc)
    if (action === 'start') {
      if (typeof key !== 'string' || !/^[\w-]{1,80}$/.test(key)) throw new Rejected('提交标识无效', 400)
      const old = db.prepare('SELECT run FROM requests WHERE key=?').get(key)
      if (old) return { id: old.run, duplicate: true }
    }
    if (d.rev !== rev) throw new Rejected('工作流已更新，请刷新后重试')
    let archive = false
    if (action === 'start') {
      if (active(d.run)) throw new Rejected('已有执行中的任务')
      d.run = start(d.graph)
      archive = true
    } else if (action === 'edit') {
      const error = check(graph)
      if (error || JSON.stringify(graph).length > 60000) throw new Rejected(error || '工作流过大', 400)
      const prior = structuredClone(d.graph)
      prior.name = graph.name
      prior.nodes.forEach((n, i) => {
        n.x = graph.nodes[i]?.x
        n.y = graph.nodes[i]?.y
      })
      if (!isDeepStrictEqual(graph, prior)) {
        if (active(d.run)) throw new Rejected('请先取消执行，再编辑工作流')
        archive = true
        d.run = null
      }
      d.graph = graph
    } else {
      if (!d.run || d.run.id !== id) throw new Rejected('执行 ID 已失效')
      control(d.graph, d.run, action)
    }
    d.rev++
    d.seq++
    db.exec('BEGIN IMMEDIATE')
    try {
      const r = this.doc.run
      if (archive && r) {
        db.prepare('INSERT INTO archive VALUES(?,?,?,?,?)').run(
          r.id,
          this.doc.graph.name,
          r.started,
          r.state,
          JSON.stringify(this.doc),
        )
        db.exec('DELETE FROM archive WHERE id NOT IN (SELECT id FROM archive ORDER BY started DESC LIMIT 20)')
      }
      if (action === 'start') db.prepare('INSERT INTO requests VALUES(?,?)').run(key, d.run.id)
      this.write.run(JSON.stringify(d))
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    this.doc = d
    return { id: d.run?.id }
  }
  history(id) {
    if (!id) return this.db.prepare('SELECT id,name,started,state FROM archive ORDER BY started DESC').all()
    const row = this.db.prepare('SELECT body FROM archive WHERE id=?').get(id)
    if (!row) throw new Rejected('记录不存在', 404)
    return JSON.parse(row.body)
  }
}
