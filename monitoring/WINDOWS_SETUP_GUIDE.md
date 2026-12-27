# Grafana + Prometheus Setup Guide for Windows 10/11 (NO Docker)

This guide sets up **Prometheus** (`http://localhost:9090`) and **Grafana** (`http://localhost:3000`) directly on Windows to monitor your existing **ResearchAI FastAPI backend** (`http://127.0.0.1:8001/metrics`).

> **Note:** Your backend is **Python FastAPI** (not Node.js/Express), so it uses `prometheus-fastapi-instrumentator` + `prometheus-client` (already installed in `.venv` — no `prom-client` needed).

---

## What Was Already Configured in Your Repo

| File | Purpose |
|---|---|
| `backend/services/metrics.py` | Live custom metrics collector (`researchai_app_health`, `researchai_db_connected`, `researchai_registered_users_total`, `researchai_active_users`, `researchai_products_indexed_total`, `researchai_saved_comparisons_total`) |
| `backend/main.py` | Registers the collector on the single existing `/metrics` endpoint (no duplicate endpoint) |
| `backend/services/security.py` & `backend/routes/auth.py` | Updates the in-memory active user count (15-min sliding window, **zero PII/tokens exposed**) |
| `monitoring/prometheus.yml` | Scrapes `127.0.0.1:8001/metrics` every **15 seconds** |
| `monitoring/grafana/provisioning/datasources/prometheus.yml` | Auto-configures Prometheus (`http://localhost:9090`) as default Grafana data source |
| `monitoring/grafana/provisioning/dashboards/dashboard.yml` | Auto-loads the ResearchAI dashboard folder |
| `monitoring/grafana/dashboards/researchai-dashboard.json` | Prebuilt dashboard with all 10 required panels + trend charts |
| `monitoring/start_prometheus.ps1` | One-command Windows launcher for Prometheus |
| `monitoring/start_grafana.ps1` | One-command Windows launcher for Grafana with auto-provisioning |

---

## Step 1: Start Your ResearchAI Backend

Open **PowerShell #1**:
```powershell
cd D:\fsd-2\AIProductResearchAgent\backend
..\.venv\Scripts\uvicorn.exe main:app --reload --host 127.0.0.1 --port 8001
```

