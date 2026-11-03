# overnight.ps1 - runs Claude Code in a loop AND shows progress in one window.
# Usage: powershell -ExecutionPolicy Bypass -File .\overnight.ps1 [-Hours 8] [-PauseSec 30] [-MaxCallMin 180]
# Keys: Enter = refresh now / S = stop after the current call / K = kill the current call and stop / Q = quit now
# Keep this file ASCII only (Windows PowerShell 5.1 breaks on non-ASCII text without BOM).
param(
    [double]$Hours = 8,
    [int]$PauseSec = 30,
    [int]$MaxCallMin = 180,
    [string]$WatchProc = "node",
    [switch]$UseApi   # start on API billing right away (needs user env var YEIN_DEV_API_KEY)
)

# Billing fallback: when the subscription usage limit is hit, switch to API-key billing.
# Set the key once as a USER environment variable (never in this repo):
#   [Environment]::SetEnvironmentVariable("YEIN_DEV_API_KEY", "sk-ant-...", "User")
# Then either pass -UseApi, press A while running, or let the auto-detect switch when a call fails on a limit.
$apiMode = $false
function Enable-Api {
    if ($script:apiMode) { return $true }
    $key = [Environment]::GetEnvironmentVariable("YEIN_DEV_API_KEY", "User")
    if (-not $key) { $key = $env:YEIN_DEV_API_KEY }
    if (-not $key) { $script:lastNote = "no YEIN_DEV_API_KEY set; cannot switch to API"; return $false }
    $env:ANTHROPIC_API_KEY = $key
    $script:apiMode = $true
    Add-Content -Path Logs\overnight.log -Value ("===== switched to API billing at {0:yyyy-MM-dd HH:mm:ss}" -f (Get-Date)) -Encoding UTF8
    return $true
}

Set-Location -LiteralPath $PSScriptRoot

# Safety for the unattended run: never send real mail, never bind the public ports.
$env:DEV_MAIL = "1"
$env:PORT_DEV = "0"
$env:PORT_PLAY = "0"

$first = "Read CLAUDE.md and follow the autonomous mode section. Then read Docs/NEXT_SESSION.md and do every item in order. The user is asleep. Never stop; commit after each item."
$next  = "Continue. Re-read Docs/NEXT_SESSION.md and resume from the next unfinished item. Do not end with failing tests; commit before finishing."

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
New-Item -ItemType Directory -Force Logs | Out-Null
New-Item -ItemType Directory -Force Docs | Out-Null
if ($UseApi) { Enable-Api | Out-Null }

$claudeExe = (Get-Command claude -ErrorAction SilentlyContinue).Source
if (-not $claudeExe) { Write-Host "claude was not found in PATH. Install: irm https://claude.ai/install.ps1 | iex" -ForegroundColor Red; exit 1 }
$gitExe = (Get-Command git -ErrorAction SilentlyContinue).Source
if (-not $gitExe) { Write-Host "git was not found in PATH. Install Git for Windows." -ForegroundColor Red; exit 1 }
$nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) { Write-Host "node was not found in PATH." -ForegroundColor Red; exit 1 }

if (-not (Test-Path .git)) {
    Write-Host "No git repository here yet. Running git init + first commit." -ForegroundColor Yellow
    git init -q
    git add -A
    git commit -q -m "chore: initial overnight setup" 2>$null
}

$start = Get-Date
$end = $start.AddHours($Hours)
$call = 0
$proc = $null
$callStart = $null
$callLog = $null
$nextAt = Get-Date
$stopAfter = $false
$finished = $false
$lastNote = ""

function Kill-Call {
    if ($script:proc -and -not $script:proc.HasExited) {
        & taskkill /PID $script:proc.Id /T /F 2>$null | Out-Null
    }
}

