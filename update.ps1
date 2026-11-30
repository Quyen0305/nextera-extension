param(
  [switch]$CheckOnly,
  [switch]$Force,
  [switch]$Json
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$RepoSlug = 'Quyen0305/nextera-extension'
$RawManifestUrl = "https://raw.githubusercontent.com/$RepoSlug/main/manifest.json"
$ApiManifestUrl = "https://api.github.com/repos/$RepoSlug/contents/manifest.json?ref=main"
$ReleaseApiUrl = "https://api.github.com/repos/$RepoSlug/releases/latest"
$MainZipUrl = "https://github.com/$RepoSlug/archive/refs/heads/main.zip"
$ExtDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LocalManifestPath = Join-Path $ExtDir 'manifest.json'

function Out-Info([string]$Msg) {
  if (-not $Json) { Write-Host $Msg }
}

function Return-Result($Obj, [int]$ExitCode = 0) {
  if ($Json) {
    Write-Output ($Obj | ConvertTo-Json -Compress)
  } elseif (-not $Obj.ok) {
    Write-Error $Obj.message
  }
  exit $ExitCode
}

function Parse-ExtVersion([string]$Raw) {
  if ([string]::IsNullOrWhiteSpace($Raw)) { return $null }
  $Clean = $Raw.Trim() -replace '^[vV]', ''
  if ($Clean -notmatch '^\d+(?:\.\d+){0,3}$') { return $null }
  $Parts = $Clean.Split('.') | ForEach-Object { [int]$_ }
  while ($Parts.Count -lt 4) { $Parts += 0 }
  return ,$Parts
}

function Compare-ExtVersion([string]$A, [string]$B) {
  $Pa = Parse-ExtVersion $A
  $Pb = Parse-ExtVersion $B
  if ($null -eq $Pa -or $null -eq $Pb) { return 0 }
  for ($i = 0; $i -lt 4; $i++) {
    if ($Pa[$i] -ne $Pb[$i]) { return $(if ($Pa[$i] -gt $Pb[$i]) { 1 } else { -1 }) }
  }
  return 0
}

function Test-TrustedUrl([string]$Url) {
  try {
    $Uri = [Uri]$Url
    if ($Uri.Scheme -ne 'https') { return $false }
    if ($Uri.Host -notin @('github.com', 'codeload.github.com')) { return $false }
    return ($Uri.AbsolutePath -eq "/$RepoSlug") -or ($Uri.AbsolutePath.StartsWith("/$RepoSlug/"))
  } catch {
    return $false
  }
}

function Get-JsonText([string]$Url, [string]$Accept = 'application/json') {
  $ReqHeaders = @{ 'Accept' = $Accept; 'User-Agent' = 'nextera-extension-updater' }
  for ($attempt = 1; $attempt -le 2; $attempt++) {
    try {
      $Resp = Invoke-WebRequest -Uri $Url -Headers $ReqHeaders -TimeoutSec 15 -UseBasicParsing
      return ($Resp.Content | ConvertFrom-Json)
    } catch {
      if ($attempt -eq 2) { throw }
      Start-Sleep -Seconds 1
    }
  }
}

if (-not (Test-Path $LocalManifestPath)) {
  Return-Result @{ ok = $false; updated = $false; message = "Khong tim thay manifest.json trong thu muc: $ExtDir" } 1
}

$LocalManifest = Get-Content -Path $LocalManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$CurrentVersion = [string]$LocalManifest.version
Out-Info "Phien ban hien tai : v$CurrentVersion"

$LatestVersion = $null
$DownloadUrl = $MainZipUrl

try {
  $RemoteManifest = Get-JsonText $RawManifestUrl
  if ($null -ne (Parse-ExtVersion $RemoteManifest.version)) {
    $LatestVersion = ([string]$RemoteManifest.version).Trim() -replace '^[vV]', ''
  }
} catch {
  try {
    $RemoteManifest = Get-JsonText $ApiManifestUrl 'application/vnd.github.raw+json'
    if ($null -ne (Parse-ExtVersion $RemoteManifest.version)) {
      $LatestVersion = ([string]$RemoteManifest.version).Trim() -replace '^[vV]', ''
    }
  } catch {
    if (-not $Json) { Write-Warning "Khong doc duoc manifest.json tren nhanh main: $($_.Exception.Message)" }
  }
}

try {
  $Release = Get-JsonText $ReleaseApiUrl
  $RelVer = ([string]$Release.tag_name).Trim() -replace '^[vV]', ''
  if ($null -ne (Parse-ExtVersion $RelVer) -and ($null -eq $LatestVersion -or (Compare-ExtVersion $RelVer $LatestVersion) -ge 0)) {
    $LatestVersion = $RelVer
    $ZipAsset = $Release.assets | Where-Object { $_.name -match '\.zip$' -and (Test-TrustedUrl $_.browser_download_url) } | Select-Object -First 1
    if ($ZipAsset) { $DownloadUrl = [string]$ZipAsset.browser_download_url }
  }
} catch {
  # 404 is normal when no GitHub Release exists yet.
}

if (-not $LatestVersion) {
  Return-Result @{ ok = $false; updated = $false; currentVersion = $CurrentVersion; message = "Khong kiem tra duoc phien ban moi nhat tu GitHub ($RepoSlug)." } 1
}

Out-Info "Phien ban tren GitHub: v$LatestVersion"
$Cmp = Compare-ExtVersion $LatestVersion $CurrentVersion

if ($Cmp -le 0 -and -not $Force) {
  Out-Info "Ban dang dung phien ban moi nhat (hoac cao hon ban tren GitHub)."
  Return-Result @{ ok = $true; updated = $false; currentVersion = $CurrentVersion; latestVersion = $LatestVersion; message = "Dang dung phien ban moi nhat (v$CurrentVersion)." } 0
}

if ($CheckOnly) {
  Out-Info "Co ban cap nhat moi: v$CurrentVersion -> v$LatestVersion ($DownloadUrl)"
  Return-Result @{ ok = $true; updated = $false; hasUpdate = $true; currentVersion = $CurrentVersion; latestVersion = $LatestVersion; downloadUrl = $DownloadUrl; message = "Co ban cap nhat moi: v$LatestVersion" } 0
}

if (-not (Test-TrustedUrl $DownloadUrl)) {
  Return-Result @{ ok = $false; updated = $false; currentVersion = $CurrentVersion; message = "URL tai cap nhat khong hop le: $DownloadUrl" } 1
}

$TempDir = Join-Path ([IO.Path]::GetTempPath()) ("nextera-update-" + [Guid]::NewGuid().ToString('N'))
$ZipPath = Join-Path $TempDir 'update.zip'
$ExtractDir = Join-Path $TempDir 'extract'
$DownloadHeaders = @{ 'User-Agent' = 'nextera-extension-updater' }

try {
  New-Item -ItemType Directory -Path $ExtractDir -Force | Out-Null
  Out-Info "Dang tai ban cap nhat tu $DownloadUrl ..."
  Invoke-WebRequest -Uri $DownloadUrl -OutFile $ZipPath -Headers $DownloadHeaders -TimeoutSec 60 -UseBasicParsing
  Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force

  $FoundManifest = Get-ChildItem -Path $ExtractDir -Filter 'manifest.json' -Recurse | Select-Object -First 1
  if (-not $FoundManifest) {
    throw 'Goi tai ve khong chua manifest.json hop le.'
  }
  $PkgManifest = Get-Content -Path $FoundManifest.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($PkgManifest.manifest_version -ne 3) {
    throw 'manifest.json trong goi cap nhat khong phai Manifest V3.'
  }

  $SourceRoot = $FoundManifest.DirectoryName
  $Items = Get-ChildItem -Path $SourceRoot -Force | Where-Object { $_.Name -ne '.git' }
  foreach ($Item in $Items) {
    Copy-Item -Path $Item.FullName -Destination $ExtDir -Recurse -Force
  }

  $NewVer = [string]$PkgManifest.version
  Out-Info "Da cap nhat thanh cong: v$CurrentVersion -> v$NewVer"
  Out-Info "Hay mo chrome://extensions va bam nut Reload (Tai lai) cho Nextera."
  Return-Result @{ ok = $true; updated = $true; currentVersion = $CurrentVersion; latestVersion = $NewVer; message = "Da cap nhat thanh cong v$CurrentVersion -> v$NewVer." } 0
} catch {
  Return-Result @{ ok = $false; updated = $false; currentVersion = $CurrentVersion; latestVersion = $LatestVersion; message = $_.Exception.Message } 1
} finally {
  if (Test-Path $TempDir) {
    Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
