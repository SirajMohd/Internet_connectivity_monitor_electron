# BACKGROUND.md (draft)

**Purpose**  
This document describes the Background Connectivity Monitor: an Electron-based, local-only background app that continuously monitors connectivity to a single configurable host, records probe events and outages in a local database, and exposes a responsive UI for current status, history, printing, and export. The app prioritizes privacy (data never leaves the device), low data usage, and low power consumption.

**Goals**
- Provide a lightweight long-running monitor for connection stability (outages, intermittent disconnects, downtime durations).
- Keep all data local (no cloud sync by default).
- Offer a responsive SPA UI (desktop/mobile layout inside Electron) with printable history.
- Allow configurable target host and probe frequency with low-data presets.

**High-level Architecture**
- `main` (Electron Main process): responsible for app lifecycle, launching the background prober, opening windows, scheduling startup on login (optional), reading/writing the local DB file.
- `prober` (Background worker): runs periodic probes to `targetHost`, detects outages, emits events to `main`.
- `renderer` (SPA UI): React/Preact or plain JS SPA that displays status, history, settings; communicates with `main` via `ipcMain` / `ipcRenderer`.
- Local DB: embedded SQLite (recommended `better-sqlite3`) or `sql.js` fallback. Stored at `%APPDATA%\<AppName>/data.db` (Windows).
- IPC contract: channels for `start-monitor`, `stop-monitor`, `probe-event`, `get-history`, `export-data`, `update-settings`.

**Probe Specification**
- `targetHost`: user-configurable hostname/IP/URL. Single authoritative host by default.
- Probe types: lightweight HTTP(S) HEAD or small ranged GET to the host. Optional WebSocket heartbeat if supported.
- Default interval presets: `1m`, `5m`, `15m` (configurable). Default: `1m`.
- Low-data mode: increase interval (e.g., `15m` or `60m`) and use minimal payload requests.
- `failureThreshold`: number of consecutive failed probes to declare outage (default: 2).
- Warm-up & averaging: ignore first probe after start for stability; use sliding-window averages for RTT.
- Backoff rules: exponential backoff on repeated failures with caps (to save data/power).
- Packet-loss estimation: use sequence numbers in repeated probe requests; compute ratio of failed to attempted within window.

**Outage Detection Logic (summary)**
- Mark probe success when HTTP HEAD returns 2xx/3xx within a timeout (e.g., 5s).
- On `failureThreshold` consecutive failures, record outage start timestamp.
- On next successful probe, record outage end and duration; store `outages` entry.
- Record probe-level metrics for each attempt: timestamp, rtt_ms, success (bool), responseSize.

**Local DB Schema (recommended)**
- Table `probes`: `id`, `timestamp` (UTC), `host`, `type` (http/ws), `rtt_ms`, `success` (0/1), `response_size_bytes`, `notes`.
- Table `outages`: `id`, `host`, `start_ts`, `end_ts`, `duration_s`, `fail_count`, `resolved_by`.
- Table `settings`: `key`, `value` (JSON).
- Indexes: on `timestamp`, `host`.

**UI / UX Summary**
- Header: app name/logo left, tagline right.
- Main area: two cards — `Internet Speed Check` (manual) and `Internet Connectivity` (monitoring).
- Connectivity screen:
  - Large current status badge: `Online / Unstable / Offline`.
  - Live last-check time, last RTT, consecutive failures counter.
  - Start/Stop monitor, Host and Interval settings, Low-Data toggle.
- History tab: table of probes and outages, filters by date range and type, expandable rows for details.
- Export / Print: CSV/JSON export, `@media print` optimized view showing logo, selected results and history table.
- Accessibility: high-contrast theme, ARIA live region for status updates, keyboard navigation.

**Resource & Privacy Controls**
- Data locality: DB stored only locally; no telemetry unless user opts in.
- Data retention: configurable retention policy (e.g., 30 / 90 / unlimited days) and manual wipe.
- Battery/Data saving:
  - Auto-detect power source: if on battery, enable low-power defaults.
  - Low-data mode for metered connections.
  - Allow user alerts when probe consumes > threshold data.
- User consent: onboarding screen explains data usage and privacy.

**Defaults & Presets**
- Default probe interval: 1 minute.
- Default failure threshold: 2 consecutive failures => outage.
- Probe timeout: 5 seconds.
- Storage path (Windows): `%APPDATA%\<AppName>/data.db`.

**Export & Print**
- Export endpoints in UI: CSV and JSON for probes and outages.
- `@media print` stylesheet: hide navigation, expand history table, include header with logo and timestamp.

**Implementation Notes & Constraints**
- Electron chosen for background process reliability and local DB access on Windows.
- Minimize transfer size: use HTTP HEAD and small responses; prefer servers that support `Range` requests if download is needed. Avoid running continuous high-throughput speed tests in background.
- Consider optional WebSocket heartbeat for more accurate RTT/connection status when the target host supports it.

**Next Steps / TODO**
- Confirm default interval and failure threshold.
- Confirm `targetHost` policy (single host vs optional fallback).
- Approve DB choice: `better-sqlite3` vs `sql.js`.
- Draft file layout and initial IPC contract.
- Prototype: minimal Electron MVP (monitor background + simple renderer + local DB + history view).
