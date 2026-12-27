#Requires -RunAsAdministrator
# Copies the built app to C:\HomeHub and starts it whenever the panel account signs in.
# Creates that account, a standard one without a password, if it does not exist yet.
# Run again after every update. Use -Uninstall to remove the task.
param(
    [string]$PanelUser = 'panel',
    [string]$Target = 'C:\HomeHub',
    [switch]$Uninstall
)
$ErrorActionPreference = 'Stop'
$task = 'Home Hub panel'

if ($Uninstall) {
    Unregister-ScheduledTask -TaskName $task -Confirm:$false
    Get-NetFirewallRule -DisplayName $task -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    Write-Host "Removed the task. $Target and its data are left in place."
    return
}

if (-not (Get-LocalUser -Name $PanelUser -ErrorAction SilentlyContinue)) {
    # Windows refuses network sign-in without a password by default, so this works at the device only.
    New-LocalUser -Name $PanelUser -NoPassword -Description $task | Out-Null
    Set-LocalUser -Name $PanelUser -PasswordNeverExpires $true
    # S-1-5-32-545 = Users, which also puts the account on the sign-in screen.
    Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $PanelUser
    Write-Host "Created the standard account '$PanelUser' without a password."
}
$source = Split-Path $PSScriptRoot -Parent
$app = Join-Path $Target 'app'
$data = Join-Path $Target 'data'
$npm = Join-Path $env:ProgramFiles 'nodejs\npm.cmd'

Push-Location $source
try {
    & $npm ci --no-fund
    if ($LASTEXITCODE) { throw 'npm ci failed' }
    & $npm run build
    if ($LASTEXITCODE) { throw 'Build failed' }
} finally { Pop-Location }

# Stop a running copy of the panel before replacing its files.
Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.ExecutablePath -and $_.CommandLine -like '*server\src\main.ts*' } |
    Where-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwner).User -eq $PanelUser } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }

if (Get-NetTCPConnection -LocalPort 8787 -State Listen -ErrorAction SilentlyContinue) {
    Write-Warning 'Something else is using port 8787, probably a server started with npm start. Stop it, or the panel cannot start.'
}

New-Item -ItemType Directory -Force $app, $data | Out-Null
if (Test-Path $app) { Remove-Item (Join-Path $app '*') -Recurse -Force }
foreach ($item in 'package.json', 'package-lock.json', 'server', 'shared', 'scripts') {
    Copy-Item (Join-Path $source $item) $app -Recurse -Force
}
New-Item -ItemType Directory -Force (Join-Path $app 'web') | Out-Null
Copy-Item (Join-Path $source 'web\dist') (Join-Path $app 'web') -Recurse -Force
Push-Location $app
try {
    & $npm ci --omit=dev --no-fund
    if ($LASTEXITCODE) { throw 'npm ci in the target folder failed' }
} finally { Pop-Location }

# Only administrators and the panel account get in; the panel account can only write data.
# S-1-5-32-544 = Administrators, S-1-5-18 = SYSTEM.
$account = "$env:COMPUTERNAME\$PanelUser"
icacls $Target /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "${account}:(OI)(CI)RX" | Out-Null
if ($LASTEXITCODE) { throw 'Setting folder permissions failed' }
icacls $data /grant:r "${account}:(OI)(CI)M" | Out-Null
if ($LASTEXITCODE) { throw 'Setting data permissions failed' }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$app\scripts\start-panel.ps1`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $account
$principal = New-ScheduledTaskPrincipal -UserId $account -LogonType Interactive
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Principal $principal `
    -Settings $settings -Force | Out-Null

# Speakers report changes by UDP, and answer the search the same way.
$node = Join-Path $env:ProgramFiles 'nodejs\node.exe'
Get-NetFirewallRule -DisplayName $task -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $task -Direction Inbound -Program $node -Protocol UDP `
    -RemoteAddress LocalSubnet -Action Allow -Profile Private | Out-Null

# On mains power the panel never sleeps and the screen stays on; the app dims itself.
powercfg /change standby-timeout-ac 0
powercfg /change monitor-timeout-ac 0

# Only starts while the panel account is signed in; otherwise its sign-in does.
Start-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
if ((Get-ScheduledTask -TaskName $task).State -eq 'Running') {
    Write-Host "Installed in $Target and started. Pull down on the panel to refresh it."
} else {
    Write-Host "Installed in $Target. Sign in as '$PanelUser' to start the panel."
}
