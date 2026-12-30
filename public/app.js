import { types, makeNode, check } from './model.js'
import { icon } from './icons.js'
const $ = (s) => document.querySelector(s)
const canvas = $('#canvas'),
  world = $('#world'),
  nodes = $('#nodes'),
  wires = $('#wires'),
  popup = $('#popup'),
  dialog = $('dialog'),
  rows = $('#rows')
const esc = (v) =>
  String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;').replaceAll('>', '&gt;')
const labels = {
  pending: '等待中',
  running: '运行中',
  done: '已完成',
  failed: '失败',
  blocked: '已阻止',
  cancelled: '已取消',
  paused: '已暂停',
  waiting: '资源等待',
}
const symbols = {
  pending: 'pending',
  running: 'spin',
  done: 'done',
  failed: 'error',
  cancelled: 'close',
  blocked: 'error',
  paused: 'pause',
  waiting: 'clock',
}
let data,
  g,
  r,
  busy = false,
  online = false,
  selected = '',
  edge = -1,
  source = '',
  drag,
  pan = false,
  space = false
let scale = 1,
  tx = 0,
  ty = 0,
  autoFit = true,
  back = [],
  forward = [],
  tab = 'logs',
  filter = '全部级别',
  noticeTimeout
const locked = () => ['running', 'paused'].includes(r?.state)
const W = 222,
  H = 112
const tile = (type, s = 21) =>
  `<b class="tile" style="--tint:${types[type][3]}">${icon(types[type][2], s)}</b>`
const time = (at) => new Date(at).toTimeString().slice(0, 8) + '.' + String(at % 1000).padStart(3, '0')
const task = (id) => r?.tasks.find((t) => t.id === id)
const node = (id) => g.nodes.find((n) => n.id === id)
const state = (t) =>
  t?.state === 'running' && r.state === 'paused'
    ? 'paused'
    : t?.waiting && t.state === 'pending'
      ? 'waiting'
      : t?.state || 'pending'