Verify the real metrics endpoint in your browser:
- [http://127.0.0.1:8001/metrics](http://127.0.0.1:8001/metrics)

You should see metrics including `http_requests_total`, `http_request_duration_seconds_*`, `researchai_app_health 1.0`, `researchai_db_connected 1.0`, `researchai_registered_users_total`, and `researchai_active_users`.

---

## Step 2: Download & Extract Prometheus (Windows)

1. Go to **[https://prometheus.io/download/](https://prometheus.io/download/)**.
2. Scroll to **prometheus** and select:
   - **OS:** `windows`
   - **Arch:** `amd64`
3. Download the `.zip` file (e.g., `prometheus-2.xx.x.windows-amd64.zip`).
4. Right-click the `.zip` → **Extract All…** → extract to `C:\` and rename the extracted folder to:
   ```text
   C:\prometheus
   ```
   Confirm that `C:\prometheus\prometheus.exe` exists.

---

## Step 3: Start Prometheus with PowerShell

Open **PowerShell #2**:
```powershell
cd D:\fsd-2\AIProductResearchAgent
.\monitoring\start_prometheus.ps1
```

*(Or run directly without the helper script:)*
```powershell
C:\prometheus\prometheus.exe `
  --config.file="D:\fsd-2\AIProductResearchAgent\monitoring\prometheus.yml" `
  --storage.tsdb.path="D:\fsd-2\AIProductResearchAgent\monitoring\prometheus-data"
```

Verify in your browser:
1. Open **[http://localhost:9090](http://localhost:9090)**.
2. Go to **Status → Targets**.
3. Confirm **`researchai-backend` (`http://127.0.0.1:8001/metrics`)** shows State: **`UP`** (wait up to 15 seconds after startup).

---

## Step 4: Download & Install Grafana (Windows)

1. Go to **[https://grafana.com/grafana/download?platform=windows](https://grafana.com/grafana/download?platform=windows)**.
2. Choose **Edition:** `OSS` (free open source).
3. Either:
   - **Option A (ZIP — easiest with auto-provisioning):** Download the Windows **Standalone ZIP**, extract it, and rename the folder to `C:\grafana` (confirm `C:\grafana\bin\grafana-server.exe` exists).
   - **Option B (MSI Installer):** Run the `.msi` installer (installs to `C:\Program Files\GrafanaLabs\grafana` and registers the **Grafana** Windows Service).

---

## Step 5: Start Grafana & Load the Dashboard

### If you used Option A (ZIP)
Open **PowerShell #3**:
```powershell
cd D:\fsd-2\AIProductResearchAgent
.\monitoring\start_grafana.ps1
```
Because `start_grafana.ps1` sets `GF_PATHS_PROVISIONING`, **both the Prometheus data source and the ResearchAI dashboard are loaded automatically!**

### If you used Option B (MSI Installer / Windows Service)
Either:
- **Automatic provisioning:** Copy the provisioning folder into Grafana's config directory (run PowerShell as Administrator), then restart the service:
  ```powershell
  Copy-Item -Recurse -Force `
    "D:\fsd-2\AIProductResearchAgent\monitoring\grafana\provisioning\*" `
    "C:\Program Files\GrafanaLabs\grafana\conf\provisioning\"
  Restart-Service Grafana
  ```
- **Manual UI setup (alternative):**
  1. Open **[http://localhost:3000](http://localhost:3000)** (default login: `admin` / `admin` — set a new password when prompted).
  2. Go to **Connections → Data sources → Add data source → Prometheus**.
  3. Set **Prometheus server URL** to `http://localhost:9090` → click **Save & test**.
  4. Go to **Dashboards → New → Import → Upload dashboard JSON file**.
  5. Select `D:\fsd-2\AIProductResearchAgent\monitoring\grafana\dashboards\researchai-dashboard.json` → select your **Prometheus** data source → **Import**.

Open the dashboard at:
- **[http://localhost:3000/d/researchai-monitoring](http://localhost:3000/d/researchai-monitoring)**

---

## Step 6: Optional — Start Automatically with Windows

To start Prometheus and Grafana automatically whenever you sign in to Windows (without Docker):

1. Press `Win + R`, type `shell:startup`, and press **Enter** (opens your Startup folder).
2. Create a file named `start_researchai_monitoring.cmd` in that folder with:
   ```bat
   @echo off
   start "Prometheus" /MIN powershell -NoProfile -ExecutionPolicy Bypass -File "D:\fsd-2\AIProductResearchAgent\monitoring\start_prometheus.ps1"
   start "Grafana" /MIN powershell -NoProfile -ExecutionPolicy Bypass -File "D:\fsd-2\AIProductResearchAgent\monitoring\start_grafana.ps1"
   ```
3. *(If you installed Grafana via MSI, it already runs automatically as a Windows Service — remove the Grafana line above or check `services.msc` → **Grafana** → Startup type: **Automatic**.)*

*(Alternative: use **Windows Task Scheduler** → Create Basic Task → Trigger: "When I log on" → Action: Start `powershell.exe` with `-ExecutionPolicy Bypass -File "D:\fsd-2\AIProductResearchAgent\monitoring\start_prometheus.ps1"`.)*

---

## Step 7: Generate Real Traffic & Verify Live Queries

Run a few real API requests in PowerShell, then refresh Grafana (it auto-refreshes every **15s**):

```powershell
Invoke-RestMethod http://127.0.0.1:8001/health
Invoke-RestMethod http://127.0.0.1:8001/
Invoke-RestMethod http://127.0.0.1:8001/api/products/categories
# Trigger a real 404 to test Failed Requests panel
try { Invoke-RestMethod http://127.0.0.1:8001/api/products/missing-id-check } catch {}
```

### Sample PromQL Queries (Test at `http://localhost:9090/query`)

| Metric | PromQL Query |
|---|---|
| Total HTTP requests | `sum(http_requests_total{job="researchai-backend"})` |
| Requests per second | `sum(rate(http_requests_total{job="researchai-backend"}[5m]))` |
| Successful requests (2xx/3xx) | `sum(http_requests_total{job="researchai-backend",status=~"2..|3.."})` |
| Failed requests (4xx/5xx) | `sum(http_requests_total{job="researchai-backend",status=~"4..|5.."})` |
| Avg API response time (ms) | `(sum(rate(http_request_duration_seconds_sum{job="researchai-backend"}[5m])) / clamp_min(sum(rate(http_request_duration_seconds_count{job="researchai-backend"}[5m])), 1e-9)) * 1000` |
| 95th percentile latency (ms) | `histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket{job="researchai-backend"}[5m])) by (le)) * 1000` |
| Currently active users (15m) | `researchai_active_users{job="researchai-backend"}` |
| Total registered users | `researchai_registered_users_total{job="researchai-backend"}` |
| Backend server health | `researchai_app_health{job="researchai-backend"}` |
| Database connection status | `researchai_db_connected{job="researchai-backend"}` |

---

## Troubleshooting

- **Prometheus target shows `DOWN`:** Make sure the FastAPI backend is running on `127.0.0.1:8001` and open `http://127.0.0.1:8001/metrics` to confirm it returns HTTP `200`.
- **ExecutionPolicy error running `.ps1`:** Run `powershell -ExecutionPolicy Bypass -File .\monitoring\start_prometheus.ps1`.
- **Port 9090 or 3000 already in use:** Stop the existing process (`Get-NetTCPConnection -LocalPort 9090`) or change the port in `prometheus.yml` / Grafana `conf\custom.ini`.
- **Windows Firewall popup:** Allow access on **Private networks** when launching `prometheus.exe` or `grafana-server.exe`.
- **No data in "Avg / P95 Response Time" initially:** `rate(...[5m])` needs at least 2 scrapes (~15–30 seconds apart) plus at least 1 API request.