function Save-CallLog([string]$reason) {
    $body = ""
    if ($script:callLog -and (Test-Path $script:callLog)) { $body = Get-Content $script:callLog -Raw -Encoding UTF8 }
    $code = ""
    try { $code = $script:proc.ExitCode } catch {}
    $head = "===== call {0} {1:yyyy-MM-dd HH:mm:ss} -> {2:HH:mm:ss} exit={3} {4}" -f $script:call, $script:callStart, (Get-Date), $code, $reason
    Add-Content -Path Logs\overnight.log -Value $head -Encoding UTF8
    if ($body) { Add-Content -Path Logs\overnight.log -Value $body -Encoding UTF8 }
}

# Non-interactive mode cannot show permission prompts: only commands in .claude/settings.json "allow" run.
# Make sure .claude\settings.json exists BEFORE starting this script (checked below).
# --add-dir lets Claude READ the production yein folder (copy source). Writes there are denied by settings.json.
$prodDir = Join-Path (Split-Path $PSScriptRoot -Parent) "yein"
$common = "--add-dir `"$prodDir`""
if (-not (Test-Path .claude\settings.json)) {
    Write-Host ".claude\settings.json is missing. Without it every command is refused in unattended mode. Create it first." -ForegroundColor Red
    exit 1
}

function Start-Call {
    $script:call++
    # --add-dir takes a list of dirs, so it goes FIRST and -p ends it; the prompt is the last argument.
    if ($script:call -eq 1) { $argStr = "$common -p `"$first`"" } else { $argStr = "$common -p --continue `"$next`"" }
    $script:callLog = "Logs\call_{0:D3}.log" -f $script:call
    $script:proc = Start-Process -FilePath $claudeExe -ArgumentList $argStr -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput $script:callLog -RedirectStandardError ($script:callLog + ".err")
    $script:callStart = Get-Date
}

function Show-Screen {
    $now = Get-Date
    Clear-Host
    Write-Host "=== Overnight: yein-dev ===" -ForegroundColor Cyan
    Write-Host ("Elapsed: {0:hh\:mm\:ss}   Ends at: {1:HH:mm}   Left: {2:hh\:mm\:ss}" -f ($now - $start), $end, ([TimeSpan]::FromSeconds([math]::Max(0, ($end - $now).TotalSeconds))))
    if ($script:finished) {
        Write-Host "Loop: FINISHED $($script:lastNote)" -ForegroundColor Magenta
    } elseif ($script:proc) {
        Write-Host ("Loop: call #{0} running {1:hh\:mm\:ss} (max {2}m){3}" -f $script:call, ($now - $script:callStart), $MaxCallMin, $(if ($script:stopAfter) { "  [will stop after this call]" } else { "" })) -ForegroundColor Magenta
    } else {
        Write-Host ("Loop: next call in {0}s{1}" -f [math]::Max(0, [int]($script:nextAt - $now).TotalSeconds), $(if ($script:lastNote) { "  (" + $script:lastNote + ")" } else { "" })) -ForegroundColor Magenta
    }
    if (Test-Path Docs\STATUS.json) {
        try {
            $s = Get-Content Docs\STATUS.json -Raw -Encoding UTF8 | ConvertFrom-Json
            $pct = [math]::Floor(100 * $s.done / [math]::Max(1, $s.total))
            $bar = ("#" * [math]::Floor($pct / 5)).PadRight(20, "-")
            Write-Host ""
            Write-Host $s.phase -ForegroundColor Yellow
            Write-Host ("[{0}] {1}%  ({2}/{3})" -f $bar, $pct, $s.done, $s.total) -ForegroundColor Green
            Write-Host ("Now   : " + $s.current)
            Write-Host ("Detail: " + $s.detail)
            Write-Host ("Update: " + (Get-Item Docs\STATUS.json).LastWriteTime.ToString("HH:mm:ss"))
        } catch { Write-Host "STATUS.json is being written..." -ForegroundColor DarkGray }
    } else { Write-Host "STATUS.json not found yet..." -ForegroundColor DarkGray }
    Write-Host ""
    Write-Host "Recently changed files:" -ForegroundColor Cyan
    Get-ChildItem server, shared, public, play-public, studio, Tools, tests, Docs, Logs -Recurse -File -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -notlike "*\node_modules\*" -and $_.FullName -notlike "*\dist\*" -and $_.Name -notlike "call_*" -and $_.Name -ne "overnight.log" } |
        Sort-Object LastWriteTime -Descending | Select-Object -First 6 |
        ForEach-Object { Write-Host ("  {0}  {1}" -f $_.LastWriteTime.ToString("HH:mm:ss"), $_.FullName.Substring($PSScriptRoot.Length + 1)) }
    Write-Host ""
    Write-Host "Last commits:" -ForegroundColor Cyan
    git log -5 --oneline 2>$null
    $w = Get-Process $WatchProc -ErrorAction SilentlyContinue
    $pub = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 1001,1002 }
    Write-Host ""
    Write-Host ("Claude running: {0}   {1} processes: {2}   public ports 1001/1002 listening: {3}" -f [bool]($script:proc -and -not $script:proc.HasExited), $WatchProc, @($w).Count, [bool]$pub)
    Write-Host ("Billing: {0}" -f $(if ($script:apiMode) { "API key (credits)" } else { "subscription (auto-switches to API on usage limit; A = switch now)" }))
    Write-Host "(Enter: refresh / S: stop after this call / K: kill call and stop / A: use API key / Q: quit)" -ForegroundColor DarkGray
}

