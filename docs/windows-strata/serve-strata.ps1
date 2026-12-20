<#
  serve-strata.ps1 - bring up Qwen3.8-Flash-Next IQ3_S on this Windows box with the
  best measured configuration, and keep it serving.

  Measured 2026-11-01 on RTX 3070 8 GB / i7-12700F / 79.8 GB RAM / Win11:
    prefill 721 t/s @4K, 847 @16K, 887 @40K; decode 40.7 t/s (short), 39.3 t/s (16K)
    Q4_K_XL on the same box: 118 t/s prefill, 19.9 t/s decode (do not use for speed)

  Usage:
    powershell -ExecutionPolicy Bypass -File serve-strata.ps1 start
    powershell ... -File serve-strata.ps1 status
    powershell ... -File serve-strata.ps1 stop
    powershell ... -File serve-strata.ps1 set-desired -Desired up|down|image
    powershell ... -File serve-strata.ps1 install-boot-task    # S4U + AtStartup, headless-safe
    powershell ... -File serve-strata.ps1 remove-boot-task
    powershell ... -File serve-strata.ps1 install-task        # legacy interactive task (does not run headless)
    powershell ... -File serve-strata.ps1 remove-task
  Add -RoutePrior for +16-23% decode (upstream warns: may repeat itself in long agent sessions).

  Supervision model on this headless host:
    * The boot task (Strata-Qwen-Serve) is the owner when it exists: S4U principal and
      an AtStartup trigger, so it runs with no interactive logon and survives reboots.
    * It starts the engine only when the declared state in desired is "up", so a switch
      to the image model or an intentional stop is never overridden.
    * The SSH-held supervisor (start) never launches a second engine while the boot task
      exists; it nudges the task instead and keeps its session as a monitor.
#>
param(
  [ValidateSet('start','stop','status','install-task','remove-task','install-boot-task','remove-boot-task','set-desired','boot-start')]
  [string]$Action = 'start',
  [switch]$RoutePrior,
  [int]$Port = 8080,
  [string]$StateDir = "$env:USERPROFILE\strata",
  [ValidateSet('up','down','image')]
  [string]$Desired
)

$ErrorActionPreference = 'Continue'
$exe    = "$env:LOCALAPPDATA\Strata\terminal\current\bin\strata.ps1"
$log    = Join-Path $StateDir 'serve.log'
$flag   = Join-Path $StateDir 'stop.flag'
$desiredFile = Join-Path $StateDir 'desired'
$task   = 'Strata-Serve'
$bootTask = 'Strata-Qwen-Serve'
$health = "http://127.0.0.1:$Port/v1/models"

# Best measured settings. Do not add STRATA_KVA=1: it returned 503 / dropped the engine
# on a 39.6K-token prompt on this box (2 x reproduced, 2026-11-01).
$engineSets = @(
  'STRATA_HC_Q8=1'
  'STRATA_KV_ROT=1'
  'STRATA_ROUTE_TAIL_SKIP=7'
  'STRATA_ATTN_DAILY=1'
  'STRATA_EXPDEC=1'
  'STRATA_QSA_SPLIT_ATTN=1'
  'STRATA_PROMPT_ATTN_IMMA=1'
  'STRATA_HC_UPMIX=1'
  'STRATA_EXCHANGE_ROTATE=1'
  'STRATA_AUX_CPUS=auto'
  'STRATA_PREFILL_CPU_SHARE=auto'
  'STRATA_PREFILL_CPU_SHARE_MAX=16384'
  'vram-reserve-mib=512'
  'kv-resident=20480'
)
if ($RoutePrior) { $engineSets += 'STRATA_ROUTE_PRIOR=1.5' }

function Write-Log([string]$msg) {
  if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Force -Path $StateDir | Out-Null }
  ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $msg) | Out-File -Append -Encoding utf8 $log
}

function Test-Health {
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri $health -TimeoutSec 4
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

function Get-DesiredState {
  $d = Get-Content -Path $desiredFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $d) { return 'up' }
  return $d.Trim()
}

