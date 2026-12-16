# Projects Dashboard

**Self-hosted** on the owner's laptop and reached over Tailscale (later a Raspberry Pi). It is not on GitHub Pages; the site at github.io has been turned off. See "Run it locally over Tailscale" below for the setup.

A dashboard for personal projects, built on Todoist and nothing else.

- Each project is a **section** of one Todoist project ("Side Projects" by default). Its status, summary, tags, links and notes are stored in the section's description, starting with `**Projects Dashboard**`. A section without that line shows as Active.
- Each section's open tasks are the project's tasks, shown in Todoist order and reorderable in the project dialog, with support for priorities, due dates, descriptions, and subtasks. Project cards also show a completion progress bar calculated automatically from completed vs. open tasks (or an optional manual 0–100% override in the project dialog). Setting a project to **Done** archives the section.
- The page calls the Todoist API straight from the browser. Each device asks once for your Todoist API token and keeps it in that browser only.
- Dashboard settings (gear button in the header) let you set **Max active projects** (default `4`, `0` for unlimited) and toggle **Leads scanner & panel** on or off (default on). `local/serve.py` saves them to `data/settings.json` via `/api/settings` (with browser `localStorage` as a cache/fallback).
- An hourly backup runs in the private repo [projects-dashboard-backup](https://github.com/jkknibbe99/projects-dashboard-backup). If Todoist is down, use **Open a backup file** in Settings and pick `backup/todoist.json` from that repo.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole app: HTML, CSS and JavaScript in one file |
| `leads.js` | The Leads panel: open tasks of the "Leads" section in the dashboard's Todoist project (Side Projects), filed by Lead Finder (`C:\Users\jkkni\LeadFinder`). Dismiss a lead, save it as Maybe (the Todoist label `maybe`; shown in a collapsed Maybe group), or make it a dashboard project |
| `reorder.js` | Drag a project card by its grip (or focus the grip and use the arrow keys) to reorder projects. Shown only in the unfiltered "Custom order" view. Saved as Todoist's own section order (Sync API `section_reorder`), so Todoist shows the same order |
| `ideas.js` | The Project ideas panel: open tasks of the "Project ideas" section in Side Projects, ranked by dragging or editing the rank number (Todoist order; drag/arrow reordering active in Rank view), sortable by Rank, `$ then 👍`, or `👍 then $`, with unified tags (`$$$` / `$$` / `$` money tiers, `👍👍👍` / `👍👍` / `👍` interest tiers, and custom tags, searchable with `#tag` or clickable pills) and a compact pencil Edit button. Start an idea to make it a dashboard project, or dismiss it. It can also merge the older `$$$ …`, `$$ …` and `$ …` idea sections into that one list, after showing a preview |
| `dashboard.ico` | Desktop shortcut icon |
| `start-dashboard.cmd` | What the desktop icon runs: pulls the backup repo, then opens the locally served dashboard |

Hosting: the dashboard is served from a checkout of `main` on the laptop and shared to the tailnet with `tailscale serve`; see "Run it locally over Tailscale". Pushing to `main` deploys nothing: pull on the laptop to update it. All paths in the app are relative, so it works from any origin.

## Run it locally over Tailscale

The dashboard runs on a PC you own and is reached from your other devices over [Tailscale](https://tailscale.com). A small static server, `local/serve.py` (Python 3 standard library only), listens on `127.0.0.1` only. `tailscale serve` publishes it to your tailnet over HTTPS, so it's never on the LAN or the internet. It serves only the app's own files (no `.git`, `data/` or token files) and tells browsers to revalidate them, so a `git pull` in the checkout updates the app on the next reload.

**One-time setup (Windows):**

1. Install Python 3 and Tailscale, and sign in. In the Tailscale admin console, under DNS, turn on MagicDNS and HTTPS certificates.
2. Start the server and make it start at log-on, with no console window. From the repo folder, run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File local\dashboard-server.ps1 install
   ```
   This adds a per-user Task Scheduler task, "Projects Dashboard server" (no admin needed). It runs `pythonw local\serve.py` at log-on, then checks every 5 minutes and starts the server again if it has stopped. The defaults are port `8787` and this checkout; `-Port` and `-Root` change them.
3. Publish it to your tailnet. This is saved by Tailscale and survives reboots:
   ```powershell
   tailscale serve --bg http://127.0.0.1:8787
   ```
   `tailscale serve status` shows the address: `https://<machine>.<tailnet>.ts.net/`.

**Day to day:** `local\dashboard-server.ps1 status | start | stop | uninstall`. `stop` lasts only until the next 5-minute check; `uninstall` removes the task. To update the app, `git pull` in the checkout.

**On each device** (phone, other laptops on the same tailnet): with Tailscale connected, open the `https://….ts.net/` address and paste your Todoist token once. The token is saved per address, so keep using the same one.
- iPhone: open it in Safari, tap Share, then **Add to Home Screen**.
- Android or desktop Chrome/Edge: use the menu, then **Install app** (or **Add to Home screen**).

**Staying reachable:** the dashboard is only reachable while the host PC is awake and signed in. Sleep (including Modern Standby) suspends the server. On a laptop, keep it plugged in and set "When I close the lid" to *Do nothing* on power, either in Control Panel → Power Options or with `powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0` and then `powercfg /setactive SCHEME_CURRENT`. Sleep after a reboot isn't a problem: the task starts again when you sign in.

### Later: Raspberry Pi (or any Linux box)

The same files work there. Clone the repo (for example to `/home/pi/hobby-dashboard`), install Tailscale, and run `sudo tailscale up`. Then add a systemd unit, `/etc/systemd/system/projects-dashboard.service`:

```ini
[Unit]
Description=Projects Dashboard static server
After=network.target

[Service]
User=pi
ExecStart=/usr/bin/python3 /home/pi/hobby-dashboard/local/serve.py --port 8787
Restart=always

[Install]
WantedBy=multi-user.target
```

Run `sudo systemctl enable --now projects-dashboard`, then `sudo tailscale serve --bg http://127.0.0.1:8787`. The Pi gets its own `.ts.net` address, so on each device you open the new address and paste your Todoist token once more.
