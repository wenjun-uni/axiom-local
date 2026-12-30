import { createHash, randomUUID } from 'node:crypto'
import { check } from './public/model.js'

export class Rejected extends Error {
  constructor(message, status = 409) {
    super(message)
    this.status = status
  }
}
export const active = (r) => ['running', 'paused'].includes(r?.state)
const working = (r) => r.tasks.filter((t) => t.state === 'running')
const digest = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const log = (r, level, message, task) => r.events.push({ at: Date.now(), level, message, node: task?.id })
function sample(r) {
  const count = working(r).length
  if (r.samples.at(-1)?.[1] !== count) r.samples.push([r.elapsed, count])
}
// Local, deterministic text simulation. Every input fingerprint includes its ancestors.
export function infer(n, parents) {
  const key = digest([n.type, n.prompt, parents.map((p) => p.key)])
  const seed = parseInt(key.slice(0, 8), 16)
  const topic = parents[0]?.topic || n.prompt || n.title
  const focus = ['工作流自动化', '模型推理成本', '工具调用可靠性', '多智能体协作', '数据隐私', '可观测性'][
    seed % 6
  ]
  const evidence = [...new Set([...parents.flatMap((p) => p.evidence), focus])].slice(-5)
  const notes = parents.map((p) => p.summary).join('\n')
  const findings = [...new Set(parents.flatMap((p) => p.findings || []))].slice(-6)
  const summary = {
    input: '研究主题 · ' + topic,
    search: '模拟检索到 ' + ((seed % 23) + 8) + ' 条资料，相关主题为' + focus + '。',
    analyze: '模拟样本中，' + focus + '的关注度为 ' + ((seed % 45) + 50) + '%。',
    extract: '优先验证' + focus + '在真实业务环境中的适用性。',
    merge: '重点研究方向包括' + evidence.join('、') + '。',
    report: '建议围绕' + focus + '开展小规模验证，记录成本、延迟和成功率。',
  }[n.type]
  if (['search', 'analyze', 'extract'].includes(n.type)) findings.push(summary)
  const text =
    n.type === 'report'
      ? [topic, n.prompt, findings.map((f, i) => i + 1 + '. ' + f).join('\n'), notes, summary]
          .filter(Boolean)
          .join('\n\n')
      : [n.type === 'input' ? '' : topic, n.type === 'input' ? '' : n.prompt, notes, summary]
          .filter(Boolean)
          .join('\n\n')
  return { key, topic, evidence, findings, summary, text }
}
export function start(graph) {
  const err = check(graph)
  if (err || !graph.nodes.length) throw new Rejected(err || '请先添加节点', 400)
  const r = {
    id: randomUUID(),
    state: 'running',
    started: Date.now(),
    elapsed: 0,
    events: [],
    samples: [[0, 0]],
    tasks: graph.nodes.map((n) => ({
      id: n.id,
      state: 'pending',
      attempt: 0,
      spent: 0,
      total: 0,
      budget: n.retries,
    })),
  }
  log(r, 'INFO', '工作流「' + graph.name + '」开始执行')
  log(r, 'INFO', '依赖检查通过 · ' + graph.nodes.length + ' 个节点 · 并发上限 ' + graph.limit)
  schedule(graph, r)
  return r
}
function schedule(g, r) {
  const byId = new Map(r.tasks.map((t) => [t.id, t]))
  const busy = new Set()
  let count = 0
  for (const [i, t] of r.tasks.entries())
    if (t.state === 'running') {
      count++
      const k = g.nodes[i].resource.trim()
      if (k) busy.add(k)
    }
  for (const [i, t] of r.tasks.entries()) {
    if (t.state !== 'pending' || count >= g.limit) continue
    if (g.edges.some(([a, b]) => b === t.id && byId.get(a).state !== 'done')) continue
    const n = g.nodes[i],
      k = n.resource.trim()
    if (k && busy.has(k)) {
      if (!t.waiting) log(r, 'WARN', n.title + ' 等待互斥资源「' + k + '」', t)
      t.waiting = true
      continue
    }
    if (k) busy.add(k)
    count++
    t.state = 'running'
    t.waiting = false
    t.attempt++
    t.spent = 0
    log(r, 'START', n.title + ' 开始执行' + (t.attempt > 1 ? ' · 第 ' + t.attempt + ' 次尝试' : ''), t)
  }
  if (!count) {
    const ok = r.tasks.every((t) => t.state === 'done')
    for (const t of r.tasks) if (t.state === 'pending') t.state = 'blocked'
    r.state = ok ? 'done' : 'failed'
    log(r, ok ? 'DONE' : 'ERROR', ok ? '工作流执行完成' : '存在失败节点，依赖分支已阻止')
  }
  sample(r)
}
export function advance(g, r, ms) {
  if (r?.state !== 'running' || ms <= 0) return
  r.elapsed += ms
  for (const [i, t] of r.tasks.entries()) {
    if (t.state !== 'running') continue
    const n = g.nodes[i]
    t.spent += ms
    t.total += ms
    if (t.spent < n.duration) continue
    if (t.attempt <= n.fail) {
      t.state = 'failed'
      log(r, 'ERROR', n.title + ' 模拟失败 · 第 ' + t.attempt + ' 次尝试', t)
      if (t.budget > 0) {
        t.budget--
        t.state = 'pending'
        log(r, 'WARN', n.title + ' 自动重试', t)
      }
    } else {
      const parents = g.edges
        .filter((e) => e[1] === t.id)
        .map(([a]) => r.tasks.find((x) => x.id === a).output)
      t.output = infer(n, parents)
      t.state = 'done'
      log(r, 'DONE', n.title + ' 执行完成 · ' + (t.total / 1000).toFixed(2) + ' s', t)
    }
  }
  schedule(g, r)
}
export function control(g, r, action) {
  if (action === 'pause' && r.state === 'running') {
    r.state = 'paused'
    log(r, 'INFO', '工作流已暂停')
  } else if (action === 'resume' && r.state === 'paused') {
    r.state = 'running'
    log(r, 'INFO', '继续执行工作流')
  } else if (action === 'cancel' && active(r)) {
    for (const t of r.tasks) if (['pending', 'running'].includes(t.state)) t.state = 'cancelled'
    r.state = 'cancelled'
    log(r, 'WARN', '工作流已取消')
    sample(r)
  } else if (action === 'retry' && r.state === 'failed') {
    for (const t of r.tasks) if (['failed', 'blocked'].includes(t.state)) t.state = 'pending'
    r.state = 'running'
    log(r, 'INFO', '手动重试失败分支')
    schedule(g, r)
  } else throw new Rejected('当前状态不允许此操作')
}
export function recover(r) {
  if (active(r)) log(r, 'WARN', '检测到服务中断，已恢复检查点' + (r.state === 'paused' ? ' · 保持暂停' : ''))
}
