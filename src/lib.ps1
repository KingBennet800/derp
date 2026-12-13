# Derp PowerShell library for Windows, dot-sourced by install.ps1 and
# derp-update.ps1. Written for Windows PowerShell 5.1, which every Windows 10
# and 11 machine has.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'  # the progress bar makes downloads crawl
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$DerpRepo = 'KingBennet800/derp'
$Ftp = 'https://ftp.mozilla.org/pub/firefox/releases'
$DerpHome = Join-Path $env:LOCALAPPDATA 'Derp'
$EngineDir = Join-Path $DerpHome 'firefox'
$StagedDir = Join-Path $DerpHome 'firefox.next'
$ProfileDir = Join-Path $DerpHome 'profile'
$Headers = @{ 'User-Agent' = 'derp-installer' }

# Python's official embeddable build, pinned by checksum, for the branding patcher.
$PythonVersion = '3.12.10'
$PythonSha256 = @{
    amd64 = '4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'
    arm64 = '3065efc3d382d1cda66757ac71ade11904fa6e350f5a97eb74811acd71ba5532'
}

function Write-Say([string]$Message) {
    if (-not $env:DERP_QUIET) { Write-Host "> $Message" -ForegroundColor Cyan }
}

# Derp's app ID on Windows: the taskbar, Alt+Tab and notifications show the
# name and icon of the shortcut carrying the same ID as the app's windows.
$DerpAppId = 'Derp.Browser'

function Set-ShortcutAppId([string]$Path, [string]$AppId) {
    # (Its System.AppUserModel.ID, through the shell's property store: WScript.Shell can't set it.)
    if (-not ('DerpShortcut' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DerpShortcut {
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        int GetCount(out uint count);
        int GetAt(uint index, out PropertyKey key);
        int GetValue(ref PropertyKey key, out PropVariant value);
        int SetValue(ref PropertyKey key, ref PropVariant value);
        int Commit();
    }
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    public struct PropertyKey { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Explicit, Size = 24)]
    public struct PropVariant { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr pointer; }
    [DllImport("shell32.dll")]
    static extern int SHGetPropertyStoreFromParsingName([MarshalAs(UnmanagedType.LPWStr)] string path, IntPtr bind, int flags, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);
    public static void SetAppId(string path, string id) {
        Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
        IPropertyStore store;
        Marshal.ThrowExceptionForHR(SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref iid, out store)); // GPS_READWRITE
        PropertyKey key = new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 }; // System.AppUserModel.ID
        PropVariant value = new PropVariant { vt = 31, pointer = Marshal.StringToCoTaskMemUni(id) }; // VT_LPWSTR
        try {
            Marshal.ThrowExceptionForHR(store.SetValue(ref key, ref value));
            Marshal.ThrowExceptionForHR(store.Commit());
        } finally {
            Marshal.FreeCoTaskMem(value.pointer);
            Marshal.ReleaseComObject(store);
        }
    }
}
'@
    }
    [DerpShortcut]::SetAppId($Path, $AppId)
}

function Get-DerpArch {
    if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { 'arm64' } else { 'amd64' }
}

function Save-Url([string]$Url, [string]$Path) {
    # (Gives up on a server that doesn't answer, rather than waiting forever.)
    Invoke-WebRequest -Uri $Url -OutFile $Path -UseBasicParsing -Headers $Headers -TimeoutSec 60
}

function Test-NewerVersion([string]$A, [string]$B) {
    # Is dotted version $A newer than $B? ("159.0.1" vs "159.0")
    if (-not $B) { return [bool]$A }
    $pa = $A.Split('.') | ForEach-Object { [int]$_ }
    $pb = $B.Split('.') | ForEach-Object { [int]$_ }
    for ($i = 0; $i -lt [Math]::Max($pa.Count, $pb.Count); $i++) {
        $x = if ($i -lt $pa.Count) { $pa[$i] } else { 0 }
        $y = if ($i -lt $pb.Count) { $pb[$i] } else { 0 }
        if ($x -ne $y) { return $x -gt $y }
    }
    return $false
}

function Get-LatestFirefoxVersion {
    (Invoke-RestMethod -Uri 'https://product-details.mozilla.org/1.0/firefox_versions.json' -UseBasicParsing).LATEST_FIREFOX_VERSION
}

function Get-EngineVersion([string]$Dir) {
    $ini = Join-Path $Dir 'application.ini'
    if (-not (Test-Path $ini)) { return $null }
    $line = Get-Content $ini | Where-Object { $_ -like 'Version=*' } | Select-Object -First 1
    if ($line) { $line.Substring(8) } else { $null }
}

function Test-DerpRunning {
    $exe = Join-Path $EngineDir 'firefox.exe'
    [bool](Get-Process -Name firefox -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
}

function Get-DerpPython {
    $python = Join-Path $DerpHome 'python\python.exe'
    if (Test-Path $python) { return $python }
    $arch = Get-DerpArch
    Write-Say "Fetching Python $PythonVersion for Derp's patcher"
    $zip = Join-Path $env:TEMP "derp-python-$arch.zip"
    Save-Url "https://www.python.org/ftp/python/$PythonVersion/python-$PythonVersion-embed-$arch.zip" $zip
    if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $PythonSha256[$arch].ToUpper()) {
        Remove-Item $zip -Force
        throw "Python download failed its checksum"
    }
    Expand-Archive -Path $zip -DestinationPath (Join-Path $DerpHome 'python') -Force
    Remove-Item $zip -Force
    return $python
}

