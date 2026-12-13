<#
.SYNOPSIS
  Install, update or repair Derp on Windows. Safe to re-run; no admin needed.

.EXAMPLE
  irm https://raw.githubusercontent.com/KingBennet800/derp/main/install.ps1 | iex

.PARAMETER Engine
  Also fetch the newest engine right now.
.PARAMETER Update
  Refresh Derp's files only (what the updater runs).
.PARAMETER CI
  Non-interactive install for CI (no scheduled task).
#>
param([switch]$Engine, [switch]$Update, [switch]$CI)

$ErrorActionPreference = 'Stop'
$Src = $PSScriptRoot

# Run through `irm | iex` or as a lone file: fetch the latest release, check
# it against the release's checksums, and run its installer instead. (Through
# the release's own files: GitHub's API is rate-limited per IP address.)
if (-not $Src -or -not (Test-Path (Join-Path $Src 'src\lib.ps1'))) {
    $ProgressPreference = 'SilentlyContinue'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $releases = 'https://github.com/KingBennet800/derp/releases'
    $work = Join-Path $env:TEMP ('derp-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $work | Out-Null
    $sums = Join-Path $work 'SHA256SUMS'
    Invoke-WebRequest -Uri "$releases/latest/download/SHA256SUMS" -OutFile $sums -UseBasicParsing
    $line = Get-Content $sums | Where-Object { $_ -match ' (derp-(\d+(\.\d+)*)\.zip)$' } | Select-Object -First 1
    if (-not $line) { throw "Couldn't find the latest Derp release" }
    $null = $line -match ' (derp-(\d+(\.\d+)*)\.zip)$'
    $zipPath = Join-Path $work $Matches[1]
    Invoke-WebRequest -Uri "$releases/download/v$($Matches[2])/$($Matches[1])" -OutFile $zipPath -UseBasicParsing
    if ((Get-FileHash $zipPath -Algorithm SHA256).Hash -ne $line.Split(' ')[0].ToUpper()) {
        throw 'The Derp release download failed its checksum'
    }
    Expand-Archive -Path $zipPath -DestinationPath $work -Force
    $installer = Get-ChildItem -Path $work -Filter install.ps1 -Recurse | Select-Object -First 1
    $flags = @()
    if ($Engine) { $flags += '-Engine' }
    if ($Update) { $flags += '-Update' }
    if ($CI) { $flags += '-CI' }
    & powershell -NoProfile -ExecutionPolicy Bypass -File $installer.FullName @flags
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
    return
}

. (Join-Path $Src 'src\lib.ps1')

$version = (Get-Content (Join-Path $Src 'VERSION') -Raw).Trim()
Write-Say "Installing Derp $version for Windows"
foreach ($dir in 'brand', 'config', 'lib', 'profile') {
    New-Item -ItemType Directory -Path (Join-Path $DerpHome $dir) -Force | Out-Null
}
foreach ($f in 'derp.svg', 'derp-private.svg', 'derp-splash.svg', 'derp-glyph.svg', 'derp-private-glyph.svg', 'brand.ftl', 'brand.properties', 'aboutDialog.css', 'build') {
    Copy-Item (Join-Path $Src "brand\$f") (Join-Path $DerpHome 'brand') -Recurse -Force
}
foreach ($f in 'derp-prefs.js', 'policies.json', 'distribution.ini', 'autoconfig.js', 'derp.cfg') {
    Copy-Item (Join-Path $Src "config\$f") (Join-Path $DerpHome 'config') -Force
}
# The new features and theme are copied in beside the old ones, then swapped
# in by renaming: an update stopped partway never leaves Derp without them.
foreach ($dir in 'features', 'theme') {
    $target = Join-Path $DerpHome $dir
    $from = if ($dir -eq 'features') { Join-Path $Src 'src\features' } else { Join-Path $Src 'theme' }
    if (-not (Test-Path $target) -and (Test-Path "$target.old")) { Move-Item "$target.old" $target }
    foreach ($leftover in "$target.new", "$target.old") {
        if (Test-Path $leftover) { Remove-Item $leftover -Recurse -Force }
    }
    Copy-Item $from "$target.new" -Recurse
    if (Test-Path $target) { Move-Item $target "$target.old" }
    Move-Item "$target.new" $target
    Remove-Item "$target.old" -Recurse -Force -ErrorAction SilentlyContinue
}
foreach ($f in 'derp-patch.py', 'lib.ps1', 'derp-update.ps1') {
    $from = Join-Path $Src "src\$f"
    $to = Join-Path $DerpHome "lib\$f"
    # Keep an unchanged patcher's timestamp, so it doesn't trigger a re-brand.
    if (-not (Test-Path $to) -or (Get-FileHash $from).Hash -ne (Get-FileHash $to).Hash) { Copy-Item $from $to -Force }
}
Copy-Item (Join-Path $Src 'uninstall.ps1') (Join-Path $DerpHome 'lib\uninstall.ps1') -Force
Copy-Item (Join-Path $Src 'VERSION') (Join-Path $DerpHome 'VERSION') -Force
Get-DerpPython | Out-Null

# Start menu shortcut.
$exe = Join-Path $EngineDir 'firefox.exe'
$icon = Join-Path $DerpHome 'brand\build\derp.ico'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Derp.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.Arguments = "-profile `"$ProfileDir`""
$shortcut.WorkingDirectory = $EngineDir
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Derp web browser'
$shortcut.Save()

# Derp, not Firefox, on the taskbar, in Alt+Tab and in notifications: the
# engine gives its windows the app ID in TaskBarIDs for its folder (what
# Firefox's own installer writes), and the shortcut carries the same ID, so
# Windows shows the shortcut's name and icon for them.
New-Item -Path 'HKCU:\Software\Mozilla\Firefox\TaskBarIDs' -Force | Out-Null
Set-ItemProperty -Path 'HKCU:\Software\Mozilla\Firefox\TaskBarIDs' -Name $EngineDir -Value $DerpAppId
try {
    Set-ShortcutAppId $link $DerpAppId
} catch {
    Write-Say "Couldn't give the shortcut Derp's app ID ($($_.Exception.Message)); the taskbar may show Firefox's icon."
}

# Let Windows offer Derp under Settings > Apps > Default apps (per user).
$open = "`"$exe`" -profile `"$ProfileDir`" -osint -url `"%1`""
$client = 'HKCU:\Software\Clients\StartMenuInternet\Derp'
$keys = @{
    $client                                    = @{ '(default)' = 'Derp' }
    "$client\DefaultIcon"                      = @{ '(default)' = "$icon,0" }
    "$client\shell\open\command"               = @{ '(default)' = "`"$exe`" -profile `"$ProfileDir`"" }
    "$client\Capabilities"                     = @{ ApplicationName = 'Derp'; ApplicationDescription = 'A fast, fluid web browser'; ApplicationIcon = "$icon,0" }
    "$client\Capabilities\URLAssociations"     = @{ http = 'DerpURL'; https = 'DerpURL' }
    "$client\Capabilities\FileAssociations"    = @{ '.htm' = 'DerpHTML'; '.html' = 'DerpHTML'; '.pdf' = 'DerpHTML'; '.svg' = 'DerpHTML' }
    'HKCU:\Software\Classes\DerpURL'           = @{ '(default)' = 'Derp URL'; 'URL Protocol' = '' }
    'HKCU:\Software\Classes\DerpURL\DefaultIcon' = @{ '(default)' = "$icon,0" }
    'HKCU:\Software\Classes\DerpURL\shell\open\command' = @{ '(default)' = $open }
    'HKCU:\Software\Classes\DerpHTML'          = @{ '(default)' = 'Derp document' }
    'HKCU:\Software\Classes\DerpHTML\DefaultIcon' = @{ '(default)' = "$icon,0" }
    'HKCU:\Software\Classes\DerpHTML\shell\open\command' = @{ '(default)' = $open }
}
foreach ($key in $keys.Keys) {
    New-Item -Path $key -Force | Out-Null
    foreach ($value in $keys[$key].GetEnumerator()) {
        Set-ItemProperty -Path $key -Name $value.Key -Value $value.Value
    }
}
New-Item -Path 'HKCU:\Software\RegisteredApplications' -Force | Out-Null
Set-ItemProperty -Path 'HKCU:\Software\RegisteredApplications' -Name Derp -Value 'Software\Clients\StartMenuInternet\Derp\Capabilities'