try {
    while ($true) {
        $now = Get-Date
        if ($proc) {
            if ($proc.HasExited) {
                Save-CallLog "done"
                $short = ($now - $callStart).TotalSeconds -lt 120
                $proc = $null
                $nextAt = $now.AddSeconds($PauseSec)
                $lastNote = "call #$call ended at {0:HH:mm:ss}" -f $now
                if ($short -and -not $apiMode) {
                    $txt = ""
                    foreach ($f in @($callLog, ($callLog + ".err"))) { if (Test-Path $f) { $txt += (Get-Content $f -Raw -ErrorAction SilentlyContinue) } }
                    if ($txt -match "usage limit|rate limit|rate_limit|limit reached|hit your limit|out of extra usage") {
                        if (Enable-Api) { $lastNote = "usage limit hit -> switched to API billing" }
                    }
                }
            } elseif (($now - $callStart).TotalMinutes -gt $MaxCallMin) {
                Kill-Call; Save-CallLog "killed (over $MaxCallMin min)"
                $proc = $null
                $nextAt = $now.AddSeconds($PauseSec)
                $lastNote = "call #$call was over $MaxCallMin min and was stopped"
            }
        }
        if (-not $proc -and -not $finished) {
            if ($stopAfter) { $finished = $true; $lastNote = "(stopped by S/K)" }
            elseif ($now -ge $end) { $finished = $true; $lastNote = "(time limit reached)" }
            elseif ($now -ge $nextAt) { Start-Call }
        }
        Show-Screen
        if ($finished) { break }
        $t = 0
        while ($t -lt 100) {
            if ([Console]::KeyAvailable) {
                $k = [Console]::ReadKey($true)
                if ($k.Key -eq "Enter") { break }
                if ($k.Key -eq "S") { $stopAfter = -not $stopAfter; break }
                if ($k.Key -eq "K") { Kill-Call; if ($proc) { Save-CallLog "killed by user" }; $proc = $null; $stopAfter = $true; break }
                if ($k.Key -eq "Q") { throw "quit" }
                if ($k.Key -eq "A") { if (Enable-Api) { $lastNote = "switched to API billing by user (applies from the next call)" }; break }
            }
            if ($proc -and $proc.HasExited) { break }
            Start-Sleep -Milliseconds 100; $t++
        }
    }
} catch {
    if ("$_" -ne "quit") { Write-Host "Error: $_" -ForegroundColor Red }
} finally {
    if ($proc -and -not $proc.HasExited) {
        Kill-Call; Save-CallLog "killed (script closed)"
        Write-Host "The running Claude call was stopped." -ForegroundColor Yellow
    }
}
