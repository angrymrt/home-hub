# Runs in the panel account at sign-in: keeps the server running and Edge in full screen.
$app = Split-Path $PSScriptRoot -Parent
$data = Join-Path (Split-Path $app -Parent) 'data'
$env:HOME_HUB_DATA = $data
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
$edge = Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'
$url = 'http://127.0.0.1:8787'
$server = $null

while ($true) {
    if ($null -eq $server -or $server.HasExited) {
        $server = Start-Process $node -ArgumentList 'server\src\main.ts' -WorkingDirectory $app `
            -WindowStyle Hidden -PassThru `
            -RedirectStandardOutput (Join-Path $data 'server.log') `
            -RedirectStandardError (Join-Path $data 'server-error.log')
    }

    $healthy = $false
    try { $healthy = (Invoke-RestMethod "$url/api/health" -TimeoutSec 3).ok } catch {}

    $kiosk = Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" |
        Where-Object { $_.CommandLine -like '*--kiosk*' }
    if ($healthy -and -not $kiosk) {
        Start-Process $edge -ArgumentList @(
            '--kiosk', $url, '--edge-kiosk-type=fullscreen', '--no-first-run',
            # The timer's alarm must sound even before the first touch.
            '--autoplay-policy=no-user-gesture-required',
            "--user-data-dir=`"$(Join-Path $data 'edge')`""
        )
    }
    Start-Sleep -Seconds 5
}