function Test-BootTask {
  return [bool](Get-ScheduledTask -TaskName $bootTask -ErrorAction SilentlyContinue)
}

function Wait-Serving([int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Health) { return $true }
    Start-Sleep -Seconds 3
  }
  return (Test-Health)
}

function Start-Engine {
  $argList = @(
    'launch','--family','qwen','--model','iq3_s',
    '--context','128k','--kv','int8','--vision','off','--mtp','off',
    '--parallel','1','--tune','skip','--no-tui','--yes','--port',"$Port"
  )
  foreach ($s in $engineSets) { $argList += @('--set', $s) }
  Write-Log ("launching: strata " + ($argList -join ' '))
  & $exe @argList 2>&1 | ForEach-Object { $_.ToString() } | Out-File -Append -Encoding utf8 $log
}

function Watch-AsMonitor {
  # The boot task owns the engine; keep this SSH session alive (launchd KeepAlive)
  # and nudge the task when the endpoint is down. Never launch a second engine here.
  $down = 0
  while ($true) {
    Start-Sleep -Seconds 20
    if (Test-Health) { $down = 0; continue }
    $down++
    if ($down -ge 3) {
      Write-Log 'monitor: endpoint down; nudging boot task'
      Start-ScheduledTask -TaskName $bootTask -ErrorAction SilentlyContinue
      $down = 0
      Start-Sleep -Seconds 30
    }
  }
}

function Run-Supervisor {
  $restarts = 0
  while (-not (Test-Path $flag)) {
    Start-Sleep -Seconds 20
    if (Test-Health) { continue }
    if (Test-Path $flag) { break }
    if ($restarts -ge 5) { Write-Log 'giving up after 5 restarts'; break }
    $restarts++
    Write-Log "health check failed; restart $restarts"
    Get-Process strata -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep -Seconds 3
    Start-Engine
  }
  Write-Log 'supervisor exiting'
}

