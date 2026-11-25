# Installs or updates lore on Windows 11. Safe to re-run. Lore runs from this folder: clone it wherever it should live
# (your own folders, or C:\Program Files\lore for everyone), and run this there.
#
#   .\install.ps1 [-BinDir <folder>] [-AllUsers] [-NoLink]
#
# -BinDir <folder>  where to put the lore command (default %LOCALAPPDATA%\lore\bin, added to your PATH)
# -AllUsers         put it in %ProgramFiles%\lore\bin and on the machine PATH, for everyone. Needs an administrator PowerShell.
# -NoLink           build only, and do not add a lore command
# $env:LORE_ENGINE_MIRROR  alternative download host for the PDF engine (see docs/installing.md)
param([string]$BinDir, [switch]$AllUsers, [switch]$NoLink)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if ($AllUsers) {
  $admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if (-not $admin) { throw '-AllUsers needs an administrator PowerShell. Open one, or install for yourself without it.' }
}

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Git is required. Install it with: winget install Git.Git' }
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js 22 or newer is required. Install it with: winget install OpenJS.NodeJS.LTS' }
$major = [int](node -p 'process.versions.node.split(".")[0]')
if ($major -lt 22) { throw "Node.js 22 or newer is required (found $(node -v))." }

Write-Host 'Installing dependencies...'
npm ci --no-audit --no-fund --loglevel=error
if ($LASTEXITCODE) { throw 'npm ci failed.' }
Write-Host 'Building the app...'
npm run build --silent | Out-Null
if ($LASTEXITCODE) { throw 'npm run build failed.' }

$engine = Get-Content engine.json -Raw | ConvertFrom-Json
Write-Host "Installing PDF engine $($engine.browser) $($engine.buildId)..."
$install = @('--no-install', 'browsers', 'install', "$($engine.browser)@$($engine.buildId)", '--path', '.engine')
if ($env:LORE_ENGINE_MIRROR) { $install += @('--base-url', $env:LORE_ENGINE_MIRROR) }
npx @install | Out-Null
if ($LASTEXITCODE) { throw 'PDF engine download failed.' }

if (-not $NoLink) {
  $binDir = if ($BinDir) { $BinDir } elseif ($AllUsers) { Join-Path $env:ProgramFiles 'lore\bin' } else { Join-Path $env:LOCALAPPDATA 'lore\bin' }
  New-Item -ItemType Directory -Force -Path $binDir | Out-Null
  Set-Content -Path (Join-Path $binDir 'lore.cmd') -Encoding ascii -Value "@node `"$PSScriptRoot\bin\lore.mjs`" %*"

  $scope = if ($AllUsers) { 'Machine' } else { 'User' }
  $path = [Environment]::GetEnvironmentVariable('Path', $scope)
  if (($path -split ';') -notcontains $binDir) {
    [Environment]::SetEnvironmentVariable('Path', "$path;$binDir", $scope)
    Write-Host "Added $binDir to the $scope PATH. Open a new terminal to use the lore command."
  }
}

node bin/lore.mjs doctor
if ($LASTEXITCODE) { throw 'lore doctor reported a problem.' }
if ($NoLink) { Write-Host "Installed, without a lore command. Run it as: node $PSScriptRoot\bin\lore.mjs" } else { Write-Host 'Installed. Run: lore' }
