@echo off
rem Opens the Projects Dashboard, after fetching the latest hourly Todoist backup
rem (so it's on this PC if Todoist is ever down). Skipped quietly if offline.
git -C "%~dp0..\projects-dashboard-backup" pull --quiet --ff-only >nul 2>&1
start "" https://jkknibbe99.github.io/projects-dashboard/
