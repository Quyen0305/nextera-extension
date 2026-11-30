$ErrorActionPreference = 'Stop'
$ExtDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$InStream = [Console]::OpenStandardInput()
$OutStream = [Console]::OpenStandardOutput()
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Read-Exact([System.IO.Stream]$Stream, [int]$Count) {
  $Buf = New-Object byte[] $Count
  $Offset = 0
  while ($Offset -lt $Count) {
    $Read = $Stream.Read($Buf, $Offset, $Count - $Offset)
    if ($Read -le 0) { return $null }
    $Offset += $Read
  }
  return ,$Buf
}

function Write-NativeMessage($Obj) {
  $Json = $Obj | ConvertTo-Json -Compress -Depth 6
  $Bytes = $Utf8.GetBytes($Json)
  $LenBytes = [BitConverter]::GetBytes([UInt32]$Bytes.Length)
  $OutStream.Write($LenBytes, 0, 4)
  $OutStream.Write($Bytes, 0, $Bytes.Length)
  $OutStream.Flush()
}

try {
  $LenHeader = Read-Exact $InStream 4
  if ($null -eq $LenHeader) { exit 0 }
  $MsgLen = [BitConverter]::ToUInt32($LenHeader, 0)
  if ($MsgLen -eq 0 -or $MsgLen -gt 65536) {
    Write-NativeMessage @{ ok = $false; error = 'Invalid message length' }
    exit 0
  }
  $PayloadBytes = Read-Exact $InStream ([int]$MsgLen)
  if ($null -eq $PayloadBytes) { exit 0 }
  $Req = $Utf8.GetString($PayloadBytes) | ConvertFrom-Json
  $Action = [string]$Req.action

  if ($Action -eq 'ping') {
    $ManifestPath = Join-Path $ExtDir 'manifest.json'
    $Ver = ''
    if (Test-Path $ManifestPath) {
      $Ver = [string]((Get-Content -Path $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json).version)
    }
    Write-NativeMessage @{ ok = $true; host = 'com.nextera.updater'; version = $Ver }
    exit 0
  }

  if ($Action -eq 'applyUpdate') {
    $UpdateScript = Join-Path $ExtDir 'update.ps1'
    $RawOut = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $UpdateScript -Json 2>$null
    $JsonLine = ($RawOut | Where-Object { $_ -and $_.Trim().StartsWith('{') } | Select-Object -Last 1)
    if (-not $JsonLine) {
      Write-NativeMessage @{ ok = $false; updated = $false; error = 'Khong nhan duoc ket qua tu update.ps1.' }
      exit 0
    }
    $Parsed = $JsonLine | ConvertFrom-Json
    Write-NativeMessage $Parsed
    exit 0
  }

  Write-NativeMessage @{ ok = $false; error = "Unsupported action: $Action" }
} catch {
  Write-NativeMessage @{ ok = $false; error = $_.Exception.Message }
}
