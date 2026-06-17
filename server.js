#!/usr/bin/env node
// E2B mini dashboard — read-only view of sandboxes & templates per team.
// Zero dependencies (Node 18+ stdlib + global fetch). Run: node server.js
//
// Config is read from teams.json (same dir) or these env vars:
//   E2B_API_URL   override api_url from teams.json
//   PORT          listen port (default 8088)
//   TEAMS         inline JSON map {"name":"e2b_key",...} (overrides teams.json teams)
// API keys stay server-side; the browser only ever sends a team name.

const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const CONFIG_PATH = path.join(__dirname, 'teams.json')

function loadConfig() {
  let file = { api_url: '', teams: {} }
  try {
    file = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  } catch (err) {
    if (!process.env.TEAMS) {
      console.error(`Could not read ${CONFIG_PATH}: ${err.message}`)
    }
  }
  const apiUrl = (process.env.E2B_API_URL || file.api_url || '').replace(/\/$/, '')
  const teams = process.env.TEAMS ? JSON.parse(process.env.TEAMS) : file.teams || {}
  if (!apiUrl) throw new Error('api_url is not set (teams.json or E2B_API_URL)')
  if (Object.keys(teams).length === 0) throw new Error('no teams configured')
  return { apiUrl, teams }
}

let config = loadConfig()
const PORT = Number(process.env.PORT) || 8088

async function callApi(apiKey, endpoint) {
  const res = await fetch(`${config.apiUrl}${endpoint}`, {
    headers: { 'X-API-Key': apiKey },
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(`${res.status} ${text.slice(0, 200)}`)
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`non-JSON response from ${endpoint}`)
  }
}

async function fetchTeamData(teamName) {
  const apiKey = config.teams[teamName]
  if (!apiKey) throw new Error(`unknown team: ${teamName}`)
  const [sandboxes, templates] = await Promise.all([
    callApi(apiKey, '/sandboxes').catch((e) => ({ __error: e.message })),
    callApi(apiKey, '/templates').catch((e) => ({ __error: e.message })),
  ])
  return { sandboxes, templates }
}

function json(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)

  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(PAGE)
    return
  }

  if (url.pathname === '/api/teams') {
    json(res, 200, { teams: Object.keys(config.teams), apiUrl: config.apiUrl })
    return
  }

  if (url.pathname === '/api/data') {
    const team = url.searchParams.get('team')
    if (!team) return json(res, 400, { error: 'missing team param' })
    try {
      const data = await fetchTeamData(team)
      json(res, 200, data)
    } catch (err) {
      json(res, 500, { error: err.message })
    }
    return
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' })
  res.end('not found')
})

