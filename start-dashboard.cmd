@echo off
rem Opens the Projects Dashboard, after fetching the latest hourly Todoist backup
rem (so it's on this PC if Todoist is ever down). Skipped quietly if offline.
git -C "%~dp0..\projects-dashboard-backup" pull --quiet --ff-only >nul 2>&1
rem Open this PC's own Tailscale HTTPS address (the same origin the other devices
rem use, so the saved Todoist token is shared). The name is looked up each run;
rem without Tailscale, fall back to the local server.
set "DASHBOARD_URL=http://127.0.0.1:8787/"
for /f "usebackq delims=" %%N in (`powershell -NoProfile -NonInteractive -Command "try { $s = tailscale status --json 2>$null | Out-String | ConvertFrom-Json; $n = ([string]$s.Self.DNSName).TrimEnd('.'); if ($s.BackendState -eq 'Running' -and $n -match '^[A-Za-z0-9.-]+$') { $n } } catch {}"`) do set "DASHBOARD_URL=https://%%N/"
start "" "%DASHBOARD_URL%"
