# Internet Connectivity Monitor (MVP)

This is a minimal Electron scaffold for the Background Connectivity Monitor MVP.

## Quick start

1. Install dependencies (from project root):

```powershell
npm install
npm run start
```

2. The app will open. Use the Connectivity card to set a `Target host` and `Interval`, then click **Start Monitor**.

## Notes
- This scaffold keeps history in memory for the MVP. The `prober` emits `probe` and `outage` events which are forwarded to the renderer.
- Next steps: wire up persistent local DB (SQLite), implement long-running background options, and add export/print UX.

## Files
- `main.js` - Electron main process + IPC handlers
- `preload.js` - contextBridge API
- `prober.js` - lightweight HTTP-based prober
- `index.html`, `renderer.js` - renderer UI

## Development
- The `package.json` includes Electron in devDependencies. Run `npm install` then `npm run start`.


## Build - Usage
npm run build:win - this will generate below
    - dist/Connectivity Monitor Setup 0.1.0.exe (installer)
    - dist/Connectivity Monitor 0.1.0.exe (portable)
if you are facing any using while running npm run build:win - run terminal in admin mode and this should work.

## License
MIT