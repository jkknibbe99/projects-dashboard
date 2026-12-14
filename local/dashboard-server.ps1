<#
.SYNOPSIS
  Runs the Projects Dashboard as a background web server on Windows.

.DESCRIPTION
  install    Register a Task Scheduler task (current user, no admin) that starts
             this folder's serve.py with pythonw (no console window) at log-on, then
             checks every 5 minutes and starts it again if it has stopped.
             Starts it now as well.
  uninstall  Stop the server and remove the task.
  start      Start the task now.
  stop       Stop the server (it starts again at the next check or log-on;
             use uninstall to remove it for good).
  status     Show the task, whether the port answers, and `tailscale serve status`.

  The server listens on 127.0.0.1 only. Expose it to your tailnet once with:
    tailscale serve --bg http://127.0.0.1:8787
  See the README, "Run it locally over Tailscale".

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File local\dashboard-server.ps1 install
  powershell -ExecutionPolicy Bypass -File local\dashboard-server.ps1 status
#>
param(
  [Parameter(Position = 0)][ValidateSet('install', 'uninstall', 'start', 'stop', 'status')]
  [string]$Action = 'status',
  [int]$Port = 8787,
  [string]$Root,                                        # checkout to serve (default: this repo)
  [string]$Python,                                      # path to pythonw.exe
  [string]$TaskName = 'Projects Dashboard server'
)
$ErrorActionPreference = 'Stop'
if (-not $Root) { $Root = Split-Path -Parent $PSScriptRoot }
$Root = (Resolve-Path $Root).Path

function Find-Pythonw {
  if ($Python) { return $Python }
  $w = Get-Command pythonw.exe -ErrorAction SilentlyContinue
  if ($w) { return $w.Source }
  foreach ($cmd in 'python.exe', 'py.exe') {
    $c = Get-Command $cmd -ErrorAction SilentlyContinue
    if ($c -and $c.Source -notlike '*\WindowsApps\*') {
      $exe = & $c.Source -c 'import sys; print(sys.executable)'
      $pw = Join-Path (Split-Path $exe) 'pythonw.exe'
      if (Test-Path $pw) { return $pw }
    }
  }
  throw 'pythonw.exe not found. Install Python 3 or pass -Python <path to pythonw.exe>.'
}

function Get-Listener {
  Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
}

switch ($Action) {
  'install' {
    $pyw = Find-Pythonw
    $serve = Join-Path $PSScriptRoot 'serve.py'
    if (-not (Test-Path $serve)) { throw "Not found: $serve" }
    $act = New-ScheduledTaskAction -Execute $pyw -WorkingDirectory $Root `
      -Argument "`"$serve`" --port $Port --root `"$Root`""
    $logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
    $logon.Repetition = (New-ScheduledTaskTrigger -Once -At (Get-Date) `
        -RepetitionInterval (New-TimeSpan -Minutes 5)).Repetition
    $set = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
      -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
      -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
    Register-ScheduledTask -TaskName $TaskName -Action $act -Trigger $logon -Settings $set `
      -Principal $principal -Description "Serves $Root on http://127.0.0.1:$Port (local\serve.py)" -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskName
    Start-Sleep -Seconds 2
    "Installed task '$TaskName': $pyw serving $Root on 127.0.0.1:$Port"
    & $PSCommandPath status -Port $Port -TaskName $TaskName
  }
  'uninstall' {
    & $PSCommandPath stop -Port $Port -TaskName $TaskName
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    "Removed task '$TaskName'."
  }
  'start' { Start-ScheduledTask -TaskName $TaskName; Start-Sleep -Seconds 2; & $PSCommandPath status -Port $Port -TaskName $TaskName }
  'stop' {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    $l = Get-Listener
    if ($l) {
      $p = Get-Process -Id $l.OwningProcess -ErrorAction SilentlyContinue
      if ($p -and $p.ProcessName -like 'python*') { Stop-Process -Id $p.Id -Confirm:$false }
    }
    "Stopped."
  }
  'status' {
    $t = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($t) {
      $i = $t | Get-ScheduledTaskInfo
      "Task '$TaskName': $($t.State) (last run $($i.LastRunTime), result $($i.LastTaskResult))"
    } else { "Task '$TaskName': not installed" }
    $l = Get-Listener
    if ($l) {
      try {
        $r = Invoke-WebRequest "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 5
        "Server: listening on $($l.LocalAddress):$Port (pid $($l.OwningProcess)), HTTP $($r.StatusCode)"
      } catch { "Server: listening on $Port but not answering: $($_.Exception.Message)" }
    } else { "Server: nothing listening on port $Port" }
    if (Get-Command tailscale -ErrorAction SilentlyContinue) { "`ntailscale serve status:"; tailscale serve status }
  }
}
