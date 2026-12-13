// Local copy of the Projects Dashboard. No dependencies: run with `node server.js`.
// Talks to Todoist with the token in todoist-token.txt (or the TODOIST_TOKEN variable).
// If Todoist can't be reached it shows the newest backup, read-only:
//   backup/todoist.json  - saved every hour by the GitHub Action (pulled by start-dashboard.cmd)
//   data/last-good.json  - the last data this server got from Todoist
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 8080;
const ROOT = __dirname;
const API = 'https://api.todoist.com/api/v1';
const GIT_BACKUP = path.join(ROOT, 'backup', 'todoist.json');
const LOCAL_BACKUP = path.join(ROOT, 'data', 'last-good.json');
const TOKEN_FILE = path.join(ROOT, 'todoist-token.txt');

function token() {
  if (process.env.TODOIST_TOKEN) return process.env.TODOIST_TOKEN.trim();
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { return ''; }
}

async function todoist(p, opts = {}) {
  const t = token();
  if (!t) { const e = new Error('No Todoist token yet: paste yours into todoist-token.txt.'); e.offline = true; throw e; }
  let r;
  try {
    r = await fetch(API + p, { ...opts, signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${t}`, ...(opts.headers || {}) } });
  } catch (err) { const e = new Error('Couldn’t reach Todoist.'); e.offline = true; throw e; }
  if (r.status >= 500 || r.status === 429) { const e = new Error(`Todoist is having trouble (${r.status}).`); e.offline = true; throw e; }
  if (!r.ok) throw new Error(`Todoist answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.status === 204 ? null : r.json();
}
const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });

// Turn Todoist's own format (sync API / backup file) into what the page uses.
function shape(raw) {
  const projects = [];
  for (const p of raw.projects || []) if (!p.is_deleted) projects.push({ id: String(p.id), name: p.name || '', description: p.description || '', archived: !!p.is_archived, inbox: !!p.inbox_project });
  for (const p of raw.archived_projects || []) if (!projects.some(x => x.id === String(p.id))) projects.push({ id: String(p.id), name: p.name || '', description: p.description || '', archived: true, inbox: false });
  const tasks = (raw.items || []).filter(t => !t.checked && !t.is_deleted).map(t => ({
    id: String(t.id), content: t.content || '', projectId: String(t.project_id), parentId: t.parent_id ? String(t.parent_id) : null,
    priority: 'p' + (5 - (Number(t.priority) || 1)), due: t.due && t.due.date ? String(t.due.date).slice(0, 10) : '', order: Number(t.child_order) || 0,
  }));
  return { projects, tasks };
}

let cache = null, cacheAt = 0;
async function live() {
  if (cache && Date.now() - cacheAt < 15000) return cache;
  const sync = await todoist('/sync', { method: 'POST', body: new URLSearchParams({ sync_token: '*', resource_types: JSON.stringify(['projects', 'items']) }) });
  const archived = [];
  for (let cursor = null, i = 0; i < 20; i++) {
    const page = await todoist(`/projects/archived?limit=200${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    archived.push(...(page.results || [])); cursor = page.next_cursor; if (!cursor) break;
  }
  const raw = { projects: sync.projects, items: sync.items, archived_projects: archived };
  try { fs.mkdirSync(path.dirname(LOCAL_BACKUP), { recursive: true }); fs.writeFileSync(LOCAL_BACKUP, JSON.stringify({ changed_at: new Date().toISOString(), ...raw })); } catch {}
  cache = { source: 'todoist', ...shape(raw) }; cacheAt = Date.now();
  return cache;
}
function fromBackup(reason) {
  const read = f => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return { j, at: Date.parse(j.changed_at) || fs.statSync(f).mtimeMs }; } catch { return null; } };
  const best = [read(GIT_BACKUP), read(LOCAL_BACKUP)].filter(Boolean).sort((a, b) => b.at - a.at)[0];
  if (!best) return { source: 'none', reason, projects: [], tasks: [] };
  return { source: 'backup', reason, backupAt: new Date(best.at).toISOString(), ...shape(best.j) };
}

async function op(b) {
  cache = null;
  switch (b.op) {
    case 'createProject': {
      const p = await todoist('/projects', json('POST', { name: b.name, description: b.description || '', color: 'teal', ...(b.parentId ? { parent_id: b.parentId } : {}) }));
      return { id: String(p.id) };
    }
    case 'updateProject': {
      const body = {}; if (b.name != null) body.name = b.name; if (b.description != null) body.description = b.description;
      await todoist(`/projects/${encodeURIComponent(b.id)}`, json('POST', body)); return {};
    }
    case 'archive': await todoist(`/projects/${encodeURIComponent(b.id)}/${b.archived ? 'archive' : 'unarchive'}`, json('POST')); return {};
    case 'addTask': await todoist('/tasks', json('POST', { content: b.content, project_id: b.projectId, priority: 5 - Number(String(b.priority || 'p4').slice(1)) })); return {};
    case 'closeTask': await todoist(`/tasks/${encodeURIComponent(b.id)}/close`, json('POST')); return {};
    case 'reopenTask': await todoist(`/tasks/${encodeURIComponent(b.id)}/reopen`, json('POST')); return {};
  }
  throw new Error('Unknown action');
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > 1e6) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))); req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const p = new URL(req.url, 'http://localhost').pathname;
  try {
    if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(path.join(ROOT, 'index.html')), 'text/html; charset=utf-8');
    if (p === '/api/data' && req.method === 'HEAD') return send(res, 200, '');
    if (p === '/api/data' && req.method === 'GET') {
      try { return send(res, 200, await live()); }
      catch (e) { if (e.offline) return send(res, 200, fromBackup(e.message)); throw e; }
    }
    if (p === '/api/op' && req.method === 'POST') {
      try { return send(res, 200, await op(JSON.parse(await readBody(req)))); }
      catch (e) { return send(res, e.offline ? 503 : 400, { error: e.message }); }
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) { console.error(e); send(res, 500, { error: e.message }); }
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`Port ${PORT} is already in use: the dashboard is probably already running.`); process.exit(0); }
  throw e;
});
server.listen(PORT, '0.0.0.0', () => {
  console.log('Projects Dashboard running.');
  console.log(`  This PC:        http://localhost:${PORT}`);
  for (const [name, addrs] of Object.entries(os.networkInterfaces()))
    for (const a of addrs || []) if (a.family === 'IPv4' && !a.internal) console.log(`  ${name.padEnd(15)} http://${a.address}:${PORT}`);
  console.log(token() ? 'Using your Todoist token.' : 'No Todoist token found: paste yours into todoist-token.txt, then restart.');
  console.log('Close this window to stop the dashboard.');
});
