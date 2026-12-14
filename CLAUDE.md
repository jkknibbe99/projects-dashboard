# Projects Dashboard: notes for coding agents

- **The whole app is `index.html`.** It's static, with no build step, no dependencies and no backend. It is self-hosted on the owner's laptop (later a Raspberry Pi) and reached over Tailscale; see the README, "Run it locally over Tailscale". GitHub Pages is off, and pushing to `main` deploys nothing. Keep every path relative so the app works from any origin, and never commit tailnet names or IPs.
- **This repo is public.** Never commit tokens, Todoist data or backups. Backups live in the private sibling repo `../projects-dashboard-backup`, whose GitHub Action saves the whole Todoist account to `backup/todoist.json` every hour.
- **Data model:** Todoist is the only store.
  - Dashboard project = a section of the Todoist project `DEFAULT_PROJECT` (`6RCV9m895gmfwxxr`, "Side Projects"). The viewer can change it in Todoist settings on the page (saved in localStorage).
  - Project details live in the section description, written by `writeMeta()` and read by `parseMeta()`. Keep the format backward compatible: the first line is `**Projects Dashboard** · Status: X · Touched: ISO`, followed by `Summary:`, `Tags:`, `Links:` (a `- ` list) and `Notes:` (the rest).
  - Done = section archived (`/sections/{id}/archive`).
  - Project ideas (`ideas.js`) = open top-level tasks of the section "Project ideas". The tier is a label (`$$$`, `$$`, `$`), and the rank is the Todoist order (`child_order`, saved with the `/sync` `item_reorder` command). Sections named "Project ideas" or starting with `$` are kept out of the project cards (`ideaKind()`). ideas.js gets its data from index.html's `take()` through the `pd:data` event, and its helpers through `window.pdApi`. The project status `idea` is shown as **Planning**, but is still saved as `Status: Idea`.
  - Tasks = open tasks in the section, sorted by priority, then due date, then Todoist order. The API priority 4 is the UI's P1.
- **Todoist API v1** (`https://api.todoist.com/api/v1`) is called from the browser with `Authorization: Bearer <token>`. CORS is allowed. All calls go through `T()`, `pages()` and the `todoist` object. Lists paginate with `limit`/`cursor` → `results`/`next_cursor`, except `/sections/archived`, which returns `sections`.
- **The backup viewer** reads the backup file's sync format (`sections`, `items` with numeric priority and a `due.date`) through the same `take()` used for live data. If you change field handling, keep both working.
- **Style:** match the owner's KNBTech site: dark `#1a1a1a` → `#0b3b31` gradient, teal accent `#17967a`, Zain font (Audiowide for the logo), translucent panels, teal outlined tag pills.
- **Untrusted text:** Todoist values are untrusted. Escape them with `esc()` before they go into HTML, and only link `https://` URLs.
- **To test without a real token,** override `window.fetch` for `api.todoist.com` in a local copy and serve it over http (not `file://`).
