# Projects Dashboard

**Self-hosted** on the owner's laptop and reached over Tailscale (later a Raspberry Pi). It is not on GitHub Pages; the site at github.io has been turned off. See "Run it locally over Tailscale" below for the setup.

A dashboard for personal projects, built on Todoist and nothing else.

- Each project is a **section** of one Todoist project ("Side Projects" by default). Its status, summary, tags, links and notes are stored in the section's description, starting with `**Projects Dashboard**`. A section without that line shows as Active.
- Each section's open tasks are the project's tasks, sorted by priority and then due date. Setting a project to **Done** archives the section.
- The page calls the Todoist API straight from the browser. Each device asks once for your Todoist API token and keeps it in that browser only.
- An hourly backup runs in the private repo [projects-dashboard-backup](https://github.com/jkknibbe99/projects-dashboard-backup). If Todoist is down, use **Open a backup file** on the page and pick `backup/todoist.json` from that repo.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole app: HTML, CSS and JavaScript in one file |
| `leads.js` | The Leads panel: open tasks of the "Leads" section in the dashboard's Todoist project (Side Projects), filed by Lead Finder (`C:\Users\jkkni\LeadFinder`). Dismiss a lead, or make it a dashboard project |
| `dashboard.ico` | Desktop shortcut icon |
| `start-dashboard.cmd` | What the desktop icon runs: pulls the backup repo, then opens the locally served dashboard |

Hosting: the dashboard is served from a checkout of `main` on the laptop and shared to the tailnet with `tailscale serve`; see "Run it locally over Tailscale". Pushing to `main` deploys nothing: pull on the laptop to update it. All paths in the app are relative, so it works from any origin.