server.listen(PORT, () => {
  console.log(`E2B mini dashboard → http://0.0.0.0:${PORT}`)
  console.log(`API: ${config.apiUrl}`)
  console.log(`Teams: ${Object.keys(config.teams).join(', ')}`)
})

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>E2B Mini Dashboard</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 13px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
         background: #0d1117; color: #e6edf3; }
  header { display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
           padding: 14px 20px; border-bottom: 1px solid #21262d; background: #161b22;
           position: sticky; top: 0; z-index: 5; }
  h1 { font-size: 15px; margin: 0; font-weight: 600; }
  select, button { background: #21262d; color: #e6edf3; border: 1px solid #30363d;
                   border-radius: 6px; padding: 5px 10px; font: inherit; cursor: pointer; }
  button:hover, select:hover { border-color: #8b949e; }
  label { display: flex; align-items: center; gap: 6px; color: #8b949e; }
  .muted { color: #8b949e; }
  .grow { flex: 1; }
  main { padding: 20px; }
  section { margin-bottom: 32px; }
  h2 { font-size: 14px; border-bottom: 1px solid #21262d; padding-bottom: 6px;
       display: flex; gap: 8px; align-items: baseline; }
  .count { color: #8b949e; font-weight: 400; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid #21262d;
           white-space: nowrap; }
  th { color: #8b949e; font-weight: 600; position: sticky; top: 53px; background: #0d1117; }
  tr:hover td { background: #161b22; }
  .pill { display: inline-block; padding: 1px 8px; border-radius: 999px; font-size: 11px; }
  .running, .ready { background: #1a3326; color: #3fb950; }
  .paused, .building { background: #3d2e00; color: #d29922; }
  .error, .failed { background: #3d1418; color: #f85149; }
  .other { background: #21262d; color: #8b949e; }
  .err-box { background: #3d1418; color: #f85149; padding: 10px 14px; border-radius: 6px;
             border: 1px solid #5c1a1f; }
  code { color: #79c0ff; }
</style>
</head>
<body>
<header>
  <h1>E2B Mini Dashboard</h1>
  <label>Team
    <select id="team"></select>
  </label>
  <label>Auto-refresh
    <select id="interval">
      <option value="0">off</option>
      <option value="5000" selected>5s</option>
      <option value="15000">15s</option>
      <option value="30000">30s</option>
    </select>
  </label>
  <button id="refresh">Refresh now</button>
  <span class="grow"></span>
  <span class="muted" id="status"></span>
</header>
<main>
  <div id="error"></div>
  <section>
    <h2>Sandboxes <span class="count" id="sbx-count"></span></h2>
    <div id="sandboxes"></div>
  </section>
  <section>
    <h2>Templates <span class="count" id="tpl-count"></span></h2>
    <div id="templates"></div>
  </section>
</main>
<script>
const $ = (id) => document.getElementById(id)
let timer = null

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

function stateClass(s) {
  s = String(s || '').toLowerCase()
  if (['running', 'ready', 'success', 'built'].includes(s)) return 'running'
  if (['paused', 'building', 'pending', 'waiting'].includes(s)) return 'building'
  if (['error', 'failed'].includes(s)) return 'error'
  return 'other'
}
const pill = (s) => '<span class="pill ' + stateClass(s) + '">' + esc(s || '—') + '</span>'

function fmtTime(t) {
  if (!t) return '—'
  const d = new Date(t)
  if (isNaN(d)) return esc(t)
  return d.toLocaleString()
}

function table(rows, cols) {
  if (!rows.length) return '<p class="muted">none</p>'
  let h = '<table><thead><tr>'
  for (const c of cols) h += '<th>' + esc(c.label) + '</th>'
  h += '</tr></thead><tbody>'
  for (const r of rows) {
    h += '<tr>'
    for (const c of cols) h += '<td>' + (c.render ? c.render(r) : esc(r[c.key])) + '</td>'
    h += '</tr>'
  }
  return h + '</tbody></table>'
}

const SBX_COLS = [
  { label: 'Sandbox ID', key: 'sandboxID', render: (r) => '<code>' + esc(r.sandboxID) + '</code>' },
  { label: 'Alias', key: 'alias' },
  { label: 'State', render: (r) => pill(r.state) },
  { label: 'Template', key: 'templateID', render: (r) => '<code>' + esc(r.templateID) + '</code>' },
  { label: 'CPU', key: 'cpuCount' },
  { label: 'Mem (MB)', key: 'memoryMB' },
  { label: 'Disk (MB)', key: 'diskSizeMB' },
  { label: 'Started', render: (r) => fmtTime(r.startedAt) },
  { label: 'End', render: (r) => fmtTime(r.endAt) },
  { label: 'envd', key: 'envdVersion' },
]

const TPL_COLS = [
  { label: 'Template ID', key: 'templateID', render: (r) => '<code>' + esc(r.templateID) + '</code>' },
  { label: 'Names', render: (r) => esc((r.names || r.aliases || []).join(', ')) },
  { label: 'Build status', render: (r) => pill(r.buildStatus) },
  { label: 'Public', render: (r) => (r.public ? 'yes' : 'no') },
  { label: 'CPU', key: 'cpuCount' },
  { label: 'Mem (MB)', key: 'memoryMB' },
  { label: 'Spawns', key: 'spawnCount' },
  { label: 'Builds', key: 'buildCount' },
  { label: 'Last spawned', render: (r) => fmtTime(r.lastSpawnedAt) },
  { label: 'Updated', render: (r) => fmtTime(r.updatedAt) },
]

function renderList(containerId, data, cols, countId) {
  if (data && data.__error) {
    $(containerId).innerHTML = '<div class="err-box">' + esc(data.__error) + '</div>'
    $(countId).textContent = ''
    return
  }
  const rows = Array.isArray(data) ? data : []
  $(containerId).innerHTML = table(rows, cols)
  $(countId).textContent = rows.length
}

async function load() {
  const team = $('team').value
  if (!team) return
  $('status').textContent = 'loading…'
  $('error').innerHTML = ''
  try {
    const res = await fetch('/api/data?team=' + encodeURIComponent(team))
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || res.status)
    renderList('sandboxes', data.sandboxes, SBX_COLS, 'sbx-count')
    renderList('templates', data.templates, TPL_COLS, 'tpl-count')
    $('status').textContent = 'updated ' + new Date().toLocaleTimeString()
  } catch (err) {
    $('error').innerHTML = '<div class="err-box">' + esc(err.message) + '</div>'
    $('status').textContent = 'error'
  }
}

function resetTimer() {
  if (timer) clearInterval(timer)
  const ms = Number($('interval').value)
  if (ms > 0) timer = setInterval(load, ms)
}

async function init() {
  const res = await fetch('/api/teams')
  const { teams } = await res.json()
  $('team').innerHTML = teams.map((t) => '<option>' + esc(t) + '</option>').join('')
  $('team').onchange = load
  $('interval').onchange = resetTimer
  $('refresh').onclick = load
  resetTimer()
  load()
}
init()
</script>
</body>
</html>`
