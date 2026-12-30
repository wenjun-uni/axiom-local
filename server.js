import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Store } from './store.js'
import { Rejected } from './engine.js'

const dir = process.env.AXIOM_DATA || fileURLToPath(new URL('data/', import.meta.url))
mkdirSync(dir, { recursive: true })
const store = new Store(dir + '/axiom.sqlite')
const files = new Map(
  ['index.html', 'app.js', 'style.css', 'model.js', 'icons.js', 'axiom.svg'].map((f) => [
    '/' + f,
    readFileSync(new URL('public/' + f, import.meta.url)),
  ]),
)
const clients = new Set()
const frame = () => 'data: ' + JSON.stringify(store.doc) + '\n\n'
// Each event is a full checkpoint. Coalesce updates for a slow reader.
function stream(c, data) {
  if (!c.writableNeedDrain) {
    c.write(data)
    return
  }
  if (c.pendingFrame) return
  c.pendingFrame = true
  c.once('drain', () => {
    c.pendingFrame = false
    if (clients.has(c)) c.write(frame())
  })
}
function publish() {
  if (!clients.size) return
  const data = frame()
  for (const c of clients) stream(c, data)
}
let last = performance.now()
function tick() {
  const now = performance.now(),
    ms = Math.floor(now - last)
  last += ms
  if (store.tick(ms)) publish()
}
const timer = setInterval(tick, 200)
const ping = setInterval(() => {
  for (const c of clients) if (!c.writableNeedDrain) c.write(':ping\n\n')
}, 15000)
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
  )
  function json(data, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json;charset=utf-8' })
    res.end(JSON.stringify(data))
  }
  try {
    const host = req.headers.host
    if (
      !['127.0.0.1', 'localhost'].some((h) => host === h + ':' + server.address().port) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)
    )
      throw new Rejected('限本地访问', 403)
    const url = new URL(req.url, 'http://' + host)
    const path = url.pathname === '/' ? '/index.html' : url.pathname
    if (req.method === 'GET') {
      if (path === '/api/state') return json(store.doc)
      if (path === '/api/history') return json(store.history(url.searchParams.get('id')))
      if (path === '/api/live') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
        clients.add(res)
        res.on('close', () => clients.delete(res))
        res.write(frame())
        return
      }
      if (files.has(path)) {
        const type = { svg: 'image/svg+xml', js: 'text/javascript', css: 'text/css', html: 'text/html' }[
          path.split('.').pop()
        ]
        res.writeHead(200, { 'Content-Type': type + ';charset=utf-8' })
        res.end(files.get(path))
        return
      }
    }
    if (req.method === 'POST' && path === '/api/command') {
      if (req.headers['content-type'] !== 'application/json') throw new Rejected('请求类型无效', 415)
      const parts = []
      let size = 0
      for await (const part of req) {
        if ((size += part.length) > 240000) throw new Rejected('请求过大', 413)
        parts.push(part)
      }
      let body
      try {
        body = JSON.parse(Buffer.concat(parts).toString())
      } catch {
        throw new Rejected('请求无效', 400)
      }
      tick()
      const result = store.command(body)
      publish()
      return json({ ...result, doc: store.doc })
    }
    json({ error: 'Not found' }, 404)
  } catch (e) {
    if (e instanceof Rejected) return json({ error: e.message }, e.status)
    console.error(e)
    json({ error: '服务内部错误' }, 500)
    if (e.code === 'ERR_SQLITE_ERROR') process.exit(1)
  }
})
server.listen(Number(process.env.PORT ?? 4317), '127.0.0.1', () =>
  console.log('AXIOM http://127.0.0.1:' + server.address().port),
)
for (const s of ['SIGINT', 'SIGTERM'])
  process.on(s, () => {
    clearInterval(timer)
    clearInterval(ping)
    server.close()
    store.db.close()
    process.exit(0)
  })
