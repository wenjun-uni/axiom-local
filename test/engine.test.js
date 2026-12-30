import test from 'node:test'
import assert from 'node:assert/strict'
import { example, check } from '../public/model.js'
import { start, advance, control } from '../engine.js'
import { Store } from '../store.js'

function graph(count = 6) {
  const g = example()
  g.nodes.splice(count)
  for (const n of g.nodes) n.duration = 200
  g.edges = g.edges.filter((e) => e.every((id) => g.nodes.some((n) => id === n.id)))
  return g
}
const states = (r) => r.tasks.map((t) => t.state)
test('cycle, duplicate edge, duplicate ID and missing endpoint rejected before scheduling', () => {
  for (const [edge, re] of [
    [['n5', 'n0'], /循环/],
    [['n1', 'n1'], /循环/],
    [['n0', 'n1'], /已存在/],
    [['n0', 'n9'], /未知/],
  ]) {
    const g = graph()
    g.edges.push(edge)
    assert.throws(() => start(g), re)
  }
  const g = graph()
  g.nodes.push(g.nodes[0])
  assert.match(check(g), /重复/)
})
test('concurrent branches respect capacity, exclusive resources, and joins', () => {
  const g = graph()
  g.limit = 2
  g.nodes[1].resource = 'gpu'
  g.nodes[2].resource = ' gpu '
  const r = start(g)
  advance(g, r, 200)
  assert.deepEqual(states(r), ['done', 'running', 'pending', 'running', 'pending', 'pending'])
  assert.ok(r.events.some((e) => e.message.includes('互斥资源')))
  advance(g, r, 200)
  assert.deepEqual(states(r), ['done', 'done', 'running', 'done', 'pending', 'pending'])
  advance(g, r, 200)
  assert.equal(states(r)[4], 'running')
  advance(g, r, 200)
  advance(g, r, 200)
  assert.equal(r.state, 'done')
  assert.ok(r.samples.every(([, c]) => c <= 2))
  assert.ok(r.tasks.every((t) => t.attempt === 1))
  const capped = graph()
  capped.limit = 1
  const s = start(capped)
  for (let i = 0; i < 6; i++) advance(capped, s, 200)
  assert.equal(s.state, 'done')
  assert.ok(s.samples.every(([, c]) => c <= 1))
})
test('failed task exhausts auto retry, blocks descendants, manual retry skips successful siblings', () => {
  const g = graph()
  g.nodes[2].fail = 2
  const r = start(g)
  for (let i = 0; i < 3; i++) advance(g, r, 200)
  assert.equal(r.state, 'failed')
  assert.deepEqual(states(r), ['done', 'done', 'failed', 'done', 'blocked', 'blocked'])
  assert.equal(r.tasks[2].attempt, 2)
  control(g, r, 'retry')
  for (let i = 0; i < 3; i++) advance(g, r, 200)
  assert.equal(r.state, 'done')
  assert.deepEqual(
    r.tasks.map((t) => t.attempt),
    [1, 1, 3, 1, 1, 1],
  )
  assert.throws(() => control(g, r, 'retry'))
})
test('automatic retry succeeds with deterministic output across fresh runs', () => {
  const g = graph(2)
  g.nodes[1].fail = 1
  const run = () => {
    const r = start(g)
    for (let i = 0; i < 3; i++) advance(g, r, 200)
    return r
  }
  const r = run()
  assert.equal(r.state, 'done')
  assert.equal(r.tasks[1].attempt, 2)
  assert.deepEqual(r.tasks[1].output, run().tasks[1].output)
  g.nodes[0].prompt = '另一主题'
  assert.notEqual(r.tasks[1].output.key, run().tasks[1].output.key)
})
test('pause freezes time, cancel is terminal, controls and graph writes are fenced', (t) => {
  const store = new Store(':memory:')
  t.after(() => store.db.close())
  const { id } = store.command({ action: 'start', key: 'test', rev: 0 })
  const cmd = (action, params = {}) => store.command({ action, id, rev: store.doc.rev, ...params })
  store.tick(100)
  cmd('pause')
  store.tick(500)
  assert.equal(store.doc.run.elapsed, 100)
  assert.throws(() => cmd('edit', { graph: graph(3) }), /取消执行/)
  assert.throws(() => cmd('resume', { id: 'old' }), /失效/)
  assert.throws(() => cmd('resume', { rev: 0 }), /更新/)
  cmd('resume')
  store.tick(100)
  cmd('cancel')
  store.tick(500)
  assert.equal(store.doc.run.elapsed, 200)
  assert.ok(store.doc.run.tasks.every((t) => t.state === 'cancelled'))
  assert.throws(() => cmd('resume'))
  cmd('start', { key: 'second' })
  assert.equal(store.history(id).run.state, 'cancelled')
})
