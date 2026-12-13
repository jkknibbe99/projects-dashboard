@echo off
rem Starts the Projects Dashboard server (if it isn't already running) and opens it in your browser.
cd /d "%~dp0"
rem Fetch the latest hourly Todoist backup from GitHub (skipped quietly if offline).
git pull --quiet --ff-only >nul 2>&1
start "Projects Dashboard server - close to stop" /min node server.js
timeout /t 1 /nobreak >nul
start "" http://localhost:8080
