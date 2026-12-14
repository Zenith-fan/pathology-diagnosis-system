param(
    [Parameter(Mandatory = $true)]
    [string]$SourcePath,

    [string]$DestinationPath = (Join-Path (Split-Path -Parent $PSScriptRoot) "models\baseline\best_model.pth"),

    [string]$ExpectedSha256 = "feaa9f18ff385cca3fab75cf97708a95fd78534253e3db2cbc600610b4480227"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $SourcePath -PathType Leaf)) {
    throw "Baseline checkpoint not found: $SourcePath"
}

$ExpectedSha256 = $ExpectedSha256.ToLowerInvariant()
if ($ExpectedSha256.Length -ne 64) {
    throw "ExpectedSha256 must contain 64 hexadecimal characters."
}

$sourceFile = Get-Item -LiteralPath $SourcePath
$actualSha256 = (Get-FileHash -LiteralPath $sourceFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualSha256 -ne $ExpectedSha256) {
    throw "SHA256 mismatch. Expected $ExpectedSha256, got $actualSha256"
}

$destinationDirectory = Split-Path -Parent $DestinationPath
New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null

$sourceFullPath = [System.IO.Path]::GetFullPath($sourceFile.FullName)
$destinationFullPath = [System.IO.Path]::GetFullPath($DestinationPath)
if ($sourceFullPath -eq $destinationFullPath) {
    Write-Host "Checkpoint is already in place: $destinationFullPath"
} else {
    Copy-Item -LiteralPath $sourceFile.FullName -Destination $destinationFullPath -Force
    Write-Host "Checkpoint copied to: $destinationFullPath"
}

Write-Host "SHA256 verified: $actualSha256"

