const { app, BrowserWindow, ipcMain, Menu } = require('electron');
const path = require('path');
const Prober = require('./prober');

let mainWindow;
let prober;
let history = []; // in-memory history for MVP (probes & outages)
let dataUsageBytes = 0; // total bytes used by the app (estimates)

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));
}

// Setup autostart on login (Windows)
function setupAutostart() {
  try {
    app.setLoginItemSettings({
      openAtLogin: true,
      openAsHidden: true,
      path: app.getPath('exe')
    });
  } catch (e) {
    console.warn('Autostart setup failed:', e);
  }
}

app.whenReady().then(() => {
  createWindow();
  setupAutostart();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('start-monitor', (event, settings) => {
  if (prober) prober.stop();
  prober = new Prober(settings || {});
  prober.on('probe', (p) => {
    // store in memory for renderer requests
    history.push({ type: 'probe', data: p });
    // accumulate estimated bytes if present
    try {
      if (p && typeof p.bytes === 'number' && isFinite(p.bytes)) dataUsageBytes += p.bytes;
    } catch (e) {}
    // forward to renderer
    if (mainWindow && mainWindow.webContents) {
      mainWindow.webContents.send('probe-event', p);
    }
  });
  prober.on('outage', (o) => {
    history.push({ type: 'outage', data: o });
    if (mainWindow && mainWindow.webContents) {
      mainWindow.webContents.send('outage-event', o);
    }
  });
  prober.start();
  return { ok: true };
});

ipcMain.handle('stop-monitor', () => {
  if (prober) {
    prober.stop();
    prober = null;
  }
  return { ok: true };
});

ipcMain.handle('get-history', () => {
  return history.slice(-1000); // return a copy, limit to last 1000
});

ipcMain.handle('clear-history', () => {
  history = [];
  return { ok: true };
});

ipcMain.handle('get-data-usage', () => {
  // return bytes and MB rounded
  return { bytes: dataUsageBytes, mb: (dataUsageBytes / (1024*1024)) };
});

// lightweight export (returns JSON string)
ipcMain.handle('export-data', () => {
  return JSON.stringify(history);
});
