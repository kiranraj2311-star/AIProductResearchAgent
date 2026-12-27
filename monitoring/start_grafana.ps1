# Starts Grafana directly on Windows with auto-provisioned Prometheus data source & ResearchAI dashboard
# Default URL: http://localhost:3000 (default login: admin / admin)

param(
    [string]$GrafanaHome = ""
)

$ErrorActionPreference = "Stop"

$ProvisioningPath = Join-Path $PSScriptRoot "grafana\provisioning"

if (-not (Test-Path $ProvisioningPath)) {
    Write-Error "Grafana provisioning folder not found at: $ProvisioningPath"
    exit 1
}

# Auto-locate Grafana installation folder
if (-not $GrafanaHome) {
    $candidates = @(
        "C:\Program Files\GrafanaLabs\grafana",
        "C:\grafana",
        "C:\Tools\grafana",
        "$env:USERPROFILE\grafana"
    )
    foreach ($c in $candidates) {
        if (Test-Path (Join-Path $c "bin\grafana.exe")) {
            $GrafanaHome = $c
            break
        }
    }
    if (-not $GrafanaHome) {
        $wild = Get-ChildItem "C:\" -Directory -Filter "grafana*" -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($wild -and (Test-Path (Join-Path $wild.FullName "bin\grafana.exe"))) {
            $GrafanaHome = $wild.FullName
        }
    }
}

# Check if Grafana Windows Service is already running
$svc = Get-Service -Name "Grafana" -ErrorAction SilentlyContinue
if ($svc -and $svc.Status -eq "Running") {
    Write-Host "Grafana Windows Service is already running at http://localhost:3000" -ForegroundColor Green
    Write-Host "Tip: If you want it to load the repo's preconfigured dashboard automatically,"
    Write-Host "     copy monitoring\grafana\provisioning\* into your Grafana conf\provisioning\ folder and restart the service."
    exit 0
}

if (-not $GrafanaHome -or -not (Test-Path (Join-Path $GrafanaHome "bin\grafana.exe"))) {
    Write-Host "ERROR: grafana-server.exe was not found on this machine." -ForegroundColor Red
    Write-Host "1. Download Grafana OSS for Windows from: https://grafana.com/grafana/download?platform=windows"
    Write-Host "2. Install the MSI (to C:\Program Files\GrafanaLabs\grafana) OR extract the ZIP to C:\grafana"
    Write-Host "3. Re-run: .\monitoring\start_grafana.ps1"
    exit 1
}

$GrafanaExe = Join-Path $GrafanaHome "bin\grafana.exe"
$env:GF_PATHS_PROVISIONING = $ProvisioningPath

Write-Host "Starting Grafana from: $GrafanaExe" -ForegroundColor Cyan
Write-Host "Auto-provisioning from: $ProvisioningPath"
Write-Host "Open UI at: http://localhost:3000  (default login: admin / admin)" -ForegroundColor Green

Push-Location $GrafanaHome
try {
    & $GrafanaExe server --homepath $GrafanaHome
} finally {
    Pop-Location
}
