# Starts Prometheus directly on Windows (NO Docker required)
# Default URL: http://localhost:9090

param(
    [string]$PrometheusExe = "",
    [string]$ConfigPath = (Join-Path $PSScriptRoot "prometheus.yml"),
    [string]$DataPath = (Join-Path $PSScriptRoot "prometheus-data")
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $ConfigPath)) {
    Write-Error "Prometheus config not found at: $ConfigPath"
    exit 1
}

# Auto-locate prometheus.exe if not explicitly provided
if (-not $PrometheusExe) {
    $cmd = Get-Command prometheus.exe -ErrorAction SilentlyContinue
    if ($cmd) {
        $PrometheusExe = $cmd.Source
    } else {
        $candidates = @(
            "C:\prometheus\prometheus.exe",
            "C:\Tools\prometheus\prometheus.exe",
            "$env:USERPROFILE\prometheus\prometheus.exe"
        )
        foreach ($c in $candidates) {
            if (Test-Path $c) { $PrometheusExe = $c; break }
        }
        # Also search versioned folders like C:\prometheus-2.xx.x.windows-amd64
        if (-not $PrometheusExe) {
            $wild = Get-ChildItem "C:\" -Directory -Filter "prometheus*" -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($wild -and (Test-Path (Join-Path $wild.FullName "prometheus.exe"))) {
                $PrometheusExe = Join-Path $wild.FullName "prometheus.exe"
            }
        }
    }
}

if (-not $PrometheusExe -or -not (Test-Path $PrometheusExe)) {
    Write-Host "ERROR: prometheus.exe was not found on this machine." -ForegroundColor Red
    Write-Host "1. Download Windows AMD64 ZIP from: https://prometheus.io/download/"
    Write-Host "2. Extract it to C:\prometheus"
    Write-Host "3. Re-run: .\monitoring\start_prometheus.ps1"
    Write-Host "   Or pass custom path: .\monitoring\start_prometheus.ps1 -PrometheusExe 'D:\path\to\prometheus.exe'"
    exit 1
}

if (-not (Test-Path $DataPath)) {
    New-Item -ItemType Directory -Path $DataPath -Force | Out-Null
}

Write-Host "Starting Prometheus from: $PrometheusExe" -ForegroundColor Cyan
Write-Host "Using config: $ConfigPath"
Write-Host "Storage path: $DataPath"
Write-Host "Open UI at: http://localhost:9090" -ForegroundColor Green

& $PrometheusExe `
    "--config.file=$ConfigPath" `
    "--storage.tsdb.path=$DataPath" `
    "--web.listen-address=0.0.0.0:9090"
