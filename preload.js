const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  startMonitor: (settings) => ipcRenderer.invoke('start-monitor', settings),
  stopMonitor: () => ipcRenderer.invoke('stop-monitor'),
  getHistory: () => ipcRenderer.invoke('get-history'),
  clearHistory: () => ipcRenderer.invoke('clear-history'),
  exportData: () => ipcRenderer.invoke('export-data'),
  getDataUsage: () => ipcRenderer.invoke('get-data-usage'),
  onProbeEvent: (cb) => ipcRenderer.on('probe-event', (e, data) => cb(data)),
  onOutageEvent: (cb) => ipcRenderer.on('outage-event', (e, data) => cb(data))
});
