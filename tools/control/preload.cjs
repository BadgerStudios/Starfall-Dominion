const { contextBridge, ipcRenderer } = require('electron');

/** The only things the panel's page may ask of the main process. */
contextBridge.exposeInMainWorld('control', {
  status: () => ipcRenderer.invoke('status'),
  start: () => ipcRenderer.invoke('start'),
  stop: () => ipcRenderer.invoke('stop'),
  restart: () => ipcRenderer.invoke('restart'),
  takeover: () => ipcRenderer.invoke('takeover'),
  backup: () => ipcRenderer.invoke('backup'),
  deploy: () => ipcRenderer.invoke('deploy'),
  watchdog: (on) => ipcRenderer.invoke('watchdog', on),
  autostart: (on) => ipcRenderer.invoke('autostart', on),
  config: (next) => ipcRenderer.invoke('config', next),
  admin: (method, route, body) => ipcRenderer.invoke('admin', method, route, body),
  open: (what) => ipcRenderer.invoke('open', what),
  onLog: (fn) => ipcRenderer.on('log', (_e, lines) => fn(lines)),
});