function Get-ShortPath([string]$Path) {
    # Firefox's installer can't take quoted paths, so avoid spaces (8.3 names).
    if ($Path -notmatch ' ') { return $Path }
    (New-Object -ComObject Scripting.FileSystemObject).GetFolder($Path).ShortPath
}

# Download, verify and unpack Firefox $Version into $Work; returns the engine folder.
function Get-Firefox([string]$Version, [string]$Work) {
    $platform = if ((Get-DerpArch) -eq 'arm64') { 'win64-aarch64' } else { 'win64' }
    $file = "$platform/en-US/Firefox Setup $Version.exe"
    $setup = Join-Path $Work 'FirefoxSetup.exe'
    Write-Say "Downloading the Firefox $Version engine from ftp.mozilla.org"
    Save-Url "$Ftp/$Version/SHA256SUMS" (Join-Path $Work 'SHA256SUMS')
    Save-Url ("$Ftp/$Version/" + ($file -replace ' ', '%20')) $setup

    Write-Say "Verifying Mozilla's checksum and signature"
    $line = Get-Content (Join-Path $Work 'SHA256SUMS') | Where-Object { $_ -like "*  $file" } | Select-Object -First 1
    if (-not $line) { throw "No checksum for $file in Mozilla's SHA256SUMS" }
    if ((Get-FileHash $setup -Algorithm SHA256).Hash -ne $line.Split(' ')[0].ToUpper()) { throw "Checksum mismatch for $file" }
    $sig = Get-AuthenticodeSignature $setup
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=Mozilla Corporation') {
        throw "Firefox's installer isn't validly signed by Mozilla ($($sig.Status))"
    }

    # The full installer can unpack itself without installing anything.
    $out = Join-Path $Work 'unpacked'
    New-Item -ItemType Directory -Path $out | Out-Null
    $proc = Start-Process -FilePath $setup -ArgumentList "/ExtractDir=$(Get-ShortPath $out)" -Wait -PassThru
    if ($proc.ExitCode -ne 0) { throw "Firefox's installer failed to unpack (exit $($proc.ExitCode))" }
    $engine = Get-ChildItem -Path $out -Filter firefox.exe -Recurse | Select-Object -First 1
    if (-not $engine) { throw "Firefox's installer unpacked no firefox.exe" }
    # (Something may still hold the installer for a moment, say antivirus
    # scanning it; the work folder goes at the end anyway.)
    Remove-Item $setup -Force -ErrorAction SilentlyContinue
    return $engine.DirectoryName
}

function Invoke-DerpPatch([string]$Engine) {
    $env:DERP_HOME = $DerpHome
    $env:DERP_ENGINE = $Engine
    & (Get-DerpPython) -I (Join-Path $DerpHome 'lib\derp-patch.py') | Out-Null
    $code = $LASTEXITCODE
    Remove-Item Env:\DERP_ENGINE
    if ($code -ne 0 -and $code -ne 3) { throw "Branding the engine failed (exit $code)" }
}

# Fetch, verify and brand Firefox $Version into firefox.next.
function New-StagedEngine([string]$Version) {
    $work = Join-Path $env:TEMP ("derp-engine-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Path $work | Out-Null
    try {
        $engine = Get-Firefox $Version $work
        Write-Say "Branding engine $Version"
        Invoke-DerpPatch $engine
        New-Item -ItemType File -Path (Join-Path $engine '.derp-ready') -Force | Out-Null
        if (Test-Path $StagedDir) { Remove-Item $StagedDir -Recurse -Force }
        Move-Item $engine $StagedDir
    } finally {
        Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
    }
}

# Swap the staged engine in, unless Derp is running (then the next update run does).
function Install-StagedEngine {
    if (-not (Test-Path (Join-Path $StagedDir '.derp-ready'))) { return }
    if (Test-DerpRunning) { return }
    $old = "$EngineDir.old"
    if (Test-Path $old) { Remove-Item $old -Recurse -Force }
    if (Test-Path $EngineDir) { Rename-Item $EngineDir (Split-Path $old -Leaf) }
    Rename-Item $StagedDir (Split-Path $EngineDir -Leaf)
    Remove-Item (Join-Path $EngineDir '.derp-ready') -Force
    Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue
}

# The latest release's version, zip and checksum, from its SHA256SUMS (read
# from the release's files; GitHub's API is rate-limited per IP address).
function Get-LatestRelease([string]$Work) {
    $sums = Join-Path $Work 'SHA256SUMS'
    Save-Url "https://github.com/$DerpRepo/releases/latest/download/SHA256SUMS" $sums
    $line = Get-Content $sums | Where-Object { $_ -match ' (derp-(\d+(\.\d+)*)\.zip)$' } | Select-Object -First 1
    if (-not $line) { throw "The latest Derp release lists no zip" }
    $null = $line -match ' (derp-(\d+(\.\d+)*)\.zip)$'
    @{ Version = $Matches[2]; Zip = $Matches[1]; Hash = $line.Split(' ')[0].ToUpper() }
}

# Download a release's zip, check its checksum and unpack it; returns the
# folder holding its install.ps1.
function Expand-Release($Release, [string]$Work) {
    $zipPath = Join-Path $Work $Release.Zip
    Save-Url "https://github.com/$DerpRepo/releases/download/v$($Release.Version)/$($Release.Zip)" $zipPath
    if ((Get-FileHash $zipPath -Algorithm SHA256).Hash -ne $Release.Hash) {
        throw "The Derp release download failed its checksum"
    }
    Expand-Archive -Path $zipPath -DestinationPath $Work -Force
    (Get-ChildItem -Path $Work -Filter install.ps1 -Recurse | Select-Object -First 1).DirectoryName
}
