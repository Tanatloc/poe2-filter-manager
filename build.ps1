# Builds dist\PoE2FilterManager.exe. Needs Python 3.10 or newer.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Test-Path .venv)) { python -m venv .venv }
$py = '.\.venv\Scripts\python.exe'
& $py -m pip install -q -r requirements.txt 'pyinstaller>=6.10,<7'
if ($LASTEXITCODE) { throw 'pip failed' }
& $py -m unittest discover -s tests
if ($LASTEXITCODE) { throw 'tests failed' }
& $py -m PyInstaller --noconfirm --log-level WARN PoE2FilterManager.spec
if ($LASTEXITCODE) { throw 'build failed' }
Get-FileHash dist\PoE2FilterManager.exe -Algorithm SHA256
