# Installs the BIMja Bridge add-in for one Revit version (no admin rights needed).
#   Right-click → Run with PowerShell, or:  powershell -ExecutionPolicy Bypass -File install.ps1 -Revit 2025
# Run it from the unzipped folder (it holds BIMja.Bridge.addin and the BIMja.Bridge folder), then restart Revit.
param([ValidateSet("2025", "2026", "2027")][string]$Revit = "2025")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$dll = Join-Path $here "BIMja.Bridge\BIMja.Bridge.dll"
if (-not (Test-Path $dll)) {
  # building from the repo instead of a downloaded zip
  $built = Join-Path $here "..\BIMja.Bridge\bin\Release\$Revit\BIMja.Bridge.dll"
  if (-not (Test-Path $built)) { throw "BIMja.Bridge.dll not found. Download the zip for Revit $Revit from the repo's Actions page, or build: dotnet build revit/BIMja.Bridge -c Release -p:RevitVersion=$Revit" }
  $dll = (Resolve-Path $built).Path
}
$addin = Join-Path $here "BIMja.Bridge.addin"; if (-not (Test-Path $addin)) { $addin = Join-Path $here "..\BIMja.Bridge\BIMja.Bridge.addin" }
$target = Join-Path $env:APPDATA "Autodesk\Revit\Addins\$Revit"
New-Item -ItemType Directory -Force -Path (Join-Path $target "BIMja.Bridge") | Out-Null
Copy-Item $dll (Join-Path $target "BIMja.Bridge\BIMja.Bridge.dll") -Force
Copy-Item $addin (Join-Path $target "BIMja.Bridge.addin") -Force
Get-ChildItem (Join-Path $target "BIMja.Bridge") | Unblock-File
Write-Host "Installed BIMja Bridge for Revit $Revit in $target. Restart Revit: you'll find a BIMja tab on the ribbon."
