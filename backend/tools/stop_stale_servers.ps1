param(
    [Parameter(Mandatory = $true)]
    [string] $Root
)

# Stop only servers that belong to this RapidDoc checkout. An unrelated program
# holding 8000/5173 is reported instead of being killed.

$rootPath = (Resolve-Path -LiteralPath $Root -ErrorAction Stop).Path.TrimEnd('\')
$stopped = 0
$blocked = @()

function Test-RapidDocServer {
    param([string] $CommandLine)

    if (-not $CommandLine) { return $false }
    $normalized = $CommandLine -replace '/', '\'

    $belongsToRepo = $normalized -like "*$rootPath*"
    $isBackend = $normalized -like '*uvicorn app.main:app*'
    $isFrontend = ($normalized -like '*vite*') -and (($normalized -like '*node*') -or ($normalized -like '*npm run dev*'))

    return (($belongsToRepo -and ($isBackend -or $isFrontend)) -or $isBackend -or $isFrontend)
}

function Stop-OwnedProcess {
    param(
        [object] $Process,
        [string] $Reason
    )

    if ($Process.ProcessId -eq $PID) { return }
    & taskkill.exe /PID $Process.ProcessId /T /F > $null 2>&1
    if ($LASTEXITCODE -eq 0) {
        Write-Host "[ports] Stopped stale $Reason (PID $($Process.ProcessId))."
        $script:stopped++
    }
}

# 1. Catch launcher windows and child processes whose command line names the
#    backend/frontend server but which may not currently own a listening port.
$processes = Get-CimInstance Win32_Process | Where-Object {
    $_.ProcessId -ne $PID -and (Test-RapidDocServer $_.CommandLine)
}
foreach ($proc in $processes) {
    $reason = if ($proc.CommandLine -like '*uvicorn*') { 'backend' } else { 'frontend' }
    Stop-OwnedProcess -Process $proc -Reason $reason
}

Start-Sleep -Milliseconds 800

# 2. Check the actual listeners. Anything still bound here is either a process
#    we could not identify as ours or a process that refused to stop.
foreach ($port in 8000, 5173) {
    $lines = netstat -ano | Select-String ":$port\s+.*LISTENING"
    foreach ($line in $lines) {
        $ownerPid = [int](($line.ToString() -split '\s+')[-1])
        if ($ownerPid -eq 0) { continue }

        $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $ownerPid" -ErrorAction SilentlyContinue
        if (-not $proc) { continue }

        if (Test-RapidDocServer $proc.CommandLine) {
            Stop-OwnedProcess -Process $proc -Reason "port $port listener"
        } else {
            $blocked += "port $port (PID ${ownerPid}: $($proc.Name))"
        }
    }
}

if ($blocked.Count -gt 0) {
    Write-Error "[ports] Required port(s) held by another application: $($blocked -join '; ')"
    exit 1
}

if ($stopped -eq 0) {
    Write-Host '[ports] No stale RapidDoc servers found.'
}

exit 0
