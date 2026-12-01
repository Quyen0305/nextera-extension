param(
  [string]$ExtensionId = '',
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$HostName = 'com.nextera.updater'
$ExtDir = (Resolve-Path (Split-Path -Parent $MyInvocation.MyCommand.Path)).Path.TrimEnd('\')
$HostBat = Join-Path $ExtDir 'native-host.bat'
$HostDir = Join-Path $env:LOCALAPPDATA 'NexteraExtension'
$HostManifestPath = Join-Path $HostDir "$HostName.json"
$RegKeys = @(
  "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName",
  "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
)

if ($Uninstall) {
  foreach ($Key in $RegKeys) {
    if (Test-Path $Key) { Remove-Item -Path $Key -Recurse -Force }
  }
  if (Test-Path $HostManifestPath) { Remove-Item -Path $HostManifestPath -Force }
  Write-Host "Da go bo cau noi tu cap nhat ($HostName)."
  exit 0
}

function Find-UnpackedExtensionIds([string]$TargetPath) {
  $Found = New-Object System.Collections.Generic.List[string]
  $NormTarget = $TargetPath.TrimEnd('\').ToLowerInvariant()
  $Roots = @(
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'),
    (Join-Path $env:LOCALAPPDATA 'Microsoft\Edge\User Data')
  )
  foreach ($Root in $Roots) {
    if (-not (Test-Path $Root)) { continue }
    $Profiles = Get-ChildItem -Path $Root -Directory -ErrorAction SilentlyContinue
    foreach ($Prof in $Profiles) {
      foreach ($PrefName in @('Secure Preferences', 'Preferences')) {
        $PrefFile = Join-Path $Prof.FullName $PrefName
        if (-not (Test-Path $PrefFile)) { continue }
        try {
          $Json = Get-Content -Path $PrefFile -Raw -Encoding UTF8 | ConvertFrom-Json
          $Settings = $Json.extensions.settings
          if ($null -eq $Settings) { continue }
          foreach ($Prop in $Settings.PSObject.Properties) {
            $PathVal = [string]$Prop.Value.path
            if (-not [string]::IsNullOrWhiteSpace($PathVal) -and $PathVal.TrimEnd('\').ToLowerInvariant() -eq $NormTarget) {
              if ($Prop.Name -match '^[a-p]{32}$' -and -not $Found.Contains($Prop.Name)) {
                $Found.Add($Prop.Name)
              }
            }
          }
        } catch {}
      }
    }
  }
  return ,$Found.ToArray()
}

$Ids = New-Object System.Collections.Generic.List[string]
if (-not [string]::IsNullOrWhiteSpace($ExtensionId)) {
  $Clean = $ExtensionId.Trim().ToLowerInvariant()
  if ($Clean -notmatch '^[a-p]{32}$') {
    Write-Error "Extension ID khong hop le (phai gom 32 ky tu a-p): $ExtensionId"
    exit 1
  }
  $Ids.Add($Clean)
} else {
  $Detected = Find-UnpackedExtensionIds $ExtDir
  foreach ($Id in $Detected) { $Ids.Add($Id) }
  if ($Ids.Count -eq 0) {
    Write-Host "Khong tu dong tim thay Extension ID cua thu muc: $ExtDir"
    Write-Host "Hay mo chrome://extensions (hoac bam nut Mo vi tri tien ich trong popup) va dan ID vao day:"
    $InputId = (Read-Host 'Extension ID').Trim().ToLowerInvariant()
    if ($InputId -notmatch '^[a-p]{32}$') {
      Write-Error "Extension ID khong hop le (phai gom 32 ky tu a-p)."
      exit 1
    }
    $Ids.Add($InputId)
  }
}

$AllowedOrigins = @($Ids | ForEach-Object { "chrome-extension://$_/" })
$ManifestObj = [ordered]@{
  name = $HostName
  description = 'Nextera Extension Auto-Updater'
  path = $HostBat
  type = 'stdio'
  allowed_origins = $AllowedOrigins
}

New-Item -ItemType Directory -Path $HostDir -Force | Out-Null
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($HostManifestPath, ($ManifestObj | ConvertTo-Json -Depth 4), $Utf8NoBom)

foreach ($Key in $RegKeys) {
  New-Item -Path $Key -Force | Out-Null
  Set-ItemProperty -Path $Key -Name '(default)' -Value $HostManifestPath
}

Write-Host "Da cai xong cau noi tu cap nhat cho Nextera!"
Write-Host "Extension ID : $($Ids -join ', ')"
Write-Host "Host manifest: $HostManifestPath"
Write-Host "Bay gio khi co ban moi tren popup, bro chi can bam 'Cho phep cap nhat' la no tu tai va tu reload."