# Check for updates every 6 hours (a per-user scheduled task).
if (-not $CI) {
    try {
        $updater = Join-Path $DerpHome 'lib\derp-update.ps1'
        $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$updater`""
        $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 6)
        $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
        Register-ScheduledTask -TaskName 'Derp Update' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
    } catch {
        Write-Say "Couldn't set up automatic updates ($($_.Exception.Message)); run $updater to update."
    }
}

$current = Get-EngineVersion $EngineDir
if (-not $current -or $Engine) {
    $latest = Get-LatestFirefoxVersion
    if (-not $current -or $Engine -or (Test-NewerVersion $latest $current)) {
        New-StagedEngine $latest
        Install-StagedEngine
        if (Test-Path $StagedDir) { Write-Say 'Derp is running; the new engine is used once you quit it' }
    }
} elseif (Test-DerpRunning) {
    Write-Say 'Derp is running; restart it to pick up the changes'
} else {
    Write-Say 'Branding the engine'
    Invoke-DerpPatch $EngineDir
}

if (-not $Update) {
    # Open Derp right away: the first thing it does is have you make your dork.
    if (-not $CI -and -not (Test-DerpRunning)) {
        Start-Process -FilePath $exe -ArgumentList "-profile `"$ProfileDir`""
        Write-Say 'Done. Derp is opening: first, make your dork!'
    } else {
        Write-Say 'Done. Open Derp from the Start menu.'
    }
    Write-Say 'To make it your default browser: Settings > Apps > Default apps > Derp.'
}
