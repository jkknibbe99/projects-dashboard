# Projects Dashboard

A dashboard for personal projects, built on Todoist.

- **Todoist is the source of truth.** Each dashboard project is a Todoist project (kept under a parent project called "Projects Dashboard"). Its status, summary, tags, links and notes are stored at the top of the Todoist project's description, starting with `**Projects Dashboard**`. Tasks, priorities and due dates are ordinary Todoist tasks.
- **Main copy:** a Claude artifact that reaches Todoist through your claude.ai Todoist connector.
- **Local copy:** `index.html` served by `server.js` on this PC (double-click the desktop icon or `start-dashboard.cmd`). It talks to Todoist with your API token, so it keeps working if Claude is down.
- **Backup:** `.github/workflows/backup-todoist.yml` runs every hour on GitHub, saves your Todoist data to `backup/todoist.json` and commits it when something changed. If Todoist is down, the local copy shows the newest backup, read-only.

## Setup

1. Paste your Todoist API token (Todoist → Settings → Integrations → Developer) into `todoist-token.txt` in this folder. That file is never committed.
2. Add the same token to GitHub as the `TODOIST_TOKEN` secret:
   `gh secret set TODOIST_TOKEN` (it asks you to paste it).
3. Run the backup once by hand: `gh workflow run backup-todoist.yml`, or use the Actions tab on GitHub.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The dashboard page (same file as the Claude artifact) |
| `server.js` | Local server: talks to Todoist, falls back to the backup |
| `start-dashboard.cmd` | Pulls the latest backup and starts the local copy |
| `scripts/backup-todoist.mjs` | The backup script the GitHub Action runs |
| `backup/todoist.json` | Your latest Todoist backup (written by the Action) |
| `data/last-good.json` | The last data the local server got from Todoist (not committed) |
