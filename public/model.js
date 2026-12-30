export const types = {
  input: ['任务输入', 'Manual Input', 'bolt', '#b7ef76', 2200, 'AI Agent 行业趋势'],
  search: ['信息检索', 'Search Agent', 'globe', '#69b5ff', 12400, '查找技术趋势与相关资料'],
  analyze: ['数据分析', 'Analysis Agent', 'chart', '#ba9cff', 18200, '比较关键指标与变化趋势'],
  extract: ['观点提取', 'Insight Agent', 'scan', '#ffba68', 8900, '提炼核心观点与潜在风险'],
  merge: ['综合推理', 'Reasoning Agent', 'brain', '#58dbce', 7600, '整合并行分支，按主题归纳'],
  report: ['生成报告', 'Report Agent', 'file', '#ff8fa2', 5100, '整理研究结论并给出行动建议'],
}
export function makeNode(id, type, x, y) {
  const [title, , , , duration, prompt] = types[type]
  return { id, type, x, y, title, duration, prompt, resource: '', retries: 1, fail: 0 }
}
export function example() {
  const xy = [
    [0, 177],
    [320, 0],
    [320, 177],
    [320, 354],
    [640, 177],
    [960, 177],
  ]
  return {
    name: '智能研究工作流',
    limit: 3,
    nodes: Object.keys(types).map((t, i) => makeNode('n' + i, t, ...xy[i])),
    edges: [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 4],
      [2, 4],
      [3, 4],
      [4, 5],
    ].map((e) => e.map((i) => 'n' + i)),
  }
}
export function check(graph) {
  const { name, limit, nodes, edges } = graph || {}
  const str = (s, n = 40) => typeof s === 'string' && s.length <= n
  const num = (v, min, max) => Number.isInteger(v) && v >= min && v <= max
  if (
    !str(name) ||
    !name.trim() ||
    !num(limit, 1, 8) ||
    !Array.isArray(nodes) ||
    nodes.length > 32 ||
    !Array.isArray(edges) ||
    edges.length > 128
  )
    return '工作流参数无效，最多 32 个节点、128 条连接'
  const ins = new Map(),
    outs = new Map()
  for (const n of nodes) {
    if (
      !n ||
      !str(n.id) ||
      !/^n[\w-]+$/.test(n.id) ||
      typeof n.type !== 'string' ||
      !Object.hasOwn(types, n.type) ||
      !str(n.title, 28) ||
      !n.title.trim() ||
      !str(n.prompt, 500) ||
      !str(n.resource, 32) ||
      !num(n.duration, 200, 120000) ||
      !num(n.retries, 0, 5) ||
      !num(n.fail, 0, 6) ||
      !num(n.x, -10000, 10000) ||
      !num(n.y, -10000, 10000)
    )
      return '节点配置无效'
    if (ins.has(n.id)) return '节点 ID 重复'
    ins.set(n.id, 0)
    outs.set(n.id, new Set())
  }
  for (const e of edges) {
    if (!Array.isArray(e) || e.length !== 2 || !e.every((id) => ins.has(id))) return '连接指向未知节点'
    const [a, b] = e
    if (outs.get(a).has(b)) return '连接已存在'
    outs.get(a).add(b)
    ins.set(b, ins.get(b) + 1)
  }
  const ready = nodes.filter((n) => !ins.get(n.id)).map((n) => n.id)
  for (const a of ready)
    for (const b of outs.get(a)) {
      ins.set(b, ins.get(b) - 1)
      if (!ins.get(b)) ready.push(b)
    }
  return ready.length === nodes.length ? null : '检测到循环依赖，已阻止连接'
}
