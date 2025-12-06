# Building the Connectivity Monitor

## Prerequisites
- Node.js 16+ installed
- Windows (for `.exe` build)

## Development & Testing

```bash
# Install dependencies
npm install

# Run in development mode
npm run start
```

## Build for Distribution

### Windows `.exe` Installer
```bash
npm run build:win
```

This generates:
- **Installer** (`dist/Connectivity Monitor Setup 0.1.0.exe`) — prompts user to choose install location
- **Portable** (`dist/Connectivity Monitor 0.1.0.exe`) — runs without installation

### Portable Single EXE (Recommended for quick testing)
```bash
npm run build
```

The built files appear in `dist/`.

## Installation & First Run

1. Double-click the `.exe` installer or portable EXE
2. Choose install location (installer) or run directly (portable)
3. App starts, runs in system tray, monitors continuously
4. On first run, you'll see UI to configure the target host (default: `https://example.com/`)
5. Click **Start Monitor** — it will start continuous connectivity checks

## Autostart
The app automatically enables **Run at Windows login** during setup. Users can disable it later via Windows Settings > Apps > Startup.

## Notes
- History and data usage are stored in-memory (lost on app close). For persistence, see the TODO in `main.js`.
- Target host can be HTTP/HTTPS or WebSocket (ws/wss) for lower-latency monitoring.
- Background probing continues even when the window is minimized or hidden.