switch ($Action) {
  'status' {
    $up = Test-Health
    "serving  = $up"
    "url      = http://127.0.0.1:$Port/v1"
    "desired  = " + (Get-DesiredState)
    if (Test-BootTask) { "boottask = " + (Get-ScheduledTask -TaskName $bootTask).State } else { "boottask = not installed" }
    $p = Get-Process strata -ErrorAction SilentlyContinue
    if ($p) { "engine   = pid " + ($p.Id -join ',') + "  RAM " + [math]::Round(($p | Measure-Object WorkingSet64 -Sum).Sum/1GB,1) + " GB" }
    else { "engine   = not running" }
    $t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
    if ($t) { "task     = " + $t.State } else { "task     = not installed" }
  }

  'stop' {
    if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Force -Path $StateDir | Out-Null }
    if (Test-BootTask) {
      Stop-ScheduledTask -TaskName $bootTask -ErrorAction SilentlyContinue
      # Stop-ScheduledTask returns before the instance is gone; an immediate restart would be
      # refused with 0x800710E0 ("operator or administrator has refused the request").
      $deadline = (Get-Date).AddSeconds(20)
      while ((Get-Date) -lt $deadline -and (Get-ScheduledTask -TaskName $bootTask).State -eq 'Running') {
        Start-Sleep -Milliseconds 500
      }
    }
    Set-Content -Path $flag -Value 'stop' -Force
    & $exe launch --stop 2>&1 | Out-Null
    Start-Sleep -Seconds 3
    Get-Process strata -ErrorAction SilentlyContinue | Stop-Process -Force
    Write-Log 'stopped'
    'stopped'
  }

  'set-desired' {
    if (-not $Desired) { throw 'set-desired needs -Desired up|down|image' }
    if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Force -Path $StateDir | Out-Null }
    Set-Content -Path $desiredFile -Value $Desired -Force
    Write-Log ("declared state: " + $Desired)
    "desired=$Desired"
  }

  'boot-start' {
    $d = Get-DesiredState
    Write-Log ("boot-start: desired=" + $d)
    if ($d -ne 'up') { Write-Log 'boot-start: skipped (desired is not up)'; return }
    if (Test-Path $flag) { Remove-Item $flag -Force }
    if (-not (Wait-Serving 45)) {
      # No SSH-held supervisor can be serving this early after boot; start it ourselves.
      Start-Engine
    } else {
      Write-Log 'boot-start: already serving (another supervisor), supervising instead'
    }
    Run-Supervisor
  }

  'start' {
    if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Force -Path $StateDir | Out-Null }
    # Only one model stack fits in 8 GiB VRAM: unload the image server first.
    $imgStop = 'C:\Users\visha\models\Qwen-Image-2.1-Uncensored-Q8\Stop-QwenImage.ps1'
    if (Test-Path $imgStop) {
      try { & powershell -NoProfile -ExecutionPolicy Bypass -File $imgStop 2>&1 | Out-Null } catch { }
    }
    if (Test-BootTask) {
      # The boot task is the engine owner on this host. Ask it to run, verify, monitor.
      # Keep nudging the task while it is not running: a start can be refused while a
      # previous instance is still terminating.
      $deadline = (Get-Date).AddSeconds(150)
      while ((Get-Date) -lt $deadline) {
        if (Test-Health) { break }
        $ts = (Get-ScheduledTask -TaskName $bootTask -ErrorAction SilentlyContinue).State
        if ($ts -ne 'Running') {
          Write-Log ('start: boot task state ' + $ts + '; requesting it to serve')
          Start-ScheduledTask -TaskName $bootTask -ErrorAction SilentlyContinue
        }
        Start-Sleep -Seconds 5
      }
      if (Test-Health) {
        Write-Log 'start: serving under the boot task; monitoring from this session'
        "serving on http://127.0.0.1:$Port/v1 (supervised by $bootTask)"
        Watch-AsMonitor
        return
      }
      Write-Log 'start: boot task did not serve in 150s; see boot supervisor log'
      "boot task has not served yet; see $log"
      return
    }
    if (Test-Health) {
      Write-Log 'already serving'
      "already serving on http://127.0.0.1:$Port/v1"
      return
    }
    if (Test-Path $flag) { Remove-Item $flag -Force }
    Start-Engine
    Run-Supervisor
  }

  'install-boot-task' {
    if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Force -Path $StateDir | Out-Null }
    $principal = New-ScheduledTaskPrincipal -UserId "$env:COMPUTERNAME\$env:USERNAME" -LogonType S4U -RunLevel Limited
    $act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}" -Action boot-start' -f $PSCommandPath)
    $trigger = New-ScheduledTaskTrigger -AtStartup
    $trigger.Delay = 'PT30S'
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $bootTask -Action $act -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
    if (-not (Test-Path $desiredFile)) { Set-Content -Path $desiredFile -Value 'up' -Force }
    Write-Log ('boot task installed: ' + $bootTask)
    (Get-ScheduledTask -TaskName $bootTask).State
  }

  'remove-boot-task' {
    Stop-ScheduledTask -TaskName $bootTask -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $bootTask -Confirm:$false -ErrorAction SilentlyContinue
    Write-Log 'boot task removed'
    'removed'
  }

  'install-task' {
    # Legacy interactive token task. It never runs on this headless box (no interactive
    # logon, AtLogOn trigger). Kept only for the record; use install-boot-task instead.
    $script = $PSCommandPath
    $act = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -ExecutionPolicy Bypass -File "{0}" start' -f $script)
    $settings = New-ScheduledTaskSettingsSet -Priority 4 -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 0) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
    $trigger = New-ScheduledTaskTrigger -AtLogOn
    try {
      Register-ScheduledTask -TaskName $task -Action $act -Settings $settings -Trigger $trigger -RunLevel Highest -Force -ErrorAction Stop | Out-Null
      'installed (highest privileges, at logon)'
    } catch {
      Register-ScheduledTask -TaskName $task -Action $act -Settings $settings -Trigger $trigger -Force | Out-Null
      'installed (limited privileges, at logon)'
    }
    Start-ScheduledTask -TaskName $task
    Start-Sleep -Seconds 5
    (Get-ScheduledTask -TaskName $task).State
  }

  'remove-task' {
    Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
    'task removed'
  }
}
