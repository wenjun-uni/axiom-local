import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { example } from '../public/model.js'

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'axiom-test-'))
  let child, url
  const boot = async () => {
    child = spawn(process.execPath, ['server.js'], {
      env: { ...process.env, PORT: '0', AXIOM_DATA: dir },
      cwd: new URL('../', import.meta.url),
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [line] = await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
    url = line.toString().trim().split(' ')[1]
  }
  async function kill() {
    if (!child || child.exitCode !== null || child.signalCode) return
    const exit = once(child, 'exit')
    child.kill('SIGKILL')
    assert.equal((await exit)[1], 'SIGKILL')
  }
  t.after(async () => {
    await kill()
    rmSync(dir, { recursive: true, force: true })
  })
  await boot()
  const state = async () => await (await fetch(url + '/api/state')).json()
  const cmd = async (body) => {
    const res = await fetch(url + '/api/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return { status: res.status, ...(await res.json()) }
  }
  return { boot, kill, state, cmd }
}
test(
  'HTTP simultaneous duplicate submissions, competing run and replay after restart',
  { timeout: 15000 },
  async (t) => {
    const { cmd, state, kill, boot } = await fixture(t)
    const body = { action: 'start', key: 'one', rev: 0 }
    const calls = await Promise.all(Array.from({ length: 8 }, () => cmd(body)))
    assert.equal(calls.filter((c) => c.duplicate).length, 7)
    assert.equal(new Set(calls.map((c) => c.id)).size, 1)
    const { id } = calls[0]
    assert.ok(id)
    assert.equal((await state()).rev, 1)
    assert.equal((await cmd({ ...body, key: 'two', rev: 1 })).status, 409)
    assert.equal((await cmd({ action: 'cancel', rev: 1, id })).status, 200)
    await kill()
    await boot()
    assert.equal((await cmd(body)).duplicate, true)
    assert.equal((await state()).run.state, 'cancelled')
  },
)
test(
  'SIGKILL during work restores checkpoint and does not replay the completed upstream',
  { timeout: 15000 },
  async (t) => {
    const { cmd, boot, kill, state } = await fixture(t)
    const g = example()
    g.nodes.splice(2)
    g.edges = [['n0', 'n1']]
    g.nodes[0].duration = 200
    g.nodes[1].duration = 1600
    const cycle = structuredClone(g)
    cycle.edges.push(['n1', 'n0'])
    assert.equal((await cmd({ action: 'edit', graph: cycle, rev: 0 })).status, 400)
    assert.equal((await cmd({ action: 'edit', graph: g, rev: 0 })).status, 200)
    const { id } = await cmd({ action: 'start', key: 'kill', rev: 1 })
    let before
    do {
      await wait(60)
      before = (await state()).run
    } while (before.tasks[1].spent === 0)
    assert.equal(before.state, 'running')
    await kill()
    await wait(300)
    await boot()
    const after = (await state()).run
    assert.equal(after.id, id)
    assert.ok(after.tasks[1].spent >= before.tasks[1].spent)
    assert.ok(after.events.some((e) => e.message.includes('恢复检查点')))
    assert.deepEqual(after.tasks[0].output, before.tasks[0].output)
    t.diagnostic(
      'run ' + id + ' task 2 checkpoint ' + before.tasks[1].spent + ' ms → ' + after.tasks[1].spent + ' ms',
    )
    let end
    do {
      await wait(100)
      end = (await state()).run
    } while (end.state === 'running')
    assert.equal(end.state, 'done')
    assert.deepEqual(
      end.tasks.map((t) => t.attempt),
      [1, 1],
    )
    assert.equal(end.events.filter((e) => e.level === 'START').length, 2)
  },
)
