# Removes the lore command that install.ps1 added, and with -Purge the files it built in this folder.
#
#   .\uninstall.ps1 [-BinDir <folder>] [-AllUsers] [-Purge] [-Settings]
#
# -BinDir <folder>  where the command was put (default %LOCALAPPDATA%\lore\bin)
# -AllUsers         remove the one in %ProgramFiles%\lore\bin and from the machine PATH (administrator PowerShell)
# -Purge            also remove node_modules, dist and the PDF engine from this folder (the clone itself is left for you to delete)
# -Settings         also remove your settings: themes, saved repos and the image folder (%APPDATA%\lore)
# Nothing in a docs repo is ever touched.
param([string]$BinDir, [switch]$AllUsers, [switch]$Purge, [switch]$Settings)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$binDir = if ($BinDir) { $BinDir } elseif ($AllUsers) { Join-Path $env:ProgramFiles 'lore\bin' } else { Join-Path $env:LOCALAPPDATA 'lore\bin' }
$cmd = Join-Path $binDir 'lore.cmd'
if (Test-Path $cmd) {
  if ((Get-Content $cmd -Raw) -like "*$PSScriptRoot\bin\lore.mjs*") {
    Remove-Item $cmd
    Write-Host "Removed $cmd"
    $scope = if ($AllUsers) { 'Machine' } else { 'User' }
    $path = [Environment]::GetEnvironmentVariable('Path', $scope)
    $kept = ($path -split ';' | Where-Object { $_ -and $_ -ne $binDir }) -join ';'
    if ($kept -ne $path) { [Environment]::SetEnvironmentVariable('Path', $kept, $scope); Write-Host "Removed $binDir from the $scope PATH." }
  } else { Write-Host "Left $cmd alone: it is not the command for this folder." }
} else { Write-Host "No lore command in $binDir." }
if ($Purge) {
  foreach ($d in 'node_modules', 'dist', '.engine') { if (Test-Path $d) { Remove-Item -Recurse -Force $d } }
  Write-Host 'Removed node_modules, dist and .engine from this folder.'
}
if ($Settings) {
  $dir = if ($env:LORE_CONFIG_DIR) { $env:LORE_CONFIG_DIR } else { Join-Path $env:APPDATA 'lore' }
  if (Test-Path $dir) { Remove-Item -Recurse -Force $dir }
  Write-Host "Removed $dir"
}
Write-Host "The folder $PSScriptRoot was not deleted."
