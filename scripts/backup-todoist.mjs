// Saves a copy of your Todoist data to backup/todoist.json.
// Run by the GitHub Action every hour; you can also run it yourself:
//   set TODOIST_TOKEN=... && node scripts/backup-todoist.mjs
// The file is only rewritten when something in Todoist changed.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const API = 'https://api.todoist.com/api/v1';
// Everything worth restoring. Deliberately leaves out the user/settings resources.
const TYPES = ['projects', 'items', 'sections', 'labels', 'notes', 'project_notes', 'filters', 'reminders'];
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(root, 'backup', 'todoist.json');

const token = (process.env.TODOIST_TOKEN || '').trim();
if (!token) { console.error('TODOIST_TOKEN is not set.'); process.exit(1); }

async function call(url, opts = {}) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, ...(opts.headers || {}) } });
    if (r.ok) return r.json();
    if ((r.status === 429 || r.status >= 500) && attempt < 3) { await new Promise(s => setTimeout(s, 5000 * (attempt + 1))); continue; }
    throw new Error(`Todoist answered ${r.status} for ${url.replace(API, '')}: ${(await r.text()).slice(0, 200)}`);
  }
}

const byId = (a, b) => String(a.id).localeCompare(String(b.id));

const sync = await call(`${API}/sync`, {
  method: 'POST',
  body: new URLSearchParams({ sync_token: '*', resource_types: JSON.stringify(TYPES) }),
});

const archived = [];
for (let cursor = null, i = 0; i < 50; i++) {
  const page = await call(`${API}/projects/archived?limit=200${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
  archived.push(...(page.results || []));
  cursor = page.next_cursor;
  if (!cursor) break;
}

const data = { format: 1 };
for (const t of TYPES) data[t] = Array.isArray(sync[t]) ? [...sync[t]].sort(byId) : [];
data.archived_projects = archived.sort(byId);

let previous = null;
try { previous = JSON.parse(await readFile(FILE, 'utf8')); } catch {}
const { changed_at: _, ...prevData } = previous || {};
if (previous && JSON.stringify(prevData) === JSON.stringify(data)) {
  console.log('No changes in Todoist since the last backup.');
} else {
  await mkdir(path.dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify({ changed_at: new Date().toISOString(), ...data }, null, 1) + '\n');
  console.log(`Backed up ${data.projects.length} projects, ${data.items.length} open tasks, ${archived.length} archived projects.`);
}
