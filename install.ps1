# Installs or updates docs-tool on Windows 11. Safe to re-run.
# $env:DOCS_TOOL_ENGINE_MIRROR  alternative download host for the PDF engine
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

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
if ($env:DOCS_TOOL_ENGINE_MIRROR) { $install += @('--base-url', $env:DOCS_TOOL_ENGINE_MIRROR) }
npx @install | Out-Null
if ($LASTEXITCODE) { throw 'PDF engine download failed.' }

$binDir = Join-Path $env:LOCALAPPDATA 'docs-tool\bin'
New-Item -ItemType Directory -Force -Path $binDir | Out-Null
Set-Content -Path (Join-Path $binDir 'docs.cmd') -Encoding ascii -Value "@node `"$PSScriptRoot\bin\docs.mjs`" %*"

$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if (($userPath -split ';') -notcontains $binDir) {
  [Environment]::SetEnvironmentVariable('Path', "$userPath;$binDir", 'User')
  Write-Host "Added $binDir to your PATH. Open a new terminal to use the docs command."
}

node bin/docs.mjs doctor
if ($LASTEXITCODE) { throw 'docs doctor reported a problem.' }
Write-Host 'Installed. Run: docs'