const copy = (o) => structuredClone(o)
document.querySelectorAll('[data-i]').forEach((el) => (el.innerHTML = icon(el.dataset.i)))
function note(msg, ms = 2600) {
  clearTimeout(noticeTimeout)
  $('#notice').textContent = msg
  noticeTimeout = setTimeout(() => ($('#notice').textContent = ''), ms)
}
async function request(path, params) {
  const res = await fetch('/api/' + path, params)
  const body = await res.json()
  if (!res.ok) throw Error(body.error)
  return body
}
async function send(action, args = {}) {
  if (busy || !data || !online) {
    note('正在同步，请稍后重试')
    return false
  }
  busy = true
  try {
    const response = await request('command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rev: data.rev,
        id: r?.id,
        action,
        ...(action === 'start' ? { key: crypto.randomUUID() } : {}),
        ...args,
      }),
    })
    receive(response.doc)
    return true
  } catch (e) {
    note(e.message)
    try {
      receive(await request('state'), true)
    } catch {}
    return false
  } finally {
    busy = false
  }
}
async function edit(graph, mode = '', rev = data.rev) {
  const error = check(graph)
  if (error) {
    note(error)
    return
  }
  const before = copy(g)
  if (await send('edit', { graph, rev })) {
    if (mode === 'undo') {
      back.pop()
      forward.push(before)
    } else {
      back.push(before)
      if (back.length > 50) back.shift()
      if (mode === 'redo') forward.pop()
      else forward = []
    }
    tools()
  }
}
function tools() {
  $('#undo').disabled = locked() || !back.length
  $('#redo').disabled = locked() || !forward.length
  $('#limit').disabled = $('#add').disabled = locked()
  $('#limit strong').textContent = g.limit
  $('#add').title = locked() ? '执行结束或取消后可编辑' : '添加节点'
}
function actions() {
  const s = r?.state || 'idle',
    running = s === 'running',
    paused = s === 'paused'
  const label = running
    ? '暂停执行'
    : paused
      ? '继续执行'
      : s === 'failed'
        ? '重试失败节点'
        : r
          ? '重新运行'
          : '运行工作流'
  const action = running ? 'pause' : paused ? 'resume' : s === 'failed' ? 'retry' : 'start'
  $('#actions').innerHTML =
    `<span class="status ${online ? s : 'offline'}">${online ? labels[s] || '就绪' : '重连中'}</span>
  ${locked() ? '<button class="secondary" id="stop" title="取消执行">' + icon('stop') + '</button>' : ''}
  <button class="primary" id="run" ${!online ? 'disabled' : ''}>${icon(s === 'failed' ? 'retry' : running ? 'pause' : 'play')}${label}</button>`
  $('#run').onclick = () => send(action)
  if ($('#stop')) $('#stop').onclick = () => send('cancel')
  tools()
}
function receive(d, reset = false) {
  if (!reset && data && d.seq <= data.seq) return
  const first = !data,
    changed = first || reset || d.rev !== data.rev
  const statusChanged = changed || d.run?.state !== r?.state
  const redraw = changed || d.run?.events.length !== r?.events.length
  if (changed && !busy && !first) {
    back = []
    forward = []
    source = ''
    drag = null
    canvas.classList.remove('moving', 'connecting')
    popup.hidden = true
  }
  data = d
  g = d.graph
  r = d.run
  if (changed) {
    $('#name').textContent = g.name
    nodes.innerHTML = g.nodes
      .map(
        (n) => `<article class="node" data-id="${n.id}" title="双击查看节点详情">
      <div class="nodehead">${tile(n.type)}<div><h3>${esc(n.title)}</h3><small>${types[n.type][1]}</small></div>
      <button class="more" title="节点操作">${icon('dots', 17)}</button></div>
      <div class="nodefoot"></div><div class="progress"><span></span></div>
      ${['input', 'output'].map((k, i) => `<button class="port ${k} ${g.edges.some((e) => e[1 - i] === n.id) ? '' : 'unused'}" title="${i ? '拖至目标节点左侧以连接' : '输入'}" ${locked() ? 'disabled' : ''}></button>`).join('')}
    </article>`,
      )
      .join('')
    if (!node(selected)) selected = ''
    position()
    if (first) fit()
  }
  if (statusChanged) {
    actions()
    if (locked() && source) endLink()
    for (const p of nodes.querySelectorAll('.port')) p.disabled = locked()
  }
  for (const el of nodes.children) {
    const id = el.dataset.id,
      t = task(id),
      s = state(t)
    if (redraw) {
      el.className = 'node ' + s + (selected === id ? ' selected' : '')
      el.querySelector('.nodefoot').innerHTML = icon(symbols[s], 14) + labels[s] + '<time></time>'
      el.querySelector('.output').classList.toggle('lit', s === 'done')
      el.querySelector('.input').classList.toggle(
        'lit',
        g.edges.some(([a, b]) => b === id && task(a)?.state === 'done'),
      )
    }
    el.querySelector('time').textContent = t?.total ? (t.total / 1000).toFixed(2) + ' s' : '—'
    el.querySelector('.progress span').style.width = ['running', 'paused'].includes(s)
      ? Math.min(100, (t.spent / node(id).duration) * 100) + '%'
      : '0'
  }
  if (redraw) {
    links()
    mini()
    renderRows(changed)
  }
  monitor()
}
function bounds() {
  if (!g.nodes.length) return [0, 0, 600, 300]
  const x = g.nodes.map((n) => n.x),
    y = g.nodes.map((n) => n.y)
  const l = Math.min(...x),
    t = Math.min(...y)
  return [l, t, Math.max(...x) + W - l, Math.max(...y) + H - t]
}
const clamp = (v, min, max) => Math.max(min, Math.min(v, max))
function fit() {
  if (!g) return
  const [x, y, w, h] = bounds(),
    cw = canvas.clientWidth,
    ch = canvas.clientHeight
  const pad = cw < 1240 || g.nodes.some((n) => n.x - x < w * 0.23 && n.y - y < 50) ? 140 : 80
  scale = clamp(Math.min((cw - Math.min(128, cw * 0.102)) / w, (ch - pad) / h), 0.08, 1.18)
  tx = (cw - w * scale) / 2 - x * scale
  ty = (ch - h * scale) / 2 - y * scale + 6
  autoFit = true
  transform()
}
function transform() {
  world.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`
  canvas.style.backgroundPosition = tx + 'px ' + ty + 'px'
  const gap = clamp(scale, 0.7, 1.5) * 20 + 'px'
  canvas.style.backgroundSize = gap + ' ' + gap
  $('#scale').textContent = Math.round(scale * 100) + '%'
  mini()
}
let mapView
function mini() {
  const [x, y, w, h] = bounds(),
    k = Math.min(120 / w, 55 / h)
  const a = (140 - w * k) / 2 - x * k,
    b = (74 - h * k) / 2 - y * k
  mapView = { a, b, k }
  const m = $('#mini svg')
  m.setAttribute('viewBox', '0 0 140 74')
  m.innerHTML =
    g.nodes
      .map(
        (n) =>
          `<rect x="${a + n.x * k}" y="${b + n.y * k}" width="${W * k}" height="${H * k}" rx="2" fill="${{ done: '#669643', running: '#b6f65a', failed: '#ff7979' }[state(task(n.id))] || '#43464d'}"/>`,
      )
      .join('') +
    `<rect x="${a - (tx * k) / scale}" y="${b - (ty * k) / scale}" width="${(canvas.clientWidth * k) / scale}" height="${(canvas.clientHeight * k) / scale}" rx="3" stroke="#ffffff40" fill="#ffffff04"/>`
}
function zoom(z, x = canvas.clientWidth / 2, y = canvas.clientHeight / 2) {
  autoFit = false
  z = clamp(z, 0.08, 2)
  tx = x - ((x - tx) * z) / scale
  ty = y - ((y - ty) * z) / scale
  scale = z
  transform()
}
function position() {
  for (const el of nodes.children) {
    const n = drag?.kind === 'node' && el.dataset.id === drag.id ? drag.temp : node(el.dataset.id)
    el.style.transform = `translate(${n.x}px,${n.y}px)`
  }
}
function curve(x, y, u, v) {
  const d = Math.max(52, Math.abs(u - x) * 0.56)
  return 'M' + x + ' ' + y + ' C' + (x + d) + ' ' + y + ' ' + (u - d) + ' ' + v + ' ' + u + ' ' + v
}
function links() {
  const coord = (id) => (drag?.kind === 'node' && drag.id === id ? drag.temp : node(id))
  wires.innerHTML = g.edges
    .map(([a, b], i) => {
      const from = coord(a),
        to = coord(b)
      const path = curve(from.x + W, from.y + 56, to.x, to.y + 56)
      const lit = task(a)?.state === 'done'
      return `<g class="link ${edge === i ? 'selected' : ''}" data-edge="${i}"><path class="wire ${lit ? 'lit' : ''}" d="${path}"/>
    ${lit && state(task(b)) === 'running' ? '<path class="flow" d="' + path + '"/>' : ''}
    <path d="${path}" class="hit"/></g>`
    })
    .join('')
  if (source && coord(source) && drag?.point) {
    const n = coord(source)
    wires.innerHTML +=
      '<path class="wire lit" style="pointer-events:none" d="' +
      curve(n.x + W, n.y + 56, ...drag.point) +
      '"/>'
  }
}
function select(id = '', i = -1) {
  selected = id
  edge = i
  for (const el of nodes.children) el.classList.toggle('selected', el.dataset.id === id)
  links()
}
function connect(to) {
  const a = source
  endLink()
  if (!a || !to) return
  const graph = copy(g)
  graph.edges.push([a, to])
  edit(graph)
}
function endLink() {
  source = ''
  canvas.classList.remove('connecting')
  $('.source')?.classList.remove('source')
  links()
}
function point(e) {
  return [(e.clientX - tx) / scale, (e.clientY - canvas.getBoundingClientRect().top - ty) / scale]
}
canvas.onpointerdown = (e) => {
  if (!g || busy || e.button === 2 || e.target.closest('.floating,#mini,.more') || drag) return
  const el = e.target.closest('.node'),
    id = el?.dataset.id,
    link = e.target.closest('.link')
  const p = { x: e.clientX, y: e.clientY, rev: data.rev }
  if (pan || space || e.button === 1) {
    drag = { ...p, kind: 'pan', tx, ty }
  } else if (source && id) {
    connect(id)
    return
  } else if (e.target.closest('.output') && !locked()) {
    source = id
    drag = { ...p, kind: 'link', point: point(e) }
    canvas.classList.add('connecting')
    e.target.classList.add('source')
  } else {
    endLink()
    if (link) {
      select('', Number(link.dataset.edge))
      return
    }
    select(id)
    drag = id ? { ...p, kind: 'node', id, temp: copy(node(id)) } : { ...p, kind: 'pan', tx, ty }
  }
}
window.addEventListener('pointermove', (e) => {
  if (!drag) return
  const dx = e.clientX - drag.x,
    dy = e.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < 3) return
  drag.moved = true
  if (drag.kind === 'link') {
    drag.point = point(e)
    links()
    return
  }
  canvas.classList.add('moving')
  autoFit = false
  if (drag.kind === 'pan') {
    tx = drag.tx + dx
    ty = drag.ty + dy
    transform()
  } else {
    const n = node(drag.id)
    drag.temp.x = clamp(Math.round(n.x + dx / scale), -10000, 10000)
    drag.temp.y = clamp(Math.round(n.y + dy / scale), -10000, 10000)
    position()
    links()
  }
})
window.addEventListener('pointerup', async (e) => {
  if (!drag) return
  const d = drag
  drag = null
  canvas.classList.remove('moving')
  if (!d.moved) return
  if (d.kind === 'link')
    connect(document.elementFromPoint(e.clientX, e.clientY)?.closest('.node')?.dataset.id)
  if (d.kind === 'node') {
    const graph = copy(g)
    Object.assign(
      graph.nodes.find((n) => n.id === d.id),
      { x: d.temp.x, y: d.temp.y },
    )
    await edit(graph, '', d.rev)
    position()
    links()
  }
})
window.addEventListener('pointercancel', () => {
  drag = null
  canvas.classList.remove('moving')
  if (g) {
    position()
    endLink()
  }
})
canvas.onwheel = (e) => {
  e.preventDefault()
  zoom(scale * Math.exp(-e.deltaY * 0.0016), e.clientX, e.clientY - canvas.getBoundingClientRect().top)
}
$('#mini').onclick = (e) => {
  const m = $('#mini').getBoundingClientRect(),
    { a, b, k } = mapView
  tx = canvas.clientWidth / 2 - ((((e.clientX - m.x) * 140) / m.width - a) * scale) / k
  ty = canvas.clientHeight / 2 - ((((e.clientY - m.y) * 74) / m.height - b) * scale) / k
  autoFit = false
  transform()
}
function hand(on) {
  pan = on
  canvas.classList.toggle('handmode', pan)
  $('#cursor').classList.toggle('on', !pan)
  $('#hand').classList.toggle('on', pan)
}
$('#hand').onclick = () => hand(true)
$('#cursor').onclick = () => hand(false)
$('#fit').onclick = fit
$('#scale').onclick = () => zoom(1)
$('#in').onclick = () => zoom(scale * 1.15)
$('#out').onclick = () => zoom(scale / 1.15)
$('#undo').onclick = () => edit(back.at(-1), 'undo')
$('#redo').onclick = () => edit(forward.at(-1), 'redo')
new ResizeObserver(() => {
  if (g) autoFit ? fit() : mini()
}).observe(canvas)
function menu(anchor, items) {
  const box = anchor.getBoundingClientRect?.() || {
    left: anchor.clientX,
    bottom: anchor.clientY,
    top: anchor.clientY,
  }
  popup.innerHTML = items
    .map(([html, , cls]) => '<button class="' + (cls || '') + '">' + html + '</button>')
    .join('')
  popup.hidden = false
  popup.style.left = clamp(box.left, 8, innerWidth - popup.offsetWidth - 8) + 'px'
  popup.style.top =
    Math.max(
      8,
      box.bottom + popup.offsetHeight + 12 > innerHeight ? box.top - popup.offsetHeight - 6 : box.bottom + 6,
    ) + 'px'
  Array.from(popup.children).forEach(
    (el, i) =>
      (el.onclick = () => {
        popup.hidden = true
        items[i][1]()
      }),
  )
}
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!popup.contains(e.target)) popup.hidden = true
  },
  true,
)
function modal(title, html) {
  dialog.innerHTML =
    '<div class="dialoghead">' +
    title +
    '<button title="关闭">' +
    icon('close', 19) +
    '</button></div>' +
    html
  $('.dialoghead button').onclick = () => dialog.close()
  if (!dialog.open) dialog.showModal()
}
const buttons =
  '<div class="controls"><button type="button" class="secondary">取消</button><button class="primary">保存</button></div>'
function form(title, html, save) {
  const rev = data.rev
  modal(title, '<form>' + html + buttons + '</form>')
  $('dialog .secondary').onclick = () => dialog.close()
  $('dialog form').onsubmit = (e) => {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.target))
    if (!fields.title.trim()) return
    dialog.close()
    const graph = copy(g)
    if (data.rev !== rev) return note('工作流已变更，请重新打开')
    save(graph, fields)
    edit(graph, '', rev)
  }
}
$('#rename').onclick = () =>
  form(
    '重命名工作流',
    '<label>工作流名称<input name="title" maxlength="40" required pattern=".*\\S.*" value="' +
      esc(g.name) +
      '"></label>',
    (graph, f) => (graph.name = f.title.trim()),
  )
$('#limit').onclick = (e) =>
  menu(
    e.currentTarget,
    Array.from({ length: 8 }, (_, i) => [
      String(i + 1) + (i + 1 === g.limit ? ' ' + icon('check') : ''),
      () => {
        const graph = copy(g)
        graph.limit = i + 1
        edit(graph)
      },
    ]),
  )
function addNode(type, original) {
  const graph = copy(g),
    id = 'n' + crypto.randomUUID()
  const n = original
    ? { ...original, id }
    : makeNode(
        id,
        type,
        Math.round((canvas.clientWidth / 2 - tx) / scale - W / 2),
        Math.round((canvas.clientHeight / 2 - ty) / scale - H / 2),
      )
  const baseX = n.x,
    baseY = n.y
  const free = () => g.nodes.every((o) => Math.abs(n.x - o.x) > W + 12 || Math.abs(n.y - o.y) > H + 12)
  for (let i = 1; !free() && i < 150; i++) {
    const a = (Math.PI * 2 * i) / 8
    n.x = Math.round(baseX + Math.round(Math.cos(a)) * Math.ceil(i / 8) * (W + 48))
    n.y = Math.round(baseY + Math.round(Math.sin(a)) * Math.ceil(i / 8) * (H + 36))
  }
  graph.nodes.push(n)
  edit(graph).then(() => {
    if (node(id)) {
      select(id)
      fit()
      details(id)
    }
  })
}
$('#add').onclick = (e) =>
  menu(
    e.currentTarget,
    Object.entries(types).map(([type, t]) => [
      tile(type, 16) + t[0] + '<small>' + t[1] + '</small>',
      () => addNode(type),
      'type',
    ]),
  )
function remove(id, i) {
  if (locked()) return note('执行中无法删除，请先取消执行')
  const graph = copy(g)
  if (id) {
    graph.nodes = graph.nodes.filter((n) => n.id !== id)
    graph.edges = graph.edges.filter((e) => !e.includes(id))
  } else if (i >= 0) graph.edges.splice(i, 1)
  else return
  select()
  edit(graph)
}
function details(id) {
  const n = node(id),
    t = task(id)
  const output = t?.output ? '<pre>' + esc(t.output.text) + '</pre>' : ''
  const title = tile(n.type, 19) + esc(n.title)
  const deps = g.edges.filter((e) => e[1] === id).map(([a]) => node(a).title)
  const info =
    '<div class="hint">上游依赖 · ' +
    esc(deps.join('、') || '无') +
    '<br>本地确定性模拟，输出仅作演示。</div>'
  if (locked()) {
    modal(
      title,
      info +
        '<pre>' +
        esc(n.prompt) +
        '\n\n耗时设定 ' +
        n.duration / 1000 +
        ' s · 自动重试 ' +
        n.retries +
        ' 次\n互斥资源 ' +
        esc(n.resource || '无') +
        ' · 已尝试 ' +
        t.attempt +
        ' 次</pre>' +
        output +
        '<div class="hint">运行结束或取消后可修改配置。</div>',
    )
    return
  }
  form(
    tile(n.type, 19) + '节点配置',
    `
    <label>节点名称<input name="title" required pattern=".*\\S.*" maxlength="28" value="${esc(n.title)}"></label>
    <label>任务指令<textarea name="prompt" maxlength="500">${esc(n.prompt)}</textarea></label>
    <div class="fields">
      <label>模拟耗时（秒）<input type="number" name="duration" required min=".2" max="120" step=".001" value="${n.duration / 1000}"></label>
      <label>互斥资源<input maxlength="32" name="resource" value="${esc(n.resource)}" placeholder="同名资源串行执行"></label>
      <label>自动重试次数<input type="number" required min="0" max="5" name="retries" value="${n.retries}"></label>
      <label>模拟前 N 次失败<input type="number" required min="0" max="6" name="fail" value="${n.fail}"></label>
    </div>${info}${output}`,
    (graph, f) =>
      Object.assign(
        graph.nodes.find((o) => o.id === id),
        {
          ...f,
          title: f.title.trim(),
          resource: f.resource.trim(),
          duration: Math.round(Number(f.duration) * 1000),
          retries: +f.retries,
          fail: +f.fail,
        },
      ),
  )
}
function nodeMenu(anchor, id) {
  select(id)
  const items = [[icon('settings') + (locked() ? '查看详情' : '节点配置'), () => details(id)]]
  if (!locked())
    items.push(
      [icon('copy') + '复制节点', () => addNode(node(id).type, node(id))],
      [icon('trash') + '删除节点', () => remove(id), 'warn'],
    )
  menu(anchor, items)
}
nodes.onclick = (e) => {
  if (e.target.closest('.more')) nodeMenu(e.target.closest('.more'), e.target.closest('.node').dataset.id)
}
nodes.ondblclick = (e) => {
  if (!e.target.closest('button') && e.target.closest('.node')) details(e.target.closest('.node').dataset.id)
}
canvas.oncontextmenu = (e) => {
  e.preventDefault()
  const el = e.target.closest('.node'),
    link = e.target.closest('.link')
  if (el) nodeMenu(e, el.dataset.id)
  else if (link && !locked()) {
    const i = Number(link.dataset.edge)
    select('', i)
    menu(e, [[icon('trash') + '删除连接', () => remove('', i), 'warn']])
  }
}
window.onkeydown = (e) => {
  if (dialog.open || !g) return
  const k = e.key.toLowerCase()
  if (k === 'escape') {
    endLink()
    select()
    popup.hidden = true
  }
  if (k === 'delete' || k === 'backspace') {
    e.preventDefault()
    remove(selected, edge)
  }
  if (e.metaKey || e.ctrlKey) {
    if (k === 'z') {
      e.preventDefault()
      $(e.shiftKey ? '#redo' : '#undo').click()
    }
    return
  }
  if (k === ' ' && !e.target.closest('button')) {
    space = true
    e.preventDefault()
  }
  if (k === 'f') fit()
  if (k === 'v' || k === 'h') hand(k === 'h')
  if (k === 'enter' && selected && !e.target.closest('button')) details(selected)
}
window.onkeyup = (e) => {
  if (e.key === ' ') space = false
}
window.onblur = () => {
  space = false
  if (g && drag) {
    drag = null
    canvas.classList.remove('moving')
    position()
    endLink()
  }
}
function bodyRows(doc, archive = false) {
  const run = doc.run
  if (archive || tab === 'results')
    return (
      run?.tasks
        .filter((t) => t.output)
        .map(
          (t) =>
            `<details><summary>${esc(doc.graph.nodes.find((n) => n.id === t.id).title)} · 模拟输出</summary><pre>${esc(t.output.text)}</pre></details>`,
        )
        .join('') || ''
    )
  return (
    run?.events
      .filter((e) => filter === '全部级别' || e.level === filter)
      .map(
        (e) =>
          `<div class="row"><time>${time(e.at)}</time><span class="level ${e.level}">${e.level}</span><span>${esc(e.message)}</span></div>`,
      )
      .join('') || ''
  )
}
new ResizeObserver(() => {
  const end = rows.scrollHeight - rows.scrollTop - rows.clientHeight < 36
  const h = rows.clientHeight - 20
  if (h > 0) rows.style.setProperty('--row', h / Math.max(1, Math.round(h / 28)) + 'px')
  if (end) rows.scrollTop = rows.scrollHeight
}).observe(rows)
function renderRows(force = false) {
  const end = rows.scrollHeight - rows.scrollTop - rows.clientHeight < 32
  const open = [...rows.querySelectorAll('details')].map((d) => d.open)
  rows.innerHTML =
    bodyRows(data) ||
    '<p class="hint">' + (tab === 'logs' ? '暂无执行日志' : '节点完成后可查看本地模拟输出') + '</p>'
  rows.querySelectorAll('details').forEach((d, i) => (d.open = !!open[i]))
  if ((end || force) && tab === 'logs') rows.scrollTop = rows.scrollHeight
}
for (const id of ['logs', 'results'])
  $('#' + id).onclick = () => {
    tab = id
    $('#logs').classList.toggle('active', tab === 'logs')
    $('#results').classList.toggle('active', tab === 'results')
    $('#filter').hidden = tab !== 'logs'
    renderRows(true)
  }
$('#filter').onclick = (e) =>
  menu(
    e.currentTarget,
    ['全部级别', 'INFO', 'START', 'DONE', 'WARN', 'ERROR'].map((k) => [
      k + (k === filter ? icon('check') : ''),
      () => {
        filter = k
        $('#filter span').textContent = k
        renderRows(true)
      },
    ]),
  )
$('#copy').onclick = async () => {
  try {
    const text =
      tab === 'logs'
        ? [...rows.querySelectorAll('.row')]
            .map((el) => [...el.children].map((c) => c.textContent).join(' '))
            .join('\n')
        : [...rows.querySelectorAll('details')].map((el) => el.textContent).join('\n\n')
    if (!text) return note('暂无可复制内容')
    await navigator.clipboard.writeText(text)
    note('已复制')
  } catch {
    note('浏览器未允许访问剪贴板')
  }
}
$('#history').onclick = async () => {
  try {
    const history = await request('history')
    if (r) history.unshift({ id: r.id, name: g.name, started: r.started, state: r.state })
    modal(
      '运行历史',
      history
        .map(
          (h) =>
            `<button class="item ${h.state}" data-run="${h.id}"><time>${new Date(h.started).toLocaleDateString('zh-CN').slice(5)} ${time(h.started).slice(0, 8)}</time><span>${esc(h.name)}</span><small>${labels[h.state]}</small>${icon('arrow')}</button>`,
        )
        .join('') || '<div class="hint">暂无执行记录</div>',
    )
    dialog.querySelectorAll('[data-run]').forEach(
      (el) =>
        (el.onclick = async () => {
          try {
            const id = el.dataset.run,
              d = r?.id === id ? data : await request('history?id=' + id)
            if (!dialog.open || !el.isConnected) return
            modal(
              esc(d.graph.name),
              ' <div class="hint">' +
                new Date(d.run.started).toLocaleString() +
                ' · ' +
                labels[d.run.state] +
                ' · ' +
                (d.run.elapsed / 1000).toFixed(2) +
                ' s</div>' +
                bodyRows(d, true) +
                d.run.events
                  .map(
                    (e) =>
                      '<div class="row"><time>' +
                      time(e.at) +
                      '</time><span class="level ' +
                      e.level +
                      '">' +
                      e.level +
                      '</span><span>' +
                      esc(e.message) +
                      '</span></div>',
                  )
                  .join(''),
            )
          } catch (err) {
            modal('读取失败', esc(err.message))
          }
        }),
    )
  } catch (err) {
    note(err.message)
  }
}
function monitor() {
  const elapsed = r?.elapsed || 0,
    done = r?.tasks.filter((t) => t.state === 'done').length || 0
  const current = r?.state === 'running' ? r.tasks.filter((t) => t.state === 'running').length : 0
  $('#live').className = online ? 'running' : 'offline'
  $('#live').textContent = online ? '实时' : '离线'
  $('#stats').innerHTML = `<div>执行耗时<strong>${(elapsed / 1000).toFixed(2)}<em>s</em></strong></div>
  <div>已完成<strong>${done}<em>/ ${g.nodes.length}</em></strong></div><div>当前并发<strong>${current}<em>/ ${g.limit}</em></strong></div>`
  const samples = r?.samples || [[0, 0]],
    end = Math.max(10000, elapsed),
    start = Math.max(end - 60000, 0)
  let path = 'M0 77'
  for (const [t, c] of samples)
    path += ' H' + (400 * Math.max(0, t - start)) / (end - start) + ' V' + (77 - (69 * c) / g.limit)
  path += ' H' + (400 * (elapsed - start)) / (end - start)
  $('#plot').title = '并发任务数 · 最近 ' + Math.min(60, Math.ceil(elapsed / 1000)) + ' 秒执行时间'
  $('#plot svg').innerHTML =
    `<defs><linearGradient id="shade" x2="0" y2="1"><stop stop-color="#b6f65a" stop-opacity=".17"/><stop offset="1" stop-color="#b6f65a" stop-opacity="0"/></linearGradient></defs>
  <path d="M0 8H400M0 31H400M0 54H400M0 77H400" stroke="#ffffff18" stroke-dasharray="3 5"/>
  <path d="${path} V80H0Z" fill="url(#shade)"/>
  <path d="${path}" stroke="#b6f65a" stroke-width="1.8" fill="none" vector-effect="non-scaling-stroke"/>`
}
$('#collapse').onclick = () => {
  const fold = $('footer').classList.toggle('fold')
  $('#collapse').innerHTML = icon(fold ? 'up' : 'down')
  $('#collapse').title = fold ? '展开面板' : '折叠面板'
}
$('#grip').onpointerdown = (e) => {
  const grip = e.currentTarget
  grip.setPointerCapture(e.pointerId)
  grip.onpointermove = (ev) => {
    $('footer').classList.remove('fold')
    $('footer').style.setProperty('--foot', clamp(innerHeight - ev.clientY, 160, innerHeight * 0.55) + 'px')
  }
  grip.onlostpointercapture = () => (grip.onpointermove = null)
}
const live = new EventSource('/api/live')
live.onerror = () => {
  online = false
  if (g) {
    actions()
    monitor()
  }
}
live.onmessage = (e) => {
  const first = !data,
    reset = !online
  online = true
  receive(JSON.parse(e.data), reset)
  if (first && data.rev === 0) send('start', { key: 'example-v1' })
}
