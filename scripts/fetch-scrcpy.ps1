$ErrorActionPreference = "Stop"

$TargetDir = Join-Path $PSScriptRoot "..\src-tauri\resources\scrcpy"
$TempDir = Join-Path $PSScriptRoot "..\.tmp-scrcpy"

if ((Test-Path (Join-Path $TargetDir "scrcpy.exe")) -and (Test-Path (Join-Path $TargetDir "adb.exe"))) {
    Write-Host "scrcpy and adb already present in $TargetDir"
    exit 0
}

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Write-Host "Fetching latest scrcpy release metadata from GitHub..."
$release = Invoke-RestMethod -Uri "https://api.github.com/repos/Genymobile/scrcpy/releases/latest"
$asset = $release.assets | Where-Object { $_.name -match "^scrcpy-win64-v3\..*\.zip$" } | Select-Object -First 1

if (-not $asset) {
    $asset = $release.assets | Where-Object { $_.name -match "^scrcpy-win64-.*\.zip$" } | Select-Object -First 1
}

if (-not $asset) {
    throw "Could not find scrcpy-win64 zip asset in latest release ($($release.tag_name))."
}

Write-Host "Downloading $($asset.name) ($($release.tag_name))..."
New-Item -ItemType Directory -Force -Path $TempDir | Out-Null
$ZipPath = Join-Path $TempDir $asset.name
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $ZipPath

Write-Host "Extracting to $TargetDir..."
Expand-Archive -Path $ZipPath -DestinationPath $TempDir -Force

$ExtractedRoot = Get-ChildItem -Path $TempDir -Directory | Select-Object -First 1
if (-not $ExtractedRoot) {
    throw "Unexpected archive layout in $($asset.name)"
}

New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
Copy-Item -Path (Join-Path $ExtractedRoot.FullName "*") -Destination $TargetDir -Recurse -Force

Remove-Item -Path $TempDir -Recurse -Force
Write-Host "Done! Bundled $($release.tag_name) into $TargetDir"
