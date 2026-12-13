# Projects Dashboard

**Live at https://jkknibbe99.github.io/projects-dashboard/**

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
| `start-dashboard.cmd` | What the desktop icon runs: pulls the backup repo, then opens the site |

Publishing: GitHub Pages serves `main` from the repository root. Push to `main` and the site updates in about a minute.
